/**
 * @file algo-p1-microstructure-upgrades.test.ts
 * @description Unit tests for P1 Algo Microstructure & Derivatives Data Upgrades (prop-paper-v2.4.0):
 *  1. Upstox L1/L5 bid-ask spread, orderbook depth notional, VWAP, & circuit band proximity
 *  2. Orderbook-aware dynamic slippage & wide-spread veto gate
 *  3. Intraday 30m EMA/RSI + session VWAP multi-timeframe confirmation
 *  4. Official NSE fo_secban.csv parser & extended Exchange Surveillance Gate
 *  5. Deterministic derivativesService.getFuturesData() fallback (zero Math.random)
 *  6. 4-Quadrant OI buildup alignment & option-spread pivot against opposing buildup
 */

import { describe, expect, it } from "vitest";
import { computeOrderbookMicrostructure } from "../services/upstox-market-data-service";
import { evaluateIntraday30mVwapConfirmation } from "../services/algo-signal-engine";
import {
	derivativesService,
	parseNseFoSecBanCsv,
} from "../services/derivatives-service";
import { evaluateExchangeSurveillanceGate } from "../services/picks-data-quality-sentinel";
import {
	PROP_PAPER_ENGINE_VERSION,
	buildSequencedOptionSpreadBasket,
	computeOrderbookAwareSlippageBps,
	evaluateFnoOiBuildupAlignment,
} from "../services/prop-algo-paper-engine";

