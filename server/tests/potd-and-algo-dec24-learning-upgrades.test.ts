/**
 * @file potd-and-algo-dec24-learning-upgrades.test.ts
 * @description Unit tests verifying the Dec 24, 2026 live-telemetry POTD & Algo learning upgrades:
 *  1. Outlier & negative FD return sanitization + accrual non-directional category alert exemption
 *  2. 30d/90d blended defensive weight override merge (prevents clobbering `pe: 0.8`)
 *  3. ScorerCalibrationService stress clamp ceiling raised to 78
 *  4. BaseStrategy dynamic swing target/stop calibration for listed_stocks & etfs (>= 1.60x R:R)
 *  5. CommodityStrategy bearish/parabolic exhaustion penalties & exact 2.0:1 R:R
 *  6. AlgoSignalEngine region-isolated macro adjustment (US isolated from India LIQUIDITY_CONTRACTION)
 */

import { describe, expect, it } from "vitest";
import {
	isAccrualNonDirectionalCategory,
	mergeWindowWeightOverrides,
	sanitizeClosedPickReturnPct,
} from "../services/pick-outcome-analyzer";
import { computeRegimeAdjustedCategoryThreshold } from "../services/scorer-calibration-service";
import { BaseStrategy } from "../services/picks/base-strategy";
import {
	CommodityStrategy,
	type NormalizedCommodityCandidate,
} from "../services/picks/commodity-strategy";
import { computeRegionalMacroConfidenceAdjustment } from "../services/algo-signal-engine";
import {
	STRATEGY_CATALOGUE,
	enforceDerivativeRationaleConsistency,
	evaluateDerivativeGuardrails,
	selectStrategy,
} from "../services/picks/derivative-strategy";
import { shouldReanchorPreMarketIntradayDerivative } from "../services/pick-of-the-day-service";

class TestBaseStrategy extends BaseStrategy {
	public category = "listed_stocks" as const;
	public async generate() {
		return null;
	}
	public async getLivePrice() {
		return null;
	}
	public exposeTargets(
		category: "listed_stocks" | "etfs",
		volatility: number,
		currentPrice: number,
	) {
		return this.getDynamicTargetStoploss(category, volatility, currentPrice, "short_term");
	}
}

