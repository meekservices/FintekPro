/**
 * @file domestic-market-intelligence.test.ts
 * @description Institutional unit, stress, and quant-validation test suite for DMIE v2.0.
 *
 * Validates:
 *   - Engine version identification (DMIE-v2.0.0)
 *   - Strict separation of domestic macro vs micro factors with honest per-feed provenance
 *   - Exact 1-to-1 mathematical equivalence between reported formula and 4-pillar composite score
 *   - Sensitivity to RBI MPC rate hikes (e.g. Dec 4, 2026 +50 bps to 6.00% / CALIBRATED_TIGHTENING)
 *   - True 10-day EMA Zweig Breadth Thrust (rejects single-day false positives, fires on genuine thrust)
 *   - FASP-AI low-confidence downgrade (< 65% threshold triggers human-advisor review escalation)
 *   - Historical regime-vs-forward-return backtest monotonicity & positive score correlation
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  domesticMarketIntelligenceEngine,
  DMIE_VERSION,
  DMIE_CONFIDENCE_THRESHOLD,
  type DomesticMacroFactors,
  type DomesticMicroFactors,
  type HistoricalBacktestObservation,
} from "../services/macro/domestic-market-intelligence-engine";
import { computeZweigBreadthThrust } from "../services/macro/market-breadth-service";
import { indianBondService } from "../services/indian-bond-service";

function makeBullMacro(): DomesticMacroFactors {
  return {
    monetaryPolicy: {
      repoRate: 5.50,
      sdfRate: 5.25,
      msfRate: 5.75,
      policyRateChangeBps: -25,
      stance: "ACCOMMODATIVE",
      systemLiquidityStatus: "Surplus",
      systemicLiquidityCr: 85000,
      trepsOvernightRate: 5.42,
      fbilMiborOvernight: 5.50,
      policyRateSource: "rbi_scrape",
      policyAsOf: "2026-08-08",
    },
    inflation: {
      cpiInflationPct: 4.10,
      coreInflationPct: 3.60,
      rbiTargetBand: "4.00% ± 2.00%",
      realPolicyRatePct: 1.40,
      inflationStance: "WITHIN_TOLERANCE",
    },
    sovereignDebt: {
      gsec10YYield: 6.75,
      real10YYield: 2.65,
      yieldCurveSlope10Y2Y: 65,
      curveStructure: "NORMAL_UPWARD",
    },
    valuationAndRiskPremium: {
      niftyPeRatio: 19.5,
      earningsYieldPct: 5.13,
      equityRiskPremiumPct: -1.62,
      valuationRegime: "FAIR",
    },
    domesticLiquidity: {
      monthlyMfSipInflowCr: 27000,
      diiCashNetCr: 3400,
      diiCashBuyCr: 13200,
      diiCashSellCr: 9800,
      diiCumulative5DayNetCr: 14500,
      diiPosture: "STRONG_ACCUMULATION",
    },
  };
}

function makeBullMicro(): DomesticMicroFactors {
  return {
    marketBreadth: {
      date: "2026-12-04",
      advances: 1680,
      declines: 740,
      unchanged: 100,
      advanceDeclineRatio: 2.27,
      pctAbove50Dma: 72.0,
      pctAbove200Dma: 68.0,
      breadthThrustSignal: true,
      zweigBreadthEma10: 0.64,
      upperCircuitCount: 85,
      lowerCircuitCount: 12,
      week52HighCount: 145,
      week52LowCount: 18,
      breadthRegime: "BROAD_ADVANCE",
      dataSource: "db_live",
      updatedAt: "2026-12-04T10:00:00Z",
    },
    derivativesStructure: {
      niftyPcr: 1.18,
      bankNiftyPcr: 1.05,
      fpiIndexFuturesLongShortRatio: 0.55,
      fiiIndexCallNet: 32000,
      fiiIndexPutNet: -14000,
      shortSqueezeAlert: false,
      derivativesSentiment: "HEALTHY_EXPANSION",
    },
    sectorRotation: {
      topAccumulatedSectors: [
        { sector: "Capital Goods & Defense", dayChangePct: 1.8, relativeStrengthScore: 76, trend: "ACCUMULATION" },
        { sector: "Banking & Financials", dayChangePct: 1.4, relativeStrengthScore: 70, trend: "ACCUMULATION" },
        { sector: "Power & Energy", dayChangePct: 1.1, relativeStrengthScore: 65, trend: "OUTPERFORMING" },
      ],
      topDistributedSectors: [
        { sector: "IT Software", dayChangePct: -0.6, relativeStrengthScore: 38, trend: "DISTRIBUTION" },
      ],
      defensiveVsCyclicalBias: "FAVORING_DOMESTIC_CYCLICALS",
    },
    domesticCommodities: {
      mcxGoldPrice: 76500,
      mcxSilverPrice: 91000,
      mcxCrudeSpotPrice: 5800,
      copperSpotPrice: 840,
      ncdexAgriPulse: "STABLE",
    },
    volatility: {
      indiaVix: 12.4,
      volatilityRegime: "BENIGN_STABILITY",
    },
  };
}

function makeStressMacro(): DomesticMacroFactors {
  return {
    monetaryPolicy: {
      repoRate: 6.50,
      sdfRate: 6.25,
      msfRate: 6.75,
      policyRateChangeBps: 50,
      stance: "CALIBRATED_TIGHTENING",
      systemLiquidityStatus: "Deficit",
      systemicLiquidityCr: -140000,
      trepsOvernightRate: 6.65,
      fbilMiborOvernight: 6.72,
      policyRateSource: "rbi_scrape",
      policyAsOf: "2026-12-04",
    },
    inflation: {
      cpiInflationPct: 6.85,
      coreInflationPct: 5.10,
      rbiTargetBand: "4.00% ± 2.00%",
      realPolicyRatePct: -0.35,
      inflationStance: "BREACH_UPPER_BAND",
    },
    sovereignDebt: {
      gsec10YYield: 7.55,
      real10YYield: 0.70,
      yieldCurveSlope10Y2Y: -12,
      curveStructure: "INVERTED",
    },
    valuationAndRiskPremium: {
      niftyPeRatio: 24.5,
      earningsYieldPct: 4.08,
      equityRiskPremiumPct: -3.47,
      valuationRegime: "STRETCHED",
    },
    domesticLiquidity: {
      monthlyMfSipInflowCr: 15500,
      diiCashNetCr: -900,
      diiCashBuyCr: 7400,
      diiCashSellCr: 8300,
      diiCumulative5DayNetCr: -3800,
      diiPosture: "NEUTRAL_DISTRIBUTION",
    },
  };
}

function makeStressMicro(): DomesticMicroFactors {
  return {
    marketBreadth: {
      date: "2026-12-04",
      advances: 610,
      declines: 1850,
      unchanged: 60,
      advanceDeclineRatio: 0.33,
      pctAbove50Dma: 22.0,
      pctAbove200Dma: 31.0,
      breadthThrustSignal: false,
      zweigBreadthEma10: 0.34,
      upperCircuitCount: 9,
      lowerCircuitCount: 112,
      week52HighCount: 14,
      week52LowCount: 195,
      breadthRegime: "BROAD_DECLINE",
      dataSource: "db_live",
      updatedAt: "2026-12-04T10:00:00Z",
    },
    derivativesStructure: {
      niftyPcr: 0.62,
      bankNiftyPcr: 0.58,
      fpiIndexFuturesLongShortRatio: 0.25,
      shortSqueezeAlert: false,
      derivativesSentiment: "OVERBOUGHT_CORRECTION_RISK",
    },
    sectorRotation: {
      topAccumulatedSectors: [
        { sector: "Healthcare & Pharma", dayChangePct: 0.5, relativeStrengthScore: 60, trend: "OUTPERFORMING" },
        { sector: "FMCG", dayChangePct: 0.3, relativeStrengthScore: 56, trend: "OUTPERFORMING" },
      ],
      topDistributedSectors: [
        { sector: "Banking & Financials", dayChangePct: -2.4, relativeStrengthScore: 22, trend: "DISTRIBUTION" },
      ],
      defensiveVsCyclicalBias: "FAVORING_DEFENSIVES",
    },
    domesticCommodities: {
      mcxGoldPrice: 82500,
      mcxSilverPrice: 97000,
      mcxCrudeSpotPrice: 7100,
      copperSpotPrice: 790,
      ncdexAgriPulse: "FOOD_INFLATION_WATCH",
    },
    volatility: {
      indiaVix: 24.8,
      volatilityRegime: "PANIC_SPIKE",
    },
  };
}

describe("DomesticMarketIntelligenceEngine (DMIE v2.0)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should expose institutional DMIE-v2.0.0 version identifier", () => {
    expect(DMIE_VERSION).toBe("DMIE-v2.0.0");
  });

  it("should evaluate pure domestic macro factors with ERP and valid bounds", async () => {
    const macro = await domesticMarketIntelligenceEngine.evaluateDomesticMacro();

    expect(macro).toBeDefined();
    expect(macro.monetaryPolicy.repoRate).toBeGreaterThanOrEqual(3.0);
    expect(macro.monetaryPolicy.repoRate).toBeLessThanOrEqual(15.0);
    expect(["ACCOMMODATIVE", "NEUTRAL", "WITHDRAWAL_OF_ACCOMMODATION", "CALIBRATED_TIGHTENING"]).toContain(
      macro.monetaryPolicy.stance
    );
    expect(["Surplus", "Deficit", "Neutral"]).toContain(macro.monetaryPolicy.systemLiquidityStatus);
    expect(macro.monetaryPolicy.trepsOvernightRate).toBeGreaterThan(0);

    expect(macro.inflation.cpiInflationPct).toBeGreaterThan(0);
    expect(macro.inflation.coreInflationPct).toBeGreaterThan(0);
    expect(macro.inflation.rbiTargetBand).toBe("4.00% ± 2.00%");
    expect(["WITHIN_TOLERANCE", "ELEVATED_WATCH", "BREACH_UPPER_BAND"]).toContain(macro.inflation.inflationStance);

    expect(macro.sovereignDebt.gsec10YYield).toBeGreaterThan(4.0);
    expect(macro.sovereignDebt.gsec10YYield).toBeLessThan(12.0);
    expect(macro.valuationAndRiskPremium).toBeDefined();
    expect(macro.valuationAndRiskPremium!.niftyPeRatio).toBeGreaterThan(5);
    expect(typeof macro.valuationAndRiskPremium!.equityRiskPremiumPct).toBe("number");

    expect(macro.domesticLiquidity.monthlyMfSipInflowCr).toBeGreaterThanOrEqual(15000);
    expect(["STRONG_ACCUMULATION", "MODERATE_ABSORPTION", "NEUTRAL_DISTRIBUTION"]).toContain(
      macro.domesticLiquidity.diiPosture
    );
  });

  it("should evaluate pure domestic micro factors with cap-weighted sectors and valid bounds", async () => {
    const micro = await domesticMarketIntelligenceEngine.evaluateDomesticMicro();

    expect(micro).toBeDefined();
    expect(micro.marketBreadth.advanceDeclineRatio).toBeGreaterThan(0);
    expect(micro.marketBreadth.pctAbove50Dma).toBeGreaterThanOrEqual(0);
    expect(micro.marketBreadth.pctAbove50Dma).toBeLessThanOrEqual(100);
    expect(["BROAD_ADVANCE", "SELECTIVE_CHOP", "BROAD_DECLINE"]).toContain(micro.marketBreadth.breadthRegime);

    expect(micro.derivativesStructure.niftyPcr).toBeGreaterThan(0);
    expect(micro.derivativesStructure.fpiIndexFuturesLongShortRatio).toBeGreaterThan(0);
    expect(Array.isArray(micro.sectorRotation.topAccumulatedSectors)).toBe(true);
    expect(["FAVORING_DOMESTIC_CYCLICALS", "FAVORING_DEFENSIVES", "BALANCED"]).toContain(
      micro.sectorRotation.defensiveVsCyclicalBias
    );
    expect(micro.volatility.indiaVix).toBeGreaterThan(5);
  });

  it("computes exact 1-to-1 weighted 4-pillar score matching formula_applied", () => {
    const bull = domesticMarketIntelligenceEngine.computeDomesticComposite(makeBullMacro(), makeBullMicro());
    const pb = bull.pillarBreakdown;

    const recomputed = Math.round(
      0.35 * pb.macroHealthScore +
        0.35 * pb.marketBreadthScore +
        0.15 * pb.domesticSipBufferScore +
        0.15 * pb.derivativesHealthScore
    );

    expect(bull.domesticScore).toBe(recomputed);
    expect(bull.domesticScore).toBeGreaterThanOrEqual(72);
    expect(bull.domesticRegime).toBe("DOMESTIC_BULL_EXPANSION");

    const stress = domesticMarketIntelligenceEngine.computeDomesticComposite(makeStressMacro(), makeStressMicro());
    const spb = stress.pillarBreakdown;
    const recomputedStress = Math.round(
      0.35 * spb.macroHealthScore +
        0.35 * spb.marketBreadthScore +
        0.15 * spb.domesticSipBufferScore +
        0.15 * spb.derivativesHealthScore
    );

    expect(stress.domesticScore).toBe(recomputedStress);
    expect(stress.domesticScore).toBeLessThan(45);
    expect(stress.domesticRegime).toBe("DOMESTIC_LIQUIDITY_STRESS");
  });

  it("penalizes macroHealthScore when RBI executes a hawkish +50 bps hike to CALIBRATED_TIGHTENING", () => {
    const neutralMacro = makeBullMacro();
    neutralMacro.monetaryPolicy.stance = "NEUTRAL";
    neutralMacro.monetaryPolicy.policyRateChangeBps = 0;

    const hawkishMacro = makeBullMacro();
    hawkishMacro.monetaryPolicy.repoRate = 6.00;
    hawkishMacro.monetaryPolicy.stance = "CALIBRATED_TIGHTENING";
    hawkishMacro.monetaryPolicy.policyRateChangeBps = 50;
    hawkishMacro.inflation.cpiInflationPct = 6.09;
    hawkishMacro.inflation.realPolicyRatePct = -0.09;

    const micro = makeBullMicro();
    const neutralRes = domesticMarketIntelligenceEngine.computeDomesticComposite(neutralMacro, micro);
    const hawkishRes = domesticMarketIntelligenceEngine.computeDomesticComposite(hawkishMacro, micro);

    expect(hawkishRes.pillarBreakdown.macroHealthScore).toBeLessThan(
      neutralRes.pillarBreakdown.macroHealthScore - 15
    );
    expect(hawkishRes.domesticScore).toBeLessThan(neutralRes.domesticScore);
    expect(hawkishRes.keyVulnerabilities.some((v) => v.includes("CALIBRATED_TIGHTENING"))).toBe(true);
    expect(hawkishRes.keyVulnerabilities.some((v) => v.includes("6.09%"))).toBe(true);
  });

  it("enforces FASP-AI mandatory confidence downgrade to human advisor when feeds are degraded", () => {
    const degraded = domesticMarketIntelligenceEngine.computeDomesticComposite(makeBullMacro(), makeBullMicro(), {
      degradedMode: true,
      confidenceScore: 48,
    });

    expect(degraded.recommendedDomesticAction).toContain("Advisory downgraded");
    expect(degraded.recommendedDomesticAction).toContain("SEBI-registered Investment Adviser");
    expect(degraded.keyVulnerabilities.some((v) => v.includes("Degraded live feed coverage"))).toBe(true);
  });

  it("computes true 10-day EMA Zweig Breadth Thrust (no single-day false positives)", () => {
    // 1-day strong rally alone must NOT trigger ZBT
    const oneDay = computeZweigBreadthThrust([{ advances: 1800, declines: 400 }]);
    expect(oneDay.triggered).toBe(false);

    // Genuine oversold trough (< 0.40 EMA10) followed by rapid 8-day surge (> 0.615 EMA10) MUST trigger ZBT
    const thrustSeries = [
      { advances: 300, declines: 1700 },
      { advances: 320, declines: 1680 },
      { advances: 350, declines: 1650 },
      { advances: 340, declines: 1660 },
      { advances: 310, declines: 1690 },
      { advances: 1850, declines: 150 },
      { advances: 1860, declines: 140 },
      { advances: 1840, declines: 160 },
      { advances: 1820, declines: 180 },
      { advances: 1830, declines: 170 },
      { advances: 1800, declines: 200 },
    ];
    const genuineThrust = computeZweigBreadthThrust(thrustSeries);
    expect(genuineThrust.minRecentEma10).toBeLessThan(0.40);
    expect(genuineThrust.latestEma10).toBeGreaterThan(0.615);
    expect(genuineThrust.triggered).toBe(true);
  });

  it("propagates live RBI policy rate changes (Dec 4, 2026 hike to 6.00% / CALIBRATED_TIGHTENING) dynamically", async () => {
    vi.spyOn(indianBondService, "getRBIPolicyRates").mockResolvedValueOnce({
      repoRate: 6.00,
      sdfRate: 5.75,
      reversRepoRate: 3.35,
      crr: 3.00,
      slr: 18.00,
      msfRate: 6.25,
      bankRate: 6.25,
      stance: "CALIBRATED_TIGHTENING",
      asOf: "2026-12-04",
      source: "rbi_scrape",
    });

    const ledger: any[] = [];
    const macro = await domesticMarketIntelligenceEngine.evaluateDomesticMacro(ledger, true);

    expect(macro.monetaryPolicy.repoRate).toBe(6.00);
    expect(macro.monetaryPolicy.sdfRate).toBe(5.75);
    expect(macro.monetaryPolicy.msfRate).toBe(6.25);
    expect(macro.monetaryPolicy.stance).toBe("CALIBRATED_TIGHTENING");
    expect(macro.monetaryPolicy.policyRateSource).toBe("rbi_scrape");
    expect(macro.monetaryPolicy.policyAsOf).toBe("2026-12-04");
    expect(ledger.find((f) => f.feedId === "rbi_policy_rates")?.tier).toBe("LIVE");
  });

  it("generates complete FASP-AI compliant report with honest provenance ledger", async () => {
    const report = await domesticMarketIntelligenceEngine.getDomesticIntelligenceReport(true, {
      userId: "test-advisor-1",
      riskProfile: "MODERATE",
      investmentHorizon: "LONG_TERM",
      userSegment: "RIA_ADVISOR",
    });

    expect(report.engine_version).toBe(DMIE_VERSION);
    expect(report.calculation_timestamp).toBeDefined();
    expect(report.dataQuality.totalFeeds).toBeGreaterThanOrEqual(10);
    expect(report.dataQuality.provenanceLedger.length).toBe(report.dataQuality.totalFeeds);
    expect(
      report.dataQuality.liveCount +
        report.dataQuality.eodSettledCount +
        report.dataQuality.staticFallbackCount
    ).toBe(report.dataQuality.totalFeeds);

    const fasp = report.faspAdvisorySummary;
    expect(fasp.model_version).toBe(DMIE_VERSION);
    expect(fasp.risk_profile).toBe("MODERATE");
    expect(fasp.investment_horizon).toBe("LONG_TERM");
    expect(fasp.user_segment).toBe("RIA_ADVISOR");
    expect(fasp.degraded_mode).toBe(fasp.confidence_score < DMIE_CONFIDENCE_THRESHOLD);
    expect(fasp.human_advisor_review_required).toBe(fasp.degraded_mode);
    expect(fasp.regulatory_disclaimer).toContain("SEBI Compliance");
    expect(fasp.intermediate_steps).toContain(String(report.domesticComposite.domesticScore));
  });

  it("validates regime separation and monotonicity via deterministic historical backtest harness", () => {
    const observations: HistoricalBacktestObservation[] = [
      { date: "2024-06-01", macro: makeBullMacro(), micro: makeBullMicro(), forwardNifty20dReturnPct: 4.8 },
      { date: "2024-07-01", macro: makeBullMacro(), micro: makeBullMicro(), forwardNifty20dReturnPct: 3.4 },
      { date: "2024-08-01", macro: makeBullMacro(), micro: makeBullMicro(), forwardNifty20dReturnPct: 2.9 },
      { date: "2025-02-01", macro: makeStressMacro(), micro: makeStressMicro(), forwardNifty20dReturnPct: -3.2 },
      { date: "2025-03-01", macro: makeStressMacro(), micro: makeStressMicro(), forwardNifty20dReturnPct: -2.1 },
      { date: "2025-04-01", macro: makeStressMacro(), micro: makeStressMicro(), forwardNifty20dReturnPct: -4.5 },
    ];

    const backtest = domesticMarketIntelligenceEngine.runHistoricalRegimeBacktest(observations);

    expect(backtest.engine_version).toBe(DMIE_VERSION);
    expect(backtest.totalObservations).toBe(6);
    expect(backtest.isMonotonicBullOverStress).toBe(true);
    expect(backtest.bullMinusStressSpreadPct).toBeGreaterThan(5.0);
    expect(backtest.scoreForwardCorrelation).toBeGreaterThan(0.8);
  });
});
