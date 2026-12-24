import { describe, it, expect, beforeEach } from "vitest";
import {
	classifyPropExitReason,
	classifyPropSignalSource,
	computePropClosedLoopLearning,
} from "../services/prop-trade-outcome-learner";
import { resolveNetOfFrictionWinHurdlePct } from "../services/pick-outcome-analyzer";
import { computeRegimeAdjustedCategoryThreshold } from "../services/scorer-calibration-service";
import {
	alphaStrategyBasketsService,
	BHARAT_ALPHA_STRATEGIES,
	calibrateAlphaBasketsFromRotations,
} from "../services/alpha-strategy-baskets-service";
import {
	aiPortfolioOptimizer,
	calibrateCategoryReturnHaircuts,
	computeDynamicShrinkageAlpha,
	resolveAssetSegmentFrictionDrag,
} from "../services/ai-portfolio-optimizer";
import {
	DEFAULT_OPTIMIZER_SCORING_WEIGHTS,
	setCalibratedOptimizerConfig,
} from "../services/model-portfolio-optimizer";
import { resolveEffectiveAutoApplyConfidence } from "../services/portfolio-rebalance-scheduler";
import { resolveTierAdjustedAlgoParams } from "../services/model-portfolio-algo-service";
import {
	calibratePairOuParameters,
	longShortAlgoEngine,
} from "../services/derivatives/long-short-algo-engine";
import { computeDynamicCrossBorderTargetAndHurdle } from "../services/us-rebalancing-engine";

