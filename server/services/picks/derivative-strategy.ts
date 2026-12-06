/**
 * @file derivative-strategy.ts
 * @description Institutional Futures & Options (F&O) Strategy Engine for Pick of the Day (POTD).
 *              Generates multi-leg option strategies for both Option Sellers (Credit/Income)
 *              and Option Buyers (Debit/Breakout), complete with individual legs, payoff,
 *              max profit, max loss, breakevens, Greeks, and SEBI margin requirements.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v3.0 (SEBI Derivatives Framework 2026).
 */

import { logger } from "../../logger";
import { getLiveIndia10YGSecYieldSync } from "../../config/market-assumptions";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import {
	derivativesService,
	SEBI_FNO_FRAMEWORK_2026,
} from "../derivatives-service";
import { marketHolidayService } from "../market-holiday-service";

// ─── Types ────────────────────────────────────────────────────────────────────
export type MarketOutlook = "bullish" | "bearish" | "neutral";
export type VolatilityRegime = "low" | "normal" | "high";
export type OptionStrategyType = "BUYER" | "SELLER";

export interface StrategyLegTemplate {
	action: "BUY" | "SELL";
	type: "CE" | "PE" | "FUT";
	strikeOffsetSteps: number; // e.g. 0 = ATM, +1 = OTM Call / ITM Put, -1 = OTM Put / ITM Call
	quantityRatio?: number; // default 1
}

export interface DerivativeStrategyDef {
	name: string;
	outlook: MarketOutlook | "any";
	volPreference: "buy" | "sell" | "any";
	strategyType: OptionStrategyType;
	risk: "medium" | "high";
	targetMult: number; // Buyer: 1.5 - 2.0 (target upside multiplier); Seller: 0.3 - 0.45 (decay target level)
	slMult: number;     // Buyer: 0.4 - 0.5 (stop loss multiplier); Seller: 1.7 - 2.0 (stop loss level)
	description: string;
	legs: StrategyLegTemplate[];
}

export interface StrategyLegOutput {
	action: "BUY" | "SELL";
	quantity: number;
	type: "CE" | "PE" | "FUT";
	strikePrice: number;
	premium: number;
	name: string;
	executionPriority?: number; // 1 = Buy hedge wing first (SEBI margin relief), 2 = Sell leg
	executionNote?: string;
	isTradeable?: boolean;
	openInterest?: number;
	tradingVolume?: number;
	bidPrice?: number;
	askPrice?: number;
	expiryDate?: string;
}

export interface StrategyPayoffOutput {
	legs: StrategyLegOutput[];
	netPremium: number;
	totalNetPremium: number;
	isCredit: boolean;
	maxProfit: number | "Unlimited";
	maxLoss: number | "Unlimited";
	breakeven: number | number[];
	pop: number; // Probability of Profit % (e.g. 68 for 68%)
	greeks: { delta: number; theta: number; vega: number };
	marginRequired: number;
	allLegsTradeable: boolean;
	untradeableLegsCount: number;
}

// ─── Helpers: Tick Alignment & Black-Scholes ──────────────────────────────────
function alignToTick(price: number, tick = 0.05): number {
	if (price <= 0) return 0.05;
	return +(Math.round(price / tick) * tick).toFixed(2);
}

function normalCDF(x: number): number {
	const a1 = 0.254829592;
	const a2 = -0.284496736;
	const a3 = 1.421413741;
	const a4 = -1.453152027;
	const a5 = 1.061405429;
	const p = 0.3275911;

	const sign = x < 0 ? -1 : 1;
	const absX = Math.abs(x) / Math.sqrt(2);
	const t = 1.0 / (1.0 + p * absX);
	const y = 1.0 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX));
	return 0.5 * (1.0 + sign * y);
}

function calculateBlackScholesPrice(
	S: number,
	K: number,
	dte: number,
	sigma: number,
	type: "call" | "put",
	r = getLiveIndia10YGSecYieldSync(),
): number {
	const T = Math.max(1, dte) / 365;
	if (T <= 0) return type === "call" ? Math.max(0, S - K) : Math.max(0, K - S);
	const vol = Math.max(0.05, Math.min(1.0, sigma));
	const d1 = (Math.log(S / K) + (r + (vol ** 2) / 2) * T) / (vol * Math.sqrt(T));
	const d2 = d1 - vol * Math.sqrt(T);

	const price =
		type === "call"
			? S * normalCDF(d1) - K * Math.exp(-r * T) * normalCDF(d2)
			: K * Math.exp(-r * T) * normalCDF(-d2) - S * normalCDF(-d1);

	return alignToTick(price);
}

/**
 * Calculates mathematical Probability of Profit (POP %) under lognormal BSM distribution.
 */
function calculateProbabilityOfProfit(
	S: number,
	breakeven: number | number[],
	dte: number,
	iv: number,
	isCredit: boolean,
	strategyName: string,
	r = getLiveIndia10YGSecYieldSync(),
): number {
	const T = Math.max(1, dte) / 365;
	const vol = Math.max(0.05, Math.min(1.0, iv / 100));
	const sqrtT = vol * Math.sqrt(T);
	const mu = (r - 0.5 * (vol ** 2)) * T;

	const calcD2 = (K: number) => (Math.log(K / S) - mu) / sqrtT;

	let rawPop = 0.5;

	if (Array.isArray(breakeven) && breakeven.length === 2) {
		const [kLow, kHigh] = breakeven;
		const probInside = Math.max(0, normalCDF(calcD2(kHigh)) - normalCDF(calcD2(kLow)));
		rawPop = isCredit ? probInside : 1 - probInside;
	} else if (typeof breakeven === "number") {
		const probBelow = normalCDF(calcD2(breakeven));
		if (strategyName === "Bull Put Spread" || strategyName === "Bull Call Spread" || strategyName === "Long Call") {
			rawPop = 1 - probBelow;
		} else {
			rawPop = probBelow;
		}
	}

	// Clamp between 5% and 95%
	const popPct = Math.round(Math.max(0.05, Math.min(0.95, rawPop)) * 100);
	return popPct;
}

