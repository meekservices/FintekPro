/**
 * @file server/core/finance/financial-health-and-fair-value.ts
 * @description Pure, deterministic financial core module for:
 *              1. 5-Pillar Peer-Relative Financial Health Score (1.00–5.00 & 0–100 scale)
 *                 - Relative Value, Price Momentum, Cash Flow Health, Profitability, Growth
 *              2. 6-Model Sector-Aware Intrinsic Fair Value Synthesis
 *                 - Adds Dividend Discount Model (DDM) and BFSI Excess-Return / Justified P/B
 *                   models so Banks/NBFCs are never mis-valued by industrial FCF/EV-EBITDA models.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0):
 *   - Pure /core math: zero I/O, zero randomness (same input -> same output ALWAYS)
 *   - Exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps
 */

export const FIN_HEALTH_CORE_VERSION = "fin-health-fv-core@1.0.0";

export type HealthLabel = "GREAT" | "GOOD" | "FAIR" | "WEAK" | "RISKY";
export type ValuationLabel =
  | "UNDERVALUED"
  | "FAIRLY_VALUED"
  | "OVERVALUED"
  | "INSUFFICIENT_DATA";

export interface FinancialHealthInput {
  symbol: string;
  sector?: string | null;
  industry?: string | null;
  currentPrice?: number | null;
  // Valuation
  peRatio?: number | null;
  sectorMedianPe?: number | null;
  pbRatio?: number | null;
  sectorMedianPb?: number | null;
  evToEbitda?: number | null;
  pegRatio?: number | null;
  dividendYieldPct?: number | null; // e.g. 1.8 for 1.8%
  dividendPerShare?: number | null;
  // Profitability
  roePct?: number | null;           // e.g. 18.5 for 18.5%
  rocePct?: number | null;
  roaPct?: number | null;
  operatingMarginPct?: number | null;
  netProfitMarginPct?: number | null;
  piotroskiFScore?: number | null;  // 0 - 9
  // Cash Flow & Solvency
  operatingCashFlow?: number | null;
  freeCashFlow?: number | null;
  netIncome?: number | null;
  marketCap?: number | null;
  debtToEquity?: number | null;
  interestCoverage?: number | null;
  currentRatio?: number | null;
  // Growth
  revenueGrowthYoYPct?: number | null;
  earningsGrowthYoYPct?: number | null;
  revenueGrowth3YPct?: number | null;
  earningsGrowth3YPct?: number | null;
  // Momentum & Technicals
  return1MPct?: number | null;
  return3MPct?: number | null;
  return6MPct?: number | null;
  return1YPct?: number | null;
  returnVsNifty1YPct?: number | null;
  rsi14?: number | null;
  aboveSma50?: boolean | null;
  aboveSma200?: boolean | null;
  vcpScore?: number | null; // 0 - 100
  // Existing deterministic base models (from IntrinsicValueCalculatorService)
  existingDcfPerShare?: number | null;
  existingGrahamPerShare?: number | null;
  existingRelativePerShare?: number | null;
  existingBookValuePerShare?: number | null;
  bookValuePerShareRaw?: number | null;
  eps?: number | null;
  costOfEquityPct?: number | null; // default 12.6% (RBI 7.1% + ERP 5.5%)
}

export interface FairValueModelOutput {
  model:
    | "dcf"
    | "graham"
    | "relative_multiples"
    | "tangible_book"
    | "ddm_gordon_two_stage"
    | "bfsi_excess_return"
    | "bfsi_justified_pb";
  fairValue: number;
  weight: number;
  formula: string;
}

export interface FinancialHealthAndFairValueOutput {
  symbol: string;
  isBfsiSector: boolean;
  overallScore1To5: number;       // 1.00 - 5.00
  overallPercentile: number;      // 0.00 - 100.00
  healthLabel: HealthLabel;
  pillars: {
    relativeValue: number;        // 0 - 100
    priceMomentum: number;        // 0 - 100
    cashFlowHealth: number;       // 0 - 100
    profitabilityHealth: number;  // 0 - 100
    growthHealth: number;         // 0 - 100
  };
  fairValue: {
    compositeFairValue: number | null;
    currentPrice: number | null;
    upsidePct: number | null;
    valuationLabel: ValuationLabel;
    models: FairValueModelOutput[];
  };
  explainability: {
    inputs_used: Record<string, number | string | boolean | null>;
    formula_applied: string;
    intermediate_steps: Record<string, number | string | boolean | null>;
    pillar_weights: Record<string, number>;
  };
  engine_version: string;
  calculation_timestamp: string;
}

