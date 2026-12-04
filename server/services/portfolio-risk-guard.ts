/**
 * @file portfolio-risk-guard.ts
 * @description Risk budget enforcement for model portfolio auto-rebalancing.
 *
 * Purpose:
 *   Validates proposed holding sets against per-type risk budgets before any
 *   auto-apply or advisor-apply action. Acts as a hard gate — no rebalance
 *   proceeds if a hard breach is detected.
 *
 * Inputs:
 *   - Proposed holdings array (from optimizer or rebalance scheduler)
 *   - Portfolio type/riskProfile from model_portfolios table
 *
 * Outputs:
 *   - RiskReport: approved boolean, hard breaches, soft warnings, riskScore 0-100
 *
 * Edge cases:
 *   - Holdings missing beta/volatility data: treated as neutral (beta=1, vol=15%)
 *   - Empty holdings array: returns approved=false, breach=["empty_portfolio"]
 *
 * FASP-AI v3.0: hard breaches block all auto-apply. Soft warnings allow with logging.
 */

import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";

const MODEL_VERSION = "FASP-AI v3.0 / risk-guard-v1";

// ── Risk Budgets by portfolio type ────────────────────────────────────────────

interface RiskBudget {
  maxVolatility: number;    // % annualised
  maxDrawdown: number;      // % (negative)
  betaCeiling: number;      // portfolio-level weighted beta
  sharpeFloor: number;      // minimum acceptable Sharpe ratio
  maxSingleWeight: number;  // % max weight in any single holding
  maxSectorWeight: number;  // % max combined weight in one sector
  maxCashDrag: number;      // % max liquid/cash allocation to prevent performance drag
  alphaDragFloor: number;   // % minimum acceptable trailing alpha before flagging underperformer
}

const RISK_BUDGETS: Record<string, RiskBudget> = {
  conservative:     { maxVolatility: 8,   maxDrawdown: -6,   betaCeiling: 0.45, sharpeFloor: 0.85, maxSingleWeight: 30, maxSectorWeight: 50, maxCashDrag: 15, alphaDragFloor: -2.5 },
  moderate:         { maxVolatility: 16,  maxDrawdown: -14,  betaCeiling: 1.05, sharpeFloor: 0.65, maxSingleWeight: 25, maxSectorWeight: 40, maxCashDrag: 10, alphaDragFloor: -3.0 },
  moderately_high:  { maxVolatility: 20,  maxDrawdown: -18,  betaCeiling: 1.30, sharpeFloor: 0.55, maxSingleWeight: 20, maxSectorWeight: 38, maxCashDrag: 8,  alphaDragFloor: -3.2 },
  aggressive:       { maxVolatility: 26,  maxDrawdown: -24,  betaCeiling: 1.65, sharpeFloor: 0.45, maxSingleWeight: 15, maxSectorWeight: 35, maxCashDrag: 8,  alphaDragFloor: -3.5 },
  very_aggressive:  { maxVolatility: 30,  maxDrawdown: -28,  betaCeiling: 1.95, sharpeFloor: 0.35, maxSingleWeight: 12, maxSectorWeight: 30, maxCashDrag: 5,  alphaDragFloor: -4.0 },
  high:             { maxVolatility: 30,  maxDrawdown: -28,  betaCeiling: 1.95, sharpeFloor: 0.35, maxSingleWeight: 12, maxSectorWeight: 30, maxCashDrag: 5,  alphaDragFloor: -4.0 },
  all_weather:      { maxVolatility: 12,  maxDrawdown: -10,  betaCeiling: 0.75, sharpeFloor: 0.80, maxSingleWeight: 25, maxSectorWeight: 40, maxCashDrag: 12, alphaDragFloor: -2.8 },
};

const DEFAULT_BUDGET = RISK_BUDGETS["moderate"];

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RiskBreach {
  type: "hard" | "soft";
  field: string;
  actual: number;
  limit: number;
  message: string;
}

export interface RiskReport {
  portfolioId: string;
  riskProfile: string;
  approved: boolean;          // false = hard breach → blocks auto-apply
  riskScore: number;          // 0-100 (100 = worst risk)
  hardBreaches: RiskBreach[];
  softWarnings: RiskBreach[];
  metrics: {
    weightedBeta: number;
    maxSingleWeight: number;
    maxSectorWeight: number;
    estimatedVolatility: number;
    cashDragWeight: number;
    alphaDragHoldingsCount: number;
  };
  model_version: string;
  timestamp: string;
}

