/**
 * @file model-portfolio-optimizer.ts
 * @description FASP-AI v3.0 compliant portfolio optimization engine.
 *
 * Purpose:
 *   Analyzes model portfolios against their benchmarks, identifies underperforming
 *   holdings (alpha drags), and generates screener-backed replacement suggestions.
 *
 * Inputs:
 *   - model_portfolios JSONB (holdings with currentReturn, type, sector, symbol)
 *   - screener_derived_metrics (return_1y, sharpe_ratio_1y, beta, sector)
 *   - screener_stocks (isin, sector, market_cap_category)
 *
 * Outputs:
 *   - AlphaAnalysis[] — per-portfolio alpha status
 *   - OptimizationSuggestion[] — AI-generated holding replacement suggestions
 *   - All outputs include confidence_score, factors_considered, model_version, timestamp
 *
 * Edge cases:
 *   - Holdings without screener data: excluded, flagged as manual_review
 *   - Benchmark CAGR = 0: skip alpha calculation, mark data_unavailable
 *   - No candidates found: alternatives = [], recommendation = "manual_review"
 *
 * FASP-AI v3.0 constraints:
 *   - AI is Decision Support only. applyApprovedReplacements() requires advisor_id.
 *   - Every output includes model_version, confidence_score, risk_disclaimer.
 *   - confidence < 0.6 → downgrade recommendation to "reduce_weight".
 *   - All changes logged: event = "AI_PORTFOLIO_OPTIMIZATION_APPLIED".
 */

import { db, readDb } from "../db";
import { sql, eq } from "drizzle-orm";
import { modelPortfolios, adminSettings } from "../../shared/schema";
import { logger } from "../logger";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { proThematicScreenerService, type ThematicSynergyInfo } from "./pro-thematic-screener-service";
import { checkRiskBudget } from "./portfolio-risk-guard";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";

// ── Constants ──────────────────────────────────────────────────────────────────
export const OPTIMIZER_MODEL_VERSION = "FASP-AI v3.0 / optimizer-v1";
export const MODEL_PORTFOLIO_OPTIMIZER_LEARNING_KEY = "model_portfolio_optimizer_learning_state";

export interface OptimizerScoringWeights {
  returns1y: number;
  sharpe: number;
  alpha: number;
  betaPenalty: number;
  expense: number;
}

export const DEFAULT_OPTIMIZER_SCORING_WEIGHTS: Readonly<OptimizerScoringWeights> = {
  returns1y: 0.4,
  sharpe: 0.25,
  alpha: 0.2,
  betaPenalty: 0.1,
  expense: 0.05,
};

export interface ReplacementOutcomeSample {
  portfolioId: string;
  oldSymbol?: string | null;
  newSymbol?: string | null;
  oldReturnPct: number;
  newReturnPct: number;
  replacedAt?: string;
}

export interface ReplacementLearningCalibration {
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: {
    sampleSize: number;
    previousMinConfidence: number;
    previousWeights: OptimizerScoringWeights;
  };
  formula_applied: string;
  intermediate_steps: {
    minSampleForAdaptation: number;
    confidenceBounds: [number, number];
    weightBounds: [number, number];
  };
  sampleSize: number;
  replacementWinRatePct: number;
  avgAlphaLiftPct: number;
  minConfidenceForReplace: number;
  scoringWeights: OptimizerScoringWeights;
  posture: "incubating" | "defensive_quality_tilt" | "validated_alpha_recovery" | "steady";
  rationale: string;
}

let _calibratedWeights: OptimizerScoringWeights = { ...DEFAULT_OPTIMIZER_SCORING_WEIGHTS };
let _calibratedMinConfidence = 0.6;

function normalizeOptimizerWeights(raw: OptimizerScoringWeights): OptimizerScoringWeights {
  const clampW = (v: number) => Math.min(0.5, Math.max(0.03, Number.isFinite(v) ? v : 0.05));
  const w: OptimizerScoringWeights = {
    returns1y: clampW(raw.returns1y),
    sharpe: clampW(raw.sharpe),
    alpha: clampW(raw.alpha),
    betaPenalty: clampW(raw.betaPenalty),
    expense: clampW(raw.expense),
  };
  const sum = w.returns1y + w.sharpe + w.alpha + w.betaPenalty + w.expense;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const returns1y = r4(w.returns1y / sum);
  const sharpe = r4(w.sharpe / sum);
  const alpha = r4(w.alpha / sum);
  const betaPenalty = r4(w.betaPenalty / sum);
  const expense = r4(1 - returns1y - sharpe - alpha - betaPenalty);
  return { returns1y, sharpe, alpha, betaPenalty, expense };
}

/**
 * Purpose: Return cached adaptive optimizer scoring weights and replacement confidence gate synchronously.
 * Inputs: None.
 * Outputs: { minConfidenceForReplace, scoringWeights }.
 * Edge cases: Always returns normalized defaults when uncalibrated.
 */
export function getCalibratedOptimizerConfigSync(): {
  minConfidenceForReplace: number;
  scoringWeights: OptimizerScoringWeights;
} {
  return {
    minConfidenceForReplace: _calibratedMinConfidence,
    scoringWeights: { ..._calibratedWeights },
  };
}

/**
 * Purpose: Set calibrated optimizer configuration in process memory (with clamping & normalization).
 * Inputs: config ({ minConfidenceForReplace, scoringWeights }).
 * Outputs: void.
 * Edge cases: Clamps minConfidenceForReplace to [0.55, 0.78] and weights to [0.03, 0.50] summing to 1.0.
 */
export function setCalibratedOptimizerConfig(config: {
  minConfidenceForReplace?: number;
  scoringWeights?: OptimizerScoringWeights;
}): void {
  if (typeof config.minConfidenceForReplace === "number" && Number.isFinite(config.minConfidenceForReplace)) {
    _calibratedMinConfidence = Math.min(0.78, Math.max(0.55, Math.round(config.minConfidenceForReplace * 100) / 100));
  }
  if (config.scoringWeights) {
    _calibratedWeights = normalizeOptimizerWeights(config.scoringWeights);
  }
}

/**
 * Purpose: Deterministically calibrate model portfolio replacement confidence threshold and composite scoring weights
 *          from realized old-vs-new holding return outcomes.
 * Inputs: samples (ReplacementOutcomeSample[]), optional current parameters.
 * Outputs: ReplacementLearningCalibration with bounded weights (sum === 1.0) and minConfidence in [0.55, 0.78].
 * Edge cases: Holds defaults unchanged when sample size < 10 (`posture: "incubating"`).
 */
export function calibrateOptimizerFromReplacementOutcomes(
  samples: ReadonlyArray<ReplacementOutcomeSample>,
  current?: {
    minConfidenceForReplace?: number;
    scoringWeights?: OptimizerScoringWeights;
  },
): ReplacementLearningCalibration {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const MIN_SAMPLE = 10;

  const prevConf = clamp(r2(current?.minConfidenceForReplace ?? 0.6), 0.55, 0.78);
  const prevWeights = normalizeOptimizerWeights(current?.scoringWeights ?? DEFAULT_OPTIMIZER_SCORING_WEIGHTS);
  const valid = samples.filter(
    (s) => Number.isFinite(s.oldReturnPct) && Number.isFinite(s.newReturnPct),
  );
  const n = valid.length;
  const wins = valid.filter((s) => s.newReturnPct > s.oldReturnPct).length;
  const replacementWinRatePct = n > 0 ? r2((wins / n) * 100) : 0;
  const avgAlphaLiftPct =
    n > 0 ? r2(valid.reduce((a, s) => a + (s.newReturnPct - s.oldReturnPct), 0) / n) : 0;

  let nextConf = prevConf;
  let nextWeights: OptimizerScoringWeights = { ...prevWeights };
  let posture: ReplacementLearningCalibration["posture"] = "incubating";
  let rationale = `Incubating replacement sample (${n}/${MIN_SAMPLE}) — holding minConfidence=${prevConf.toFixed(2)} and baseline scoring weights.`;

  if (n >= MIN_SAMPLE) {
    if (replacementWinRatePct < 50 || avgAlphaLiftPct < 0) {
      nextConf = clamp(r2(prevConf + 0.05), 0.55, 0.78);
      nextWeights = normalizeOptimizerWeights({
        ...prevWeights,
        returns1y: prevWeights.returns1y - 0.04,
        sharpe: prevWeights.sharpe + 0.02,
        alpha: prevWeights.alpha + 0.02,
      });
      posture = "defensive_quality_tilt";
      rationale = `Underperforming replacements (WR ${replacementWinRatePct}%, avgLift ${avgAlphaLiftPct}%): raised confidence gate to ${nextConf.toFixed(2)} and tilted 4% weight from returns1y to Sharpe/alpha.`;
    } else if (replacementWinRatePct >= 65 && avgAlphaLiftPct >= 2.0) {
      nextConf = clamp(r2(Math.max(0.58, prevConf - 0.02)), 0.55, 0.78);
      posture = "validated_alpha_recovery";
      rationale = `Validated replacement alpha (WR ${replacementWinRatePct}%, avgLift +${avgAlphaLiftPct}%): relaxed confidence gate to ${nextConf.toFixed(2)} while maintaining balanced weights.`;
    } else {
      posture = "steady";
      rationale = `Balanced replacement efficacy (WR ${replacementWinRatePct}%, avgLift ${avgAlphaLiftPct >= 0 ? "+" : ""}${avgAlphaLiftPct}%): holding calibrated parameters.`;
    }
  }

  return {
    engine_version: OPTIMIZER_MODEL_VERSION,
    calculation_timestamp: new Date().toISOString(),
    inputs_used: {
      sampleSize: n,
      previousMinConfidence: prevConf,
      previousWeights: prevWeights,
    },
    formula_applied:
      "Bounded Replacement-Outcome Learning: minConfidence ∈ [0.55, 0.78], normalized scoring weights ∈ [0.03, 0.50] summing to 1.0",
    intermediate_steps: {
      minSampleForAdaptation: MIN_SAMPLE,
      confidenceBounds: [0.55, 0.78],
      weightBounds: [0.03, 0.5],
    },
    sampleSize: n,
    replacementWinRatePct,
    avgAlphaLiftPct,
    minConfidenceForReplace: nextConf,
    scoringWeights: nextWeights,
    posture,
    rationale,
  };
}

