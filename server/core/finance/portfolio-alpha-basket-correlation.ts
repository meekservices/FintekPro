/**
 * @file server/core/finance/portfolio-alpha-basket-correlation.ts
 * @description Deterministic quantitative correlation, holding/sector overlap, and
 *              Core-Satellite blend optimization math connecting the FintekPro
 *              Model Portfolio Engine (Core Multi-Asset / Equity Sleeves) with the
 *              Bharat AlphaBaskets Engine (Satellite 15-Stock Monthly Factor Baskets).
 *
 * Architecture & GCR v1.0 / FASP-AI v1.0 Compliance:
 *   - Pure `/core` module: zero DB access, zero network calls, zero randomness
 *   - Deterministic: identical inputs ALWAYS produce identical outputs
 *   - Every output exposes `engine_version`, `calculation_timestamp`, `inputs_used`,
 *     `formula_applied`, and `intermediate_steps` (explainability layer)
 *   - Enforces APRE §5.2 concentration limits (<= 12% single stock, <= 40% single sector)
 *     and SEBI IA Reg 16/17 Core-Satellite risk suitability bounds
 */

import { DEFAULT_INDIA_10Y_GSEC_YIELD } from "../../config/market-assumptions";

export const PORTFOLIO_ALPHA_CORRELATION_VERSION = "core-satellite-corr@1.0.0";

export const APRE_SINGLE_STOCK_CAP_PCT = 12.0;
export const APRE_SINGLE_SECTOR_CAP_PCT = 40.0;

export type RiskProfileTier = "conservative" | "moderate" | "aggressive";

export type DiversificationClassification =
  | "strong_diversifier"
  | "complementary_satellite"
  | "moderate_co_movement"
  | "redundant_high_correlation";

export interface CoreHoldingExposure {
  symbol?: string | null;
  instrumentName: string;
  instrumentType: string;
  sector?: string | null;
  /** Portfolio allocation weight in percentage points (0–100). */
  weightPct: number;
  /**
   * Optional underlying look-through stock exposures for mutual funds / ETFs:
   * symbol -> weight inside that fund (0–100%).
   */
  lookThroughStocks?: Record<string, number>;
}

export interface SatelliteBasketConstituentInput {
  symbol: string;
  sector: string;
  /** Basket constituent weight in percentage points (0–100, e.g. 6.67% for 15 equal-weight). */
  weightPct: number;
  financialHealthScore?: number;
  fairValueUpsidePct?: number | null;
}

export interface ReturnCorrelationResult {
  pearsonCorrelation: number;
  spearmanRankCorrelation: number;
  annualizedTrackingErrorPct: number;
  informationRatio: number;
  alignedPeriods: number;
  classification: DiversificationClassification;
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: {
    coreSeriesLength: number;
    basketSeriesLength: number;
    alignedPeriods: number;
  };
  formula_applied: string;
  intermediate_steps: Record<string, number | string>;
}

export interface HoldingSectorOverlapResult {
  overlappingSymbols: string[];
  jaccardStockOverlap: number;
  /** Direct + MF look-through stock weight overlap in percentage points (0–100). */
  weightedStockOverlapPct: number;
  sectorCosineSimilarity: number;
  maxBlendedSingleStockPct: number;
  maxBlendedSingleStockSymbol: string | null;
  maxBlendedSectorPct: number;
  maxBlendedSectorName: string | null;
  singleStockCapBreached: boolean;
  singleSectorCapBreached: boolean;
  concentrationWarnings: string[];
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: {
    coreHoldingsCount: number;
    basketConstituentsCount: number;
    satelliteWeightFraction: number;
  };
  formula_applied: string;
  intermediate_steps: Record<string, number | string>;
}

export interface CoreSatelliteBlendInput {
  corePortfolioId: string;
  corePortfolioName: string;
  coreRiskProfile: RiskProfileTier;
  /** Monthly fractional returns (e.g. 0.012 = +1.2% in month). */
  coreMonthlyReturns: number[];
  /** Fallback annualized return % if series < 3 points (e.g. 12.5). */
  coreAnnualReturnPct: number;
  /** Fallback annualized volatility % if series < 3 points (e.g. 11.2). */
  coreAnnualVolatilityPct: number;
  coreHoldings: CoreHoldingExposure[];

  basketSlug: string;
  basketName: string;
  basketRiskProfile: RiskProfileTier;
  /** Monthly fractional returns derived from AlphaBasket equityCurve. */
  basketMonthlyReturns: number[];
  /** Annualized TWRR % (e.g. 18.4). */
  basketAnnualReturnPct: number;
  /** Fallback annualized volatility % if series < 3 points. */
  basketAnnualVolatilityPct?: number;
  basketConstituents: SatelliteBasketConstituentInput[];

