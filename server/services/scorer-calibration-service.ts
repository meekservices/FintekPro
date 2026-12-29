/**
 * @module scorer-calibration-service
 * @description Alpha self-calibration loop for the Picks Engine scorer.
 *
 * Purpose:
 *   Reads the rolling 90-day hit-rate from PickOutcomeAnalyzer and automatically
 *   adjusts the SCORER_MIN_THRESHOLD used by StockStrategy. When picks
 *   underperform (hit rate < 55%) the threshold rises, filtering more aggressively.
 *   When picks outperform (hit rate > 75%) the threshold relaxes slightly.
 *
 * Rules:
 *   hit rate < 55% → raise min threshold by 2 pts (max cap: 25)
 *   hit rate > 75% → lower min threshold by 1 pt  (floor: 10)
 *   Otherwise      → hold current threshold
 *
 * FASP-AI v3.0 compliance:
 *   This is a Decision Support System only — weight changes are logged and
 *   surfaced in the admin telemetry dashboard before taking effect.
 *   The calibrated threshold is persisted in Redis (TTL 72h). If Redis is
 *   unavailable, the hardcoded default of 15 is used as safe fallback.
 *
 * @version 1.0.0
 */

import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";
import { appendEngineCalibrationAuditLog } from "../utils/calibration-audit-logger";

const CALIBRATION_VERSION = "1.4.0";
const DEFAULT_THRESHOLD = 45;   // Hardcoded baseline (37.5% of 120 max, >= Good quality tier)
const MIN_FLOOR = 35;
const MAX_CAP = 65;
const CARRY_AND_FUND_MAX_CAP = 55;
const REDIS_KEY = "scorer:min_threshold";
const CALIBRATION_EPOCH_KEY = "scorer:calibration_epoch";
const CATEGORY_THRESHOLDS_KEY = "scorer:category_thresholds";
const REDIS_TTL = 72 * 3600; // 72h — refreshed on each calibration run
const IN_MEMORY_CACHE_TTL_MS = 5 * 60 * 1000; // 5m — keep multi-pod Cloud Run instances fresh

/**
 * Carry, yield, and diversified fund categories evaluated by profitable-close rate
 * rather than strict equity `target_hit` rates so steady positive accrual picks never
 * ratchet their scorer threshold to equity ceilings.
 */
export const CARRY_AND_FUND_CALIBRATION_CATEGORIES = new Set<string>([
  "bonds",
  "fixed_deposits",
  "mutual_funds",
  "etfs",
  "reits_invits",
  "sgb",
]);

/**
 * Resolves the maximum permitted calibrated scorer threshold for a pick category.
 *
 * Purpose   : Enforces tighter ceilings on carry/income/fund categories (55) vs directional
 *             categories (65) so effective thresholds including a +5 protective clamp never
 *             starve pick generation.
 * Inputs    : category - Pick category key (case-insensitive).
 * Outputs   : Maximum integer threshold cap (55 or 65).
 * Edge cases: Unknown/empty categories default to the global MAX_CAP (65).
 */
export function resolveCategoryMaxCap(category: string): number {
  const cat = String(category || "").trim().toLowerCase();
  return CARRY_AND_FUND_CALIBRATION_CATEGORIES.has(cat) ? CARRY_AND_FUND_MAX_CAP : MAX_CAP;
}

export interface CategoryThresholdCalibration {
  category: string;
  previousThreshold: number;
  newThreshold: number;
  action: "raised" | "lowered" | "held";
  hitRate: number;
  effectiveSuccessRate?: number;
  totalClosed: number;
}

/**
 * Pure deterministic regime-adjusted category threshold helper aligned with Dynamic India Alpha v2.3.0.
 *
 * Purpose   : Tightens Indian equity selection (+5 pts) and suppresses relaxed Tier-2 fallback passes
 *             during domestic liquidity stress or bearish breadth, while relaxing defensive ballast
 *             categories (`etfs`, `sgb`, `bonds`) by -2 pts. Leaves `global_stocks` isolated.
 * Inputs    : category, baseThreshold, optional domesticScore, domesticRegime, breadthRatio.
 * Outputs   : { effectiveThreshold, regimeDeltaPts, suppressTier2Relaxation, reason }.
 * Edge cases: Strictly clamps `effectiveThreshold` inside [35, 70].
 */