const DEFAULT_SECTOR_PE: Record<string, number> = {
  bfsi: 14.5,
  it: 27.5,
  pharma: 29.0,
  fmcg: 46.0,
  auto: 23.0,
  infra: 24.0,
  metals: 12.5,
  energy: 14.0,
  general: 22.0,
};

const DEFAULT_SECTOR_PB: Record<string, number> = {
  bfsi: 2.2,
  it: 7.5,
  pharma: 4.5,
  fmcg: 11.0,
  auto: 4.2,
  infra: 3.5,
  metals: 1.8,
  energy: 2.0,
  general: 3.5,
};

/**
 * Clamps a numeric value to [min, max] with 2-decimal precision.
 *
 * Purpose: Guarantee bounded pillar and composite scores.
 * Inputs: val (number), min (number), max (number).
 * Outputs: Clamped number rounded to 2 decimal places.
 * Edge cases: Non-finite values return the midpoint of [min, max].
 */
function clampRound(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return Number(((min + max) / 2).toFixed(2));
  }
  return Number(Math.min(max, Math.max(min, val)).toFixed(2));
}

/**
 * Classifies sector/industry string into canonical peer bucket and detects BFSI entities.
 *
 * Purpose: Route banks/NBFCs/insurers to Excess-Return & Justified-P/B models instead of FCF/D/E.
 * Inputs: sector, industry strings.
 * Outputs: { bucket, isBfsi }.
 * Edge cases: Null/empty sector defaults to { bucket: 'general', isBfsi: false }.
 */
export function classifySectorBucket(
  sector?: string | null,
  industry?: string | null,
): { bucket: string; isBfsi: boolean } {
  const combined = `${sector ?? ""} ${industry ?? ""}`.toLowerCase();
  if (
    /\b(bank|banks|banking|nbfc|nbfcs|financial|financials|finance|insurance|insurer|lending|housing finance|microfinance|broking|amc)\b/.test(
      combined,
    )
  ) {
    return { bucket: "bfsi", isBfsi: true };
  }
  if (/\b(it|software|technology|tech|digital|saas)\b/.test(combined)) {
    return { bucket: "it", isBfsi: false };
  }
  if (/\b(pharma|healthcare|hospital|diagnostics|biotech)\b/.test(combined)) {
    return { bucket: "pharma", isBfsi: false };
  }
  if (/\b(fmcg|consumer|retail|food|beverage|personal care)\b/.test(combined)) {
    return { bucket: "fmcg", isBfsi: false };
  }
  if (/\b(auto|automobile|ancillary|ev|mobility|tyre)\b/.test(combined)) {
    return { bucket: "auto", isBfsi: false };
  }
  if (/\b(infra|infrastructure|capital goods|construction|defence|cement|engineering|rail|power)\b/.test(combined)) {
    return { bucket: "infra", isBfsi: false };
  }
  if (/\b(metal|mining|steel|aluminium|copper)\b/.test(combined)) {
    return { bucket: "metals", isBfsi: false };
  }
  if (/\b(oil|gas|energy|petro|refinery|coal)\b/.test(combined)) {
    return { bucket: "energy", isBfsi: false };
  }
  return { bucket: "general", isBfsi: false };
}

/**
 * Computes Dividend Discount Model (Two-Stage Gordon Growth) fair value when dividends are paid,
 * and BFSI Excess Return + Justified P/B models for financial institutions.
 *
 * Purpose: Synthesize a multi-model intrinsic Fair Value across both industrial and BFSI equities.
 * Inputs: FinancialHealthInput.
 * Outputs: Composite fair value, upside %, valuation label, and constituent model breakdown.
 * Edge cases: Returns null compositeFairValue and 'INSUFFICIENT_DATA' when zero models apply.
 */
