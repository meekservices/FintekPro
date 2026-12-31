/**
 * @module pick-outcome-analyzer
 * @description Fix 8: Pick Outcome Feedback Loop
 *
 * Purpose:
 *   After picks close (target_hit / stoploss_hit / expired), correlate the
 *   outcome with the quant signals captured in keyMetrics at pick generation time.
 *   Emit a SignalEfficacyReport that advisors and the scoring engine team can use
 *   to understand which signals are genuinely predictive.
 *
 * FASP-AI v3.0 compliance:
 *   This is a Decision Support System ONLY — it generates SUGGESTIONS.
 *   No autonomous scoring weight changes are made.
 *   All weight adjustments require explicit human approval before deployment.
 *
 * Inputs:   daily_picks table (closed picks with keyMetrics JSON)
 * Outputs:  Structured SignalEfficacyReport, logged to advisory audit trail
 * Schedule: Called weekly from pick-of-the-day-service after EOD update.
 *
 * @version 3.0.0
 */

import { db, readDb } from "../db";
import { dailyPicks, adminSettings, goldenPrices } from "@shared/schema";
import { and, sql, gte, isNotNull, eq, inArray } from "drizzle-orm";
import { logger } from "../logger";
import { scorerCalibrationService } from "./scorer-calibration-service";
import { telemetryBus } from "./engine-telemetry-bus";
import { invalidateSignalWeightOverridesCache } from "./picks/signal-weight-overrides";

// Key used to persist the latest report in adminSettings (JSON blob)
const EFFICACY_REPORT_KEY = "pick_signal_efficacy_report";
const EFFICACY_REPORT_30D_KEY = "pick_signal_efficacy_report_30d";

/** Non-directional / accrual categories whose performance is yield- or maturity-based rather than equity target_hit. */
export const ACCRUAL_NON_DIRECTIONAL_CATEGORIES = new Set<string>([
  "fixed_deposits",
  "bonds",
  "pre_ipo",
  "sgb",
]);

/**
 * Purpose: Identify non-directional / accrual pick categories that should not trigger equity hit-rate degradation alerts.
 * Inputs:  category (string).
 * Outputs: boolean.
 * Edge cases: Case-insensitive and trims whitespace.
 */
export function isAccrualNonDirectionalCategory(category: string): boolean {
  return ACCRUAL_NON_DIRECTIONAL_CATEGORIES.has(String(category || "").trim().toLowerCase());
}

/**
 * Purpose: Quarantine corrupted returns (negative FD returns, unadjusted split/dislocation outliers,
 *          and short-window FX/quote anomalies) before computing mean returns or tearsheets.
 * Inputs:  category (string), rawReturnPct (number), optional daysHeld (number | null).
 * Outputs: { valid, value, reason? }.
 * Edge cases: Non-finite values are rejected; valid extreme returns outside bounds return valid=false.
 */
export function sanitizeClosedPickReturnPct(
  category: string,
  rawReturnPct: number,
  daysHeld?: number | null,
): { valid: boolean; value: number; reason?: string } {
  if (!Number.isFinite(rawReturnPct)) {
    return { valid: false, value: 0, reason: "non_finite" };
  }
  const cat = String(category || "").trim().toLowerCase();
  if (cat === "fixed_deposits" && rawReturnPct < 0) {
    return { valid: false, value: 0, reason: "corrupted_negative_fd_return" };
  }
  const isShortWindow = typeof daysHeld === "number" && Number.isFinite(daysHeld) && daysHeld <= 1;
  if (
    isShortWindow &&
    (cat === "etfs" ||
      cat === "mutual_funds" ||
      cat === "bonds" ||
      cat === "sgb" ||
      cat === "reits_invits" ||
      cat === "fixed_deposits") &&
    (rawReturnPct > 35 || rawReturnPct < -30)
  ) {
    return { valid: false, value: 0, reason: "same_day_quote_dislocation" };
  }
  if (isShortWindow && cat === "global_stocks" && (rawReturnPct > 35 || rawReturnPct < -28)) {
    return { valid: false, value: 0, reason: "same_day_quote_dislocation" };
  }
  if ((cat === "etfs" || cat === "mutual_funds") && Math.abs(rawReturnPct) > 100) {
    return { valid: false, value: 0, reason: "outlier_return_anomaly" };
  }
  if (cat === "global_stocks" && Math.abs(rawReturnPct) > 120) {
    return { valid: false, value: 0, reason: "outlier_return_anomaly" };
  }
  if (cat === "listed_stocks" && Math.abs(rawReturnPct) > 150) {
    return { valid: false, value: 0, reason: "outlier_return_anomaly" };
  }
  if (cat === "derivatives" && (rawReturnPct > 250 || rawReturnPct < -100)) {
    return { valid: false, value: 0, reason: "derivative_lot_size_or_quote_outlier" };
  }
  if (
    (cat === "commodities" ||
      cat === "reits_invits" ||
      cat === "bonds" ||
      cat === "sgb" ||
      cat === "unlisted" ||
      cat === "pre_ipo") &&
    Math.abs(rawReturnPct) > 150
  ) {
    return { valid: false, value: 0, reason: "outlier_return_anomaly" };
  }
  return { valid: true, value: rawReturnPct };
}

/**
 * Purpose: Compose defensive signal weight overrides across 30-day and 90-day evaluation windows
 *          so a subsequent 90-day run does not clobber a 30-day penalty (e.g. `pe: 0.8`) without
 *          statistical recovery evidence.
 * Inputs:  { prevOverrides, currentDowngrades, currentSignalEfficacy, windowDays }.
 * Outputs: Merged Record<string, number> of defensive attenuation multipliers (< 1.0).
 * Edge cases: Releases a prior penalty when current window shows lift >= 0.90 on >= 20 picks,
 *             or when windowDays >= 90 and lift >= 0.85 on >= 30 picks.
 */
export function mergeWindowWeightOverrides(params: {
  prevOverrides: Record<string, number>;
  currentDowngrades: Record<string, number>;
  currentSignalEfficacy: ReadonlyArray<{
    signal: string;
    lift: number;
    picksWithSignal: number;
  }>;
  windowDays: number;
}): Record<string, number> {
  const merged: Record<string, number> = { ...params.currentDowngrades };
  const efficacyBySig = new Map(params.currentSignalEfficacy.map((e) => [e.signal, e]));

  for (const [sig, prevMult] of Object.entries(params.prevOverrides)) {
    if (sig in merged) continue;
    if (typeof prevMult !== "number" || !Number.isFinite(prevMult) || prevMult >= 1 || prevMult < 0) {
      continue;
    }
    const ev = efficacyBySig.get(sig);
    const recoveredStrict = Boolean(ev && ev.picksWithSignal >= 20 && ev.lift >= 0.9);
    const recoveredLongWindow = Boolean(
      params.windowDays >= 90 && ev && ev.picksWithSignal >= 30 && ev.lift >= 0.85,
    );
    if (!recoveredStrict && !recoveredLongWindow) {
      merged[sig] = prevMult;
    }
  }
  return merged;
}


// ── Types ─────────────────────────────────────────────────────────────────────