describe("P1 Algo Microstructure & Derivatives Data Upgrades (prop-paper-v2.4.0)", () => {
	it("1. computes L1 spread bps, top-5 depth notional, session VWAP, and circuit band proximity", () => {
		const micro = computeOrderbookMicrostructure({
			lastPrice: 100.0,
			averagePrice: 99.45,
			depthBuy: [
				{ price: 99.95, quantity: 100 },
				{ price: 99.9, quantity: 200 },
			],
			depthSell: [
				{ price: 100.05, quantity: 150 },
				{ price: 100.1, quantity: 250 },
			],
			lowerCircuitLimit: 90,
			upperCircuitLimit: 100.4,
		});

		expect(micro.vwap).toBe(99.45);
		expect(micro.bid_price).toBe(99.95);
		expect(micro.ask_price).toBe(100.05);
		expect(micro.spread_bps).toBeCloseTo(10, 2);
		expect(micro.top5_bid_notional).toBe(29975);
		expect(micro.top5_ask_notional).toBe(40032.5);
		expect(micro.pct_from_circuit_band).toBeCloseTo(0.4, 3);
	});

	it("2. enforces orderbook-aware slippage scaling and wide-spread / cash-park vetoes", () => {
		const tight = computeOrderbookAwareSlippageBps({
			symbol: "RELIANCE",
			baseSlippageBps: 20,
			spreadBps: 8,
			orderNotionalInr: 100_000,
			top5AskNotionalInr: 2_000_000,
		});
		expect(tight.allowed).toBe(true);
		expect(tight.depthImpactBps).toBe(0);
		expect(tight.effectiveSlippageBps).toBe(12); // clamped floor 0.6 * 20 bps

		const depthImpact = computeOrderbookAwareSlippageBps({
			symbol: "MIDCAPSTOCK",
			baseSlippageBps: 20,
			spreadBps: 24,
			orderNotionalInr: 250_000,
			top5AskNotionalInr: 250_000,
		});
		expect(depthImpact.allowed).toBe(true);
		expect(depthImpact.depthImpactBps).toBeCloseTo(15, 2);
		expect(depthImpact.effectiveSlippageBps).toBeCloseTo(30, 2); // 12 + 15 + 3

		const wideEquity = computeOrderbookAwareSlippageBps({
			symbol: "ILLIQUID",
			baseSlippageBps: 20,
			spreadBps: 90,
		});
		expect(wideEquity.allowed).toBe(false);

		const wideCashPark = computeOrderbookAwareSlippageBps({
			symbol: "LIQUIDBEES",
			baseSlippageBps: 10,
			spreadBps: 55,
			isDefensiveCashPark: true,
			isLowVolEtf: true,
		});
		expect(wideCashPark.allowed).toBe(false);
		expect(wideCashPark.maxAllowedSpreadBps).toBe(50);
	});

	it("3. evaluates intraday 30m EMA/RSI & session VWAP extension penalties and bonuses", () => {
		// Overextended spike > 1.5x ATR above VWAP penalizes BUY confidence
		const overextended = evaluateIntraday30mVwapConfirmation({
			direction: "buy",
			currentPrice: 105,
			dailyAtr14: 2,
			sessionVwap: 100,
			bars30m: Array.from({ length: 24 }, (_, idx) => ({
				timestamp: `2026-12-24T${String(9 + Math.floor(idx / 2)).padStart(2, "0")}:${idx % 2 === 0 ? "15" : "45"}:00+05:30`,
				h: 98 + idx * 0.35,
				l: 97 + idx * 0.35,
				c: 97.5 + idx * 0.35,
				v: 10_000,
			})),
		});
		expect(overextended.vwapExtensionAtr).toBe(2.5);
		expect(overextended.confidenceDelta).toBeLessThanOrEqual(-12);

		// Constructive bullish 30m structure hugging VWAP grants +5 bonus
		const constructive = evaluateIntraday30mVwapConfirmation({
			direction: "buy",
			currentPrice: 101.2,
			dailyAtr14: 3,
			sessionVwap: 100.5,
			bars30m: Array.from({ length: 24 }, (_, idx) => ({
				timestamp: `2026-12-24T${String(9 + Math.floor(idx / 2)).padStart(2, "0")}:${idx % 2 === 0 ? "15" : "45"}:00+05:30`,
				h: 99 + idx * 0.1 + (idx % 2 === 0 ? 0.6 : 0.2),
				l: 98 + idx * 0.1,
				c: 98.5 + idx * 0.1 + (idx % 2 === 0 ? 0.35 : -0.15),
				v: 15_000,
			})),
		});
		expect(constructive.intraday30mTrend).toBe("BULLISH");
		expect(constructive.confidenceDelta).toBe(5);

		// Wide L1 spread deducts an additional 6 pts
		const wideSpread = evaluateIntraday30mVwapConfirmation({
			direction: "buy",
			currentPrice: 100.2,
			dailyAtr14: 3,
			sessionVwap: 100,
			spreadBps: 80,
		});
		expect(wideSpread.confidenceDelta).toBe(-6);
	});

	it("4. parses official NSE fo_secban.csv and enforces ban, MWPL, & spread vetoes", () => {
		const sampleCsv = [
			"Securities in Ban For Trade Date 24-DEC-2026:",
			"1,BANDHANBNK",
			"2,HINDCOPPER",
			"3,SAIL",
			"4,NIL",
		].join("\n");
		const banned = parseNseFoSecBanCsv(sampleCsv);
		expect(banned.has("BANDHANBNK")).toBe(true);
		expect(banned.has("HINDCOPPER")).toBe(true);
		expect(banned.has("SAIL")).toBe(true);
		expect(banned.has("NIL")).toBe(false);
		expect(banned.has("NIFTY")).toBe(false);

		const banVeto = evaluateExchangeSurveillanceGate({
			isFnoSegment: true,
			fnoBanned: true,
			spreadBps: 90,
			maxSpreadBps: 65,
		});
		expect(banVeto.passed).toBe(false);
		expect(banVeto.vetoReasons).toContain("NSE_FNO_BAN_PERIOD_VETO");
		expect(banVeto.vetoReasons).toContain("ORDERBOOK_WIDE_SPREAD_VETO");

		const mwplWarn = evaluateExchangeSurveillanceGate({
			isFnoSegment: true,
			mwplPct: 90,
		});
		expect(mwplWarn.passed).toBe(false);
		expect(mwplWarn.vetoReasons).toContain("NSE_FNO_MWPL_PRE_BAN_VETO");
	});

	it("5. guarantees deterministic futures fallback with zero randomness", async () => {
		const r1 = await derivativesService.getFuturesData("NIFTY");
		const r2 = await derivativesService.getFuturesData("NIFTY");
		expect(r1.length).toBeGreaterThan(0);
		expect(r1).toEqual(r2);
		for (const row of r1) {
			expect(row.dataSource).not.toBe("synthetic");
		}
	});

	it("6. aligns F&O entries with 4-quadrant OI buildup and pivots opposing option spreads", () => {
		expect(PROP_PAPER_ENGINE_VERSION).toBe("prop-paper-v2.4.0");

		const opposingFo = evaluateFnoOiBuildupAlignment({
			symbol: "NIFTY",
			segment: "NSE_FO",
			proposedDirection: "BULLISH",
			priceChangePct: -0.6,
			oiChangePct: 4.5,
			buildup: "SHORT_BUILDUP",
		});
		expect(opposingFo.allowed).toBe(false);
		expect(opposingFo.pivotToNeutralOrOpposite).toBe(true);

		const severeEqVeto = evaluateFnoOiBuildupAlignment({
			symbol: "HDFCBANK",
			segment: "NSE_EQ",
			proposedDirection: "BULLISH",
			priceChangePct: -1.4,
			oiChangePct: 7.2,
			buildup: "SHORT_BUILDUP",
		});
		expect(severeEqVeto.allowed).toBe(false);

		const alignedFo = evaluateFnoOiBuildupAlignment({
			symbol: "NIFTY",
			segment: "NSE_FO",
			proposedDirection: "BEARISH",
			priceChangePct: -0.8,
			oiChangePct: 3.1,
			buildup: "SHORT_BUILDUP",
		});
		expect(alignedFo.allowed).toBe(true);
		expect(alignedFo.sizingMultiplier).toBe(1.08);

		// Mild bullish spot (+0.5%) opposed by fresh SHORT_BUILDUP must pivot to Iron Condor
		const pivotedCondor = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: 0.5,
			availableCapitalInr: 250_000,
			regime: "TRENDING_CALM",
			oiBuildup: "SHORT_BUILDUP",
		});
		expect(pivotedCondor.strategyName).toBe("Iron Condor");

		// Stronger bullish spot (+1.4%) opposed by fresh SHORT_BUILDUP pivots to Bear Call Credit Spread
		const pivotedBearCall = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: 1.4,
			availableCapitalInr: 250_000,
			regime: "TRENDING_CALM",
			oiBuildup: "SHORT_BUILDUP",
		});
		expect(pivotedBearCall.strategyName).toBe("Bear Call Credit Spread");
	});
});