describe("Dec 24 POTD & Algo Closed-Loop Learning Upgrades", () => {
	it("1. quarantines negative FD returns & extreme ETF/MF/stock outliers and flags accrual categories", () => {
		expect(isAccrualNonDirectionalCategory("fixed_deposits")).toBe(true);
		expect(isAccrualNonDirectionalCategory("bonds")).toBe(true);
		expect(isAccrualNonDirectionalCategory("pre_ipo")).toBe(true);
		expect(isAccrualNonDirectionalCategory("sgb")).toBe(true);
		expect(isAccrualNonDirectionalCategory("listed_stocks")).toBe(false);
		expect(isAccrualNonDirectionalCategory("commodities")).toBe(false);

		expect(sanitizeClosedPickReturnPct("fixed_deposits", -20)).toMatchObject({
			valid: false,
			reason: "corrupted_negative_fd_return",
		});
		expect(sanitizeClosedPickReturnPct("fixed_deposits", 7.2)).toEqual({
			valid: true,
			value: 7.2,
		});
		expect(sanitizeClosedPickReturnPct("etfs", 232.1)).toMatchObject({
			valid: false,
			reason: "outlier_return_anomaly",
		});
		expect(sanitizeClosedPickReturnPct("etfs", 8.4)).toEqual({
			valid: true,
			value: 8.4,
		});
		expect(sanitizeClosedPickReturnPct("listed_stocks", 175)).toMatchObject({
			valid: false,
			reason: "outlier_return_anomaly",
		});
		expect(sanitizeClosedPickReturnPct("listed_stocks", 12.5)).toEqual({
			valid: true,
			value: 12.5,
		});
	});

	it("2. merges 30d and 90d weight overrides without clobbering `pe: 0.8` until recovery", () => {
		const mergedNoRecovery = mergeWindowWeightOverrides({
			prevOverrides: { pe: 0.8, rawQuantScore: 0.8, pop: 0.8 },
			currentDowngrades: { rawQuantScore: 0.8, pop: 0.8 },
			currentSignalEfficacy: [
				{ signal: "rawQuantScore", lift: 0.29, picksWithSignal: 394 },
				{ signal: "pop", lift: 0.0, picksWithSignal: 43 },
				{ signal: "pe", lift: 0.72, picksWithSignal: 18 },
			],
			windowDays: 90,
		});
		expect(mergedNoRecovery).toEqual({ pe: 0.8, rawQuantScore: 0.8, pop: 0.8 });

		const mergedWithRecovery = mergeWindowWeightOverrides({
			prevOverrides: { pe: 0.8, rawQuantScore: 0.8 },
			currentDowngrades: { rawQuantScore: 0.8 },
			currentSignalEfficacy: [
				{ signal: "rawQuantScore", lift: 0.3, picksWithSignal: 100 },
				{ signal: "pe", lift: 0.95, picksWithSignal: 25 },
			],
			windowDays: 90,
		});
		expect(mergedWithRecovery).toEqual({ rawQuantScore: 0.8 });
	});

	it("3. allows listed_stocks stress surcharge up to ceiling 78 while isolating global_stocks", () => {
		const indiaStress = computeRegimeAdjustedCategoryThreshold({
			category: "listed_stocks",
			baseThreshold: 72,
			domesticScore: 42,
			domesticRegime: "DOMESTIC_LIQUIDITY_STRESS",
		});
		expect(indiaStress.effectiveThreshold).toBe(77);
		expect(indiaStress.suppressTier2Relaxation).toBe(true);

		const clamped = computeRegimeAdjustedCategoryThreshold({
			category: "listed_stocks",
			baseThreshold: 75,
			domesticScore: 38,
		});
		expect(clamped.effectiveThreshold).toBe(78);

		const globalIsolated = computeRegimeAdjustedCategoryThreshold({
			category: "global_stocks",
			baseThreshold: 60,
			domesticScore: 38,
		});
		expect(globalIsolated.effectiveThreshold).toBe(60);
	});

	it("4. calibrates achievable swing targets for listed_stocks & etfs while enforcing >= 1.60x R:R", () => {
		const helper = new TestBaseStrategy();
		const stock = helper.exposeTargets("listed_stocks", 25, 1000);
		expect(stock.targetPct).toBeGreaterThanOrEqual(0.065);
		expect(stock.targetPct).toBeLessThanOrEqual(0.12);
		expect(stock.stoplossPct).toBeGreaterThanOrEqual(0.04);
		expect(stock.stoplossPct).toBeLessThanOrEqual(0.065);
		expect(stock.targetPct / stock.stoplossPct).toBeGreaterThanOrEqual(1.6);

		const etf = helper.exposeTargets("etfs", 16, 250);
		expect(etf.targetPct).toBeGreaterThanOrEqual(0.052);
		expect(etf.targetPct).toBeLessThanOrEqual(0.085);
		expect(etf.targetPct / etf.stoplossPct).toBeGreaterThanOrEqual(1.6);
	});

	it("5. penalizes bearish and parabolic commodity candidates while keeping bullish scores high", () => {
		const strat = new CommodityStrategy();
		const bullishGold: NormalizedCommodityCandidate = {
			id: "MCX_GOLD",
			symbol: "GOLD",
			name: "Gold",
			exchange: "MCX",
			price: 125000,
			unit: "₹/10g",
			changePercent: 0.9,
			trend: "Bullish",
			sectorCategory: "Commodities - Precious Metals",
		};
		const parabolicSilver: NormalizedCommodityCandidate = {
			...bullishGold,
			id: "MCX_SILVER",
			symbol: "SILVER",
			changePercent: 5.2,
		};
		const bearishCrude: NormalizedCommodityCandidate = {
			...bullishGold,
			id: "MCX_CRUDE_OIL",
			symbol: "CRUDE_OIL",
			changePercent: -2.1,
			trend: "Bearish",
			sectorCategory: "Commodities - Energy",
		};
		expect(strat.score(bullishGold)).toBeGreaterThanOrEqual(75);
		expect(strat.score(parabolicSilver)).toBeLessThan(strat.score(bullishGold) - 15);
		expect(strat.score(bearishCrude)).toBeLessThan(45);
	});

	it("6. isolates US BUY signals from India/global LIQUIDITY_CONTRACTION when global tailwinds are neutral", () => {
		const usInLiqContraction = computeRegionalMacroConfidenceAdjustment({
			symbol: "AAPL",
			signal: "buy",
			macroRegime: "LIQUIDITY_CONTRACTION",
			globalTailwindScore: 59,
			domesticScore: 47,
			domesticRegime: "SELECTIVE_STOCK_PICKING",
			hasCriticalTripwire: false,
			isDegraded: false,
		});
		expect(usInLiqContraction.confidenceDelta).toBe(0);
		expect(usInLiqContraction.notionalMultiplier).toBe(1.0);

		const indiaInLiqContraction = computeRegionalMacroConfidenceAdjustment({
			symbol: "TCS",
			signal: "buy",
			macroRegime: "LIQUIDITY_CONTRACTION",
			globalTailwindScore: 59,
			domesticScore: 47,
			domesticRegime: "SELECTIVE_STOCK_PICKING",
			hasCriticalTripwire: false,
			isDegraded: false,
		});
		expect(indiaInLiqContraction.confidenceDelta).toBe(-10);
		expect(indiaInLiqContraction.notionalMultiplier).toBe(0.75);

		const usInGlobalRiskOff = computeRegionalMacroConfidenceAdjustment({
			symbol: "MSFT",
			signal: "buy",
			macroRegime: "GLOBAL_RISK_OFF",
			globalTailwindScore: 55,
			hasCriticalTripwire: false,
			isDegraded: false,
		});
		expect(usInGlobalRiskOff.confidenceDelta).toBe(-10);
		expect(usInGlobalRiskOff.notionalMultiplier).toBe(0.75);

		const usLowGlobalTailwind = computeRegionalMacroConfidenceAdjustment({
			symbol: "NVDA",
			signal: "buy",
			macroRegime: "DOMESTIC_DECOUPLING",
			globalTailwindScore: 34,
			hasCriticalTripwire: false,
			isDegraded: false,
		});
		expect(usLowGlobalTailwind.confidenceDelta).toBe(-10);
		expect(usLowGlobalTailwind.notionalMultiplier).toBe(0.75);
	});

	it("7. blocks intraday Long Straddle without catalyst while allowing catalyst or weekly setups", () => {
		const intradayBuyer = selectStrategy(52000, 13, [52000], undefined, "BANKNIFTY", "BUYER", {
			dte: 6,
			timeHorizon: "intraday",
			hasCatalystBeforeExpiry: false,
		});
		expect(["Long Straddle", "Long Strangle"]).not.toContain(intradayBuyer.name);

		const catalystBuyer = selectStrategy(52000, 13, [52000], undefined, "BANKNIFTY", "BUYER", {
			dte: 6,
			timeHorizon: "intraday",
			hasCatalystBeforeExpiry: true,
		});
		expect(catalystBuyer.name).toBe("Long Straddle");

		const straddle = STRATEGY_CATALOGUE.find((s) => s.name === "Long Straddle")!;
		const report = evaluateDerivativeGuardrails({
			symbol: "BANKNIFTY",
			strategy: straddle,
			spotPrice: 52000,
			atmStrike: 52000,
			strikeInterval: 100,
			dte: 6,
			iv: 13,
			isIndexSymbol: true,
			timeHorizon: "intraday",
			hasCatalystBeforeExpiry: false,
			payoff: {
				legs: [
					{ action: "BUY", type: "CE", strikePrice: 52000, expiryDate: "2026-12-31", quantity: 1, lotSize: 30, premium: 415, isTradeable: true },
					{ action: "BUY", type: "PE", strikePrice: 52000, expiryDate: "2026-12-31", quantity: 1, lotSize: 30, premium: 415, isTradeable: true },
				],
				netPremium: 830,
				totalNetPremium: 24900,
				isCredit: false,
				maxProfit: "Unlimited",
				maxLoss: 24900,
				breakeven: [51170, 52830],
				pop: 44,
				greeks: { delta: 0, theta: -90, vega: 120 },
				marginRequired: 24900,
				allLegsTradeable: true,
				untradeableLegsCount: 0,
			},
			rrRatio: 1.67,
		});
		expect(report.passed).toBe(false);
		expect(report.failedGuardrails).toContain("LONG_VOL_INTRADAY_NO_CATALYST_BLOCKED");
	});

	it("8. replaces inverted LLM rationale on BANKNIFTY Long Straddle and re-anchors pre-market entries at open", () => {
		const fixed = enforceDerivativeRationaleConsistency({
			rationale: "We expect rapid premium erosion in low IV environment, favoring quick decay.",
			strategyName: "Long Straddle",
			strategyType: "BUYER",
			symbol: "BANKNIFTY",
			horizonLabel: "Intraday",
			targetPrice: 32385,
			stoplossPrice: 20427,
			breakeven: [51170, 52830],
		});
		expect(fixed.corrected).toBe(true);
		expect(fixed.reason).toBe("buyer_strategy_cited_seller_thesis");
		expect(fixed.rationale).not.toMatch(/premium erosion/i);
		expect(fixed.rationale).toContain("defined-risk debit structure");

		const aligned = enforceDerivativeRationaleConsistency({
			rationale: "BANKNIFTY debit spread targets directional breakout above 52,500.",
			strategyName: "Bull Call Spread",
			strategyType: "BUYER",
			symbol: "BANKNIFTY",
			horizonLabel: "Weekly",
			targetPrice: 12000,
			stoplossPrice: 6000,
		});
		expect(aligned.corrected).toBe(false);

		// Created pre-market (03:15 UTC = 08:45 IST), refreshed at 09:30 IST with live exchange_chain quote
		expect(
			shouldReanchorPreMarketIntradayDerivative({
				category: "derivatives",
				timeHorizon: "intraday",
				recoPrice: 24912,
				livePrice: 22100,
				createdAt: "2026-12-24T03:15:44.000Z",
				keyMetrics: { entryPriceSource: "bsm_theoretical" },
				livePriceSource: "exchange_chain",
				nowIstMinutes: 9 * 60 + 30,
			}),
		).toMatchObject({ shouldReanchor: true });

		// Never re-anchor twice
		expect(
			shouldReanchorPreMarketIntradayDerivative({
				category: "derivatives",
				timeHorizon: "intraday",
				recoPrice: 22100,
				livePrice: 21500,
				createdAt: "2026-12-24T03:15:44.000Z",
				keyMetrics: { reanchoredAtOpen: true, entryPriceSource: "bsm_theoretical" },
				livePriceSource: "exchange_chain",
				nowIstMinutes: 9 * 60 + 45,
			}),
		).toMatchObject({ shouldReanchor: false });

		// Outside 09:20–10:15 IST window
		expect(
			shouldReanchorPreMarketIntradayDerivative({
				category: "derivatives",
				timeHorizon: "intraday",
				recoPrice: 24912,
				livePrice: 20020.5,
				createdAt: "2026-12-24T03:15:44.000Z",
				keyMetrics: { entryPriceSource: "bsm_theoretical" },
				livePriceSource: "exchange_chain",
				nowIstMinutes: 15 * 60 + 25,
			}),
		).toMatchObject({ shouldReanchor: false });
	});
});