  /** Requested satellite weight fraction in [0.05, 0.40]; defaults to risk-calibrated optimal. */
  requestedSatelliteWeight?: number;
  /** Optional annual risk-free rate fraction; defaults to DEFAULT_INDIA_10Y_GSEC_YIELD (0.0715). */
  riskFreeRate?: number;
  /** Optional fixed ISO timestamp for deterministic replay testing. */
  asOfTimestamp?: string;
}

export interface CoreSatelliteBlendEvaluation {
  corePortfolioId: string;
  basketSlug: string;
  basketName: string;
  coreWeightPct: number;
  satelliteWeightPct: number;
  maxAllowedSatelliteWeightPct: number;
  suitabilityAllowed: boolean;
  suitabilityReason: string;
  correlation: ReturnCorrelationResult;
  overlap: HoldingSectorOverlapResult;
  coreMetrics: {
    annualReturnPct: number;
    annualVolatilityPct: number;
    sharpeRatio: number;
  };
  blendedMetrics: {
    annualReturnPct: number;
    annualVolatilityPct: number;
    sharpeRatio: number;
    sharpeLift: number;
    diversificationRatio: number;
    maxDrawdownPct: number;
  };
  avgBasketFinancialHealth: number;
  /** 0–100 deterministic Core-Satellite synergy score. */
  synergyScore: number;
  recommendationTier: "HIGH_SYNERGY_SATELLITE" | "COMPLEMENTARY_FIT" | "CAUTIOUS_OVERLAP" | "UNSUITABLE_OR_REDUNDANT";
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: Record<string, number | string | boolean>;
  formula_applied: string;
  intermediate_steps: Record<string, number | string>;
}

/**
 * Purpose: Round a finite number to N decimal places deterministically.
 * Inputs: value (number), decimals (integer >= 0).
 * Outputs: Rounded number (0 if non-finite).
 * Edge cases: NaN/Infinity return 0.
 */
function roundTo(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Purpose: Normalize sector labels into canonical lowercase keys so holdings
 *          across Model Portfolios and AlphaBaskets align cleanly.
 * Inputs: rawSector (nullable string).
 * Outputs: Normalized sector key string.
 * Edge cases: Empty/null strings map to "diversified_multi_sector".
 */
export function normalizeSectorKey(rawSector?: string | null): string {
  const s = (rawSector ?? "").trim().toLowerCase();
  if (!s) return "diversified_multi_sector";
  if (s.includes("bank") || s.includes("financ") || s.includes("nbfc") || s.includes("insur")) {
    return "banking_financial_services";
  }
  if (s.includes("it") || s.includes("tech") || s.includes("software")) {
    return "information_technology";
  }
  if (s.includes("pharma") || s.includes("health") || s.includes("hospital")) {
    return "healthcare_pharma";
  }
  if (s.includes("fmcg") || s.includes("consumer") || s.includes("retail")) {
    return "consumer_staples_discretionary";
  }
  if (s.includes("infra") || s.includes("capital") || s.includes("power") || s.includes("defence") || s.includes("construct") || s.includes("industr")) {
    return "infra_capex_industrials";
  }
  if (s.includes("auto")) {
    return "automobile_ancillaries";
  }
  if (s.includes("metal") || s.includes("mining") || s.includes("cement") || s.includes("material")) {
    return "metals_materials";
  }
  if (s.includes("oil") || s.includes("gas") || s.includes("energy")) {
    return "energy_utilities";
  }
  if (s.includes("debt") || s.includes("bond") || s.includes("gilt") || s.includes("liquid")) {
    return "fixed_income_debt";
  }
  if (s.includes("gold") || s.includes("silver") || s.includes("commod")) {
    return "precious_metals_commodities";
  }
  return s.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "diversified_multi_sector";
}

/**
 * Purpose: Convert an AlphaBasket equityCurve (base-100 NAV points) into chronological
 *          periodic fractional returns.
 * Inputs: navValues (ordered array of positive NAV numbers).
 * Outputs: Array of periodic fractional returns r_t = (NAV_t / NAV_{t-1}) - 1.
 * Edge cases: Fewer than 2 valid positive points returns [].
 */
export function navCurveToPeriodicReturns(navValues: number[]): number[] {
  const clean = navValues.filter((v) => Number.isFinite(v) && v > 0);
  if (clean.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < clean.length; i++) {
    returns.push(clean[i] / clean[i - 1] - 1);
  }
  return returns;
}

/**
 * Purpose: Assign 1-based fractional mid-ranks for Spearman rank correlation.
 * Inputs: values (numeric array).
 * Outputs: Array of ranks matching input indices.
 * Edge cases: Tied values receive average rank of tied positions; empty array returns [].
 */
function computeMidRanks(values: number[]): number[] {
  if (values.length === 0) return [];
  const indexed = values
    .map((v, idx) => ({ v, idx }))
    .sort((a, b) => (a.v !== b.v ? a.v - b.v : a.idx - b.idx));
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j++;
    }
    const midRank = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = midRank;
    }
    i = j + 1;
  }
  return ranks;
}