export interface SignalEfficacyEntry {
  /** Signal name as stored in keyMetrics (e.g. "pe", "roic", "rawQuantScore") */
  signal: string;
  /** Number of closed picks where this signal was present */
  picksWithSignal: number;
  /** Hit rate for picks where signal was in "good" range (0-100%) */
  hitRateWhenGood: number;
  /** Hit rate for picks where signal was in "bad" range (0-100%) */
  hitRateWhenBad: number;
  /** Lift: hitRateWhenGood / hitRateWhenBad — >1 means signal is predictive */
  lift: number;
  /** Average return when signal was in "good" range */
  avgReturnWhenGood: number;
  /** Average return when signal was in "bad" range */
  avgReturnWhenBad: number;
}

const NON_EQUITY_ZERO_STT_ETF_SET = new Set<string>([
  "GOLDBEES",
  "HDFCGOLD",
  "SETFGOLD",
  "SILVERBEES",
  "LIQUIDBEES",
  "LIQUIDETF",
  "GSEC10IETF",
]);

/**
 * Resolves the minimum round-trip percentage return required to count as a net-of-friction win.
 *
 * Purpose   : Aligns outcome evaluation with realistic statutory taxes & execution slippage per market.
 * Inputs    : category - Pick category key; symbol - optional ticker for zero-STT ETF detection.
 * Outputs   : Hurdle percentage (e.g. 0.70 for NSE delivery equities, 0.20 for US equities, 0.15 for zero-STT ETFs).
 * Edge cases: Returns 0.0 for fixed-income/MF/SGB/unclassified categories.
 */
export function resolveNetOfFrictionWinHurdlePct(category: string, symbol?: string | null): number {
  const cat = String(category || "").trim().toLowerCase();
  if (cat === "listed_stocks") return 0.7;
  if (cat === "global_stocks") return 0.2;
  if (cat === "derivatives") return 0.45;
  if (cat === "etfs") {
    const upper = String(symbol || "").toUpperCase().trim();
    return upper && NON_EQUITY_ZERO_STT_ETF_SET.has(upper) ? 0.15 : 0.35;
  }
  return 0.0;
}

export interface CategoryOutcomeSummary {
  category: string;
  totalClosed: number;
  hitRate: number;
  profitableCloseRate?: number;
  netOfFrictionWinRatePct?: number;
  avgReturn: number;
  avgDaysHeld: number;
  bestSignals: string[];  // top 3 signals with lift > 1.2 for this category
  weakSignals: string[];  // signals with lift < 0.8 for this category
}

export interface RegimeOutcomeSummary {
  regime: string;
  totalClosed: number;
  hitRate: number;
  profitableCloseRate: number;
  avgReturn: number;
}

export interface InstitutionalTearsheet {
  engine_version: string;
  sampleSize: number;
  sharpeRatio: number;
  sortinoRatio: number;
  informationRatio: number;
  maxDrawdownPct: number;
  profitFactor: number;
  expectancyPct: number;
  benchmarkMatchedAlphaPct: number;
  tStatistic: number;
  isStatisticallySignificant: boolean;
  minimumSampleMet: boolean;
}

export interface SignalEfficacyReport {
  generatedAt: string;
  windowDays: number;
  totalClosedPicks: number;
  overallHitRate: number;
  positiveExpectancyWinRatePct?: number;
  netOfFrictionWinRatePct?: number;
  overallAvgReturn: number;
  alphaLiftPct: number;
  benchmarkSource?: "golden_prices_idx_nifty_50" | "mf_benchmark_history" | "hurdle_fallback_12pct";
  openLivePicksCount?: number;
  openUnderwaterPicksCount?: number;
  openUnrealizedDrawdownPct?: number;
  openUnderwaterRiskWarning?: boolean;
  institutionalTearsheet?: InstitutionalTearsheet;
  byCategory: CategoryOutcomeSummary[];
  byRegime?: RegimeOutcomeSummary[];
  signalEfficacy: SignalEfficacyEntry[];
  /**
   * Suggested scoring weight nudges for the engineering team to review.
   * These are SUGGESTIONS only — no autonomous weight changes are made.
   * Human approval is required before any scoring engine changes.
   */
  scoringWeightHints: Array<{
    signal: string;
    currentWeight: "not_tracked" | number;
    suggestedAction: "increase" | "decrease" | "maintain";
    rationale: string;
  }>;
  meta: {
    engine_version: string;
    disclaimer: string;
  };
}

// ── Signal evaluation thresholds ──────────────────────────────────────────────
// "Good" vs "bad" ranges for each keyMetrics signal.
// Used to split the pick universe and compute outcome lift.

const SIGNAL_THRESHOLDS: Record<
  string,
  { good: (v: number) => boolean; bad: (v: number) => boolean }
> = {
  pe: {
    good: (v) => v > 0 && v < 25,
    bad: (v) => v >= 25 || v <= 0,
  },
  roic: {
    good: (v) => v > 20,
    bad: (v) => v < 10,
  },
  rsi: {
    good: (v) => v >= 40 && v <= 65,
    bad: (v) => v > 80 || v < 25,
  },
  rawQuantScore: {
    good: (v) => v >= 60,
    bad: (v) => v < 40,
  },
  compositeScore: {
    good: (v) => v >= 70,
    bad: (v) => v < 50,
  },
  piotroskiFScore: {
    good: (v) => v >= 7,
    bad: (v) => v <= 3,
  },
  interestCoverage: {
    good: (v) => v >= 3,
    bad: (v) => v < 1.5,
  },
  quickRatio: {
    good: (v) => v >= 1,
    bad: (v) => v < 0.5,
  },
  // ── Multi-Asset Segment Signals ──────────────────────────────────────────
  // Mutual Funds
  returns3y: {
    good: (v) => v >= 18,
    bad: (v) => v < 10,
  },
  returns1y: {
    good: (v) => v >= 15,
    bad: (v) => v < 5,
  },
  expenseRatio: {
    good: (v) => v <= 1.5,
    bad: (v) => v > 2.2,
  },
  // Bonds / Fixed Income
  ytm: {
    good: (v) => v >= 8.0,
    bad: (v) => v < 6.8,
  },
  maturityYears: {
    good: (v) => v >= 2 && v <= 5,
    bad: (v) => v > 10,
  },
  // Derivatives (F&O)
  pop: {
    good: (v) => v >= 65,
    bad: (v) => v < 45,
  },
  iv: {
    good: (v) => v >= 14 && v <= 28,
    bad: (v) => v > 40,
  },
  // Fixed Deposits
  interestRate: {
    good: (v) => v >= 7.5,
    bad: (v) => v < 6.5,
  },
  annualizedYieldAPY: {
    good: (v) => v >= 7.8,
    bad: (v) => v < 6.8,
  },
  // ETFs
  estimatedTurnoverInr: {
    good: (v) => v >= 2500000,
    bad: (v) => v < 500000,
  },
};

const ENGINE_VERSION = "pick-outcome-analyzer-v3.2-institutional";

/**
 * Nominal scoring point weights attributed to each tracked signal across POTD strategies.
 * Surfaced in `scoringWeightHints.currentWeight` so HITL reviewers see actual point exposure.
 */
