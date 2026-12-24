import { describe, it, expect, beforeEach } from "vitest";
import {
	computeLearnedSignalPenalty,
	selectThresholdQualifiedCandidates,
	seedSignalWeightOverridesForCache,
	invalidateSignalWeightOverridesCache,
} from "../services/picks/signal-weight-overrides";
import {
	NOMINAL_SIGNAL_WEIGHTS,
	resolveCategoryBenchmarkReturnPct,
} from "../services/pick-outcome-analyzer";
import {
	computePropClosedLoopLearning,
	getEffectivePropEntryModifiers,
	PROP_OUTCOME_LEARNER_VERSION,
} from "../services/prop-trade-outcome-learner";
import {
	evaluateSignalPathOutcome,
	calibrateAlgoFactorWeights,
	DEFAULT_ALGO_FACTOR_WEIGHTS,
	isIndianSymbol,
	algoSignalEngine,
} from "../services/algo-signal-engine";
import { scorerCalibrationService } from "../services/scorer-calibration-service";
import { POTD_SCORER_DEPENDENT_CATEGORIES } from "../services/engine-learning-orchestrator";

describe("POTD & Algo Engine Learning Upgrades (P0 + P1)", () => {
	beforeEach(() => {
		invalidateSignalWeightOverridesCache();
		scorerCalibrationService.clearProtectiveClamp("compliance-audit-test");
		scorerCalibrationService.clearProtectiveClamp("alpha-gen-test");
		(scorerCalibrationService as unknown as { _cachedThreshold: number | null; _cachedThresholdExpiresAt: number })._cachedThreshold = 45;
		(scorerCalibrationService as unknown as { _cachedThreshold: number | null; _cachedThresholdExpiresAt: number })._cachedThresholdExpiresAt = 0;
	});

	it("selectThresholdQualifiedCandidates filters strictly when minThreshold is provided and preserves all when omitted", () => {
		const candidates = [
			{ id: "a", score: 62 },
			{ id: "b", score: 48 },
			{ id: "c", score: 39 },
		];
		expect(selectThresholdQualifiedCandidates(candidates, (c) => c.score)).toEqual(candidates);
		expect(selectThresholdQualifiedCandidates(candidates, (c) => c.score, 45).map((c) => c.id)).toEqual(["a", "b"]);
		expect(selectThresholdQualifiedCandidates(candidates, (c) => c.score, 70)).toEqual([]);
		expect(selectThresholdQualifiedCandidates(candidates, (c) => c.score, 10, 35).map((c) => c.id)).toEqual(["a", "b", "c"]);
	});

	it("aligns learned signal penalties with exact pick-outcome-analyzer thresholds (PE < 25, F-Score >= 7)", () => {
		seedSignalWeightOverridesForCache({ pe: 0.8, piotroskiFScore: 0.8 });
		// PE = 35 is NOT in the "good" bucket (0 < pe < 25), so penalty MUST be 0
		expect(
			computeLearnedSignalPenalty([
				{ signal: "pe", isActive: 35 > 0 && 35 < 25, weightPts: 15 },
			]),
		).toBe(0);
		// PE = 18 IS in the "good" bucket -> 20% of 15 = 3 pts penalty
		expect(
			computeLearnedSignalPenalty([
				{ signal: "pe", isActive: 18 > 0 && 18 < 25, weightPts: 15 },
			]),
		).toBe(3);
		// F-Score = 7 matches pick-outcome-analyzer >= 7 threshold -> 20% of 15 = 3 pts
		expect(
			computeLearnedSignalPenalty([
				{ signal: "piotroskiFScore", isActive: 7 >= 7, weightPts: 15 },
			]),
		).toBe(3);
	});

	it("resolves asset-class-specific benchmark returns and exposes numeric nominal weights", () => {
		expect(resolveCategoryBenchmarkReturnPct("listed_stocks", 30, 4.25)).toBeCloseTo(4.25, 4);
		expect(resolveCategoryBenchmarkReturnPct("bonds", 365, 18.0)).toBeCloseTo(7.0, 2);
		expect(resolveCategoryBenchmarkReturnPct("fixed_deposits", 365, 18.0)).toBeCloseTo(7.0, 2);
		expect(resolveCategoryBenchmarkReturnPct("sgb", 365, 18.0)).toBeCloseTo(9.0, 2);
		expect(resolveCategoryBenchmarkReturnPct("global_stocks", 365, 18.0)).toBeCloseTo(10.0, 2);
		expect(resolveCategoryBenchmarkReturnPct("reits_invits", 365, 18.0)).toBeCloseTo(8.5, 2);
		expect(resolveCategoryBenchmarkReturnPct("currency_derivatives", 365, 18.0)).toBeCloseTo(6.8, 2);
		expect(NOMINAL_SIGNAL_WEIGHTS.pe).toBe(15);
		expect(NOMINAL_SIGNAL_WEIGHTS.ytm).toBe(25);
		expect(NOMINAL_SIGNAL_WEIGHTS.returns3y).toBe(25);
	});

	it("uses FIFO lot attribution, computes source/regime multipliers, and clamps TCA slippage in PropTradeOutcomeLearner", () => {
		const t0 = new Date("2026-12-01T09:30:00Z").getTime();
		const mk = (i: number, overrides: Record<string, unknown>) => ({
			engineId: "potd-tactical-alpha",
			symbol: "RELIANCE",
			action: "BUY",
			totalCharges: "10.00",
			netPnl: null,
			signalRationale: "Entry",
			factorsConsidered: [] as string[],
			executedAt: new Date(t0 + i * 60_000),
			...overrides,
		});

		const trades = [
			// Scaled FIFO entries: lot 1 from NATIVE_DAILY_PICKS, lot 2 from STRATEGY_FALLBACK
			mk(1, { factorsConsidered: ["native_daily_picks", "intraday_regime:TRENDING_CALM"] }),
			mk(2, { factorsConsidered: ["strategy_differentiated_fallback", "intraday_regime:CHOPPY_ROTATION"] }),
			// Exit 1 inherits lot 1 (NATIVE_DAILY_PICKS, win)
			mk(3, { action: "SELL", netPnl: "1500.00", signalRationale: "Target achieved", factorsConsidered: ["live_ltp_exit"] }),
			// Exit 2 inherits lot 2 (STRATEGY_FALLBACK, loss)
			mk(4, { action: "SELL", netPnl: "-800.00", signalRationale: "Stop-loss triggered", factorsConsidered: ["live_ltp_exit"] }),
			// 4 losing STRATEGY_FALLBACK exits in CHOPPY_ROTATION to trigger throttling
			...Array.from({ length: 4 }, (_, k) =>
				mk(10 + k * 2, {
					symbol: `STK${k}`,
					factorsConsidered: ["strategy_differentiated_fallback", "intraday_regime:CHOPPY_ROTATION"],
				}),
			),
			...Array.from({ length: 4 }, (_, k) =>
				mk(11 + k * 2, {
					symbol: `STK${k}`,
					action: "SELL",
					netPnl: "-600.00",
					signalRationale: "Stop-loss triggered",
					factorsConsidered: ["live_ltp_exit"],
				}),
			),
		];

		const report = computePropClosedLoopLearning({
			trades,
			engineIds: ["potd-tactical-alpha", "long-short-derivatives"],
			avgSlippageBySegment: { NSE_EQ: 28, NSE_FO: 80, US_EQ: 12 },
		});

		expect(report.engine_version).toBe(PROP_OUTCOME_LEARNER_VERSION);
		// FIFO verified: native_daily_picks closed 1 profitable trade; strategy_fallback closed 5 losing trades
		const nativeBucket = report.bySignalSource.find((b) => b.bucket === "NATIVE_DAILY_PICKS");
		const fallbackBucket = report.bySignalSource.find((b) => b.bucket === "STRATEGY_FALLBACK");
		expect(nativeBucket?.closedCount).toBe(1);
		expect(nativeBucket?.netPnlInr).toBeCloseTo(1500, 2);
		expect(fallbackBucket?.closedCount).toBe(5);
		expect(fallbackBucket?.netPnlInr).toBeLessThan(0);

		expect(report.signalSourceMultipliers.STRATEGY_FALLBACK).toBe(0.55);
		expect(report.regimeMultipliers.CHOPPY_ROTATION).toBe(0.7);
		expect(report.effectiveSlippageBpsBySegment.NSE_EQ).toBe(28);
		expect(report.effectiveSlippageBpsBySegment.NSE_FO).toBe(50); // clamped at 50 bps
		expect(report.effectiveSlippageBpsBySegment.US_EQ).toBe(12);
		expect(report.byEngine["potd-tactical-alpha"].sampleConfidence).toBeCloseTo(6 / 12, 2);

		const mods = getEffectivePropEntryModifiers(report, {
			engineId: "potd-tactical-alpha",
			signalSource: "STRATEGY_FALLBACK",
			regime: "CHOPPY_ROTATION",
			segment: "NSE_EQ",
		});
		expect(mods.signalSourceMultiplier).toBe(0.55);
		expect(mods.regimeMultiplier).toBe(0.7);
		expect(mods.combinedMultiplier).toBeGreaterThanOrEqual(0.4);
		expect(mods.combinedMultiplier).toBeLessThanOrEqual(1.15);
		expect(mods.effectiveSlippageBps).toBe(28);
	});

	it("evaluates path-dependent OHLC signal outcomes (including conservative stop-first tie-break) and calibrates bounded factor weights", () => {
		// Same-bar hit of both target & stop -> conservative stoploss_hit
		const tieBreak = evaluateSignalPathOutcome(
			{ signal: "buy", entryPrice: 100, targetPrice: 110, stopLossPrice: 95 },
			[{ h: 115, l: 94, c: 108 }],
		);
		expect(tieBreak.outcome).toBe("stoploss_hit");
		expect(tieBreak.hit).toBe(false);
		expect(tieBreak.returnPct).toBeCloseTo(-5, 2);

		// Target hit first on buy
		const targetWin = evaluateSignalPathOutcome(
			{ signal: "buy", entryPrice: 100, targetPrice: 110, stopLossPrice: 95 },
			[
				{ h: 105, l: 97, c: 104 },
				{ h: 111, l: 103, c: 109 },
			],
		);
		expect(targetWin.outcome).toBe("target_hit");
		expect(targetWin.hit).toBe(true);
		expect(targetWin.returnPct).toBeCloseTo(10, 2);

		// Sell signal target hit
		const sellWin = evaluateSignalPathOutcome(
			{ signal: "sell", entryPrice: 200, targetPrice: 180, stopLossPrice: 210 },
			[{ h: 205, l: 179, c: 185 }],
		);
		expect(sellWin.outcome).toBe("target_hit");
		expect(sellWin.hit).toBe(true);
		expect(sellWin.returnPct).toBeCloseTo(10, 2);

		// Small sample (<15) holds weights unchanged
		const held = calibrateAlgoFactorWeights(
			Array.from({ length: 10 }, () => ({ hit: true, signal: "buy" as const, factors: { smaScore: 0.8, rsiScore: 0.5, momentumScore: 0.6 } })),
		);
		expect(held).toEqual(DEFAULT_ALGO_FACTOR_WEIGHTS);

		// Large sample (>=15) shifts weights within [0.15, 0.55] and preserves sum === 1.0
		const calibrated = calibrateAlgoFactorWeights(
			Array.from({ length: 20 }, (_, i) => ({
				hit: i < 18,
				signal: "buy" as const,
				factors: { smaScore: 0.8, rsiScore: i < 4 ? 0.5 : -0.5, momentumScore: 0.6 },
			})),
		);
		expect(calibrated.sma).toBeGreaterThan(DEFAULT_ALGO_FACTOR_WEIGHTS.sma);
		expect(calibrated.sma).toBeLessThanOrEqual(0.55);
		expect(calibrated.rsi).toBeGreaterThanOrEqual(0.15);
		expect(calibrated.momentum).toBeGreaterThanOrEqual(0.15);
		expect(calibrated.sma + calibrated.rsi + calibrated.momentum).toBeCloseTo(1.0, 3);
	});

	it("uses INR-scaled notional sizing for NSE/BSE symbols and USD sizing for US symbols", () => {
		expect(isIndianSymbol("RELIANCE")).toBe(true);
		expect(isIndianSymbol("AAPL")).toBe(false);
		const bars = Array.from({ length: 55 }, (_, i) => ({
			c: 100 + i * 0.8,
			h: 102 + i * 0.8,
			l: 99 + i * 0.8,
			v: 100000,
		}));
		const compute = (algoSignalEngine as unknown as {
			_computeSignal: (symbol: string, b: typeof bars, risk: string) => { suggestedNotional: number } | null;
		})._computeSignal.bind(algoSignalEngine);
		const inSig = compute("RELIANCE", bars, "moderate");
		const usSig = compute("AAPL", bars, "moderate");
		expect(inSig?.suggestedNotional).toBe(50000);
		expect(usSig?.suggestedNotional).toBe(1000);
	});

	it("isolates non-POTD protective clamps while keeping Alpha Generation clamps active on POTD", async () => {
		expect(POTD_SCORER_DEPENDENT_CATEGORIES.has("Alpha Generation")).toBe(true);
		expect(POTD_SCORER_DEPENDENT_CATEGORIES.has("Compliance")).toBe(false);
		expect(POTD_SCORER_DEPENDENT_CATEGORIES.has("Transaction")).toBe(false);

		// Isolated non-POTD engine does NOT elevate global POTD scorer floor
		scorerCalibrationService.setProtectiveClamp("compliance-audit-test", 5, "Isolated compliance drift", {
			affectsPotdScorer: false,
		});
		expect(await scorerCalibrationService.getEffectiveThreshold()).toBe(45);

		// POTD-dependent engine DOES elevate global POTD scorer floor (+5 -> 50)
		scorerCalibrationService.setProtectiveClamp("alpha-gen-test", 5, "Alpha engine drift", {
			affectsPotdScorer: true,
		});
		expect(await scorerCalibrationService.getEffectiveThreshold()).toBe(50);
	});

	it("classifies NSE safe-haven ETFs as Indian, supports region-split factor weights, and scores constructive trend-aligned RSI", () => {
		expect(isIndianSymbol("GOLDBEES")).toBe(true);
		expect(isIndianSymbol("GSEC10IETF")).toBe(true);
		expect(isIndianSymbol("LIQUIDBEES")).toBe(true);
		expect(isIndianSymbol("MID150BEES")).toBe(true);

		expect(algoSignalEngine.getCalibratedFactorWeightsSync("india")).toEqual(DEFAULT_ALGO_FACTOR_WEIGHTS);
		expect(algoSignalEngine.getCalibratedFactorWeightsSync("us")).toEqual(DEFAULT_ALGO_FACTOR_WEIGHTS);

		const bars = Array.from({ length: 55 }, (_, i) => {
			// Gentle uptrend with mild alternating pullbacks keeping RSI in constructive 52–65 zone
			const wave = i % 3 === 0 ? -0.9 : 1.0;
			const c = 100 + i * 0.45 + wave;
			return { c, h: c + 1.2, l: c - 1.2, v: 100_000 };
		});
		const compute = (algoSignalEngine as unknown as {
			_computeSignal: (
				symbol: string,
				b: typeof bars,
				risk: string,
			) => { factors: { rsi14: number; rsiScore: number; smaScore: number } } | null;
		})._computeSignal.bind(algoSignalEngine);
		const sig = compute("MID150BEES", bars, "moderate");
		expect(sig).not.toBeNull();
		expect(sig!.factors.rsi14).toBeGreaterThanOrEqual(45);
		expect(sig!.factors.rsi14).toBeLessThanOrEqual(68);
		expect(sig!.factors.rsiScore).toBeGreaterThan(0);
	});
});