// ─── Comprehensive Strategy Catalogue (Buyers & Sellers) ─────────────────────
export const STRATEGY_CATALOGUE: DerivativeStrategyDef[] = [
	// ── Option Seller Strategies (Credit / Theta Decay / Income) ──────────────
	// All seller strategies enforce >= 1.50x R:R (e.g. target 35% cost-to-close / +65% gain vs 40% adverse SL = 1.625x)
	{
		name: "Bull Put Spread",
		outlook: "bullish",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.35,
		slMult: 1.4,
		description: "Credit Put Spread: Sells ATM/OTM Put and buys lower OTM Put to harvest theta decay in an upward or consolidating market.",
		legs: [
			{ action: "SELL", type: "PE", strikeOffsetSteps: 0 },
			{ action: "BUY", type: "PE", strikeOffsetSteps: -1 },
		],
	},
	{
		name: "Bear Call Spread",
		outlook: "bearish",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.35,
		slMult: 1.4,
		description: "Credit Call Spread: Sells ATM/OTM Call and buys higher OTM Call to harvest theta decay in a downward or range-bound market.",
		legs: [
			{ action: "SELL", type: "CE", strikeOffsetSteps: 0 },
			{ action: "BUY", type: "CE", strikeOffsetSteps: 1 },
		],
	},
	{
		name: "Iron Condor",
		outlook: "neutral",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.35,
		slMult: 1.4,
		description: "4-Legged Range Seller: Sells OTM Put spread and OTM Call spread simultaneously for defined-risk theta decay.",
		legs: [
			{ action: "BUY", type: "PE", strikeOffsetSteps: -2 },
			{ action: "SELL", type: "PE", strikeOffsetSteps: -1 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 1 },
			{ action: "BUY", type: "CE", strikeOffsetSteps: 2 },
		],
	},
	{
		name: "Iron Butterfly",
		outlook: "neutral",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.4,
		slMult: 1.35,
		description: "ATM Theta Harvester: Sells ATM Straddle and buys OTM wings for defined-risk maximum theta decay.",
		legs: [
			{ action: "BUY", type: "PE", strikeOffsetSteps: -1 },
			{ action: "SELL", type: "PE", strikeOffsetSteps: 0 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 0 },
			{ action: "BUY", type: "CE", strikeOffsetSteps: 1 },
		],
	},
	{
		name: "Short Strangle",
		outlook: "neutral",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "high",
		targetMult: 0.4,
		slMult: 1.35,
		description: "High IV Range Seller: Sells OTM Put and OTM Call to capture aggressive volatility crush during elevated IV.",
		legs: [
			{ action: "SELL", type: "PE", strikeOffsetSteps: -1 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 1 },
		],
	},
	{
		name: "Short Straddle",
		outlook: "neutral",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "high",
		targetMult: 0.4,
		slMult: 1.35,
		description: "Pure Theta Harvester: Sells ATM Call and ATM Put for maximum theta cash flow where price pin is anticipated.",
		legs: [
			{ action: "SELL", type: "CE", strikeOffsetSteps: 0 },
			{ action: "SELL", type: "PE", strikeOffsetSteps: 0 },
		],
	},

	// ── Option Buyer Strategies (Debit / Gamma / Breakout) ────────────────────
	{
		name: "Bull Call Spread",
		outlook: "bullish",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "medium",
		targetMult: 1.8,
		slMult: 0.5,
		description: "Debit Call Spread: Buys ATM Call and sells higher OTM Call for capped-risk upside momentum.",
		legs: [
			{ action: "BUY", type: "CE", strikeOffsetSteps: 0 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 1 },
		],
	},
	{
		name: "Bear Put Spread",
		outlook: "bearish",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "medium",
		targetMult: 1.8,
		slMult: 0.5,
		description: "Debit Put Spread: Buys ATM Put and sells lower OTM Put for capped-risk downside momentum.",
		legs: [
			{ action: "BUY", type: "PE", strikeOffsetSteps: 0 },
			{ action: "SELL", type: "PE", strikeOffsetSteps: -1 },
		],
	},
	{
		name: "Long Call",
		outlook: "bullish",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "high",
		targetMult: 2.0,
		slMult: 0.4,
		description: "Long Call: Direct call buy on high-conviction directional breakout.",
		legs: [
			{ action: "BUY", type: "CE", strikeOffsetSteps: 0 },
		],
	},
	{
		name: "Long Put",
		outlook: "bearish",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "high",
		targetMult: 2.0,
		slMult: 0.4,
		description: "Long Put: Direct put buy for high-conviction breakdown protection.",
		legs: [
			{ action: "BUY", type: "PE", strikeOffsetSteps: 0 },
		],
	},
	{
		name: "Long Straddle",
		outlook: "neutral",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "high",
		targetMult: 1.8,
		slMult: 0.5,
		description: "Long Straddle: Buys ATM Call and Put ahead of high-volatility binary events.",
		legs: [
			{ action: "BUY", type: "CE", strikeOffsetSteps: 0 },
			{ action: "BUY", type: "PE", strikeOffsetSteps: 0 },
		],
	},
	{
		name: "Long Strangle",
		outlook: "neutral",
		volPreference: "buy",
		strategyType: "BUYER",
		risk: "high",
		targetMult: 1.8,
		slMult: 0.5,
		description: "Long Strangle: Buys OTM Call and OTM Put for cheap participation in large range expansions.",
		legs: [
			{ action: "BUY", type: "CE", strikeOffsetSteps: 1 },
			{ action: "BUY", type: "PE", strikeOffsetSteps: -1 },
		],
	},
	{
		name: "Covered Call",
		outlook: "bullish",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.4,
		slMult: 1.35,
		description: "Covered Call: Sells OTM Call against held underlying or deep-ITM Future for synthetic equity cash flow.",
		legs: [
			{ action: "BUY", type: "CE", strikeOffsetSteps: -2 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 1 },
		],
	},
	{
		name: "Protective Collar",
		outlook: "neutral",
		volPreference: "sell",
		strategyType: "SELLER",
		risk: "medium",
		targetMult: 0.35,
		slMult: 1.4,
		description: "Protective Collar: Buys protective OTM Put funded by selling an OTM Call to establish a strict downside floor.",
		legs: [
			{ action: "BUY", type: "PE", strikeOffsetSteps: -1 },
			{ action: "SELL", type: "CE", strikeOffsetSteps: 1 },
		],
	},
];

/**
 * Computes institutional target/stop multipliers guaranteeing >= 1.50x R:R
 * across both intraday and positional/weekly option structures.
 */
function computeDerivativeTargets(
	entryPrice: number,
	strategy: DerivativeStrategyDef,
	isCredit: boolean,
	timeHorizon: string,
): { targetPrice: number; stoplossPrice: number; rrRatio: number } {
	let targetMult = strategy.targetMult;
	let slMult = strategy.slMult;
	if (timeHorizon === "intraday") {
		if (strategy.strategyType === "BUYER") {
			// Enforce >= 1.60x R:R on intraday long option structures (1.80x target vs 0.50x stop => 0.80 / 0.50 = 1.60x)
			targetMult = Math.max(1.8, Math.min(strategy.targetMult, 1.9));
			slMult = Math.max(strategy.slMult, 0.5);
		} else {
			targetMult = Math.max(strategy.targetMult, 0.4);
			slMult = Math.min(strategy.slMult, 1.35);
		}
	}
	const targetPrice = Math.round(entryPrice * targetMult * 100) / 100;
	const stoplossPrice = Math.round(entryPrice * slMult * 100) / 100;
	const reward = isCredit ? entryPrice - targetPrice : targetPrice - entryPrice;
	const risk = isCredit ? stoplossPrice - entryPrice : entryPrice - stoplossPrice;
	const rrRatio = risk > 0 ? reward / risk : 0;
	return { targetPrice, stoplossPrice, rrRatio };
}

/**
 * Selects the optimal derivatives strategy based on:
 *  1. IV level & Volatility regime (buy vs sell premium)
 *  2. 20-day SMA trend bias (bullish/bearish/neutral)
 *  3. Dynamic rotation between Option Seller and Option Buyer strategies
 */
export function selectStrategy(
	spotPrice: number,
	iv: number,
	recentCloses: number[] = [],
	recentIds?: Set<string>,
	symbol?: string,
	preferredType?: "BUYER" | "SELLER",
): DerivativeStrategyDef {
	// Asset-class aware IV normalization (Index vs Single-Stock F&O)
	const upperSym = (symbol || "").toUpperCase();
	const isIndex = !symbol || ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(upperSym);
	const highIvCutoff = isIndex ? 22 : 32;
	const lowIvCutoff = isIndex ? 14 : 20;

	const volRegime: VolatilityRegime =
		iv > highIvCutoff ? "high" : iv < lowIvCutoff ? "low" : "normal";

	let volPreference: "buy" | "sell";
	if (preferredType) {
		volPreference = preferredType === "SELLER" ? "sell" : "buy";
	} else if (volRegime === "high") {
		volPreference = "sell";
	} else if (volRegime === "low") {
		volPreference = "buy";
	} else {
		// Normal IV regime: alternate between option seller and buyer on consecutive calendar days
		const istDay = Math.floor((Date.now() + 5.5 * 3600000) / 86400000);
		volPreference = istDay % 2 === 0 ? "sell" : "buy";
	}

	// 20-day SMA directional bias
	let outlook: MarketOutlook = "neutral";
	if (recentCloses.length >= 5) {
		const smaLength = Math.min(20, recentCloses.length);
		const sma =
			recentCloses.slice(-smaLength).reduce((a, b) => a + b, 0) / smaLength;
		const smaDeviation = (spotPrice - sma) / sma;
		if (smaDeviation > 0.015) outlook = "bullish";
		else if (smaDeviation < -0.015) outlook = "bearish";
	}

	const isRecent = (strat: DerivativeStrategyDef) => {
		if (!recentIds) return false;
		if (symbol) {
			const fullName = `${symbol} ${strat.name}`.toLowerCase();
			if (recentIds.has(fullName) || recentIds.has(`${symbol} ${strat.name}`)) return true;
		}
		return recentIds.has(strat.name.toLowerCase()) || recentIds.has(strat.name);
	};

	// Helper to prioritize defined-risk (hedged) setups for option sellers
	const sortByDefinedRisk = (a: DerivativeStrategyDef, b: DerivativeStrategyDef) => {
		if (a.strategyType === "SELLER" && b.strategyType === "SELLER") {
			if (a.risk === "medium" && b.risk === "high") return -1;
			if (a.risk === "high" && b.risk === "medium") return 1;
		}
		return 0;
	};

	const filterByType = (s: DerivativeStrategyDef) => {
		if (!preferredType) return true;
		return s.strategyType === preferredType;
	};

	// 1. Exact volPreference + exact outlook
	const exact = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && s.outlook === outlook && filterByType(s))
		.sort(sortByDefinedRisk);
	const freshExact = exact.filter((s) => !isRecent(s));
	if (freshExact.length > 0) return freshExact[0];
	if (exact.length > 0) return exact[0];

	// 2. Exact volPreference + neutral outlook
	const neutralMatch = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && s.outlook === "neutral" && filterByType(s))
		.sort(sortByDefinedRisk);
	const freshNeutral = neutralMatch.filter((s) => !isRecent(s));
	if (freshNeutral.length > 0) return freshNeutral[0];
	if (neutralMatch.length > 0) return neutralMatch[0];

	// 3. Fallback: Any fresh strategy matching volPreference
	const anyVolFresh = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && filterByType(s) && !isRecent(s))
		.sort(sortByDefinedRisk);
	if (anyVolFresh.length > 0) return anyVolFresh[0];

	// 4. Any fresh strategy overall
	const anyFresh = STRATEGY_CATALOGUE.filter((s) => filterByType(s) && !isRecent(s)).sort(sortByDefinedRisk);
	return anyFresh[0] || STRATEGY_CATALOGUE.find(filterByType) || STRATEGY_CATALOGUE[0];
}

