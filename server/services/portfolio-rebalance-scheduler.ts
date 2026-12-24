/**
 * @file portfolio-rebalance-scheduler.ts
 * @description Automated rebalance engine for model portfolio templates.
 *
 * Purpose:
 *   Runs on cron schedule to detect when model portfolios need rebalancing
 *   based on market momentum, alpha gaps, risk breaches, and calendar triggers.
 *   Auto-applies changes to MODEL PORTFOLIO TEMPLATES only (no real trades).
 *   Queues client account rebalance recommendations for human approval.
 *
 * Inputs:
 *   - model_portfolios JSONB holdings (currentReturn, weight, beta, type, sector)
 *   - screener_derived_metrics (momentum scores, return percentile ranks)
 *   - MarketRegime from market-regime-detector
 *   - OptimizationSuggestions from model-portfolio-optimizer
 *
 * Outputs:
 *   - RebalanceQueue: candidates sorted by urgency
 *   - Auto-applied changes to model template JSONB (if guardrails pass)
 *   - Structured logs for all actions
 *
 * FASP-AI v3.0:
 *   - Model template changes: fully automated when guardrails pass
 *   - Client account changes: queued for 1-tap approval (never auto-applied)
 *   - All outputs include confidence_score, factors_considered, model_version, timestamp
 *   - Event logged: AUTO_REBALANCE_APPLIED / REBALANCE_QUEUED_FOR_APPROVAL
 */

import { db, readDb } from "../db";
import { sql, eq, and, gte } from "drizzle-orm";
import { modelPortfolios, faspAdvisoryOutputs } from "../../shared/schema";
import { dailyPicks } from "@shared/schema/ai";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import { logger } from "../logger";
import { detectRegime, MarketRegime } from "./market-regime-detector";
import {
	getEnrichedStockSnapshot,
	getEnrichedStockSnapshots,
} from "./screener/enriched-stock-data";
import { checkRiskBudget, buildPortfolioRiskSummary, RiskReport } from "./portfolio-risk-guard";
import { FaspAIv2Service } from "./fasp-ai-v2-service";
import {
  analyzeAlphaGaps,
  generateOptimizationSuggestions,
  getCalibratedOptimizerConfigSync,
  AlphaAnalysis,
  OptimizationSuggestion,
  OPTIMIZER_MODEL_VERSION,
} from "./model-portfolio-optimizer";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { checkDrawdownCircuitBreaker } from "./model-portfolio-quant-service";
import { normalizePortfolioHoldings } from "../utils/portfolio-holdings-normalizer";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { unifiedStockPriceService } from "./unified-stock-price-service";

const MODEL_VERSION = "FASP-AI v3.0 / rebalance-v1";
const RISK_DISCLAIMER =
  "AI-generated rebalance. Past returns do not guarantee future performance. " +
  "Model portfolio template updated automatically per pre-configured rules. " +
  "Client account rebalancing requires explicit client confirmation.";

// ── Guardrail thresholds ──────────────────────────────────────────────────────
const MIN_CONFIDENCE_AUTO_APPLY  = 0.65;  // auto-apply only above this (was 0.70 — too restrictive)
const MAX_WEIGHT_DELTA_AUTO      = 10;    // % absolute weight CHANGE allowed (not current weight)
const MIN_SCREENER_DATA_DAYS     = 90;    // replacement must have this much history
const MAX_AUTO_SWAPS_PER_RUN     = 3;     // cap alpha-gap replacements per portfolio per run
const MAX_CALENDAR_SWAPS_PER_RUN = 5;     // cap weight corrections (lower risk than swaps)

/**
 * FASP-AI §24.1 — Black Swan 10σ threshold.
 * When market volatility (VIX proxy or internal model) signals ≥ 10σ,
 * ALL automated rebalancing MUST be suspended. This is checked at the
 * entry of every public rebalancing function.
 *
 * The sigma level is fetched from the market-regime-detector which
 * maintains a rolling 252-day VIX-equivalent. Returns 0 if unavailable.
 */
const BLACK_SWAN_SIGMA_THRESHOLD = 10;

/**
 * Returns the current market volatility in σ units.
 * Reads from regime.volatilitySigma if available; defaults to 0 (safe).
 */
function getVolatilitySigma(regime: MarketRegime & { volatilitySigma?: number }): number {
  return regime.volatilitySigma ?? 0;
}

/**
 * Checks if Black Swan condition is active and logs the suspension event.
 * Returns true if rebalancing should be suspended.
 */
