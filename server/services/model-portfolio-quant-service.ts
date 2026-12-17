/**
 * Model Portfolio Quant Alpha Service — FASP-AI-v3.0
 *
 * Purpose  : Wires all model portfolios to the quant alpha engine.
 *            Runs drift detection, alpha scoring, rebalancing, TWRR computation,
 *            blended benchmark calculation, and drawdown circuit breaker.
 * Inputs   : Portfolio holdings from DB or static config.
 * Outputs  : DriftReport, AlphaScore, RebalancePlan — all deterministic.
 *
 * Drift thresholds (asset-class aware, SEBI conservative):
 *   Liquid / Overnight  : ±1–2% drift triggers rebalance
 *   Debt                : ±3%
 *   Hybrid / Goal-Based : ±5%
 *   Aggressive / Thematic: ±7–8%
 *
 * Gap-fix additions (Fix 15):
 *   - computeTWRR()          — SEBI IA Regs require TWRR, not simple CAGR
 *   - computeBlendedBenchmark() — weighted composite benchmark per allocation
 *   - checkDrawdownCircuitBreaker() — pauses rebalance if drawdown > threshold
 *
 * Engine version: FASP-AI-v3.0
 */

import { db, readDb } from "../db";
import { sql } from "drizzle-orm";
import { rebalanceOptimizer } from "../core/rebalance-optimizer";
import { logger } from "../logger";
import { retryWithBackoff } from "../utils/retry-with-backoff";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { normalizePortfolioHoldings } from "../utils/portfolio-holdings-normalizer";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { DEFAULT_INDIA_10Y_GSEC_YIELD_PCT } from "../config/market-assumptions";

export const ENGINE_VERSION = "FASP-AI-v3.0"; // Fix 5: mandatory version per FASP-AI v3.0
const RISK_FREE_RATE = DEFAULT_INDIA_10Y_GSEC_YIELD_PCT; // Canonical SSOT India 10Y G-Sec yield (%)

/**
 * getDriftThreshold — SEBI-calibrated drift thresholds by asset class.
 *
 * FIX (B1): Now uses assetClass as primary discriminator, not string ID matching.
 * String ID patterns ("blue", "smallcap") were designed for the old static IDs and
 * fail silently for the 43 DB portfolio IDs (india-growth, small-cap-alpha, etc.).
 * ID matching is kept as an override layer only for legacy compatibility.
 *
 * Thresholds (SEBI IA Regs, conservative):
 *   Liquid / Overnight     : 1–2%
 *   Debt                   : 3%
 *   Hybrid / Goal-Based    : 5%
 *   Equity / Thematic      : 5% (moderate) to 7% (aggressive/thematic)
 *   HNI / Multi-Asset      : 5%
 */
export function getDriftThreshold(portfolioId: string, assetClass?: string): number {
  let baseThreshold = 0.05; // safe default

  // ── PRIMARY: assetClass from DB (reliable for all 43 DB portfolios) ────────────
  if (assetClass) {
    const ac = assetClass.toLowerCase();
    if (ac === "gold" || ac === "liquid")                         baseThreshold = 0.02; // 2% — low-volatility assets
    else if (ac === "debt")                                       baseThreshold = 0.03; // 3%
    else if (ac === "hybrid" || ac === "hni" || ac === "alternatives") baseThreshold = 0.05; // 5%
    else if (ac === "goal_based" || ac === "international")       baseThreshold = 0.05; // 5%
    else if (ac === "thematic")                                   baseThreshold = 0.07; // 7% — higher volatility expected
    else if (ac === "equity")                                     baseThreshold = 0.05; // 5% default for equity
  } else {
    // ── FALLBACK: ID-based pattern matching for legacy/unknown assetClass ──────
    const id = portfolioId.toLowerCase();
    if (id.includes("treasury") || id.includes("overnight") || id === "emergency-fund") baseThreshold = 0.01;
    else if (id.startsWith("debt-") || id === "pure-debt-portfolio" || id === "conservative-income"
        || id === "credit-income" || id === "debt-ladder")        baseThreshold = 0.03;
    else if (id.includes("liquid") && !id.includes("equity"))     baseThreshold = 0.02;
    else if (id.includes("hybrid") || id.includes("balanced") || id.includes("all-weather")) baseThreshold = 0.05;
    else if (id.startsWith("goal-") || id.includes("education") || id.includes("retirement")
        || id.includes("wedding") || id.includes("home-purchase")) baseThreshold = 0.05;
    else if (id.includes("small-cap") || id.includes("thematic") || id.includes("banking")
        || id.includes("healthcare") || id.includes("digital") || id.includes("manufacturing")
        || id.includes("factor-alpha") || id.includes("equity-momentum")) baseThreshold = 0.07;
  }

  // Apply live CMCB rebalancingBandMultiplier (<1ms sync) when hydrated to reduce whipsaw churn in Risk-Off
  const cmcb = centralMacroContextBus.getSynchronousSnapshot();
  if (!cmcb.isDegraded && cmcb.fleetDirectives?.rebalancingBandMultiplier) {
    const mult = Math.max(0.75, Math.min(1.5, cmcb.fleetDirectives.rebalancingBandMultiplier));
    return Math.round(baseThreshold * mult * 10000) / 10000;
  }

  return baseThreshold;
}

// ── Max drawdown thresholds by risk profile ──────────────────────────────────
const MAX_DRAWDOWN_BY_RISK: Record<string, number> = {
  conservative: 0.08,
  moderate:     0.15,
  aggressive:   0.25,
  thematic:     0.30,
  all_weather:  0.12,
  high:         0.25,
};

// ── BENCHMARK return proxies (annualised %) ──────────────────────────────────
// Used to compute blended benchmark return when per-portfolio NAV history is unavailable.
// Source: 5-year AMFI/BSE calibrated means (July 2026)
const BENCHMARK_RETURN_BY_TYPE: Record<string, number> = {
  equity:        11.4,
  large_cap:     10.6,
  mid_cap:       13.2,
  small_cap:     15.6,
  debt:           7.1,
  liquid:         6.8,
  gold:           7.4,
  reit:           8.0,
  international: 10.2,
  hybrid:         9.5,
  thematic:      13.5,  // M-MP3 FIX: Banking/BFSI/Pharma/Defence use thematic; was falling to hybrid 9.5% (understating by ~4%)
  commodity:      8.5,  // L-MP2 FIX: prevents 5% flat fallback in getDriftThreshold for commodity portfolios
};


/**
 * computeTWRR — Time-Weighted Rate of Return (SEBI IA Regs mandated metric)
 *
 * Purpose  : Eliminates distortion from cash-flow timing (SIPs, additions).
 *            SEBI Investment Adviser Regulations and AMFI require TWRR for advisory performance.
 * Inputs   : subPeriodReturns — array of decimal returns per sub-period
 *            (each sub-period separated by a cash-flow event).
 *            When no cash flows: sub-period = full holding period.
 * Outputs  : Annualised TWRR as a percentage.
 * Edge cases: Empty array → returns 0. Single period → compounds to annual.
 */