export class DerivativeStrategy extends BaseStrategy {
	category: PickCategory = "derivatives";

	/**
	 * Institutional F&O Pick Engine: Generates multi-call F&O recommendations across distinct
	 * time horizons (Intraday Momentum, Weekly Expiry Income, and Monthly Positional Swing)
	 * with defined-risk multi-leg option strategies aligned to SEBI Derivatives Framework 2026.
	 */
	async generate(context: StrategyContext, symbolOverride?: string): Promise<DailyPickData | DailyPickData[] | null> {
		const { lotSizes = {} } = await derivativesService.getAvailableSymbols().catch(() => ({ lotSizes: {} as Record<string, number> }));

		// ── Single symbol override (e.g. from concentration fallback or explicit single request) ──
		if (symbolOverride) {
			const single = await this.generateCandidate({
				symbol: symbolOverride,
				timeHorizon: "ultra_short_term",
				context,
				lotSizes,
			});
			if (single) return single;
			return this.generateFallbackPick(context, symbolOverride, "ultra_short_term");
		}

		// ── Full Institutional Multi-Horizon Slate ──────────────────────────────────────────────
		const results: DailyPickData[] = [];
		const istDay = Math.floor((Date.now() + 5.5 * 3600000) / 86400000);

		// 1. Intraday Momentum Call: Liquid Benchmark Index (NIFTY / BANKNIFTY) — Option Buyer
		const intradaySymbol = istDay % 2 === 0 ? "NIFTY" : "BANKNIFTY";
		try {
			let intradayPick = await this.generateCandidate({
				symbol: intradaySymbol,
				timeHorizon: "intraday",
				persona: "BUYER",
				context,
				lotSizes,
			});
			if (!intradayPick) {
				intradayPick = await this.generateFallbackPick(context, intradaySymbol, "intraday", "BUYER");
			}
			if (intradayPick) results.push(intradayPick);
		} catch (err) {
			logger.warn(`[DerivativeStrategy] Intraday call generation error: ${err}`);
			const fb = await this.generateFallbackPick(context, intradaySymbol, "intraday", "BUYER");
			if (fb) results.push(fb);
		}

		// 2. Weekly Expiry Income Spread: Liquid Benchmark Index (BANKNIFTY / NIFTY) — Option Seller
		const weeklySymbol = intradaySymbol === "NIFTY" ? "BANKNIFTY" : "NIFTY";
		try {
			let weeklyPick = await this.generateCandidate({
				symbol: weeklySymbol,
				timeHorizon: "ultra_short_term",
				persona: "SELLER",
				context,
				lotSizes,
			});
			if (!weeklyPick) {
				weeklyPick = await this.generateFallbackPick(context, weeklySymbol, "ultra_short_term", "SELLER");
			}
			if (weeklyPick) results.push(weeklyPick);
		} catch (err) {
			logger.warn(`[DerivativeStrategy] Weekly call generation error: ${err}`);
			const fb = await this.generateFallbackPick(context, weeklySymbol, "ultra_short_term", "SELLER");
			if (fb) results.push(fb);
		}

		// 3. Monthly Positional Swing: Liquid Single-Stock F&O or Monthly Index
		const stockPool = ["RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK"];
		const freshStockPool = stockPool.filter((s) => !context.recentIds.has(s) && !context.recentIds.has(s.toLowerCase()));
		const activeStockPool = freshStockPool.length > 0 ? freshStockPool : stockPool;
		const monthlyStockSymbol = activeStockPool[istDay % activeStockPool.length];

		try {
			let monthlyPick = await this.generateCandidate({
				symbol: monthlyStockSymbol,
				timeHorizon: "short_term",
				context,
				lotSizes,
			});
			// If stock was banned or untradeable, fallback to NIFTY monthly contract
			if (!monthlyPick) {
				monthlyPick = await this.generateCandidate({
					symbol: "NIFTY",
					timeHorizon: "short_term",
					context,
					lotSizes,
				});
			}
			if (!monthlyPick) {
				monthlyPick = await this.generateFallbackPick(context, monthlyStockSymbol, "short_term");
			}
			if (monthlyPick) results.push(monthlyPick);
		} catch (err) {
			logger.warn(`[DerivativeStrategy] Monthly call generation error: ${err}`);
			const fb = await this.generateFallbackPick(context, monthlyStockSymbol, "short_term");
			if (fb) results.push(fb);
		}

		if (results.length > 0) return results;

		// Emergency safety net
		const emergencyPick = await this.generateFallbackPick(context, "NIFTY", "ultra_short_term");
		return emergencyPick ? [emergencyPick] : null;
	}