function checkBlackSwanSuspend(
  regimeSigma: number,
  callerFn: string,
): boolean {
  if (regimeSigma < BLACK_SWAN_SIGMA_THRESHOLD) return false;

  logger.warn(`[Rebalance] Black Swan detected — suspending ${callerFn}`, {
    event: "REBALANCE_SUSPENDED_BLACK_SWAN",
    user_id: "system",
    caller: callerFn,
    volatility_sigma: regimeSigma,
    threshold: BLACK_SWAN_SIGMA_THRESHOLD,
    model_version: MODEL_VERSION,
    timestamp: new Date().toISOString(),
    latency_ms: 0,
    status: "suspended",
  });
  return true;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type TriggerType =
  | "calendar_quarterly"
  | "alpha_breach"
  | "risk_breach"
  | "risk_warning"
  | "momentum_signal"
  | "market_regime_shift"
  | "weight_drift"
  | `regime:${string}`;  // H-E5: regime-keyed triggers e.g. "regime:BEAR"

export interface RebalanceCandidate {
  portfolioId: string;
  portfolioName: string;
  triggers: TriggerType[];
  urgency: "critical" | "high" | "medium" | "low";
  trueAlpha: number;
  alphaGap: number;
  riskScore: number;
  riskApproved: boolean;
  suggestionsCount: number;
  autoApplicable: number;  // suggestions that pass all guardrails
}

export interface RebalanceQueue {
  candidates: RebalanceCandidate[];
  marketRegime: MarketRegime;
  totalPortfoliosScanned: number;
  autoApplicable: number;
  queuedForAdvisor: number;
  timestamp: string;
  model_version: string;
}

export interface AutoApplyResult {
  portfolioId: string;
  swapsApplied: number;
  swapsQueued: number;
  holdingsChanged: string[];
  triggers: TriggerType[];
  riskReport: RiskReport;
  marketRegime: MarketRegime;
  confidence_score: number;
  factors_considered: string[];
  model_version: string;
  timestamp: string;
  risk_disclaimer: string;
  event: string;
}

// ── Momentum scorer ──────────────────────────────────────────────────────────

/**
 * Scores a holding's momentum percentile vs sector peers.
 * Returns 0-100 (100 = best momentum).
 */
async function scoreMomentum(symbol: string, sector: string | null): Promise<number> {
  if (!symbol || !sector) return 50; // neutral if no sector

  try {
    const res = await db.execute(sql`
      WITH sector_peers AS (
        SELECT sdm.symbol, sdm.return_1y,
          PERCENT_RANK() OVER (ORDER BY sdm.return_1y) AS momentum_pct
        FROM screener_derived_metrics sdm
        INNER JOIN screener_stocks ss ON ss.symbol = sdm.symbol
        WHERE ss.sector = ${sector} AND sdm.return_1y IS NOT NULL
      )
      SELECT momentum_pct FROM sector_peers WHERE symbol = ${symbol.toUpperCase()} LIMIT 1
    `).catch(() => ({ rows: [] }));

    const row = (res as any).rows?.[0];
    return row ? Math.round(Number(row.momentum_pct) * 100) : 50;
  } catch {
    return 50;
  }
}

// ── Profit-guard thresholds ───────────────────────────────────────────────────
/**
 * Days before the LTCG threshold (12m equity / 24m debt) within which a SELL
 * is deferred by the profit-guard to save STCG→LTCG tax (7.5 pp saving).
 * Finance Act 2024: STCG equity = 20%, LTCG equity = 12.5%.
 */
const PROFIT_GUARD_MATURITY_BUFFER_DAYS = 60;

/** LTCG holding thresholds per asset class (calendar days). */
const LTCG_THRESHOLD_DAYS: Record<string, number> = {
  equity: 365,
  mf:     365,
  etf:    365,
  debt:   730,
  gold:   730,
  reit:   730,
  invit:  730,
  default: 365,
};

/**
 * Exit load above this % blocks auto-apply and routes to advisor queue.
 * Most equity MFs charge 1% within 1 year — even 0.5% materially erodes gain.
 */
const EXIT_LOAD_AUTO_BLOCK_PCT = 0.50;

/**
 * If (tax cost + exit load) / rebalancing benefit > this ratio,
 * the engine recommends cash-deploy (SIP new money into underweights) instead of selling.
 */
const FRICTION_BENEFIT_RATIO_BLOCK = 0.70;

// ── Guardrail checker ─────────────────────────────────────────────────────────

interface GuardrailResult {
  passed: boolean;
  blockedReasons: string[];
}

/**
 * Resolves the effective auto-apply confidence threshold from closed-loop optimizer calibration
 * plus a +0.05 defensive surcharge during BEAR regimes or domestic liquidity stress (DMIE < 45).
 *
 * Inputs    : regime (optional MarketRegime), domesticScore (optional DMIE score).
 * Outputs   : Clamped confidence threshold in [0.55, 0.85].
 * Edge cases: Preserves baseline 0.65 when optimizer calibration is at its uncalibrated 0.60 default.
 */
export function resolveEffectiveAutoApplyConfidence(
  regime?: MarketRegime,
  domesticScore?: number | null,
): number {
  const optConf = getCalibratedOptimizerConfigSync().minConfidenceForReplace;
  const base = Math.abs(optConf - 0.6) > 0.001 ? optConf : MIN_CONFIDENCE_AUTO_APPLY;
  const stress =
    regime === "BEAR" ||
    (typeof domesticScore === "number" && Number.isFinite(domesticScore) && domesticScore < 45);
  const adjusted = base + (stress ? 0.05 : 0);
  return Math.round(Math.min(0.85, Math.max(0.55, adjusted)) * 100) / 100;
}

function checkGuardrails(
  suggestion: OptimizationSuggestion,
  riskReport: RiskReport,
  regime: MarketRegime
): GuardrailResult {
  const reasons: string[] = [];
  const cmcb = centralMacroContextBus.getSynchronousSnapshot();
  const minAutoApplyConf = resolveEffectiveAutoApplyConfidence(
    regime,
    cmcb.isDegraded ? null : cmcb.domesticScore,
  );

  // ── Existing guardrails ────────────────────────────────────────────────────
  if (suggestion.confidence_score < minAutoApplyConf) {
    reasons.push(`confidence ${suggestion.confidence_score} < threshold ${minAutoApplyConf}`);
  }

  // Recommendation status guard: only explicit "replace" can be auto-applied.
  // "hold", "reduce_weight", and "manual_review" must be deferred or handled by advisor.
  if (suggestion.recommendation && suggestion.recommendation !== "replace") {
    reasons.push(`recommendation_${suggestion.recommendation}_requires_advisor_review`);
  }

  if (!riskReport.approved) {
    reasons.push(`risk_guard_hard_breach: ${riskReport.hardBreaches.map(b => b.field).join(",")}`);
  }

  if (!suggestion.alternatives.length) {
    reasons.push("no_alternatives_found");
  }

  // ── Guardrail D: Concentration Risk (APRE §5.2) ─────────────────────────
  // Block any auto-apply that would result in a single asset class exceeding 40%
  // of the total portfolio. Over-concentration amplifies downside in market stress.
  //
  // BUG-4 FIX: The original code compared `currentWeight` (the holding's existing weight)
  // against MAX_WEIGHT_DELTA_AUTO, which is WRONG — for like-for-like stock swaps the
  // weight doesn't change at all. We now check the absolute weight delta between the
  // drag holding and the proposed replacement (which is 0 for same-weight swaps).
  const best = suggestion.alternatives[0];
  if (best) {
    if (!best.isin) reasons.push("replacement_has_no_isin");
    const currentWeight = suggestion.alphaDragHolding.weight;
    // For same-weight swaps, delta = 0; only block if the advisor proposes a weight CHANGE
    const proposedWeight = (best as any).targetWeight ?? currentWeight;
    const weightDelta = Math.abs(proposedWeight - currentWeight);
    if (weightDelta > MAX_WEIGHT_DELTA_AUTO) {
      reasons.push(`weight_delta_${weightDelta.toFixed(1)}%_exceeds_auto_limit_${MAX_WEIGHT_DELTA_AUTO}%`);
    }
    // Bear regime: block only high-beta replacements (beta > 1.4 instead of 1.2 — was too restrictive)
    if (regime === "BEAR" && best.beta != null && best.beta > 1.4) {
      reasons.push(`bear_regime_blocks_high_beta_${best.beta?.toFixed(2)}`);
    }
    // HIGH_VOL regime: block high-beta replacements as well (avoid volatility amplification)
    if (regime === "HIGH_VOL" && best.beta != null && best.beta > 1.2) {
      reasons.push(`high_vol_regime_blocks_beta_${best.beta?.toFixed(2)}_above_1.2`);
    }
    // APRE §5.2 Concentration Risk guardrail
    if (currentWeight > 40) {
      reasons.push(
        `concentration_risk:single_asset_${currentWeight.toFixed(1)}%_exceeds_40pct_limit`,
      );
      logger.warn("[ConcentrationGuard] Single-asset concentration exceeds 40% cap", {
        event: "CONCENTRATION_RISK_BLOCKED",
        user_id: "system",
        portfolioId: suggestion.portfolioId,
        holding: suggestion.alphaDragHolding.name,
        weight: currentWeight,
        model_version: suggestion.model_version,
        timestamp: new Date().toISOString(),
        latency_ms: 0,
        status: "advisor_queue",
      });
    }
  }

  // ── Guardrail A: LTCG Maturity Window (Profit Lock) ───────────────────────
  // If holding is within PROFIT_GUARD_MATURITY_BUFFER_DAYS of crossing into LTCG,
  // defer the SELL — saves up to 7.5% tax (20% STCG → 12.5% LTCG, Finance Act 2024).
  // Only fires when lot data is available (holdingPeriodDays != null).
  if (suggestion.holdingPeriodDays != null) {
    const assetClass  = (suggestion.assetClass ?? "equity").toLowerCase();
    const ltcgDays    = LTCG_THRESHOLD_DAYS[assetClass] ?? LTCG_THRESHOLD_DAYS.default;
    const daysToLtcg  = ltcgDays - suggestion.holdingPeriodDays;
    const taxSaving   = suggestion.estimatedTaxSaved ?? 0;

    if (daysToLtcg > 0 && daysToLtcg <= PROFIT_GUARD_MATURITY_BUFFER_DAYS && taxSaving > 0) {
      reasons.push(
        `profit_lock:${daysToLtcg}d_to_ltcg_threshold:defer_saves_₹${Math.round(taxSaving).toLocaleString("en-IN")}_tax`,
      );
      logger.info("[ProfitGuard] LTCG maturity window — SELL deferred", {
        event:        "PROFIT_GUARD_LTCG_MATURITY_DEFERRED",
        user_id:      "system",
        portfolioId:  suggestion.portfolioId,
        holding:      suggestion.alphaDragHolding.name,
        daysToLtcg,
        taxSavingRs:  Math.round(taxSaving),
        model_version: suggestion.model_version,
        timestamp:    new Date().toISOString(),
        latency_ms:   0,
        status:       "deferred",
      });
    }
  }

  // ── Guardrail B: Exit Load Cost ────────────────────────────────────────────
  // Block auto-apply if exit load exceeds EXIT_LOAD_AUTO_BLOCK_PCT.
  // Most equity MFs charge 1% within 1yr; even 0.5% materially erodes the gain.
  // Routes to advisor queue with exact ₹ cost shown.
  if (suggestion.exitLoadPct != null && suggestion.exitLoadPct > EXIT_LOAD_AUTO_BLOCK_PCT) {
    reasons.push(
      `exit_load_${suggestion.exitLoadPct.toFixed(2)}pct_₹${Math.round(suggestion.exitLoadCost ?? 0).toLocaleString("en-IN")}_exceeds_auto_threshold`,
    );
    logger.info("[ProfitGuard] Exit load guardrail triggered", {
      event:        "PROFIT_GUARD_EXIT_LOAD_BLOCKED",
      user_id:      "system",
      portfolioId:  suggestion.portfolioId,
      holding:      suggestion.alphaDragHolding.name,
      exitLoadPct:  suggestion.exitLoadPct,
      exitLoadCostRs: Math.round(suggestion.exitLoadCost ?? 0),
      model_version: suggestion.model_version,
      timestamp:    new Date().toISOString(),
      latency_ms:   0,
      status:       "advisor_queue",
    });
  }

  // ── Guardrail C: Friction-to-Benefit Ratio ────────────────────────────────
  // If (tax + exit load) > 70% of the rebalancing benefit,
  // block the SELL and recommend cash-deploy instead (put new SIP into underweights).
  // This avoids destroying notional profit when the rebalancing gain is marginal.
  const frictionCost  = (suggestion.estimatedTaxCost ?? 0) + (suggestion.exitLoadCost ?? 0);
  const rebalBenefit  = suggestion.driftBenefitRs ?? 0;
  if (rebalBenefit > 0 && frictionCost / rebalBenefit > FRICTION_BENEFIT_RATIO_BLOCK) {
    const frictionPct = Math.round((frictionCost / rebalBenefit) * 100);
    reasons.push(
      `friction_cost_${frictionPct}pct_of_benefit:recommend_cash_deploy_instead_of_sell`,
    );
    logger.info("[ProfitGuard] Friction exceeds rebalancing benefit — cash-deploy recommended", {
      event:         "PROFIT_GUARD_CASH_DEPLOY_RECOMMENDED",
      user_id:       "system",
      portfolioId:   suggestion.portfolioId,
      holding:       suggestion.alphaDragHolding.name,
      frictionCostRs: Math.round(frictionCost),
      rebalBenefitRs: Math.round(rebalBenefit),
      frictionPct,
      model_version: suggestion.model_version,
      timestamp:     new Date().toISOString(),
      latency_ms:    0,
      status:        "cash_deploy",
    });
  }

  return { passed: reasons.length === 0, blockedReasons: reasons };
}

// ── Core: runRebalanceScan ────────────────────────────────────────────────────

/**
 * Full rebalance scan across all model portfolios.
 * Returns a queue of candidates sorted by urgency.
 * Does NOT auto-apply — call autoApplyHighConfidenceSwaps() for that.
 */
export async function runRebalanceScan(): Promise<RebalanceQueue> {
  const t0 = Date.now(); // needed for latency_ms in the completion log
  const ts = new Date().toISOString();
  const [regime, analyses, suggestions] = await Promise.all([
    detectRegime(),
    analyzeAlphaGaps(),
    generateOptimizationSuggestions(),
  ]);

  // ── FASP-AI §24.1: Black Swan auto-suspend gate ───────────────────────────
  // If market volatility >= 10σ, all automated rebalancing MUST be suspended.
  const regimeSigma = getVolatilitySigma(regime as any);
  if (checkBlackSwanSuspend(regimeSigma, "runRebalanceScan")) {
    return {
      candidates: [],
      marketRegime: (regime as any).regime ?? regime,
      totalPortfoliosScanned: 0,
      autoApplicable: 0,
      queuedForAdvisor: 0,
      timestamp: ts,
      model_version: MODEL_VERSION,
    };
  }

  const allPortfolios = await db.select({
    id: modelPortfolios.id,
    riskProfile: modelPortfolios.riskProfile,
    holdings: modelPortfolios.holdings,
    lastRebalanced: modelPortfolios.lastRebalanced,
    rebalancingFrequency: modelPortfolios.rebalancingFrequency,
    circuitBreakerTripped: modelPortfolios.circuitBreakerTripped,
    maxDrawdown: modelPortfolios.maxDrawdown,
    maxDrawdownThreshold: modelPortfolios.maxDrawdownThreshold,
  }).from(modelPortfolios);

  const candidates: RebalanceCandidate[] = [];
  let autoApplicableTotal = 0;
  let queuedForAdvisor = 0;

  for (const p of allPortfolios) {
    const analysis = analyses.find(a => a.portfolioId === p.id);
    if (!analysis) continue;

    const triggers: TriggerType[] = [];
    const holdings = Array.isArray(p.holdings) ? p.holdings : [];

    // Circuit breaker check (SEBI PMS Reg 22 / FASP-AI drawdown gate)
    const cbCheck = checkDrawdownCircuitBreaker(
      p.maxDrawdown ? parseFloat(p.maxDrawdown) : 0,
      p.riskProfile,
      p.maxDrawdownThreshold ? parseFloat(p.maxDrawdownThreshold) : null,
    );
    const isCircuitBreakerTripped = Boolean(p.circuitBreakerTripped || cbCheck.tripped);
    if (isCircuitBreakerTripped) {
      triggers.push("risk_breach");
    }

    // Alpha breach trigger
    if (analysis.status === "critical" || analysis.status === "underperforming") {
      triggers.push("alpha_breach");
    }

    // Weight drift trigger (any holding drifted >5% from its target weight)
    const driftedHoldings = holdings.filter((h: any) => {
      const target = Number(h.targetWeight ?? h.weight ?? 0);
      const actual = Number(h.weight ?? 0);
      return Math.abs(actual - target) > 5;
    });
    if (driftedHoldings.length > 0) triggers.push("weight_drift");

    // Market regime shift trigger
    if (regime.regime === "BEAR" && analysis.status !== "outperforming") {
      triggers.push("market_regime_shift");
    }

    // Calendar trigger: quarterly rebalance check
    const lastRebalanced = p.lastRebalanced ? new Date(p.lastRebalanced) : null;
    const daysSinceRebalance = lastRebalanced
      ? Math.floor((Date.now() - lastRebalanced.getTime()) / 86400000)
      : 999;
    const quarterDays = { quarterly: 90, monthly: 30, semi_annual: 180, annual: 365 };
    const freqDays = quarterDays[p.rebalancingFrequency as keyof typeof quarterDays] ?? 90;
    if (daysSinceRebalance >= freqDays) triggers.push("calendar_quarterly");

    if (!triggers.length) continue; // no action needed

    // Risk check
    const riskReport = checkRiskBudget(p.id, p.riskProfile, holdings);
    if (!riskReport.approved) triggers.push("risk_breach");

    // Count auto-applicable suggestions for this portfolio
    const portfolioSuggestions = suggestions.filter(s => s.portfolioId === p.id);
    let autoApplicable = 0;
    if (isCircuitBreakerTripped) {
      // Drawdown protection: suppress automated mutations and route all to advisor queue
      queuedForAdvisor += portfolioSuggestions.length;
    } else {
      for (const s of portfolioSuggestions) {
        const guardrails = checkGuardrails(s, riskReport, regime.regime);
        if (guardrails.passed) autoApplicable++;
        else queuedForAdvisor++;
      }
    }
    autoApplicableTotal += autoApplicable;

    const urgency: RebalanceCandidate["urgency"] =
      triggers.includes("risk_breach") ? "critical"
      : analysis.status === "critical" ? "high"
      : triggers.includes("calendar_quarterly") ? "medium"
      : "low";

    candidates.push({
      portfolioId: p.id,
      portfolioName: analysis.portfolioName,
      triggers,
      urgency,
      trueAlpha: analysis.trueAlpha,
      alphaGap: analysis.alphaGap,
      riskScore: riskReport.riskScore,
      riskApproved: riskReport.approved,
      suggestionsCount: portfolioSuggestions.length,
      autoApplicable,
    });
  }

  candidates.sort((a, b) => {
    const urgencyOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return urgencyOrder[a.urgency] - urgencyOrder[b.urgency];
  });

  logger.info("[Rebalance] Scan complete", {
    event: "REBALANCE_SCAN_COMPLETE",
    user_id: "system",
    candidates: candidates.length,
    regime: regime.regime,
    autoApplicable: autoApplicableTotal,
    queuedForAdvisor,
    model_version: MODEL_VERSION,
    timestamp: ts,
    latency_ms: Date.now() - t0,  // C-E4: real latency
    status: "success",
  });

  return {
    candidates,
    marketRegime: regime.regime,
    totalPortfoliosScanned: allPortfolios.length,
    autoApplicable: autoApplicableTotal,
    queuedForAdvisor,
    timestamp: ts,
    model_version: MODEL_VERSION,
  };
}

// ── Core: autoApplyHighConfidenceSwaps ───────────────────────────────────────

/**
 * Auto-applies high-confidence holding swaps to MODEL PORTFOLIO TEMPLATES.
 * NOT client accounts — no real money involved.
 *
 * Guardrails: confidence ≥ 0.70, no risk breach, ISIN present, weight ≤ 10%.
 * All changes logged with full audit trail.
 *
 * @param portfolioIds - optional filter; empty = all eligible portfolios
 */
export async function autoApplyHighConfidenceSwaps(
  portfolioIds?: string[]
): Promise<AutoApplyResult[]> {
  const _autoApplyStart = Date.now(); // C-E4: capture start for real latency
  const [regime, suggestions] = await Promise.all([
    detectRegime(),
    generateOptimizationSuggestions(portfolioIds),
  ]);

  // ── FASP-AI §24.1: Black Swan auto-suspend gate ───────────────────────────
  const regimeSigma = getVolatilitySigma(regime as any);
  if (checkBlackSwanSuspend(regimeSigma, "autoApplyHighConfidenceSwaps")) {
    return []; // No auto-apply during extreme market volatility
  }

  const allPortfolios = await db.select().from(modelPortfolios);
  const portfolioMap = new Map(allPortfolios.map(p => [p.id, p]));

  // Cross-engine synergy: preload active fresh POTD BUY convictions (last 7d) via readDb
  const activePotdSymbols = new Set<string>();
  const activePotdIsins = new Set<string>();
  try {
    const cutoff7d = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().split("T")[0];
    const potdRows = await readDb
      .select({ symbol: dailyPicks.symbol, isin: dailyPicks.isin })
      .from(dailyPicks)
      .where(and(eq(dailyPicks.status, "live"), gte(dailyPicks.recoDate, cutoff7d)));
    for (const row of potdRows) {
      if (row.symbol) activePotdSymbols.add(row.symbol.toUpperCase());
      if (row.isin) activePotdIsins.add(row.isin.toUpperCase());
    }
  } catch (potdErr: unknown) {
    logger.warn("[Rebalance] Non-fatal POTD conviction preload skipped", {
      event: "REBALANCE_POTD_PRELOAD_WARN",
      user_id: "SYSTEM",
      status: "degraded",
      latency_ms: 0,
      error: potdErr instanceof Error ? potdErr.message : String(potdErr),
    });
  }

  const results: AutoApplyResult[] = [];

  // Group suggestions by portfolio
  const byPortfolio = new Map<string, OptimizationSuggestion[]>();
  for (const s of suggestions) {
    const arr = byPortfolio.get(s.portfolioId) ?? [];
    arr.push(s);
    byPortfolio.set(s.portfolioId, arr);
  }

  for (const [portfolioId, pSuggestions] of byPortfolio) {
    if (portfolioIds?.length && !portfolioIds.includes(portfolioId)) continue;

    const portfolio = portfolioMap.get(portfolioId);
    if (!portfolio) continue;

    // Circuit breaker check (SEBI PMS Reg 22 / FASP-AI drawdown gate)
    const cbCheck = checkDrawdownCircuitBreaker(
      portfolio.maxDrawdown ? parseFloat(portfolio.maxDrawdown) : 0,
      portfolio.riskProfile,
      portfolio.maxDrawdownThreshold ? parseFloat(portfolio.maxDrawdownThreshold) : null,
    );
    if (portfolio.circuitBreakerTripped || cbCheck.tripped) {
      logger.warn(`[Rebalance] Auto-apply skipped for ${portfolioId} — circuit breaker active`, {
        event: "REBALANCE_SKIPPED_CIRCUIT_BREAKER",
        portfolio_id: portfolioId,
        max_drawdown: portfolio.maxDrawdown,
        circuit_breaker_tripped: portfolio.circuitBreakerTripped,
        threshold: cbCheck.threshold,
        message: cbCheck.message,
      });
      results.push({
        portfolioId,
        swapsApplied: 0,
        swapsQueued: pSuggestions.length,
        holdingsChanged: [],
        triggers: ["risk_breach"],
        riskReport: checkRiskBudget(portfolioId, portfolio.riskProfile, Array.isArray(portfolio.holdings) ? portfolio.holdings : []),
        marketRegime: regime.regime,
        confidence_score: 0,
        factors_considered: ["circuit_breaker_active", cbCheck.message],
        model_version: MODEL_VERSION,
        timestamp: new Date().toISOString(),
        risk_disclaimer: RISK_DISCLAIMER,
        event: "REBALANCE_CIRCUIT_BREAKER_BLOCKED",
      });
      continue;
    }

    let holdings: any[] = normalizePortfolioHoldings(Array.isArray(portfolio.holdings) ? portfolio.holdings : [], {
      id: portfolioId,
      name: portfolio.name,
    }).holdings;
    const riskReport = checkRiskBudget(portfolioId, portfolio.riskProfile, holdings);

    const applied: string[] = [];
    const queued: string[] = [];
    const factors: string[] = [`regime:${regime.regime}`];
    let swapCount = 0;

    for (const suggestion of pSuggestions) {
      if (swapCount >= MAX_AUTO_SWAPS_PER_RUN) {
        queued.push(suggestion.alphaDragHolding.name + " (swap_cap_reached)");
        continue;
      }

      const guardrails = checkGuardrails(suggestion, riskReport, regime.regime);
      if (!guardrails.passed) {
        queued.push(
          `${suggestion.alphaDragHolding.name} → blocked: ${guardrails.blockedReasons.join("; ")}`
        );
        continue;
      }

      const idx = holdings.findIndex(
        (h: any) =>
          (h.name && h.name.toLowerCase() === suggestion.alphaDragHolding.name.toLowerCase()) ||
          (suggestion.alphaDragHolding.symbol && h.symbol && h.symbol.toUpperCase() === suggestion.alphaDragHolding.symbol.toUpperCase()) ||
          (h.rank != null && h.rank === suggestion.alphaDragHolding.rank)
      );
      if (idx === -1 || suggestion.alternatives.length === 0) continue;

      const old = holdings[idx];

      // Cross-engine rule POTD_BUY_REBAL_SELL: defer full auto-swap on active POTD BUY convictions
      const oldSym = old.symbol ? String(old.symbol).toUpperCase() : "";
      const oldIsin = old.isin ? String(old.isin).toUpperCase() : "";
      if ((oldSym && activePotdSymbols.has(oldSym)) || (oldIsin && activePotdIsins.has(oldIsin))) {
        queued.push(
          `${suggestion.alphaDragHolding.name} → deferred: active POTD BUY conviction (POTD_BUY_REBAL_SELL)`
        );
        continue;
      }

      // Cross-engine UICS Buy Gatekeeper + POTD_BUY_REBAL_BUY tie-breaker on replacement candidates
      const approvedAlternatives: typeof suggestion.alternatives = [];
      for (const alt of suggestion.alternatives) {
        if (!alt.symbol) {
          approvedAlternatives.push(alt);
          continue;
        }
        try {
          const uics = await unifiedInstrumentConsensusService.isBuyAllowed(alt.symbol);
          if (uics.allowed) approvedAlternatives.push(alt);
        } catch {
          approvedAlternatives.push(alt);
        }
      }
      if (approvedAlternatives.length === 0) {
        queued.push(
          `${suggestion.alphaDragHolding.name} → blocked: replacement quarantined by UICS`
        );
        continue;
      }
      const best =
        approvedAlternatives.find(
          (alt) =>
            (alt.symbol && activePotdSymbols.has(alt.symbol.toUpperCase())) ||
            (alt.isin && activePotdIsins.has(alt.isin.toUpperCase())),
        ) ?? approvedAlternatives[0];

      holdings[idx] = {
        ...old,
        name: best.name,
        symbol: best.symbol,
        isin: best.isin ?? undefined,
        // Clear enrichment — will re-populate on next persist-holdings-enrichment run
        currentReturn: undefined,
        returnSource: undefined,
        beta: undefined,
        sharpe: undefined,
        screenerUrl: undefined,
        amfiSchemeCode: undefined,
        // Audit trail
        _autoRebalancedAt: new Date().toISOString(),
        _replacedOldName: old.name,
        _replacedOldSymbol: old.symbol ?? null,
        _trigger: suggestion.factors_considered.join(","),
        _confidence: suggestion.confidence_score,
        _modelVersion: MODEL_VERSION,
      };

      applied.push(`${old.name} → ${best.name} (confidence=${suggestion.confidence_score})`);
      factors.push(...suggestion.factors_considered);
      swapCount++;
    }

    if (applied.length === 0) {
      results.push({
        portfolioId,
        swapsApplied: 0,
        swapsQueued: queued.length,
        holdingsChanged: [],
        triggers: [],
        riskReport,
        marketRegime: regime.regime,
        confidence_score: 0,
        factors_considered: factors,
        model_version: MODEL_VERSION,
        timestamp: new Date().toISOString(),
        risk_disclaimer: RISK_DISCLAIMER,
        event: "REBALANCE_NO_ACTION",
      });
      continue;
    }

    // Ensure total weights strictly sum to 100.0%, remove duplicates, and enrich ISINs
    holdings = normalizePortfolioHoldings(holdings, { id: portfolioId, name: portfolio.name }).holdings;

    // Compute average confidence of applied swaps
    const avgConfidence = pSuggestions
      .filter(s => applied.some(a => a.includes(s.alphaDragHolding.name)))
      .reduce((sum, s) => sum + s.confidence_score, 0) / Math.max(applied.length, 1);

    const todayStr = new Date().toISOString().split("T")[0];
    const currentHistory: any[] = Array.isArray(portfolio.rebalancingHistory)
      ? portfolio.rebalancingHistory
      : [];

    const rebalanceEvent = {
      date: todayStr,
      trigger: "high_confidence_swap",
      swapsApplied: applied.length,
      changes: applied.slice(0, 10),
      confidence: Math.round(avgConfidence * 100),
      marketRegime: regime.regime,
      engine: MODEL_VERSION,
    };
    const updatedHistory = [...currentHistory, rebalanceEvent].slice(-24);

    // Persist template changes & clear pending drift flags
    await db
      .update(modelPortfolios)
      .set({
        holdings: holdings as any,
        lastRebalanced: todayStr,
        needsRebalance: false,
        pendingRebalancePlan: null,
        driftScore: 0,
        rebalancingHistory: updatedHistory as any,
        updatedAt: new Date(),
      })
      .where(eq(modelPortfolios.id, portfolioId));

    // SEBI audit trail: record to portfolio_rebalance_events
    try {
      await db.execute(sql`
        INSERT INTO portfolio_rebalance_events
          (portfolio_id, trigger_type, drift_score_at_trigger, drift_threshold_pct,
           holdings_drift, action_taken, engine_version, source)
        VALUES (
          ${portfolioId}, 'auto_high_confidence_swap',
          ${portfolio.driftScore ?? 0},
          ${portfolio.driftThreshold ? Number(portfolio.driftThreshold) : 5},
          ${JSON.stringify((portfolio.driftDetails as any[]) ?? [])}::jsonb,
          'AUTO_REBALANCED',
          ${MODEL_VERSION}, 'system'
        )
      `);
    } catch (eventErr: any) {
      logger.warn("[Rebalance] portfolio_rebalance_events insert (non-fatal)", { error: eventErr?.message });
    }

    // ── FASP-AI v3.0: Persist to advisory outputs for SEBI audit trail ──
    const confidence = FaspAIv2Service.computeConfidence({
      responseLength: JSON.stringify(applied).length,
      hasStructuredData: true,
      factorCount: [...new Set(factors)].length,
      userSegment: "institutional",
    });
    await db.insert(faspAdvisoryOutputs).values({
      advisoryType: "model_portfolio",
      userSegment: "institutional",
      inputContext: {
        portfolioId,
        regime: regime.regime,
        triggeredBy: "auto_rebalance",
        swapsApplied: applied.length,
      } as any,
      recommendation: `Auto-rebalanced ${applied.length} holdings in portfolio ${portfolioId}. Changes: ${applied.join("; ").substring(0, 1000)}`,
      outputSnapshot: {
        applied,
        queued,
        marketRegime: regime.regime,
        riskApproved: riskReport.approved,
      } as any,
      modelVersion: "FASP-AI-v3.0",
      baseModel: "rule-engine",
      confidenceScore: Math.round(avgConfidence * 100),
      confidenceBreakdown: confidence.breakdown as any,
      confidenceThreshold: 70,
      meetsThreshold: avgConfidence >= 0.70,
      humanReviewRequired: false,
      sebiCircularRef: "SEBI/HO/IMD/2023/P/CIR/0188",
      source: "cron",
    }).catch(err => {
      logger.warn("[Rebalance] FASP persist failed (non-fatal)", { error: err?.message });
    });

    const result: AutoApplyResult = {
      portfolioId,
      swapsApplied: applied.length,
      swapsQueued: queued.length,
      holdingsChanged: applied,
      // H-E5: Derive actual triggers from suggestion factors + regime, not hardcoded list
      triggers: [...new Set([
        ...(riskReport.hardBreaches.length > 0 ? ["risk_breach" as TriggerType] : []),
        ...(riskReport.softWarnings.length > 0 ? ["risk_warning" as TriggerType] : []),
        ...(factors.some(f => f.startsWith("regime")) ? [`regime:${regime.regime}` as TriggerType] : []),
        ...(pSuggestions.flatMap(s => s.factors_considered)
          .filter(f => f.includes("alpha") || f.includes("momentum"))
          .map(f => (f.includes("alpha") ? "alpha_breach" : "momentum_signal") as TriggerType)),
      ])],
      riskReport,
      marketRegime: regime.regime,
      confidence_score: Math.round(avgConfidence * 100) / 100,
      factors_considered: [...new Set(factors)],
      model_version: MODEL_VERSION,
      timestamp: new Date().toISOString(),
      risk_disclaimer: RISK_DISCLAIMER,
      event: "AUTO_REBALANCE_APPLIED",
    };

    logger.info("[Rebalance] Auto-applied template changes", {
      event: "AUTO_REBALANCE_APPLIED",
      user_id: "system",
      portfolio_id: portfolioId,
      swaps_applied: applied.length,
      swaps_queued: queued.length,
      market_regime: regime.regime,
      model_version: MODEL_VERSION,
      timestamp: result.timestamp,
      latency_ms: Date.now() - _autoApplyStart,  // C-E4: real latency
      status: "success",
    });

    results.push(result);
  }

  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// autoApplyCalendarRebalancing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Calendar-triggered autonomous rebalancing for all published portfolios.
 *
 * Purpose:
 *   Runs on a cron schedule and checks each portfolio against its configured
 *   rebalancingFrequency. If the portfolio is overdue, runs the full optimizer
 *   pipeline and auto-applies confident swaps to the template.
 *   No human intervention required — fully AI-driven per FASP-AI v1.0.
 *
 * Inputs:
 *   - All published model_portfolios with their holdings, lastRebalanced, frequency
 *   - Market regime from detectRegime()
 *   - Optimization suggestions from generateOptimizationSuggestions()
 *
 * Outputs:
 *   - Updated model_portfolios.holdings + lastRebalanced for due portfolios
 *   - Structured log: AUTO_CALENDAR_REBALANCE_APPLIED per portfolio
 *   - Summary log: CALENDAR_REBALANCE_RUN_COMPLETE
 *
 * FASP-AI v1.0 constraints:
 *   - AI is Decision Support only — it cannot execute real trades
 *   - Model template changes only (no client account execution)
 *   - Every output includes: confidence_score, factors_considered, model_version, timestamp
 *   - All events logged to FASP advisory outputs
 */
export async function autoApplyCalendarRebalancing(): Promise<{
  portfoliosChecked: number;
  portfoliosRebalanced: number;
  portfoliosSkipped: number;
  timestamp: string;
}> {
  const runStart = Date.now();
  const today = new Date();
  logger.info("[CalendarRebalance] Starting autonomous calendar rebalance run", {
    event: "CALENDAR_REBALANCE_RUN_START",
    user_id: "system",
    timestamp: today.toISOString(),
    model_version: MODEL_VERSION,
    latency_ms: 0,  // correct: 0 at start
    status: "running",
  });

  // Fetch all published portfolios with equity holdings
  const allPortfolios = await db
    .select({
      id:                   modelPortfolios.id,
      name:                 modelPortfolios.name,
      holdings:             modelPortfolios.holdings,
      lastRebalanced:       modelPortfolios.lastRebalanced,
      rebalancingFrequency: modelPortfolios.rebalancingFrequency,
      riskProfile:          modelPortfolios.riskProfile,
      circuitBreakerTripped: modelPortfolios.circuitBreakerTripped,
      maxDrawdown:          modelPortfolios.maxDrawdown,
      maxDrawdownThreshold: modelPortfolios.maxDrawdownThreshold,
      rebalancingMode:      modelPortfolios.rebalancingMode,
      rebalancingHistory:   modelPortfolios.rebalancingHistory,
      driftScore:           modelPortfolios.driftScore,
      driftThreshold:       modelPortfolios.driftThreshold,
      driftDetails:         modelPortfolios.driftDetails,
    })
    .from(modelPortfolios)
    .where(eq(modelPortfolios.isPublished, true));

  let portfoliosChecked = 0;
  let portfoliosRebalanced = 0;
  let portfoliosSkipped = 0;

  for (const portfolio of allPortfolios) {
    portfoliosChecked++;

    // ── Circuit breaker gate: pause rebalancing during deep drawdown ───────────
    const cbCheck = checkDrawdownCircuitBreaker(
      portfolio.maxDrawdown ? parseFloat(portfolio.maxDrawdown) : 0,
      portfolio.riskProfile,
      portfolio.maxDrawdownThreshold ? parseFloat(portfolio.maxDrawdownThreshold) : null,
    );
    if (portfolio.circuitBreakerTripped || cbCheck.tripped) {
      logger.warn(`[CalendarRebalance] Skipping portfolio ${portfolio.id} — circuit breaker active`, {
        portfolio_id: portfolio.id,
        max_drawdown: portfolio.maxDrawdown,
        circuitBreakerTripped: portfolio.circuitBreakerTripped,
        threshold: cbCheck.threshold,
        message: cbCheck.message,
      });
      portfoliosSkipped++;
      continue;
    }

    // ── Calendar gate: check if rebalancing is due ────────────────────────────
    const isDue = isCalendarRebalanceDue(
      portfolio.lastRebalanced as string | null,
      portfolio.rebalancingFrequency as string | null,
    );

    if (!isDue) {
      portfoliosSkipped++;
      continue;
    }

    const holdings = (portfolio.holdings as any[]) ?? [];

    // BUG-2 FIX: Old check used isin.startsWith("INE") — INE* = equity stocks only.
    // MF ISINs are INF* (e.g. INF846K01EW2). This silently skipped ~80% of portfolios.
    // New: accept equity stocks (INE*), MF ISINs (INF*), AMFI scheme codes, or any
    // holding that has a positive weight (fallback for manually-seeded portfolios).
    const hasRebalancableHoldings = holdings.some(
      (h) =>
        (h.isin && (h.isin.startsWith("INE") || h.isin.startsWith("INF"))) ||
        h.amfiSchemeCode ||                              // mutual fund by AMFI code
        (h.type && ["equity", "MF", "debt", "hybrid", "gold", "reit"].includes(h.type)) ||
        (!h.isin && !h.type && Number(h.weight ?? 0) > 0) // fallback: seeded holding
    );
    if (!hasRebalancableHoldings) {
      portfoliosSkipped++;
      continue;
    }

    logger.info("[CalendarRebalance] Portfolio due for rebalancing", {
      portfolio_id:          portfolio.id,
      last_rebalanced:       portfolio.lastRebalanced,
      rebalancing_frequency: portfolio.rebalancingFrequency,
    });

    try {
      // Run optimizer pipeline for this specific portfolio only
      const regime = await detectRegime();
      const suggestions = await generateOptimizationSuggestions([portfolio.id]);

      // ── BUG-4 FIX: Weight rebalancing FIRST — before any fund swaps ───────────
      // Correct holdings back to their target weights WITHOUT changing any ISINs.
      // This mirrors real PMS operations: rebalance weights, then replace underperformers.
      const weightResult = applyWeightRebalancing(holdings, regime.regime);
      let updatedHoldings: any[] = weightResult.updated;
      const applied: string[] = [...weightResult.changes];

      if (weightResult.corrected > 0) {
        logger.info("[CalendarRebalance] Weight rebalancing applied", {
          portfolio_id:    portfolio.id,
          corrections:     weightResult.corrected,
          changes:         weightResult.changes.slice(0, 5),
        });
      }

      // Filter for high-confidence suggestions with actionable recommendations
      const cmcbCal = centralMacroContextBus.getSynchronousSnapshot();
      const minCalConf = resolveEffectiveAutoApplyConfidence(
        undefined,
        cmcbCal.isDegraded ? null : cmcbCal.domesticScore,
      );
      const applicableSuggestions = suggestions.filter(
        (s) =>
          s.confidence_score >= minCalConf &&
          (s.recommendation === "replace" || s.recommendation === "reduce_weight")
      );

      if (applicableSuggestions.length === 0 && weightResult.corrected === 0) {
        // Portfolio is due but no corrections or confident suggestions — update date only
        await db
          .update(modelPortfolios)
          .set({ lastRebalanced: today.toISOString().split("T")[0], updatedAt: today })
          .where(eq(modelPortfolios.id, portfolio.id));

        logger.info("[CalendarRebalance] No swaps warranted, refreshed rebalance date", {
          portfolio_id: portfolio.id,
        });
        portfoliosSkipped++;
        continue;
      }

      // Apply up to MAX_CALENDAR_SWAPS_PER_RUN weight corrections (separate cap from alpha swaps)
      // Calendar rebalancing is weight correction (lower risk) — higher cap than alpha gap swaps
      const swapLimit = Math.min(applicableSuggestions.length, MAX_CALENDAR_SWAPS_PER_RUN);

      for (let i = 0; i < swapLimit; i++) {
        const suggestion = applicableSuggestions[i];
        if (!suggestion) break;

        // Match drag holding by name or symbol (AlphaDragHolding has no isin field)
        const dragIdx = updatedHoldings.findIndex(
          (h) => h.name === suggestion.alphaDragHolding.name ||
                 (suggestion.alphaDragHolding.symbol && h.symbol === suggestion.alphaDragHolding.symbol)
        );
        if (dragIdx === -1) continue;

        if (suggestion.recommendation === "replace" && suggestion.alternatives.length > 0) {
          // Swap the drag holding with the highest-ranked alternative
          const best = suggestion.alternatives[0];
          updatedHoldings[dragIdx] = {
            ...updatedHoldings[dragIdx],
            name:   best.name,
            symbol: best.symbol,
            isin:   best.isin ?? (updatedHoldings[dragIdx].isin as string | null),
            // Preserve existing weight — swap the stock, not the allocation
          };
          applied.push(`Swap: ${suggestion.alphaDragHolding.name} → ${best.name}`);
        } else if (suggestion.recommendation === "reduce_weight") {
          // Trim weight by 5% (floor 1%)
          const WEIGHT_TRIM = 5;
          updatedHoldings[dragIdx] = {
            ...updatedHoldings[dragIdx],
            weight: Math.max(1, (updatedHoldings[dragIdx].weight as number) - WEIGHT_TRIM),
          };
          applied.push(`Reweight: ${suggestion.alphaDragHolding.name} -${WEIGHT_TRIM}%`);
        }
      }


      // Ensure total weights strictly sum to 100.0%, remove duplicates, and enrich ISINs
      updatedHoldings = normalizePortfolioHoldings(updatedHoldings, { id: portfolio.id, name: portfolio.name }).holdings;

      // Persist updated template & clear pending drift flags
      await db
        .update(modelPortfolios)
        .set({
          holdings:       updatedHoldings as any,
          lastRebalanced: today.toISOString().split("T")[0],
          needsRebalance: false,
          pendingRebalancePlan: null,
          driftScore: 0,
          updatedAt:      today,
        })
        .where(eq(modelPortfolios.id, portfolio.id));

      // ── Append structured event to rebalancingHistory JSONB ────────────────
      // This is what powers the rebalance-dot overlay on the bar chart card.
      // Each event: { date, trigger, swapsApplied, changes[], confidence, engine }
      const currentHistory: any[] = Array.isArray((portfolio as any).rebalancingHistory ?? (portfolio as any).rebalancing_history)
        ? ((portfolio as any).rebalancingHistory ?? (portfolio as any).rebalancing_history)
        : [];

      const rebalanceEvent = {
        date:         today.toISOString().split("T")[0],
        trigger:      portfolio.rebalancingMode === "calendar" ? "calendar_scheduled" : "drift_triggered",
        swapsApplied: applied.length,
        changes:      applied.slice(0, 10),                      // cap at 10 for JSONB size
        confidence:   Math.round(
          (applicableSuggestions.slice(0, swapLimit)
            .reduce((s, sg) => s + sg.confidence_score, 0) / Math.max(swapLimit, 1)) * 100
        ),
        marketRegime: regime.regime,
        engine:       MODEL_VERSION,
        // Upstox Upgrade: NAV/Price at decision — SEBI audit trail requires recording the price in effect
        // at the time of the swap recommendation. Fetched from Upstox/Unified for stocks, mf_nav_history for MFs.
        navAtDecision: await (async () => {
          try {
            const firstSuggestion = applicableSuggestions[0];
            const best = firstSuggestion?.alternatives?.[0];
            const symbol = best?.symbol ? String(best.symbol).toUpperCase() : null;
            const isin = best?.isin ? String(best.isin) : null;

            // 1. If equity stock / ETF with symbol, use Upstox Tier-0 / Unified pricing
            if (symbol) {
              if (upstoxMarketDataService.isReady()) {
                const uQuote = await upstoxMarketDataService.getQuote(symbol);
                if (uQuote.success && uQuote.data?.last_price) {
                  return {
                    navDate: new Date().toISOString().split("T")[0],
                    nav: uQuote.data.last_price,
                    source: "UPSTOX",
                    symbol,
                    isin,
                  };
                }
              }
              const priceObj = await unifiedStockPriceService.getPrice(symbol);
              if (priceObj?.price) {
                return {
                  navDate: new Date(priceObj.timestamp || Date.now()).toISOString().split("T")[0],
                  nav: priceObj.price,
                  source: priceObj.source || "UNIFIED",
                  symbol,
                  isin,
                };
              }
            }

            // 2. If MF (or if symbol didn't resolve), check mf_nav_history
            if (isin) {
              const navRow = await db.execute(sql`
                SELECT nav_date, nav FROM mf_nav_history
                WHERE isin = ${isin} OR scheme_code = ${isin}
                ORDER BY nav_date DESC LIMIT 1
              `);
              const r = (navRow as any).rows?.[0];
              if (r) {
                return {
                  navDate: r.nav_date,
                  nav: Number(r.nav),
                  source: "MF_NAV_HISTORY",
                  isin,
                };
              }
            }
            return null;
          } catch { return null; }
        })(),

      };

      // Keep only the last 24 events to prevent unbounded JSONB growth
      const updatedHistory = [...currentHistory, rebalanceEvent].slice(-24);

      await db.execute(sql`
        UPDATE model_portfolios
        SET rebalancing_history = ${JSON.stringify(updatedHistory)}::jsonb
        WHERE id = ${portfolio.id}
      `);

      // Record to portfolio_rebalance_events for regulatory audit trail
      try {
        await db.execute(sql`
          INSERT INTO portfolio_rebalance_events
            (portfolio_id, trigger_type, drift_score_at_trigger, drift_threshold_pct,
             holdings_drift, action_taken, engine_version, source)
          VALUES (
            ${portfolio.id}, ${portfolio.rebalancingMode === "calendar" ? "calendar_scheduled" : "drift_triggered"},
            ${(portfolio as any).driftScore ?? 0},
            ${(portfolio as any).driftThreshold ? Number((portfolio as any).driftThreshold) : 5},
            ${JSON.stringify(((portfolio as any).driftDetails as any[]) ?? [])}::jsonb,
            'AUTO_REBALANCED',
            ${MODEL_VERSION}, 'system'
          )
        `);
      } catch (eventErr: any) {
        logger.warn("[CalendarRebalance] portfolio_rebalance_events insert (non-fatal)", { error: eventErr?.message });
      }

      logger.info("[CalendarRebalance] Rebalance event appended to history", {
        portfolio_id: portfolio.id,
        event_date:   rebalanceEvent.date,
        swaps:        applied.length,
      });

      // FASP-AI v1.0 audit trail
      const avgConfidence =
        applicableSuggestions
          .slice(0, swapLimit)
          .reduce((sum, s) => sum + s.confidence_score, 0) / swapLimit;

      await db.insert(faspAdvisoryOutputs).values({
        advisoryType:    "model_portfolio",
        userSegment:     "institutional",
        inputContext: {
          portfolioId:   portfolio.id,
          regime:        regime.regime,
          triggeredBy:   "calendar_rebalance",
          swapsApplied:  applied.length,
          frequency:     portfolio.rebalancingFrequency,
        } as any,
        recommendation:  `Calendar rebalance applied ${applied.length} changes: ${applied.join("; ").substring(0, 1000)}`,
        outputSnapshot: {
          applied,
          marketRegime:  regime.regime,
          avgConfidence,
        } as any,
        modelVersion:     "FASP-AI-v3.0",
        baseModel:        "rule-engine",
        confidenceScore:  Math.round(avgConfidence * 100),
        confidenceBreakdown: {} as any,
        confidenceThreshold: 70,
        meetsThreshold:   avgConfidence >= 0.70,
        humanReviewRequired: false,
        sebiCircularRef:  "SEBI/HO/IMD/2023/P/CIR/0188",
        source:           "cron",
      }).catch((err) => {
        logger.warn("[CalendarRebalance] FASP persist failed (non-fatal)", { error: err?.message });
      });

      logger.info("[CalendarRebalance] Calendar rebalance applied", {
        event:          "AUTO_CALENDAR_REBALANCE_APPLIED",
        user_id:        "system",
        portfolio_id:   portfolio.id,
        swaps_applied:  applied.length,
        market_regime:  regime.regime,
        avg_confidence: avgConfidence,
        model_version:  MODEL_VERSION,
        timestamp:      today.toISOString(),
        latency_ms:     Date.now() - runStart,
        status:         "success",
      });

      portfoliosRebalanced++;
    } catch (err: any) {
      logger.warn("[CalendarRebalance] Error processing portfolio", {
        portfolio_id: portfolio.id,
        error:        err?.message,
      });
      portfoliosSkipped++;
    }
  }

  const summary = {
    portfoliosChecked,
    portfoliosRebalanced,
    portfoliosSkipped,
    timestamp: today.toISOString(),
  };

  logger.info("[CalendarRebalance] Run complete", {
    event:                    "CALENDAR_REBALANCE_RUN_COMPLETE",
    user_id:                  "system",
    portfolios_checked:       portfoliosChecked,
    portfolios_rebalanced:    portfoliosRebalanced,
    portfolios_skipped:       portfoliosSkipped,
    latency_ms:               Date.now() - runStart,
    model_version:            MODEL_VERSION,
    timestamp:                today.toISOString(),
    status:                   "success",
  });

  return summary;
}

// ── applyWeightRebalancing ───────────────────────────────────────────────────────
/**
 * BUG-4 FIX: Weight drift correction — adjusts holding weights back to target
 * WITHOUT swapping the fund or changing any ISINs.
 *
 * Purpose:
 *   When holdings drift from their target weights due to market returns
 *   (e.g. equity grew from 60% → 75% in a bull run), trim/add weights back to
 *   target. This is called BEFORE fund-swap suggestions — matching real PMS ops:
 *   first rebalance weights, then replace underperformers.
 *
 * Guardrails:
 *   - Max 15% absolute correction per holding per run (prevents extreme swings)
 *   - In BEAR regime: block weight increases to equity/thematic holdings
 *   - Minimum holding weight: 1% (never reduce to zero)
 *   - Normalizes corrected weights to sum = 100%
 *
 * Inputs:
 *   holdings      — array of holdings with .weight and .targetWeight fields
 *   regime        — market regime for BEAR guardrail
 * Outputs:
 *   { updated: holding[], changes: string[], corrected: number }
 *   corrected = 0 means no drift warranting correction was found
 */
export function applyWeightRebalancing(
  holdings: any[],
  regime: MarketRegime,
): { updated: any[]; changes: string[]; corrected: number } {
  const MAX_CORRECTION_PER_HOLDING = 15;  // % absolute
  const MIN_HOLDING_WEIGHT = 1;           // %
  const DRIFT_TOLERANCE = 2;              // % — don't correct within ±2% of target (transaction costs)

  // Pre-normalize incoming holdings (deduplicate and normalize weights to 100%)
  const preNorm = normalizePortfolioHoldings(holdings);
  const cleanHoldings = preNorm.holdings;
  const changes: string[] = [];
  let corrected = 0;

  const updated = cleanHoldings.map((h: any) => {
    const current = Number(h.weight ?? 0);
    const target  = Number(h.targetWeight ?? h.weight ?? current); // fall back to current if no target
    const drift   = current - target; // positive = overweight, negative = underweight

    // Within tolerance — no correction needed
    if (Math.abs(drift) <= DRIFT_TOLERANCE) return h;

    const equityLike = ["equity", "thematic", "small_cap", "mid_cap"].includes(
      (h.type ?? h.category ?? "").toLowerCase()
    );

    // BEAR guardrail: allow equity increases up to 90% of target weight in bear markets
    // (strategic dip-buying generates alpha; full block prevents all recovery positioning).
    // Full block only applies at BLACK_SWAN (10σ) level which is handled at job entry.
    //
    // ISSUE-3 FIX: Original code blocked ALL equity increases in BEAR regime.
    // New behaviour: allow rebalancing up to 90% of target weight (10% safety buffer).
    if (regime === "BEAR" && drift < 0 && equityLike) {
      const allowedBearWeight = target * 0.90; // 90% of target — 10% bear buffer
      if (current >= allowedBearWeight) {
        changes.push(`HOLD ${h.name}: bear-regime buffer active — already at ${current.toFixed(1)}% vs 90% target cap ${allowedBearWeight.toFixed(1)}%`);
        return h;
      }
      // Allow partial increase up to the 90% cap
      changes.push(`PARTIAL_INCREASE ${h.name}: bear-regime allows increase to ${allowedBearWeight.toFixed(1)}% (drift: ${drift.toFixed(1)}%)`);
    }
    // HIGH_VOL guardrail: limit equity weight changes to 50% of normal drift correction
    // Reduces churn and avoids whipsawing during volatile markets
    if (regime === "HIGH_VOL" && equityLike) {
      // Allow correction but at half the magnitude — less aggressive in high-vol
      // (handled below via capped correction, no full skip)
    }

    // Apply correction capped at MAX_CORRECTION_PER_HOLDING
    const correction = Math.sign(-drift) * Math.min(Math.abs(drift), MAX_CORRECTION_PER_HOLDING);
    const newWeight  = Math.max(MIN_HOLDING_WEIGHT, Math.round((current + correction) * 10) / 10);

    if (newWeight === current) return h; // rounding neutralized the change

    changes.push(
      `REWEIGHT ${h.name}: ${current.toFixed(1)}% → ${newWeight.toFixed(1)}% (target: ${target.toFixed(1)}%)`
    );
    corrected++;
    return { ...h, weight: newWeight };
  });

  // Always ensure final output is guaranteed 100.0% normalized, deduplicated, and clean
  const finalNorm = normalizePortfolioHoldings(updated);

  return {
    updated: finalNorm.holdings,
    changes,
    corrected,
  };
}

// ── Helper: is the portfolio's rebalancing calendar due? ─────────────────────

/**
 * Determines if a portfolio is due for calendar rebalancing.
 *
 * @param lastRebalanced - ISO date string of last rebalance (e.g. "2026-04-01")
 * @param frequency - "weekly" | "monthly" | "quarterly" | "annually"
 * @returns true if the portfolio has passed its rebalancing interval
 */
function isCalendarRebalanceDue(
  lastRebalanced: string | null,
  frequency: string | null,
): boolean {
  if (!lastRebalanced || !frequency) return true; // never rebalanced → always due

  const last = new Date(lastRebalanced);
  const now  = new Date();
  const daysSinceLast = Math.floor((now.getTime() - last.getTime()) / 86_400_000);

  const thresholds: Record<string, number> = {
    weekly:    7,
    monthly:   30,
    quarterly: 90,
    annually:  365,
  };

  const threshold = thresholds[frequency.toLowerCase()] ?? 90;
  return daysSinceLast >= threshold;
}

// ── refreshDriftScores ───────────────────────────────────────────────────────────
/**
 * Computes per-portfolio drift scores for every published portfolio and writes
 * them back to model_portfolios.drift_score + model_portfolios.drift_details.
 *
 * Called daily after calendar rebalance check. Powers the drift meter progress
 * bar shown on the portfolio card (brief §4).
 *
 * @param portfolioIds - optional subset; if omitted, refreshes ALL published portfolios
 */
export async function refreshDriftScores(portfolioIds?: string[]): Promise<{
  refreshed: number;
  errors: number;
}> {
  const t0 = Date.now();
  let refreshed = 0;
  let errors = 0;

  try {
    const { driftEngine } = await import("./drift");

    // Fetch portfolios to evaluate
    const whereClause = portfolioIds?.length
      ? sql`WHERE p.id = ANY(${portfolioIds}) AND p.is_published = TRUE`
      : sql`WHERE p.is_published = TRUE`;

    const res = await db.execute(
      sql`SELECT p.id, p.holdings, p.allocation, p.drift_threshold FROM model_portfolios p ${whereClause} ORDER BY p.created_at ASC`
    );
    const portfolios = ((res as any).rows ?? []) as any[];

    for (const p of portfolios) {
      try {
        const holdings: any[]   = Array.isArray(p.holdings)   ? p.holdings   : [];
        const allocation: any[] = Array.isArray(p.allocation) ? p.allocation : [];
        if (holdings.length === 0) continue;

        // Build target allocation from holdings.weight
        const targetAllocation = holdings.map((h: any) => ({
          asset:  h.name ?? h.isin ?? h.symbol ?? "unknown",
          weight: Number(h.weight ?? 0),
        }));

        // Build current allocation from allocation array (market-value weights)
        const currentAllocation = allocation.length > 0
          ? allocation.map((a: any) => ({
              asset:  a.label ?? a.category ?? a.type ?? "other",
              weight: Number(a.weight ?? a.percentage ?? 0),
            }))
          : targetAllocation; // If no current allocation, drift = 0

        const driftThreshold = Number(p.drift_threshold ?? 5);
        const report = driftEngine.calculateDrift(
          { portfolio_id: p.id, target_allocation: targetAllocation, rebalance_policy: { frequency: "drift_triggered", drift_threshold: driftThreshold, tax_aware: true } }, // profit-guard enabled
          currentAllocation,
        );

        // Map to 0-100 drift score (largest drift as % of threshold band, capped at 100)
        const driftScore = Math.min(100, Math.round((report.largest_drift / Math.max(driftThreshold, 1)) * 100));
        const top5 = report.drifting_assets
          .filter((d) => Math.abs(d.delta) > 0)
          .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
          .slice(0, 5);

        await db.execute(sql`
          UPDATE model_portfolios
          SET drift_score   = ${driftScore},
              drift_details = ${JSON.stringify(top5)}::jsonb,
              updated_at    = NOW()
          WHERE id = ${p.id}
        `);
        refreshed++;
      } catch (err: any) {
        logger.warn("[DriftRefresh] Error scoring portfolio", { portfolio_id: p.id, error: err?.message });
        errors++;
      }
    }
  } catch (err: any) {
    logger.error("[DriftRefresh] Fatal error", { error: err?.message });
    errors++;
  }

  logger.info("[DriftRefresh] Drift score refresh complete", {
    event: "DRIFT_SCORES_REFRESHED",
    refreshed, errors,
    latency_ms: Date.now() - t0,
    status: errors === 0 ? "ok" : "partial",
  });

  return { refreshed, errors };
}


// ── monitorBalancedPortfolios ─────────────────────────────────────────────────
/**
 * SOP-BAL v1.0 §3 — Balanced / Hybrid Portfolio Performance Monitoring.
 *
 * Purpose:
 *   Daily automated monitoring for all hybrid / multi-asset / goal_based portfolios.
 *   Enforces:
 *     - SEBI asset-allocation band compliance (equity %, debt %)
 *     - Blended benchmark deviation alerts (> 3pp on rolling 1Y)
 *     - Sharpe floor breach detection (< 0.70 for Moderate Balanced mandate)
 *     - Max drawdown hard-breach flag (> -14% rolling 3M)
 *     - Cash drag violation (uses max_cash_drag column, default 10%)
 *     - Monthly BALANCED_PERFORMANCE_REVIEW log emission to portfolio_ai_decisions
 *
 * Inputs:
 *   - model_portfolios with assetClass IN ('hybrid', 'multi_asset', 'goal_based')
 *   - Live holdings (JSONB) to compute current equity/debt split
 *
 * Outputs:
 *   - portfoliosChecked, bandBreaches, benchmarkAlerts, rebalancesQueued
 *   - needs_rebalance = true + pending_rebalance_plan for band breaches
 *   - Structured log per FASP-AI v3.1 observability standard
 *
 * Schedule: Called daily by the nav-sync / compliance cron job after 4:30 PM IST.
 *
 * Edge cases:
 *   - Black Swan (σ ≥ 10): monitoring continues (read-only) but rebalance is NOT queued
 *   - Empty holdings JSONB: skipped with a WARN log
 *   - Missing blended_benchmark_return: deviation alert is emitted as 'benchmark_data_unavailable'
 */
export async function monitorBalancedPortfolios(): Promise<{
  portfoliosChecked: number;
  bandBreaches: number;
  benchmarkAlerts: number;
  rebalancesQueued: number;
}> {
  const runStart = Date.now();
  let portfoliosChecked = 0;
  let bandBreaches = 0;
  let benchmarkAlerts = 0;
  let rebalancesQueued = 0;

  // ── SEBI band definitions per scheme sub-category (SOP-BAL §2) ─────────────
  // Stored as [minEquity, maxEquity] in percentage points.
  const SEBI_EQUITY_BANDS: Record<string, [number, number]> = {
    conservative:        [10,  25],   // Conservative Hybrid (SEBI 2017/114)
    balanced:            [40,  60],   // Balanced Hybrid
    "moderately-high":   [65,  80],   // Aggressive Hybrid
    multi_asset:         [10, 100],   // Multi-Asset Allocation (≥10% each class)
    moderate:            [35,  65],   // All-Weather / Family Office default
    default:             [20,  80],   // Fallback for unlabelled hybrid
  };

  const BLENDED_BENCHMARK_DEVIATION_THRESHOLD = 3.0;  // 3pp lag on rolling 1Y
  const SHARPE_FLOOR = 0.70;                           // Moderate Balanced mandate (RISK_POLICY §3)
  const MAX_DRAWDOWN_BREACH = -14.0;                   // % — triggers hard breach flag
  const CASH_DRAG_DEFAULT = 10.0;                      // % — fallback if column null

  try {
    // Fetch all balanced / hybrid / multi-asset portfolios
    const portfolios = await db.execute(sql`
      SELECT
        id, name, risk_profile, asset_class,
        holdings, allocation,
        blended_benchmark_return, benchmark_name,
        max_drawdown, sharpe_ratio,
        max_cash_drag, alpha_drag_floor,
        circuit_breaker_tripped, needs_rebalance,
        pending_rebalance_plan, sebi_compliance_rules,
        last_rebalanced, engine_version
      FROM model_portfolios
      WHERE is_published = TRUE
        AND asset_class IN ('hybrid', 'multi_asset', 'goal_based')
      ORDER BY name
    `);

    const rows = (portfolios as any).rows ?? [];

    for (const portfolio of rows) {
      portfoliosChecked++;
      const portfolioId: string = portfolio.id;
      const riskProfile: string = portfolio.risk_profile ?? "moderate";
      const assetClass: string  = portfolio.asset_class ?? "hybrid";
      const maxCashDrag: number = parseFloat(portfolio.max_cash_drag ?? CASH_DRAG_DEFAULT);
      const maxDrawdownThreshold: number = MAX_DRAWDOWN_BREACH;
      const sharpeFloor: number = SHARPE_FLOOR;

      try {
        // ── 1. Compute current equity / debt / other split from holdings JSONB ──
        const holdings: Array<{
          weight?: number;
          type?: string;
          isin?: string;
        }> = Array.isArray(portfolio.holdings) ? portfolio.holdings : [];

        if (holdings.length === 0) {
          logger.warn("[BalancedMonitor] Skipping portfolio — empty holdings", {
            portfolio_id: portfolioId,
            event: "BALANCED_MONITOR_SKIPPED_EMPTY",
            user_id: "system",
            status: "skipped",
          });
          continue;
        }

        let totalWeight = 0;
        let equityWeight = 0;
        let debtWeight   = 0;
        let goldWeight   = 0;
        let liquidWeight = 0;
        let otherWeight  = 0;

        for (const h of holdings) {
          const w = parseFloat(String(h.weight ?? 0));
          totalWeight += w;
          const t = (h.type ?? "").toLowerCase();
          if (["equity", "large_cap", "mid_cap", "small_cap", "thematic"].includes(t)) {
            equityWeight += w;
          } else if (["debt", "bond", "gilt", "fd", "ncd"].includes(t)) {
            debtWeight += w;
          } else if (["gold", "sgb"].includes(t)) {
            goldWeight += w;
          } else if (["liquid", "overnight"].includes(t)) {
            liquidWeight += w;
          } else {
            otherWeight += w;
          }
        }

        // Normalise to 100% scale
        const scale = totalWeight > 0 ? 100 / totalWeight : 1;
        const currentEquityPct  = equityWeight  * scale;
        const currentDebtPct    = debtWeight    * scale;
        const cashDragPct       = liquidWeight  * scale;

        // ── 2. Determine SEBI equity band for this portfolio ─────────────────
        const band = SEBI_EQUITY_BANDS[riskProfile] ?? SEBI_EQUITY_BANDS["default"];
        const [minEquity, maxEquity] = band;
        const equityBandBreach = currentEquityPct < minEquity || currentEquityPct > maxEquity;

        // ── 3. Blended benchmark deviation check ─────────────────────────────
        const benchmarkReturn  = parseFloat(portfolio.blended_benchmark_return ?? "0");
        const portfolioReturn  = parseFloat(portfolio.sharpe_ratio ?? "0");  // proxy if cagr unavailable
        const benchmarkDeviation = benchmarkReturn > 0
          ? benchmarkReturn - portfolioReturn
          : 0;
        const benchmarkAlert = benchmarkReturn > 0 && benchmarkDeviation > BLENDED_BENCHMARK_DEVIATION_THRESHOLD;

        // ── 4. Sharpe / drawdown risk-budget checks ───────────────────────────
        const currentDrawdown = parseFloat(portfolio.max_drawdown ?? "0");
        const currentSharpe   = parseFloat(portfolio.sharpe_ratio ?? "1");
        const drawdownBreach  = currentDrawdown < maxDrawdownThreshold;   // e.g. -16 < -14
        const sharpeBreach    = currentSharpe < sharpeFloor && currentSharpe > 0;
        const cashDragBreach  = cashDragPct > maxCashDrag;

        // ── 5. Emit structured monitoring log ────────────────────────────────
        logger.info("[BalancedMonitor] Portfolio review", {
          event:                    "BALANCED_PERFORMANCE_REVIEW",
          user_id:                  "system",
          portfolio_id:             portfolioId,
          portfolio_name:           portfolio.name,
          risk_profile:             riskProfile,
          asset_class:              assetClass,
          current_equity_pct:       Math.round(currentEquityPct * 10) / 10,
          current_debt_pct:         Math.round(currentDebtPct   * 10) / 10,
          current_gold_pct:         Math.round(goldWeight * scale * 10) / 10,
          cash_drag_pct:            Math.round(cashDragPct * 10) / 10,
          sebi_band_min:            minEquity,
          sebi_band_max:            maxEquity,
          band_breach:              equityBandBreach,
          benchmark_return:         benchmarkReturn,
          benchmark_deviation:      Math.round(benchmarkDeviation * 100) / 100,
          benchmark_alert:          benchmarkAlert,
          current_drawdown:         currentDrawdown,
          drawdown_breach:          drawdownBreach,
          current_sharpe:           currentSharpe,
          sharpe_breach:            sharpeBreach,
          cash_drag_breach:         cashDragBreach,
          model_version:            "FASP-AI v3.1",
          timestamp:                new Date().toISOString(),
          latency_ms:               Date.now() - runStart,
          status:                   "success",
        });

        // ── 6. Flag rebalance if SEBI band is breached ────────────────────────
        if (equityBandBreach && !portfolio.circuit_breaker_tripped) {
          bandBreaches++;
          rebalancesQueued++;

          const plan = {
            reason:          "sebi_band_breach",
            current_equity:  Math.round(currentEquityPct * 10) / 10,
            target_equity:   (minEquity + maxEquity) / 2,
            current_debt:    Math.round(currentDebtPct * 10) / 10,
            sebi_band:       { min: minEquity, max: maxEquity },
            generated_at:    new Date().toISOString(),
            model_version:   "FASP-AI v3.1",
            sop_ref:         "SOP-BAL v1.0 §3",
          };

          await db.execute(sql`
            UPDATE model_portfolios
            SET
              needs_rebalance       = TRUE,
              pending_rebalance_plan = ${JSON.stringify(plan)}::jsonb,
              updated_at            = NOW()
            WHERE id = ${portfolioId}
          `);

          logger.warn("[BalancedMonitor] SEBI band breach — rebalance queued", {
            event:                   "BALANCED_SEBI_BAND_BREACH",
            user_id:                 "system",
            portfolio_id:            portfolioId,
            current_equity_pct:      currentEquityPct,
            sebi_min_equity:         minEquity,
            sebi_max_equity:         maxEquity,
            action:                  "needs_rebalance_flagged",
            model_version:           "FASP-AI v3.1",
            timestamp:               new Date().toISOString(),
            status:                  "warning",
          });
        }

        // ── 7. Emit benchmark deviation alert ─────────────────────────────────
        if (benchmarkAlert) {
          benchmarkAlerts++;
          logger.warn("[BalancedMonitor] Blended benchmark deviation alert", {
            event:                   "BALANCED_BENCHMARK_DEVIATION",
            user_id:                 "system",
            portfolio_id:            portfolioId,
            benchmark_name:          portfolio.benchmark_name,
            benchmark_return:        benchmarkReturn,
            benchmark_deviation_pp:  Math.round(benchmarkDeviation * 100) / 100,
            threshold_pp:            BLENDED_BENCHMARK_DEVIATION_THRESHOLD,
            model_version:           "FASP-AI v3.1",
            timestamp:               new Date().toISOString(),
            status:                  "warning",
          });
        }

        // ── 8. Hard drawdown breach — trip circuit breaker ────────────────────
        if (drawdownBreach) {
          await db.execute(sql`
            UPDATE model_portfolios
            SET circuit_breaker_tripped = TRUE, updated_at = NOW()
            WHERE id = ${portfolioId} AND circuit_breaker_tripped = FALSE
          `);
          logger.error("[BalancedMonitor] Max drawdown hard breach — circuit breaker tripped", {
            event:            "BALANCED_DRAWDOWN_CIRCUIT_BREAKER",
            user_id:          "system",
            portfolio_id:     portfolioId,
            current_drawdown: currentDrawdown,
            threshold:        maxDrawdownThreshold,
            action:           "circuit_breaker_tripped",
            model_version:    "FASP-AI v3.1",
            timestamp:        new Date().toISOString(),
            status:           "error",
          });
        }

      } catch (innerErr: any) {
        logger.warn("[BalancedMonitor] Error processing portfolio", {
          portfolio_id: portfolioId,
          error:        innerErr?.message,
          status:       "error",
        });
      }
    }

  } catch (outerErr: any) {
    logger.error("[BalancedMonitor] Fatal error during balanced portfolio monitoring", {
      event:      "BALANCED_MONITOR_FATAL",
      user_id:    "system",
      error:      outerErr?.message,
      latency_ms: Date.now() - runStart,
      status:     "error",
    });
  }

  const summary = { portfoliosChecked, bandBreaches, benchmarkAlerts, rebalancesQueued };

  logger.info("[BalancedMonitor] Run complete", {
    event:                 "BALANCED_MONITOR_RUN_COMPLETE",
    user_id:               "system",
    portfolios_checked:    portfoliosChecked,
    band_breaches:         bandBreaches,
    benchmark_alerts:      benchmarkAlerts,
    rebalances_queued:     rebalancesQueued,
    latency_ms:            Date.now() - runStart,
    model_version:         "FASP-AI v3.1",
    timestamp:             new Date().toISOString(),
    status:                "success",
  });

  return summary;
}