/**
 * Purpose: Compute Pearson correlation coefficient between two equal-length arrays.
 * Inputs: x (number[]), y (number[]) of identical length >= 2.
 * Outputs: Clamped correlation in [-1, 1].
 * Edge cases: Zero variance in either series returns 0 (uncorrelated constant series).
 */
function pearson(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  const meanX = x.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const meanY = y.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, cov / denom));
}

/**
 * Purpose: Compute Pearson linear correlation, Spearman rank correlation, annualized
 *          tracking error, and information ratio between a Model Portfolio's periodic
 *          returns and an AlphaBasket's periodic returns.
 * Inputs: coreReturns (number[]), basketReturns (number[]), asOfTimestamp (optional ISO string).
 * Outputs: ReturnCorrelationResult with full GCR explainability metadata.
 * Edge cases: Fewer than 3 common periods safely returns neutral 0.50 correlation with warning metadata.
 */
export function computeReturnSeriesCorrelation(
  coreReturns: number[],
  basketReturns: number[],
  asOfTimestamp?: string,
): ReturnCorrelationResult {
  const ts = asOfTimestamp ?? new Date().toISOString();
  const cleanCore = coreReturns.filter((v) => Number.isFinite(v));
  const cleanBasket = basketReturns.filter((v) => Number.isFinite(v));
  const alignedPeriods = Math.min(cleanCore.length, cleanBasket.length);

  if (alignedPeriods < 3) {
    return {
      pearsonCorrelation: 0.5,
      spearmanRankCorrelation: 0.5,
      annualizedTrackingErrorPct: 0,
      informationRatio: 0,
      alignedPeriods,
      classification: "complementary_satellite",
      engine_version: PORTFOLIO_ALPHA_CORRELATION_VERSION,
      calculation_timestamp: ts,
      inputs_used: {
        coreSeriesLength: cleanCore.length,
        basketSeriesLength: cleanBasket.length,
        alignedPeriods,
      },
      formula_applied:
        "Insufficient overlapping sub-periods (<3); neutral prior rho=0.50 applied",
      intermediate_steps: {
        fallbackApplied: 1,
      },
    };
  }

  // Align most recent `alignedPeriods` observations
  const cSlice = cleanCore.slice(-alignedPeriods);
  const bSlice = cleanBasket.slice(-alignedPeriods);

  const rho = pearson(cSlice, bSlice);
  const rhoSpearman = pearson(computeMidRanks(cSlice), computeMidRanks(bSlice));

  const activeDiffs = bSlice.map((b, idx) => b - cSlice[idx]);
  const meanActive = activeDiffs.reduce((s, v) => s + v, 0) / alignedPeriods;
  const varActive =
    activeDiffs.reduce((s, v) => s + (v - meanActive) ** 2, 0) /
    Math.max(1, alignedPeriods - 1);
  const stdActiveMonthly = Math.sqrt(Math.max(0, varActive));
  const annualizedTrackingError = stdActiveMonthly * Math.sqrt(12);
  const informationRatio =
    stdActiveMonthly > 1e-9 ? (meanActive / stdActiveMonthly) * Math.sqrt(12) : 0;

  let classification: DiversificationClassification;
  if (rho < 0.45) classification = "strong_diversifier";
  else if (rho < 0.75) classification = "complementary_satellite";
  else if (rho < 0.88) classification = "moderate_co_movement";
  else classification = "redundant_high_correlation";

  return {
    pearsonCorrelation: roundTo(rho, 4),
    spearmanRankCorrelation: roundTo(rhoSpearman, 4),
    annualizedTrackingErrorPct: roundTo(annualizedTrackingError * 100, 2),
    informationRatio: roundTo(informationRatio, 3),
    alignedPeriods,
    classification,
    engine_version: PORTFOLIO_ALPHA_CORRELATION_VERSION,
    calculation_timestamp: ts,
    inputs_used: {
      coreSeriesLength: cleanCore.length,
      basketSeriesLength: cleanBasket.length,
      alignedPeriods,
    },
    formula_applied:
      "Pearson rho = Cov(R_c, R_b)/(sigma_c * sigma_b); Spearman rho_s = Pearson(rank(R_c), rank(R_b)); TE = std(R_b - R_c)*sqrt(12)",
    intermediate_steps: {
      meanActiveMonthlyPct: roundTo(meanActive * 100, 4),
      monthlyTrackingErrorPct: roundTo(stdActiveMonthly * 100, 4),
    },
  };
}