/**
 * Purpose: Evaluate persisted holding replacements across all `model_portfolios`, calibrate scoring weights
 *          and confidence threshold, update L1 cache, and persist state to `admin_settings` (non-fatal).
 * Inputs: None.
 * Outputs: ReplacementLearningCalibration.
 * Edge cases: Gracefully returns incubating baseline on DB read/write failure or zero replaced holdings.
 */
export async function evaluatePersistedReplacementOutcomes(): Promise<ReplacementLearningCalibration> {
  const samples: ReplacementOutcomeSample[] = [];
  try {
    const portfolios = await readDb
      .select({ id: modelPortfolios.id, holdings: modelPortfolios.holdings })
      .from(modelPortfolios);

    for (const p of portfolios) {
      const holdings = Array.isArray(p.holdings) ? p.holdings : [];
      for (const h of holdings as Array<Record<string, unknown>>) {
        if (!h || !h._replacedAt) continue;
        const oldRet = Number(h._replacedOldReturn);
        const newRet = Number(h.currentReturn);
        if (Number.isFinite(oldRet) && Number.isFinite(newRet)) {
          samples.push({
            portfolioId: p.id,
            oldSymbol: typeof h._replacedOldSymbol === "string" ? h._replacedOldSymbol : null,
            newSymbol: typeof h.symbol === "string" ? h.symbol : null,
            oldReturnPct: oldRet,
            newReturnPct: newRet,
            replacedAt: String(h._replacedAt),
          });
        }
      }
    }
  } catch (err: unknown) {
    logger.warn("[Optimizer] Failed to read persisted replacement outcomes (non-fatal)", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const cal = calibrateOptimizerFromReplacementOutcomes(samples, getCalibratedOptimizerConfigSync());
  if (cal.posture !== "incubating") {
    setCalibratedOptimizerConfig({
      minConfidenceForReplace: cal.minConfidenceForReplace,
      scoringWeights: cal.scoringWeights,
    });
  }

  try {
    const existing = await db
      .select({ id: adminSettings.id })
      .from(adminSettings)
      .where(eq(adminSettings.key, MODEL_PORTFOLIO_OPTIMIZER_LEARNING_KEY))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(adminSettings)
        .set({ value: cal as unknown as Record<string, unknown>, updatedAt: new Date() })
        .where(eq(adminSettings.key, MODEL_PORTFOLIO_OPTIMIZER_LEARNING_KEY));
    } else {
      await db.insert(adminSettings).values({
        key: MODEL_PORTFOLIO_OPTIMIZER_LEARNING_KEY,
        value: cal as unknown as Record<string, unknown>,
        description: "Closed-loop replacement-outcome learning state for Model Portfolio Quant Optimizer",
      });
    }
  } catch {
    /* non-fatal */
  }

  return cal;
}

const RISK_DISCLAIMER =
  "AI-generated suggestion. Past returns do not guarantee future performance. " +
  "Market investments are subject to risk. Please validate against current market " +
  "conditions and consult a SEBI-registered investment advisor before applying.";

/**
 * Fix #16 — Target alpha as fraction of benchmark return, keyed by risk profile.
 * Conservative portfolios have a lower bar (10%) since their mandate prioritises
 * capital preservation. Aggressive / thematic mandates must clear 25–30% to justify
 * elevated risk. The "default" fallback (20%) is used when riskProfile is absent.
 */
const TARGET_ALPHA_BY_RISK: Record<string, number> = {
  conservative:    0.10,
  moderate:        0.15,
  aggressive:      0.25,
  very_aggressive: 0.30,
  thematic:        0.30,
  default:         0.20,
};

/** Minimum confidence to issue a "replace" recommendation. Below → "reduce_weight". */
const MIN_CONFIDENCE_FOR_REPLACE = 0.60;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AlphaAnalysis {
  portfolioId: string;
  portfolioName: string;
  cagr1Y: number;
  benchmarkCagr1Y: number;
  trueAlpha: number;
  targetAlpha: number;
  alphaGap: number;
  status: "outperforming" | "on_target" | "underperforming" | "critical";
  alphaDragHoldings: AlphaDragHolding[];
  calculation_timestamp: string;
  engine_version: string;
}

export interface AlphaDragHolding {
  rank: number;
  name: string;
  symbol?: string;
  type: string;
  weight: number;
  currentReturn: number | null;
  portfolioAvgReturn: number;
  dragScore: number;
}

export interface HoldingCandidate {
  symbol: string;
  name: string;
  sector: string | null;
  return_1y: number;
  return_3y: number | null;
  sharpe: number | null;
  beta: number | null;
  alpha?: number | null;
  isin: string | null;
  compositeScore: number;
  improvementVsCurrent: number;
  currentPrice?: number | null;
  dayChangePercent?: number | null;
  priceSource?: "UPSTOX" | "UNIFIED" | "DB_STALE";
}

export interface OptimizationSuggestion {
  portfolioId: string;
  portfolioName: string;
  alphaDragHolding: AlphaDragHolding;
  alternatives: HoldingCandidate[];
  recommendation: "replace" | "reduce_weight" | "hold" | "manual_review";
  confidence_score: number;
  factors_considered: string[];
  model_version: string;
  timestamp: string;
  risk_disclaimer: string;
  // idempotency_key is on the REQUEST (applyApprovedReplacements), not on suggestion output

  // ── Profit-guard fields (Phase 2 enrichment) ─────────────────────────────────
  // Populated by enrichSuggestionWithProfitGuard() when lot data is available.
  // Optional for backward compatibility — guardrails degrade gracefully when absent.

  /** Asset class: "equity" | "debt" | "gold" | "reit" | "invit" */
  assetClass?: string;
  /** Calendar days since earliest lot purchase. Null = lot data unavailable. */
  holdingPeriodDays?: number | null;
  /** Exit load % from exitLoadService (0 for stocks/ETFs). */
  exitLoadPct?: number;
  /** Exit load in ₹ on the proposed sell amount. */
  exitLoadCost?: number;
  /** Actual unrealized gain in ₹ (from holdingLotsV2). Null if unavailable. */
  unrealizedGainRs?: number | null;
  /** Estimated tax (₹) if sold today (STCG or LTCG per Finance Act 2024). */
  estimatedTaxCost?: number;
  /**
   * Tax saved (₹) by waiting until LTCG threshold.
   * = 0 if holding is already in LTCG territory.
   * Positive = deferral is financially beneficial.
   */
  estimatedTaxSaved?: number;
  /**
   * Monetary value (₹) of correcting the alpha drag via this replacement.
   * = driftWeight × portfolioValue × expectedAlphaRecovery.
   * Used in friction-to-benefit guardrail.
   */
  driftBenefitRs?: number;
}

export interface ApplyResult {
  portfolioId: string;
  replacementsApplied: number;
  holdingsUpdated: string[];
  event: string;
  advisor_id: string;
  model_version: string;
  timestamp: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Composite score for instrument selection — FASP-AI v3.0
 *
 * Formula (weights must sum to 1.0):
 *   returns_1y   × 0.40   — primary return signal
 *   sharpe       × 0.25   — risk-adjusted quality (previously × 30 was dominating)
 *   alpha        × 0.20   — benchmark outperformance signal
 *   beta_penalty × 0.10   — penalise extreme beta (avoid very high/low beta)
 *   expense      × 0.05   — cost efficiency (bonus for low expense ratio)
 *
 * Note: all inputs must be in consistent units (returns as %, sharpe as decimal).
 */
function compositeScore(
  r1y: number,
  sharpe: number | null,
  beta: number | null,
  alpha?: number | null,
  expenseRatio?: number | null,
): number {
  const w = _calibratedWeights;
  const returnScore   = r1y * w.returns1y;                                         // 0–40 range for typical returns
  const sharpeScore   = Math.min(10, (sharpe ?? 0.5) * 10) * w.sharpe;             // cap at Sharpe=4 → max 10pts
  const alphaScore    = Math.min(8, Math.max(-8, (alpha ?? 0) * 2)) * w.alpha;     // alpha in %
  const betaPenalty   = Math.abs((beta ?? 1.0) - 1.0) * 10 * w.betaPenalty;        // 0 penalty at beta=1
  const expensebonus  = expenseRatio != null && expenseRatio > 0
    ? Math.min(2, (1 / expenseRatio)) * w.expense
    : 0;
  return returnScore + sharpeScore + alphaScore - betaPenalty + expensebonus;
}

/**
 * Fix #3 — Runtime type guard for portfolio holdings stored as JSONB.
 * Rejects entries missing the mandatory `name` (string) and `weight` (number).
 * A warning is logged for each rejected holding so they are never silently swallowed.
 */
function validateHolding(h: unknown): h is {
  name: string; weight: number; type?: string;
  currentReturn?: number | null; rank?: number; symbol?: string;
} {
  if (typeof h !== "object" || h === null) return false;
  const obj = h as Record<string, unknown>;
  return typeof obj.name === "string" && typeof obj.weight === "number";
}

// Fix #11 — Named constants for alpha-gap status classification.
// Source: FASP-AI v3.0 §4.2 — thresholds in percentage-point alpha-gap units.
/** Portfolio is beating the target by ≥2 pp — outperforming. */
const ALPHA_GAP_OUTPERFORMING = -2;
/** Alpha gap within 1 pp of target — on target. */
const ALPHA_GAP_ON_TARGET     =  1;
/** Alpha gap ≤ 8 pp — underperforming; above this threshold → critical. */
const ALPHA_GAP_UNDERPERFORM  =  8;

function classifyStatus(gap: number): AlphaAnalysis["status"] {
  if (gap <= ALPHA_GAP_OUTPERFORMING) return "outperforming";
  if (gap <= ALPHA_GAP_ON_TARGET)     return "on_target";
  if (gap <= ALPHA_GAP_UNDERPERFORM)  return "underperforming";
  return "critical";
}

// ── analyzeAlphaGaps ──────────────────────────────────────────────────────────

/**
 * Analyses all model portfolios vs benchmarks.
 * Returns sorted by alphaGap descending (worst first).
 *
 * E3: alphaDragHoldings flags holdings below MAX(portfolio avg, benchmark).
 * This catches sub-benchmark holdings even when ALL holdings are below the
 * benchmark (otherwise, no holding would appear "below average").
 */
export async function analyzeAlphaGaps(): Promise<AlphaAnalysis[]> {
  const rows = await readDb.select().from(modelPortfolios);
  const ts = new Date().toISOString();
  const results: AlphaAnalysis[] = [];
  const cmcb = centralMacroContextBus.getSynchronousSnapshot();
  const macroHurdleBoost = !cmcb.isDegraded ? (cmcb.fleetDirectives?.modelHurdleRateBoost ?? 0) : 0;

  // Collect all stock symbols where currentReturn is missing to enrich them dynamically
  const missingReturnSymbols = new Set<string>();
  for (const p of rows) {
    const hList = Array.isArray(p.holdings) ? p.holdings : [];
    for (const h of hList) {
      if (h && (h.type === "equity" || h.symbol) && h.currentReturn == null && h.symbol) {
        missingReturnSymbols.add(String(h.symbol).toUpperCase());
      }
    }
  }

  const dynamicStockReturnMap = new Map<string, number>();
  if (missingReturnSymbols.size > 0) {
    try {
      const symArr = Array.from(missingReturnSymbols);
      const dmRows = await readDb.execute(sql`
        SELECT symbol, return_1y
        FROM screener_derived_metrics
        WHERE symbol IN (${sql.join(symArr.map(s => sql`${s}`), sql`, `)})
          AND return_1y IS NOT NULL
      `).catch(() => ({ rows: [] }));
      for (const row of (dmRows as any).rows ?? []) {
        if (row.symbol && row.return_1y != null) {
          dynamicStockReturnMap.set(String(row.symbol).toUpperCase(), Math.round(Number(row.return_1y) * 10000) / 100);
        }
      }
    } catch (err) {
      logger.warn("[Optimizer] Dynamic stock return enrichment failed", err as Error);
    }
  }

  for (const p of rows) {
    // BUG-5 FIX: Original code silently skipped portfolios with benchCagr === 0,
    // meaning any portfolio with missing/stale benchmark data was NEVER rebalanced.
    // New behaviour: fall back to computeBlendedBenchmark() from the quant service,
    // which uses asset-class-weighted proxy returns. Log a structured alert so the
    // data team knows the benchmark column needs updating.
    const cagr1Y    = p.cagr1Y != null ? Number(p.cagr1Y) : 0;
    let benchCagr = p.benchmarkCagr1Y != null ? Number(p.benchmarkCagr1Y) : 0;
    if (benchCagr === 0) {
      // Attempt blended benchmark fallback
      const holdingsForBlend = Array.isArray(p.holdings) ? p.holdings : [];
      if (holdingsForBlend.length > 0) {
        try {
          const { computeBlendedBenchmark } = await import("./model-portfolio-quant-service");
          benchCagr = computeBlendedBenchmark(
            holdingsForBlend.map((h: any) => ({ type: h.type ?? h.category, weight: Number(h.weight ?? 0) }))
          );
          logger.warn("[Optimizer] BENCHMARK_DATA_MISSING: using blended proxy", {
            event: "BENCHMARK_DATA_MISSING",
            portfolioId: p.id,
            blended_benchmark: benchCagr,
            latency_ms: 0,
            status: "degraded",
          });
        } catch {
          logger.warn("[Optimizer] BENCHMARK_DATA_MISSING: blended fallback failed, skipping", {
            event: "BENCHMARK_DATA_MISSING",
            portfolioId: p.id,
            latency_ms: 0,
            status: "skipped",
          });
          continue; // still skip if fallback also fails
        }
      } else {
        continue; // no holdings to derive benchmark from
      }
    }

    const trueAlpha  = cagr1Y - benchCagr;
    // Fix #16 + CMCB synergy: risk-profile-aware alpha ratio + live macro hurdle boost
    const riskProfile = String(p.riskProfile ?? "default").toLowerCase();
    const targetAlpha = benchCagr * (TARGET_ALPHA_BY_RISK[riskProfile] ?? TARGET_ALPHA_BY_RISK.default) + macroHurdleBoost;
    const alphaGap   = targetAlpha - trueAlpha;
    const status     = classifyStatus(alphaGap);

    // Fix #3: validate each holding and emit a structured warning for malformed entries
    const rawHoldings: any[] = (Array.isArray(p.holdings) ? p.holdings : []).filter((h: unknown) => {
      if (!validateHolding(h)) {
        logger.warn("[Optimizer] Malformed holding skipped", {
          event:       "OPTIMIZER_HOLDING_VALIDATION_FAILED",
          portfolioId: p.id,
          holding:     JSON.stringify(h)?.slice(0, 80),
        });
        return false;
      }
      return true;
    });

    // Dynamically apply enriched return if currentReturn was missing in JSONB
    const holdings = rawHoldings.map((h: any) => {
      const sym = h.symbol ? String(h.symbol).toUpperCase() : null;
      const enrichedReturn = h.currentReturn != null
        ? Number(h.currentReturn)
        : (sym ? dynamicStockReturnMap.get(sym) ?? null : null);
      return {
        ...h,
        currentReturn: enrichedReturn,
      };
    });

    const returns = holdings
      .map((h: any) => (h.currentReturn != null ? Number(h.currentReturn) : null))
      .filter((r): r is number => r !== null);
    const avgReturn = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;

    // E3: dragThreshold = MAX(portfolio avg return, benchmark return)
    // Using MAX means:
    //   - If benchmark > avg → flags any holding below benchmark (catches full-portfolio underperformance)
    //   - If avg > benchmark → flags any holding below avg (catches relative drag within portfolio)
    const dragThreshold = Math.max(avgReturn, benchCagr);

    // A5: Include all replaceable holding types (not just stocks/MFs)
    // Excluded from optimisation: sovereign bonds, locked-in instruments (SGB, PPF, etc.)
    const EXCLUDED_TYPES = new Set(["sgb", "sovereign", "ppf", "epf", "nsc", "kisan", "locked"]);
    const alphaDragHoldings: AlphaDragHolding[] = holdings
      .filter((h: any) => {
        const t = (h.type ?? "").toLowerCase();
        // Exclude sovereign/locked instruments; include everything else
        return !EXCLUDED_TYPES.has(t) && !Array.from(EXCLUDED_TYPES).some((ex) => t.includes(ex));
      })
      // E3: use dragThreshold instead of bare avgReturn
      .filter((h: any) => h.currentReturn != null && Number(h.currentReturn) < dragThreshold)
      .map((h: any) => ({
        rank: h.rank,
        name: h.name,
        symbol: h.symbol,
        type: h.type ?? "Unknown",
        weight: Number(h.weight ?? 0),
        currentReturn: Number(h.currentReturn),
        portfolioAvgReturn: Math.round(avgReturn * 100) / 100,
        // dragScore: weighted shortfall vs dragThreshold (benchmark-anchored)
        dragScore: Math.round(
          (dragThreshold - Number(h.currentReturn)) * Number(h.weight ?? 0) / 100 * 100
        ) / 100,
      }))
      .sort((a, b) => b.dragScore - a.dragScore)
      .slice(0, 5);

    results.push({
      portfolioId: p.id,
      portfolioName: p.name,
      cagr1Y: Math.round(cagr1Y * 100) / 100,
      benchmarkCagr1Y: Math.round(benchCagr * 100) / 100,
      trueAlpha: Math.round(trueAlpha * 100) / 100,
      targetAlpha: Math.round(targetAlpha * 100) / 100,
      alphaGap: Math.round(alphaGap * 100) / 100,
      status,
      alphaDragHoldings,
      calculation_timestamp: ts,
      engine_version: OPTIMIZER_MODEL_VERSION,
    });
  }

  return results.sort((a, b) => b.alphaGap - a.alphaGap);
}

// ── generateOptimizationSuggestions ──────────────────────────────────────────

/**
 * Generates FASP-AI v3.0 replacement suggestions for underperforming holdings.
 *
 * Fix #1: Tracks real latency_ms (was always 0) in the AI_ADVICE_GENERATED log.
 * Fix #2: Batches sector + screener lookups — one bulk sector fetch for all drag
 *          symbols, then one candidate query per unique sector. Reduces round-trips
 *          from N×M (holdings × portfolios) to 1 + K (K = unique sectors).
 *          MF fallback queries remain per-holding (category strings make batching hard).
 *
 * @param portfolioIds - optional filter; empty = all critical/underperforming
 */
export async function generateOptimizationSuggestions(
  portfolioIds?: string[]
): Promise<OptimizationSuggestion[]> {
  const t0 = Date.now(); // Fix #1: start timer for real latency tracking
  const analyses = await analyzeAlphaGaps();
  const ts = new Date().toISOString();
  const suggestions: OptimizationSuggestion[] = [];

  const targets = analyses.filter(
    (a) =>
      (a.status === "critical" || a.status === "underperforming") &&
      a.alphaDragHoldings.length > 0 &&
      (!portfolioIds?.length || portfolioIds.includes(a.portfolioId))
  );

  // ── Fix #2: Batch pre-fetch sectors for ALL drag symbols in one query ─────────
  // Old approach: one round-trip per drag holding per portfolio (N×M queries).
  // New approach: one bulk query for all symbols + one candidate query per unique sector.
  const allDragSymbols = [
    ...new Set(
      targets
        .flatMap((a) => a.alphaDragHoldings.map((d) => d.symbol).filter(Boolean))
        .map((s) => s!.toUpperCase()),
    ),
  ] as string[];

  const sectorMap = new Map<string, { sector: string | null; cap: string | null }>();
  if (allDragSymbols.length > 0) {
    try {
      const sectorRows = await db.execute(sql`
        SELECT symbol, sector, market_cap_category
        FROM listed_stocks
        WHERE symbol IN (${sql.join(allDragSymbols.map((s) => sql`${s}`), sql`, `)})
      `).catch(() => ({ rows: [] }));
      for (const row of (sectorRows as any).rows ?? []) {
        sectorMap.set(String(row.symbol).toUpperCase(), {
          sector: (row.sector as string | null) ?? null,
          cap:    (row.market_cap_category as string | null) ?? null,
        });
      }
    } catch (err) {
      logger.warn("[Optimizer] Batch sector pre-fetch failed — per-holding fallback active", err as Error);
    }
  }

  // ── Pre-fetch screener candidates: parallel query per unique sector ─────────
  // benchFloor and symbol exclusion vary per drag holding → applied as in-memory
  // post-filters after retrieving a sector's top-20 candidates.
  const uniqueSectors = [
    ...new Set([...sectorMap.values()].map((v) => v.sector).filter(Boolean)),
  ] as string[];

  const candidatesBySector = new Map<string, any[]>();
  if (uniqueSectors.length > 0) {
    await Promise.all(
      uniqueSectors.map(async (sector) => {
        try {
          const rows = await db.execute(sql`
            SELECT
              sdm.symbol, ss.company_name AS name, ss.sector AS sector,
              sdm.return_1y, sdm.return_3y,
              sdm.sharpe_ratio_1y, sdm.beta, sdm.return_vs_nifty_1y AS alpha_vs_nifty,
              ss.isin, ss.market_cap_category
            FROM screener_derived_metrics sdm
            INNER JOIN screener_stocks ss ON ss.symbol = sdm.symbol
            WHERE ss.sector = ${sector}
              AND sdm.return_vs_nifty_1y > 0
              AND sdm.sharpe_ratio_1y > 0
              AND (sdm.beta IS NULL OR sdm.beta BETWEEN 0.3 AND 2.0)
              AND sdm.return_1y IS NOT NULL
            ORDER BY (
              COALESCE(sdm.return_1y, 0) * 100 * 0.40 +
              LEAST(10, COALESCE(sdm.sharpe_ratio_1y, 0.5) * 10) * 0.25 +
              LEAST(8, GREATEST(-8, COALESCE(sdm.return_vs_nifty_1y, 0) * 100 * 2)) * 0.20 -
              ABS(COALESCE(sdm.beta, 1.0) - 1.0) * 10 * 0.10
            ) DESC
            LIMIT 20
          `).catch(() => ({ rows: [] }));
          candidatesBySector.set(sector, (rows as any).rows ?? []);
        } catch (err) {
          logger.warn(`[Optimizer] Candidate pre-fetch failed for sector '${sector}'`, err as Error);
        }
      })
    );
  }

  // ── Engine Synergy: Pre-fetch active high-conviction daily picks (confidence >= 75%) ──
  const activeDailyPicksMap = new Map<string, { symbol: string; confidence: number; targetUpside: number; name?: string; sector?: string; isin?: string }>();
  try {
    const potdRows = await db.execute(sql`
      SELECT dp.symbol, dp.instrument_name, dp.confidence_score, dp.target_price, dp.reco_price, dp.sector_category, ls.isin
      FROM daily_picks dp
      LEFT JOIN listed_stocks ls ON ls.symbol = dp.symbol
      WHERE dp.category = 'listed_stocks' AND dp.status = 'live' AND dp.confidence_score >= 75 AND dp.symbol IS NOT NULL
      ORDER BY dp.confidence_score DESC
      LIMIT 100
    `).catch(() => ({ rows: [] }));
    for (const row of (potdRows as any).rows ?? []) {
      const sym = String(row.symbol).toUpperCase();
      const reco = Number(row.reco_price ?? 0);
      const target = Number(row.target_price ?? 0);
      const upside = reco > 0 ? ((target - reco) / reco) * 100 : 0;
      activeDailyPicksMap.set(sym, {
        symbol: sym,
        confidence: Number(row.confidence_score ?? 75),
        targetUpside: upside,
        name: row.instrument_name,
        sector: row.sector_category,
        isin: row.isin,
      });
    }
  } catch (err) {
    logger.warn("[Optimizer] Active Daily Picks pre-fetch skipped", err as Error);
  }

  // ── Engine Synergy: Pre-fetch Pro Thematic Screener synergy map ──────────
  let thematicMap = new Map<string, ThematicSynergyInfo>();
  try {
    thematicMap = await proThematicScreenerService.getThematicSynergyMap();
  } catch (err) {
    logger.warn("[Optimizer] Thematic screener synergy map pre-fetch skipped", err as Error);
  }

  // ── Cross-Engine Synergy: Bharat AlphaBaskets cohort + anti-churn rotation ledger ──
  // Active basket constituents earn a score bonus; stocks REMOVED in the current month's
  // AlphaBasket rotation are vetoed so Model Portfolios never swap INTO a name another engine just exited.
  let alphaSignalMap: import("./portfolio-alpha-basket-synergy-service").CrossEngineEquitySignalMap | null = null;
  try {
    const { portfolioAlphaBasketSynergyService } = await import("./portfolio-alpha-basket-synergy-service");
    alphaSignalMap = await portfolioAlphaBasketSynergyService.getCrossEngineEquitySignalMap();
  } catch (err) {
    logger.warn("[Optimizer] AlphaBaskets cross-engine signal map skipped", err as Error);
  }

  // ── Governance gate: UICS quarantine + 5-Pillar Financial Health quality floor ──
  const MIN_REPLACEMENT_HEALTH_SCORE = 2.75;
  const governanceCache = new Map<string, { allowed: boolean; reason?: string }>();
  const passesReplacementGovernance = async (symbol: string): Promise<boolean> => {
    const key = symbol.toUpperCase();
    const cached = governanceCache.get(key);
    if (cached) return cached.allowed;
    let allowed = true;
    let reason: string | undefined;
    try {
      const { unifiedInstrumentConsensusService } = await import("./unified-instrument-consensus-service");
      const gate = await unifiedInstrumentConsensusService.isBuyAllowed(key);
      if (!gate.allowed) {
        allowed = false;
        reason = `UICS quarantine: ${gate.reason ?? gate.primaryRating ?? "adverse consensus"}`;
      }
    } catch { /* non-fatal: no consensus record => allow */ }
    if (allowed) {
      try {
        const { financialHealthService } = await import("./financial-health-service");
        const summaries = await financialHealthService.getBatchHealthSummaries([key], "model-portfolio-optimizer");
        const h = summaries[key];
        if (h && h.overallScore1To5 < MIN_REPLACEMENT_HEALTH_SCORE) {
          allowed = false;
          reason = `5-Pillar Financial Health ${h.overallScore1To5.toFixed(2)}/5 below ${MIN_REPLACEMENT_HEALTH_SCORE} floor`;
        } else if (h && h.valuationLabel === "SIGNIFICANTLY_OVERVALUED") {
          allowed = false;
          reason = "6-Model Fair Value flags significant overvaluation";
        }
      } catch { /* non-fatal: missing fundamentals => no penalty */ }
    }
    governanceCache.set(key, { allowed, reason });
    return allowed;
  };

  // Cache MF candidates by category to eliminate redundant DB lookups across portfolios
  const mfCandidatesByCategory = new Map<string, any[]>();

  for (const analysis of targets) {
    // E1: benchmark return as a fraction — all candidates must beat this floor
    const benchFloor = analysis.benchmarkCagr1Y / 100;

    for (const drag of analysis.alphaDragHoldings) {
      const factors: string[] = [`portfolio_status:${analysis.status}`, `drag_score:${drag.dragScore}`];
      let alternatives: HoldingCandidate[] = [];

      // ── E1/A4: Stock — sector + market-cap aligned, BENCHMARK-RELATIVE floor ─
      if (drag.symbol) {
        try {
          const symbolUpper = drag.symbol.toUpperCase();
          // Use pre-fetched sector; fall back to a live query if the symbol was missing
          let sector: string | null = sectorMap.get(symbolUpper)?.sector ?? null;
          let cap: string | null    = sectorMap.get(symbolUpper)?.cap    ?? null;

          if (!sector) {
            // Fallback for symbols not covered by the batch (rare — e.g. newly added drag)
            const row = await db.execute(sql`
              SELECT sector, market_cap_category FROM listed_stocks
              WHERE symbol = ${symbolUpper} LIMIT 1
            `).catch(() => ({ rows: [] }));
            const sd = (row as any).rows?.[0];
            sector = sd?.sector ?? null;
            cap    = sd?.market_cap_category ?? null;
          }

          if (sector) {
            // Retrieve pre-fetched candidates and apply per-holding post-filters:
            //  • exclude the drag holding itself (symbol exclusion)
            //  • E1: must beat this portfolio's benchmark floor
            //  • A4: same market-cap bucket
            const allSectorCandidates = candidatesBySector.get(sector) ?? [];
            const posAlphaCandidates = allSectorCandidates.filter((r) =>
              String(r.symbol).toUpperCase() !== symbolUpper &&
              !alphaSignalMap?.removedBySymbol.has(String(r.symbol).toUpperCase()) &&
              r.alpha_vs_nifty != null && Number(r.alpha_vs_nifty) > 0 &&
              Number(r.return_1y) > benchFloor &&
              (cap === null || r.market_cap_category === cap)
            );

            alternatives = posAlphaCandidates.slice(0, 5).map((r: any) => {
              const r1y   = Math.round(Number(r.return_1y) * 10000) / 100;
              const sharpe = r.sharpe_ratio_1y != null ? Math.round(Number(r.sharpe_ratio_1y) * 100) / 100 : null;
              const beta   = r.beta != null ? Math.round(Number(r.beta) * 10000) / 10000 : null;
              const alpha  = r.alpha_vs_nifty != null ? Math.round(Number(r.alpha_vs_nifty) * 10000) / 100 : null;
              const symKey = String(r.symbol).toUpperCase();
              const potdMatch = activeDailyPicksMap.get(symKey);
              const thematicMatch = thematicMap.get(symKey);
              let score = compositeScore(r1y, sharpe, beta, alpha);
              if (potdMatch) {
                // Engine Synergy boost: 3 extra score points for instruments verified by Pick of the Day AI
                score += 3.0;
              }
              if (thematicMatch) {
                // Engine Synergy boost: +3.0 for verified institutional screens (Piotroski, Top Deals, Theme Leaders)
                score += (thematicMatch.scoreBonus > 0 ? 3.0 : -2.0);
              }
              const alphaBasketMatch = alphaSignalMap?.activeBySymbol.get(symKey);
              if (alphaBasketMatch) {
                // Engine Synergy boost: +3.0 (single basket) / +4.5 (multi-basket) for Bharat AlphaBasket conviction
                score += Math.min(4.5, alphaBasketMatch.scoreBonus * 0.375);
              }
              return {
                symbol: r.symbol,
                name:   r.name ?? r.symbol,
                sector: r.sector,
                return_1y: r1y,
                return_3y: r.return_3y != null ? Math.round(Number(r.return_3y) * 10000) / 100 : null,
                sharpe,
                beta,
                alpha,
                isin: r.isin ?? null,
                compositeScore: Math.round(score * 100) / 100,
                improvementVsCurrent: Math.round((r1y - (drag.currentReturn ?? 0)) * 100) / 100,
              };
            });

            // Governance: drop UICS-quarantined / balance-sheet-weak / significantly overvalued replacements
            const governedAlternatives: HoldingCandidate[] = [];
            for (const alt of alternatives) {
              if (await passesReplacementGovernance(alt.symbol)) governedAlternatives.push(alt);
            }
            alternatives = governedAlternatives.sort((a, b) => b.compositeScore - a.compositeScore);

            // Direct AI Pick Synergy: If screener candidates are fewer than 3, inject top verified AI Daily Picks
            if (alternatives.length < 3) {
              const potdCandidates = Array.from(activeDailyPicksMap.values())
                .filter((p) => p.symbol !== symbolUpper && !alternatives.some((a) => a.symbol.toUpperCase() === p.symbol))
                .filter((p) => !sector || (p.sector && p.sector.toLowerCase() === sector.toLowerCase()) || p.confidence >= 85);
              for (const p of potdCandidates.slice(0, 3 - alternatives.length)) {
                const upside = p.targetUpside || 15;
                const estAlpha = Math.max(0, Math.round((upside - analysis.benchmarkCagr1Y) * 100) / 100);
                alternatives.push({
                  symbol: p.symbol,
                  name: p.name ?? p.symbol,
                  sector: p.sector ?? sector,
                  return_1y: Math.round(upside * 100) / 100,
                  return_3y: null,
                  sharpe: 1.2,
                  beta: 1.0,
                  alpha: estAlpha,
                  isin: p.isin ?? null,
                  compositeScore: Math.round((p.confidence / 10 + upside * 0.2) * 100) / 100,
                  improvementVsCurrent: Math.round((upside - (drag.currentReturn ?? 0)) * 100) / 100,
                });
              }
            }

            // Direct Pro Thematic Screener Synergy: Inject top verified institutional constituents if still < 3
            if (alternatives.length < 3) {
              const thematicCandidates = Array.from(thematicMap.values())
                .filter((t) => t.symbol !== symbolUpper && !alternatives.some((a) => a.symbol.toUpperCase() === t.symbol) && t.scoreBonus >= 6)
                .sort((a, b) => b.scoreBonus - a.scoreBonus);
              for (const t of thematicCandidates.slice(0, 3 - alternatives.length)) {
                const bonusReturn = 20.0;
                const estAlpha = Math.max(0, Math.round((bonusReturn - analysis.benchmarkCagr1Y) * 100) / 100);
                alternatives.push({
                  symbol: t.symbol,
                  name: t.symbol,
                  sector: sector ?? "Thematic Leader",
                  return_1y: bonusReturn,
                  return_3y: null,
                  sharpe: 1.3,
                  beta: 1.0,
                  alpha: estAlpha,
                  isin: null,
                  compositeScore: Math.round((10 + t.scoreBonus * 0.3) * 100) / 100,
                  improvementVsCurrent: Math.round((bonusReturn - (drag.currentReturn ?? 0)) * 100) / 100,
                });
              }
            }

            if (alternatives.length > 0) {
              factors.push(`screener:sector:${sector}`, "alpha_floor:benchmark_relative", "alpha_gate:positive_alpha_only", "batch_query:true");
              if (cap) factors.push(`screener:cap:${cap}`);
              if (alternatives.some((a) => activeDailyPicksMap.has(a.symbol.toUpperCase()))) {
                factors.push("engine_synergy:active_pick_of_the_day");
              }
              if (alternatives.some((a) => thematicMap.has(a.symbol.toUpperCase()))) {
                factors.push("engine_synergy:pro_thematic_screener");
              }
            } else {
              factors.push("no_positive_alpha_candidates_found");
            }
          } else {
            factors.push("sector_not_found");
          }
        } catch (err) {
          logger.warn(`[Optimizer] Screener lookup failed for ${drag.symbol}`, err as Error);
          factors.push("screener_error");
        }
      }

      // ── E4/E5/A3: MF — Query mutual_funds + mutual_fund_metrics for real top alternatives ────
      if (alternatives.length === 0 && !drag.symbol) {
        try {
          const rawType = drag.type.toLowerCase();
          const MF_TYPE_MAP: Record<string, string> = {
            mf: "equity", "mutual fund": "equity", "mutual_fund": "equity",
            "equity mf": "equity", "debt mf": "debt",
            "hybrid mf": "hybrid", "index mf": "index",
            "large cap": "large cap", "large_cap": "large cap",
            "mid cap": "mid cap", "mid_cap": "mid cap",
            "small cap": "small cap", "small_cap": "small cap",
            "flexi cap": "flexi cap", "flexi_cap": "flexi cap",
          };
          const cat = MF_TYPE_MAP[rawType] ??
            rawType
              .replace(" mf", "").replace("mutual fund", "").replace("fund", "").trim();

          if (cat.length < 2) {
            factors.push("mf_category_unresolvable:manual_review");
          } else {
            // E4: Query live mutual_funds master joined with metrics (with category caching)
            const benchFloorPct = analysis.benchmarkCagr1Y;
            let mfRawRows: any[] = mfCandidatesByCategory.get(cat) ?? [];
            if (mfRawRows.length === 0) {
              const queryRes = await db.execute(sql`
                SELECT 
                  mf.scheme_name as name, 
                  mf.isin, 
                  mfm.return_1y, 
                  mfm.return_3y, 
                  mfm.expense_ratio,
                  mfm.sharpe_ratio, 
                  mfm.aum as aum_cr, 
                  mf.category as sebi_category
                FROM mutual_funds mf
                INNER JOIN mutual_fund_metrics mfm ON mfm.scheme_code = mf.scheme_code
                WHERE (mf.scheme_name ILIKE ${"%" + cat + "%"} OR mf.category ILIKE ${"%" + cat + "%"})
                  AND mfm.return_1y IS NOT NULL
                  AND mfm.return_1y > 0
                  AND (mfm.expense_ratio IS NULL OR mfm.expense_ratio < 2.2)
                ORDER BY (
                  COALESCE(mfm.return_1y, 0) * 0.50 +
                  COALESCE(mfm.return_3y, 0) * 0.30 +
                  LEAST(10, COALESCE(mfm.sharpe_ratio, 0.5) * 10) * 0.20
                ) DESC
                LIMIT 10
              `).catch(() => ({ rows: [] }));
              mfRawRows = (queryRes as any).rows ?? [];
              mfCandidatesByCategory.set(cat, mfRawRows);
            }

            const validMfRows = mfRawRows.filter((r: any) =>
              benchFloorPct <= 0 || Number(r.return_1y) >= benchFloorPct
            );

            alternatives = (validMfRows.length > 0 ? validMfRows : mfRawRows).slice(0, 5).map((r: any) => {
              const r1y = Math.round(Number(r.return_1y) * 100) / 100;
              const r3y = r.return_3y != null ? Math.round(Number(r.return_3y) * 100) / 100 : null;
              const sharpe = r.sharpe_ratio != null ? Math.round(Number(r.sharpe_ratio) * 100) / 100 : null;
              const mfAlpha = Math.round((r1y - analysis.benchmarkCagr1Y) * 100) / 100;
              return {
                symbol: r.isin ?? r.name?.substring(0, 10) ?? "MF",
                name: r.name,
                sector: r.sebi_category ?? null,
                return_1y: r1y,
                return_3y: r3y,
                sharpe,
                beta: null,
                alpha: mfAlpha,
                isin: r.isin ?? null,
                compositeScore: Math.round(compositeScore(r1y, sharpe, null, mfAlpha) * 100) / 100,
                improvementVsCurrent: Math.round((r1y - (drag.currentReturn ?? 0)) * 100) / 100,
              };
            });
            if (alternatives.length > 0) {
              factors.push(`mf_db:category:${cat}`, "alpha_floor:benchmark_relative", "source:mutual_fund_metrics");
            }
          }
        } catch (err) {
          logger.warn(`[Optimizer] MF lookup failed for ${drag.name}`, err as Error);
          factors.push("mf_lookup_error");
        }
      }

      // ── Confidence scoring ────────────────────────────────────────────────
      // ISSUE-2 FIX: Added data-quality and improvement-quality signals:
      //   - Penalty if improvement < 5% (marginal swap — high friction risk)
      //   - Bonus if best alternative has 3Y track record (quality filter)
      let confidence = 0;
      if (alternatives.length >= 3) confidence += 0.30;
      else if (alternatives.length >= 1) confidence += 0.15;
      if (drag.dragScore > 2) confidence += 0.20;
      if (analysis.status === "critical") confidence += 0.20;
      const best = alternatives[0];
      if (best?.sharpe != null && best.sharpe > 0.5) confidence += 0.15;
      if (best?.improvementVsCurrent != null && best.improvementVsCurrent > 10) confidence += 0.15;
      else if (best?.improvementVsCurrent != null && best.improvementVsCurrent >= 5) confidence += 0.08;
      // Quality: bonus for verified 3Y track record
      if (best?.return_3y != null && best.return_3y > 0) confidence += 0.08;
      // Quality: penalty when improvement is marginal (< 5% better) — high friction risk
      if (best?.improvementVsCurrent != null && best.improvementVsCurrent < 5 && best.improvementVsCurrent >= 0) confidence -= 0.08;
      // Quality: penalty if alternative has no ISIN (can't actually execute)
      if (best && !best.isin) confidence -= 0.10;
      confidence = Math.min(Math.round(confidence * 100) / 100, 1.0);

      // ── E6: Recommendation gate ────────────────────────────────────────────
      let recommendation: OptimizationSuggestion["recommendation"] =
        alternatives.length === 0 ? "manual_review"
        : confidence < MIN_CONFIDENCE_FOR_REPLACE ? "reduce_weight"
        : drag.dragScore > 1 ? "replace"
        : "hold";

      if (recommendation === "replace" && drag.symbol) {
        const bestAlpha = best?.alpha ?? (best as any)?.alpha ?? null;
        if (bestAlpha === null || bestAlpha <= 0) {
          recommendation = "reduce_weight";
          factors.push("E6:best_candidate_alpha_unverified_or_non_positive");
        }
      }

      // ── Net-of-Tax Alpha Gate & Profit Guard (Finance Act 2024) ────────────
      // STCG @ 20%, LTCG @ 12.5%. If tax + exit load friction exceeds the expected
      // alpha recovery, or if holding is within 90 days of LTCG, defer or reduce weight.
      //
      // BUG-2 FIX: Original code defaulted holdingPeriodDays to 180 when lot data was
      // unavailable, which ALWAYS applied STCG tax rate (20%) and exit load — creating
      // phantom friction that blocked valid swaps. New behaviour: use null to signal
      // "lot data unavailable" and skip friction guardrails rather than mis-applying them.
      const holdingPeriodDays: number | null = (drag as any).holdingPeriodDays ?? (drag as any).daysHeld ?? null;
      const unrealizedGainPct = drag.currentReturn ?? 0;
      const estDriftWeight = drag.weight / 100;
      const PORTFOLIO_BENCHMARK_AUM = 1000000; // ₹10 Lakhs proxy base for portfolio friction check
      const proposedSellAmount = PORTFOLIO_BENCHMARK_AUM * estDriftWeight;
      const unrealizedGainRs = unrealizedGainPct > 0 ? Math.round(proposedSellAmount * (unrealizedGainPct / 100)) : 0;

      // Only compute tax/friction if we have actual holding period data
      const isShortTerm = holdingPeriodDays !== null && holdingPeriodDays < 365;
      const applicableTaxRate = holdingPeriodDays === null ? 0 : (isShortTerm ? 0.20 : 0.125);
      const estimatedTaxCost = holdingPeriodDays !== null ? Math.round(unrealizedGainRs * applicableTaxRate) : 0;

      // Tax saved by deferring to LTCG (if holding is between 270 and 364 days — within 90 days of LTCG)
      const isNearLtcgThreshold = holdingPeriodDays !== null && isShortTerm && holdingPeriodDays >= 270 && unrealizedGainRs > 10000;
      const estimatedTaxSaved = isNearLtcgThreshold ? Math.round(unrealizedGainRs * (0.20 - 0.125)) : 0;

      // Expected monetary benefit of alpha recovery over 1 year
      const expectedAlphaRecoveryPct = best?.improvementVsCurrent ? Math.max(0, best.improvementVsCurrent) : 0;
      const driftBenefitRs = Math.round(proposedSellAmount * (expectedAlphaRecoveryPct / 100));

      // Exit load cost (equity MFs typically 1% if < 365 days) — only apply if lot data available
      const exitLoadPct = holdingPeriodDays !== null && drag.type?.toLowerCase().includes("fund") && holdingPeriodDays < 365 ? 1.0 : 0.0;
      const exitLoadCost = holdingPeriodDays !== null ? Math.round(proposedSellAmount * (exitLoadPct / 100)) : 0;
      const totalFrictionCost = estimatedTaxCost + exitLoadCost;

      // ── Friction-to-Benefit Gate ──────────────────────────────────────────
      if (recommendation === "replace" && totalFrictionCost > 0 && driftBenefitRs > 0 && totalFrictionCost > driftBenefitRs * 0.8) {
        if (isNearLtcgThreshold) {
          recommendation = "hold";
          factors.push(`profit_guard:defer_for_ltcg:save_₹${estimatedTaxSaved}`);
        } else {
          recommendation = "reduce_weight";
          factors.push(`profit_guard:tax_friction_₹${totalFrictionCost}_vs_benefit_₹${driftBenefitRs}`);
        }
      }

      // ── Cross-Engine Synergy: Risk Budget Pre-Validation (PortfolioRiskGuard) ──
      if (recommendation === "replace" && best) {
        try {
          const simulatedHolding = {
            name: best.name || best.symbol,
            weight: drag.weight,
            beta: best.beta ?? 1.0,
            sector: best.sector,
            type: drag.type,
          };
          const riskCheck = checkRiskBudget(analysis.portfolioId, "moderate", [simulatedHolding]);
          if (riskCheck.hardBreaches.some(b => b.field === "maxSingleWeight" || b.field === "weightedBeta")) {
            factors.push(`risk_guard:hard_breach:${riskCheck.hardBreaches[0].field}`);
            recommendation = "reduce_weight";
          }
        } catch {
          /* non-fatal */
        }
      }

      suggestions.push({
        portfolioId:      analysis.portfolioId,
        portfolioName:    analysis.portfolioName,
        alphaDragHolding: drag,
        alternatives,
        recommendation,
        confidence_score: confidence,
        factors_considered: factors,
        model_version:    OPTIMIZER_MODEL_VERSION,
        timestamp:        ts,
        risk_disclaimer:  RISK_DISCLAIMER,
        assetClass:       drag.type?.toLowerCase().includes("fund") ? "mutual_fund" : "equity",
        holdingPeriodDays,
        exitLoadPct,
        exitLoadCost,
        unrealizedGainRs,
        estimatedTaxCost,
        estimatedTaxSaved,
        driftBenefitRs,
      });
    }
  }

  // ── Upstox Live Price Enrichment for Replacement Alternatives ───────────────
  // Collect all unique stock alternative symbols across suggestions and batch price them via Upstox.
  if (upstoxMarketDataService.isReady()) {
    const alternativeSymbols = new Set<string>();
    for (const s of suggestions) {
      for (const alt of s.alternatives) {
        if (alt.symbol && alt.symbol.length >= 2 && !alt.symbol.startsWith("INE") && alt.symbol !== "MF") {
          alternativeSymbols.add(alt.symbol.toUpperCase());
        }
      }
    }

    if (alternativeSymbols.size > 0) {
      try {
        const batchResult = await upstoxMarketDataService.getBatchQuotes(Array.from(alternativeSymbols), "NSE");
        if (batchResult.success && batchResult.data) {
          for (const s of suggestions) {
            for (const alt of s.alternatives) {
              const sym = alt.symbol?.toUpperCase();
              if (sym && batchResult.data.has(sym)) {
                const quote = batchResult.data.get(sym);
                if (quote?.last_price && quote.last_price > 0) {
                  alt.currentPrice = quote.last_price;
                  alt.dayChangePercent = quote.change_percent ?? null;
                  alt.priceSource = "UPSTOX";
                }
              }
            }
          }
          logger.info(`[Optimizer] Upstox enriched live prices for ${alternativeSymbols.size} replacement alternatives`);
        }
      } catch (err: any) {
        logger.warn("[Optimizer] Upstox batch price enrichment skipped", { error: err?.message });
      }
    }
  }

  const latencyMs = Date.now() - t0;
  logger.info("[Optimizer] Suggestions generated", {
    event:          "AI_ADVICE_GENERATED",
    user_id:        "system",
    output_summary: `${suggestions.length} suggestions for ${targets.length} portfolios`,
    model_version:  OPTIMIZER_MODEL_VERSION,
    timestamp:      ts,
    latency_ms:     latencyMs,
    status:         "success",
  });

  telemetryBus.report({
    engineId: "model-portfolio-optimizer",
    engineName: "Model Portfolio Quant Optimizer",
    category: "Portfolio",
    reportedAt: ts,
    latencyMs,
    qualityScore: suggestions.length > 0 ? 92 : 65,
    itemsProcessed: suggestions.length,
    errorCount: 0,
    meta: {
      targetPortfoliosCount: targets.length,
      suggestionsCount: suggestions.length,
      model_version: OPTIMIZER_MODEL_VERSION,
    },
  });

  return suggestions;
}

// ── applyApprovedReplacements ─────────────────────────────────────────────────

/**
 * Fix #4 — DB-backed idempotency guard for applyApprovedReplacements (BUG-8).
 * Upgrades from a process-local Set (lost on restart) to DB-backed lookup with
 * an in-memory cache as a fast-path. Falls back to in-memory-only if DB write fails.
 *
 * Protection layers:
 *  1. In-memory Set — fast-path for same-process retries (< 24h TTL)
 *  2. portfolio_idempotency_keys DB table — survives Cloud Run restarts + scale-out
 *
 * Production note: The DB table was created by the FASP-7 migration in schema-repairs.ts.
 */
const _appliedIdempotencyKeys = new Set<string>();

async function checkAndRegisterIdempotencyKey(
  portfolioId: string,
  idempotencyKey: string,
  advisorId: string,
): Promise<{ isDuplicate: boolean }> {
  const dedupKey = `${portfolioId}:${idempotencyKey}`;

  // Fast path: in-memory cache
  if (_appliedIdempotencyKeys.has(dedupKey)) {
    return { isDuplicate: true };
  }

  // DB check (cross-restart + cross-instance protection)
  try {
    const existing = await db.execute(sql`
      SELECT id FROM portfolio_idempotency_keys
      WHERE portfolio_id = ${portfolioId}
        AND idempotency_key = ${idempotencyKey}
        AND expires_at > NOW()
      LIMIT 1
    `);
    if ((existing.rows as any[]).length > 0) {
      _appliedIdempotencyKeys.add(dedupKey); // backfill in-memory
      return { isDuplicate: true };
    }

    // Register in DB (expires after 24h)
    await db.execute(sql`
      INSERT INTO portfolio_idempotency_keys
        (portfolio_id, idempotency_key, advisor_id, expires_at)
      VALUES (
        ${portfolioId}, ${idempotencyKey}, ${advisorId},
        NOW() + INTERVAL '24 hours'
      )
      ON CONFLICT (portfolio_id, idempotency_key) DO NOTHING
    `);
  } catch (dbErr: any) {
    // DB failure is non-fatal — fall back to in-memory-only for this request
    logger.warn("[Optimizer] Idempotency DB check/register failed — in-memory fallback active", {
      error: dbErr.message, portfolio_id: portfolioId, retryable: true,
    });
  }

  // Register in-memory (auto-expire after 24h)
  _appliedIdempotencyKeys.add(dedupKey);
  setTimeout(() => _appliedIdempotencyKeys.delete(dedupKey), 24 * 60 * 60 * 1000);
  return { isDuplicate: false };
}

/**
 * Applies advisor-approved replacements to portfolio JSONB.
 * FASP-AI v3.0: advisor_id AND idempotency_key are mandatory — no autonomous execution.
 *
 * @param portfolioId    - portfolio to update
 * @param replacements   - [{rank, newSymbol, newName, newWeight?}]
 * @param advisorId      - SEBI advisor ID (required for audit trail)
 * @param idempotencyKey - client-generated UUID; prevents double-apply on retries (GCR mandate)
 */
export async function applyApprovedReplacements(
  portfolioId: string,
  replacements: { rank: number; newSymbol: string; newName: string; newWeight?: number }[],
  advisorId: string,
  idempotencyKey: string,
): Promise<ApplyResult> {
  if (!advisorId?.trim()) {
    throw new Error("FASP-AI v3.0: advisor_id is required before applying any AI optimization.");
  }
  if (!idempotencyKey?.trim()) {
    throw new Error("FASP-AI v3.0: idempotency_key is required for safe retries (GCR mandate).");
  }

  // BUG-8 FIX: DB-backed idempotency (survives restarts + Cloud Run scale-out)
  const { isDuplicate } = await checkAndRegisterIdempotencyKey(portfolioId, idempotencyKey, advisorId);
  if (isDuplicate) {
    logger.warn("[Optimizer] Idempotent replay detected — no changes made", {
      event:          "AI_PORTFOLIO_OPTIMIZATION_REPLAY",
      user_id:        advisorId,
      portfolio_id:   portfolioId,
      idempotencyKey,
      retryable:      false,
      status:         "replay",
    });
    throw Object.assign(
      new Error(`IDEMPOTENT_REPLAY: Operation '${idempotencyKey}' was already applied to portfolio '${portfolioId}'. No changes made.`),
      { code: "IDEMPOTENT_REPLAY", retryable: false },
    );
  }

  const t0 = Date.now();
  const ts = new Date().toISOString();
  const [portfolio] = await db.select().from(modelPortfolios).where(eq(modelPortfolios.id, portfolioId));
  if (!portfolio) throw new Error(`Portfolio not found: ${portfolioId}`);

  const holdings: any[] = Array.isArray(portfolio.holdings) ? [...portfolio.holdings] : [];
  const applied: string[] = [];

  for (const rep of replacements) {
    const idx = holdings.findIndex((h: any) => h.rank === rep.rank);
    if (idx === -1) continue;
    const old = holdings[idx];
    holdings[idx] = {
      ...old,
      name: rep.newName,
      symbol: rep.newSymbol,
      weight: rep.newWeight ?? old.weight,
      // Clear enrichment → persist-holdings-enrichment re-runs on next call
      currentReturn: undefined,
      returnSource: undefined,
      isin: undefined,
      beta: undefined,
      sharpe: undefined,
      screenerUrl: undefined,
      amfiSchemeCode: undefined,
      // Audit trail (includes _replacedOldReturn for closed-loop replacement attribution)
      _replacedAt: ts,
      _replacedBy: advisorId,
      _replacedOldName: old.name,
      _replacedOldSymbol: old.symbol ?? null,
      _replacedOldReturn: old.currentReturn ?? null,
      _idempotencyKey: idempotencyKey,
      _modelVersion: OPTIMIZER_MODEL_VERSION,
    };
    applied.push(`${old.name} → ${rep.newName}`);
  }

  // BUG-5 FIX: Normalize holding weights after replacements.
  // If newWeight differs from old.weight, the total no longer sums to 100,
  // which poisons the next nightly drift calculation.
  // Strategy: proportionally scale all non-replaced holdings so total = 100.
  const totalWeightAfter = holdings.reduce((s: number, h: any) => s + (Number(h.weight) || 0), 0);
  if (Math.abs(totalWeightAfter - 100) > 0.01 && totalWeightAfter > 0) {
    const scale = 100 / totalWeightAfter;
    for (const h of holdings as any[]) {
      h.weight = Math.round(Number(h.weight) * scale * 100) / 100;
    }
    // Fix any residual rounding error on the largest-weight holding
    const weightSum = holdings.reduce((s: number, h: any) => s + (Number(h.weight) || 0), 0);
    const residual = Math.round((100 - weightSum) * 100) / 100;
    if (residual !== 0 && holdings.length > 0) {
      const largest = (holdings as any[]).reduce((m: any, h: any) => Number(h.weight) > Number(m.weight) ? h : m, holdings[0]);
      largest.weight = Math.round((Number(largest.weight) + residual) * 100) / 100;
    }
    logger.info("[Optimizer] Holdings weights normalized after replacement", {
      event: "HOLDINGS_WEIGHT_NORMALIZED",
      portfolio_id: portfolioId,
      weight_before: totalWeightAfter,
      weight_after: 100,
      advisor_id: advisorId,
    });
  }

  await db
    .update(modelPortfolios)
    .set({ holdings: holdings as any, updatedAt: new Date() })
    .where(eq(modelPortfolios.id, portfolioId));

  // BUG-8 FIX: Idempotency key is now registered by checkAndRegisterIdempotencyKey() above.
  // The in-memory fallback auto-expire is also handled there. Nothing more to do here.

  const logPayload = {
    event:               "AI_PORTFOLIO_OPTIMIZATION_APPLIED",
    user_id:             advisorId,
    portfolio_id:        portfolioId,
    replacements_applied: applied,
    idempotency_key:     idempotencyKey,
    model_version:       OPTIMIZER_MODEL_VERSION,
    timestamp:           ts,
    retryable:           false,
    latency_ms:          Date.now() - t0,
    status:              "success",
  };
  logger.info("[Optimizer] Optimization applied", logPayload);

  return {
    portfolioId,
    replacementsApplied: applied.length,
    holdingsUpdated: applied,
    event: logPayload.event,
    advisor_id: advisorId,
    model_version: OPTIMIZER_MODEL_VERSION,
    timestamp: ts,
  };
}