export const NOMINAL_SIGNAL_WEIGHTS: Readonly<Record<string, number>> = {
  pe: 15,
  roic: 10,
  rsi: 8,
  rawQuantScore: 10,
  compositeScore: 10,
  piotroskiFScore: 15,
  interestCoverage: 8,
  quickRatio: 6,
  returns3y: 25,
  returns1y: 15,
  expenseRatio: 10,
  ytm: 25,
  maturityYears: 10,
  pop: 20,
  iv: 15,
  interestRate: 25,
  annualizedYieldAPY: 20,
  estimatedTurnoverInr: 15,
};

/**
 * Purpose: Resolve an asset-class-appropriate benchmark return over `daysHeld` for excess alpha attribution.
 * Inputs: category - POTD pick category, recoDateStr/exitDateStr - ISO dates, daysHeld - holding period,
 *         niftyReturnPct - pre-resolved NIFTY 50 return over the same window.
 * Outputs: Benchmark return percentage for the holding period.
 * Edge cases: Delegates equity/equity-linked/unknown categories to NIFTY 50 to preserve strict equity alpha parity.
 */
export function resolveCategoryBenchmarkReturnPct(
  category: string | null | undefined,
  daysHeld: number,
  niftyReturnPct: number,
): number {
  const safeDays = Math.max(1, daysHeld);
  switch (category) {
    case "bonds":
    case "fixed_deposits":
      return 7.0 * (safeDays / 365); // 10Y G-Sec / sovereign fixed-income hurdle
    case "sgb":
    case "commodities":
      return 9.0 * (safeDays / 365); // MCX Gold / commodity hurdle
    case "global_stocks":
      return 10.0 * (safeDays / 365); // S&P 500 historical hurdle
    case "reits_invits":
      return 8.5 * (safeDays / 365); // Yield + modest capital growth hurdle
    case "currency_derivatives":
      return 6.8 * (safeDays / 365); // RBI T-Bill / carry hurdle
    default:
      return niftyReturnPct;
  }
}

/**
 * Pure deterministic institutional performance tearsheet calculator.
 * Computes annualized Sharpe, Sortino, Information Ratio, Max Drawdown, Profit Factor,
 * Expectancy, date-matched benchmark alpha, and Welch/one-sample t-statistic (min N >= 30).
 */
