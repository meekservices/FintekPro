import { describe, expect, it } from "vitest";
import { algoSignalEngine, isSignalMatureForOutcomeGrading } from "../services/algo-signal-engine";
import {
	evaluateSpreadExpectancyGate,
	isExpiryDayNewOptionEntryBlocked,
	normalizeRoicPercent,
} from "../services/prop-algo-paper-engine";
import { sanitizeClosedPickReturnPct } from "../services/pick-outcome-analyzer";
import { evaluateChampionChallengerCheckpoint } from "../services/engine-learning-orchestrator";

describe("Dec 31 Engine Improvements (P0–P2)", () => {
	describe("isSignalMatureForOutcomeGrading", () => {
		it("grades decisive target_hit and stoploss_hit outcomes immediately", () => {
			expect(
				isSignalMatureForOutcomeGrading({
					outcome: "target_hit",
					createdAt: new Date("2026-12-31T08:00:00Z"),
					postEntryBarCount: 0,
					nowMs: new Date("2026-12-31T09:00:00Z").getTime(),
				}),
			).toBe(true);
			expect(
				isSignalMatureForOutcomeGrading({
					outcome: "stoploss_hit",
					createdAt: new Date("2026-12-31T08:00:00Z"),
					postEntryBarCount: 0,
					nowMs: new Date("2026-12-31T09:00:00Z").getTime(),
				}),
			).toBe(true);
		});

		it("skips immature open_or_expired signals under 48h and <3 post-entry bars", () => {
			expect(
				isSignalMatureForOutcomeGrading({
					outcome: "open_or_expired",
					createdAt: new Date("2026-12-30T10:00:00Z"),
					postEntryBarCount: 1,
					nowMs: new Date("2026-12-31T10:00:00Z").getTime(),
				}),
			).toBe(false);
		});

		it("grades open_or_expired signals once >=48h old or >=3 post-entry bars accrue", () => {
			expect(
				isSignalMatureForOutcomeGrading({
					outcome: "open_or_expired",
					createdAt: new Date("2026-12-29T09:00:00Z"),
					postEntryBarCount: 1,
					nowMs: new Date("2026-12-31T10:00:00Z").getTime(),
				}),
			).toBe(true);
			expect(
				isSignalMatureForOutcomeGrading({
					outcome: "open_or_expired",
					createdAt: new Date("2026-12-30T20:00:00Z"),
					postEntryBarCount: 3,
					nowMs: new Date("2026-12-31T10:00:00Z").getTime(),
				}),
			).toBe(true);
		});
	});

	describe("isExpiryDayNewOptionEntryBlocked", () => {
		it("allows entries on Thursday 14:29 IST and non-Thursday 15:00 IST", () => {
			// 2026-12-31 is Thursday; 08:59 UTC = 14:29 IST
			expect(isExpiryDayNewOptionEntryBlocked(new Date("2026-12-31T08:59:00.000Z"))).toBe(false);
			// 2026-12-30 is Wednesday; 09:30 UTC = 15:00 IST
			expect(isExpiryDayNewOptionEntryBlocked(new Date("2026-12-30T09:30:00.000Z"))).toBe(false);
		});

		it("blocks new option spread entries on Thursday >= 14:30 IST", () => {
			// 09:00 UTC = 14:30 IST, 09:30 UTC = 15:00 IST
			expect(isExpiryDayNewOptionEntryBlocked(new Date("2026-12-31T09:00:00.000Z"))).toBe(true);
			expect(isExpiryDayNewOptionEntryBlocked(new Date("2026-12-31T09:30:28.000Z"))).toBe(true);
		});
	});

	describe("evaluateSpreadExpectancyGate (Iron Condor & credit POP floor)", () => {
		it("rejects weak 4-leg Iron Condor with POP 50% or sub-₹400 E_net", () => {
			const weakPop = evaluateSpreadExpectancyGate({
				legs: [
					{ side: "buy", qty: 150, estimatedPremium: 40 },
					{ side: "buy", qty: 150, estimatedPremium: 50 },
					{ side: "sell", qty: 150, estimatedPremium: 63 },
					{ side: "sell", qty: 150, estimatedPremium: 81 },
				],
				popPct: 50,
				maxProfitInr: 8100,
				maxLossInr: 6900,
				structureType: "NET_CREDIT",
			});
			expect(weakPop.passed).toBe(false);
			expect(weakPop.reason).toContain("POP 50%");

			const lowEv = evaluateSpreadExpectancyGate({
				legs: [
					{ side: "buy", qty: 150, estimatedPremium: 40 },
					{ side: "buy", qty: 150, estimatedPremium: 50 },
					{ side: "sell", qty: 150, estimatedPremium: 63 },
					{ side: "sell", qty: 150, estimatedPremium: 81 },
				],
				popPct: 60,
				maxProfitInr: 3200,
				maxLossInr: 4000,
				structureType: "NET_CREDIT",
			});
			expect(lowEv.passed).toBe(false);
		});

		it("passes healthy 4-leg Iron Condor with POP >= 58% and strong E_net", () => {
			const strongCondor = evaluateSpreadExpectancyGate({
				legs: [
					{ side: "buy", qty: 150, estimatedPremium: 18 },
					{ side: "buy", qty: 150, estimatedPremium: 20 },
					{ side: "sell", qty: 150, estimatedPremium: 55 },
					{ side: "sell", qty: 150, estimatedPremium: 60 },
				],
				popPct: 76,
				maxProfitInr: 11550,
				maxLossInr: 3450,
				structureType: "NET_CREDIT",
			});
			expect(strongCondor.passed).toBe(true);
			expect(strongCondor.expectedValueNetInr).toBeGreaterThanOrEqual(400);
		});
	});

	describe("sanitizeClosedPickReturnPct (derivatives & additional categories)", () => {
		it("rejects legacy derivative lot-size outliers while allowing realistic F&O returns", () => {
			expect(sanitizeClosedPickReturnPct("derivatives", 4416.44)).toMatchObject({
				valid: false,
				reason: "derivative_lot_size_or_quote_outlier",
			});
			expect(sanitizeClosedPickReturnPct("derivatives", -109.55)).toMatchObject({
				valid: false,
				reason: "derivative_lot_size_or_quote_outlier",
			});
			expect(sanitizeClosedPickReturnPct("derivatives", 32.5)).toEqual({
				valid: true,
				value: 32.5,
			});
			expect(sanitizeClosedPickReturnPct("derivatives", -45.0)).toEqual({
				valid: true,
				value: -45.0,
			});
		});

		it("rejects >150% outliers on commodities, reits_invits, bonds, sgb, unlisted, pre_ipo", () => {
			for (const cat of ["commodities", "reits_invits", "bonds", "sgb", "unlisted", "pre_ipo"]) {
				expect(sanitizeClosedPickReturnPct(cat, 210)).toMatchObject({
					valid: false,
					reason: "outlier_return_anomaly",
				});
			}
		});
	});

	describe("evaluateChampionChallengerCheckpoint", () => {
		it("uses closedSinceCheckpointCount to unblock promotion/rollback when rolling 90d count shrinks", () => {
			const res = evaluateChampionChallengerCheckpoint(
				{
					checkpointId: "cc-test-1",
					engineId: "potd",
					createdAt: "2026-12-25T00:00:00.000Z",
					championThreshold: 75,
					challengerThreshold: 65,
					baselineHitRatePct: 48,
					baselineAlphaLiftPct: 1.2,
					baselineClosedCount: 759,
					status: "monitoring",
					triggerReason: "test",
				},
				{
					totalClosedPicks: 745, // Rolling 90d window dropped by 14
					hitRatePct: 50.5,
					alphaLiftPct: 2.1,
					closedSinceCheckpointCount: 14, // 14 picks closed AFTER Dec 25
				},
			);
			expect(res.deltaClosed).toBe(14);
			expect(res.decision).toBe("promote_challenger");
		});
	});

	describe("normalizeRoicPercent", () => {
		it("converts decimal ratios to percent while preserving percentage inputs", () => {
			expect(normalizeRoicPercent(0.203)).toBe(20.3);
			expect(normalizeRoicPercent("0.185")).toBe(18.5);
			expect(normalizeRoicPercent(22.4)).toBe(22.4);
			expect(normalizeRoicPercent(null)).toBe(0);
			expect(normalizeRoicPercent(-0.1)).toBe(0);
		});
	});

	describe("AlgoSignalEngine Indian symbol scope safety", () => {
		it("does not throw ReferenceError for Indian NSE symbols in generateSignals", async () => {
			await expect(
				algoSignalEngine.generateSignals(["RELIANCE"], null, "moderate", "short"),
			).resolves.toSatisfy((res: unknown) => Array.isArray(res));
		});
	});
});
