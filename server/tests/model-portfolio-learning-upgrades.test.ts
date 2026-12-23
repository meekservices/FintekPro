import { describe, it, expect, beforeEach } from "vitest";
import {
	calibrateOptimizerFromReplacementOutcomes,
	DEFAULT_OPTIMIZER_SCORING_WEIGHTS,
	getCalibratedOptimizerConfigSync,
	setCalibratedOptimizerConfig,
} from "../services/model-portfolio-optimizer";
import {
	calibrateModelPortfolioAlgoParams,
	modelPortfolioAlgoService,
} from "../services/model-portfolio-algo-service";

describe("Model Portfolio Optimizer & Algo Service — Closed-Loop Learning Upgrades", () => {
	beforeEach(() => {
		setCalibratedOptimizerConfig({
			minConfidenceForReplace: 0.6,
			scoringWeights: { ...DEFAULT_OPTIMIZER_SCORING_WEIGHTS },
		});
		modelPortfolioAlgoService.setAdaptiveCalibration(null);
	});

	it("incubates replacement-outcome calibration below N=10 and tilts toward Sharpe/alpha on poor replacements", () => {
		// Small sample holds defaults
		const incubating = calibrateOptimizerFromReplacementOutcomes(
			Array.from({ length: 5 }, (_, i) => ({
				portfolioId: `pf-${i}`,
				oldReturnPct: 12,
				newReturnPct: 6,
			})),
		);
		expect(incubating.posture).toBe("incubating");
		expect(incubating.minConfidenceForReplace).toBe(0.6);
		expect(incubating.scoringWeights).toEqual(DEFAULT_OPTIMIZER_SCORING_WEIGHTS);

		// Poor replacement win rate (30%) -> defensive quality tilt + higher confidence gate
		const poor = calibrateOptimizerFromReplacementOutcomes(
			Array.from({ length: 10 }, (_, i) => ({
				portfolioId: `pf-${i}`,
				oldReturnPct: 14,
				newReturnPct: i < 3 ? 16 : 9,
			})),
		);
		expect(poor.posture).toBe("defensive_quality_tilt");
		expect(poor.minConfidenceForReplace).toBe(0.65);
		expect(poor.scoringWeights.returns1y).toBeLessThan(DEFAULT_OPTIMIZER_SCORING_WEIGHTS.returns1y);
		expect(poor.scoringWeights.sharpe).toBeGreaterThan(DEFAULT_OPTIMIZER_SCORING_WEIGHTS.sharpe);
		expect(poor.scoringWeights.alpha).toBeGreaterThan(DEFAULT_OPTIMIZER_SCORING_WEIGHTS.alpha);
		const sumW =
			poor.scoringWeights.returns1y +
			poor.scoringWeights.sharpe +
			poor.scoringWeights.alpha +
			poor.scoringWeights.betaPenalty +
			poor.scoringWeights.expense;
		expect(sumW).toBeCloseTo(1.0, 3);

		// Strong replacement alpha recovery -> relaxes confidence gate toward 0.58
		const strong = calibrateOptimizerFromReplacementOutcomes(
			Array.from({ length: 12 }, (_, i) => ({
				portfolioId: `pf-${i}`,
				oldReturnPct: 8,
				newReturnPct: i < 9 ? 14 : 7,
			})),
			{ minConfidenceForReplace: 0.65 },
		);
		expect(strong.posture).toBe("validated_alpha_recovery");
		expect(strong.minConfidenceForReplace).toBe(0.63);

		// Sync setter clamps strictly
		setCalibratedOptimizerConfig({ minConfidenceForReplace: 0.99 });
		expect(getCalibratedOptimizerConfigSync().minConfidenceForReplace).toBe(0.78);
		setCalibratedOptimizerConfig({ minConfidenceForReplace: 0.2 });
		expect(getCalibratedOptimizerConfigSync().minConfidenceForReplace).toBe(0.55);
	});

	it("calibrates model portfolio slippage tolerance and anti-churn drift threshold within safe envelopes", () => {
		// Small sample (<10) incubates
		const inc = calibrateModelPortfolioAlgoParams({
			totalOrders: 6,
			failedOrders: 3,
			avgRealizedSlippagePct: 0.4,
			avgTransactionCostPct: 0.5,
			avgDriftBeforePct: 9.0,
		});
		expect(inc.posture).toBe("incubating");
		expect(inc.calibratedSlippageTolerancePct).toBe(0.3);
		expect(inc.calibratedDriftThresholdPct).toBe(5.0);

		// High failure rate + high realized slippage -> widens slippage tolerance
		const failWide = calibrateModelPortfolioAlgoParams({
			totalOrders: 20,
			failedOrders: 5, // 25% > 15%
			avgRealizedSlippagePct: 0.45,
			avgTransactionCostPct: 0.2,
			avgDriftBeforePct: 5.5,
		});
		expect(failWide.posture).toBe("slippage_widened");
		expect(failWide.calibratedSlippageTolerancePct).toBe(0.4);

		// Clean fills & low realized slippage -> tightens slippage tolerance
		const tightSlip = calibrateModelPortfolioAlgoParams({
			totalOrders: 20,
			failedOrders: 0,
			avgRealizedSlippagePct: 0.1,
			avgTransactionCostPct: 0.15,
			avgDriftBeforePct: 5.0,
		});
		expect(tightSlip.posture).toBe("tightened_optimal");
		expect(tightSlip.calibratedSlippageTolerancePct).toBe(0.25);

		// High friction churn -> widens drift band
		const antiChurn = calibrateModelPortfolioAlgoParams({
			totalOrders: 25,
			failedOrders: 1,
			avgRealizedSlippagePct: 0.25,
			avgTransactionCostPct: 0.45,
			avgDriftBeforePct: 5.2,
		});
		expect(antiChurn.posture).toBe("anti_churn_widened");
		expect(antiChurn.calibratedDriftThresholdPct).toBe(5.5);

		// Envelope clamping at [0.10, 0.75] and [2.5, 8.0]
		const clamped = calibrateModelPortfolioAlgoParams(
			{
				totalOrders: 25,
				failedOrders: 10,
				avgRealizedSlippagePct: 0.9,
				avgTransactionCostPct: 0.6,
				avgDriftBeforePct: 12.0,
			},
			{ slippageTolerancePct: 0.74, driftThresholdPct: 7.9 },
		);
		expect(clamped.calibratedSlippageTolerancePct).toBe(0.75);
		expect(clamped.calibratedDriftThresholdPct).toBe(8.0);
	});
});