/**
 * Purpose: Compute direct + MF look-through stock overlap, sector cosine similarity,
 *          and post-blend APRE §5.2 concentration compliance (<=12% single stock, <=40% single sector).
 * Inputs: coreHoldings, basketConstituents, satelliteWeightFraction in [0, 1], asOfTimestamp.
 * Outputs: HoldingSectorOverlapResult with exact concentration breach diagnostics.
 * Edge cases: Empty core or basket returns 0 overlap and false breach flags.
 */
export function computeHoldingAndSectorOverlap(
  coreHoldings: CoreHoldingExposure[],
  basketConstituents: SatelliteBasketConstituentInput[],
  satelliteWeightFraction = 0.2,
  asOfTimestamp?: string,
): HoldingSectorOverlapResult {
  const ts = asOfTimestamp ?? new Date().toISOString();
  const satFrac = Math.max(0, Math.min(1, satelliteWeightFraction));
  const coreFrac = 1 - satFrac;

  const coreStockWeights = new Map<string, number>(); // % of core (0-100)
  const coreSectorWeights = new Map<string, number>(); // % of core (0-100)

  const EQUITY_TYPES = new Set([
    "stock",
    "listed_stock",
    "listed_stocks",
    "equity",
  ]);

  for (const h of coreHoldings) {
    const w = Math.max(0, Number(h.weightPct) || 0);
    if (w <= 0) continue;

    const secKey = normalizeSectorKey(h.sector || h.instrumentType);
    coreSectorWeights.set(secKey, (coreSectorWeights.get(secKey) ?? 0) + w);

    const sym = (h.symbol ?? "").trim().toUpperCase();
    const typeLower = (h.instrumentType ?? "").trim().toLowerCase();
    if (sym && EQUITY_TYPES.has(typeLower)) {
      coreStockWeights.set(sym, (coreStockWeights.get(sym) ?? 0) + w);
    }

    if (h.lookThroughStocks) {
      for (const [ltSymRaw, ltWeightPct] of Object.entries(h.lookThroughStocks)) {
        const ltSym = ltSymRaw.trim().toUpperCase();
        const ltW = Math.max(0, Number(ltWeightPct) || 0);
        if (ltSym && ltW > 0) {
          const effectivePct = (w * ltW) / 100;
          coreStockWeights.set(ltSym, (coreStockWeights.get(ltSym) ?? 0) + effectivePct);
        }
      }
    }
  }

  const basketStockWeights = new Map<string, number>(); // % of basket (0-100)
  const basketSectorWeights = new Map<string, number>(); // % of basket (0-100)
  const defaultEqW =
    basketConstituents.length > 0 ? 100 / basketConstituents.length : 0;

  for (const c of basketConstituents) {
    const sym = (c.symbol ?? "").trim().toUpperCase();
    if (!sym) continue;
    const w = c.weightPct > 0 ? c.weightPct : defaultEqW;
    basketStockWeights.set(sym, (basketStockWeights.get(sym) ?? 0) + w);
    const secKey = normalizeSectorKey(c.sector);
    basketSectorWeights.set(secKey, (basketSectorWeights.get(secKey) ?? 0) + w);
  }

  // Stock overlap (Jaccard + weighted min overlap)
  const allStocks = new Set<string>([
    ...coreStockWeights.keys(),
    ...basketStockWeights.keys(),
  ]);
  const overlappingSymbols: string[] = [];
  let weightedStockOverlapPct = 0;

  const blendedStockWeights = new Map<string, number>();
  for (const sym of allStocks) {
    const cw = coreStockWeights.get(sym) ?? 0;
    const bw = basketStockWeights.get(sym) ?? 0;
    if (cw > 0 && bw > 0) {
      overlappingSymbols.push(sym);
      weightedStockOverlapPct += Math.min(cw, bw);
    }
    blendedStockWeights.set(sym, coreFrac * cw + satFrac * bw);
  }
  overlappingSymbols.sort();

  const jaccardStockOverlap =
    allStocks.size > 0 ? overlappingSymbols.length / allStocks.size : 0;

  // Sector cosine similarity & post-blend sector concentration
  const allSectors = new Set<string>([
    ...coreSectorWeights.keys(),
    ...basketSectorWeights.keys(),
  ]);
  let dotSec = 0;
  let normCoreSec = 0;
  let normBasketSec = 0;
  const blendedSectorWeights = new Map<string, number>();

  for (const sec of allSectors) {
    const cs = coreSectorWeights.get(sec) ?? 0;
    const bs = basketSectorWeights.get(sec) ?? 0;
    dotSec += cs * bs;
    normCoreSec += cs * cs;
    normBasketSec += bs * bs;
    blendedSectorWeights.set(sec, coreFrac * cs + satFrac * bs);
  }
  const denomSec = Math.sqrt(normCoreSec * normBasketSec);
  const sectorCosineSimilarity =
    denomSec > 1e-9 ? Math.max(0, Math.min(1, dotSec / denomSec)) : 0;

  let maxBlendedSingleStockPct = 0;
  let maxBlendedSingleStockSymbol: string | null = null;
  for (const [sym, bw] of blendedStockWeights.entries()) {
    if (bw > maxBlendedSingleStockPct) {
      maxBlendedSingleStockPct = bw;
      maxBlendedSingleStockSymbol = sym;
    }
  }

  // APRE §5.2 single-sector cap applies to equity/thematic concentration (exclude sovereign/liquid debt sleeve)
  let maxBlendedSectorPct = 0;
  let maxBlendedSectorName: string | null = null;
  for (const [sec, sw] of blendedSectorWeights.entries()) {
    if (sec === "fixed_income_debt" || sec === "diversified_multi_sector") continue;
    if (sw > maxBlendedSectorPct) {
      maxBlendedSectorPct = sw;
      maxBlendedSectorName = sec;
    }
  }

  const singleStockCapBreached = maxBlendedSingleStockPct > APRE_SINGLE_STOCK_CAP_PCT;
  const singleSectorCapBreached = maxBlendedSectorPct > APRE_SINGLE_SECTOR_CAP_PCT;
  const concentrationWarnings: string[] = [];
  if (singleStockCapBreached && maxBlendedSingleStockSymbol) {
    concentrationWarnings.push(
      `Post-blend exposure to ${maxBlendedSingleStockSymbol} reaches ${maxBlendedSingleStockPct.toFixed(2)}%, exceeding APRE §5.2 single-stock cap (${APRE_SINGLE_STOCK_CAP_PCT}%).`,
    );
  }
  if (singleSectorCapBreached && maxBlendedSectorName) {
    concentrationWarnings.push(
      `Post-blend sector exposure in '${maxBlendedSectorName}' reaches ${maxBlendedSectorPct.toFixed(2)}%, exceeding APRE §5.2 single-sector cap (${APRE_SINGLE_SECTOR_CAP_PCT}%).`,
    );
  }

  return {
    overlappingSymbols,
    jaccardStockOverlap: roundTo(jaccardStockOverlap, 4),
    weightedStockOverlapPct: roundTo(weightedStockOverlapPct, 2),
    sectorCosineSimilarity: roundTo(sectorCosineSimilarity, 4),
    maxBlendedSingleStockPct: roundTo(maxBlendedSingleStockPct, 2),
    maxBlendedSingleStockSymbol,
    maxBlendedSectorPct: roundTo(maxBlendedSectorPct, 2),
    maxBlendedSectorName,
    singleStockCapBreached,
    singleSectorCapBreached,
    concentrationWarnings,
    engine_version: PORTFOLIO_ALPHA_CORRELATION_VERSION,
    calculation_timestamp: ts,
    inputs_used: {
      coreHoldingsCount: coreHoldings.length,
      basketConstituentsCount: basketConstituents.length,
      satelliteWeightFraction: roundTo(satFrac, 4),
    },
    formula_applied:
      "Jaccard = |S_c cap S_b|/|S_c cup S_b|; WeightedOverlap = sum_i min(w_c,i, w_b,i); SectorCosine = (s_c . s_b)/(||s_c||*||s_b||); Blended_i = (1-lambda)*w_c,i + lambda*w_b,i",
    intermediate_steps: {
      distinctCoreStocks: coreStockWeights.size,
      distinctBasketStocks: basketStockWeights.size,
      overlappingStockCount: overlappingSymbols.length,
    },
  };
}

