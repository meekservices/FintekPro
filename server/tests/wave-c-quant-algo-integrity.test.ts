import { describe, expect, it } from "vitest";
import { evaluatePreTradePortfolioRisk } from "../core/quant/portfolio-risk-engine";
import { computeTechnicalRating } from "../services/screener/technical-calculator";

describe("Wave C — Execution, Quant & Technical Integrity Fixes (P0)", () => {
	it("nets closing SELL orders in PortfolioRiskEngine and fails closed on invalid referenceLtp", () => {
		const closingRes = evaluatePreTradePortfolioRisk({
			tradingCapitalInr: 1_000_000,
			dailyMtmPnlInr: 0,
			existingPositions: [
				{
					symbol: "RELIANCE",
					underlying: "RELIANCE",
					quantity: 200,
					spotPrice: 1300,
					betaToNifty: 1.0,
					delta: 1.0,
					gamma: 0,
					theta: 0,
					vega: 0,
				},
			],
			proposedOrder: {
				symbol: "RELIANCE",
				underlying: "RELIANCE",
				side: "SELL",
				quantity: 200,
				limitPrice: 1300,
				referenceLtp: 1300,
			},
		});
		expect(closingRes.approved).toBe(true);
		expect(closingRes.postTradeGreeks.grossNotionalInr).toBe(0);

		const badRef = evaluatePreTradePortfolioRisk({
			tradingCapitalInr: 1_000_000,
			dailyMtmPnlInr: 0,
			existingPositions: [],
			proposedOrder: {
				symbol: "TCS",
				underlying: "TCS",
				side: "BUY",
				quantity: 10,
				limitPrice: 3500,
				referenceLtp: 0,
			},
		});
		expect(badRef.approved).toBe(false);
		expect(badRef.breachedLimits).toContain("FAT_FINGER_INVALID_REFERENCE_PRICE");
	});

	it("scores RSI 50-70 as bullish momentum and 30-50 as bearish momentum", () => {
		const base = {
			macd: null,
			macdSignal: null,
			stochasticK: null,
			stochasticD: null,
			cci20: null,
			williamsR: null,
			mfi14: null,
			close: 100,
			sma20: null,
			sma50: null,
			sma200: null,
			ema20: null,
			bollingerUpper: null,
			bollingerLower: null,
			adx: null,
			supertrendSignal: null,
		};
		const bullRsi = computeTechnicalRating({ ...base, rsi14: 60 });
		const bearRsi = computeTechnicalRating({ ...base, rsi14: 40 });
		expect(bullRsi.bullish).toBe(1);
		expect(bullRsi.bearish).toBe(0);
		expect(bearRsi.bearish).toBe(1);
		expect(bearRsi.bullish).toBe(0);
	});
});
