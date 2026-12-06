import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    execute: vi.fn(),
  },
}));

vi.mock("../storage", () => ({
  storage: {
    searchMutualFunds: vi.fn().mockResolvedValue([]),
    getPortfoliosByUserId: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../utils/redis-client", () => ({
  getSharedRedis: vi.fn().mockResolvedValue(null),
}));

import {
  classifySectorBucket,
  computeFinancialHealthAndFairValue,
  FIN_HEALTH_CORE_VERSION,
} from "../core/finance/financial-health-and-fair-value";
import { FEATURE_KEYS } from "../services/ai-ml-scoring-engine";
import {
  alphaStrategyBasketsService,
  BHARAT_ALPHA_STRATEGIES,
} from "../services/alpha-strategy-baskets-service";
import { compileNaturalLanguageToScreenerSpec } from "../services/screener/nl-screener-compiler";
import { computeDeterministicChartIndicators } from "../services/chart-vision-analysis-service";
import { extractCandidateTickers } from "../services/research-copilot-service";
import { functionRegistry } from "../chat-function-registry";
import { telemetryBus } from "../services/engine-telemetry-bus";

describe("5-Pillar Financial Health & 6-Model Sector-Aware Fair Value Core", () => {
  it("produces 100% deterministic outputs with full GCR explainability metadata", () => {
    const ts = "2026-12-06T00:00:00.000Z";
    const sample = {
      symbol: "TCS",
      sector: "Information Technology",
      currentPrice: 3800,
      peRatio: 26,
      pbRatio: 11,
      roePct: 44,
      rocePct: 52,
      operatingMarginPct: 25,
      netProfitMarginPct: 19,
      piotroskiFScore: 8,
      operatingCashFlow: 46000,
      freeCashFlow: 42000,
      netIncome: 44000,
      marketCap: 1380000,
      debtToEquity: 0.08,
      revenueGrowthYoYPct: 9.5,
      earningsGrowthYoYPct: 11.2,
      dividendYieldPct: 1.6,
      existingDcfPerShare: 4250,
      existingRelativePerShare: 4100,
      existingGrahamPerShare: 3950,
      return1YPct: 16,
      rsi14: 58,
      aboveSma200: true,
    };

    const run1 = computeFinancialHealthAndFairValue(sample, ts);
    const run2 = computeFinancialHealthAndFairValue(sample, ts);

    expect(run1).toEqual(run2);
    expect(run1.engine_version).toBe(FIN_HEALTH_CORE_VERSION);
    expect(run1.calculation_timestamp).toBe(ts);
    expect(run1.isBfsiSector).toBe(false);
    expect(run1.overallScore1To5).toBeGreaterThanOrEqual(3.8);
    expect(run1.fairValue.compositeFairValue).toBeGreaterThan(3500);
    expect(run1.fairValue.models.some((m) => m.model === "dcf")).toBe(true);
    expect(run1.fairValue.models.some((m) => m.model === "ddm_gordon_two_stage")).toBe(true);
    expect(run1.explainability.formula_applied).toContain("Score_1_to_5");
  });

  it("routes BFSI stocks to Excess-Return and Justified-P/B models instead of industrial DCF", () => {
    const bucket = classifySectorBucket("Banking & Financial Services", "Private Sector Bank");
    expect(bucket.isBfsi).toBe(true);

    const bankEval = computeFinancialHealthAndFairValue(
      {
        symbol: "HDFCBANK",
        sector: "Banking",
        currentPrice: 1700,
        peRatio: 16.5,
        pbRatio: 2.4,
        roePct: 16.8,
        roaPct: 1.9,
        bookValuePerShareRaw: 710,
        dividendYieldPct: 1.15,
        revenueGrowthYoYPct: 14,
        earningsGrowthYoYPct: 15,
      },
      "2026-12-06T00:00:00.000Z",
    );

    expect(bankEval.isBfsiSector).toBe(true);
    const modelNames = bankEval.fairValue.models.map((m) => m.model);
    expect(modelNames).toContain("bfsi_excess_return");
    expect(modelNames).toContain("bfsi_justified_pb");
    expect(modelNames).not.toContain("dcf");
    expect(bankEval.fairValue.compositeFairValue).toBeGreaterThan(1000);
  });
});

describe("54-Feature ML Scorer & Bharat AlphaBaskets", () => {
  it("expands ML feature vector to >= 50 institutional features", () => {
    expect(FEATURE_KEYS.length).toBeGreaterThanOrEqual(50);
    expect(FEATURE_KEYS).toContain("financialHealthScore");
    expect(FEATURE_KEYS).toContain("fairValueUpsidePct");
    expect(FEATURE_KEYS).toContain("vcpScore");
  });

  it("defines 6 monthly Bharat Alpha Strategies and ranks candidates deterministically", () => {
    expect(BHARAT_ALPHA_STRATEGIES).toHaveLength(6);
    const bargainsDef = BHARAT_ALPHA_STRATEGIES.find((s) => s.slug === "bharat-bargains")!;
    expect(bargainsDef).toBeDefined();

    const mockUniverse = [
      {
        symbol: "INFRA1",
        isin: "INE000A01011",
        companyName: "Bharat Infra Corp",
        sector: "Infrastructure",
        industry: "Engineering",
        marketCapCategory: "Mid Cap" as const,
        marketCapCr: 18000,
        currentPrice: 420,
        peRatio: 13.5,
        pbRatio: 1.9,
        roePct: 21,
        rocePct: 24,
        debtToEquity: 0.2,
        operatingMarginPct: 18,
        netProfitMarginPct: 12,
        revenueGrowthPct: 22,
        earningsGrowthPct: 28,
        dividendYieldPct: 1.4,
        eps: 31,
        bookValue: 220,
        operatingCashFlow: 1400,
        freeCashFlow: 950,
        netIncome: 1100,
        return1MPct: 4.5,
        return3MPct: 11,
        return6MPct: 19,
        return1YPct: 34,
        returnVsNifty1YPct: 18,
      },
      {
        symbol: "EXPENSIVE1",
        isin: "INE000A01029",
        companyName: "Rich Multiple Ltd",
        sector: "Consumer",
        industry: "Retail",
        marketCapCategory: "Large Cap" as const,
        marketCapCr: 95000,
        currentPrice: 1800,
        peRatio: 88,
        pbRatio: 19,
        roePct: 9,
        rocePct: 10,
        debtToEquity: 1.4,
        operatingMarginPct: 7,
        netProfitMarginPct: 3.5,
        revenueGrowthPct: 4,
        earningsGrowthPct: 2,
        dividendYieldPct: 0.2,
        eps: 20.4,
        bookValue: 95,
        operatingCashFlow: 200,
        freeCashFlow: -50,
        netIncome: 600,
        return1MPct: -3,
        return3MPct: -6,
        return6MPct: -4,
        return1YPct: -8,
        returnVsNifty1YPct: -20,
      },
    ];

    const ranked = alphaStrategyBasketsService.rankCandidatesForStrategy(
      bargainsDef,
      mockUniverse,
      "2026-12-01",
    );

    expect(ranked[0].symbol).toBe("INFRA1");
    expect(ranked[0].mlCompositeScore).toBeGreaterThan(ranked[1].mlCompositeScore);
    expect(ranked[0].weightPct).toBeCloseTo(6.67, 2);
    expect(ranked[0].rationale).toContain("5-Pillar Health");
  });
});

describe("Natural-Language Screener, Chart Vision Indicators & Research Copilot Tools", () => {
  it("compiles plain-English stock queries into deterministic Screener DSL clauses", () => {
    const spec = compileNaturalLanguageToScreenerSpec(
      "Find debt-free mid-cap IT or defence stocks with ROE > 18% and PE below 28",
      "2026-12-06T00:00:00.000Z",
    );

    expect(spec.marketCapCategory).toBe("Mid Cap");
    expect(spec.sectorFilters).toEqual(expect.arrayContaining(["Technology", "Defence"]));
    expect(spec.compiledDsl).toContain("Debt to equity < 0.1");
    expect(spec.compiledDsl).toContain("ROE > 18%");
    expect(spec.compiledDsl).toContain("Price to Earning < 28");
    expect(spec.clauses.length).toBeGreaterThanOrEqual(4);
  });

  it("computes deterministic SMA, RSI-14, MACD, Bollinger & Support/Resistance on OHLCV bars", () => {
    const bars = Array.from({ length: 60 }, (_, idx) => {
      const base = 1000 + idx * 4;
      return {
        date: `2026-10-${String((idx % 28) + 1).padStart(2, "0")}`,
        open: base - 2,
        high: base + 6,
        low: base - 5,
        close: base,
        volume: 100000 + idx * 500,
      };
    });

    const indicators = computeDeterministicChartIndicators("RELIANCE", bars);
    expect(indicators.latestClose).toBe(1236);
    expect(indicators.sma20).not.toBeNull();
    expect(indicators.sma50).not.toBeNull();
    expect(indicators.rsi14).toBeGreaterThan(70);
    expect(indicators.macdLine).not.toBeNull();
    expect(indicators.supportZone[0]).toBeLessThan(indicators.resistanceZone[1]);
  });

  it("registers >= 20 multi-asset Research Copilot functions and filters stopword tickers", () => {
    const fns = functionRegistry.getFunctions().map((f) => f.name);
    expect(fns.length).toBeGreaterThanOrEqual(20);
    expect(fns).toEqual(
      expect.arrayContaining([
        "searchSecurities",
        "getStockFinancialHealthAndFairValue",
        "comparePeerStocks",
        "runNaturalLanguageStockScreen",
        "summarizeEarningsConcallAndFilings",
        "getBharatAlphaBaskets",
        "createPriceOrValuationAlert",
      ]),
    );

    const tickers = extractCandidateTickers(
      "Compare TCS vs INFY on ROE, PE, and DCF Fair Value",
    );
    expect(tickers).toEqual(["TCS", "INFY"]);
  });

  it("synchronizes new engines with TelemetryBus, Lifecycle Symbol Migration, and Statutory Tax Rules", async () => {
    const registeredIds = new Set(telemetryBus.getAllStatuses().map((s) => s.engineId));
    for (const id of [
      "alpha-strategy-baskets",
      "financial-health-engine",
      "research-copilot-engine",
      "chart-vision-engine",
      "concall-filing-ai",
      "nl-screener-compiler",
    ]) {
      expect(registeredIds.has(id)).toBe(true);
    }

    // Corporate-action symbol canonicalization (SABTNL -> AQYLON, GUJGASLTD -> GUJENERGY)
    const migratedTickers = extractCandidateTickers("Analyze SABTNL vs GUJGASLTD fundamentals");
    expect(migratedTickers).toEqual(["AQYLON", "GUJENERGY"]);

    // Finance Act statutory Section 112A (12.5% above ₹1.25L) & Section 111A (20% STCG)
    const stubUser = { id: "u-test", roles: ["investor"] } as any;
    const ltcg = await functionRegistry.executeFunction(
      "getTaxImplications",
      { assetType: "equity", gainAmount: 325000, holdingPeriod: 400 },
      stubUser,
    );
    expect(ltcg.taxRate).toBe("12.5%");
    expect(ltcg.exemptionApplied).toBe(125000);
    expect(ltcg.taxAmount).toBe(25000); // 12.5% of (325000 - 125000)

    const stcg = await functionRegistry.executeFunction(
      "getTaxImplications",
      { assetType: "equity", gainAmount: 100000, holdingPeriod: 180 },
      stubUser,
    );
    expect(stcg.taxRate).toBe("20%");
    expect(stcg.taxAmount).toBe(20000);
  });
});