/**
 * Purpose: Determine maximum SEBI IA Reg 16/17 compliant Satellite AlphaBasket weight
 *          given client/core portfolio risk profile and satellite strategy risk tier.
 * Inputs: coreRiskProfile (RiskProfileTier), basketRiskProfile (RiskProfileTier).
 * Outputs: Max satellite fraction in [0, 0.35].
 * Edge cases: Conservative core paired with aggressive satellite is capped at 0% (unsuitable).
 */
export function getMaxAllowedSatelliteFraction(
  coreRiskProfile: RiskProfileTier,
  basketRiskProfile: RiskProfileTier,
): number {
  if (coreRiskProfile === "conservative") {
    if (basketRiskProfile === "aggressive") return 0.0;
    return 0.10; // Max 10% moderate/quality satellite for conservative mandate
  }
  if (coreRiskProfile === "moderate") {
    if (basketRiskProfile === "aggressive") return 0.15;
    return 0.25;
  }
  // aggressive core
  return 0.35;
}

/**
 * Purpose: Compute annualized return, annualized volatility, and max drawdown from a
 *          monthly fractional return series.
 * Inputs: monthlyReturns (number[]).
 * Outputs: { annualReturnPct, annualVolPct, maxDrawdownPct } or null when < 3 points.
 * Edge cases: Handles severe negative months safely without NaN.
 */