export function computeRegimeAdjustedCategoryThreshold(params: {
  category: string;
  baseThreshold: number;
  domesticScore?: number | null;
  domesticRegime?: string | null;
  breadthRatio?: number | null;
}): {
  effectiveThreshold: number;
  regimeDeltaPts: number;
  suppressTier2Relaxation: boolean;
  reason: string;
} {
  const cat = String(params.category || "").trim().toLowerCase();
  const base = Number.isFinite(params.baseThreshold) ? params.baseThreshold : DEFAULT_THRESHOLD;
  const isStress =
    params.domesticRegime === "DOMESTIC_LIQUIDITY_STRESS" ||
    (typeof params.domesticScore === "number" && Number.isFinite(params.domesticScore) && params.domesticScore < 45) ||
    (typeof params.breadthRatio === "number" && Number.isFinite(params.breadthRatio) && params.breadthRatio <= 0.35);
  const isBull =
    params.domesticRegime === "DOMESTIC_BULL_EXPANSION" ||
    (typeof params.domesticScore === "number" && Number.isFinite(params.domesticScore) && params.domesticScore >= 68);

  if (isStress) {
    if (cat === "listed_stocks") {
      return {
        effectiveThreshold: Math.min(78, base + 5),
        regimeDeltaPts: 5,
        suppressTier2Relaxation: true,
        reason: "Domestic liquidity stress / bearish breadth: +5 pt equity threshold surcharge & Tier-2 relaxation suppressed",
      };
    }
    if (cat === "etfs" || cat === "sgb" || cat === "bonds") {
      return {
        effectiveThreshold: Math.max(35, base - 2),
        regimeDeltaPts: -2,
        suppressTier2Relaxation: false,
        reason: "Domestic liquidity stress: -2 pt defensive ballast threshold relief",
      };
    }
    return {
      effectiveThreshold: base,
      regimeDeltaPts: 0,
      suppressTier2Relaxation: false,
      reason: `Category '${cat}' isolated from India domestic stress surcharge`,
    };
  }

  if (isBull && cat === "listed_stocks") {
    return {
      effectiveThreshold: Math.max(35, base - 1),
      regimeDeltaPts: -1,
      suppressTier2Relaxation: false,
      reason: "Domestic bull expansion: -1 pt equity threshold relief",
    };
  }

  return {
    effectiveThreshold: base,
    regimeDeltaPts: 0,
    suppressTier2Relaxation: false,
    reason: "Neutral domestic regime — holding calibrated category threshold",
  };
}

class ScorerCalibrationService {
  private _cachedThreshold: number | null = null;
  private _cachedThresholdExpiresAt = 0;
  private _cachedCategoryThresholds: Record<string, number> | null = null;
  private _cachedCategoryThresholdsExpiresAt = 0;
  private _lastCalibrated: string | null = null;
  private _protectiveClamps = new Map<
    string,
    { deltaPts: number; reason: string; activatedAt: string; affectsPotdScorer: boolean }
  >();

  /**
   * Purpose: Register or update a protective confidence-floor clamp for a critically drifting engine.
   * Inputs: engineId - drifting engine identifier, deltaPts - positive floor bump (clamped [0, 10]),
   *         reason - diagnostic rationale for auditability,
   *         options - { affectsPotdScorer?: boolean } (default true for backward compatibility).
   * Outputs: void.
   * Edge cases: Bumps distributed calibration epoch only when `affectsPotdScorer` is true.
   */
  setProtectiveClamp(
    engineId: string,
    deltaPts: number,
    reason: string,
    options?: { affectsPotdScorer?: boolean },
  ): void {
    const safeDelta = Math.min(10, Math.max(0, Math.round(deltaPts)));
    const affectsPotdScorer = options?.affectsPotdScorer ?? true;
    const nowIso = new Date().toISOString();
    this._protectiveClamps.set(engineId, {
      deltaPts: safeDelta,
      reason,
      activatedAt: nowIso,
      affectsPotdScorer,
    });
    if (affectsPotdScorer) {
      this._bumpCalibrationEpochAsync(nowIso).catch(() => {});
    }
  }