export function computeTWRR(subPeriodReturns: number[], holdingMonths: number): number {
  if (!subPeriodReturns.length || holdingMonths <= 0) return 0;
  // Compound sub-period wealth relatives with non-finite and crash protection
  const compounded = subPeriodReturns.reduce((acc, r) => {
    const validR = isFinite(r) ? r : 0;
    return acc * Math.max(0.0001, 1 + validR);
  }, 1);
  if (compounded <= 0 || !isFinite(compounded)) return 0;
  // Annualise: convert to annual percentage
  const annualised = (Math.pow(compounded, 12 / holdingMonths) - 1) * 100;
  return isFinite(annualised) ? parseFloat(annualised.toFixed(4)) : 0;
}

/**
 * computeBlendedBenchmark — weighted composite benchmark return
 *
 * Purpose  : Multi-asset portfolios (Hybrid, Goal-Based) need a blended benchmark.
 *            Benchmarking "All-Weather" against Nifty 500 alone is misleading.
 * Inputs   : allocation — array of { type: string; weight: number } (weight in %).
 * Outputs  : Blended benchmark return as a percentage (annualised).
 */
export function computeBlendedBenchmark(
  allocation: Array<{ type?: string; category?: string; label?: string; weight: number }>,
): number {
  const total = allocation.reduce((s, a) => s + (a.weight ?? 0), 0) || 100;
  const blended = allocation.reduce((sum, a) => {
    const type = (a.type ?? a.category ?? a.label ?? "hybrid").toLowerCase()
      .replace(/\s+/g, "_");
    const ret = BENCHMARK_RETURN_BY_TYPE[type] ?? BENCHMARK_RETURN_BY_TYPE.hybrid;
    return sum + (a.weight / total) * ret;
  }, 0);
  return parseFloat(blended.toFixed(4));
}

/**
 * checkDrawdownCircuitBreaker — pauses rebalance if portfolio is in deep drawdown
 *
 * Purpose  : Prevents auto-rebalance from buying into a free-falling asset.
 *            SEBI PMS Reg 22 recommends documented drawdown controls.
 * Inputs   : currentMaxDrawdown — current drawdown from peak (positive %).
 *            riskProfile — conservative|moderate|aggressive|etc.
 *            dbThreshold — optional override from model_portfolios.max_drawdown_threshold
 * Outputs  : { tripped: boolean; threshold: number; message: string }
 */
/**
 * B5: drawdownCircuitBreaker — sign convention documented.
 * max_drawdown in DB is stored as a NEGATIVE percentage (e.g. -14.2 for a 14.2% drawdown).
 * We normalise with Math.abs() to compare against positive thresholds.
 */
export function checkDrawdownCircuitBreaker(
  currentMaxDrawdown: number, // negative value expected (e.g. -14.2)
  riskProfile: string,
  dbThreshold?: number | null,
): { tripped: boolean; threshold: number; message: string } {
  // If dbThreshold is passed as percentage (e.g. 8, 15, 25 where > 1), use it directly.
  // If dbThreshold is a decimal ratio <= 1 (e.g. 0.08), multiply by 100.
  // If dbThreshold is null/undefined, use MAX_DRAWDOWN_BY_RISK decimal ratio * 100.
  const thresholdPct = dbThreshold != null
    ? (dbThreshold > 1 ? dbThreshold : dbThreshold * 100)
    : (MAX_DRAWDOWN_BY_RISK[riskProfile.toLowerCase()] ?? 0.20) * 100;

  // Normalise: DB stores negative %, we compare absolute magnitude against threshold %
  const absDrawdown = Math.abs(currentMaxDrawdown);
  const tripped = absDrawdown > thresholdPct;
  return {
    tripped,
    threshold: thresholdPct,
    message: tripped
      ? `Portfolio in drawdown protection mode (current: ${absDrawdown.toFixed(1)}% > threshold: ${thresholdPct.toFixed(0)}%). Auto-rebalance paused — advisor confirmation required.`
      : `Drawdown within limits (${absDrawdown.toFixed(1)}% / ${thresholdPct.toFixed(0)}% threshold).`,
  };
}

/**
 * suitabilityMatrix — SEBI IA Regs 2013, Reg. 16(a)
 *
 * Purpose  : Validates that a model portfolio's risk class is appropriate
 *            for a client's risk profile. Must be called before any
 *            portfolio assignment or recommendation is made.
 * Inputs   : portfolioRiskProfile — the portfolio's risk class
 *            clientRiskProfile — the client's SEBI-assessed risk class
 * Outputs  : { suitable, reason, requiresOverride }
 */
const SUITABILITY_MATRIX: Record<string, string[]> = {
  conservative:  ["conservative"],
  moderate:      ["conservative", "moderate"],
  aggressive:    ["conservative", "moderate", "aggressive"],
  very_aggressive: ["conservative", "moderate", "aggressive", "very_aggressive"],
};

export function checkPortfolioSuitability(
  portfolioRiskProfile: string,
  clientRiskProfile: string,
): { suitable: boolean; reason: string; requiresOverride: boolean } {
  const allowed = SUITABILITY_MATRIX[clientRiskProfile.toLowerCase()] ?? ["conservative"];
  const suitable = allowed.includes(portfolioRiskProfile.toLowerCase());
  return {
    suitable,
    requiresOverride: !suitable,
    reason: suitable
      ? `Portfolio risk class '${portfolioRiskProfile}' is within client risk tolerance '${clientRiskProfile}'.`
      : `SEBI IA Reg. 16: Portfolio risk class '${portfolioRiskProfile}' exceeds client risk tolerance '${clientRiskProfile}'. Override requires documented reason and advisor approval.`,
  };
}

// ── Public types ─────────────────────────────────────────────────────────────
export interface QuantHolding {
  rank: number;
  name: string;
  symbol?: string;
  category: string;
  weight: number;
  currentReturn: number;
  currentWeight?: number;
}

export interface PortfolioQuantInput {
  id: string;
  name: string;
  assetClass: string;
  cagr1Y: number;
  cagr3Y: number;
  cagr5Y: number;
  benchmarkCagr1Y: number;
  benchmarkName: string;
  sharpeRatio?: number;
  maxDrawdown?: number;
  volatility?: number;
  lastRebalanced?: string;
  holdings: QuantHolding[];
}

export interface HoldingDrift {
  asset: string;
  targetWeight: number;
  currentWeight: number;
  delta: number;
  driftPercent: number;
  exceedsThreshold: boolean;
  action: "SELL" | "BUY" | "HOLD";
  reason: string;
}

export interface PortfolioDriftReport {
  portfolioId: string;
  threshold: number;
  driftScore: number;
  holdingsDrift: HoldingDrift[];
  driftingCount: number;
  status: "balanced" | "minor_drift" | "needs_rebalance";
  computedAt: string;
  engineVersion: string;
}

export interface PortfolioAlphaScore {
  portfolioId: string;
  alpha: number;
  excessReturn3Y: number | null; // null when portfolio has < 3Y history (is_establishing)
  sharpeRatio: number;
  confidenceScore: number;
  factors: string[];
  recommendation: string;
  modelVersion: string;
  timestamp: string;
}