function summarizeMonthlySeries(
  monthlyReturns: number[],
): { annualReturnPct: number; annualVolPct: number; maxDrawdownPct: number } | null {
  const clean = monthlyReturns.filter((v) => Number.isFinite(v));
  if (clean.length < 3) return null;
  let wealth = 1.0;
  let peak = 1.0;
  let maxDd = 0;
  for (const r of clean) {
    wealth *= Math.max(0.01, 1 + r);
    if (wealth > peak) peak = wealth;
    const dd = (peak - wealth) / peak;
    if (dd > maxDd) maxDd = dd;
  }
  const annualReturn = Math.pow(wealth, 12 / clean.length) - 1;
  const meanM = clean.reduce((s, v) => s + v, 0) / clean.length;
  const varM =
    clean.reduce((s, v) => s + (v - meanM) ** 2, 0) / Math.max(1, clean.length - 1);
  const annualVol = Math.sqrt(Math.max(0, varM)) * Math.sqrt(12);
  return {
    annualReturnPct: annualReturn * 100,
    annualVolPct: annualVol * 100,
    maxDrawdownPct: maxDd * 100,
  };
}

/**
 * Purpose: Evaluate blending a Core Model Portfolio with a Satellite Bharat AlphaBasket,
 *          producing correlation, look-through overlap, Markowitz two-sleeve volatility/Sharpe
 *          lift, SEBI suitability gating, and a 0–100 composite synergy score.
 * Inputs: CoreSatelliteBlendInput.
 * Outputs: CoreSatelliteBlendEvaluation with complete explainability envelope.
 * Edge cases: Gracefully handles sparse return histories using analytical two-asset covariance
 *             and blocks unsuitable conservative/aggressive mismatches.
 */