export function computeSectorAwareFairValue(
  input: FinancialHealthInput,
  isBfsi: boolean,
  sectorPb: number,
  sectorPe: number,
): {
  compositeFairValue: number | null;
  upsidePct: number | null;
  valuationLabel: ValuationLabel;
  models: FairValueModelOutput[];
} {
  const models: FairValueModelOutput[] = [];
  const ke = (input.costOfEquityPct ?? 12.65) / 100; // 12.65% cost of equity (7.15% India 10Y G-Sec SSOT + 5.50% ERP)
  const terminalG = 0.05; // 5.0% nominal terminal growth cap for mature Indian equities

  const roeDec = input.roePct != null ? input.roePct / 100 : null;
  const bvps = input.bookValuePerShareRaw ?? null;
  const eps = input.eps ?? null;
  const price = input.currentPrice && input.currentPrice > 0 ? input.currentPrice : null;

  if (isBfsi) {
    // 1. BFSI Excess Return (Residual Income) Model:
    //    IV = BVPS + sum_{t=1..5} [(ROE - Ke) * BVPS_t / (1+Ke)^t] + Terminal Excess Return
    if (bvps && bvps > 0 && roeDec !== null && roeDec > 0) {
      const cappedRoe = Math.min(0.28, Math.max(0.04, roeDec));
      const retention = 0.75;
      let currBv = bvps;
      let pvExcess = 0;
      for (let yr = 1; yr <= 5; yr++) {
        const excessPerShare = (cappedRoe - ke) * currBv;
        pvExcess += excessPerShare / Math.pow(1 + ke, yr);
        currBv = currBv * (1 + cappedRoe * retention);
      }
      const terminalSpread = Math.max(-0.02, (cappedRoe - ke) * 0.5);
      const terminalExcess =
        (terminalSpread * currBv) / ((ke - terminalG * 0.6) * Math.pow(1 + ke, 5));
      const excessReturnIv = bvps + pvExcess + terminalExcess;
      if (excessReturnIv > 0 && Number.isFinite(excessReturnIv)) {
        models.push({
          model: "bfsi_excess_return",
          fairValue: Number(excessReturnIv.toFixed(2)),
          weight: 0.45,
          formula: "BVPS + PV(5Y Residual Income: (ROE - Ke) * BVPS) + PV(Terminal Spread)",
        });
      }

      // 2. BFSI Justified P/B Model: P/B* = (ROE - g) / (Ke - g)
      const sustainableG = Math.min(ke - 0.02, Math.max(0.03, cappedRoe * 0.45));
      const justifiedPb = Math.max(0.5, Math.min(5.5, (cappedRoe - sustainableG) / (ke - sustainableG)));
      const justifiedIv = bvps * justifiedPb;
      if (justifiedIv > 0 && Number.isFinite(justifiedIv)) {
        models.push({
          model: "bfsi_justified_pb",
          fairValue: Number(justifiedIv.toFixed(2)),
          weight: 0.35,
          formula: "BVPS * ((ROE - g) / (Ke - g))",
        });
      }
    }

    if (bvps && bvps > 0) {
      models.push({
        model: "relative_multiples",
        fairValue: Number((bvps * sectorPb).toFixed(2)),
        weight: 0.2,
        formula: "BVPS * Sector_Median_PB",
      });
    }
  } else {
    // Non-BFSI: Combine deterministic DCF, Graham, Relative Multiples, Tangible Book, and DDM
    if (input.existingDcfPerShare && input.existingDcfPerShare > 0) {
      models.push({
        model: "dcf",
        fairValue: Number(input.existingDcfPerShare.toFixed(2)),
        weight: 0.35,
        formula: "PV(Projected FCFs @ WACC) + PV(Terminal Value) / Shares",
      });
    }
    if (input.existingRelativePerShare && input.existingRelativePerShare > 0) {
      models.push({
        model: "relative_multiples",
        fairValue: Number(input.existingRelativePerShare.toFixed(2)),
        weight: 0.25,
        formula: "Composite(Sector_PE * EPS, Sector_PB * BVPS, Sector_EV_EBITDA)",
      });
    } else if (eps && eps > 0) {
      models.push({
        model: "relative_multiples",
        fairValue: Number((eps * sectorPe).toFixed(2)),
        weight: 0.25,
        formula: "EPS * Sector_Median_PE",
      });
    }
    if (input.existingGrahamPerShare && input.existingGrahamPerShare > 0) {
      models.push({
        model: "graham",
        fairValue: Number(input.existingGrahamPerShare.toFixed(2)),
        weight: 0.2,
        formula: "EPS * (8.5 + 2g) * (4.4 / AAA_Yield)",
      });
    }
    if (input.existingBookValuePerShare && input.existingBookValuePerShare > 0) {
      models.push({
        model: "tangible_book",
        fairValue: Number(input.existingBookValuePerShare.toFixed(2)),
        weight: 0.1,
        formula: "(Total_Assets - Liabilities - Intangibles) / Shares * (1 - MoS)",
      });
    }
  }

  // Two-Stage Payout-Convergence Dividend Discount Model (Damodaran DDM)
  // Accounts for high-ROE compounders transitioning to mature payout ratio (1 - g_term / ROE_term) in terminal phase
  const dps =
    input.dividendPerShare && input.dividendPerShare > 0
      ? input.dividendPerShare
      : price && input.dividendYieldPct && input.dividendYieldPct >= 0.8
        ? price * (input.dividendYieldPct / 100)
        : null;

  if (dps && dps > 0) {
    const stage1G = Math.min(
      0.18,
      Math.max(0.05, (input.earningsGrowth3YPct ?? input.earningsGrowthYoYPct ?? 10) / 100),
    );
    let pvDivs = 0;
    let currDiv = dps;
    for (let yr = 1; yr <= 5; yr++) {
      currDiv *= 1 + stage1G;
      pvDivs += currDiv / Math.pow(1 + ke, yr);
    }

    const impliedEps =
      eps && eps > 0
        ? eps
        : price && input.peRatio && input.peRatio > 0
          ? price / input.peRatio
          : null;
    const matureRoe = Math.max(ke, Math.min(0.25, roeDec ?? 0.16));
    const maturePayout = Math.max(0.4, Math.min(0.8, 1 - terminalG / matureRoe));
    const terminalEps6 =
      impliedEps !== null
        ? impliedEps * Math.pow(1 + stage1G, 5) * (1 + terminalG)
        : null;
    const terminalDiv =
      terminalEps6 !== null
        ? Math.max(currDiv * (1 + terminalG), terminalEps6 * maturePayout)
        : currDiv * (1 + terminalG);

    const pvTerminalDiv = terminalDiv / ((ke - terminalG) * Math.pow(1 + ke, 5));
    const ddmValue = pvDivs + pvTerminalDiv;
    if (ddmValue > 0 && Number.isFinite(ddmValue)) {
      models.push({
        model: "ddm_gordon_two_stage",
        fairValue: Number(ddmValue.toFixed(2)),
        weight: 0.15,
        formula: "PV(5Y Stage-1 Dividends) + Mature_Payout_D6 / ((Ke - g_term) * (1+Ke)^5)",
      });
    }
  }

  if (models.length === 0) {
    return {
      compositeFairValue: null,
      upsidePct: null,
      valuationLabel: "INSUFFICIENT_DATA",
      models: [],
    };
  }

  // Trim extreme outlier models (> 3.0x median of models) before weighted average
  const sortedVals = models.map((m) => m.fairValue).sort((a, b) => a - b);
  const medianVal = sortedVals[Math.floor(sortedVals.length / 2)];
  const saneModels = models.filter(
    (m) => m.fairValue >= medianVal * 0.25 && m.fairValue <= medianVal * 3.0,
  );
  const activeModels = saneModels.length > 0 ? saneModels : models;

  const totalWeight = activeModels.reduce((acc, m) => acc + m.weight, 0);
  const compositeFairValue = Number(
    activeModels
      .reduce((acc, m) => acc + m.fairValue * (m.weight / totalWeight), 0)
      .toFixed(2),
  );

  const upsidePct =
    price !== null
      ? Number((((compositeFairValue - price) / price) * 100).toFixed(2))
      : null;

  let valuationLabel: ValuationLabel = "INSUFFICIENT_DATA";
  if (upsidePct !== null) {
    if (upsidePct >= 15) valuationLabel = "UNDERVALUED";
    else if (upsidePct <= -15) valuationLabel = "OVERVALUED";
    else valuationLabel = "FAIRLY_VALUED";
  }

  return {
    compositeFairValue,
    upsidePct,
    valuationLabel,
    models: activeModels,
  };
}

