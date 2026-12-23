import { describe, it, expect, beforeEach } from "vitest";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	seedApprovedSignalBoostsForCache,
	seedSignalWeightOverridesForCache,
	invalidateApprovedSignalBoostsCache,
	invalidateSignalWeightOverridesCache,
} from "../services/picks/signal-weight-overrides";
import {
	evaluateChampionChallengerCheckpoint,
	type ChampionChallengerCheckpoint,
} from "../services/engine-learning-orchestrator";
import { scorerCalibrationService } from "../services/scorer-calibration-service";
import {
	alphaDecaySurveillanceEngine,
	evaluateAlphaDecayCounterfactual,
} from "../services/picks/alpha-decay-surveillance-engine";
import {
	calibratePairOuParameters,
	longShortAlgoEngine,
} from "../services/derivatives/long-short-algo-engine";

describe("POTD & Algo Engine P2 — HITL Boosts, Champion/Challenger Rollback & Counterfactuals", () => {
	beforeEach(() => {
		invalidateApprovedSignalBoostsCache();
		invalidateSignalWeightOverridesCache();
	});

	it("keeps HITL offensive signal boosts bounded in (1.0, 1.25], capped at 6 pts, and isolated from defensive penalties", () => {
		const now = new Date().toISOString();
		seedApprovedSignalBoostsForCache({
			roic: { multiplier: 1.2, approvedBy: "admin@fintekpro.com", approvedAt: now, reason: "Strong 90d lift" },
			pe: { multiplier: 1.5, approvedBy: "admin@fintekpro.com", approvedAt: now, reason: "Out of bounds > 1.25" },
			rsi: { multiplier: 0.9, approvedBy: "admin@fintekpro.com", approvedAt: now, reason: "Invalid <= 1.0" },
			piotroskiFScore: { multiplier: 1.25, approvedBy: "admin@fintekpro.com", approvedAt: now, reason: "Top lift" },
			rawQuantScore: { multiplier: 1.25, approvedBy: "admin@fintekpro.com", approvedAt: now, reason: "Top lift" },
		});
		seedSignalWeightOverridesForCache({ rsi: 0.8 });

		// Valid roic boost: round(10 * 0.2) = 2; out-of-bounds pe & rsi rejected
		expect(
			computeApprovedSignalBoost([
				{ signal: "roic", isActive: true, weightPts: 10 },
				{ signal: "pe", isActive: true, weightPts: 15 },
				{ signal: "rsi", isActive: true, weightPts: 8 },
			]),
		).toBe(2);

		// Multiple valid boosts cap strictly at 6 pts
		expect(
			computeApprovedSignalBoost([
				{ signal: "piotroskiFScore", isActive: true, weightPts: 15 },
				{ signal: "rawQuantScore", isActive: true, weightPts: 20 },
			]),
		).toBe(6);

		// Defensive penalty still operates independently on rsi
		expect(
			computeLearnedSignalPenalty([
				{ signal: "rsi", isActive: true, weightPts: 8 },
			]),
		).toBe(2);
	});

	it("evaluates Champion/Challenger checkpoints and restores champion threshold safely on rollback", async () => {
		const cp: ChampionChallengerCheckpoint = {
			checkpointId: "cc-test-1",
			engineId: "pick-of-the-day",
			createdAt: new Date().toISOString(),
			championThreshold: 45,
			challengerThreshold: 47,
			baselineHitRatePct: 60,
			baselineAlphaLiftPct: 3.0,
			baselineClosedCount: 30,
			status: "monitoring",
			triggerReason: "Auto-calibration raised: 45 -> 47",
		};

		// Insufficient new picks -> hold monitoring
		expect(
			evaluateChampionChallengerCheckpoint(cp, { totalClosedPicks: 35, hitRatePct: 48, alphaLiftPct: -2.0 }).decision,
		).toBe("hold_monitoring");

		// Material degradation after >=10 new picks -> rollback
		const rb = evaluateChampionChallengerCheckpoint(cp, { totalClosedPicks: 42, hitRatePct: 52, alphaLiftPct: 1.0 });
		expect(rb.decision).toBe("rollback_to_champion");

		// Sustained outperformance -> promote
		const promo = evaluateChampionChallengerCheckpoint(cp, { totalClosedPicks: 42, hitRatePct: 61, alphaLiftPct: 3.8 });
		expect(promo.decision).toBe("promote_challenger");

		// restoreThreshold clamps into [35, 65] and restores champion value
		const restored = await scorerCalibrationService.restoreThreshold(45, "Unit test rollback", "admin-test");
		expect(restored.restoredThreshold).toBe(45);
		expect(await scorerCalibrationService.getMinThreshold()).toBe(45);
	});

	it("detects premature trailing stops in AlphaDecay counterfactuals and supports ATR-normalized bands", () => {
		// 12 samples where stops choked winners (+6% forward rebound after action)
		const chokedSamples = Array.from({ length: 12 }, (_, i) => ({
			instrumentName: `STOCK_${i}`,
			action: "TIGHTEN_STOPLOSS" as const,
			actionPrice: 100,
			forwardPrice15d: i < 8 ? 106 : 99,
		}));
		const chokedReport = evaluateAlphaDecayCounterfactual(chokedSamples);
		expect(chokedReport.prematureStopRatePct).toBeCloseTo(66.67, 1);
		expect(chokedReport.netCounterfactualAlphaPct).toBeLessThan(0);
		expect(chokedReport.recommendedRetentionFloorPct).toBe(40);

		// 12 samples where tactical exits saved substantial drawdown (-6% forward drop)
		const protectiveSamples = Array.from({ length: 12 }, (_, i) => ({
			instrumentName: `STOCK_${i}`,
			action: "TACTICAL_EXIT" as const,
			actionPrice: 100,
			forwardPrice15d: i < 10 ? 94 : 102,
		}));
		const protectiveReport = evaluateAlphaDecayCounterfactual(protectiveSamples);
		expect(protectiveReport.prematureStopRatePct).toBe(0);
		expect(protectiveReport.netCounterfactualAlphaPct).toBeGreaterThan(1.5);
		expect(protectiveReport.recommendedRetentionFloorPct).toBe(55);

		// ATR-normalized band widens near-stop warning on high-volatility stocks (atrPct = 4% -> nearStop = 3.0%)
		const highVolEval = alphaDecaySurveillanceEngine.evaluate(
			{
				instrumentName: "HIGHVOL",
				category: "listed_stocks",
				recoPrice: 100,
				currentPrice: 102.5,
				targetPrice: 120,
				stoplossPrice: 100,
				recoDate: new Date(Date.now() - 2 * 86_400_000).toISOString(),
				timeHorizon: "medium_term",
			},
			102.5,
			{ atrPct: 4.0, highestPriceSeen: 103, daysHeldOverride: 2 },
		);
		expect(highVolEval.alphaHealthScore).toBeLessThan(100);
	});

	it("calibrates LongShort OU entry Z-score, half-life time-stop multiplier, and bounded slippage bps", () => {
		// Small sample (<6) incubates
		const incubating = calibratePairOuParameters([
			{ pairId: "HDFC/ICICI", converged: false, predictedHalfLifeDays: 8, realizedConvergenceDays: 12, returnPct: -1.5, realizedSlippageBps: 18 },
		]);
		expect(incubating.posture).toBe("incubating");
		expect(incubating.calibratedEntryZScore).toBe(2.0);
		expect(incubating.calibratedSlippageBpsPerLeg).toBe(18);

		// Low convergence rate + slower realized half-life -> raises entry Z and widens time-stop multiplier
		const lagOutcomes = Array.from({ length: 8 }, (_, i) => ({
			pairId: "HDFC/ICICI",
			converged: i < 3,
			predictedHalfLifeDays: 8,
			realizedConvergenceDays: i < 3 ? 12 : 16,
			returnPct: i < 3 ? 1.8 : -1.2,
			realizedSlippageBps: 22,
		}));
		const tightened = calibratePairOuParameters(lagOutcomes);
		expect(tightened.posture).toBe("tightened_entry");
		expect(tightened.calibratedEntryZScore).toBe(2.2);
		expect(tightened.maxTimeStopMultiplier).toBeGreaterThan(2.0);
		expect(tightened.calibratedSlippageBpsPerLeg).toBe(22);

		// Strong convergence (>=10 trades, >=75% WR, positive return) -> relaxes Z-score
		const strongOutcomes = Array.from({ length: 12 }, (_, i) => ({
			pairId: "TCS/INFY",
			converged: i < 10,
			predictedHalfLifeDays: 9,
			realizedConvergenceDays: 8,
			returnPct: i < 10 ? 2.1 : -0.8,
			realizedSlippageBps: 90, // clamped to 40
		}));
		const relaxed = calibratePairOuParameters(strongOutcomes, { entryZScore: 2.2 });
		expect(relaxed.posture).toBe("relaxed_entry");
		expect(relaxed.calibratedEntryZScore).toBe(2.1);
		expect(relaxed.calibratedSlippageBpsPerLeg).toBe(40);

		// Registry round-trip on singleton engine
		longShortAlgoEngine.setPairCalibration("LS-PAIR-HDFCBANK-ICICIBANK", tightened);
		expect(longShortAlgoEngine.getPairCalibration("LS-PAIR-HDFCBANK-ICICIBANK")?.calibratedEntryZScore).toBe(2.2);
	});
});
