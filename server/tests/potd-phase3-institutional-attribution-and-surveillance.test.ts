import { describe, expect, it } from "vitest";
import { computeInstitutionalTearsheet } from "../services/pick-outcome-analyzer";
import { evaluateMacroHysteresis } from "../services/picks/macro-regime-classifier";
import {
	detectMadPriceOutlier,
	checkQuoteFreshnessSla,
	detectUnadjustedSplitShock,
	evaluateExchangeSurveillanceGate,
} from "../services/picks-data-quality-sentinel";

describe("Phase 3 Institutional Attribution, Macro Hysteresis & Surveillance (P2)", () => {
	describe("3.1 Institutional Performance Tearsheet", () => {
		it("computes Sharpe, Sortino, Information Ratio, Max Drawdown, Profit Factor, Expectancy, and N>=30 significance", () => {
			const samples = Array.from({ length: 36 }, (_, i) => ({
				returnPct: i % 4 === 0 ? -3.0 : 6.5,
				benchmarkReturnPct: 0.8,
				daysHeld: 15,
				status: i % 4 === 0 ? "stoploss_hit" : "target_hit",
			}));
			const sheet = computeInstitutionalTearsheet(samples);
			expect(sheet.sampleSize).toBe(36);
			expect(sheet.minimumSampleMet).toBe(true);
			expect(sheet.sharpeRatio).toBeGreaterThan(1);
			expect(sheet.sortinoRatio).toBeGreaterThan(1);
			expect(sheet.informationRatio).toBeGreaterThan(1);
			expect(sheet.profitFactor).toBeGreaterThan(3);
			expect(sheet.expectancyPct).toBeGreaterThan(3);
			expect(sheet.maxDrawdownPct).toBeGreaterThan(0);
			expect(sheet.isStatisticallySignificant).toBe(true);
		});
	});

	describe("3.2 Macro Regime EWMA Hysteresis & Crash Fast-Track", () => {
		it("holds previous regime inside dead-band and requires 3-session persistence outside dead-band", () => {
			const deadBand = evaluateMacroHysteresis({
				previousRegime: "GOLDILOCKS",
				candidateRegime: "DEFLATION",
				consecutiveCandidateSessions: 0,
				indiaVix: 16,
				growthScore: -3,
				inflationPressure: 5,
			});
			expect(deadBand.effectiveRegime).toBe("GOLDILOCKS");
			expect(deadBand.transitionConfirmed).toBe(false);

			const session1 = evaluateMacroHysteresis({
				previousRegime: "GOLDILOCKS",
				candidateRegime: "DEFLATION",
				consecutiveCandidateSessions: 0,
				indiaVix: 21,
				growthScore: -25,
				inflationPressure: 5,
			});
			expect(session1.effectiveRegime).toBe("GOLDILOCKS");
			expect(session1.consecutiveCandidateSessions).toBe(1);

			const session3 = evaluateMacroHysteresis({
				previousRegime: "GOLDILOCKS",
				candidateRegime: "DEFLATION",
				consecutiveCandidateSessions: 2,
				indiaVix: 21,
				growthScore: -25,
				inflationPressure: 5,
			});
			expect(session3.effectiveRegime).toBe("DEFLATION");
			expect(session3.transitionConfirmed).toBe(true);
		});

		it("triggers instant crash fast-track override when India VIX > 28", () => {
			const crash = evaluateMacroHysteresis({
				previousRegime: "GOLDILOCKS",
				candidateRegime: "GOLDILOCKS",
				consecutiveCandidateSessions: 0,
				indiaVix: 31.5,
				growthScore: -10,
				inflationPressure: 22,
			});
			expect(crash.fastTrackCrashOverride).toBe(true);
			expect(crash.effectiveRegime).toBe("STAGFLATION");
		});
	});

	describe("3.3 MAD Outlier, Quote Freshness SLA, Split Guard & ASM/GSM Surveillance", () => {
		it("detects MAD price outliers, stale intraday quotes, unadjusted 1:2/1:5 splits, and ASM/GSM vetoes", () => {
			const mad = detectMadPriceOutlier(2500, [1000, 1010, 1005, 995, 1008]);
			expect(mad.isOutlier).toBe(true);
			expect(mad.modifiedZScore).toBeGreaterThan(3.5);

			const staleIntraday = checkQuoteFreshnessSla(
				new Date(Date.now() - 25 * 60_000).toISOString(),
				true,
			);
			expect(staleIntraday.fresh).toBe(false);

			const split = detectUnadjustedSplitShock(2000, 1005);
			expect(split.suspectedSplit).toBe(true);
			expect(split.impliedRatio).toBe(2);

			const asmVeto = evaluateExchangeSurveillanceGate({
				asmStage: 2,
				gsmStage: 0,
				pctFromCircuitBand: 0.3,
			});
			expect(asmVeto.passed).toBe(false);
			expect(asmVeto.vetoReasons).toContain("EXCHANGE_ASM_STAGE_2_VETO");
			expect(asmVeto.vetoReasons).toContain("EXCHANGE_CIRCUIT_BAND_PROXIMITY_VETO");
		});
	});
});