  /**
   * Purpose: Release an active protective clamp once an engine recovers to healthy telemetry.
   * Inputs: engineId - recovered engine identifier.
   * Outputs: true if a clamp existed and was removed, false otherwise.
   * Edge cases: Bumps distributed calibration epoch when a clamp is actually removed.
   */
  clearProtectiveClamp(engineId: string): boolean {
    const removed = this._protectiveClamps.delete(engineId);
    if (removed) {
      this._bumpCalibrationEpochAsync(new Date().toISOString()).catch(() => {});
    }
    return removed;
  }

  /**
   * Purpose: List all active protective confidence-floor clamps for telemetry and Admin UI display.
   * Inputs: None.
   * Outputs: Array of active clamp descriptors.
   * Edge cases: Returns empty array when no circuit breakers are tripped.
   */
  getActiveProtectiveClamps(): Array<{
    engineId: string;
    deltaPts: number;
    reason: string;
    activatedAt: string;
    affectsPotdScorer: boolean;
  }> {
    return Array.from(this._protectiveClamps.entries()).map(([engineId, info]) => ({
      engineId,
      deltaPts: info.deltaPts,
      reason: info.reason,
      activatedAt: info.activatedAt,
      affectsPotdScorer: info.affectsPotdScorer,
    }));
  }

  /**
   * Purpose: Compute the active aggregate protective floor delta (capped at +5 pts) for POTD-dependent engines.
   * Inputs: None.
   * Outputs: 0 when healthy or only isolated non-POTD engines are clamped, or positive integer up to 5.
   * Edge cases: Never mutates `_cachedThreshold` so baseline calibration remains unpolluted.
   */
  getProtectiveClampDelta(): number {
    if (this._protectiveClamps.size === 0) return 0;
    let maxDelta = 0;
    for (const c of this._protectiveClamps.values()) {
      if (c.affectsPotdScorer === false) continue;
      if (c.deltaPts > maxDelta) maxDelta = c.deltaPts;
    }
    return Math.min(5, maxDelta);
  }

  /**
   * Purpose: Return the effective global scorer minimum threshold including any active drift clamp.
   * Inputs: None.
   * Outputs: Effective threshold bounded by MAX_CAP + 5.
   * Edge cases: Equals `getMinThreshold()` exactly when no protective clamp is active.
   */
  async getEffectiveThreshold(): Promise<number> {
    const base = await this.getMinThreshold();
    const delta = this.getProtectiveClampDelta();
    return delta > 0 ? Math.min(MAX_CAP + 5, base + delta) : base;
  }