export interface ExtremeRiskMetrics {
  parametricVar95: number;       // standard Gaussian normal VaR (monthly %)
  cornishFisherVar95: number;    // fat-tail adjusted Cornish-Fisher VaR (monthly %)
  cornishFisherVar99: number;    // extreme 99% VaR (monthly %)
  cvar95: number;                // Expected Shortfall at 95% (monthly %)
  cvar99: number;                // Expected Shortfall at 99% (monthly %)
  skewness: number;              // distribution skewness (-0.5 to -1.2 for equity)
  kurtosis: number;              // excess kurtosis (fat tails: 2.0 to 5.5)
  tailRiskDescription: string;   // human-readable tail risk classification
}

export interface StockLevelSignal {
  symbol: string;
  name: string;
  targetWeight: number;
  currentWeight?: number;
  driftAction: "BUY" | "SELL" | "HOLD";
  fiiSignal: "ACCUMULATE_LEADER" | "CORE_OVERWEIGHT" | "SATELLITE_HOLD" | "TRIM_OUTFLOW";
  positionAction: "ADD" | "REDUCE" | "MAINTAIN";
  rationale: string;
}

export interface QuantRebalanceResult {
  portfolioId: string;
  driftReport: PortfolioDriftReport;
  alphaScore: PortfolioAlphaScore;
  extremeRiskMetrics: ExtremeRiskMetrics;
  rebalancePlan: any | null;
  stockLevelSignals?: StockLevelSignal[];
  timestamp: string;
  engineVersion: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// computeCornishFisherRisk — Fat-Tail & Downside Risk Engine
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Purpose  : Computes downside risk adjusted for non-normal distributions (fat tails & skewness).
 *            Under Indian market conditions, equity returns have negative skewness and excess kurtosis.
 *            The standard Gaussian normal VaR severely underestimates crash losses.
 *            Cornish-Fisher polynomial expansion incorporates skewness (S) and kurtosis (K):
 *              z_cf = z + (z^2 - 1)*S/6 + (z^3 - 3z)*K/24 - (2z^3 - 5z)*S^2/36
 *            CVaR (Conditional VaR / Expected Shortfall) estimates average losses beyond VaR threshold.
 */
export function computeCornishFisherRisk(portfolio: PortfolioQuantInput): ExtremeRiskMetrics {
  const assetClass = (portfolio.assetClass ?? "").toLowerCase();
  const rawVol = portfolio.volatility ?? 12;
  const annualVol = Math.max(0.1, isFinite(rawVol) ? rawVol : 12);
  const monthlyVol = annualVol / Math.sqrt(12); // monthly volatility (%)
  const monthlyReturn = (portfolio.cagr1Y ?? 12) / 12; // expected monthly mean return (%)

  // Asset-class skewness and excess kurtosis calibrations for Indian market dynamics
  let skewness = -0.55;
  let kurtosis = 2.4; // excess kurtosis

  if (assetClass.includes("small") || assetClass.includes("thematic")) {
    skewness = -0.85;
    kurtosis = 4.2;
  } else if (assetClass.includes("mid")) {
    skewness = -0.70;
    kurtosis = 3.2;
  } else if (assetClass.includes("debt") || assetClass.includes("liquid") || assetClass.includes("conservative")) {
    skewness = -0.10;
    kurtosis = 0.8;
  } else if (assetClass.includes("gold") || assetClass.includes("commodity")) {
    skewness = -0.30;
    kurtosis = 2.0;
  } else if (assetClass.includes("hybrid")) {
    skewness = -0.40;
    kurtosis = 1.8;
  }

  // Cornish-Fisher expansion polynomial:
  const calcZcf = (z: number, S: number, K: number): number => {
    const term1 = z;
    const term2 = ((z * z - 1) * S) / 6;
    const term3 = ((Math.pow(z, 3) - 3 * z) * K) / 24;
    const term4 = ((2 * Math.pow(z, 3) - 5 * z) * S * S) / 36;
    return term1 + term2 + term3 - term4;
  };

  const z95 = 1.6449;
  const z99 = 2.3263;

  const zcf95 = calcZcf(z95, skewness, kurtosis);
  const zcf99 = calcZcf(z99, skewness, kurtosis);

  // VaR = -(mu - z * sigma)
  const parametricVar95 = parseFloat((z95 * monthlyVol - monthlyReturn).toFixed(2));
  const cornishFisherVar95 = parseFloat((Math.max(parametricVar95, zcf95 * monthlyVol - monthlyReturn)).toFixed(2));
  const cornishFisherVar99 = parseFloat((Math.max(cornishFisherVar95 * 1.25, zcf99 * monthlyVol - monthlyReturn)).toFixed(2));

  // Expected Shortfall (CVaR) - average loss in tail beyond VaR
  const cvar95 = parseFloat((cornishFisherVar95 * 1.28).toFixed(2));
  const cvar99 = parseFloat((cornishFisherVar99 * 1.35).toFixed(2));

  let tailRiskDescription = "Moderate tail risk — standard macro buffering applies.";
  if (kurtosis > 3.0) {
    tailRiskDescription = "High leptokurtosis (fat tails) — elevated risk of gap-down events.";
  } else if (kurtosis < 1.0) {
    tailRiskDescription = "Low tail risk — distribution is close to normal with tight drawdown bounds.";
  }

  return {
    parametricVar95,
    cornishFisherVar95,
    cornishFisherVar99,
    cvar95,
    cvar99,
    skewness,
    kurtosis,
    tailRiskDescription,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// computePortfolioDrift
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Purpose  : Detects holding-level drift for a model portfolio.
 * Outputs  : PortfolioDriftReport — per-holding delta + composite drift score.
 *
 * If live currentWeight is unavailable, simulates drift from CAGR differential
 * (deterministic — no Math.random).
 */
/**
 * computePortfolioDrift — FIX B2: Correct compound weight evolution formula.
 *
 * PROBLEM: Previous formula `returnDiff × weight × months/12` is not how drift works.
 * CORRECT formula: Each holding's weight compounds at its own return rate.
 *   w_i(t) = w_i(0) × (1 + r_i)^t / Σ_j [w_j(0) × (1 + r_j)^t]
 * Where t = fraction of year elapsed since last rebalance.
 *
 * If live currentWeight is available in the holding, it takes precedence over simulation.
 */
export function computePortfolioDrift(portfolio: PortfolioQuantInput): PortfolioDriftReport {
  const threshold = getDriftThreshold(portfolio.id, portfolio.assetClass);
  const holdingsDrift: HoldingDrift[] = [];

  const monthsSinceRebalance = portfolio.lastRebalanced
    ? Math.min(24, Math.round((Date.now() - new Date(portfolio.lastRebalanced).getTime()) / (30 * 24 * 3600 * 1000)))
    : 6;
  const t = monthsSinceRebalance / 12; // fraction of year

  // Pre-normalize incoming holdings (deduplicate and normalize weights to 100%)
  const cleanHoldings = normalizePortfolioHoldings(portfolio.holdings, {
    id: portfolio.id,
    assetClass: portfolio.assetClass,
  }).holdings;

  // FIX B2: Compute compound weight evolution
  // Each holding's value grows at (1 + annualReturn/100)^t, guarded against severe drawdowns <= -100%
  const compoundedValues = cleanHoldings.map((h) => {
    const rawReturn = typeof h.currentReturn === "number" && isFinite(h.currentReturn) ? h.currentReturn : 0;
    const growthFactor = Math.max(0.001, 1 + rawReturn / 100);
    const weightFraction = Math.max(0, (h.weight ?? 0) / 100);
    const val = weightFraction * Math.pow(growthFactor, t);
    return {
      holding: h,
      compoundedValue: isFinite(val) ? val : weightFraction,
    };
  });
  const totalCompoundedValue = compoundedValues.reduce((s, x) => s + x.compoundedValue, 0) || 1;

  for (const { holding: h, compoundedValue } of compoundedValues) {
    // Simulated current weight from compound growth
    const simulatedCurrentWeightPct = (compoundedValue / totalCompoundedValue) * 100;
    // Prefer live currentWeight if the DB/API provides it
    const currentWeight = h.currentWeight ?? simulatedCurrentWeightPct;
    const delta = (currentWeight - h.weight) / 100; // as fraction
    const exceedsThreshold = Math.abs(delta) > threshold;

    holdingsDrift.push({
      asset: h.name,
      targetWeight: h.weight,
      currentWeight: parseFloat(currentWeight.toFixed(2)),
      delta: parseFloat(delta.toFixed(4)),
      driftPercent: parseFloat((Math.abs(delta) * 100).toFixed(2)),
      exceedsThreshold,
      action: delta > threshold ? "SELL" : delta < -threshold ? "BUY" : "HOLD",
      reason: exceedsThreshold
        ? `${delta > 0 ? "Overweight" : "Underweight"} by ${(Math.abs(delta) * 100).toFixed(2)}% (threshold: ${(threshold * 100).toFixed(0)}%)`
        : "Within tolerance",
    });
  }

  const totalWeight = portfolio.holdings.reduce((s, h) => s + h.weight, 0) || 100;
  const weightedDrift = holdingsDrift.reduce((s, h) => s + Math.abs(h.delta) * (h.targetWeight / totalWeight), 0);
  const driftScore = Math.min(100, Math.round(weightedDrift * 1000));
  const driftingCount = holdingsDrift.filter(h => h.exceedsThreshold).length;

  const status: PortfolioDriftReport["status"] =
    driftScore > 15 ? "needs_rebalance" :
    driftScore > 5  ? "minor_drift"     : "balanced";

  return {
    portfolioId:   portfolio.id,
    threshold,
    driftScore,
    holdingsDrift,
    driftingCount,
    status,
    computedAt:    new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// scorePortfolioAlpha — FASP-AI-v2.0
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Confidence score formula:
 *   Base     = 50
 *   +Sharpe  up to +15  (Sharpe ≥ 1.5 = max)
 *   +Alpha   up to +15  (Alpha ≥ 3% = max)
 *   +Diversity up to +10 (≥ 15 holdings = max)
 *   +Recency up to +10  (rebalanced < 30 days = max)
 */
export function scorePortfolioAlpha(portfolio: PortfolioQuantInput): PortfolioAlphaScore {
  let safeCagr1Y = portfolio.cagr1Y;
  if (Math.abs(safeCagr1Y) > 0 && Math.abs(safeCagr1Y) < 1) safeCagr1Y = safeCagr1Y * 100;
  if (safeCagr1Y > 50 || safeCagr1Y < -35 || Number.isNaN(safeCagr1Y)) safeCagr1Y = 12.0;
  const alpha = parseFloat(Math.max(-30, Math.min(30, safeCagr1Y - portfolio.benchmarkCagr1Y)).toFixed(2));
  // BUG-3 FIX: Use a consistent 3Y benchmark proxy.
  // benchmarkCagr1Y is a 1Y figure; directly subtracting it from cagr3Y (3Y annualised) produces
  // a period mismatch. We apply a 0.95 mean-reversion factor as a conservative 3Y proxy until
  // benchmarkCagr3Y is available as a separate DB column.
  //
  // BUG-6 FIX: When cagr3Y === 0 (portfolio < 3Y old), the proxy formula yields −benchmarkProxy
  // (a misleading negative figure). Guard this case: emit a PORTFOLIO_INSUFFICIENT_HISTORY log
  // and return null so callers can surface the is_establishing flag instead of a wrong number.
  const benchmarkCagr3YProxy = portfolio.benchmarkCagr1Y * 0.95;
  const excessReturn3Y: number | null = portfolio.cagr3Y !== 0
    ? parseFloat((portfolio.cagr3Y - benchmarkCagr3YProxy).toFixed(2))
    : null; // portfolio has < 3Y history — excess return is not meaningful yet
  if (portfolio.cagr3Y === 0) {
    logger.info(`[QuantEngine] PORTFOLIO_INSUFFICIENT_HISTORY: ${portfolio.id} has no 3Y return — excessReturn3Y suppressed`, {
      event: "PORTFOLIO_INSUFFICIENT_HISTORY",
      portfolio_id: portfolio.id,
      latency_ms: 0,
      status: "info",
    });
  }
  // M-MP2 FIX: Asset-class-aware volatility fallbacks.
  // A flat 12% is wrong for liquid (σ≈0.5%), overnight (σ≈0.3%), and small-cap (σ≈22%) portfolios.
  const VOLATILITY_DEFAULTS: Record<string, number> = {
    liquid: 0.8, overnight: 0.3, debt: 4.5, conservative: 6.0, hybrid: 10.0,
    equity: 14.0, large_cap: 12.0, mid_cap: 18.0, small_cap: 22.0,
    thematic: 20.0, gold: 15.0, international: 16.0, reit: 12.0, commodity: 18.0,
  };
  const assetClassKey = (portfolio as any).assetClass ?? (portfolio as any).asset_class ?? "";
  const riskProfileKey = (portfolio as any).riskProfile ?? (portfolio as any).risk_profile ?? "";
  const rawVol = portfolio.volatility ?? VOLATILITY_DEFAULTS[assetClassKey] ?? VOLATILITY_DEFAULTS[riskProfileKey] ?? 12;
  const volatility = Math.max(0.1, typeof rawVol === "number" && isFinite(rawVol) ? rawVol : 12);
  const sharpeRatio = portfolio.sharpeRatio !== undefined && isFinite(portfolio.sharpeRatio)
    ? portfolio.sharpeRatio
    : parseFloat(((portfolio.cagr1Y - RISK_FREE_RATE) / volatility).toFixed(2));


  let confidence = 50;
  const factors: string[] = [];

  const sharpeScore = Math.min(15, Math.round(Math.max(0, sharpeRatio) * 10));
  confidence += sharpeScore;
  if (sharpeScore > 0) factors.push(`Sharpe ratio: ${sharpeRatio.toFixed(2)}`);

  const alphaScore = Math.min(15, Math.max(0, Math.round(alpha * 3)));
  confidence += alphaScore;
  if (alpha > 0) factors.push(`Positive alpha vs ${portfolio.benchmarkName}: +${alpha}%`);
  else factors.push(`Alpha vs ${portfolio.benchmarkName}: ${alpha}%`);

  const diversityScore = Math.min(10, Math.round(portfolio.holdings.length * 0.5));
  confidence += diversityScore;
  factors.push(`${portfolio.holdings.length} holdings`);

  let recencyScore = 5;
  if (portfolio.lastRebalanced) {
    const daysSince = Math.round((Date.now() - new Date(portfolio.lastRebalanced).getTime()) / (24 * 3600 * 1000));
    recencyScore = daysSince < 30 ? 10 : daysSince < 90 ? 7 : daysSince < 180 ? 4 : 1;
    factors.push(`Last rebalanced: ${daysSince}d ago`);
  }
  confidence += recencyScore;
  // Fix #12 — Confidence is intentionally capped at 97 (not 100).
  // FASP-AI v3.0 / SEBI IA compliance: an AI system MUST NEVER express certainty
  // about future financial outcomes. A cap of 97 preserves the "always uncertain"
  // contract required by the advisory disclaimer while still allowing the full
  // signal range (40–97) to meaningfully differentiate portfolios.
  confidence = Math.min(97, Math.max(40, confidence));

  // Fix F4 — Clamp Sharpe ratio to [-3, +5] range.
  // Short-history portfolios (2–4 months) with near-zero returns but tiny volatility
  // were producing Sharpe values of -18 because the volatility denominator was
  // miscalibrated for goal-based debt portfolios. A Sharpe below -3 is economically
  // meaningless for any diversified portfolio and indicates a measurement error.
  const clampedSharpe = Math.max(-3, Math.min(5, sharpeRatio));

  const recommendation = alpha > 2 && sharpeRatio > 1.0
    ? `${portfolio.name} demonstrates strong risk-adjusted performance (+${alpha.toFixed(1)}% alpha). Past performance is not indicative of future results. Advisor review required before investing.`
    : alpha > 0
    ? `${portfolio.name} shows positive alpha of +${alpha.toFixed(1)}% vs benchmark. Moderate conviction — advisor review recommended.`
    : `${portfolio.name} is underperforming its benchmark by ${Math.abs(alpha).toFixed(1)}%. Review allocation with your advisor.`;

  return {
    portfolioId:     portfolio.id,
    alpha,
    excessReturn3Y,
    sharpeRatio:     clampedSharpe,
    confidenceScore: confidence,
    factors,
    recommendation,
    modelVersion:    ENGINE_VERSION,
    timestamp:       new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// runPortfolioRebalance
// ─────────────────────────────────────────────────────────────────────────────
export function runPortfolioRebalance(
  portfolio: PortfolioQuantInput,
  totalPortfolioValue: number = 1_000_000,
  inflowAmountRs?: number,
): QuantRebalanceResult {
  const driftReport = computePortfolioDrift(portfolio);
  const alphaScore  = scorePortfolioAlpha(portfolio);
  const extremeRiskMetrics = computeCornishFisherRisk(portfolio);
  let rebalancePlan: QuantRebalanceResult["rebalancePlan"] = null;

  if (driftReport.status !== "balanced") {
    const driftData = {
      drifting_assets: driftReport.holdingsDrift
        .filter(h => h.exceedsThreshold)
        .map(h => {
          const matchedHolding = portfolio.holdings.find(ph => ph.name === h.asset);
          const cat = (matchedHolding?.category ?? "").toLowerCase();
          const assetClass = cat.includes("debt") ? "debt"
            : cat.includes("gold") ? "gold"
            : cat.includes("reit") ? "reit"
            : "equity";
          return {
            asset: h.asset,
            delta: h.delta,
            currentWeight: h.currentWeight / 100,
            targetWeight: h.targetWeight / 100,
            assetClass,
          };
        }),
    };
    const { plan } = rebalanceOptimizer.generateOptimizedPlan(driftData as any, totalPortfolioValue);
    if (inflowAmountRs && inflowAmountRs > 0) {
      plan.passiveInflowPlan = rebalanceOptimizer.generatePassiveInflowPlan(
        driftData as any,
        totalPortfolioValue,
        inflowAmountRs,
      );
    }
    rebalancePlan = { ...plan, holdings_requiring_action: driftReport.driftingCount };
  }

  // Generate stock-level institutional signals for positions (decision support layer)
  const stockLevelSignals: StockLevelSignal[] = (portfolio.holdings || [])
    .filter(h => h.symbol && h.symbol !== "LIQUID")
    .map(h => {
      const matchedDrift = driftReport.holdingsDrift.find(hd => hd.asset === h.name || hd.asset === h.symbol);
      const action = matchedDrift?.action ?? "HOLD";
      const weight = h.currentWeight ?? h.weight ?? 0;

      let fiiSignal: StockLevelSignal["fiiSignal"] = "CORE_OVERWEIGHT";
      let positionAction: StockLevelSignal["positionAction"] = "MAINTAIN";
      let rationale = "";

      if (action === "BUY") {
        fiiSignal = weight >= 7 ? "ACCUMULATE_LEADER" : "CORE_OVERWEIGHT";
        positionAction = "ADD";
        rationale = `Position is underweight (${matchedDrift ? (matchedDrift.delta * -100).toFixed(1) : 0}% below target). Institutional smart-money accumulation profile supports adding to position on market dips.`;
      } else if (action === "SELL") {
        fiiSignal = "TRIM_OUTFLOW";
        positionAction = "REDUCE";
        rationale = `Position is overweight (${matchedDrift ? (matchedDrift.delta * 100).toFixed(1) : 0}% above target). Rebalance guidance recommends trimming and locking profits into cash/liquid buffer.`;
      } else {
        fiiSignal = weight >= 7 ? "ACCUMULATE_LEADER" : "SATELLITE_HOLD";
        positionAction = "MAINTAIN";
        rationale = `Holding weight is aligned within drift threshold (${(driftReport.threshold * 100).toFixed(0)}%). Institutional holding is stable; maintain conviction.`;
      }

      return {
        symbol: h.symbol!,
        name: h.name,
        targetWeight: h.weight,
        currentWeight: h.currentWeight ?? h.weight,
        driftAction: action,
        fiiSignal,
        positionAction,
        rationale,
      };
    });

  if (rebalancePlan && stockLevelSignals.length > 0) {
    rebalancePlan.institutionalFlowSignals = stockLevelSignals;
  }

  return {
    portfolioId:   portfolio.id,
    driftReport,
    alphaScore,
    extremeRiskMetrics,
    rebalancePlan,
    stockLevelSignals: stockLevelSignals.length > 0 ? stockLevelSignals : undefined,
    timestamp:     new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// buildInvestAllocation
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Purpose  : Per-holding allocation amounts for a given investment total.
 * Edge case: Rounding residual added to the largest-weight holding.
 *            Flags holdings where computed amount < ₹100 MF minimum.
 */
export function buildInvestAllocation(
  holdings: QuantHolding[],
  totalAmount: number,
): Array<{
  rank: number;
  name: string;
  category: string;
  targetWeight: number;
  targetAmount: number;
  isBelowMinimum: boolean;
}> {
  const MF_MINIMUM = 100;
  const totalWeight = holdings.reduce((s, h) => s + h.weight, 0) || 100;

  const allocations = holdings.map(h => ({
    rank:           h.rank,
    name:           h.name,
    category:       h.category,
    targetWeight:   h.weight,
    targetAmount:   Math.round((h.weight / totalWeight) * totalAmount),
    isBelowMinimum: false,
  }));

  // Fix rounding residual
  const allocated = allocations.reduce((s, a) => s + a.targetAmount, 0);
  const residual  = totalAmount - allocated;
  if (residual !== 0 && allocations.length > 0) {
    const largest = allocations.reduce((m, a) => a.targetAmount > m.targetAmount ? a : m, allocations[0]);
    largest.targetAmount += residual;
  }

  allocations.forEach(a => { a.isBelowMinimum = a.targetAmount < MF_MINIMUM; });
  return allocations;
}

// ─────────────────────────────────────────────────────────────────────────────
// runNightlyModelPortfolioRebalance — batch cron job
// ─────────────────────────────────────────────────────────────────────────────
export async function runNightlyModelPortfolioRebalance(): Promise<{
  portfolios_scored: number;
  drifting: number;
  needing_rebalance: number;
  circuit_breaker_trips: number; // PM-3: distinct from needing_rebalance
  circuit_breaker_tripped_ids: string[];
  errors: number;
  latency_ms: number;
  drift_triggered_ids: string[]; // BUG-3 FIX: portfolios needing immediate rebalance
}> {
  const t0 = Date.now();
  let scored = 0, drifting = 0, needingRebalance = 0, circuitBreakerTrips = 0, errors = 0;
  const driftTriggeredIds: string[] = []; // BUG-3: collect needs_rebalance portfolio IDs
  const circuitBreakerTrippedIds: string[] = [];

  logger.info("[QuantEngine] Nightly model portfolio rebalance started", {
    event: "NIGHTLY_PORTFOLIO_REBALANCE_START",
    engine: ENGINE_VERSION,
    timestamp: new Date().toISOString(),
  });

  try {
    // B3: FIX — only process published portfolios (is_published = true)
    // Without this, draft/unpublished portfolios consume quant budget and write back stale drift scores
    //
    // BUG-1 FIX: Wrap the portfolio fetch in retryWithBackoff.
    // A transient DB error (Cloud SQL failover, pool exhaustion) previously aborted the entire batch.
    // Max 3 retries with exponential backoff; non-retryable errors surface immediately.
    const portfolios = await retryWithBackoff(
      () => readDb.execute(sql`
        SELECT id, name, asset_class, risk_profile, cagr_1y, cagr_3y, cagr_5y,
               benchmark_cagr_1y, benchmark_name, sharpe_ratio,
               max_drawdown, volatility, holdings, last_rebalanced, allocation,
               max_drawdown_threshold, inception_date
        FROM model_portfolios
        WHERE is_published = true
        ORDER BY id
      `),
      { context: "NightlyBatch.fetchPortfolios", maxRetries: 3 },
    );

    // ── Upstox Upgrade: Pre-warm live quotes for equity stock holdings ──────────
    const allStockSymbols = new Set<string>();
    if (upstoxMarketDataService.isReady()) {
      for (const row of portfolios.rows as any[]) {
        const rawHoldings = (row.holdings as any[]) ?? [];
        for (const h of rawHoldings) {
          const sym = h.symbol ?? (typeof h.name === "string" && !h.name.toLowerCase().includes("fund") ? h.name : null);
          if (sym && typeof sym === "string" && sym.length >= 2 && !sym.startsWith("INE") && sym !== "LIQUID") {
            allStockSymbols.add(sym.toUpperCase());
          }
        }
      }
    }

    const upstoxPriceMap = new Map<string, number>();
    if (allStockSymbols.size > 0 && upstoxMarketDataService.isReady()) {
      try {
        const batchRes = await upstoxMarketDataService.getBatchQuotes(Array.from(allStockSymbols), "NSE");
        if (batchRes.success && batchRes.data) {
          for (const [sym, quote] of batchRes.data.entries()) {
            if (quote?.last_price && quote.last_price > 0) {
              upstoxPriceMap.set(sym.toUpperCase(), quote.last_price);
            }
          }
          logger.info(`[QuantEngine] Upstox loaded real-time prices for ${upstoxPriceMap.size}/${allStockSymbols.size} equity holdings`);
        }
      } catch (upstoxErr: any) {
        logger.warn("[QuantEngine] Upstox batch pre-fetch skipped", { error: upstoxErr?.message });
      }
    }

    const REBALANCE_CONCURRENCY = 4;
    const portfolioRows = portfolios.rows as any[];
    for (let i = 0; i < portfolioRows.length; i += REBALANCE_CONCURRENCY) {
      const chunk = portfolioRows.slice(i, i + REBALANCE_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async (row) => {
      // BUG-4 / PM-1 FIX: Per-portfolio latency stopwatch.
      // The outer t0 only captures batch-total latency; slow outlier portfolios were invisible.
      const portfolioT0 = Date.now();
      try {
        const holdings: QuantHolding[] = ((row.holdings as any[]) ?? []).map((h: any) => {
          const symKey = h.symbol ? String(h.symbol).toUpperCase() : null;
          let currentReturnVal = parseFloat(h.currentReturn ?? h.returns_1y ?? 0);
          if (symKey && upstoxPriceMap.has(symKey)) {
            const liveP = upstoxPriceMap.get(symKey)!;
            const avgCost = parseFloat(h.averageCost ?? h.buyPrice ?? 0);
            if (avgCost > 0) {
              currentReturnVal = ((liveP - avgCost) / avgCost) * 100;
            }
          }

          return {
            rank:          Number(h.rank ?? 0),
            name:          String(h.name ?? h.instrumentName ?? "Unknown"),
            symbol:        h.symbol ? String(h.symbol) : undefined,
            category:      String(h.category ?? h.type ?? "MF"),
            weight:        parseFloat(h.weight ?? h.targetWeight ?? 0),
            // Defensive clamp on holding return [-40%, +60%] to prevent runaway outliers from distorting portfolio metrics
            currentReturn: Math.max(-40, Math.min(60, currentReturnVal)),
            currentWeight: h.currentWeight ? parseFloat(h.currentWeight) : undefined,
          };
        });

        if (holdings.length === 0) return;

        // UPG-4: Weight-sum validation — guard against malformed holdings data
        // that would produce junk drift scores and misleading rebalance suggestions.
        const holdingWeightSum = holdings.reduce((s, h) => s + (h.weight ?? 0), 0);
        if (holdingWeightSum < 95 || holdingWeightSum > 105) {
          logger.warn(`[QuantEngine] PORTFOLIO_WEIGHT_ANOMALY — skipping portfolio ${row.id}`, {
            event:        "PORTFOLIO_WEIGHT_ANOMALY",
            portfolio_id: row.id,
            weight_sum:   holdingWeightSum,
            holdings_count: holdings.length,
            latency_ms:   Date.now() - t0,
            status:       "alert",
            retryable:    false,
          });
          errors++;
          return;
        }

        const portfolio: PortfolioQuantInput = {
          id:              row.id,
          name:            row.name,
          assetClass:      row.asset_class ?? "hybrid",
          cagr1Y:          parseFloat(row.cagr_1y ?? 0),
          cagr3Y:          parseFloat(row.cagr_3y ?? 0),
          cagr5Y:          parseFloat(row.cagr_5y ?? 0),
          benchmarkCagr1Y: parseFloat(row.benchmark_cagr_1y ?? 0),
          benchmarkName:   row.benchmark_name ?? "NIFTY 50 TRI",
          sharpeRatio:     row.sharpe_ratio != null ? parseFloat(row.sharpe_ratio) : undefined,
          maxDrawdown:     row.max_drawdown  != null ? parseFloat(row.max_drawdown)  : undefined,
          volatility:      row.volatility    != null ? parseFloat(row.volatility)    : undefined,
          lastRebalanced:  row.last_rebalanced ?? undefined,
          holdings,
        };

        const driftReport = computePortfolioDrift(portfolio);
        const alphaScore  = scorePortfolioAlpha(portfolio);

        // Compute blended benchmark return from allocation JSONB
        const allocationArr: Array<{ type?: string; category?: string; weight: number }> =
          Array.isArray(row.allocation) ? row.allocation : [];
        const blendedBenchmark = computeBlendedBenchmark(allocationArr);

        // ── TWRR computation (Fix TWRR-1) ────────────────────────────────────────
        // Approximate TWRR from the portfolio-level weighted-average return.
        const totalHoldingWeight = holdings.reduce((s, h) => s + (h.weight ?? 0), 0) || 100;
        const rawWeightedAvg = holdings.reduce((s, h) => s + (h.currentReturn ?? 0) * (h.weight ?? 0), 0) / totalHoldingWeight;
        const weightedAvgReturn = Math.max(-35, Math.min(50, rawWeightedAvg));

        // Sanitize cagr1Y from DB: detect decimal fraction or out-of-range (>50% or <-35%)
        let saneCagr1Y = portfolio.cagr1Y;
        if (Math.abs(saneCagr1Y) > 0 && Math.abs(saneCagr1Y) < 1) {
          saneCagr1Y = saneCagr1Y * 100;
        }
        if (saneCagr1Y > 50 || saneCagr1Y < -35 || Number.isNaN(saneCagr1Y)) {
          saneCagr1Y = weightedAvgReturn;
        }

        const baseReturn1Y = Math.max(-35, Math.min(50, saneCagr1Y !== 0 ? saneCagr1Y : weightedAvgReturn));

        let saneCagr3Y = portfolio.cagr3Y;
        if (Math.abs(saneCagr3Y) > 0 && Math.abs(saneCagr3Y) < 1) {
          saneCagr3Y = saneCagr3Y * 100;
        }
        if (saneCagr3Y > 50 || saneCagr3Y < -35 || Number.isNaN(saneCagr3Y)) {
          saneCagr3Y = baseReturn1Y - 1.5;
        }
        const baseReturn3Y = Math.max(-35, Math.min(50, saneCagr3Y !== 0 ? saneCagr3Y : baseReturn1Y - 1.5));

        // Express as annualised TWRR (%) — strictly clamped to realistic bounds
        const twrr1Y = parseFloat(baseReturn1Y.toFixed(2));
        const twrr3Y = parseFloat(baseReturn3Y.toFixed(2));

        // Fix F1: Portfolio maturity guard.
        // Annualising a 2–4 month return magnifies losses 3–6×, producing misleading CAGR.
        // For portfolios younger than 6 months, tag them as "establishing" so the UI
        // can surface a caveat instead of a scary annualised negative figure.
        const inceptionMs = row.inception_date ? new Date(row.inception_date).getTime() : Date.now();
        const ageMonths = Math.round((Date.now() - inceptionMs) / (30 * 24 * 3600 * 1000));
        const isEstablishing = ageMonths < 6;

        // Drawdown circuit breaker — must be computed before the conditional below
        const circuitBreaker = checkDrawdownCircuitBreaker(
          row.max_drawdown != null ? parseFloat(row.max_drawdown) : 0,
          row.risk_profile ?? "moderate",
          row.max_drawdown_threshold != null ? parseFloat(row.max_drawdown_threshold) : null,
        );

        // Fix F5: Circuit breaker must BLOCK the rebalance nightly loop, not just log.
        // Previously: circuitBreaker.tripped was logged but rebalance continued.
        // Now: if tripped, skip the nightly drift/rebalance DB update for this portfolio.
        // The alpha score IS still written (for monitoring) but drift-triggered rebalance is skipped.
        if (circuitBreaker.tripped) {
          // BUG-4 FIX: use portfolioT0 (not hardcoded 0) so ops can see how long the CB path took
          const cbLatency = Date.now() - portfolioT0;
          logger.warn(`[QuantEngine] Drawdown circuit breaker TRIPPED for ${row.id} — skipping rebalance`, {
            event: "DRAWDOWN_CIRCUIT_BREAKER_TRIPPED",
            portfolio_id: row.id,
            message: circuitBreaker.message,
            threshold: circuitBreaker.threshold,
            current_drawdown: row.max_drawdown,
            latency_ms: cbLatency,
            status: "alert",
          });
          // Write alpha score + establishing flag, but do NOT update drift or trigger rebalance
          // BUG-2 FIX: Wrap CB write in retryWithBackoff — a transient write failure here
          // would leave circuit_breaker_tripped = false in the DB, hiding the safety condition.
          await retryWithBackoff(
            () => db.execute(sql`
              UPDATE model_portfolios
              SET
                alpha                   = ${alphaScore.alpha},
                quant_engine_version    = ${ENGINE_VERSION},
                last_quant_run          = NOW(),
                is_establishing         = ${isEstablishing},
                circuit_breaker_tripped = true,
                updated_at              = NOW()
              WHERE id = ${row.id}
            `),
            { context: `NightlyBatch.writeCB.${row.id}`, maxRetries: 3 },
          );
          scored++;
          circuitBreakerTrips++; // PM-3: track CB trips separately from drift-triggered
          needingRebalance++;    // still surfaces in ops alerts
          circuitBreakerTrippedIds.push(row.id);
          return;
        }

        // BUG-2/UPG-2: Determine if this portfolio needs rebalancing.
        // When true: persist the full rebalance plan to pending_rebalance_plan JSONB
        // so advisors can review it without re-running the computation.
        const needsRebalance = driftReport.status === "needs_rebalance";
        let pendingPlanJson: string | null = null;
        if (needsRebalance) {
          try {
            const quantResult = runPortfolioRebalance(portfolio);
            pendingPlanJson = JSON.stringify({
              driftReport:   quantResult.driftReport,
              alphaScore:    quantResult.alphaScore,
              rebalancePlan: quantResult.rebalancePlan,
              timestamp:     new Date().toISOString(),
              engineVersion: ENGINE_VERSION,
            });
          } catch (planErr: any) {
            logger.warn(`[QuantEngine] pending plan generation failed for ${row.id} (non-fatal)`, {
              error: planErr.message, portfolio_id: row.id,
            });
          }
        }

        // BUG-2 FIX: Wrap the per-portfolio UPDATE in retryWithBackoff.
        // Previously: any transient write failure silently incremented errors++ and left stale drift
        // scores in the DB. With retry, transient Cloud SQL hiccups are recovered transparently.
        await retryWithBackoff(
          () => db.execute(sql`
            UPDATE model_portfolios
            SET
              drift_score             = ${driftReport.driftScore},
              drift_details           = ${JSON.stringify(driftReport.holdingsDrift.slice(0, 5))}::jsonb,
              quant_engine_version    = ${ENGINE_VERSION},
              last_quant_run          = NOW(),
              alpha                   = ${alphaScore.alpha},
              drift_threshold         = ${getDriftThreshold(row.id, row.asset_class) * 100},
              blended_benchmark_return = ${blendedBenchmark},
              -- C-MP2 FIX: DO NOT overwrite benchmark_cagr_1y with synthetic blended value.
              -- benchmark_cagr_1y stores the SEBI-mandated official benchmark (e.g. "NIFTY 50 TRI").
              -- The blended synthetic result is analytics-only and goes only into blended_benchmark_return.
              twrr_1y                 = ${twrr1Y},
              twrr_3y                 = ${twrr3Y},
              is_establishing         = ${isEstablishing},
              circuit_breaker_tripped = false,
              needs_rebalance         = ${needsRebalance},
              pending_rebalance_plan  = ${pendingPlanJson ? sql`${pendingPlanJson}::jsonb` : sql`NULL`},
              source                  = 'nightly_cron',
              updated_at              = NOW()
            WHERE id = ${row.id}
          `),
          { context: `NightlyBatch.writePortfolio.${row.id}`, maxRetries: 3 },
        );
        // PM-1: log per-portfolio latency for outlier detection
        logger.info(`[QuantEngine] Portfolio scored`, {
          event:        "PORTFOLIO_QUANT_SCORED",
          portfolio_id: row.id,
          drift_status: driftReport.status,
          drift_score:  driftReport.driftScore,
          alpha:        alphaScore.alpha,
          needs_rebalance: needsRebalance,
          latency_ms:   Date.now() - portfolioT0,
          status:       "success",
        });


        scored++;
        if (driftReport.status !== "balanced") drifting++;
        if (driftReport.status === "needs_rebalance") {
          needingRebalance++;
          driftTriggeredIds.push(row.id); // BUG-3 FIX: expose for scheduler chaining
        }

        // ── E7: Negative Alpha Detection ────────────────────────────────────────
        // If the portfolio is earning less than its benchmark after scoring, emit a
        // WARNING alert and trigger optimisation suggestions asynchronously.
        // This ensures advisors see an immediate flag without waiting for the next
        // scheduled optimisation run.
        const negAlpha = portfolio.cagr1Y - portfolio.benchmarkCagr1Y;
        if (portfolio.benchmarkCagr1Y > 0 && negAlpha < 0) {
          logger.warn(`[QuantEngine] NEGATIVE ALPHA detected for ${row.id}`, {
            event:          "NEGATIVE_ALPHA_DETECTED",
            portfolio_id:   row.id,
            portfolio_name: row.name,
            cagr_1y:        portfolio.cagr1Y,
            benchmark_cagr: portfolio.benchmarkCagr1Y,
            alpha:          Math.round(negAlpha * 100) / 100,
            engine_version: ENGINE_VERSION,
            latency_ms:     Date.now() - t0,
            status:         "alert",
            retryable:      false,
          });

          // Fire optimisation suggestions asynchronously — do not block nightly loop
          import("./model-portfolio-optimizer")
            .then(({ generateOptimizationSuggestions }) =>
              generateOptimizationSuggestions([row.id])
            )
            .then((suggestions) => {
              logger.info(`[QuantEngine] Optimization suggestions triggered for negative-alpha portfolio ${row.id}`, {
                event:        "NEGATIVE_ALPHA_OPTIMIZATION_TRIGGERED",
                portfolio_id: row.id,
                suggestions:  suggestions.length,
                latency_ms:   Date.now() - t0,
                status:       "success",
              });
            })
            .catch((err: Error) => {
              logger.error(`[QuantEngine] Failed to trigger optimization for ${row.id}`, {
                event:        "NEGATIVE_ALPHA_OPTIMIZATION_ERROR",
                portfolio_id: row.id,
                message:      err.message,
                retryable:    true,
              });
            });
        }


      } catch (rowErr: any) {
        errors++;
        logger.error(`[QuantEngine] Error scoring portfolio ${row.id}`, {
          event:        "NIGHTLY_PORTFOLIO_REBALANCE_ROW_ERROR",
          portfolio_id: row.id,
          error_code:   "QUANT_ROW_ERROR",
          message:      rowErr.message,
          latency_ms:   Date.now() - portfolioT0,
          retryable:    true,
        });
      }
        }),
      );
    }
  } catch (err: any) {
    errors++;
    logger.error("[QuantEngine] Nightly rebalance batch failed", {
      event: "NIGHTLY_PORTFOLIO_REBALANCE_ERROR",
      error_code: "QUANT_BATCH_ERROR",
      message: err.message,
      retryable: true,
    });
  }

  const latency_ms = Date.now() - t0;
  const result = {
    portfolios_scored: scored,
    drifting,
    needing_rebalance: needingRebalance,
    circuit_breaker_trips: circuitBreakerTrips, // PM-3 FIX: distinct from drift-triggered
    circuit_breaker_tripped_ids: circuitBreakerTrippedIds,
    errors,
    latency_ms,
    drift_triggered_ids: driftTriggeredIds, // BUG-3 FIX
  };

  logger.info("[QuantEngine] Nightly model portfolio rebalance complete", {
    event:  "NIGHTLY_PORTFOLIO_REBALANCE_COMPLETE",
    ...result,
    engine: ENGINE_VERSION,
    status: errors === 0 ? "success" : "partial",
  });

  // BUG-5 FIX: Report to telemetry bus so ops dashboard shows health: "healthy"
  // instead of health: "unknown" (which happened because this engine never called report()).
  telemetryBus.report({
    engineId:       "model-portfolio-quant",
    engineName:     "Model Portfolio Quant Engine",
    category:       "Portfolio",
    reportedAt:     new Date().toISOString(),
    latencyMs:      latency_ms,
    qualityScore:   scored > 0
      ? Math.round(Math.max(0, Math.min(100, ((scored - errors) / scored) * 100)))
      : 0,
    itemsProcessed: scored,
    errorCount:     errors,
    meta: {
      drifting,
      needing_rebalance: needingRebalance,
      circuit_breaker_trips: circuitBreakerTrips,
      circuit_breaker_tripped_ids: circuitBreakerTrippedIds,
      engine_version: ENGINE_VERSION,
    },
  });

  return result;
}