export function evaluateCoreSatelliteBlend(
  input: CoreSatelliteBlendInput,
): CoreSatelliteBlendEvaluation {
  const ts = input.asOfTimestamp ?? new Date().toISOString();
  const rf = input.riskFreeRate ?? DEFAULT_INDIA_10Y_GSEC_YIELD;
  const rfPct = rf * 100;

  const maxAllowedFrac = getMaxAllowedSatelliteFraction(
    input.coreRiskProfile,
    input.basketRiskProfile,
  );
  const defaultRecommendedFrac =
    maxAllowedFrac === 0
      ? 0
      : input.coreRiskProfile === "conservative"
        ? 0.10
        : input.coreRiskProfile === "moderate"
          ? Math.min(0.20, maxAllowedFrac)
          : 0.25;

  const rawRequestedFrac =
    input.requestedSatelliteWeight !== undefined
      ? Math.max(0, Math.min(0.45, input.requestedSatelliteWeight))
      : defaultRecommendedFrac;

  const suitabilityAllowed =
    maxAllowedFrac > 0 && rawRequestedFrac <= maxAllowedFrac + 1e-6;
  const effectiveSatFrac = suitabilityAllowed
    ? rawRequestedFrac
    : Math.min(rawRequestedFrac, maxAllowedFrac);
  const effectiveCoreFrac = 1 - effectiveSatFrac;

  const correlation = computeReturnSeriesCorrelation(
    input.coreMonthlyReturns,
    input.basketMonthlyReturns,
    ts,
  );
  const overlap = computeHoldingAndSectorOverlap(
    input.coreHoldings,
    input.basketConstituents,
    effectiveSatFrac > 0 ? effectiveSatFrac : 0.15,
    ts,
  );

  const coreSeriesStats = summarizeMonthlySeries(input.coreMonthlyReturns);
  const basketSeriesStats = summarizeMonthlySeries(input.basketMonthlyReturns);

  const coreRetPct =
    Number.isFinite(input.coreAnnualReturnPct) && input.coreAnnualReturnPct !== 0
      ? input.coreAnnualReturnPct
      : (coreSeriesStats?.annualReturnPct ?? 11.5);
  const coreVolPct = Math.max(
    1.5,
    Number.isFinite(input.coreAnnualVolatilityPct) && input.coreAnnualVolatilityPct > 0
      ? input.coreAnnualVolatilityPct
      : (coreSeriesStats?.annualVolPct ?? 12.0),
  );
  const coreSharpe = (coreRetPct - rfPct) / coreVolPct;

  const basketRetPct =
    Number.isFinite(input.basketAnnualReturnPct) && input.basketAnnualReturnPct !== 0
      ? input.basketAnnualReturnPct
      : (basketSeriesStats?.annualReturnPct ?? 15.0);
  const basketVolPct = Math.max(
    4.0,
    input.basketAnnualVolatilityPct && input.basketAnnualVolatilityPct > 0
      ? input.basketAnnualVolatilityPct
      : basketSeriesStats?.annualVolPct && basketSeriesStats.annualVolPct > 0
        ? basketSeriesStats.annualVolPct
        : input.basketRiskProfile === "aggressive"
          ? 20.5
          : 15.5,
  );

  // Markowitz exact two-sleeve variance: sigma_p^2 = w_c^2*sigma_c^2 + w_b^2*sigma_b^2 + 2*w_c*w_b*rho*sigma_c*sigma_b
  const rho = correlation.pearsonCorrelation;
  const blendedRetPct =
    effectiveCoreFrac * coreRetPct + effectiveSatFrac * basketRetPct;
  const blendedVarPct2 =
    effectiveCoreFrac ** 2 * coreVolPct ** 2 +
    effectiveSatFrac ** 2 * basketVolPct ** 2 +
    2 * effectiveCoreFrac * effectiveSatFrac * rho * coreVolPct * basketVolPct;
  const blendedVolPct = Math.max(1.0, Math.sqrt(Math.max(0, blendedVarPct2)));
  const blendedSharpe = (blendedRetPct - rfPct) / blendedVolPct;
  const sharpeLift = blendedSharpe - coreSharpe;

  const weightedLinearVol =
    effectiveCoreFrac * coreVolPct + effectiveSatFrac * basketVolPct;
  const diversificationRatio =
    blendedVolPct > 0 ? weightedLinearVol / blendedVolPct : 1.0;

  // Compute empirical blended max drawdown if >= 6 aligned periods exist
  let blendedMaxDrawdownPct = effectiveCoreFrac * (coreSeriesStats?.maxDrawdownPct ?? coreVolPct * 0.85) +
    effectiveSatFrac * (basketSeriesStats?.maxDrawdownPct ?? basketVolPct * 0.95);
  if (correlation.alignedPeriods >= 6) {
    const n = correlation.alignedPeriods;
    const cSlice = input.coreMonthlyReturns.slice(-n);
    const bSlice = input.basketMonthlyReturns.slice(-n);
    const blendedMonthly = cSlice.map(
      (cr, idx) => effectiveCoreFrac * cr + effectiveSatFrac * bSlice[idx],
    );
    const emp = summarizeMonthlySeries(blendedMonthly);
    if (emp) blendedMaxDrawdownPct = emp.maxDrawdownPct;
  }

  const healthScores = input.basketConstituents
    .map((c) => c.financialHealthScore)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avgBasketFinancialHealth =
    healthScores.length > 0
      ? healthScores.reduce((s, v) => s + v, 0) / healthScores.length
      : 3.4;

  // Composite Synergy Score [0, 100]
  let rawSynergy = 50;
  // 1. Diversification benefit from low correlation (-18 to +20 pts)
  rawSynergy += (0.75 - rho) * 32;
  // 2. Risk-adjusted Sharpe lift (-15 to +22 pts)
  rawSynergy += Math.max(-15, Math.min(22, sharpeLift * 75));
  // 3. Low direct/look-through stock overlap bonus (-15 to +10 pts)
  rawSynergy += Math.max(-15, 10 - overlap.weightedStockOverlapPct * 0.6);
  // 4. Fundamental 5-Pillar Health of Satellite Basket (0 to +12 pts)
  rawSynergy += Math.max(0, (avgBasketFinancialHealth - 2.5) * 6);
  // 5. Penalties for APRE concentration breaches & SEBI suitability block
  if (overlap.singleStockCapBreached) rawSynergy -= 15;
  if (overlap.singleSectorCapBreached) rawSynergy -= 18;
  if (!suitabilityAllowed) rawSynergy = Math.min(rawSynergy, 28);

  const synergyScore = roundTo(Math.max(0, Math.min(100, rawSynergy)), 1);

  let suitabilityReason: string;
  if (maxAllowedFrac === 0) {
    suitabilityReason = `SEBI IA Reg 16/17 Suitability Block: '${input.basketName}' (${input.basketRiskProfile}) cannot be paired with a '${input.coreRiskProfile}' Core Model Portfolio.`;
  } else if (!suitabilityAllowed) {
    suitabilityReason = `Requested satellite weight ${(rawRequestedFrac * 100).toFixed(1)}% exceeds SEBI suitability cap of ${(maxAllowedFrac * 100).toFixed(1)}% for '${input.coreRiskProfile}' core paired with '${input.basketRiskProfile}' satellite; clamped for stress simulation.`;
  } else {
    suitabilityReason = `Compliant Core-Satellite allocation (${(effectiveCoreFrac * 100).toFixed(0)}% Core / ${(effectiveSatFrac * 100).toFixed(0)}% Satellite within ${(maxAllowedFrac * 100).toFixed(0)}% SEBI cap).`;
  }

  let recommendationTier: CoreSatelliteBlendEvaluation["recommendationTier"];
  if (!suitabilityAllowed || correlation.classification === "redundant_high_correlation") {
    recommendationTier = "UNSUITABLE_OR_REDUNDANT";
  } else if (
    synergyScore >= 72 &&
    !overlap.singleStockCapBreached &&
    !overlap.singleSectorCapBreached
  ) {
    recommendationTier = "HIGH_SYNERGY_SATELLITE";
  } else if (synergyScore >= 52) {
    recommendationTier = "COMPLEMENTARY_FIT";
  } else {
    recommendationTier = "CAUTIOUS_OVERLAP";
  }

  return {
    corePortfolioId: input.corePortfolioId,
    basketSlug: input.basketSlug,
    basketName: input.basketName,
    coreWeightPct: roundTo(effectiveCoreFrac * 100, 2),
    satelliteWeightPct: roundTo(effectiveSatFrac * 100, 2),
    maxAllowedSatelliteWeightPct: roundTo(maxAllowedFrac * 100, 2),
    suitabilityAllowed,
    suitabilityReason,
    correlation,
    overlap,
    coreMetrics: {
      annualReturnPct: roundTo(coreRetPct, 2),
      annualVolatilityPct: roundTo(coreVolPct, 2),
      sharpeRatio: roundTo(coreSharpe, 3),
    },
    blendedMetrics: {
      annualReturnPct: roundTo(blendedRetPct, 2),
      annualVolatilityPct: roundTo(blendedVolPct, 2),
      sharpeRatio: roundTo(blendedSharpe, 3),
      sharpeLift: roundTo(sharpeLift, 3),
      diversificationRatio: roundTo(diversificationRatio, 3),
      maxDrawdownPct: roundTo(blendedMaxDrawdownPct, 2),
    },
    avgBasketFinancialHealth: roundTo(avgBasketFinancialHealth, 2),
    synergyScore,
    recommendationTier,
    engine_version: PORTFOLIO_ALPHA_CORRELATION_VERSION,
    calculation_timestamp: ts,
    inputs_used: {
      corePortfolioId: input.corePortfolioId,
      basketSlug: input.basketSlug,
      coreRiskProfile: input.coreRiskProfile,
      basketRiskProfile: input.basketRiskProfile,
      riskFreeRatePct: roundTo(rfPct, 2),
      effectiveSatelliteWeightPct: roundTo(effectiveSatFrac * 100, 2),
    },
    formula_applied:
      "R_blend = (1-lambda)*R_c + lambda*R_b; sigma_blend = sqrt((1-lambda)^2*sigma_c^2 + lambda^2*sigma_b^2 + 2*(1-lambda)*lambda*rho*sigma_c*sigma_b); Sharpe = (R - Rf_7.15%)/sigma",
    intermediate_steps: {
      basketAnnualReturnPct: roundTo(basketRetPct, 2),
      basketAnnualVolatilityPct: roundTo(basketVolPct, 2),
      weightedLinearVolPct: roundTo(weightedLinearVol, 2),
      rawSynergyPreClamp: roundTo(rawSynergy, 2),
    },
  };
}
