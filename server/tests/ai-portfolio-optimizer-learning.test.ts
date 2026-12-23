import { describe, it, expect, beforeEach } from "vitest";
import {
	aiPortfolioOptimizer,
	applyCovarianceShrinkage,
	calibratePortfolioReturnHaircut,
	resolveRegimeAssetMultipliers,
} from "../services/ai-portfolio-optimizer";
import { telemetryBus } from "../services/engine-telemetry-bus";

describe("AI Portfolio Optimizer — Closed-Loop Learning, Shrinkage & Sortino Fixes", () => {
	beforeEach(() => {
		const opt = aiPortfolioOptimizer as unknown as {
			calibratedMaxSingleWeight: number;
			calibratedCovRidge: number;
			calibratedReturnHaircut: number;
			calibratedShrinkageAlpha: number;
		};
		opt.calibratedMaxSingleWeight = 0.25;
		opt.calibratedCovRidge = 1e-4;
		opt.calibratedReturnHaircut = 1.0;
		opt.calibratedShrinkageAlpha = 0.1;
	});

	it("calibrates expected-return haircut deterministically within [0.60, 1.05] and holds below N=15", () => {
		// Small sample holds
		const held = calibratePortfolioReturnHaircut({
			totalClosedPicks: 10,
			overallHitRate: 30,
			overallAvgReturn: -5,
		});
		expect(held.calibrated).toBe(false);
		expect(held.action).toBe("held");
		expect(held.returnHaircut).toBe(1.0);

		// Deep negative avg return tightens to 0.65
		const severe = calibratePortfolioReturnHaircut({
			totalClosedPicks: 30,
			overallHitRate: 38,
			overallAvgReturn: -3.2,
		});
		expect(severe.calibrated).toBe(true);
		expect(severe.action).toBe("tightened");
		expect(severe.returnHaircut).toBe(0.65);

		// Weak hit rate (<55%) applies moderate 0.85 haircut
		const mod = calibratePortfolioReturnHaircut({
			totalClosedPicks: 25,
			overallHitRate: 50,
			overallAvgReturn: 2.5,
		});
		expect(mod.returnHaircut).toBe(0.85);

		// Strong hit rate & return relaxes up to 1.05 cap
		const strong = calibratePortfolioReturnHaircut(
			{
				totalClosedPicks: 40,
				overallHitRate: 78,
				overallAvgReturn: 14.0,
			},
			0.85,
		);
		expect(strong.action).toBe("relaxed");
		expect(strong.returnHaircut).toBe(1.05);

		// Singleton wrapper updates calibrated parameters cleanly
		const applied = aiPortfolioOptimizer.calibrateFromPickOutcomes({
			totalClosedPicks: 30,
			overallHitRate: 42,
			overallAvgReturn: -0.5,
		});
		expect(applied.calibrated).toBe(true);
		expect(aiPortfolioOptimizer.getCalibratedParameters().returnHaircut).toBe(0.75);
	});

	it("applies diagonal covariance shrinkage without mutating the input matrix", () => {
		const raw = [
			[0.04, 0.02],
			[0.02, 0.09],
		];
		const shrunk = applyCovarianceShrinkage(raw, 0.25);
		expect(raw[0][1]).toBe(0.02); // unmutated
		expect(shrunk[0][0]).toBe(0.04); // diagonal preserved
		expect(shrunk[1][1]).toBe(0.09); // diagonal preserved
		expect(shrunk[0][1]).toBeCloseTo(0.015, 6); // 0.02 * (1 - 0.25)
		expect(shrunk[1][0]).toBeCloseTo(0.015, 6);

		// Alpha clamped to [0, 0.5]
		const capped = applyCovarianceShrinkage(raw, 0.95);
		expect(capped[0][1]).toBeCloseTo(0.01, 6); // 0.02 * (1 - 0.5)
	});

	it("maps canonical AI Regime Engine aliases (high_vol, crisis, black_swan, bearish, bullish)", () => {
		const highVol = resolveRegimeAssetMultipliers("high_vol");
		expect(highVol.listed_stocks).toBeLessThan(1.0);
		expect(highVol.gold).toBeGreaterThan(1.0);

		const blackSwan = resolveRegimeAssetMultipliers("black_swan");
		expect(blackSwan.listed_stocks).toBe(0.7);
		expect(blackSwan.gilt).toBe(1.25);

		const bullish = resolveRegimeAssetMultipliers("bullish");
		expect(bullish.listed_stocks).toBe(1.1);

		expect(resolveRegimeAssetMultipliers("normal")).toEqual({});
	});

	it("computes true downside-deviation Sortino ratio distinct from Sharpe when returnSeries has asymmetric tails", () => {
		const candidates = [
			{
				pickId: 1,
				assetId: "A",
				assetName: "Alpha",
				assetClass: "listed_stocks",
				expectedReturn: 0.22,
				volatility: 0.18,
				sharpeRatio: 0.85,
				currentPrice: 100,
				confidenceScore: 80,
				// Mostly positive spikes with very small downside dips
				returnSeries: [0.05, 0.04, -0.002, 0.06, -0.001, 0.03, 0.07, -0.003, 0.04, 0.05],
			},
			{
				pickId: 2,
				assetId: "B",
				assetName: "Beta",
				assetClass: "bonds",
				expectedReturn: 0.12,
				volatility: 0.08,
				sharpeRatio: 0.68,
				currentPrice: 100,
				confidenceScore: 85,
				returnSeries: [0.01, 0.008, -0.001, 0.012, 0.005, 0.009, 0.011, -0.001, 0.007, 0.01],
			},
		];
		const weights = [
			{ pickId: 1, assetName: "Alpha", assetClass: "listed_stocks", weight: 0.6, expectedReturn: 0.22, riskContribution: 0.7, marginalSharpe: 0.8 },
			{ pickId: 2, assetName: "Beta", assetClass: "bonds", weight: 0.4, expectedReturn: 0.12, riskContribution: 0.3, marginalSharpe: 0.6 },
		];
		const cov = [
			[0.0324, 0.005],
			[0.005, 0.0064],
		];

		const metrics = aiPortfolioOptimizer.computePortfolioMetrics(weights, candidates, cov, 0.065);
		expect(metrics.sortinoRatio).toBeGreaterThan(metrics.sharpeRatio);
	});

	it("tightens shrinkageAlpha alongside maxWeight and covRidge in turbulent regimes", () => {
		aiPortfolioOptimizer.recordOptimizationMetrics({
			sharpeRatio: 1.0,
			volatility: 0.15,
			diversificationRatio: 1.2,
			selfHealed: false,
			riskScore: 30,
			positionsCount: 5,
		});
		aiPortfolioOptimizer.recordOptimizationMetrics({
			sharpeRatio: 0.9,
			volatility: 0.16,
			diversificationRatio: 1.25,
			selfHealed: false,
			riskScore: 35,
			positionsCount: 5,
		});
		aiPortfolioOptimizer.recordOptimizationMetrics({
			sharpeRatio: 1.1,
			volatility: 0.14,
			diversificationRatio: 1.3,
			selfHealed: false,
			riskScore: 28,
			positionsCount: 5,
		});
		telemetryBus.setLatestRegime("high_vol");
		const res = aiPortfolioOptimizer.selfCalibrateRiskParameters();
		expect(res.calibrated).toBe(true);
		const params = aiPortfolioOptimizer.getCalibratedParameters();
		expect(params.maxWeight).toBe(0.18);
		expect(params.covRidge).toBe(5e-4);
		expect(params.shrinkageAlpha).toBe(0.25);
	});
});