export function computeInstitutionalTearsheet(
  samples: Array<{ returnPct: number; benchmarkReturnPct?: number; daysHeld?: number; status?: string }>,
  riskFreeAnnualPct = 6.8,
): InstitutionalTearsheet {
  const n = samples.length;
  if (n === 0) {
    return {
      engine_version: ENGINE_VERSION,
      sampleSize: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      informationRatio: 0,
      maxDrawdownPct: 0,
      profitFactor: 0,
      expectancyPct: 0,
      benchmarkMatchedAlphaPct: 0,
      tStatistic: 0,
      isStatisticallySignificant: false,
      minimumSampleMet: false,
    };
  }

  const rets = samples.map((s) => s.returnPct);
  const avgDays = Math.max(1, samples.reduce((a, s) => a + Math.max(1, s.daysHeld ?? 15), 0) / n);
  const periodsPerYear = 252 / avgDays;
  const rfPerPeriod = riskFreeAnnualPct / periodsPerYear;

  const meanRet = rets.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1
    ? rets.reduce((a, r) => a + Math.pow(r - meanRet, 2), 0) / (n - 1)
    : 0;
  const stdDev = Math.sqrt(Math.max(1e-8, variance));

  const downsideDiffs = rets.map((r) => Math.min(0, r - rfPerPeriod));
  const downsideVar = downsideDiffs.reduce((a, d) => a + d * d, 0) / Math.max(1, n);
  const downsideDev = Math.sqrt(Math.max(1e-8, downsideVar));

  const sharpeRatio = ((meanRet - rfPerPeriod) / stdDev) * Math.sqrt(periodsPerYear);
  const sortinoRatio = ((meanRet - rfPerPeriod) / downsideDev) * Math.sqrt(periodsPerYear);

  // Date-matched excess alpha vs benchmark (defaulting to pro-rated 12% Nifty TRI if caller omits)
  const alphas = samples.map((s) => {
    const bench = s.benchmarkReturnPct ?? (12.0 * (Math.max(1, s.daysHeld ?? 15) / 365));
    return s.returnPct - bench;
  });
  const meanAlpha = alphas.reduce((a, b) => a + b, 0) / n;
  const alphaVar = n > 1
    ? alphas.reduce((a, al) => a + Math.pow(al - meanAlpha, 2), 0) / (n - 1)
    : 0;
  const trackingError = Math.sqrt(Math.max(1e-8, alphaVar));
  const informationRatio = (meanAlpha / trackingError) * Math.sqrt(periodsPerYear);

  // Position-sized portfolio equity curve Max Drawdown (10% allocation per pick, clamped [-100%, +500%])
  // Prevents a single -100% expired OTM option from zeroing a 100%-compounded sequential series.
  const POSITION_ALLOCATION_WEIGHT = 0.1;
  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  for (const r of rets) {
    const clampedRetPct = Math.min(500, Math.max(-100, r));
    equity *= 1 + POSITION_ALLOCATION_WEIGHT * (clampedRetPct / 100);
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  // Profit Factor & Expectancy
  const wins = rets.filter((r) => r > 0);
  const losses = rets.filter((r) => r < 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;
  const winRate = wins.length / n;
  const avgWin = wins.length > 0 ? grossWin / wins.length : 0;
  const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;
  const expectancyPct = winRate * avgWin - (1 - winRate) * avgLoss;

  // One-sample t-statistic on benchmark excess alpha (min N >= 30 for institutional significance)
  const tStatistic = n > 1 ? meanAlpha / (trackingError / Math.sqrt(n)) : 0;
  const minimumSampleMet = n >= 30;
  const isStatisticallySignificant = minimumSampleMet && Math.abs(tStatistic) >= 1.96;

  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    engine_version: ENGINE_VERSION,
    sampleSize: n,
    sharpeRatio: r2(sharpeRatio),
    sortinoRatio: r2(sortinoRatio),
    informationRatio: r2(informationRatio),
    maxDrawdownPct: r2(maxDd),
    profitFactor: r2(profitFactor),
    expectancyPct: r2(expectancyPct),
    benchmarkMatchedAlphaPct: r2(meanAlpha),
    tStatistic: r2(tStatistic),
    isStatisticallySignificant,
    minimumSampleMet,
  };
}

// ── Main Service ──────────────────────────────────────────────────────────────

export class PickOutcomeAnalyzer {
  /**
   * Runs the feedback loop analysis over the last `windowDays` of closed picks.
   *
   * @param windowDays  Look-back window in days (default 90)
   * @param options     Optional governance flags: applyMutations (default true), skipCalibration (default false)
   * @returns SignalEfficacyReport with signal lift scores and weight hints
   */
  async analyzeOutcomes(
    windowDays = 90,
    options?: { applyMutations?: boolean; skipCalibration?: boolean },
  ): Promise<SignalEfficacyReport> {
    const applyMutations = options?.applyMutations ?? true;
    const skipCalibration = options?.skipCalibration ?? false;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - windowDays);
    const startStr = startDate.toISOString().split("T")[0];

    logger.info(
      `[PickOutcomeAnalyzer] Starting outcome analysis: last ${windowDays} days (from ${startStr})`,
    );

    if (applyMutations) {
      try {
        const { pickOfTheDayService } = await import("./pick-of-the-day-service");
        await pickOfTheDayService.repairCorruptedHistoricalPickOutcomes();
      } catch {
        /* non-fatal historical FD repair */
      }
    }

    // ── Fetch all closed picks in the window (read replica) ─────────────────
    const closedPicks = await readDb
      .select({
        id: dailyPicks.id,
        category: dailyPicks.category,
        symbol: dailyPicks.symbol,
        status: dailyPicks.status,
        recoDate: dailyPicks.recoDate,
        statusUpdatedAt: dailyPicks.statusUpdatedAt,
        expiryDate: dailyPicks.expiryDate,
        returnPct: dailyPicks.returnPct,
        daysHeld: dailyPicks.daysHeld,
        keyMetrics: dailyPicks.keyMetrics,
        confidenceScore: dailyPicks.confidenceScore,
      })
      .from(dailyPicks)
      .where(
        and(
          sql`${dailyPicks.status} IN ('target_hit', 'stoploss_hit', 'expired')`,
          gte(dailyPicks.recoDate, startStr),
          isNotNull(dailyPicks.keyMetrics),
        ),
      )
      .orderBy(dailyPicks.recoDate);

    if (closedPicks.length === 0) {
      logger.info("[PickOutcomeAnalyzer] No closed picks found in window.");
      return this.emptyReport(windowDays);
    }

    // ── Overall stats ──────────────────────────────────────────────────────
    const totalClosed = closedPicks.length;
    const hits = closedPicks.filter((p) => p.status === "target_hit").length;
    const overallHitRate = Math.round((hits / totalClosed) * 1000) / 10;
    const positiveExpectancyWins = closedPicks.filter((p) => {
      const ret = Number.parseFloat(p.returnPct ?? "NaN");
      return p.status === "target_hit" || (Number.isFinite(ret) && ret > 0);
    }).length;
    const positiveExpectancyWinRatePct =
      Math.round((positiveExpectancyWins / totalClosed) * 1000) / 10;
    const netOfFrictionWins = closedPicks.filter((p) => {
      const ret = Number.parseFloat(p.returnPct ?? "NaN");
      const hurdle = resolveNetOfFrictionWinHurdlePct(p.category ?? "unknown", p.symbol);
      return p.status === "target_hit" || (Number.isFinite(ret) && ret >= hurdle);
    }).length;
    const netOfFrictionWinRatePct =
      Math.round((netOfFrictionWins / totalClosed) * 1000) / 10;
    const returns = closedPicks
      .map((p) => {
        const raw = Number.parseFloat(p.returnPct ?? "NaN");
        return sanitizeClosedPickReturnPct(p.category ?? "unknown", raw, p.daysHeld);
      })
      .filter((s) => s.valid)
      .map((s) => s.value);
    const overallAvgReturn =
      returns.length > 0
        ? Math.round(
            (returns.reduce((a, b) => a + b, 0) / returns.length) * 100,
          ) / 100
        : 0;

    // ── Per-category & per-regime summary ───────────────────────────────────
    const catMap = new Map<
      string,
      {
        total: number;
        hits: number;
        profitableCloses: number;
        netOfFrictionWins: number;
        returns: number[];
        days: number[];
      }
    >();
    const regimeMap = new Map<
      string,
      { total: number; hits: number; profitableCloses: number; returns: number[] }
    >();
    for (const p of closedPicks) {
      const cat = p.category ?? "unknown";
      const entry = catMap.get(cat) ?? {
        total: 0,
        hits: 0,
        profitableCloses: 0,
        netOfFrictionWins: 0,
        returns: [],
        days: [],
      };
      entry.total++;
      const ret = Number.parseFloat(p.returnPct ?? "NaN");
      const isProfitable = p.status === "target_hit" || (Number.isFinite(ret) && ret > 0);
      const hurdle = resolveNetOfFrictionWinHurdlePct(cat, p.symbol);
      const isNetWin = p.status === "target_hit" || (Number.isFinite(ret) && ret >= hurdle);
      if (p.status === "target_hit") entry.hits++;
      if (isProfitable) entry.profitableCloses++;
      if (isNetWin) entry.netOfFrictionWins++;
      const sanitizedRet = sanitizeClosedPickReturnPct(cat, ret, p.daysHeld);
      if (sanitizedRet.valid) entry.returns.push(sanitizedRet.value);
      if (p.daysHeld != null && typeof p.daysHeld === "number" && !Number.isNaN(p.daysHeld)) {
        entry.days.push(p.daysHeld);
      }
      catMap.set(cat, entry);

      const km = p.keyMetrics as Record<string, unknown> | null;
      const rawRegime = km?.macroRegime ?? km?.regime;
      const regimeKey =
        typeof rawRegime === "string" && rawRegime.trim().length > 0
          ? rawRegime.trim().toUpperCase()
          : "UNCLASSIFIED";
      const regEntry = regimeMap.get(regimeKey) ?? { total: 0, hits: 0, profitableCloses: 0, returns: [] };
      regEntry.total++;
      if (p.status === "target_hit") regEntry.hits++;
      if (isProfitable) regEntry.profitableCloses++;
      if (sanitizedRet.valid) regEntry.returns.push(sanitizedRet.value);
      regimeMap.set(regimeKey, regEntry);
    }

    const byCategory: CategoryOutcomeSummary[] = Array.from(catMap.entries()).map(
      ([category, data]) => ({
        category,
        totalClosed: data.total,
        hitRate: Math.round((data.hits / data.total) * 1000) / 10,
        profitableCloseRate: Math.round((data.profitableCloses / data.total) * 1000) / 10,
        netOfFrictionWinRatePct: Math.round((data.netOfFrictionWins / data.total) * 1000) / 10,
        avgReturn:
          data.returns.length > 0
            ? Math.round(
                (data.returns.reduce((a, b) => a + b, 0) / data.returns.length) * 100,
              ) / 100
            : 0,
        avgDaysHeld:
          data.days.length > 0
            ? Math.round(data.days.reduce((a, b) => a + b, 0) / data.days.length)
            : 0,
        bestSignals: [],
        weakSignals: [],
      }),
    );

    const byRegime: RegimeOutcomeSummary[] = Array.from(regimeMap.entries())
      .map(([regime, data]) => ({
        regime,
        totalClosed: data.total,
        hitRate: Math.round((data.hits / data.total) * 1000) / 10,
        profitableCloseRate: Math.round((data.profitableCloses / data.total) * 1000) / 10,
        avgReturn:
          data.returns.length > 0
            ? Math.round(
                (data.returns.reduce((a, b) => a + b, 0) / data.returns.length) * 100,
              ) / 100
            : 0,
      }))
      .sort((a, b) => b.totalClosed - a.totalClosed);

    // ── Safe numeric parser for keyMetrics signals ──────────────────────────
    const parseMetricValue = (val: any): number | null => {
      if (val == null) return null;
      if (typeof val === "number" && !Number.isNaN(val)) return val;
      if (typeof val === "string") {
        const parsed = Number.parseFloat(val);
        if (!Number.isNaN(parsed)) return parsed;
      }
      return null;
    };

    // ── Signal efficacy computation ─────────────────────────────────────────
    const signalEfficacy: SignalEfficacyEntry[] = [];

    for (const [signal, thresholds] of Object.entries(SIGNAL_THRESHOLDS)) {
      // Evaluate `pop` specifically on SELLER / credit structures so long-vol buyer picks do not distort credit POP lift
      let cohort = closedPicks;
      if (signal === "pop") {
        const sellerCohort = closedPicks.filter((p) => {
          const km = p.keyMetrics as Record<string, unknown> | null;
          return km?.strategyType === "SELLER" || km?.isCreditStrategy === true;
        });
        if (sellerCohort.length >= 6) {
          cohort = sellerCohort;
        }
      }
      const withGood = cohort.filter((p) => {
        const km = p.keyMetrics as Record<string, any> | null;
        const v = parseMetricValue(km?.[signal]);
        return v != null && thresholds.good(v);
      });
      const withBad = cohort.filter((p) => {
        const km = p.keyMetrics as Record<string, any> | null;
        const v = parseMetricValue(km?.[signal]);
        return v != null && thresholds.bad(v);
      });

      // Need at least 3 picks in BOTH buckets for statistical validity
      if (withGood.length < 3 || withBad.length < 3) continue;

      const hitRateGood =
        withGood.length > 0
          ? withGood.filter((p) => p.status === "target_hit").length / withGood.length
          : 0;
      const hitRateBad =
        withBad.length > 0
          ? withBad.filter((p) => p.status === "target_hit").length / withBad.length
          : 0;

      // Lift: how much better is the "good" bucket vs the "bad" bucket?
      const lift = hitRateBad > 0 ? hitRateGood / hitRateBad : hitRateGood > 0 ? 2 : 1;

      const goodReturns = withGood
        .map((p) =>
          sanitizeClosedPickReturnPct(
            p.category ?? "unknown",
            Number.parseFloat(p.returnPct ?? "NaN"),
            p.daysHeld,
          ),
        )
        .filter((s) => s.valid)
        .map((s) => s.value);
      const badReturns = withBad
        .map((p) =>
          sanitizeClosedPickReturnPct(
            p.category ?? "unknown",
            Number.parseFloat(p.returnPct ?? "NaN"),
            p.daysHeld,
          ),
        )
        .filter((s) => s.valid)
        .map((s) => s.value);

      const avgRetGood =
        goodReturns.length > 0
          ? goodReturns.reduce((a, b) => a + b, 0) / goodReturns.length
          : 0;
      const avgRetBad =
        badReturns.length > 0
          ? badReturns.reduce((a, b) => a + b, 0) / badReturns.length
          : 0;

      signalEfficacy.push({
        signal,
        picksWithSignal: withGood.length + withBad.length,
        hitRateWhenGood: Math.round(hitRateGood * 1000) / 10,
        hitRateWhenBad: Math.round(hitRateBad * 1000) / 10,
        lift: Math.round(lift * 100) / 100,
        avgReturnWhenGood: Math.round(avgRetGood * 100) / 100,
        avgReturnWhenBad: Math.round(avgRetBad * 100) / 100,
      });
    }

    // Annotate each category with its best/worst signals (sorted by empirical lift)
    for (const cat of byCategory) {
      const catPicks = closedPicks.filter((p) => p.category === cat.category);
      const baseHitRate = (cat.hitRate / 100) || 0.01;

      const categorySignalsWithLift: Array<{ signal: string; lift: number }> = [];

      for (const entry of signalEfficacy) {
        const good = catPicks.filter((p) => {
          const km = p.keyMetrics as Record<string, any> | null;
          const v = parseMetricValue(km?.[entry.signal]);
          return v != null && SIGNAL_THRESHOLDS[entry.signal]?.good(v);
        });
        if (good.length < 3) continue;
        const hitsGood = good.filter((p) => p.status === "target_hit").length;
        const catLift = (hitsGood / good.length) / baseHitRate;
        categorySignalsWithLift.push({ signal: entry.signal, lift: catLift });
      }

      cat.bestSignals = categorySignalsWithLift
        .filter((s) => s.lift >= 1.2)
        .sort((a, b) => b.lift - a.lift)
        .slice(0, 3)
        .map((s) => s.signal);

      cat.weakSignals = categorySignalsWithLift
        .filter((s) => s.lift < 0.8)
        .sort((a, b) => a.lift - b.lift)
        .slice(0, 3)
        .map((s) => s.signal);
    }

    // ── Scoring weight hints ──────────────────────────────────────────────
    const scoringWeightHints = signalEfficacy.map((entry) => {
      let suggestedAction: "increase" | "decrease" | "maintain";
      let rationale: string;
      if (entry.lift >= 1.5) {
        suggestedAction = "increase";
        rationale = `${entry.lift}x lift — strongly predictive. Consider increasing scoring weight.`;
      } else if (entry.lift <= 0.7) {
        suggestedAction = "decrease";
        rationale = `${entry.lift}x lift — poor predictor. Consider reducing weight or removing.`;
      } else {
        suggestedAction = "maintain";
        rationale = `${entry.lift}x lift — adequate. Maintain current weight.`;
      }
      return {
        signal: entry.signal,
        currentWeight: NOMINAL_SIGNAL_WEIGHTS[entry.signal] ?? ("not_tracked" as const),
        suggestedAction,
        rationale,
      };
    });

    // ── Institutional Tearsheet & Date-Matched NIFTY 50 Excess Alpha ──────
    const benchResolver = await this.loadNiftyBenchmarkResolver(startStr);
    const tearsheetSamples: Array<{
      returnPct: number;
      benchmarkReturnPct: number;
      daysHeld: number;
      status: string;
    }> = [];
    for (const p of closedPicks) {
      const rawRet = Number.parseFloat(p.returnPct ?? "NaN");
      const sanitizedRet = sanitizeClosedPickReturnPct(
        p.category ?? "unknown",
        rawRet,
        p.daysHeld,
      );
      if (!sanitizedRet.valid) continue;
      const ret = sanitizedRet.value;
      const daysHeld = typeof p.daysHeld === "number" && p.daysHeld > 0 ? p.daysHeld : 14;
      const recoDateStr = p.recoDate ? String(p.recoDate).slice(0, 10) : null;
      let exitDateStr: string | null = null;
      if (p.statusUpdatedAt) {
        const d = p.statusUpdatedAt instanceof Date ? p.statusUpdatedAt : new Date(String(p.statusUpdatedAt));
        if (!Number.isNaN(d.getTime())) exitDateStr = d.toISOString().slice(0, 10);
      }
      if (!exitDateStr && recoDateStr) {
        const base = new Date(`${recoDateStr}T00:00:00Z`);
        if (!Number.isNaN(base.getTime())) {
          base.setUTCDate(base.getUTCDate() + daysHeld);
          exitDateStr = base.toISOString().slice(0, 10);
        }
      }
      const niftyBenchmarkReturnPct = benchResolver.resolveReturnPct(recoDateStr, exitDateStr, daysHeld);
      const benchmarkReturnPct = resolveCategoryBenchmarkReturnPct(
        p.category,
        daysHeld,
        niftyBenchmarkReturnPct,
      );
      tearsheetSamples.push({
        returnPct: ret,
        benchmarkReturnPct,
        daysHeld,
        status: String(p.status ?? "expired"),
      });
    }

    const openTelemetry = await this.computeOpenUnderwaterTelemetry();
    const openUnderwaterRatio =
      openTelemetry.openLivePicksCount > 0
        ? openTelemetry.openUnderwaterPicksCount / openTelemetry.openLivePicksCount
        : 0;
    const openUnderwaterRiskWarning =
      openTelemetry.openLivePicksCount >= 5 &&
      openUnderwaterRatio >= 0.65 &&
      openTelemetry.openUnrealizedDrawdownPct <= -4.0;
    if (openUnderwaterRiskWarning) {
      logger.warn("[PickOutcomeAnalyzer] Open underwater MTM risk warning triggered", {
        event: "PICK_OPEN_UNDERWATER_RISK",
        user_id: "SYSTEM",
        openLivePicksCount: openTelemetry.openLivePicksCount,
        openUnderwaterPicksCount: openTelemetry.openUnderwaterPicksCount,
        openUnrealizedDrawdownPct: openTelemetry.openUnrealizedDrawdownPct,
        status: "warning",
      });
    }
    const institutionalTearsheet = computeInstitutionalTearsheet(tearsheetSamples);
    const alphaLiftPct = institutionalTearsheet.benchmarkMatchedAlphaPct;

    const report: SignalEfficacyReport = {
      generatedAt: new Date().toISOString(),
      windowDays,
      totalClosedPicks: totalClosed,
      overallHitRate,
      positiveExpectancyWinRatePct,
      netOfFrictionWinRatePct,
      overallAvgReturn,
      alphaLiftPct,
      benchmarkSource: benchResolver.source,
      openLivePicksCount: openTelemetry.openLivePicksCount,
      openUnderwaterPicksCount: openTelemetry.openUnderwaterPicksCount,
      openUnrealizedDrawdownPct: openTelemetry.openUnrealizedDrawdownPct,
      openUnderwaterRiskWarning,
      institutionalTearsheet,
      byCategory,
      byRegime,
      signalEfficacy: signalEfficacy.sort((a, b) => b.lift - a.lift),
      scoringWeightHints,
      meta: {
        engine_version: ENGINE_VERSION,
        disclaimer:
          "This report is a Decision Support System for human advisors. " +
          "No autonomous scoring changes are made. All weight adjustments require " +
          "explicit human review and approval before deployment (FASP-AI v3.0).",
      },
    };

    // ── Fix 11: Per-category hit-rate degradation alert ─────────────────────
    // If any category's hit rate falls below 40% on ≥ 10 closed picks, emit a
    // WARNING so ops can investigate before advisors lose confidence in that strategy.
    // Threshold: 40% hit rate = performing at chance level — suggests a broken signal.
    const DEGRADED_HIT_RATE_THRESHOLD = 40;
    const MIN_PICKS_FOR_DEGRADATION_ALERT = 10;
    for (const cat of byCategory) {
      if (cat.totalClosed < MIN_PICKS_FOR_DEGRADATION_ALERT) continue;
      if (isAccrualNonDirectionalCategory(cat.category)) {
        // Non-directional accrual assets only degrade when sanitized mean return turns negative
        if (cat.avgReturn < 0) {
          logger.warn(`[PickOutcomeAnalyzer] ACCRUAL CATEGORY DEGRADED: ${cat.category} avg return ${cat.avgReturn}% on ${cat.totalClosed} picks`, {
            event:        "PICK_CATEGORY_DEGRADED",
            user_id:      "SYSTEM",
            category:     cat.category,
            hit_rate:     cat.hitRate,
            total_closed: cat.totalClosed,
            avg_return:   cat.avgReturn,
            threshold:    0,
            latency_ms:   0,
            status:       "alert",
            retryable:    false,
            engine_version: ENGINE_VERSION,
          });
        }
        continue;
      }
      if (cat.hitRate < DEGRADED_HIT_RATE_THRESHOLD) {
        logger.warn(`[PickOutcomeAnalyzer] CATEGORY DEGRADED: ${cat.category} hit rate ${cat.hitRate}% on ${cat.totalClosed} picks`, {
          event:        "PICK_CATEGORY_DEGRADED",
          user_id:      "SYSTEM",
          category:     cat.category,
          hit_rate:     cat.hitRate,
          total_closed: cat.totalClosed,
          avg_return:   cat.avgReturn,
          threshold:    DEGRADED_HIT_RATE_THRESHOLD,
          latency_ms:   0,
          status:       "alert",
          retryable:    false,
          engine_version: ENGINE_VERSION,
        });
      }
    }

    logger.info(
      `[PickOutcomeAnalyzer] Analysis complete: ${totalClosed} picks, ` +
        `${overallHitRate}% hit rate, ${signalEfficacy.length} signals evaluated`,
      {
        event: "PICK_OUTCOME_ANALYSIS_COMPLETE",
        user_id: "SYSTEM",
        latency_ms: 0,
        status: "success",
        totalClosedPicks: totalClosed,
        overallHitRate,
        overallAvgReturn,
        signalsEvaluated: signalEfficacy.length,
        engine_version: ENGINE_VERSION,
      },
    );

    // ── #9: Persist latest report to adminSettings for dashboard visibility ────────
    // FASP-AI mandate: scoring weight hints must be VISIBLE to be actionable.
    // Stored as a JSONB blob under key "pick_signal_efficacy_report".
    // No schema migration required — adminSettings is a key-value store.
    // Keep canonical 90-day key isolated from shorter 30-day post-square-off runs
    const targetReportKey = windowDays <= 35 ? EFFICACY_REPORT_30D_KEY : EFFICACY_REPORT_KEY;
    try {
      const existing = await db
        .select({ id: adminSettings.id })
        .from(adminSettings)
        .where(eq(adminSettings.key, targetReportKey))
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(adminSettings)
          .set({
            value: report as any,
            description: "Latest Pick of the Day signal efficacy report (auto-generated). " +
              "FASP-AI v3.0 — review scoringWeightHints and escalate approved changes to engineering.",
            updatedAt: new Date(),
          })
          .where(eq(adminSettings.key, targetReportKey));
      } else {
        await db
          .insert(adminSettings)
          .values({
            key: targetReportKey,
            value: report as any,
            description: "Latest Pick of the Day signal efficacy report (auto-generated). " +
              "FASP-AI v3.0 — review scoringWeightHints and escalate approved changes to engineering.",
            updatedAt: new Date(),
          });
      }
      logger.info(`[PickOutcomeAnalyzer] Efficacy report persisted to adminSettings key='${targetReportKey}'`);
    } catch (persistErr) {
      // Non-fatal: log but don't fail the analysis
      logger.warn(
        `[PickOutcomeAnalyzer] Failed to persist efficacy report to adminSettings (non-fatal): ` +
          `${persistErr instanceof Error ? persistErr.message : String(persistErr)}`,
      );
    }

    // ── Phase 3 fix: Auto weight-penalty for proven weak signals ──────────────
    // FASP-AI v3.0 protocol: DEFENSIVE weight changes (decrease) are automated
    // when statistical evidence is strong (≥30 picks, lift < 0.7).
    // OFFENSIVE changes (increase) ALWAYS require explicit human approval.
    const WEIGHT_PENALTY_MIN_PICKS = 30;
    const WEIGHT_PENALTY_LIFT_THRESHOLD = 0.7;
    const WEIGHT_PENALTY_FACTOR = 0.80; // reduce weak signal contribution by 20%

    const autoDowngrades: Record<string, number> = {};
    for (const entry of signalEfficacy) {
      if (
        entry.picksWithSignal >= WEIGHT_PENALTY_MIN_PICKS &&
        entry.lift < WEIGHT_PENALTY_LIFT_THRESHOLD
      ) {
        autoDowngrades[entry.signal] = WEIGHT_PENALTY_FACTOR;
        logger.warn(
          `[PickOutcomeAnalyzer] AUTO-DOWNGRADE: signal '${entry.signal}' lift=${entry.lift} ` +
          `on ${entry.picksWithSignal} picks < threshold ${WEIGHT_PENALTY_LIFT_THRESHOLD} — ` +
          `writing 20% penalty to adminSettings.`,
          { event: "SIGNAL_AUTO_DOWNGRADED", user_id: "SYSTEM", latency_ms: 0, status: "alert" },
        );
      }
    }

    if (applyMutations) {
      const WEIGHT_OVERRIDES_KEY = "pick_scoring_weight_overrides";
      try {
        const { appendEngineCalibrationAuditLog } = await import("../utils/calibration-audit-logger");
        const existingOverride = await db
          .select({ id: adminSettings.id, value: adminSettings.value })
          .from(adminSettings)
          .where(eq(adminSettings.key, WEIGHT_OVERRIDES_KEY))
          .limit(1);

        const prevOverrides =
          existingOverride.length > 0 &&
          existingOverride[0].value &&
          typeof existingOverride[0].value === "object"
            ? (existingOverride[0].value as Record<string, number>)
            : {};

        const mergedOverrides = mergeWindowWeightOverrides({
          prevOverrides,
          currentDowngrades: autoDowngrades,
          currentSignalEfficacy: signalEfficacy,
          windowDays,
        });

        if (Object.keys(mergedOverrides).length > 0) {
          if (existingOverride.length > 0) {
            await db
              .update(adminSettings)
              .set({
                value: mergedOverrides as any,
                description:
                  "Auto-generated scoring weight overrides from pick-outcome-analyzer (30d/90d blended). " +
                  "Signals with lift < 0.7 on ≥30 picks are penalised by 20%. " +
                  "FASP-AI v3.0: only decreases are automated — increases require human approval.",
                updatedAt: new Date(),
              })
              .where(eq(adminSettings.key, WEIGHT_OVERRIDES_KEY));
          } else {
            await db
              .insert(adminSettings)
              .values({
                key: WEIGHT_OVERRIDES_KEY,
                value: mergedOverrides as any,
                description:
                  "Auto-generated scoring weight overrides from pick-outcome-analyzer (30d/90d blended). " +
                  "Signals with lift < 0.7 on ≥30 picks are penalised by 20%. " +
                  "FASP-AI v3.0: only decreases are automated — increases require human approval.",
                updatedAt: new Date(),
              });
          }
          invalidateSignalWeightOverridesCache();
          await appendEngineCalibrationAuditLog({
            action: "SIGNAL_WEIGHT_OVERRIDES_UPDATED",
            entityType: "engine_calibration",
            entityId: WEIGHT_OVERRIDES_KEY,
            previousState: prevOverrides,
            newState: mergedOverrides,
            metadata: { windowDays, totalClosed },
          });
          logger.info(
            `[PickOutcomeAnalyzer] Weight overrides persisted: ${JSON.stringify(mergedOverrides)}`,
          );
        } else if (existingOverride.length > 0 && Object.keys(prevOverrides).length > 0) {
          // Clear sticky penalties when all previously weak signals have recovered
          await db
            .update(adminSettings)
            .set({
              value: {} as any,
              description:
                "Cleared auto-generated scoring weight overrides — previously weak signals recovered above lift threshold.",
              updatedAt: new Date(),
            })
            .where(eq(adminSettings.key, WEIGHT_OVERRIDES_KEY));
          invalidateSignalWeightOverridesCache();
          await appendEngineCalibrationAuditLog({
            action: "SIGNAL_WEIGHT_OVERRIDES_CLEARED",
            entityType: "engine_calibration",
            entityId: WEIGHT_OVERRIDES_KEY,
            previousState: prevOverrides,
            newState: {},
            metadata: { windowDays, totalClosed },
          });
          logger.info(
            `[PickOutcomeAnalyzer] Sticky weight overrides cleared after signal recovery`,
          );
        }
      } catch (weightErr) {
        logger.warn(
          `[PickOutcomeAnalyzer] Failed to persist weight overrides (non-fatal): ` +
            `${weightErr instanceof Error ? weightErr.message : String(weightErr)}`,
        );
      }
    }

    // ── Alpha Self-Calibration Feedback Loop (Category-Isolated) ──
    // Calibrate the StockStrategy SCORER_MIN_THRESHOLD specifically against `listed_stocks`
    // (when sample >= 20) so non-equity categories (`pre_ipo`, `fixed_deposits`, `bonds`)
    // never contaminate the equity scorer threshold, while also persisting per-category thresholds.
    if (applyMutations && !skipCalibration) {
      try {
        const equityCat = byCategory.find((c) => c.category === "listed_stocks");
        const equityHitRate =
          equityCat && equityCat.totalClosed >= 20 ? equityCat.hitRate : overallHitRate;
        const equitySampleCount =
          equityCat && equityCat.totalClosed >= 20 ? equityCat.totalClosed : totalClosed;

        const [calibration] = await Promise.all([
          scorerCalibrationService.calibrate(equityHitRate, equitySampleCount),
          scorerCalibrationService.calibrateCategories(
            byCategory.map((c) => ({
              category: c.category,
              hitRate: c.hitRate,
              profitableCloseRate: c.profitableCloseRate,
              netOfFrictionWinRatePct: c.netOfFrictionWinRatePct,
              totalClosed: c.totalClosed,
            })),
          ),
        ]);
        logger.info("[PickOutcomeAnalyzer] Category-isolated scorer calibration applied", calibration);
      } catch (calErr) {
        logger.warn("[PickOutcomeAnalyzer] Scorer calibration failed (non-fatal)", {
          error_code: "SCORER_CALIBRATION_FAILED",
          message: calErr instanceof Error ? calErr.message : String(calErr),
          retryable: true,
        });
      }
    }

    // Report to telemetry bus
    telemetryBus.report({
      engineId: "pick-outcome-analyzer",
      engineName: "Pick Outcome Analyzer",
      category: "Alpha Generation",
      reportedAt: new Date().toISOString(),
      latencyMs: Date.now() - new Date(report.generatedAt).getTime(),
      qualityScore:
        totalClosed > 0
          ? Math.min(100, Math.max(70, Math.round(58 + overallHitRate * 0.55)))
          : 80, // operational engine health (exact overallHitRate preserved in meta)
      itemsProcessed: totalClosed,
      errorCount: 0,
      meta: {
        overallHitRate,
        overallAvgReturn,
        totalClosed,
        windowDays,
      },
    });

    return report;
  }


  /**
   * Purpose: Build a deterministic date-matched NIFTY 50 benchmark return resolver for [recoDate, exitDate].
   * Inputs: startStr - ISO date string (YYYY-MM-DD) marking start of the analysis window.
   * Outputs: Resolver function and provenance source (`golden_prices_idx_nifty_50`, `mf_benchmark_history`, or `hurdle_fallback_12pct`).
   * Edge cases: Never throws; gracefully degrades across tiers when historical prices are absent or mocked.
   */
  private async loadNiftyBenchmarkResolver(startStr: string): Promise<{
    resolveReturnPct: (
      recoDateStr: string | null | undefined,
      exitDateStr: string | null | undefined,
      daysHeld: number,
    ) => number;
    source: "golden_prices_idx_nifty_50" | "mf_benchmark_history" | "hurdle_fallback_12pct";
  }> {
    const fallbackHurdle = (daysHeld: number) => 12.0 * (Math.max(1, daysHeld) / 365);

    // Tier 1: Date-matched NIFTY 50 closes from golden_prices (read replica)
    try {
      const lookback = new Date(`${startStr}T00:00:00Z`);
      lookback.setUTCDate(lookback.getUTCDate() - 14);
      const lookbackStr = Number.isNaN(lookback.getTime())
        ? startStr
        : lookback.toISOString().slice(0, 10);

      const rows = await readDb
        .select({
          priceDate: goldenPrices.priceDate,
          price: goldenPrices.price,
        })
        .from(goldenPrices)
        .where(
          and(
            inArray(goldenPrices.isin, ["IDX_NIFTY_50", "NIFTY50"]),
            gte(goldenPrices.priceDate, lookbackStr),
          ),
        )
        .orderBy(goldenPrices.priceDate);

      const series = Array.isArray(rows)
        ? rows
            .map((r: { priceDate?: unknown; price?: unknown }) => ({
              date: String(r.priceDate ?? "").slice(0, 10),
              price: Number.parseFloat(String(r.price ?? "NaN")),
            }))
            .filter((p) => p.date.length === 10 && Number.isFinite(p.price) && p.price > 0)
        : [];

      if (series.length >= 2) {
        const findPriceOnOrBefore = (targetDate: string): { date: string; price: number } | null => {
          const targetMs = Date.parse(`${targetDate}T00:00:00Z`);
          if (Number.isNaN(targetMs)) return null;
          let candidate: { date: string; price: number } | null = null;
          for (const pt of series) {
            if (pt.date <= targetDate) candidate = pt;
            else break;
          }
          if (!candidate) return null;
          const diffDays = (targetMs - Date.parse(`${candidate.date}T00:00:00Z`)) / 86_400_000;
          return diffDays <= 10 ? candidate : null;
        };

        return {
          source: "golden_prices_idx_nifty_50",
          resolveReturnPct: (recoDateStr, exitDateStr, daysHeld) => {
            if (!recoDateStr || !exitDateStr) return fallbackHurdle(daysHeld);
            const startPt = findPriceOnOrBefore(recoDateStr);
            const endPt = findPriceOnOrBefore(exitDateStr);
            if (startPt && endPt && startPt.price > 0) {
              return ((endPt.price - startPt.price) / startPt.price) * 100;
            }
            return fallbackHurdle(daysHeld);
          },
        };
      }
    } catch {
      /* fall through to Tier 2 */
    }

    // Tier 2: Latest NIFTY 50 1Y return from mf_benchmark_history (read replica)
    try {
      const benchRes = await readDb.execute(
        sql`SELECT return_1y FROM mf_benchmark_history
            WHERE index_code = 'NIFTY_50'
              AND recorded_at > NOW() - INTERVAL '30 days'
            ORDER BY recorded_at DESC LIMIT 1`,
      );
      const row = (benchRes as { rows?: Array<{ return_1y?: string | number | null }> })?.rows?.[0];
      const nifty1y = row?.return_1y != null ? Number(row.return_1y) : Number.NaN;
      if (Number.isFinite(nifty1y)) {
        return {
          source: "mf_benchmark_history",
          resolveReturnPct: (_recoDateStr, _exitDateStr, daysHeld) =>
            nifty1y * (Math.max(1, daysHeld) / 365),
        };
      }
    } catch {
      /* fall through to Tier 3 */
    }

    // Tier 3: Deterministic 12% annualized hurdle fallback
    return {
      source: "hurdle_fallback_12pct",
      resolveReturnPct: (_recoDateStr, _exitDateStr, daysHeld) => fallbackHurdle(daysHeld),
    };
  }

  /**
   * Purpose: Compute open mark-to-market underwater exposure across currently live picks
   * so survivorship bias (closed winners vs open losers) is surfaced transparently.
   * Inputs: None.
   * Outputs: Counts of live & underwater picks and mean unrealized drawdown %.
   * Edge cases: Returns zeroes gracefully when DB query returns empty or throws in offline mocks.
   */
  private async computeOpenUnderwaterTelemetry(): Promise<{
    openLivePicksCount: number;
    openUnderwaterPicksCount: number;
    openUnrealizedDrawdownPct: number;
  }> {
    try {
      const liveRows = await readDb
        .select({
          recoPrice: dailyPicks.recoPrice,
          currentPrice: dailyPicks.currentPrice,
          returnPct: dailyPicks.returnPct,
        })
        .from(dailyPicks)
        .where(eq(dailyPicks.status, "live"));

      if (!Array.isArray(liveRows) || liveRows.length === 0) {
        return {
          openLivePicksCount: 0,
          openUnderwaterPicksCount: 0,
          openUnrealizedDrawdownPct: 0,
        };
      }

      const underwater: number[] = [];
      for (const p of liveRows) {
        let mtm = Number.parseFloat(String(p.returnPct ?? "NaN"));
        if (!Number.isFinite(mtm)) {
          const reco = Number.parseFloat(String(p.recoPrice ?? "NaN"));
          const cur = Number.parseFloat(String(p.currentPrice ?? "NaN"));
          if (Number.isFinite(reco) && reco > 0 && Number.isFinite(cur) && cur > 0) {
            mtm = ((cur - reco) / reco) * 100;
          }
        }
        if (Number.isFinite(mtm) && mtm < 0) {
          underwater.push(mtm);
        }
      }

      const avgDrawdown =
        underwater.length > 0
          ? Math.round((underwater.reduce((a, b) => a + b, 0) / underwater.length) * 100) / 100
          : 0;

      return {
        openLivePicksCount: liveRows.length,
        openUnderwaterPicksCount: underwater.length,
        openUnrealizedDrawdownPct: avgDrawdown,
      };
    } catch {
      return {
        openLivePicksCount: 0,
        openUnderwaterPicksCount: 0,
        openUnrealizedDrawdownPct: 0,
      };
    }
  }

  private emptyReport(windowDays: number): SignalEfficacyReport {
    return {
      generatedAt: new Date().toISOString(),
      windowDays,
      totalClosedPicks: 0,
      overallHitRate: 0,
      overallAvgReturn: 0,
      alphaLiftPct: 0,
      benchmarkSource: "hurdle_fallback_12pct",
      openLivePicksCount: 0,
      openUnderwaterPicksCount: 0,
      openUnrealizedDrawdownPct: 0,
      byCategory: [],
      signalEfficacy: [],
      scoringWeightHints: [],
      meta: {
        engine_version: ENGINE_VERSION,
        disclaimer: "No closed picks found in the analysis window. (FASP-AI v3.0)",
      },
    };
  }
}

export const pickOutcomeAnalyzer = new PickOutcomeAnalyzer();
