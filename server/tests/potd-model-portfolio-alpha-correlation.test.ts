/**
 * Unit tests: Core-Satellite correlation math, sovereign 2Y/10Y SSOT, and anti-churn building blocks.
 * Pure /core + config modules only — no DB, Redis, or network.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  computeHoldingAndSectorOverlap,
  computeReturnSeriesCorrelation,
  evaluateCoreSatelliteBlend,
  getMaxAllowedSatelliteFraction,
  navCurveToPeriodicReturns,
  normalizeSectorKey,
} from "../core/finance/portfolio-alpha-basket-correlation";
import {
  clearHydratedIndia10YGSecYieldCache,
  DEFAULT_INDIA_10Y_GSEC_YIELD,
  DEFAULT_INDIA_2Y_GSEC_YIELD,
  getLiveIndia10YGSecYieldSync,
  getLiveIndia10YMinus2YSpreadBpsSync,
  getLiveIndia2YGSecYieldPctSync,
  setHydratedIndia10YGSecYield,
  setHydratedIndia2YGSecYield,
} from "../config/market-assumptions";

const FIXED_TS = "2026-12-06T00:00:00.000Z";

describe("Return series correlation", () => {
  it("returns rho = 1 for identical series and ~-1 for mirrored series", () => {
    const a = [0.01, -0.02, 0.03, 0.015, -0.005, 0.02];
    const same = computeReturnSeriesCorrelation(a, a, FIXED_TS);
    expect(same.pearsonCorrelation).toBeCloseTo(1, 4);
    expect(same.spearmanRankCorrelation).toBeCloseTo(1, 4);
    expect(same.classification).toBe("redundant_high_correlation");

    const mirrored = computeReturnSeriesCorrelation(a, a.map((v) => -v), FIXED_TS);
    expect(mirrored.pearsonCorrelation).toBeCloseTo(-1, 4);
    expect(mirrored.classification).toBe("strong_diversifier");
  });

  it("is deterministic and falls back to neutral prior on short series", () => {
    const x = computeReturnSeriesCorrelation([0.01, 0.02], [0.03, 0.01], FIXED_TS);
    expect(x.pearsonCorrelation).toBe(0.5);
    const a = [0.01, 0.02, -0.01, 0.03];
    const b = [0.02, 0.01, -0.02, 0.01];
    expect(computeReturnSeriesCorrelation(a, b, FIXED_TS)).toEqual(
      computeReturnSeriesCorrelation(a, b, FIXED_TS),
    );
  });

  it("converts NAV curves to periodic returns", () => {
    expect(navCurveToPeriodicReturns([100, 110, 99])).toEqual([
      expect.closeTo(0.1, 8),
      expect.closeTo(-0.1, 8),
    ]);
    expect(navCurveToPeriodicReturns([100])).toEqual([]);
  });
});

describe("Holding & sector overlap with APRE caps", () => {
  const basket = Array.from({ length: 15 }, (_, i) => ({
    symbol: `S${i}`,
    sector: i < 10 ? "Banking" : "IT Software",
    weightPct: 100 / 15,
  }));

  it("detects direct and look-through overlap", () => {
    const res = computeHoldingAndSectorOverlap(
      [
        { symbol: "S0", instrumentName: "S0", instrumentType: "stock", sector: "Banking", weightPct: 10 },
        {
          instrumentName: "Fund",
          instrumentType: "mutual_fund",
          sector: "Equity",
          weightPct: 50,
          lookThroughStocks: { S1: 10 },
        },
      ],
      basket,
      0.2,
      FIXED_TS,
    );
    expect(res.overlappingSymbols).toEqual(["S0", "S1"]);
    expect(res.jaccardStockOverlap).toBeGreaterThan(0);
  });

  it("flags single-sector concentration breach (> 40%)", () => {
    const res = computeHoldingAndSectorOverlap(
      [{ instrumentName: "Bank ETF", instrumentType: "etf", sector: "Banking", weightPct: 80 }],
      basket,
      0.3,
      FIXED_TS,
    );
    expect(res.maxBlendedSectorName).toBe("banking_financial_services");
    expect(res.singleSectorCapBreached).toBe(true);
    expect(res.concentrationWarnings.length).toBeGreaterThan(0);
  });

  it("normalizes sector labels", () => {
    expect(normalizeSectorKey("Private Bank")).toBe("banking_financial_services");
    expect(normalizeSectorKey(null)).toBe("diversified_multi_sector");
  });
});

describe("Core-Satellite blend evaluation", () => {
  const core = [0.008, 0.006, -0.004, 0.007, 0.005, 0.009, -0.002, 0.006];
  const basketLow = [0.03, -0.02, 0.025, -0.01, 0.02, -0.015, 0.03, -0.005];

  const base = {
    corePortfolioId: "core-1",
    corePortfolioName: "Core",
    coreRiskProfile: "moderate" as const,
    coreMonthlyReturns: core,
    coreAnnualReturnPct: 10,
    coreAnnualVolatilityPct: 8,
    coreHoldings: [],
    basketSlug: "bharat-quality-compounders",
    basketName: "Quality",
    basketRiskProfile: "moderate" as const,
    basketMonthlyReturns: basketLow,
    basketAnnualReturnPct: 18,
    basketAnnualVolatilityPct: 16,
    basketConstituents: [
      { symbol: "AAA", sector: "FMCG", weightPct: 50, financialHealthScore: 4.2 },
      { symbol: "BBB", sector: "Pharma", weightPct: 50, financialHealthScore: 4.0 },
    ],
    asOfTimestamp: FIXED_TS,
  };

  it("blocks conservative core + aggressive satellite (SEBI suitability)", () => {
    expect(getMaxAllowedSatelliteFraction("conservative", "aggressive")).toBe(0);
    const res = evaluateCoreSatelliteBlend({
      ...base,
      coreRiskProfile: "conservative",
      basketRiskProfile: "aggressive",
    });
    expect(res.suitabilityAllowed).toBe(false);
    expect(res.recommendationTier).toBe("UNSUITABLE_OR_REDUNDANT");
    expect(res.satelliteWeightPct).toBe(0);
  });

  it("is deterministic and exposes explainability", () => {
    const a = evaluateCoreSatelliteBlend(base);
    const b = evaluateCoreSatelliteBlend(base);
    expect(a).toEqual(b);
    expect(a.engine_version).toBeTruthy();
    expect(a.formula_applied).toContain("Sharpe");
    expect(a.coreWeightPct + a.satelliteWeightPct).toBeCloseTo(100, 2);
    expect(a.synergyScore).toBeGreaterThanOrEqual(0);
    expect(a.synergyScore).toBeLessThanOrEqual(100);
  });

  it("blended volatility is below the weighted-average volatility when rho < 1", () => {
    const res = evaluateCoreSatelliteBlend(base);
    expect(res.blendedMetrics.diversificationRatio).toBeGreaterThanOrEqual(1);
  });
});

describe("Sovereign 2Y / 10Y G-Sec SSOT", () => {
  afterEach(() => clearHydratedIndia10YGSecYieldCache());

  it("falls back to canonical defaults when not hydrated", () => {
    expect(getLiveIndia10YGSecYieldSync()).toBe(DEFAULT_INDIA_10Y_GSEC_YIELD);
    expect(getLiveIndia2YGSecYieldPctSync()).toBeCloseTo(DEFAULT_INDIA_2Y_GSEC_YIELD * 100, 4);
  });

  it("serves hydrated live yields and keeps 10Y-2Y spread arithmetic exact", () => {
    setHydratedIndia10YGSecYield(7.2, "test", true);
    setHydratedIndia2YGSecYield(6.6, "test", true);
    expect(getLiveIndia10YGSecYieldSync()).toBeCloseTo(0.072, 6);
    expect(getLiveIndia10YMinus2YSpreadBpsSync()).toBe(60);
  });

  it("rejects implausible bad ticks", () => {
    setHydratedIndia10YGSecYield(0.5, "bad", true);
    setHydratedIndia10YGSecYield(40, "bad", true);
    expect(getLiveIndia10YGSecYieldSync()).toBe(DEFAULT_INDIA_10Y_GSEC_YIELD);
  });
});