// ── Core: checkRiskBudget ─────────────────────────────────────────────────────

/**
 * Validates proposed holdings against the portfolio's risk budget.
 *
 * @param portfolioId - for logging
 * @param riskProfile - conservative|moderate|aggressive|high|all_weather
 * @param proposedHoldings - array of holdings with weight, beta?, type?
 */
export function checkRiskBudget(
  portfolioId: string,
  riskProfile: string,
  proposedHoldings: Array<{
    name: string;
    weight: number;
    beta?: number | null;
    sector?: string | null;
    type?: string;
    currentReturn?: number | null;
    sharpe?: number | null;
  }>
): RiskReport {
  const _guardStart = Date.now(); // C-E4: capture for real latency
  const ts = new Date().toISOString();
  const budget = RISK_BUDGETS[riskProfile] ?? DEFAULT_BUDGET;
  const hardBreaches: RiskBreach[] = [];
  const softWarnings: RiskBreach[] = [];

  if (!proposedHoldings.length) {
    return {
      portfolioId,
      riskProfile,
      approved: false,
      riskScore: 100,
      hardBreaches: [{ type: "hard", field: "holdings", actual: 0, limit: 1, message: "Empty holdings array" }],
      softWarnings: [],
      metrics: { weightedBeta: 0, maxSingleWeight: 0, maxSectorWeight: 0, estimatedVolatility: 0, cashDragWeight: 0, alphaDragHoldingsCount: 0 },
      model_version: MODEL_VERSION,
      timestamp: ts,
    };
  }

  // 1. Weighted beta & Cash Drag tracking
  let totalWeight = 0;
  let weightedBeta = 0;
  let totalCashWeight = 0;
  let alphaDragCount = 0;

  for (const h of proposedHoldings) {
    const w = Number(h.weight ?? 0);
    const isDebtOrCash =
      (h.type && ["debt", "liquid", "cash", "bond", "fixed_income", "fd", "fixed_deposit"].some(t => h.type!.toLowerCase().includes(t))) ||
      (h.sector && ["debt", "liquid", "cash", "bond", "fixed income", "treasury"].some(s => h.sector!.toLowerCase().includes(s))) ||
      (h.name && ["liquid", "debt", "bond", "g-sec", "treasury", "fixed deposit"].some(n => h.name.toLowerCase().includes(n)));

    const isPureCashOrLiquid =
      (h.type && ["liquid", "cash"].some(t => h.type!.toLowerCase().includes(t))) ||
      (h.sector && ["liquid", "cash", "treasury"].some(s => h.sector!.toLowerCase().includes(s))) ||
      (h.name && ["liquid", "overnight", "cash", "t-bill"].some(n => h.name.toLowerCase().includes(n)));

    if (isPureCashOrLiquid) {
      totalCashWeight += w;
    }

    const defaultBeta = isDebtOrCash ? 0.05 : 1.0;
    const b = h.beta != null ? Number(h.beta) : defaultBeta;
    weightedBeta += (w / 100) * b;
    totalWeight += w;

    // Check alpha drag if holding has historical return/alpha data
    const alphaVal = (h as any).alpha != null ? Number((h as any).alpha) : (h.currentReturn != null && h.currentReturn < -15 ? -10 : null);
    if (alphaVal != null && alphaVal < budget.alphaDragFloor) {
      alphaDragCount++;
      softWarnings.push({
        type: "soft",
        field: "alphaDrag",
        actual: alphaVal,
        limit: budget.alphaDragFloor,
        message: `Holding '${h.name}' trailing alpha (${alphaVal}%) breaches ${budget.alphaDragFloor}% floor — candidate for tactical review`,
      });
    }
  }

  // Cash Drag Performance Check
  if (totalCashWeight > budget.maxCashDrag) {
    softWarnings.push({
      type: "soft",
      field: "cashDrag",
      actual: totalCashWeight,
      limit: budget.maxCashDrag,
      message: `Cash/liquid buffer ${totalCashWeight}% exceeds ${budget.maxCashDrag}% ceiling — idle cash erodes compounding performance during bull trends`,
    });
  }

  // 0. Validate non-negative finite weights (prevents negative weights from masking concentration)
  const invalidHolding = proposedHoldings.find(
    (h) => !Number.isFinite(Number(h.weight)) || Number(h.weight) < 0,
  );
  if (invalidHolding) {
    hardBreaches.push({
      type: "hard",
      field: "invalidWeight",
      actual: Number(invalidHolding.weight),
      limit: 0,
      message: `Invalid negative or NaN weight detected for holding '${invalidHolding.name ?? "unknown"}'`,
    });
  }

  if (weightedBeta > budget.betaCeiling) {
    const breach: RiskBreach = {
      type: weightedBeta > budget.betaCeiling * 1.05 ? "hard" : "soft",
      field: "weightedBeta",
      actual: Math.round(weightedBeta * 100) / 100,
      limit: budget.betaCeiling,
      message: `Portfolio beta ${weightedBeta.toFixed(2)} exceeds ceiling ${budget.betaCeiling} for ${riskProfile} profile`,
    };
    breach.type === "hard" ? hardBreaches.push(breach) : softWarnings.push(breach);
  }

  // 2. Max single holding weight (strict 5% tolerance band before hard breach)
  const maxSingle = Math.max(...proposedHoldings.map(h => Number(h.weight ?? 0)));
  if (maxSingle > budget.maxSingleWeight) {
    const breach: RiskBreach = {
      type: maxSingle > budget.maxSingleWeight * 1.05 ? "hard" : "soft",
      field: "maxSingleWeight",
      actual: maxSingle,
      limit: budget.maxSingleWeight,
      message: `Single holding weight ${maxSingle}% exceeds ${budget.maxSingleWeight}% limit`,
    };
    breach.type === "hard" ? hardBreaches.push(breach) : softWarnings.push(breach);
  }

  // 3. Sector concentration
  const sectorWeights: Record<string, number> = {};
  for (const h of proposedHoldings) {
    const sector = h.sector ?? h.type ?? "unknown";
    sectorWeights[sector] = (sectorWeights[sector] ?? 0) + Number(h.weight ?? 0);
  }
  const maxSectorW = Math.max(...Object.values(sectorWeights));
  const maxSectorName = Object.entries(sectorWeights).find(([, v]) => v === maxSectorW)?.[0] ?? "";
  if (maxSectorW > budget.maxSectorWeight) {
    const breach: RiskBreach = {
      type: maxSectorW > budget.maxSectorWeight * 1.05 ? "hard" : "soft",
      field: "sectorConcentration",
      actual: maxSectorW,
      limit: budget.maxSectorWeight,
      message: `Sector '${maxSectorName}' weight ${maxSectorW}% exceeds ${budget.maxSectorWeight}% limit`,
    };
    breach.type === "hard" ? hardBreaches.push(breach) : softWarnings.push(breach);
  }

  // 4. Systematic + idiosyncratic volatility model (captures single-stock concentration risk)
  const MARKET_VOL = 15;
  const IDIO_VOL = 18;
  const systematicVar = (Math.abs(weightedBeta) * MARKET_VOL) ** 2;
  const idioVar = proposedHoldings.reduce((acc, h) => {
    const w = Math.max(0, Number(h.weight ?? 0)) / 100;
    return acc + (w * IDIO_VOL) ** 2;
  }, 0);
  const estimatedVolatility = Math.round(Math.sqrt(systematicVar + idioVar) * 100) / 100;
  if (estimatedVolatility > budget.maxVolatility) {
    const breach: RiskBreach = {
      type: estimatedVolatility > budget.maxVolatility * 1.05 ? "hard" : "soft",
      field: "estimatedVolatility",
      actual: estimatedVolatility,
      limit: budget.maxVolatility,
      message: `Estimated volatility ${estimatedVolatility}% exceeds ${budget.maxVolatility}% budget`,
    };
    breach.type === "hard" ? hardBreaches.push(breach) : softWarnings.push(breach);
  }

  // 4b. Enforce configured maxDrawdown & sharpeFloor guardrails (previously dead config)
  const estStressDrawdown = Math.round(estimatedVolatility * 1.85 * 100) / 100;
  if (estStressDrawdown > budget.maxDrawdown) {
    const breach: RiskBreach = {
      type: estStressDrawdown > budget.maxDrawdown * 1.1 ? "hard" : "soft",
      field: "maxDrawdown",
      actual: estStressDrawdown,
      limit: budget.maxDrawdown,
      message: `Estimated stress drawdown ${estStressDrawdown}% exceeds ${budget.maxDrawdown}% ceiling`,
    };
    breach.type === "hard" ? hardBreaches.push(breach) : softWarnings.push(breach);
  }

  const holdingsWithSharpe = proposedHoldings.filter((h) => typeof h.sharpe === "number" && Number.isFinite(h.sharpe));
  if (holdingsWithSharpe.length > 0) {
    const sharpeWeightSum = holdingsWithSharpe.reduce((s, h) => s + Math.max(0, Number(h.weight ?? 0)), 0);
    const weightedSharpe =
      sharpeWeightSum > 0
        ? holdingsWithSharpe.reduce((s, h) => s + (Math.max(0, Number(h.weight ?? 0)) / sharpeWeightSum) * Number(h.sharpe), 0)
        : 0;
    if (weightedSharpe < budget.sharpeFloor) {
      softWarnings.push({
        type: "soft",
        field: "sharpeFloor",
        actual: Math.round(weightedSharpe * 100) / 100,
        limit: budget.sharpeFloor,
        message: `Weighted portfolio Sharpe ${weightedSharpe.toFixed(2)} is below floor ${budget.sharpeFloor}`,
      });
    }
  }

  // 5. Total weight sanity
  if (Math.abs(totalWeight - 100) > 2) {
    hardBreaches.push({
      type: "hard",
      field: "totalWeight",
      actual: totalWeight,
      limit: 100,
      message: `Holdings total ${totalWeight}% — must sum to ~100%`,
    });
  }

  // Risk score: 0-100
  const riskScore = Math.min(
    100,
    Math.round(
      (hardBreaches.length * 25) +
      (softWarnings.length * 10) +
      (Math.max(0, weightedBeta - 1) * 15) +
      (Math.max(0, estimatedVolatility - 10) * 2)
    )
  );

  const report: RiskReport = {
    portfolioId,
    riskProfile,
    approved: hardBreaches.length === 0,
    riskScore,
    hardBreaches,
    softWarnings,
    metrics: {
      weightedBeta: Math.round(weightedBeta * 100) / 100,
      maxSingleWeight: maxSingle,
      maxSectorWeight: maxSectorW,
      estimatedVolatility,
      cashDragWeight: totalCashWeight,
      alphaDragHoldingsCount: alphaDragCount,
    },
    model_version: MODEL_VERSION,
    timestamp: ts,
  };

  if (!report.approved) {
    logger.warn("[RiskGuard] Hard breach — auto-apply blocked", {
      event: "RISK_GUARD_BREACH",
      user_id: "system",
      portfolio_id: portfolioId,
      breaches: hardBreaches.map(b => b.field),
      latency_ms: Date.now() - _guardStart,  // C-E4: real latency
      status: "blocked",
    });
  }

  // Operational Telemetry Bus Reporting
  telemetryBus.report({
    engineId: "portfolio-risk-guard",
    engineName: "Portfolio Risk Guard",
    category: "Portfolio",
    reportedAt: ts,
    latencyMs: Date.now() - _guardStart,
    qualityScore: report.approved ? 98 : 95, // High operational quality: successfully guarded against breach
    itemsProcessed: proposedHoldings.length,
    errorCount: 0, // Hard breaches are valid risk rejections, not software engine errors
    meta: {
      portfolioId,
      riskProfile,
      approved: report.approved,
      riskScore: report.riskScore,
      hardBreachesCount: hardBreaches.length,
      softWarningsCount: softWarnings.length,
    },
  });

  return report;
}

/**
 * Scans all portfolios and returns a risk summary.
 * Used by the daily cron and GET /admin/risk-report endpoint.
 */
export async function buildPortfolioRiskSummary(
  portfolios: Array<{ id: string; riskProfile: string; holdings: any[] }>
): Promise<RiskReport[]> {
  return portfolios.map(p =>
    checkRiskBudget(p.id, p.riskProfile, Array.isArray(p.holdings) ? p.holdings : [])
  );
}