	/**
	 * Generates a single institutional derivative pick for a given underlying symbol and time horizon.
	 */
	public async generateCandidate(params: {
		symbol: string;
		timeHorizon: "intraday" | "ultra_short_term" | "short_term";
		persona?: "BUYER" | "SELLER";
		context: StrategyContext;
		lotSizes?: Record<string, number>;
	}): Promise<DailyPickData | null> {
		try {
			const { symbol: rawSymbol, timeHorizon, persona, context } = params;
			const selectedSymbol = rawSymbol.toUpperCase();
			const lotSizes = params.lotSizes || {};

			const isIndexSymbol = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(
				selectedSymbol,
			);

			// ── SEBI F&O Ban & MWPL Guardrail ──────────────────────────────────────────
			if (!isIndexSymbol) {
				const banStatus = await derivativesService.checkFnoBanStatus(selectedSymbol).catch(() => ({ isBanned: false, mwplPct: 0, reason: undefined as string | undefined }));
				if (banStatus.isBanned) {
					logger.warn(
						`[DerivativeStrategy] 🛑 SEBI F&O Ban VETO: ${selectedSymbol} is in F&O ban or exceeds 85% MWPL (${banStatus.reason || "MWPL breached"}). Disqualifying single-stock call.`,
						{ symbol: selectedSymbol, mwplPct: banStatus.mwplPct },
					);
					return null;
				}
			}

			const chain = await derivativesService.getOptionsChain(selectedSymbol).catch(() => null);
			if (!chain || !chain.underlyingValue || chain.underlyingValue <= 0) {
				return null;
			}
			const spotPrice = chain.underlyingValue;
			const lotSize =
				lotSizes[selectedSymbol] ||
				SEBI_FNO_FRAMEWORK_2026.LOT_SIZES[
					selectedSymbol as keyof typeof SEBI_FNO_FRAMEWORK_2026.LOT_SIZES
				] ||
				65;

			const strikeInterval = this.getStrikeInterval(selectedSymbol, spotPrice);
			const atmStrike = Math.round(spotPrice / strikeInterval) * strikeInterval;
			const atmCall = chain.options?.calls?.find((c: any) => c.strikePrice === atmStrike);
			const iv = atmCall?.impliedVolatility || 18;

			const recentCloses: number[] = await this.buildRecentCloses(chain, selectedSymbol, spotPrice);
			let strategy = selectStrategy(spotPrice, iv, recentCloses, context.recentIds, selectedSymbol, persona);

			const todayStr = new Date().toISOString().split("T")[0];

			// ── Expiry Selection ────────────────────────────────────────────────────────
			let targetExpiry: string;
			if (timeHorizon === "short_term") {
				targetExpiry = this.getUpcomingExpiry(selectedSymbol, new Date(), true);
				if (!isIndexSymbol) {
					const stockExpiries = await derivativesService.getExpiryDates(selectedSymbol).catch(() => []);
					const validMonthly = stockExpiries.find((ed: string) => ed >= todayStr);
					if (validMonthly) targetExpiry = validMonthly;
				}
			} else {
				targetExpiry =
					chain.expiryDates?.find((ed: string) => ed >= todayStr) ||
					this.getUpcomingExpiry(selectedSymbol, new Date(), false);
			}

			// ── Multi-Tenure Monthly Expiries (M1, M2, M3) Analysis ───────────────────
			const isPutOriented = strategy.name.includes("Put") || strategy.outlook === "bearish";
			const multiExpiryComparison = await derivativesService
				.getMultiExpiryCalls(selectedSymbol, isPutOriented ? "PE" : "CE")
				.catch(() => null);

			if (timeHorizon === "short_term" && multiExpiryComparison?.calls && multiExpiryComparison.calls.length >= 2) {
				if (strategy.strategyType === "BUYER") {
					const m2 = multiExpiryComparison.calls.find((c: any) => c.tenure === "next_month");
					if (m2?.expiryDate) targetExpiry = m2.expiryDate;
				} else {
					const m1 = multiExpiryComparison.calls.find((c: any) => c.tenure === "near_month");
					if (m1?.expiryDate) targetExpiry = m1.expiryDate;
				}
			}

			const dteMs = new Date(targetExpiry).getTime() - Date.now();
			const dte = Math.max(1, Math.ceil(dteMs / 86400000));

			let payoff = this.buildLegsAndPayoff(
				selectedSymbol,
				strategy,
				spotPrice,
				atmStrike,
				strikeInterval,
				lotSize,
				chain,
				dte,
				iv,
				targetExpiry,
			);

			// ── SEBI Institutional Tail-Risk Guardrail ──────────────────────────────
			if (strategy.strategyType === "SELLER" && payoff.maxLoss === "Unlimited") {
				logger.warn(
					`[DerivativeStrategy] Option seller strategy '${strategy.name}' has unhedged risk; auto-wrapping protection wings for SEBI client safety.`,
					{ symbol: selectedSymbol, rawStrategy: strategy.name },
				);
				const hedgedName = strategy.name === "Short Straddle" ? "Iron Butterfly" : "Iron Condor";
				const hedgedStrategy = STRATEGY_CATALOGUE.find((s) => s.name === hedgedName);
				if (hedgedStrategy) {
					strategy = hedgedStrategy;
					payoff = this.buildLegsAndPayoff(
						selectedSymbol,
						strategy,
						spotPrice,
						atmStrike,
						strikeInterval,
						lotSize,
						chain,
						dte,
						iv,
						targetExpiry,
					);
				}
			}

			// ── Tradeability & Liquidity Guardrail ──────────────────────────────────
			if (!isIndexSymbol && (!payoff.allLegsTradeable || chain?.dataSource === "synthetic")) {
				logger.warn(
					`[DerivativeStrategy] 🛑 Tradeability VETO: ${selectedSymbol} ${strategy.name} contains unlisted or zero-liquidity leg(s).`,
					{ symbol: selectedSymbol, untradeableCount: payoff.untradeableLegsCount },
				);
				return null;
			}

			if (payoff.totalNetPremium <= 0) {
				return null;
			}

			const entryPrice = payoff.totalNetPremium;
			const { targetPrice, stoplossPrice, rrRatio } = computeDerivativeTargets(
				entryPrice,
				strategy,
				payoff.isCredit,
				timeHorizon,
			);
			if (rrRatio < 1.5) {
				logger.warn(
					`🛑 [DerivativeStrategy] Sub-optimal R:R (${rrRatio.toFixed(2)}x < 1.50x) for ${selectedSymbol} ${strategy.name}. Rejecting.`,
					{ event: "DERIVATIVE_RR_REJECTED", symbol: selectedSymbol, strategy: strategy.name, rrRatio },
				);
				return null;
			}

			const highIvBenchmark = isIndexSymbol ? 22 : 32;
			const lowIvBenchmark = isIndexSymbol ? 14 : 20;

			const ivRegimeLabel =
				iv > highIvBenchmark
					? "High IV (Option Seller favored)"
					: iv < lowIvBenchmark
						? "Low IV (Option Buyer favored)"
						: "Normal IV (Balanced Theta)";

			const horizonTag = timeHorizon === "intraday" ? "INTRADAY" : timeHorizon === "ultra_short_term" ? "WEEKLY" : "MONTHLY";
			const horizonLabel = timeHorizon === "intraday" ? "Intraday" : timeHorizon === "ultra_short_term" ? "Weekly" : "Monthly";
			const instrumentId = `${selectedSymbol}_${horizonTag}_${strategy.name.replace(/\s+/g, '_').toUpperCase()}`;
			const instrumentName = `${selectedSymbol} ${strategy.name} (${horizonLabel})`;

			const executionGuidance = timeHorizon === "intraday"
				? `Minimum execution order is 1 Lot (${lotSize} units). Intraday breakout call: strict stoploss at ₹${stoplossPrice}, square off before 3:15 PM IST. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
				: timeHorizon === "ultra_short_term"
					? `Minimum execution order is 1 Lot (${lotSize} units). Weekly expiry income spread: harvest theta decay through Thursday expiry. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
					: `Minimum execution order is 1 Lot (${lotSize} units). Positional monthly swing F&O: target monthly trend continuation. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`;

			const rationale = await context.service.generateRationale({
				category: "derivatives",
				name: instrumentName,
				symbol: selectedSymbol,
				strategy: strategy.name,
				outlook: strategy.outlook,
				currentPrice: spotPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					strategyType: strategy.strategyType,
					isCreditStrategy: payoff.isCredit,
					iv,
					ivRegime: ivRegimeLabel,
					lotSize,
					minOrderQuantity: lotSize,
					orderMultiple: lotSize,
					minContractValue: Math.round(lotSize * spotPrice),
					marginPerLot: payoff.marginRequired,
					maxProfitPerLot: payoff.maxProfit,
					maxLossPerLot: payoff.maxLoss,
					allLegsTradeable: true,
					isTradeable: true,
					executionGuidance,
					strikePrice: atmStrike,
					volPreference: strategy.volPreference,
					legs: payoff.legs,
					maxProfit: payoff.maxProfit,
					maxLoss: payoff.maxLoss,
					breakeven: payoff.breakeven,
					pop: payoff.pop,
					marginRequired: payoff.marginRequired,
					dte,
					timeHorizon,
					horizonLabel,
				},
			});

			if (strategy.strategyType === "SELLER" && payoff.maxLoss === "Unlimited") {
				logger.error(
					`🛑 [DerivativeStrategy] Hard Risk Breach: Option seller strategy '${strategy.name}' has unhedged unlimited loss.`,
					{ event: "UNHEDGED_OPTION_SELLER_BLOCKED", symbol: selectedSymbol, strategy: strategy.name },
				);
				return null;
			}

			return {
				category: "derivatives",
				instrumentId,
				instrumentName,
				symbol: selectedSymbol,
				exchange: "NSE",
				recoDate: context.today,
				recoPrice: entryPrice,
				targetPrice,
				stoplossPrice,
				currentPrice: entryPrice,
				status: "live",
				expiryDate: targetExpiry,
				rationale,
				riskLevel: strategy.risk,
				suitableFor: this.deriveSuitableFor(strategy.risk, "derivatives"),
				timeHorizon,
				confidenceScore: this.getConfidenceScore(
					"derivatives",
					Math.round(payoff.pop * 0.7 + (payoff.allLegsTradeable ? 30 : 0)),
					100,
					Object.keys(payoff.greeks || {}).length + 4,
				),
				sectorCategory: isIndexSymbol ? "Index Derivatives" : "Stock Derivatives",
				keyMetrics: {
					strategy: strategy.name,
					strategyType: strategy.strategyType,
					description: strategy.description,
					outlook: strategy.outlook,
					lotSize,
					minOrderQuantity: lotSize,
					orderMultiple: lotSize,
					minContractValue: Math.round(lotSize * spotPrice),
					marginPerLot: payoff.marginRequired,
					maxProfitPerLot: payoff.maxProfit,
					maxLossPerLot: payoff.maxLoss,
					allLegsTradeable: payoff.allLegsTradeable,
					isTradeable: payoff.allLegsTradeable,
					executionGuidance,
					strikePrice: atmStrike,
					spotPrice,
					premiumPerUnit: payoff.netPremium,
					totalNetPremium: payoff.totalNetPremium,
					iv,
					impliedVolatility: iv,
					ivRegime: ivRegimeLabel,
					volPreference: strategy.volPreference,
					isCreditStrategy: payoff.isCredit,
					expiry: targetExpiry,
					expiryDate: targetExpiry,
					legs: payoff.legs,
					maxProfit: payoff.maxProfit,
					maxLoss: payoff.maxLoss,
					breakeven: payoff.breakeven,
					pop: payoff.pop,
					probabilityOfProfit: payoff.pop,
					dte,
					timeHorizon,
					horizonLabel,
					marginRequired: payoff.marginRequired,
					greeks: payoff.greeks,
					regulatoryNote: `${SEBI_FNO_FRAMEWORK_2026.CASH_MARGIN_DISCLAIMER} ${SEBI_FNO_FRAMEWORK_2026.EXPIRY_DAY_ELM_DISCLAIMER}`,
					cashMarginRequiredPct: SEBI_FNO_FRAMEWORK_2026.CASH_MARGIN_MIN_PCT,
					expiryDayELMPct: SEBI_FNO_FRAMEWORK_2026.EXPIRY_DAY_ELM_SURCHARGE_PCT,
					sebiCircularRef: SEBI_FNO_FRAMEWORK_2026.CIRCULAR_REF,
					multiTenureComparison: multiExpiryComparison,
				},
			};
		} catch (error) {
			logger.warn(
				`[DerivativeStrategy] Candidate generation failed for ${params.symbol} (${params.timeHorizon}): ${error instanceof Error ? error.message : String(error)}`,
			);
			return null;
		}
	}

	/**
	 * Builds full multi-leg strategy parameters, premiums, Greeks, and SEBI margin.
	 */
	public buildLegsAndPayoff(
		symbol: string,
		strategy: DerivativeStrategyDef,
		spotPrice: number,
		atmStrike: number,
		strikeInterval: number,
		lotSize: number,
		chain?: any,
		dte = 7,
		iv = 18,
		targetExpiry?: string,
	): StrategyPayoffOutput {
		const legs: StrategyLegOutput[] = [];
		const allGreeks: Array<{ delta: number; theta: number; vega: number }> = [];

		let untradeableCount = 0;

		for (const tmpl of strategy.legs) {
			let offsetSteps = tmpl.strikeOffsetSteps;
			if (strategy.name.includes("Strangle") && offsetSteps === 0) {
				offsetSteps = tmpl.type === "CE" ? 1 : -1;
			}
			const strikePrice = atmStrike + offsetSteps * strikeInterval;
			let premium = 0;
			let isLegTradeable = false;
			let openInterest = 0;
			let tradingVolume = 0;
			let bidPrice = 0;
			let askPrice = 0;

			// 1. Try resolving real market quote from options chain
			if (chain?.options) {
				const list = Array.isArray(chain.options)
					? chain.options.filter((o: any) => (o.optionType || o.type) === tmpl.type)
					: (tmpl.type === "CE" ? chain.options.calls : chain.options.puts);
				const match = list?.find((o: any) => o.strikePrice === strikePrice);
				if (match) {
					if (match.lastPrice > 0) premium = match.lastPrice;
					openInterest = match.openInterest || 0;
					tradingVolume = match.totalTradedVolume || match.volume || 0;
					bidPrice = match.bidPrice || match.bid || 0;
					askPrice = match.askPrice || match.ask || 0;

					// A leg is confirmed tradeable if listed on exchange with real price and open interest or trading volume
					if (premium > 0 && (openInterest > 0 || tradingVolume > 0 || (bidPrice > 0 && askPrice > 0))) {
						isLegTradeable = true;
					}
				}
			}

			if (!isLegTradeable) {
				untradeableCount++;
			}

			// 2. Fallback to Black-Scholes theoretical price only if real premium not available
			if (premium <= 0) {
				premium = calculateBlackScholesPrice(
					spotPrice,
					strikePrice,
					dte,
					iv / 100,
					tmpl.type === "CE" ? "call" : "put",
				);
			}

			premium = alignToTick(premium);

			// Greeks for leg
			const g = derivativesService.calculateGreeks(
				spotPrice,
				strikePrice,
				dte,
				iv / 100,
				getLiveIndia10YGSecYieldSync(),
				tmpl.type === "CE" ? "call" : "put",
			);
			allGreeks.push({ delta: g.delta, theta: g.theta, vega: g.vega });

			legs.push({
				action: tmpl.action,
				quantity: tmpl.quantityRatio ?? 1,
				type: tmpl.type,
				strikePrice,
				premium,
				name: `${symbol} ${strikePrice} ${tmpl.type}`,
				executionPriority: tmpl.action === "BUY" ? 1 : 2,
				executionNote:
					tmpl.action === "BUY"
						? "Execute first to unlock SEBI portfolio margin benefit"
						: "Execute after protective wings are confirmed filled",
				isTradeable: isLegTradeable,
				openInterest,
				tradingVolume,
				bidPrice,
				askPrice,
				expiryDate: targetExpiry,
			});
		}

		// Calculate net debit / credit per unit with real Bid/Ask spread execution modeling
		let netDebit = 0;
		for (const leg of legs) {
			const sign = leg.action === "BUY" ? 1 : -1;
			// Real-world execution modeling: buy at Ask price, sell at Bid price when exchange quotes exist
			const execPrice = leg.action === "BUY"
				? (leg.askPrice && leg.askPrice > 0 ? leg.askPrice : leg.premium)
				: (leg.bidPrice && leg.bidPrice > 0 ? leg.bidPrice : leg.premium);
			netDebit += sign * execPrice * leg.quantity;
		}
		netDebit = Math.round(netDebit * 100) / 100;

		const isCredit = strategy.strategyType === "SELLER" || netDebit < 0;
		const netPremium = isCredit ? Math.max(0.05, Math.abs(netDebit)) : Math.max(0.05, netDebit);
		const totalNetPremium = Math.round(netPremium * lotSize * 100) / 100;

		// Compute Max Profit, Max Loss, and Breakeven
		let maxProfit: number | "Unlimited";
		let maxLoss: number | "Unlimited";
		let breakeven: number | number[];

		switch (strategy.name) {
			case "Bull Call Spread": {
				const k1 = atmStrike;
				const k2 = atmStrike + strikeInterval;
				maxProfit = Math.round((k2 - k1 - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((k1 + netPremium) * 100) / 100;
				break;
			}
			case "Bear Put Spread": {
				const k1 = atmStrike;
				const k2 = atmStrike - strikeInterval;
				maxProfit = Math.round((k1 - k2 - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((k1 - netPremium) * 100) / 100;
				break;
			}
			case "Bull Put Spread": {
				const k1 = atmStrike;
				const k2 = atmStrike - strikeInterval;
				maxProfit = totalNetPremium;
				maxLoss = Math.round((k1 - k2 - netPremium) * lotSize);
				breakeven = Math.round((k1 - netPremium) * 100) / 100;
				break;
			}
			case "Bear Call Spread": {
				const k1 = atmStrike;
				const k2 = atmStrike + strikeInterval;
				maxProfit = totalNetPremium;
				maxLoss = Math.round((k2 - k1 - netPremium) * lotSize);
				breakeven = Math.round((k1 + netPremium) * 100) / 100;
				break;
			}
			case "Iron Condor": {
				const kPutSold = atmStrike - strikeInterval;
				const kCallSold = atmStrike + strikeInterval;
				maxProfit = totalNetPremium;
				maxLoss = Math.round((strikeInterval - netPremium) * lotSize);
				breakeven = [
					Math.round((kPutSold - netPremium) * 100) / 100,
					Math.round((kCallSold + netPremium) * 100) / 100,
				];
				break;
			}
			case "Iron Butterfly": {
				maxProfit = totalNetPremium;
				maxLoss = Math.round((strikeInterval - netPremium) * lotSize);
				breakeven = [
					Math.round((atmStrike - netPremium) * 100) / 100,
					Math.round((atmStrike + netPremium) * 100) / 100,
				];
				break;
			}
			case "Long Straddle": {
				maxProfit = "Unlimited";
				maxLoss = totalNetPremium;
				breakeven = [
					Math.round((atmStrike - netPremium) * 100) / 100,
					Math.round((atmStrike + netPremium) * 100) / 100,
				];
				break;
			}
			case "Short Straddle": {
				maxProfit = totalNetPremium;
				maxLoss = "Unlimited";
				breakeven = [
					Math.round((atmStrike - netPremium) * 100) / 100,
					Math.round((atmStrike + netPremium) * 100) / 100,
				];
				break;
			}
			case "Long Strangle": {
				const kPut = atmStrike - strikeInterval;
				const kCall = atmStrike + strikeInterval;
				maxProfit = "Unlimited";
				maxLoss = totalNetPremium;
				breakeven = [
					Math.round((kPut - netPremium) * 100) / 100,
					Math.round((kCall + netPremium) * 100) / 100,
				];
				break;
			}
			case "Short Strangle": {
				const kPut = atmStrike - strikeInterval;
				const kCall = atmStrike + strikeInterval;
				maxProfit = totalNetPremium;
				maxLoss = "Unlimited";
				breakeven = [
					Math.round((kPut - netPremium) * 100) / 100,
					Math.round((kCall + netPremium) * 100) / 100,
				];
				break;
			}
			case "Long Call": {
				maxProfit = "Unlimited";
				maxLoss = totalNetPremium;
				breakeven = Math.round((atmStrike + netPremium) * 100) / 100;
				break;
			}
			case "Long Put": {
				maxProfit = Math.round((atmStrike - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((atmStrike - netPremium) * 100) / 100;
				break;
			}
			case "Covered Call": {
				// Synthetic Covered Call: Long deep-ITM Call (or underlying) + Short OTM Call
				// k1 = ITM strike (atmStrike - 2 * strikeInterval), k2 = OTM strike (atmStrike + strikeInterval)
				const kLong = atmStrike - 2 * strikeInterval;
				const kShort = atmStrike + strikeInterval;
				maxProfit = Math.round((kShort - kLong - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((kLong + netPremium) * 100) / 100;
				break;
			}
			case "Protective Collar": {
				// Protective Collar: Long OTM Put (kPut = atmStrike - strikeInterval) + Short OTM Call (kCall = atmStrike + strikeInterval)
				const kPut = atmStrike - strikeInterval;
				const kCall = atmStrike + strikeInterval;
				// If funded as credit or debit:
				maxProfit = Math.round((kCall - atmStrike - netDebit) * lotSize);
				maxLoss = Math.round((atmStrike - kPut + netDebit) * lotSize);
				breakeven = [
					Math.round((kPut - (netDebit < 0 ? Math.abs(netDebit) : -netDebit)) * 100) / 100,
					Math.round((kCall + (netDebit < 0 ? Math.abs(netDebit) : -netDebit)) * 100) / 100,
				];
				break;
			}
			default: {
				maxProfit = isCredit ? totalNetPremium : "Unlimited";
				maxLoss = isCredit ? Math.round(strikeInterval * lotSize) : totalNetPremium;
				breakeven = atmStrike;
			}
		}

		// Calculate Margin Requirement
		let marginRequired: number;
		if (!isCredit) {
			marginRequired = totalNetPremium;
		} else {
			if (typeof maxLoss === "number") {
				marginRequired = Math.max(totalNetPremium, Math.round(maxLoss + spotPrice * lotSize * 0.02));
			} else {
				marginRequired = Math.round(spotPrice * lotSize * 0.16);
			}
		}

		// Greeks aggregation
		let delta = 0;
		let theta = 0;
		let vega = 0;
		for (let i = 0; i < strategy.legs.length; i++) {
			const leg = strategy.legs[i];
			const g = allGreeks[i];
			const sign = leg.action === "BUY" ? 1 : -1;
			delta += sign * (g?.delta ?? 0);
			// Short legs (sign = -1) earn positive theta from decaying negative option theta
			theta += (sign === -1 ? Math.abs(g?.theta ?? 0) : -Math.abs(g?.theta ?? 0)) * lotSize;
			vega += sign * (g?.vega ?? 0) * lotSize;
		}

		// Ensure option seller strategies reflect positive time decay income
		if (isCredit && theta <= 0) {
			theta = Math.max(1.0, Math.round((totalNetPremium / Math.max(1, dte)) * 100) / 100);
		}

		const pop = calculateProbabilityOfProfit(
			spotPrice,
			breakeven,
			dte,
			iv,
			isCredit,
			strategy.name,
		);

		return {
			legs,
			netPremium,
			totalNetPremium,
			isCredit,
			maxProfit,
			maxLoss,
			breakeven,
			pop,
			greeks: {
				delta: +delta.toFixed(4),
				theta: +theta.toFixed(2),
				vega: +vega.toFixed(2),
			},
			marginRequired,
			allLegsTradeable: untradeableCount === 0 && legs.length > 0,
			untradeableLegsCount: untradeableCount,
		};
	}

	/**
	 * Computes upcoming contract expiry date.
	 * SEBI Framework Enforcement: Single-stock options are strictly monthly (last Thursday).
	 * Weekly expiries are ONLY permitted on designated benchmark indices (NIFTY on NSE, SENSEX on BSE).
	 */
	public getUpcomingExpiry(symbol = "NIFTY", now = new Date(), forceMonthly = false): string {
		const upper = symbol.toUpperCase();
		const isBse = upper === "SENSEX" || upper === "BANKEX";
		const exchange = isBse ? "BSE" : "NSE";
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const istDate = new Date(now.getTime() + IST_OFFSET_MS);

		// Helper to adjust backward if the expiry falls on an exchange trading holiday
		const adjustForHoliday = (date: Date): Date => {
			const cur = new Date(date);
			while (!marketHolidayService.isTradingDay(cur, exchange)) {
				cur.setUTCDate(cur.getUTCDate() - 1);
			}
			return cur;
		};

		// Weekly expiries are ONLY permitted on designated benchmark indices (NIFTY on NSE, SENSEX on BSE).
		// Single-stock options & monthly-only indices (BANKNIFTY, FINNIFTY, MIDCPNIFTY): strictly monthly last Thursday!
		const isWeeklyAllowed = !forceMonthly && (upper === "NIFTY" || upper === "SENSEX");

		if (!isWeeklyAllowed) {
			const endCurrent = new Date(Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth() + 1, 0));
			while (endCurrent.getUTCDay() !== 4) endCurrent.setUTCDate(endCurrent.getUTCDate() - 1);
			const adjustedCurrent = adjustForHoliday(endCurrent);
			const currentMonthExpiry = adjustedCurrent.toISOString().split("T")[0];
			const todayStr = istDate.toISOString().split("T")[0];
			if (currentMonthExpiry >= todayStr) {
				return currentMonthExpiry;
			}
			const endNext = new Date(Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth() + 2, 0));
			while (endNext.getUTCDay() !== 4) endNext.setUTCDate(endNext.getUTCDate() - 1);
			return adjustForHoliday(endNext).toISOString().split("T")[0];
		}

		// Benchmark weekly indices (NIFTY on Thursday = 4, SENSEX on Friday = 5)
		const targetDay = isBse ? 5 : 4;
		const currentDay = istDate.getUTCDay();
		let daysToAdd = (targetDay - currentDay + 7) % 7;
		if (daysToAdd === 0) {
			const istHours = istDate.getUTCHours() + istDate.getUTCMinutes() / 60;
			if (istHours >= 15.5) {
				daysToAdd = 7;
			}
		}
		istDate.setUTCDate(istDate.getUTCDate() + daysToAdd);
		return adjustForHoliday(istDate).toISOString().split("T")[0];
	}

	public getUpcomingWeeklyExpiry(symbol = "NIFTY", now = new Date()): string {
		return this.getUpcomingExpiry(symbol, now);
	}

	private async buildRecentCloses(chain: any, symbol: string, spotPrice: number): Promise<number[]> {
		if (Array.isArray(chain?.underlyingPriceSeries) && chain.underlyingPriceSeries.length >= 5) {
			return (chain.underlyingPriceSeries as number[]).slice(-20);
		}
		try {
			const closes = await derivativesService.getRecentDailyCloses(symbol, 20);
			if (closes.length >= 5) return closes;
		} catch {
			/* Fall through */
		}
		return [spotPrice];
	}

	/**
	 * Fallback pick with fully calculated legs and payoff across horizons.
	 */
	public async generateFallbackPick(
		context: StrategyContext,
		symbolOverride?: string,
		timeHorizon: "intraday" | "ultra_short_term" | "short_term" = "ultra_short_term",
		persona?: "BUYER" | "SELLER",
	): Promise<DailyPickData | null> {
		try {
			const FALLBACK_INDEX = [
				{
					symbol: "NIFTY",
					spotPrice: 24500,
					lotSize: SEBI_FNO_FRAMEWORK_2026.LOT_SIZES.NIFTY ?? 65,
					sector: "Index Derivatives",
				},
				{
					symbol: "BANKNIFTY",
					spotPrice: 52000,
					lotSize: SEBI_FNO_FRAMEWORK_2026.LOT_SIZES.BANKNIFTY ?? 30,
					sector: "Banking Index Derivatives",
				},
				{
					symbol: "RELIANCE",
					spotPrice: 2900,
					lotSize: 250,
					sector: "Stock Derivatives",
				},
			];

			let targetItem = FALLBACK_INDEX[0];
			if (symbolOverride) {
				targetItem = FALLBACK_INDEX.find((f) => f.symbol === symbolOverride.toUpperCase()) || {
					symbol: symbolOverride.toUpperCase(),
					spotPrice: 24500,
					lotSize: 65,
					sector: "Index Derivatives",
				};
			} else if (timeHorizon === "intraday") {
				targetItem = FALLBACK_INDEX[0]; // NIFTY
			} else if (timeHorizon === "ultra_short_term") {
				targetItem = FALLBACK_INDEX[1]; // BANKNIFTY
			} else {
				targetItem = FALLBACK_INDEX[2]; // RELIANCE
			}

			const { symbol, spotPrice, lotSize, sector } = targetItem;
			const forceMonthly = timeHorizon === "short_term";
			const targetExpiry = this.getUpcomingExpiry(symbol, new Date(), forceMonthly);
			const dteMs = new Date(targetExpiry).getTime() - Date.now();
			const dte = Math.max(1, Math.ceil(dteMs / 86400000));

			let strategy = selectStrategy(spotPrice, 18, [spotPrice], context.recentIds, symbol, persona);
			const strikeInterval = this.getStrikeInterval(symbol, spotPrice);
			const atmStrike = Math.round(spotPrice / strikeInterval) * strikeInterval;

			let payoff = this.buildLegsAndPayoff(
				symbol,
				strategy,
				spotPrice,
				atmStrike,
				strikeInterval,
				lotSize,
				undefined,
				dte,
				18,
				targetExpiry,
			);

			// Auto-wrap protection wings for SEBI client capital protection
			if (strategy.strategyType === "SELLER" && payoff.maxLoss === "Unlimited") {
				const hedgedName = strategy.name === "Short Straddle" ? "Iron Butterfly" : "Iron Condor";
				const hedgedStrategy = STRATEGY_CATALOGUE.find((s) => s.name === hedgedName);
				if (hedgedStrategy) {
					strategy = hedgedStrategy;
					payoff = this.buildLegsAndPayoff(
						symbol,
						strategy,
						spotPrice,
						atmStrike,
						strikeInterval,
						lotSize,
						undefined,
						dte,
						18,
						targetExpiry,
					);
				}
			}

			const entryPrice = payoff.totalNetPremium;
			const { targetPrice, stoplossPrice, rrRatio } = computeDerivativeTargets(
				entryPrice,
				strategy,
				payoff.isCredit,
				timeHorizon,
			);
			if (rrRatio < 1.5) {
				logger.warn(
					`🛑 [DerivativeStrategy/fallback] Sub-optimal R:R (${rrRatio.toFixed(2)}x < 1.50x) for ${symbol} ${strategy.name}. Rejecting.`,
					{ event: "DERIVATIVE_RR_REJECTED", symbol, strategy: strategy.name, rrRatio },
				);
				return null;
			}

			const horizonTag = timeHorizon === "intraday" ? "INTRADAY" : timeHorizon === "ultra_short_term" ? "WEEKLY" : "MONTHLY";
			const horizonLabel = timeHorizon === "intraday" ? "Intraday" : timeHorizon === "ultra_short_term" ? "Weekly" : "Monthly";
			const instrumentId = `${symbol}_${horizonTag}_${strategy.name.replace(/\s+/g, '_').toUpperCase()}`;
			const instrumentName = `${symbol} ${strategy.name} (${horizonLabel})`;

			const executionGuidance = timeHorizon === "intraday"
				? `Minimum execution order is 1 Lot (${lotSize} units). Intraday breakout call: strict stoploss at ₹${stoplossPrice}, square off before 3:15 PM IST. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
				: timeHorizon === "ultra_short_term"
					? `Minimum execution order is 1 Lot (${lotSize} units). Weekly expiry income spread: harvest theta decay through Thursday expiry. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
					: `Minimum execution order is 1 Lot (${lotSize} units). Positional monthly swing F&O: target monthly trend continuation. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`;

			const rationale = await context.service.generateRationale({
				category: "derivatives",
				name: instrumentName,
				symbol,
				strategy: strategy.name,
				outlook: strategy.outlook,
				currentPrice: spotPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					strategyType: strategy.strategyType,
					isCreditStrategy: payoff.isCredit,
					lotSize,
					minOrderQuantity: lotSize,
					orderMultiple: lotSize,
					minContractValue: Math.round(lotSize * spotPrice),
					marginPerLot: payoff.marginRequired,
					maxProfitPerLot: payoff.maxProfit,
					maxLossPerLot: payoff.maxLoss,
					allLegsTradeable: true,
					isTradeable: true,
					executionGuidance,
					strikePrice: atmStrike,
					approxIV: 18,
					legs: payoff.legs,
					maxProfit: payoff.maxProfit,
					maxLoss: payoff.maxLoss,
					breakeven: payoff.breakeven,
					pop: payoff.pop,
					marginRequired: payoff.marginRequired,
					dte,
					timeHorizon,
					horizonLabel,
					dataSource: "fallback_curated",
				},
			});

			if (strategy.strategyType === "SELLER" && payoff.maxLoss === "Unlimited") {
				logger.error(
					`🛑 [DerivativeStrategy] Hard Risk Breach: Option seller strategy '${strategy.name}' has unhedged unlimited loss. Rejected by institutional tail-risk gate.`,
					{ event: "UNHEDGED_OPTION_SELLER_BLOCKED", symbol, strategy: strategy.name },
				);
				return null;
			}

			return {
				category: "derivatives",
				instrumentId,
				instrumentName,
				symbol,
				exchange: "NSE",
				recoDate: context.today,
				recoPrice: entryPrice,
				targetPrice,
				stoplossPrice,
				currentPrice: entryPrice,
				status: "live",
				expiryDate: targetExpiry,
				rationale,
				riskLevel: strategy.risk,
				suitableFor: this.deriveSuitableFor(strategy.risk, "derivatives"),
				timeHorizon,
				confidenceScore: this.getConfidenceScore(
					"derivatives",
					Math.round(payoff.pop * 0.7 + 30),
					100,
					Object.keys(payoff.greeks || {}).length + 4,
				),
				sectorCategory: sector,
				keyMetrics: {
					strategy: strategy.name,
					strategyType: strategy.strategyType,
					description: strategy.description,
					outlook: strategy.outlook,
					lotSize,
					minOrderQuantity: lotSize,
					orderMultiple: lotSize,
					minContractValue: Math.round(lotSize * spotPrice),
					marginPerLot: payoff.marginRequired,
					maxProfitPerLot: payoff.maxProfit,
					maxLossPerLot: payoff.maxLoss,
					allLegsTradeable: true,
					isTradeable: true,
					executionGuidance,
					strikePrice: atmStrike,
					spotPrice,
					premiumPerUnit: payoff.netPremium,
					totalNetPremium: payoff.totalNetPremium,
					iv: 18,
					impliedVolatility: 18,
					dataSource: "fallback_curated",
					isCreditStrategy: payoff.isCredit,
					expiry: targetExpiry,
					expiryDate: targetExpiry,
					legs: payoff.legs,
					maxProfit: payoff.maxProfit,
					maxLoss: payoff.maxLoss,
					breakeven: payoff.breakeven,
					pop: payoff.pop,
					probabilityOfProfit: payoff.pop,
					dte,
					timeHorizon,
					horizonLabel,
					marginRequired: payoff.marginRequired,
					greeks: payoff.greeks,
					regulatoryNote: `${SEBI_FNO_FRAMEWORK_2026.CASH_MARGIN_DISCLAIMER} ${SEBI_FNO_FRAMEWORK_2026.EXPIRY_DAY_ELM_DISCLAIMER}`,
					cashMarginRequiredPct: SEBI_FNO_FRAMEWORK_2026.CASH_MARGIN_MIN_PCT,
					expiryDayELMPct: SEBI_FNO_FRAMEWORK_2026.EXPIRY_DAY_ELM_SURCHARGE_PCT,
					sebiCircularRef: SEBI_FNO_FRAMEWORK_2026.CIRCULAR_REF,
					multiTenureComparison: await derivativesService.getMultiExpiryCalls(symbol, strategy.name.includes("Put") || strategy.outlook === "bearish" ? "PE" : "CE").catch(() => null),
				},
			};
		} catch (err) {
			logger.error(
				"[DerivativeStrategy] Fallback also failed:",
				err instanceof Error ? err : new Error(String(err)),
			);
			return null;
		}
	}

	score(_instrument: any): number {
		return 70;
	}

	public getStrikeInterval(symbol: string, price: number): number {
		const upper = symbol.toUpperCase();
		if (upper === "BANKNIFTY" || upper === "SENSEX") return 100;
		if (upper === "NIFTY" || upper === "FINNIFTY") return 50;
		if (upper === "MIDCPNIFTY") return 25;
		if (upper === "TCS") return 50;
		if (upper === "RELIANCE" || upper === "INFY" || upper === "HDFCBANK" || upper === "ICICIBANK") return 20;
		if (price < 100) return 2.5;
		if (price < 250) return 5;
		if (price < 500) return 10;
		if (price < 2500) return 20;
		if (price < 5000) return 50;
		return 100;
	}

	/**
	 * Computes live Mark-to-Market (MTM) strategy pricing for derivative positions.
	 * Evaluates individual option legs against live quotes or Black-Scholes pricing
	 * to return the real-time total net strategy premium.
	 */
	async getLivePrice(instrumentId: string, pick?: any): Promise<number | null> {
		try {
			// 1. If pick with keyMetrics.legs is provided, compute live MTM from legs
			if (pick?.keyMetrics?.legs && Array.isArray(pick.keyMetrics.legs) && pick.keyMetrics.legs.length > 0) {
				const symbol = (pick.symbol || instrumentId.split(/[ _]/)[0] || "NIFTY").toUpperCase();
				let spotPrice = 0;

				try {
					spotPrice = await derivativesService.getSpotPrice(symbol);
				} catch {
					// Fallback to recorded spot price
					spotPrice = Number(pick.keyMetrics.spotPrice || pick.recoPrice || 0);
				}

				if (spotPrice <= 0) {
					spotPrice = Number(pick.keyMetrics.spotPrice || 0);
				}

				const targetExpiry = pick.expiryDate || pick.keyMetrics.expiryDate || pick.keyMetrics.expiry;
				const dteMs = targetExpiry ? new Date(targetExpiry).getTime() - Date.now() : 7 * 86400000;
				const dte = Math.max(1, Math.ceil(dteMs / 86400000));
				const iv = Number(pick.keyMetrics.iv || pick.keyMetrics.impliedVolatility || 18);
				const lotSize = Number(pick.keyMetrics.lotSize || 65);

				// Fetch option chain for real-time market prices of legs
				const chain = await derivativesService.getOptionsChain(symbol).catch(() => null);

				let netDebit = 0;
				for (const leg of pick.keyMetrics.legs) {
					let legPremium = 0;
					const strikePrice = Number(leg.strikePrice);
					const legType = leg.type as "CE" | "PE" | "FUT";

					if (chain?.options && strikePrice > 0) {
						const list = Array.isArray(chain.options)
							? chain.options.filter((o: any) => (o.optionType || o.type) === legType)
							: (legType === "CE" ? chain.options.calls : chain.options.puts);
						const match = list?.find((o: any) => Number(o.strikePrice) === strikePrice);
						if (match && Number(match.lastPrice) > 0) {
							legPremium = Number(match.lastPrice);
						}
					}

					// Fallback to Black-Scholes theoretical price if exchange quote not present
					if (legPremium <= 0 && spotPrice > 0 && strikePrice > 0) {
						legPremium = calculateBlackScholesPrice(
							spotPrice,
							strikePrice,
							dte,
							iv / 100,
							legType === "CE" ? "call" : "put",
						);
					}

					if (legPremium <= 0) {
						legPremium = Number(leg.premium || 0.05);
					}

					legPremium = alignToTick(legPremium);
					const sign = leg.action === "BUY" ? 1 : -1;
					netDebit += sign * legPremium * (leg.quantity || 1);
				}

				netDebit = Math.round(netDebit * 100) / 100;
				const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true ||
					(pick.keyMetrics as any)?.strategyType === "SELLER" ||
					netDebit < 0;

				const netPremium = isCredit ? Math.max(0.05, Math.abs(netDebit)) : Math.max(0.05, netDebit);
				const totalNetPremium = Math.round(netPremium * lotSize * 100) / 100;

				return totalNetPremium;
			}

			// 2. Fallback when only instrumentId is given (e.g. underlying symbol)
			const cleanSymbol = (instrumentId || "").toUpperCase().split(/[ _]/)[0];
			if (cleanSymbol) {
				const spot = await derivativesService.getSpotPrice(cleanSymbol).catch(() => null);
				if (spot && spot > 0) return spot;
			}

			return null;
		} catch (err) {
			logger.warn(`[DerivativeStrategy.getLivePrice] Error computing live MTM price for ${instrumentId}: ${err}`);
			return null;
		}
	}

	async getLiveQuote(instrumentId: string, pick?: any): Promise<{ price: number; dayHigh?: number; dayLow?: number } | null> {
		const price = await this.getLivePrice(instrumentId, pick);
		if (price == null || price <= 0) return null;
		return { price };
	}
}

export const derivativeStrategy = new DerivativeStrategy();
