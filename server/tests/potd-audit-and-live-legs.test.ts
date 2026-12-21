import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { formatPickForRole } from "../services/advisory-output-formatter";
import { computeDynamicInstrumentSignal } from "@shared/pick-signals";
import {
	derivativesService,
	normalizeOptionExpiryIso,
} from "../services/derivatives-service";
import {
	DerivativeStrategy,
	STRATEGY_CATALOGUE,
} from "../services/picks/derivative-strategy";
import { isValidEtfInstrument } from "../services/picks/etf-strategy";
import { STATIC_MCX_BASELINE_PRICES } from "../services/picks/commodity-strategy";
import { auditLivePickRecords } from "../services/picks-data-quality-sentinel";

describe("POTD Audit Fixes & Live Derivative Leg Pricing", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it("normalizeOptionExpiryIso converts ISO and NSE dd-Mon-yyyy formats to YYYY-MM-DD", () => {
		expect(normalizeOptionExpiryIso("2027-01-25")).toBe("2027-01-25");
		expect(normalizeOptionExpiryIso("2027-01-25T15:30:00+05:30")).toBe("2027-01-25");
		expect(normalizeOptionExpiryIso("25-Jan-2027")).toBe("2027-01-25");
		expect(normalizeOptionExpiryIso("9-Dec-2026")).toBe("2026-12-09");
		expect(normalizeOptionExpiryIso("")).toBeNull();
	});

	it("formatPickForRole preserves dynamic DTE, pop, expiryDate, productType, and live leg fields", () => {
		const futureExpiry = new Date(Date.now() + 35 * 86400000).toISOString().split("T")[0];
		const formatted = formatPickForRole(
			{
				id: 3173,
				category: "derivatives",
				instrumentName: "HDFCBANK Bull Call Spread (Monthly)",
				symbol: "HDFCBANK",
				recoPrice: 3437.5,
				targetPrice: 6187.5,
				stoplossPrice: 1718.75,
				currentPrice: 3850,
				expiryDate: futureExpiry,
				timeHorizon: "short_term",
				keyMetrics: {
					strategy: "Bull Call Spread",
					strategyType: "BUYER",
					isCreditStrategy: false,
					lotSize: 550,
					spotPrice: 876.45,
					liveSpotPrice: 882.1,
					entrySpotPrice: 876.45,
					pop: 67,
					dte: 99, // stale stored dte should be overridden dynamically
					expiryDate: futureExpiry,
					productType: "NRML",
					overnightCarryAllowed: true,
					horizonLabel: "Monthly",
					legs: [
						{
							action: "BUY",
							type: "CE",
							strikePrice: 880,
							premium: 9.55,
							entryPremium: 9.55,
							livePremium: 11.2,
							legPnlPerUnit: 1.65,
							legPnlPerLot: 908,
							legReturnPct: 17.28,
						},
					],
				},
			},
			"agent",
		);
		const km = formatted.keyMetrics as Record<string, any>;
		expect(km.dte).toBeGreaterThanOrEqual(34);
		expect(km.dte).toBeLessThanOrEqual(36);
		expect(km.daysToExpiry).toBe(km.dte);
		expect(km.pop).toBe(67);
		expect(km.expiryDate).toBe(futureExpiry);
		expect(km.productType).toBe("NRML");
		expect(km.liveSpotPrice).toBe(882.1);
		expect(km.legs[0].livePremium).toBe(11.2);
		expect(km.legs[0].entryPremium).toBe(9.55);
	});

	it("buildLegsAndPayoff uses symmetrical leg.premium netting so totalNetPremium matches sum of leg premiums", () => {
		const strat = STRATEGY_CATALOGUE.find((s) => s.name === "Bull Call Spread")!;
		const engine = new DerivativeStrategy();
		const chain = {
			underlyingValue: 876.45,
			options: {
				calls: [
					{
						strikePrice: 880,
						expiryDate: "2027-01-25",
						lastPrice: 20.0,
						bidPrice: 18.5,
						askPrice: 20.5,
						openInterest: 100000,
						totalTradedVolume: 50000,
						impliedVolatility: 18,
					},
					{
						strikePrice: 900,
						expiryDate: "2027-01-25",
						lastPrice: 12.0,
						bidPrice: 11.0,
						askPrice: 12.5,
						openInterest: 100000,
						totalTradedVolume: 50000,
						impliedVolatility: 18,
					},
				],
				puts: [],
			},
		};
		const payoff = engine.buildLegsAndPayoff(
			"HDFCBANK",
			strat,
			876.45,
			880,
			20,
			550,
			chain,
			35,
			18,
			"2027-01-25",
		);
		expect(payoff.netPremium).toBe(8);
		expect(payoff.totalNetPremium).toBe(4400);
		expect(payoff.legs[0].entryPremium).toBe(20);
		expect(payoff.legs[0].livePremium).toBe(20);
		expect(payoff.legs[0].legPnlPerUnit).toBe(0);
	});

	it("evaluateLiveStrategyMtm updates livePremium & P&L per leg while keeping immutable entryPremium and enforcing expiry parity", async () => {
		vi.spyOn(derivativesService, "getOptionsChain").mockResolvedValue({
			symbol: "HDFCBANK",
			underlyingValue: 885,
			expiryDates: ["2027-01-25"],
			strikePrices: [880, 900],
			options: {
				calls: [
					{
						strikePrice: 880,
						expiryDate: "25-Jan-2027",
						optionType: "CE",
						openInterest: 100000,
						changeinOpenInterest: 0,
						totalTradedVolume: 50000,
						impliedVolatility: 18,
						lastPrice: 24.0,
						change: 0,
						pChange: 0,
						totalBuyQuantity: 0,
						totalSellQuantity: 0,
						bidQty: 0,
						bidPrice: 23.8,
						askQty: 0,
						askPrice: 24.2,
						underlyingValue: 885,
					},
					{
						strikePrice: 900,
						expiryDate: "2026-12-29", // wrong expiry -> must be ignored (BSM fallback)
						optionType: "CE",
						openInterest: 100000,
						changeinOpenInterest: 0,
						totalTradedVolume: 50000,
						impliedVolatility: 18,
						lastPrice: 1.5,
						change: 0,
						pChange: 0,
						totalBuyQuantity: 0,
						totalSellQuantity: 0,
						bidQty: 0,
						bidPrice: 1.4,
						askQty: 0,
						askPrice: 1.6,
						underlyingValue: 885,
					},
				],
				puts: [],
			},
			timestamp: new Date().toISOString(),
			dataSource: "nse",
		});

		const engine = new DerivativeStrategy();
		const mtm = await engine.evaluateLiveStrategyMtm("HDFCBANK", {
			symbol: "HDFCBANK",
			expiryDate: "2027-01-25",
			keyMetrics: {
				lotSize: 550,
				iv: 18,
				spotPrice: 876.45,
				isCreditStrategy: false,
				strategyType: "BUYER",
				legs: [
					{ action: "BUY", type: "CE", strikePrice: 880, quantity: 1, premium: 20 },
					{ action: "SELL", type: "CE", strikePrice: 900, quantity: 1, premium: 12 },
				],
			},
		});

		expect(mtm).not.toBeNull();
		expect(mtm!.updatedLegs).toHaveLength(2);
		const buyLeg = mtm!.updatedLegs![0];
		const sellLeg = mtm!.updatedLegs![1];

		// Immutable entry preserved for payoff simulator
		expect(buyLeg.premium).toBe(20);
		expect(buyLeg.entryPremium).toBe(20);
		expect(buyLeg.livePremium).toBe(24);
		expect(buyLeg.legPnlPerUnit).toBe(4);
		expect(buyLeg.legPnlPerLot).toBe(2200);
		expect(buyLeg.priceSource).toBe("exchange_chain");

		// Mismatched expiry quote (2026-12-29 @ 1.5) must be ignored in favor of BSM
		expect(sellLeg.priceSource).toBe("bsm_theoretical");
		expect(sellLeg.livePremium).not.toBe(1.5);
		expect(sellLeg.entryPremium).toBe(12);
	});

	it("DerivativeStrategy never labels BANKNIFTY as (Weekly)", () => {
		const src = readFileSync(
			resolve(process.cwd(), "server/services/picks/derivative-strategy.ts"),
			"utf8",
		);
		expect(src).toContain('const weeklySymbol = "NIFTY";');
		expect(src).toContain("ALLOWED_WEEKLY_EXPIRY_INDICES");
	});

	it("computeDynamicInstrumentSignal never outputs 'Accumulate on Dip' for derivatives", () => {
		const debitLoss = computeDynamicInstrumentSignal({
			category: "derivatives",
			recoPrice: 3437.5,
			currentPrice: 2530,
			targetPrice: 6187.5,
			stoplossPrice: 1718.75,
			isCreditStrategy: false,
			confidenceScore: 73,
		});
		expect(debitLoss.action).not.toContain("Accumulate on Dip");
		expect(debitLoss.action).toContain("No Averaging");

		const creditLoss = computeDynamicInstrumentSignal({
			category: "derivatives",
			recoPrice: 1899,
			currentPrice: 2254.5,
			targetPrice: 664.65,
			stoplossPrice: 2658.6,
			isCreditStrategy: true,
			confidenceScore: 70,
		});
		expect(creditLoss.action).not.toContain("Accumulate on Dip");
		expect(creditLoss.label).toContain("Spread Wide");

		const creditFresh = computeDynamicInstrumentSignal({
			category: "derivatives",
			recoPrice: 1899,
			currentPrice: 1899,
			targetPrice: 664.65,
			stoplossPrice: 2658.6,
			isCreditStrategy: true,
			confidenceScore: 72,
		});
		expect(creditFresh.action).toContain("Credit Spread");
	});

	it("isValidEtfInstrument rejects MYSORPETRO corporate equity and accepts genuine ETFs", () => {
		expect(
			isValidEtfInstrument({
				symbol: "MYSORPETRO",
				isin: "INE741A01011",
				name: "Mysore Petro Chemicals Limited",
			}),
		).toBe(false);
		expect(
			isValidEtfInstrument({
				symbol: "MID150BEES",
				isin: "INF204KB1V68",
				name: "Nippon India ETF Nifty Midcap 150",
			}),
		).toBe(true);
		expect(
			isValidEtfInstrument({
				symbol: "SENSEXBEES",
				isin: "INF204KB15I8",
				name: "Nippon India ETF S&P BSE Sensex",
			}),
		).toBe(true);
	});

	it("STATIC_MCX_BASELINE_PRICES blocks stale Silver 91500 baseline", () => {
		expect(STATIC_MCX_BASELINE_PRICES.has(91500)).toBe(true);
		expect(STATIC_MCX_BASELINE_PRICES.has(78250)).toBe(true);
	});

	it("auditLivePickRecords flags NON_EQUITY_IN_ETFS and BANKNIFTY (Weekly) SEBI breach", () => {
		const res = auditLivePickRecords(
			[
				{
					id: 3175,
					category: "etfs",
					symbol: "MYSORPETRO",
					instrument_name: "Mysore Petro Chemicals Limited",
					reco_date: "2026-12-21",
					status: "live",
					reco_price: 116,
					current_price: 119,
				},
				{
					id: 3172,
					category: "derivatives",
					symbol: "BANKNIFTY",
					instrument_name: "BANKNIFTY Iron Condor (Weekly)",
					reco_date: "2026-12-21",
					expiry_date: "2026-12-29",
					status: "live",
					reco_price: 1899,
					current_price: 2254,
				},
			],
			"2026-12-21",
		);
		const types = res.violations.map((v) => v.violationType);
		expect(types).toContain("NON_EQUITY_IN_ETFS");
		expect(types).toContain("DERIVATIVE_STRUCTURAL_BREACH");
	});

	it("exempts principal-protected fixed_deposits (sl === entry) from false exit_stoploss signal", () => {
		const res = computeDynamicInstrumentSignal({
			category: "fixed_deposits",
			recoPrice: 100000,
			currentPrice: 100000,
			targetPrice: 107713.59,
			stoplossPrice: 100000,
			status: "live",
			confidenceScore: 72,
		});
		expect(res.isStopLossHit).toBe(false);
		expect(res.signal).toBe("buy");
		expect(res.action).toBe("Lock Assured FD Rate");
		expect(res.rating).toBe(4);
	});

	it("does not fire 'Trail Stop-Loss Higher' on tight-spread currency_derivatives at entry (0% progress)", () => {
		const res = computeDynamicInstrumentSignal({
			category: "currency_derivatives",
			recoPrice: 98.475,
			currentPrice: 98.475,
			targetPrice: 99.9521,
			stoplossPrice: 97.6872,
			status: "live",
			confidenceScore: 73,
		});
		expect(res.action).not.toContain("Trail Stop-Loss");
		expect(res.signal).toBe("hold");
	});
});