describe("Fleet-Wide Cross-Engine Calibration (Aligned with Dynamic India Alpha v2.3.0)", () => {
	beforeEach(() => {
		alphaStrategyBasketsService.setAdaptiveCalibration(null);
		setCalibratedOptimizerConfig({
			minConfidenceForReplace: 0.6,
			scoringWeights: { ...DEFAULT_OPTIMIZER_SCORING_WEIGHTS },
		});
	});

	it("1. PropTradeOutcomeLearner classifies dynamic ETF rotations, regime-shift exits & friction-drag widening", () => {
		expect(
			classifyPropSignalSource(["dynamic_safe_haven_etf_rotation", "india_alloc_mode:SAFE_HAVEN_SHIELD"]),
		).toBe("DYNAMIC_MULTI_ASSET_ETF");
		expect(
			classifyPropExitReason("Dynamic regime-shift rotation (TRENDING_BEARISH): exiting lagging cyclical TCS"),
		).toBe("REGIME_ROTATION_EXIT");

		const t0 = new Date("2026-12-01T10:00:00Z").getTime();
		const frictionHeavyTrades = [
			...Array.from({ length: 6 }, (_, i) => ({
				engineId: "potd-tactical-alpha",
				symbol: `SYM${i}`,
				action: "SELL",
				totalCharges: "400.00",
				netPnl: i < 4 ? "900.00" : "-450.00", // grossProfit = 3600, charges = 2400 -> 66.7% > 35%
				signalRationale: "Target achieved",
				factorsConsidered: ["dynamic_offensive_etf_rotation", "intraday_regime:TRENDING_CALM"],
				executedAt: new Date(t0 + i * 3600_000),
			})),
		];
		const report = computePropClosedLoopLearning({
			trades: frictionHeavyTrades,
			engineIds: ["potd-tactical-alpha"],
		});
		const cal = report.byEngine["potd-tactical-alpha"];
		expect(cal.posture).toBe("friction_wider_stops");
		expect(cal.adaptiveAtrStopMultiplier).toBe(2.05);
		expect(cal.adaptiveSizingMultiplier).toBe(0.88);
		expect(report.signalSourceMultipliers.DYNAMIC_MULTI_ASSET_ETF).toBe(1.0);
	});

	it("2. PickOutcomeAnalyzer & ScorerCalibrationService enforce net-of-friction hurdles & DMIE stress surcharges", () => {
		expect(resolveNetOfFrictionWinHurdlePct("listed_stocks", "RELIANCE")).toBe(0.7);
		expect(resolveNetOfFrictionWinHurdlePct("global_stocks", "AAPL")).toBe(0.2);
		expect(resolveNetOfFrictionWinHurdlePct("etfs", "GOLDBEES")).toBe(0.15);
		expect(resolveNetOfFrictionWinHurdlePct("etfs", "NIFTYBEES")).toBe(0.35);
		expect(resolveNetOfFrictionWinHurdlePct("bonds", "IN0020230085")).toBe(0.0);

		const eqStress = computeRegimeAdjustedCategoryThreshold({
			category: "listed_stocks",
			baseThreshold: 47,
			domesticScore: 41,
			domesticRegime: "DOMESTIC_LIQUIDITY_STRESS",
		});
		expect(eqStress.effectiveThreshold).toBe(52);
		expect(eqStress.suppressTier2Relaxation).toBe(true);

		const etfStress = computeRegimeAdjustedCategoryThreshold({
			category: "etfs",
			baseThreshold: 45,
			breadthRatio: 0.2,
		});
		expect(etfStress.effectiveThreshold).toBe(43);
		expect(etfStress.suppressTier2Relaxation).toBe(false);

		const globalStress = computeRegimeAdjustedCategoryThreshold({
			category: "global_stocks",
			baseThreshold: 45,
			domesticScore: 35,
		});
		expect(globalStress.effectiveThreshold).toBe(45);
		expect(globalStress.regimeDeltaPts).toBe(0);
	});

	it("3. AlphaStrategyBasketsService calibrates anti-churn quality tilt & grants incumbent retention bonus", () => {
		const antiChurn = calibrateAlphaBasketsFromRotations([
			...Array.from({ length: 5 }, () => ({ action: "ADDED", realizedOrLiveReturnPct: -1.4 })),
			...Array.from({ length: 5 }, () => ({ action: "RETAINED", realizedOrLiveReturnPct: 2.1 })),
		]);
		expect(antiChurn.posture).toBe("anti_churn_quality_tilt");
		expect(antiChurn.momentumWeightMult).toBe(0.9);
		expect(antiChurn.qualityWeightMult).toBe(1.1);
		expect(antiChurn.retentionBonusPts).toBe(4.25);

		const validated = calibrateAlphaBasketsFromRotations([
			...Array.from({ length: 5 }, () => ({ action: "ADDED", realizedOrLiveReturnPct: 3.2 })),
			...Array.from({ length: 4 }, () => ({ action: "RETAINED", realizedOrLiveReturnPct: 1.0 })),
		]);
		expect(validated.posture).toBe("momentum_alpha_validated");
		expect(validated.momentumWeightMult).toBe(1.08);

		const def = BHARAT_ALPHA_STRATEGIES[0];
		const baseRow = {
			isin: "INE001A01036",
			companyName: "Mock Co",
			sector: "Technology",
			industry: "IT Services",
			marketCapCategory: "Large Cap" as const,
			marketCapCr: 150000,
			currentPrice: 1000,
			peRatio: 22,
			pbRatio: 5,
			roePct: 22,
			rocePct: 24,
			debtToEquity: 0.1,
			operatingMarginPct: 20,
			netProfitMarginPct: 16,
			revenueGrowthPct: 12,
			earningsGrowthPct: 14,
			dividendYieldPct: 1.2,
			eps: 45,
			bookValue: 200,
			operatingCashFlow: 5000,
			freeCashFlow: 4000,
			netIncome: 3800,
			return1MPct: 2,
			return3MPct: 5,
			return6MPct: 10,
			return1YPct: 18,
			returnVsNifty1YPct: 6,
		};
		const ranked = alphaStrategyBasketsService.rankCandidatesForStrategy(
			def,
			[
				{ ...baseRow, symbol: "CHALLENGER" },
				{ ...baseRow, symbol: "INCUMBENT" },
			],
			"2026-12-01",
			new Set(["INCUMBENT"]),
		);
		expect(ranked[0].symbol).toBe("INCUMBENT");
		expect(ranked[0].mlCompositeScore - ranked[1].mlCompositeScore).toBeCloseTo(3.5, 1);
	});

	it("4. AIPortfolioOptimizer isolates per-category return haircuts, friction drag & VIX/DMIE shrinkage", () => {
		expect(resolveAssetSegmentFrictionDrag("listed_stocks", "RELIANCE")).toBe(0.007);
		expect(resolveAssetSegmentFrictionDrag("global_stocks", "NVDA")).toBe(0.002);
		expect(resolveAssetSegmentFrictionDrag("etfs", "GOLDBEES")).toBe(0.0012);
		expect(resolveAssetSegmentFrictionDrag("bonds", "GSEC")).toBe(0.0012);

		const haircuts = calibrateCategoryReturnHaircuts([
			{ category: "listed_stocks", totalClosed: 25, hitRate: 40, avgReturn: -2.5 },
			{ category: "bonds", totalClosed: 25, hitRate: 92, avgReturn: 7.5 },
			{ category: "global_stocks", totalClosed: 25, hitRate: 76, avgReturn: 14.0 },
		]);
		expect(haircuts.listed_stocks).toBe(0.65);
		expect(haircuts.bonds).toBe(0.95);
		expect(haircuts.global_stocks).toBe(1.05);

		expect(computeDynamicShrinkageAlpha(0.1, { isDegraded: false, indiaVix: 24, domesticScore: 55 })).toBe(0.38);
		expect(computeDynamicShrinkageAlpha(0.1, { isDegraded: false, indiaVix: 19, domesticScore: 55 })).toBe(0.28);
		expect(computeDynamicShrinkageAlpha(0.1, { isDegraded: true, indiaVix: 30, domesticScore: 20 })).toBe(0.1);
	});

	it("5. PortfolioRebalanceScheduler & ModelPortfolioAlgoService use calibrated confidence & tier-split friction", () => {
		// Uncalibrated optimizer (0.60 default) preserves 0.65 baseline
		expect(resolveEffectiveAutoApplyConfidence("NEUTRAL", 60)).toBe(0.65);
		// Calibrated optimizer threshold + BEAR/DMIE surcharge
		setCalibratedOptimizerConfig({ minConfidenceForReplace: 0.68 });
		expect(resolveEffectiveAutoApplyConfidence("NEUTRAL", 60)).toBe(0.68);
		expect(resolveEffectiveAutoApplyConfidence("BEAR", 60)).toBe(0.73);
		expect(resolveEffectiveAutoApplyConfidence("NEUTRAL", 40)).toBe(0.73);

		const base = { slippageTolerancePct: 0.3, driftThresholdPct: 5.0 };
		expect(resolveTierAdjustedAlgoParams(base, "zero_stt_etf")).toEqual({
			slippageTolerancePct: 0.24,
			driftThresholdPct: 4.25,
		});
		expect(resolveTierAdjustedAlgoParams(base, "mid_small_pms")).toEqual({
			slippageTolerancePct: 0.35,
			driftThresholdPct: 6.0,
		});
	});

	it("6. LongShortAlgoEngine applies calibrated OU Z-score gate while keeping compliance floor >= 60", async () => {
		const tightened = calibratePairOuParameters(
			Array.from({ length: 6 }, (_, i) => ({
				pairId: "LS-PAIR-HDFCBANK-ICICIBANK",
				converged: i < 2, // 33% < 55% -> raise Z-score to 2.2
				predictedHalfLifeDays: 8,
				realizedConvergenceDays: 10,
				returnPct: -0.5,
			})),
		);
		expect(tightened.calibratedEntryZScore).toBe(2.2);
		longShortAlgoEngine.setPairCalibration("LS-PAIR-HDFCBANK-ICICIBANK", {
			...tightened,
			calibratedEntryZScore: 2.8,
		});
		const signals = await longShortAlgoEngine.getActiveSignals();
		const bankPair = signals.find((s) => s.id === "LS-PAIR-HDFCBANK-ICICIBANK");
		expect(bankPair?.quantitativeFactors.calibratedEntryZScore).toBe(2.8);
		expect(bankPair?.confidenceScore).toBeGreaterThanOrEqual(60);
	});

	it("7. UsRebalancingEngine modulates US sleeve [15%, 30%] dynamically & widens LRS/FX drift bands", () => {
		const cold = computeDynamicCrossBorderTargetAndHurdle({ isDegraded: true });
		expect(cold.dynamicUsShareWithinEquity).toBe(0.2);
		expect(cold.buyDriftTriggerPct).toBe(-3.0);

		const globalStrong = computeDynamicCrossBorderTargetAndHurdle({
			isDegraded: false,
			globalTailwindScore: 78,
			domesticScore: 42,
			annualLrsRemittanceInr: 1_500_000,
			usdInrAppreciationPct: 3.1,
		});
		expect(globalStrong.dynamicUsShareWithinEquity).toBeGreaterThan(0.25);
		expect(globalStrong.dynamicUsShareWithinEquity).toBeLessThanOrEqual(0.3);
		expect(globalStrong.lrsTcsApplicable).toBe(true);
		expect(globalStrong.buyDriftTriggerPct).toBe(-4.5);
		expect(globalStrong.sellDriftTriggerPct).toBe(6.5);

		const indiaStrong = computeDynamicCrossBorderTargetAndHurdle({
			isDegraded: false,
			globalTailwindScore: 40,
			domesticScore: 75,
			indiaDecouplingScore: 2.0,
		});
		expect(indiaStrong.dynamicUsShareWithinEquity).toBe(0.15);
	});
});
