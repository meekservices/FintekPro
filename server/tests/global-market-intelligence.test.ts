/**
 * @file global-market-intelligence.test.ts
 * @description Unit tests for FintekPro Global Market Intelligence Engine (GMIE).
 * Validates:
 *   - Mathematical determinism of capital flows & absorption ratio ($IAR$)
 *   - Decoupling score ($IDI$) bounded constraints
 *   - Multi-asset correlation matrix compliance
 *   - Downstream engine feed structures (AIRegime, BlackLitterman, TailRisk, Screener, FASP)
 *   - GCR v1.0 & FASP-AI v1.0 compliance (engine_version, calculation_timestamp, explainability)
 */

import { describe, it, expect } from "vitest";
import { globalMarketIntelligenceEngine, GMIE_VERSION } from "../services/macro/global-market-intelligence-engine";
import { msciFactorService, MSCI_SERVICE_VERSION } from "../services/macro/msci-factor-service";
import { globalFiiTrackerEngine, FII_TRACKER_VERSION } from "../services/macro/global-fii-tracker-engine";

describe("GlobalMarketIntelligenceEngine (GMIE v1.0)", () => {
  it("should have valid engine version identification", () => {
    expect(GMIE_VERSION).toBe("GMIE-v1.0.0");
  });

  it("should evaluate comprehensive capital flows and compute valid absorption ratios", async () => {
    const flows = await globalMarketIntelligenceEngine.evaluateCapitalFlows();

    expect(flows).toBeDefined();
    expect(typeof flows.fiiCashNetCr).toBe("number");
    expect(typeof flows.diiCashNetCr).toBe("number");
    expect(typeof flows.effectiveFlowCr).toBe("number");
    expect(typeof flows.diiAbsorptionRatio).toBe("number");
    expect(flows.diiAbsorptionRatio).toBeGreaterThan(0);
    expect(flows.fpiIndexFuturesLongShortRatio).toBeGreaterThanOrEqual(0);
    expect(flows.fdiQuarterlyRunRateCr).toBeGreaterThan(0);
    expect(flows.fdiRetentionRatePct).toBeGreaterThan(50);
    expect(["STRONG_ACCUMULATION", "DISTRIBUTION", "NEUTRAL"]).toContain(flows.institutionalSentiment);
    expect(Array.isArray(flows.fiiFavoredSectors)).toBe(true);
    expect(Array.isArray(flows.fiiPrunedSectors)).toBe(true);
  });

  it("should evaluate overnight transmission and opening bias", async () => {
    const transmission = await globalMarketIntelligenceEngine.evaluateOvernightTransmission();

    expect(transmission).toBeDefined();
    expect(["GAP_UP", "GAP_DOWN", "FLAT"]).toContain(transmission.overnightBias);
    expect(typeof transmission.giftNiftySpreadBps).toBe("number");
    expect(transmission.openingProbabilityScore).toBeGreaterThanOrEqual(50);
    expect(transmission.openingProbabilityScore).toBeLessThanOrEqual(100);
  }, 10000);

  it("should compute multi-horizon correlation matrix with valid statistical bounds", async () => {
    const matrix = await globalMarketIntelligenceEngine.computeCorrelationMatrix();

    expect(Array.isArray(matrix)).toBe(true);
    expect(matrix.length).toBeGreaterThanOrEqual(5);

    for (const item of matrix) {
      expect(item.domesticSymbol).toBeDefined();
      expect(item.globalSymbol).toBeDefined();
      // Correlation Pearson bounds: -1.0 <= rho <= +1.0
      expect(item.correlation30D).toBeGreaterThanOrEqual(-1.0);
      expect(item.correlation30D).toBeLessThanOrEqual(1.0);
      expect(item.correlation90D).toBeGreaterThanOrEqual(-1.0);
      expect(item.correlation90D).toBeLessThanOrEqual(1.0);
      expect(item.correlation365D).toBeGreaterThanOrEqual(-1.0);
      expect(item.correlation365D).toBeLessThanOrEqual(1.0);
      expect(typeof item.rollingBeta90D).toBe("number");
      expect(["GLOBAL_LEADS_DOMESTIC", "CO_INTEGRATED", "INDEPENDENT"]).toContain(item.leadLagRelationship);
    }
  });

  it("should calculate bounded and deterministic India Decoupling Score", () => {
    const dummyFlows = {
      date: "2026-11-06",
      fiiCashNetCr: -1500,
      diiCashNetCr: 3200,
      effectiveFlowCr: -540,
      diiAbsorptionRatio: 2.13,
      fpiIndexFuturesLongShortRatio: 0.42,
      fdiQuarterlyRunRateCr: 105000,
      fdiRetentionRatePct: 78.4,
      fedNetLiquidityUsdBn: 6400,
      institutionalSentiment: "STRONG_ACCUMULATION" as const,
      fiiFavoredSectors: ["Pharma"],
      fiiPrunedSectors: ["IT"],
    };

    const dummyTransmission = {
      overnightBias: "GAP_UP" as const,
      giftNiftySpreadBps: 28.5,
      nasdaqChangePct: 1.1,
      brentCrudeChangePct: -0.5,
      us10YChangeBps: -2.0,
      dxyChangePct: -0.1,
      openingProbabilityScore: 82,
    };

    const score = globalMarketIntelligenceEngine.calculateDecouplingScore(dummyFlows, dummyTransmission, []);
    expect(score).toBeGreaterThanOrEqual(-2.0);
    expect(score).toBeLessThanOrEqual(3.5);
    // With DII absorption > 2.0 and positive gift spread, decoupling score should be strongly positive
    expect(score).toBeGreaterThan(1.5);
  });

  it("should generate comprehensive intelligence report with complete downstream engine feeds", async () => {
    const report = await globalMarketIntelligenceEngine.getIntelligenceReport(true);

    expect(report.engine_version).toBe(GMIE_VERSION);
    expect(report.calculation_timestamp).toBeDefined();
    expect(["GLOBAL_RISK_ON", "GLOBAL_RISK_OFF", "DOMESTIC_DECOUPLING", "LIQUIDITY_CONTRACTION"]).toContain(
      report.macroRegime
    );
    expect(typeof report.indiaDecouplingScore).toBe("number");

    // Feeds verification
    const feeds = report.engineFeeds;
    expect(feeds.aiRegimeFeed).toBeDefined();
    expect(feeds.aiRegimeFeed.macroRegime).toBe(report.macroRegime);
    expect(feeds.aiRegimeFeed.indiaDecouplingScore).toBe(report.indiaDecouplingScore);

    expect(feeds.blackLittermanFeed).toBeDefined();
    expect(Array.isArray(feeds.blackLittermanFeed.viewsVectorQ)).toBe(true);
    expect(feeds.blackLittermanFeed.viewsVectorQ.length).toBeGreaterThan(0);
    expect(feeds.blackLittermanFeed.recommendedAssetTilts).toBeDefined();

    expect(feeds.tailRiskStressFeed).toBeDefined();
    expect(Array.isArray(feeds.tailRiskStressFeed.scenarios)).toBe(true);
    expect(feeds.tailRiskStressFeed.scenarios.length).toBeGreaterThanOrEqual(3);

    expect(feeds.screenerSectorSignalFeed).toBeDefined();
    expect(feeds.screenerSectorSignalFeed.overweightSectors.length).toBeGreaterThan(0);

    expect(feeds.faspAdvisoryFeed).toBeDefined();
    expect(feeds.faspAdvisoryFeed.engine_version).toBe(GMIE_VERSION);
    expect(feeds.faspAdvisoryFeed.formulaApplied).toBeDefined();
    expect(feeds.faspAdvisoryFeed.intermediateSteps).toBeDefined();

    // MSCI & ADR Embedded Verification
    expect(report.msciAnalysis).toBeDefined();
    expect(report.msciAnalysis?.engine_version).toBe(MSCI_SERVICE_VERSION);
    expect(Array.isArray(report.indianAdrs)).toBe(true);
    expect(report.indianAdrs!.length).toBeGreaterThanOrEqual(5);
  });

  it("should evaluate MSCI factor indices, rebalancing estimates, and country market profiles", async () => {
    const report = await msciFactorService.getGlobalCountryReport();

    expect(report).toBeDefined();
    expect(report.engine_version).toBe(MSCI_SERVICE_VERSION);
    expect(report.indiaMsciProfile.weightInMsciEmPct).toBeGreaterThan(15);
    expect(report.indiaMsciProfile.valuationPremiumOverEmPct).toBeGreaterThan(50);
    expect(report.indiaMsciProfile.valuationPremiumOverChinaPct).toBeGreaterThan(80);

    // Rebalancing inflows
    expect(report.msciRebalancing.estimatedPassiveInflowUsdMn).toBeGreaterThan(0);
    expect(report.msciRebalancing.estimatedPassiveInflowInrCr).toBeGreaterThan(0);
    expect(report.msciRebalancing.keyCandidateStocks.length).toBeGreaterThan(0);

    // Factors
    const factors = report.factorAttribution.factors;
    expect(factors.length).toBeGreaterThanOrEqual(8);
    const momentum = factors.find((f) => f.indexCode === "MSCI_INDIA_MOMENTUM");
    const value = factors.find((f) => f.indexCode === "MSCI_INDIA_VALUE");
    expect(momentum).toBeDefined();
    expect(value).toBeDefined();
    expect(momentum!.return1Y).toBeGreaterThan(value!.return1Y);

    // Country Markets
    const countries = report.countryMarkets;
    expect(countries.length).toBeGreaterThanOrEqual(8);
    const us = countries.find((c) => c.countryCode === "US");
    const china = countries.find((c) => c.countryCode === "CN");
    const japan = countries.find((c) => c.countryCode === "JP");
    expect(us).toBeDefined();
    expect(china).toBeDefined();
    expect(japan).toBeDefined();
    expect(us!.sovereignYield10Y).toBeGreaterThan(4.0);
    expect(typeof us!.yieldSpreadVsIndiaBps).toBe("number");
  });

  it("should evaluate Indian ADRs with accurate arbitrage spreads and overnight sector signals", () => {
    const adrs = msciFactorService.getIndianAdrPerformances();

    expect(Array.isArray(adrs)).toBe(true);
    expect(adrs.length).toBeGreaterThanOrEqual(5);

    const hdb = adrs.find((a) => a.symbol === "HDB");
    const infy = adrs.find((a) => a.symbol === "INFY");
    const ibn = adrs.find((a) => a.symbol === "IBN");

    expect(hdb).toBeDefined();
    expect(infy).toBeDefined();
    expect(ibn).toBeDefined();

    expect(hdb!.underlyingNseSymbol).toBe("HDFCBANK");
    expect(hdb!.impliedInrPrice).toBeGreaterThan(1500);
    expect(typeof hdb!.premiumDiscountPct).toBe("number");

    expect(infy!.underlyingNseSymbol).toBe("INFY");
    expect(infy!.impliedInrPrice).toBeGreaterThan(1800);
    expect(typeof infy!.premiumDiscountPct).toBe("number");

    // Composite Sentiment
    const composite = msciFactorService.computeAdrComposite(adrs);
    expect(composite).toBeDefined();
    expect(typeof composite.averagePremiumPct).toBe("number");
    expect(typeof composite.bankingAdrLeadPct).toBe("number");
    expect(typeof composite.itAdrLeadPct).toBe("number");
    expect(["STRONG_FOREIGN_DEMAND", "NEUTRAL_FLOW", "FOREIGN_SELLING"]).toContain(composite.compositeSentiment);
  });

  it("should evaluate the 6 institutional allocation pillars and generate global FII scorecards", async () => {
    const report = await globalFiiTrackerEngine.getGlobalFiiReport();

    expect(report).toBeDefined();
    expect(report.engine_version).toBe(FII_TRACKER_VERSION);
    expect(report.calculation_timestamp).toBeDefined();

    // Stance overview
    expect(report.globalFiiStanceOverview.topFavoredDestinations.length).toBeGreaterThan(0);
    expect(report.globalFiiStanceOverview.leastFavoredDestinations.length).toBeGreaterThan(0);

    // India deep dive
    expect(report.indiaDeepDive.compositeScore).toBeGreaterThan(80.0);
    expect(report.indiaDeepDive.allocationStance).toBe("STRONG_OVERWEIGHT");
    expect(report.indiaDeepDive.rankInEmergingMarkets).toBe(1);
    expect(report.indiaDeepDive.fpiIndexFuturesLsRatio).toBeGreaterThan(0);

    // Multi-country scorecards
    const cards = report.scorecards;
    expect(cards.length).toBeGreaterThanOrEqual(8);

    for (const sc of cards) {
      expect(sc.countryCode).toBeDefined();
      expect(sc.compositeFiiScore).toBeGreaterThanOrEqual(0);
      expect(sc.compositeFiiScore).toBeLessThanOrEqual(100);

      // Verify the 6 institutional pillars are present and within valid range
      expect(sc.macroGrowthScore).toBeGreaterThanOrEqual(0);
      expect(sc.macroGrowthScore).toBeLessThanOrEqual(100);
      expect(sc.fxRiskScore).toBeGreaterThanOrEqual(0);
      expect(sc.fxRiskScore).toBeLessThanOrEqual(100);
      expect(sc.valuationAttractivenessScore).toBeGreaterThanOrEqual(0);
      expect(sc.valuationAttractivenessScore).toBeLessThanOrEqual(100);
      expect(sc.liquidityPolicyScore).toBeGreaterThanOrEqual(0);
      expect(sc.liquidityPolicyScore).toBeLessThanOrEqual(100);
      expect(sc.marketAccessibilityScore).toBeGreaterThanOrEqual(0);
      expect(sc.marketAccessibilityScore).toBeLessThanOrEqual(100);
      expect(sc.geopoliticalStabilityScore).toBeGreaterThanOrEqual(0);
      expect(sc.geopoliticalStabilityScore).toBeLessThanOrEqual(100);

      // Mathematical consistency of composite score
      const expectedComposite = Number(
        (
          sc.macroGrowthScore * 0.2 +
          sc.fxRiskScore * 0.2 +
          sc.valuationAttractivenessScore * 0.2 +
          sc.liquidityPolicyScore * 0.15 +
          sc.marketAccessibilityScore * 0.15 +
          sc.geopoliticalStabilityScore * 0.1
        ).toFixed(1)
      );
      expect(Math.abs(sc.compositeFiiScore - expectedComposite)).toBeLessThanOrEqual(0.1);

      expect([
        "STRONG_OVERWEIGHT",
        "MODERATE_OVERWEIGHT",
        "NEUTRAL",
        "UNDERWEIGHT",
        "TACTICAL_AVOID",
      ]).toContain(sc.fiiAllocationStance);
    }

    // Cross-border realized flows
    expect(report.recentFlows.length).toBeGreaterThanOrEqual(8);
    const inFlow = report.recentFlows.find((f) => f.countryCode === "IN");
    const usFlow = report.recentFlows.find((f) => f.countryCode === "US");
    expect(inFlow).toBeDefined();
    expect(usFlow).toBeDefined();
    expect(typeof inFlow!.trailing30dCumulativeUsdMn).toBe("number");
    expect(typeof usFlow!.foreignOwnershipPctOfMcap).toBe("number");

    // Tactical pair trades
    expect(report.crossCountryPairTrades.length).toBeGreaterThanOrEqual(2);
    expect(report.explainability.factorsConsidered.length).toBe(6);
  });

  it("should compute dynamic Pearson correlation and validate statistical bounding", () => {
    // Perfect positive correlation
    const seriesA = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
    const seriesB = [2.0, 4.0, 6.0, 8.0, 10.0, 12.0];
    const rhoPos = globalMarketIntelligenceEngine.calculatePearsonCorrelation(seriesA, seriesB);
    expect(rhoPos).toBe(1.0);

    // Perfect inverse correlation
    const seriesC = [10.0, 8.0, 6.0, 4.0, 2.0, 0.0];
    const rhoNeg = globalMarketIntelligenceEngine.calculatePearsonCorrelation(seriesA, seriesC);
    expect(rhoNeg).toBe(-1.0);

    // Uncorrelated series
    const seriesD = [1.0, -1.0, 1.0, -1.0, 1.0, -1.0];
    const rhoUncorr = globalMarketIntelligenceEngine.calculatePearsonCorrelation(seriesA, seriesD);
    expect(Math.abs(rhoUncorr)).toBeLessThan(0.3);

    // Bounds checking
    expect(rhoPos).toBeLessThanOrEqual(1.0);
    expect(rhoNeg).toBeGreaterThanOrEqual(-1.0);
  });

  it("should evaluate Macro-Micro Coherence Index (MMCI) and detect market breadth divergence", async () => {
    const { aiRegimeDetectionEngine } = await import("../services/ai-regime-detection-engine");
    const result = await aiRegimeDetectionEngine.detectCurrentRegime();

    expect(result).toBeDefined();
    expect(result.macroMicroCoherence).toBeDefined();
    expect(typeof result.macroMicroCoherence!.breadthVsIndexDelta).toBe("number");
    expect([
      "BEARISH_BREADTH_DIVERGENCE",
      "BULLISH_BREADTH_DIVERGENCE",
      "COHERENT_CONFIRMATION",
    ]).toContain(result.macroMicroCoherence!.divergenceType);
    expect(typeof result.macroMicroCoherence!.shortSqueezeRisk).toBe("boolean");
  }, 30000);

  it("should evaluate countrywise global market intelligence across 4 systemic tiers", async () => {
    const countries = await globalMarketIntelligenceEngine.evaluateCountryIntelligence();

    expect(Array.isArray(countries)).toBe(true);
    expect(countries.length).toBeGreaterThanOrEqual(8);

    const countryCodes = countries.map((c) => c.countryCode);
    expect(countryCodes).toContain("US");
    expect(countryCodes).toContain("CN");
    expect(countryCodes).toContain("JP");
    expect(countryCodes).toContain("TW");
    expect(countryCodes).toContain("KR");
    expect(countryCodes).toContain("DE");
    expect(countryCodes).toContain("GB");
    expect(countryCodes).toContain("BR");

    for (const c of countries) {
      expect(c.countryCode).toBeDefined();
      expect(c.countryName).toBeDefined();
      expect(["TIER_1_GLOBAL_ANCHOR", "TIER_2_TECH_EM_PEER", "TIER_3_EUROPE_EXPORT", "TIER_4_ENERGY_REMITTANCE"]).toContain(c.tier);
      expect(typeof c.macro.centralBankPolicyRate).toBe("number");
      expect(typeof c.macro.sovereignYield10Y).toBe("number");
      expect(typeof c.macro.yieldSpreadVsIndiaBps).toBe("number");
      expect(c.markets.benchmarkIndex).toBeDefined();
      expect(c.markets.peRatio).toBeGreaterThan(0);
      expect(["TAILWIND", "HEADWIND", "NEUTRAL"]).toContain(c.indiaImpactTransmission.impactOnIndia);
      expect(c.indiaImpactTransmission.keyRationale).toBeDefined();
    }
  });

  it("should retrieve specific country profile and validate direct transmission to India", async () => {
    const usProfile = await globalMarketIntelligenceEngine.getCountryIntelligence("US") as any;
    expect(usProfile).toBeDefined();
    expect(usProfile.countryCode).toBe("US");
    expect(usProfile.tier).toBe("TIER_1_GLOBAL_ANCHOR");
    expect(usProfile.indiaImpactTransmission.transmissionType).toBe("COST_OF_CAPITAL_ANCHOR");

    const cnProfile = await globalMarketIntelligenceEngine.getCountryIntelligence("CN") as any;
    expect(cnProfile).toBeDefined();
    expect(cnProfile.countryCode).toBe("CN");
    expect(cnProfile.indiaImpactTransmission.transmissionType).toBe("COMPETITIVE_FLOW_ROTATION");
    expect(cnProfile.indiaImpactTransmission.impactOnIndia).toBe("HEADWIND");

    const nonExistent = await globalMarketIntelligenceEngine.getCountryIntelligence("XYZ");
    expect(nonExistent).toBeNull();
  });

  it("should generate a ranked, unified 10-country FII leaderboard with 6-pillar breakdowns and deltas", async () => {
    const leaderboard = await globalFiiTrackerEngine.getFiiLeaderboard();
    expect(Array.isArray(leaderboard)).toBe(true);
    expect(leaderboard.length).toBeGreaterThanOrEqual(10);

    // Verify ordering by compositeFiiScore descending
    for (let i = 0; i < leaderboard.length - 1; i++) {
      expect(leaderboard[i].compositeFiiScore).toBeGreaterThanOrEqual(leaderboard[i + 1].compositeFiiScore);
      expect(leaderboard[i].rank).toBe(i + 1);
    }

    // Verify India presence and top tier rank
    const india = leaderboard.find((c) => c.countryCode === "IN");
    expect(india).toBeDefined();
    expect(india?.rank).toBeLessThanOrEqual(2);
    expect(india?.compositeFiiScore).toBeGreaterThanOrEqual(80);
    expect(india?.allocationStance).toBe("STRONG_OVERWEIGHT");
    expect(typeof india?.delta30dScore).toBe("number");
    expect(india?.pillars).toBeDefined();
    expect(india?.pillars.macroGrowthScore).toBe(92);
    expect(india?.metrics.averageRoePct).toBe(15.8);
  });

  it("should compute accurate deterministic OLS rolling beta with statistical bounds", () => {
    const globalRet = [0.01, -0.02, 0.03, -0.01, 0.02, -0.03];
    // Exact 1.5x beta
    const domHighBeta = globalRet.map((r) => r * 1.5);
    expect(globalMarketIntelligenceEngine.calculateRollingBeta(domHighBeta, globalRet)).toBe(1.5);

    // Exact inverse -0.5x beta
    const domInverse = globalRet.map((r) => r * -0.5);
    expect(globalMarketIntelligenceEngine.calculateRollingBeta(domInverse, globalRet)).toBe(-0.5);

    // Zero variance edge case
    expect(globalMarketIntelligenceEngine.calculateRollingBeta(domHighBeta, [0, 0, 0, 0, 0, 0])).toBe(0);
  });

  it("should reflect SPX correlation decay and standardized flow Z-score in India Decoupling Score", () => {
    const baseFlows = {
      date: "2026-12-05",
      fiiCashNetCr: -1200,
      diiCashNetCr: 2200,
      effectiveFlowCr: -540,
      diiAbsorptionRatio: 1.83,
      fpiIndexFuturesLongShortRatio: 0.45,
      fdiQuarterlyRunRateCr: 105000,
      fdiRetentionRatePct: 78.4,
      fedNetLiquidityUsdBn: 6400,
      institutionalSentiment: "STRONG_ACCUMULATION" as const,
      fiiFavoredSectors: ["Pharma"],
      fiiPrunedSectors: ["IT"],
    };
    const baseTransmission = {
      overnightBias: "FLAT" as const,
      giftNiftySpreadBps: 10,
      nasdaqChangePct: 0.2,
      brentCrudeChangePct: 0,
      us10YChangeBps: 0,
      dxyChangePct: 0,
      openingProbabilityScore: 68,
    };

    const coupledMatrix = [
      {
        domesticSymbol: "NIFTY_50",
        globalSymbol: "^SPX",
        assetClass: "EQUITY_INDEX" as const,
        correlation30D: 0.85,
        correlation90D: 0.72,
        correlation365D: 0.60,
        rollingBeta90D: 0.95,
        leadLagRelationship: "GLOBAL_LEADS_DOMESTIC" as const,
        significance: "HIGH_POSITIVE" as const,
      },
    ];
    const decoupledMatrix = [
      {
        ...coupledMatrix[0],
        correlation30D: 0.20,
        correlation365D: 0.65,
      },
    ];

    const coupledScore = globalMarketIntelligenceEngine.calculateDecouplingScore(baseFlows, baseTransmission, coupledMatrix);
    const decoupledScore = globalMarketIntelligenceEngine.calculateDecouplingScore(baseFlows, baseTransmission, decoupledMatrix);
    expect(decoupledScore).toBeGreaterThan(coupledScore);
  });

  it("should generate regime-dynamic Black-Litterman views, live VIX ratios, and beta-driven stress scenarios", () => {
    const dummyFlows = {
      date: "2026-12-05",
      fiiCashNetCr: -800,
      diiCashNetCr: 1800,
      effectiveFlowCr: -260,
      diiAbsorptionRatio: 2.25,
      fpiIndexFuturesLongShortRatio: 0.42,
      fdiQuarterlyRunRateCr: 105000,
      fdiRetentionRatePct: 78.4,
      fedNetLiquidityUsdBn: 6400,
      institutionalSentiment: "STRONG_ACCUMULATION" as const,
      fiiFavoredSectors: ["Pharma"],
      fiiPrunedSectors: ["IT"],
    };

    const riskOnFeeds = globalMarketIntelligenceEngine.buildEngineFeeds("GLOBAL_RISK_ON", 2.0, dummyFlows, [], {
      cboeVix: 14.0,
      indiaVix: 14.0,
      india10YYield: 6.8,
      us10YYield: 4.2,
      brentPriceUsd: 74,
      confidenceScore: 90,
    });
    const riskOffFeeds = globalMarketIntelligenceEngine.buildEngineFeeds("GLOBAL_RISK_OFF", -0.5, dummyFlows, [], {
      cboeVix: 28.0,
      indiaVix: 14.0,
      india10YYield: 7.2,
      us10YYield: 4.9,
      brentPriceUsd: 92,
      confidenceScore: 76,
    });

    // Live VIX ratio verification
    expect(riskOnFeeds.aiRegimeFeed.globalVolatilityRatio).toBe(1.0);
    expect(riskOffFeeds.aiRegimeFeed.globalVolatilityRatio).toBe(2.0);

    // Regime-dynamic Black-Litterman views verification
    const eqOn = riskOnFeeds.blackLittermanFeed.viewsVectorQ.find((v) => v.asset === "DOMESTIC_EQUITY_LARGE_CAP")!;
    const eqOff = riskOffFeeds.blackLittermanFeed.viewsVectorQ.find((v) => v.asset === "DOMESTIC_EQUITY_LARGE_CAP")!;
    const goldOn = riskOnFeeds.blackLittermanFeed.viewsVectorQ.find((v) => v.asset === "SOVEREIGN_GOLD_BONDS")!;
    const goldOff = riskOffFeeds.blackLittermanFeed.viewsVectorQ.find((v) => v.asset === "SOVEREIGN_GOLD_BONDS")!;

    expect(eqOn.expectedExcessReturnPct).toBeGreaterThan(eqOff.expectedExcessReturnPct);
    expect(goldOff.expectedExcessReturnPct).toBeGreaterThan(goldOn.expectedExcessReturnPct);

    // FASP-AI mandatory disclaimer and confidence score
    expect(riskOffFeeds.faspAdvisoryFeed.confidence_score).toBe(76);
    expect(riskOffFeeds.faspAdvisoryFeed.disclaimer).toContain("SEBI");
  });

  it("should expose explicit dataProvenance and paginated historical PIT snapshot API", async () => {
    const report = await globalMarketIntelligenceEngine.getIntelligenceReport(true);
    expect(report.dataProvenance).toBeDefined();
    expect(["LIVE", "PARTIAL_LIVE", "STATIC_FALLBACK"]).toContain(report.dataProvenance.overall);
    expect(["EMPIRICAL_DB", "COMPUTED_LIVE", "BASELINE_PROXY"]).toContain(report.dataProvenance.correlationSource);
    expect(report.dataProvenance.liveFeedRatio).toBeGreaterThanOrEqual(0);
    expect(report.dataProvenance.liveFeedRatio).toBeLessThanOrEqual(1);
    expect(report.dataProvenance.disclaimer).toContain("SEBI");

    const hist = await globalMarketIntelligenceEngine.getHistoricalSnapshots(30, 1, 10);
    expect(Array.isArray(hist.snapshots)).toBe(true);
    expect(hist.page).toBe(1);
    expect(hist.limit).toBe(10);
    expect(typeof hist.total).toBe("number");
  });
});