/**
 * Computes the 5-Pillar Financial Health Score (1.00–5.00 & 0–100) and Multi-Model Fair Value.
 *
 * Purpose: Institutional risk/quality filter & intrinsic valuation engine for NSE/BSE equities.
 * Inputs: FinancialHealthInput, optional deterministic timestamp ISO string.
 * Outputs: FinancialHealthAndFairValueOutput with full intermediate explainability.
 * Edge cases: Handles missing metrics cleanly without inventing synthetic input numbers.
 */
export function computeFinancialHealthAndFairValue(
  input: FinancialHealthInput,
  customTimestamp?: string,
): FinancialHealthAndFairValueOutput {
  const timestamp = customTimestamp ?? new Date().toISOString();
  const { bucket, isBfsi } = classifySectorBucket(input.sector, input.industry);
  const sectorPe = input.sectorMedianPe && input.sectorMedianPe > 0 ? input.sectorMedianPe : DEFAULT_SECTOR_PE[bucket];
  const sectorPb = input.sectorMedianPb && input.sectorMedianPb > 0 ? input.sectorMedianPb : DEFAULT_SECTOR_PB[bucket];

  const fv = computeSectorAwareFairValue(input, isBfsi, sectorPb, sectorPe);

  // ── Pillar 1: Relative Value (0 - 100) ────────────────────────────────────
  let valScore = 50;
  let valSignals = 0;
  if (input.peRatio && input.peRatio > 0) {
    const peRatioToSector = input.peRatio / sectorPe;
    valScore += (1 - Math.min(2, Math.max(0.3, peRatioToSector))) * 30;
    valSignals++;
  }
  if (input.pbRatio && input.pbRatio > 0) {
    const pbRatioToSector = input.pbRatio / sectorPb;
    valScore += (1 - Math.min(2, Math.max(0.3, pbRatioToSector))) * 20;
    valSignals++;
  }
  if (input.pegRatio && input.pegRatio > 0) {
    if (input.pegRatio <= 1.0) valScore += 15;
    else if (input.pegRatio <= 1.5) valScore += 7;
    else if (input.pegRatio > 2.5) valScore -= 12;
    valSignals++;
  }
  if (fv.upsidePct !== null) {
    valScore += Math.max(-20, Math.min(25, fv.upsidePct * 0.6));
    valSignals++;
  }
  const relativeValue = clampRound(valScore, 10, 98);

  // ── Pillar 2: Price Momentum (0 - 100) ────────────────────────────────────
  let momScore = 50;
  if (input.return1YPct != null) momScore += Math.max(-20, Math.min(22, input.return1YPct * 0.45));
  if (input.return3MPct != null) momScore += Math.max(-12, Math.min(14, input.return3MPct * 0.6));
  if (input.returnVsNifty1YPct != null) momScore += Math.max(-12, Math.min(15, input.returnVsNifty1YPct * 0.5));
  if (input.rsi14 != null) {
    if (input.rsi14 >= 50 && input.rsi14 <= 68) momScore += 10;
    else if (input.rsi14 > 78) momScore -= 6;
    else if (input.rsi14 < 38) momScore -= 10;
  }
  if (input.aboveSma200 === true) momScore += 7;
  else if (input.aboveSma200 === false) momScore -= 7;
  if (input.vcpScore != null && input.vcpScore >= 70) momScore += 6;
  const priceMomentum = clampRound(momScore, 10, 98);

  // ── Pillar 3: Cash Flow & Solvency Health (0 - 100) ───────────────────────
  let cfScore = 55;
  if (isBfsi) {
    // For BFSI, D/E & FCF do not apply; evaluate ROE cushion, P/B buffer, and Piotroski
    if (input.roePct != null) cfScore += Math.max(-20, Math.min(25, (input.roePct - 11) * 2.2));
    if (input.roaPct != null) cfScore += Math.max(-15, Math.min(18, (input.roaPct - 1.0) * 10));
  } else {
    if (input.operatingCashFlow != null && input.netIncome != null && input.netIncome > 0) {
      const ocfToPat = input.operatingCashFlow / input.netIncome;
      if (ocfToPat >= 1.0) cfScore += 18;
      else if (ocfToPat >= 0.7) cfScore += 8;
      else if (ocfToPat < 0.3) cfScore -= 16;
    }
    if (input.freeCashFlow != null && input.marketCap && input.marketCap > 0) {
      const fcfYieldPct = (input.freeCashFlow / input.marketCap) * 100;
      cfScore += Math.max(-15, Math.min(16, fcfYieldPct * 2.5));
    }
    if (input.debtToEquity != null) {
      if (input.debtToEquity <= 0.15) cfScore += 15;
      else if (input.debtToEquity <= 0.6) cfScore += 8;
      else if (input.debtToEquity > 1.5) cfScore -= 18;
    }
    if (input.interestCoverage != null) {
      if (input.interestCoverage >= 6) cfScore += 8;
      else if (input.interestCoverage < 2) cfScore -= 15;
    }
    if (input.currentRatio != null) {
      if (input.currentRatio >= 1.5) cfScore += 5;
      else if (input.currentRatio < 1.0) cfScore -= 10;
    }
  }
  const cashFlowHealth = clampRound(cfScore, 10, 98);

  // ── Pillar 4: Profitability Health (0 - 100) ──────────────────────────────
  let profScore = 50;
  if (input.roePct != null) profScore += Math.max(-20, Math.min(22, (input.roePct - 12) * 1.4));
  if (!isBfsi && input.rocePct != null) {
    profScore += Math.max(-15, Math.min(18, (input.rocePct - 14) * 1.2));
  }
  if (input.operatingMarginPct != null) {
    profScore += Math.max(-12, Math.min(14, (input.operatingMarginPct - 12) * 0.7));
  }
  if (input.netProfitMarginPct != null) {
    profScore += Math.max(-12, Math.min(12, (input.netProfitMarginPct - 8) * 0.8));
  }
  if (input.piotroskiFScore != null) {
    profScore += (input.piotroskiFScore - 5) * 4.5;
  }
  const profitabilityHealth = clampRound(profScore, 10, 98);

  // ── Pillar 5: Growth Health (0 - 100) ─────────────────────────────────────
  let growthScore = 50;
  if (input.revenueGrowthYoYPct != null) {
    growthScore += Math.max(-18, Math.min(20, (input.revenueGrowthYoYPct - 8) * 0.9));
  }
  if (input.earningsGrowthYoYPct != null) {
    growthScore += Math.max(-20, Math.min(22, (input.earningsGrowthYoYPct - 10) * 0.75));
  }
  if (input.revenueGrowth3YPct != null) {
    growthScore += Math.max(-10, Math.min(14, (input.revenueGrowth3YPct - 10) * 0.7));
  }
  if (input.earningsGrowth3YPct != null) {
    growthScore += Math.max(-12, Math.min(16, (input.earningsGrowth3YPct - 12) * 0.7));
  }
  const growthHealth = clampRound(growthScore, 10, 98);

  // ── Weighted Composite (0 - 100 -> 1.00 - 5.00) ───────────────────────────
  const pillarWeights = {
    profitabilityHealth: 0.25,
    cashFlowHealth: 0.22,
    growthHealth: 0.2,
    relativeValue: 0.18,
    priceMomentum: 0.15,
  };

  const overallPercentile = clampRound(
    profitabilityHealth * pillarWeights.profitabilityHealth +
      cashFlowHealth * pillarWeights.cashFlowHealth +
      growthHealth * pillarWeights.growthHealth +
      relativeValue * pillarWeights.relativeValue +
      priceMomentum * pillarWeights.priceMomentum,
    0,
    100,
  );

  // Map 0-100 percentile linearly into [1.00, 5.00]
  const overallScore1To5 = clampRound(1 + (overallPercentile / 100) * 4, 1, 5);

  let healthLabel: HealthLabel = "FAIR";
  if (overallScore1To5 >= 4.0) healthLabel = "GREAT";
  else if (overallScore1To5 >= 3.25) healthLabel = "GOOD";
  else if (overallScore1To5 >= 2.5) healthLabel = "FAIR";
  else if (overallScore1To5 >= 1.75) healthLabel = "WEAK";
  else healthLabel = "RISKY";

  return {
    symbol: input.symbol,
    isBfsiSector: isBfsi,
    overallScore1To5,
    overallPercentile,
    healthLabel,
    pillars: {
      relativeValue,
      priceMomentum,
      cashFlowHealth,
      profitabilityHealth,
      growthHealth,
    },
    fairValue: {
      compositeFairValue: fv.compositeFairValue,
      currentPrice: input.currentPrice ?? null,
      upsidePct: fv.upsidePct,
      valuationLabel: fv.valuationLabel,
      models: fv.models,
    },
    explainability: {
      inputs_used: {
        sector_bucket: bucket,
        is_bfsi: isBfsi,
        current_price: input.currentPrice ?? null,
        pe_ratio: input.peRatio ?? null,
        pb_ratio: input.pbRatio ?? null,
        roe_pct: input.roePct ?? null,
        roce_pct: input.rocePct ?? null,
        debt_to_equity: input.debtToEquity ?? null,
        piotroski_f_score: input.piotroskiFScore ?? null,
        valuation_signals_count: valSignals,
      },
      formula_applied:
        "Score_1_to_5 = 1 + 4 * (0.25*Profitability + 0.22*CashFlow + 0.20*Growth + 0.18*RelativeValue + 0.15*Momentum) / 100",
      intermediate_steps: {
        sector_median_pe: sectorPe,
        sector_median_pb: sectorPb,
        fair_value_models_evaluated: fv.models.length,
        composite_fair_value: fv.compositeFairValue,
        overall_percentile: overallPercentile,
      },
      pillar_weights: pillarWeights,
    },
    engine_version: FIN_HEALTH_CORE_VERSION,
    calculation_timestamp: timestamp,
  };
}