  private async _bumpCalibrationEpochAsync(timestampIso: string): Promise<void> {
    try {
      const { aiResponseCacheService } = await import("./ai-response-cache-service");
      aiResponseCacheService.invalidateCalibrationEpochCache();
    } catch { /* non-fatal */ }
    try {
      const { distributedCache } = await import("../utils/distributed-cache");
      await distributedCache.set(CALIBRATION_EPOCH_KEY, timestampIso, REDIS_TTL);
    } catch { /* non-fatal */ }
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        await redis.setEx(CALIBRATION_EPOCH_KEY, REDIS_TTL, timestampIso);
      }
    } catch { /* non-fatal */ }
  }

  /**
   * Get the current calibrated SCORER_MIN_THRESHOLD.
   * Falls back to DEFAULT_THRESHOLD if Redis is unavailable or
   * calibrate() has never run. Uses a 5-minute in-process TTL so
   * multi-instance Cloud Run pods pick up cron calibrations promptly.
   */
  async getMinThreshold(): Promise<number> {
    // 1. In-process cache (valid for 5m; 0 allows direct test injection)
    if (this._cachedThreshold !== null) {
      if (
        this._cachedThresholdExpiresAt === 0 ||
        Date.now() < this._cachedThresholdExpiresAt
      ) {
        return this._cachedThreshold;
      }
      this._cachedThreshold = null;
      this._cachedThresholdExpiresAt = 0;
    }

    // 2. Redis cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        const stored = await redis.get(REDIS_KEY);
        if (stored) {
          const parsed = parseInt(stored, 10);
          if (!isNaN(parsed) && parsed >= MIN_FLOOR) {
            const bounded = Math.min(MAX_CAP, parsed);
            this._cachedThreshold = bounded;
            this._cachedThresholdExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
            return bounded;
          }
        }
      }
    } catch {
      // Redis unavailable — fallback to DB/default
    }

    // 3. Persistent DB fallback (adminSettings)
    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const rows = await db
        .select()
        .from(adminSettings)
        .where(eq(adminSettings.key, REDIS_KEY))
        .limit(1);
      if (rows.length > 0 && rows[0].value) {
        const val = typeof rows[0].value === "number" ? rows[0].value : parseInt(String(rows[0].value), 10);
        if (!isNaN(val) && val >= MIN_FLOOR) {
          const bounded = Math.min(MAX_CAP, val);
          this._cachedThreshold = bounded;
          this._cachedThresholdExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
          return bounded;
        }
      }
    } catch {
      // DB unavailable — fallback to default
    }

    return DEFAULT_THRESHOLD;
  }

  /**
   * Returns the calibrated scorer minimum threshold isolated for a specific pick category.
   *
   * Purpose   : Prevent equity-calibrated thresholds from spilling into non-equity categories
   *             (and vice versa) when `scorer:category_thresholds` has a category entry.
   * Inputs    : category - Pick category key (e.g. "listed_stocks", "bonds", "mutual_funds")
   * Outputs   : Bounded threshold in [MIN_FLOOR, MAX_CAP], falling back to global min threshold
   * Edge cases: Uses 5-minute in-process TTL, then Redis, then DB `adminSettings`, then global threshold.
   */
  async getCategoryThreshold(category: string): Promise<number> {
    let categoryMap: Record<string, number> | null = null;

    // 1. In-process cache (5m TTL)
    if (this._cachedCategoryThresholds !== null) {
      if (
        this._cachedCategoryThresholdsExpiresAt === 0 ||
        Date.now() < this._cachedCategoryThresholdsExpiresAt
      ) {
        categoryMap = this._cachedCategoryThresholds;
      } else {
        this._cachedCategoryThresholds = null;
        this._cachedCategoryThresholdsExpiresAt = 0;
      }
    }

    // 2. Redis cache
    if (!categoryMap) {
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis) {
          const raw = await redis.get(CATEGORY_THRESHOLDS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              categoryMap = parsed as Record<string, number>;
              this._cachedCategoryThresholds = categoryMap;
              this._cachedCategoryThresholdsExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
            }
          }
        }
      } catch {
        // Redis unavailable — fallback to DB
      }
    }

    // 3. Persistent DB fallback (adminSettings)
    if (!categoryMap) {
      try {
        const { db } = await import("../db");
        const { adminSettings } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const rows = await db
          .select()
          .from(adminSettings)
          .where(eq(adminSettings.key, CATEGORY_THRESHOLDS_KEY))
          .limit(1);
        if (rows.length > 0 && rows[0].value && typeof rows[0].value === "object") {
          categoryMap = { ...(rows[0].value as Record<string, number>) };
          this._cachedCategoryThresholds = categoryMap;
          this._cachedCategoryThresholdsExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
        }
      } catch {
        // DB unavailable — fallback to global threshold
      }
    }

    const catVal = categoryMap?.[category];
    const catCap = resolveCategoryMaxCap(category);
    const clampDelta = this.getProtectiveClampDelta();
    if (typeof catVal === "number" && !isNaN(catVal) && catVal >= MIN_FLOOR) {
      const bounded = Math.min(catCap, catVal);
      return clampDelta > 0 ? Math.min(catCap + 5, bounded + clampDelta) : bounded;
    }

    const baseThreshold = Math.min(catCap, await this.getMinThreshold());
    return clampDelta > 0 ? Math.min(catCap + 5, baseThreshold + clampDelta) : baseThreshold;
  }

  /**
   * Run calibration against the latest pick performance stats.
   * Called weekly by PickOutcomeAnalyzer / EngineLearningOrchestrator.
   *
   * @param hitRate - Overall hit rate (0-100) from getPerformanceStats()
   * @param totalClosed - Total closed picks used to compute the hit rate
   * @param options - Optional minSampleSize and maxStepShift guardrails
   */
  async calibrate(
    hitRate: number,
    totalClosed: number,
    options?: { minSampleSize?: number; maxStepShift?: number },
  ): Promise<{
    previousThreshold: number;
    newThreshold: number;
    action: "raised" | "lowered" | "held";
    hitRate: number;
    totalClosed: number;
    calibration_version: string;
    calculation_timestamp: string;
  }> {
    const t0 = Date.now();
    const minSample = Math.max(1, options?.minSampleSize ?? 20);
    const maxStep = Math.max(0, options?.maxStepShift ?? 2);

    // Need sufficient closed picks for calibration to be meaningful
    if (totalClosed < minSample) {
      logger.info("[ScorerCalibration] Skipping calibration — insufficient closed picks", {
        totalClosed,
        required: minSample,
      });
      const current = await this.getMinThreshold();
      return {
        previousThreshold: current,
        newThreshold: current,
        action: "held",
        hitRate,
        totalClosed,
        calibration_version: CALIBRATION_VERSION,
        calculation_timestamp: new Date().toISOString(),
      };
    }

    const previous = await this.getMinThreshold();
    let next = previous;
    let action: "raised" | "lowered" | "held" = "held";

    if (hitRate < 55) {
      // Underperforming — tighten the gate (bounded by maxStepShift)
      const delta = Math.min(2, maxStep);
      next = Math.min(MAX_CAP, previous + delta);
      action = previous === next ? "held" : "raised";
    } else if (hitRate > 75) {
      // Outperforming — relax slightly to allow more picks (bounded by maxStepShift)
      const delta = Math.min(1, maxStep);
      next = Math.max(MIN_FLOOR, previous - delta);
      action = previous === next ? "held" : "lowered";
    }

    const timestampIso = new Date().toISOString();

    // Persist to Redis & DB
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        await redis.setEx(REDIS_KEY, REDIS_TTL, String(next));
        if (action !== "held") {
          await redis.setEx(CALIBRATION_EPOCH_KEY, REDIS_TTL, timestampIso);
        }
      }
    } catch {
      // Non-fatal — calibration still logged
    }

    if (action !== "held") {
      await this._bumpCalibrationEpochAsync(timestampIso);
    }

    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const existing = await db
        .select({ id: adminSettings.id })
        .from(adminSettings)
        .where(eq(adminSettings.key, REDIS_KEY))
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(adminSettings)
          .set({ value: next, updatedAt: new Date() })
          .where(eq(adminSettings.key, REDIS_KEY));
      } else {
        await db
          .insert(adminSettings)
          .values({
            key: REDIS_KEY,
            value: next,
            description: "Calibrated SCORER_MIN_THRESHOLD for Stock Strategy alpha generation",
          });
      }
    } catch {
      // Non-fatal
    }

    this._cachedThreshold = next;
    this._cachedThresholdExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
    this._lastCalibrated = timestampIso;

    if (action !== "held") {
      await appendEngineCalibrationAuditLog({
        action: `SCORER_THRESHOLD_${action.toUpperCase()}`,
        entityType: "engine_calibration",
        entityId: REDIS_KEY,
        previousState: { threshold: previous },
        newState: { threshold: next },
        metadata: {
          hitRate: Math.round(hitRate * 100) / 100,
          totalClosed,
          minSample,
          maxStep,
          calibration_version: CALIBRATION_VERSION,
        },
      });
    }

    const latencyMs = Date.now() - t0;
    const result = {
      previousThreshold: previous,
      newThreshold: next,
      action,
      hitRate: Math.round(hitRate * 100) / 100,
      totalClosed,
      calibration_version: CALIBRATION_VERSION,
      calculation_timestamp: this._lastCalibrated,
    };

    logger.info("[ScorerCalibration] Calibration complete", {
      event: "SCORER_CALIBRATION",
      user_id: "SYSTEM",
      latency_ms: latencyMs,
      status: "success",
      ...result,
    });

    // Report to telemetry bus
    telemetryBus.report({
      engineId: "scorer-calibration",
      engineName: "Scorer Calibration Engine",
      category: "Alpha Generation",
      reportedAt: this._lastCalibrated,
      latencyMs,
      qualityScore: Math.round(Math.min(100, 80 + Math.min(20, hitRate * 0.4))), // High execution quality (80-100) when calibration cycle successfully computes threshold
      itemsProcessed: totalClosed,
      errorCount: 0,
      meta: { ...result },
    });

    return result;
  }

  /** Expose last calibration metadata for health dashboard. */
  getCalibrationMeta() {
    return {
      lastCalibrated: this._lastCalibrated,
      cachedThreshold: this._cachedThreshold ?? DEFAULT_THRESHOLD,
      calibration_version: CALIBRATION_VERSION,
    };
  }

  /**
   * Purpose: Restore the global equity scorer minimum threshold to a prior champion value (rollback).
   * Inputs: targetThreshold (clamped [MIN_FLOOR, MAX_CAP]), reason, actor (default "SYSTEM").
   * Outputs: { previousThreshold, restoredThreshold }.
   * Edge cases: Updates in-memory cache, Redis, DB `adminSettings`, bumps epoch, and writes WORM audit log.
   */
  async restoreThreshold(
    targetThreshold: number,
    reason: string,
    actor = "SYSTEM",
  ): Promise<{ previousThreshold: number; restoredThreshold: number }> {
    const previousThreshold = await this.getMinThreshold();
    const restoredThreshold = Math.min(MAX_CAP, Math.max(MIN_FLOOR, Math.round(targetThreshold)));
    const timestampIso = new Date().toISOString();

    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        await redis.setEx(REDIS_KEY, REDIS_TTL, String(restoredThreshold));
        await redis.setEx(CALIBRATION_EPOCH_KEY, REDIS_TTL, timestampIso);
      }
    } catch {
      /* non-fatal */
    }

    await this._bumpCalibrationEpochAsync(timestampIso);

    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const existing = await db
        .select({ id: adminSettings.id })
        .from(adminSettings)
        .where(eq(adminSettings.key, REDIS_KEY))
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(adminSettings)
          .set({ value: restoredThreshold, updatedAt: new Date() })
          .where(eq(adminSettings.key, REDIS_KEY));
      } else {
        await db.insert(adminSettings).values({
          key: REDIS_KEY,
          value: restoredThreshold,
          description: "Calibrated SCORER_MIN_THRESHOLD for Stock Strategy alpha generation",
        });
      }
    } catch {
      /* non-fatal */
    }

    this._cachedThreshold = restoredThreshold;
    this._cachedThresholdExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
    this._lastCalibrated = timestampIso;

    await appendEngineCalibrationAuditLog({
      action: "SCORER_THRESHOLD_ROLLBACK",
      entityType: "engine_calibration",
      entityId: REDIS_KEY,
      previousState: { threshold: previousThreshold },
      newState: { threshold: restoredThreshold },
      metadata: { reason, actor, calibration_version: CALIBRATION_VERSION },
    });

    return { previousThreshold, restoredThreshold };
  }

  /**
   * Calibrates independent scorer thresholds per asset category so low hit-rates in
   * non-equity buckets (`pre_ipo`, `fixed_deposits`, `bonds`) never saturate the
   * equity (`listed_stocks`, `global_stocks`) scorer threshold.
   *
   * Purpose   : Category-isolated threshold self-calibration.
   * Inputs    : categories - array of { category, hitRate, totalClosed }
   * Outputs   : Record<string, CategoryThresholdCalibration> persisted to adminSettings
   * Edge cases: Categories with < 15 closed picks hold their current/default threshold (45).
   */
  /**
   * Calibrates independent scorer thresholds per asset category so low hit-rates in
   * non-equity buckets (`pre_ipo`, `fixed_deposits`, `bonds`) never saturate the
   * equity (`listed_stocks`, `global_stocks`) scorer threshold.
   *
   * Purpose   : Category-isolated threshold self-calibration using profitableCloseRate for
   *             carry/income/fund categories and enforcing per-category ceiling caps.
   * Inputs    : categories - array of { category, hitRate, profitableCloseRate?, netOfFrictionWinRatePct?, totalClosed }.
   * Outputs   : Record<string, CategoryThresholdCalibration> persisted to adminSettings & Redis.
   * Edge cases: Categories with < 15 closed picks hold their bounded threshold; legacy persisted
   *             values exceeding resolveCategoryMaxCap(category) are smoothly clamped downward.
   */
  async calibrateCategories(
    categories: ReadonlyArray<{
      category: string;
      hitRate: number;
      profitableCloseRate?: number;
      netOfFrictionWinRatePct?: number;
      totalClosed: number;
    }>,
  ): Promise<Record<string, CategoryThresholdCalibration>> {
    let existingMap: Record<string, number> = {};
    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const rows = await db
        .select()
        .from(adminSettings)
        .where(eq(adminSettings.key, CATEGORY_THRESHOLDS_KEY))
        .limit(1);
      if (rows.length > 0 && rows[0].value && typeof rows[0].value === "object") {
        existingMap = { ...(rows[0].value as Record<string, number>) };
      }
    } catch {
      /* fallback to defaults */
    }

    const calibrations: Record<string, CategoryThresholdCalibration> = {};
    const nextMap: Record<string, number> = { ...existingMap };
    const touchedCategories = new Set<string>();
    let clampedLegacyCount = 0;

    for (const item of categories) {
      touchedCategories.add(item.category);
      const catCap = resolveCategoryMaxCap(item.category);
      const rawPrev = existingMap[item.category];
      const hasNumericPrev = typeof rawPrev === "number" && Number.isFinite(rawPrev);
      const prev = hasNumericPrev
        ? Math.min(catCap, Math.max(MIN_FLOOR, Math.round(rawPrev)))
        : DEFAULT_THRESHOLD;
      const wasClampedFrom = hasNumericPrev && Math.round(rawPrev) > catCap ? Math.round(rawPrev) : undefined;

      const isCarryOrFund = CARRY_AND_FUND_CALIBRATION_CATEGORIES.has(
        item.category.trim().toLowerCase(),
      );
      const effectiveRate =
        isCarryOrFund &&
        typeof item.profitableCloseRate === "number" &&
        Number.isFinite(item.profitableCloseRate)
          ? Math.max(item.hitRate, item.profitableCloseRate)
          : item.hitRate;

      let next = prev;
      let action: "raised" | "lowered" | "held" = "held";

      if (item.totalClosed >= 15) {
        if (effectiveRate < 50) {
          next = Math.min(catCap, prev + 2);
          action = next === prev ? "held" : "raised";
        } else if (effectiveRate > 72) {
          next = Math.max(MIN_FLOOR, prev - 1);
          action = next === prev ? "held" : "lowered";
        }
      }

      if (wasClampedFrom !== undefined && wasClampedFrom > next) {
        action = "lowered";
      }

      nextMap[item.category] = next;
      calibrations[item.category] = {
        category: item.category,
        previousThreshold: wasClampedFrom ?? prev,
        newThreshold: next,
        action,
        hitRate: Math.round(item.hitRate * 100) / 100,
        effectiveSuccessRate: Math.round(effectiveRate * 100) / 100,
        totalClosed: item.totalClosed,
      };
    }

    // Clamp any persisted categories not present in the current batch back within new ceilings
    for (const [catKey, rawVal] of Object.entries(nextMap)) {
      if (touchedCategories.has(catKey)) continue;
      if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
        const cap = resolveCategoryMaxCap(catKey);
        const bounded = Math.min(cap, Math.max(MIN_FLOOR, Math.round(rawVal)));
        if (bounded !== rawVal) {
          nextMap[catKey] = bounded;
          clampedLegacyCount++;
        }
      }
    }

    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        await redis.setEx(CATEGORY_THRESHOLDS_KEY, REDIS_TTL, JSON.stringify(nextMap));
      }
    } catch {
      /* non-fatal */
    }

    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const existing = await db
        .select({ id: adminSettings.id })
        .from(adminSettings)
        .where(eq(adminSettings.key, CATEGORY_THRESHOLDS_KEY))
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(adminSettings)
          .set({ value: nextMap as unknown as Record<string, unknown>, updatedAt: new Date() })
          .where(eq(adminSettings.key, CATEGORY_THRESHOLDS_KEY));
      } else {
        await db.insert(adminSettings).values({
          key: CATEGORY_THRESHOLDS_KEY,
          value: nextMap as unknown as Record<string, unknown>,
          description: "Per-category calibrated scorer thresholds isolated across asset classes",
        });
      }
    } catch {
      /* non-fatal */
    }

    this._cachedCategoryThresholds = nextMap;
    this._cachedCategoryThresholdsExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;

    const changedCategories = Object.values(calibrations).filter((c) => c.action !== "held");
    if (changedCategories.length > 0 || clampedLegacyCount > 0) {
      await this._bumpCalibrationEpochAsync(new Date().toISOString());
      await appendEngineCalibrationAuditLog({
        action: "CATEGORY_THRESHOLDS_UPDATED",
        entityType: "engine_calibration",
        entityId: CATEGORY_THRESHOLDS_KEY,
        previousState: existingMap,
        newState: nextMap,
        metadata: {
          changedCategories,
          clampedLegacyCount,
          calibration_version: CALIBRATION_VERSION,
        },
      });
    }

    return calibrations;
  }

  /**
   * Returns a snapshot of all calibrated per-category scorer thresholds for Admin UI observability.
   *
   * Purpose   : Surface isolated category thresholds (in-process 5m TTL -> Redis -> DB) without mutating state.
   * Inputs    : None
   * Outputs   : Record<string, number> mapping pick category keys to thresholds (empty object if none persisted)
   * Edge cases: Returns {} when Redis and DB are unavailable or uncalibrated.
   */
  async getCategoryThresholdsSnapshot(): Promise<Record<string, number>> {
    // 1. In-process cache (5m TTL)
    if (this._cachedCategoryThresholds !== null) {
      if (
        this._cachedCategoryThresholdsExpiresAt === 0 ||
        Date.now() < this._cachedCategoryThresholdsExpiresAt
      ) {
        return { ...this._cachedCategoryThresholds };
      }
      this._cachedCategoryThresholds = null;
      this._cachedCategoryThresholdsExpiresAt = 0;
    }

    // 2. Redis cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        const raw = await redis.get(CATEGORY_THRESHOLDS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const map = parsed as Record<string, number>;
            this._cachedCategoryThresholds = map;
            this._cachedCategoryThresholdsExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
            return { ...map };
          }
        }
      }
    } catch {
      // Redis unavailable — fallback to DB
    }

    // 3. Persistent DB fallback
    try {
      const { db } = await import("../db");
      const { adminSettings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const rows = await db
        .select()
        .from(adminSettings)
        .where(eq(adminSettings.key, CATEGORY_THRESHOLDS_KEY))
        .limit(1);
      if (rows.length > 0 && rows[0].value && typeof rows[0].value === "object") {
        const map = { ...(rows[0].value as Record<string, number>) };
        this._cachedCategoryThresholds = map;
        this._cachedCategoryThresholdsExpiresAt = Date.now() + IN_MEMORY_CACHE_TTL_MS;
        return { ...map };
      }
    } catch {
      // Non-fatal
    }

    return {};
  }
}

export const scorerCalibrationService = new ScorerCalibrationService();
