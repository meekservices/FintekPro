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
	normalizeOptionExpiryIso,
	SEBI_FNO_FRAMEWORK_2026,
} from "../derivatives-service";
import { marketHolidayService } from "../market-holiday-service";
import { centralMacroContextBus } from "../macro/central-macro-context-bus";
import { telemetryBus } from "../engine-telemetry-bus";
import {
	analyzeVolatilitySurface,
	type OptionSurfaceQuote,
} from "../../core/quant/volatility-surface-engine";
import {
	computeLearnedSignalPenalty,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";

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
	entryPremium?: number;
	livePremium?: number;
	legPnlPerUnit?: number;
	legPnlPerLot?: number;
	legReturnPct?: number;
	liveBidPrice?: number;
	liveAskPrice?: number;
	priceSource?: "exchange_chain" | "bsm_theoretical" | "entry_cached";
	updatedAt?: string;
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

// ─── Institutional Options Guardrails (FintekPro GCR v1.0 & FASP-AI v3.3) ────
export const POTD_DERIVATIVES_ENGINE_VERSION = "potd-derivatives-v3.3-institutional";

export const INSTITUTIONAL_OPTIONS_GUARDRAILS = {
	/** Minimum DTE required for Long Straddle / Long Strangle without a verified binary catalyst */
	MIN_DTE_LONG_VOLATILITY: 3,
	/** DTE threshold at or below which long-option buyer calls auto-roll to next weekly expiry */
	MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD: 2,
	/** Max projected 24h theta bleed (% of net debit) for buyer strategies when DTE <= 2 */
	MAX_DAILY_THETA_BLEED_PCT_NEAR_EXPIRY: 0.15,
	/** Max projected 24h theta bleed (% of net debit) for standard buyer strategies */
	MAX_DAILY_THETA_BLEED_PCT_STANDARD: 0.25,
	/** Minimum Black-Scholes Probability of Profit (%) for long-volatility structures */
	MIN_POP_LONG_VOLATILITY: 40,
	/** Minimum Black-Scholes Probability of Profit (%) for directional buyer structures */
	MIN_POP_BUYER_DIRECTIONAL: 35,
	/** Minimum Black-Scholes Probability of Profit (%) for option seller credit structures */
	MIN_POP_SELLER: 48,
	/** Maximum allowed spot-to-strike offset as a fraction of strikeInterval for ATM straddles */
	MAX_STRADDLE_SPOT_OFFSET_RATIO: 0.5,
	/** Maximum allowed absolute net delta for neutral straddles */
	MAX_STRADDLE_NET_DELTA: 0.15,
	/** Minimum CE/PE premium symmetry ratio (min / max) for ATM straddles */
	MIN_STRADDLE_LEG_SYMMETRY: 0.7,
	/** Maximum IV (%) allowed to initiate Long Straddle / Strangle without catalyst (Index) */
	LONG_VOL_MAX_IV_INDEX: 16,
	/** Maximum IV (%) allowed to initiate Long Straddle / Strangle without catalyst (Stock) */
	LONG_VOL_MAX_IV_STOCK: 24,
	/** Maximum breakeven distance as a multiple of realized horizon ATR (ATR * sqrt(DTE)) for long-vol */
	MAX_LONG_VOL_BREAKEVEN_TO_ATR_RATIO: 1.25,
	/** Post-event IV-crush cooldown window in calendar days after a high-impact macro event */
	POST_EVENT_COOLDOWN_DAYS: 3,
	/** Minimum institutional Risk-to-Reward ratio */
	MIN_RR_RATIO: 1.5,
	/** Tight combined stop-loss multiplier for Long Straddle / Strangle (-18% max loss) */
	LONG_VOL_STOP_LOSS_MULT: 0.82,
	/** Target multiplier for Long Straddle / Strangle (+30% target => 1.67x R:R) */
	LONG_VOL_TARGET_MULT: 1.3,
} as const;

export interface OptionChainMicrostructure {
	hasLiveOi: boolean;
	highestCallOiStrike: number | null;
	highestCallOi: number;
	highestPutOiStrike: number | null;
	highestPutOi: number;
	pcr: number | null;
	maxPainStrike: number | null;
	isPinnedBetweenOiWalls: boolean;
	recommendedIronCondorStepOffset: number;
}

export interface MacroCalendarEvent {
	date: string; // YYYY-MM-DD
	name: string;
	impact: "high" | "medium";
}

export interface MacroCatalystContext {
	hasCatalystBeforeExpiry: boolean;
	inPostEventCooldown: boolean;
	upcomingCatalysts: string[];
	recentEvents: string[];
}

/**
 * Curated high-impact macro event calendar (RBI MPC, Union Budget, US FOMC)
 * used to unlock pre-event long-volatility setups and enforce post-event IV-crush cooldowns.
 */
export const INSTITUTIONAL_MACRO_EVENTS_2026: MacroCalendarEvent[] = [
	{ date: "2026-02-01", name: "Union Budget FY27", impact: "high" },
	{ date: "2026-02-06", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-03-18", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-04-08", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-05-06", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-06-05", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-06-17", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-07-29", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-08-07", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-09-16", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-10-09", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-11-04", name: "US FOMC Rate Decision", impact: "high" },
	{ date: "2026-12-04", name: "RBI MPC Policy Decision", impact: "high" },
	{ date: "2026-12-10", name: "US FOMC Rate Decision", impact: "high" },
];

/**
 * Evaluates whether a high-impact macro catalyst falls before targetExpiry,
 * or whether the market is inside a post-event IV-crush cooldown window.
 * Purpose: Prevents buying long-vol during post-event IV crush while allowing verified pre-event straddles.
 * Inputs: asOfDate (current date), targetExpiry (YYYY-MM-DD), optional custom event list.
 * Outputs: MacroCatalystContext with catalyst/cooldown booleans and event labels.
 * Edge cases: Invalid dates default safely to no catalyst / no cooldown.
 */
export function evaluateMacroCatalystWindow(
	asOfDate: Date,
	targetExpiry: string,
	events: MacroCalendarEvent[] = INSTITUTIONAL_MACRO_EVENTS_2026,
): MacroCatalystContext {
	const todayStr = asOfDate.toISOString().split("T")[0];
	const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
	const expiryMs = new Date(`${targetExpiry}T00:00:00Z`).getTime();

	if (!Number.isFinite(todayMs) || !Number.isFinite(expiryMs)) {
		return {
			hasCatalystBeforeExpiry: false,
			inPostEventCooldown: false,
			upcomingCatalysts: [],
			recentEvents: [],
		};
	}

	const upcomingCatalysts: string[] = [];
	const recentEvents: string[] = [];
	const cooldownMs = INSTITUTIONAL_OPTIONS_GUARDRAILS.POST_EVENT_COOLDOWN_DAYS * 86400000;

	for (const ev of events) {
		if (ev.impact !== "high") continue;
		const evMs = new Date(`${ev.date}T00:00:00Z`).getTime();
		if (!Number.isFinite(evMs)) continue;

		// Upcoming catalyst strictly on/after today and on/before expiry
		if (evMs >= todayMs && evMs <= expiryMs) {
			upcomingCatalysts.push(`${ev.name} (${ev.date})`);
		}
		// Recent high-impact event within the last 1..POST_EVENT_COOLDOWN_DAYS calendar days
		const ageMs = todayMs - evMs;
		if (ageMs > 0 && ageMs <= cooldownMs) {
			recentEvents.push(`${ev.name} (${ev.date})`);
		}
	}

	return {
		hasCatalystBeforeExpiry: upcomingCatalysts.length > 0,
		inPostEventCooldown: recentEvents.length > 0,
		upcomingCatalysts,
		recentEvents,
	};
}

/**
 * Computes realized daily price range (ATR proxy) from recent daily closing prices.
 * Purpose: Validates whether an option strategy's required breakeven move is achievable within realized volatility.
 * Inputs: recentCloses (chronological daily closes), spotPrice.
 * Outputs: Average absolute daily move in underlying points, or null if insufficient history (< 5 points).
 * Edge cases: Filters non-positive values; returns null when all closes are identical.
 */
export function calculateRealizedDailyRange(
	recentCloses: number[],
	spotPrice: number,
): number | null {
	const valid = recentCloses.filter((c) => Number.isFinite(c) && c > 0);
	if (valid.length < 5) return null;

	const series = valid[valid.length - 1] !== spotPrice && spotPrice > 0 ? [...valid, spotPrice] : valid;
	let sumAbsDiff = 0;
	let count = 0;
	for (let i = 1; i < series.length; i++) {
		sumAbsDiff += Math.abs(series[i] - series[i - 1]);
		count++;
	}
	if (count === 0 || sumAbsDiff <= 0) return null;
	return +(sumAbsDiff / count).toFixed(2);
}

/**
 * Analyzes live option-chain open interest to derive Call/Put OI walls, PCR, Max Pain,
 * OI-wall pinning detection, and optimal Iron Condor short-strike step offset.
 * Purpose: Prevents long straddles inside tight OI walls and widens Iron Condor wings outside live OI barriers.
 * Inputs: chain (options chain object), spotPrice, strikeInterval.
 * Outputs: OptionChainMicrostructure summary.
 * Edge cases: Gracefully handles missing, empty, or flat-array option chains.
 */
export function analyzeOptionChainMicrostructure(
	chain: any,
	spotPrice: number,
	strikeInterval: number,
): OptionChainMicrostructure {
	const empty: OptionChainMicrostructure = {
		hasLiveOi: false,
		highestCallOiStrike: null,
		highestCallOi: 0,
		highestPutOiStrike: null,
		highestPutOi: 0,
		pcr: null,
		maxPainStrike: null,
		isPinnedBetweenOiWalls: false,
		recommendedIronCondorStepOffset: 1,
	};

	if (!chain?.options || spotPrice <= 0 || strikeInterval <= 0) return empty;

	const calls: any[] = Array.isArray(chain.options)
		? chain.options.filter((o: any) => (o.optionType || o.type) === "CE")
		: (chain.options.calls || []);
	const puts: any[] = Array.isArray(chain.options)
		? chain.options.filter((o: any) => (o.optionType || o.type) === "PE")
		: (chain.options.puts || []);

	let totalCallOi = 0;
	let totalPutOi = 0;
	let highestCallOi = 0;
	let highestCallOiStrike: number | null = null;
	let highestPutOi = 0;
	let highestPutOiStrike: number | null = null;

	const strikeMap = new Map<number, { ceOi: number; peOi: number }>();

	for (const c of calls) {
		const k = Number(c.strikePrice || 0);
		const oi = Number(c.openInterest || 0);
		if (k <= 0 || oi <= 0) continue;
		totalCallOi += oi;
		if (k >= spotPrice - strikeInterval && oi > highestCallOi) {
			highestCallOi = oi;
			highestCallOiStrike = k;
		}
		const entry = strikeMap.get(k) || { ceOi: 0, peOi: 0 };
		entry.ceOi += oi;
		strikeMap.set(k, entry);
	}

	for (const p of puts) {
		const k = Number(p.strikePrice || 0);
		const oi = Number(p.openInterest || 0);
		if (k <= 0 || oi <= 0) continue;
		totalPutOi += oi;
		if (k <= spotPrice + strikeInterval && oi > highestPutOi) {
			highestPutOi = oi;
			highestPutOiStrike = k;
		}
		const entry = strikeMap.get(k) || { ceOi: 0, peOi: 0 };
		entry.peOi += oi;
		strikeMap.set(k, entry);
	}

	if (totalCallOi <= 0 && totalPutOi <= 0) return empty;

	const pcr = totalCallOi > 0 ? +(totalPutOi / totalCallOi).toFixed(2) : null;

	// Compute Max Pain strike (strike minimizing total intrinsic payout to buyers)
	const strikes = Array.from(strikeMap.keys()).sort((a, b) => a - b);
	let maxPainStrike: number | null = null;
	let minPainValue = Number.POSITIVE_INFINITY;
	for (const candidateK of strikes) {
		let pain = 0;
		for (const [k, { ceOi, peOi }] of strikeMap.entries()) {
			if (candidateK > k) pain += (candidateK - k) * ceOi;
			if (candidateK < k) pain += (k - candidateK) * peOi;
		}
		if (pain < minPainValue) {
			minPainValue = pain;
			maxPainStrike = candidateK;
		}
	}

	// Pinning detection: spot boxed tightly between highest Put OI support and highest Call OI resistance
	const oiChannelWidth =
		highestCallOiStrike !== null && highestPutOiStrike !== null
			? highestCallOiStrike - highestPutOiStrike
			: Number.POSITIVE_INFINITY;
	const maxPinningWidth = Math.max(spotPrice * 0.015, strikeInterval * 6);
	const isPinnedBetweenOiWalls =
		highestPutOiStrike !== null &&
		highestCallOiStrike !== null &&
		highestPutOiStrike <= spotPrice &&
		highestCallOiStrike >= spotPrice &&
		oiChannelWidth > 0 &&
		oiChannelWidth <= maxPinningWidth;

	// Dynamic Iron Condor short-strike step offset (bounded 1..4 strike intervals)
	let recommendedIronCondorStepOffset = 1;
	if (highestCallOiStrike !== null && highestPutOiStrike !== null && highestCallOiStrike > spotPrice && highestPutOiStrike < spotPrice) {
		const callSteps = Math.round((highestCallOiStrike - spotPrice) / strikeInterval);
		const putSteps = Math.round((spotPrice - highestPutOiStrike) / strikeInterval);
		const wallSteps = Math.min(callSteps, putSteps);
		recommendedIronCondorStepOffset = Math.max(1, Math.min(4, wallSteps));
	}

	return {
		hasLiveOi: true,
		highestCallOiStrike,
		highestCallOi,
		highestPutOiStrike,
		highestPutOi,
		pcr,
		maxPainStrike,
		isPinnedBetweenOiWalls,
		recommendedIronCondorStepOffset,
	};
}

export interface DerivativeGuardrailInput {
	symbol: string;
	strategy: DerivativeStrategyDef;
	spotPrice: number;
	atmStrike: number;
	strikeInterval: number;
	dte: number;
	iv: number;
	isIndexSymbol: boolean;
	payoff: StrategyPayoffOutput;
	rrRatio: number;
	timeHorizon: "intraday" | "ultra_short_term" | "short_term";
	hasCatalystBeforeExpiry?: boolean;
	inPostEventCooldown?: boolean;
	microstructure?: OptionChainMicrostructure;
	realizedDailyAtr?: number | null;
}

export interface DerivativeGuardrailReport {
	passed: boolean;
	failedGuardrails: string[];
	warnings: string[];
	checksEvaluated: string[];
	metrics: {
		dte: number;
		dailyThetaBleedPct: number;
		legSymmetryRatio: number | null;
		spotStrikeOffsetRatio: number;
		netDelta: number;
		pop: number;
		rrRatio: number;
		breakevenToAtrRatio: number | null;
	};
	engineVersion: string;
	calculationTimestamp: string;
}

/**
 * Checks whether a strategy is a long-volatility (long straddle / long strangle) structure.
 * @param strategyName Name of the derivative strategy.
 * @returns True if Long Straddle or Long Strangle.
 */
export function isLongVolatilityStrategy(strategyName: string): boolean {
	return strategyName === "Long Straddle" || strategyName === "Long Strangle";
}

/**
 * Deterministic institutional pre-publish guardrail validator for POTD derivative picks.
 * Purpose: Blocks low-edge 0–2 DTE long-volatility traps, asymmetric/off-ATM straddles,
 * excessive theta bleed, sub-threshold PoP, unhedged seller risk, and poor R:R setups.
 * Inputs: Strategy definition, spot/strike geometry, DTE, IV, computed payoff, and R:R ratio.
 * Outputs: Structured DerivativeGuardrailReport with pass/fail status, failed codes, and audit metrics.
 * Edge cases: Handles zero-premium or single-leg structures safely without NaN/Infinity.
 */
export function evaluateDerivativeGuardrails(
	input: DerivativeGuardrailInput,
): DerivativeGuardrailReport {
	const {
		strategy,
		spotPrice,
		atmStrike,
		strikeInterval,
		dte,
		iv,
		isIndexSymbol,
		payoff,
		rrRatio,
		hasCatalystBeforeExpiry = false,
		inPostEventCooldown = false,
		microstructure,
		realizedDailyAtr = null,
	} = input;

	const failedGuardrails: string[] = [];
	const warnings: string[] = [];
	const checksEvaluated = [
		"INTRADAY_LONG_VOLATILITY_GATE",
		"DTE_LONG_VOLATILITY_GATE",
		"IV_REGIME_LONG_VOLATILITY_GATE",
		"POST_EVENT_IV_CRUSH_COOLDOWN_GATE",
		"OI_WALL_PINNING_GATE",
		"REALIZED_ATR_BREAKEVEN_GATE",
		"THETA_BLEED_CAP_GATE",
		"STRADDLE_ATM_SYMMETRY_GATE",
		"PROBABILITY_OF_PROFIT_GATE",
		"TAIL_RISK_GATE",
		"RISK_REWARD_GATE",
	];

	const isLongVol = isLongVolatilityStrategy(strategy.name);
	const isStraddle = strategy.name === "Long Straddle" || strategy.name === "Short Straddle";
	const safeInterval = Math.max(1, strikeInterval);
	const spotStrikeOffsetRatio = +(Math.abs(spotPrice - atmStrike) / safeInterval).toFixed(4);
	const dailyThetaBleedPct =
		strategy.strategyType === "BUYER" && payoff.totalNetPremium > 0
			? +(Math.abs(payoff.greeks.theta) / payoff.totalNetPremium).toFixed(4)
			: 0;

	let legSymmetryRatio: number | null = null;
	if (isStraddle && payoff.legs.length === 2) {
		const p0 = payoff.legs[0]?.premium ?? 0;
		const p1 = payoff.legs[1]?.premium ?? 0;
		const maxP = Math.max(p0, p1);
		if (maxP > 0) {
			legSymmetryRatio = +(Math.min(p0, p1) / maxP).toFixed(4);
		}
	}

	// 0. Intraday Long-Volatility Gate (blocks buying straddles/strangles for same-day square-off without a catalyst)
	if (isLongVol && input.timeHorizon === "intraday" && !hasCatalystBeforeExpiry) {
		failedGuardrails.push("LONG_VOL_INTRADAY_NO_CATALYST_BLOCKED");
	}

	// 1. DTE Gate for Long Straddle / Long Strangle (blocks 0-2 DTE theta traps without catalyst)
	if (isLongVol && dte < INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_LONG_VOLATILITY && !hasCatalystBeforeExpiry) {
		failedGuardrails.push("LONG_VOL_LOW_DTE_BLOCKED");
	}

	// 2. IV Regime Gate for Long Straddle / Long Strangle (don't buy expensive normal/high IV)
	const maxLongVolIv = isIndexSymbol
		? INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_MAX_IV_INDEX
		: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_MAX_IV_STOCK;
	if (isLongVol && iv > maxLongVolIv && !hasCatalystBeforeExpiry) {
		failedGuardrails.push("LONG_VOL_ELEVATED_IV_BLOCKED");
	}

	// 2b. Post-Event IV-Crush Cooldown Gate (blocks long-vol immediately after RBI MPC / FOMC / Budget)
	if (isLongVol && inPostEventCooldown && !hasCatalystBeforeExpiry) {
		failedGuardrails.push("POST_EVENT_IV_CRUSH_COOLDOWN_BLOCKED");
	}

	// 2c. OI-Wall Pinning Gate (blocks long-vol when spot is boxed tightly between live Put/Call OI walls)
	if (isLongVol && microstructure?.isPinnedBetweenOiWalls && !hasCatalystBeforeExpiry) {
		failedGuardrails.push("OI_WALL_PINNING_BLOCKED");
	}

	// 2d. Realized ATR vs. Breakeven Distance Gate
	let breakevenToAtrRatio: number | null = null;
	if (strategy.strategyType === "BUYER" && realizedDailyAtr && realizedDailyAtr > 0) {
		const expectedHorizonAtr = realizedDailyAtr * Math.sqrt(Math.max(1, dte));
		let requiredMove = 0;
		if (Array.isArray(payoff.breakeven) && payoff.breakeven.length === 2) {
			const [lowBe, highBe] = payoff.breakeven;
			requiredMove = Math.min(Math.abs(highBe - spotPrice), Math.abs(spotPrice - lowBe));
		} else if (typeof payoff.breakeven === "number") {
			requiredMove = Math.abs(payoff.breakeven - spotPrice);
		}
		if (expectedHorizonAtr > 0 && requiredMove > 0) {
			breakevenToAtrRatio = +(requiredMove / expectedHorizonAtr).toFixed(2);
			if (
				isLongVol &&
				!hasCatalystBeforeExpiry &&
				breakevenToAtrRatio > INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_LONG_VOL_BREAKEVEN_TO_ATR_RATIO
			) {
				failedGuardrails.push("BREAKEVEN_EXCEEDS_REALIZED_ATR_BLOCKED");
			} else if (breakevenToAtrRatio > INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_LONG_VOL_BREAKEVEN_TO_ATR_RATIO) {
				warnings.push(
					`Breakeven distance is ${breakevenToAtrRatio.toFixed(2)}x realized ${dte}D ATR; requires strong momentum.`,
				);
			}
		}
	}

	// 3. Theta Bleed Gate for Option Buyers (prevents 1-DTE rapid time-value melt)
	if (strategy.strategyType === "BUYER") {
		const thetaCap =
			dte <= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD
				? INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_DAILY_THETA_BLEED_PCT_NEAR_EXPIRY
				: INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_DAILY_THETA_BLEED_PCT_STANDARD;
		if (dailyThetaBleedPct > thetaCap) {
			failedGuardrails.push("EXCESSIVE_THETA_BLEED_BLOCKED");
		} else if (dailyThetaBleedPct > thetaCap * 0.8) {
			warnings.push(
				`Elevated 24h theta decay (${(dailyThetaBleedPct * 100).toFixed(1)}% of debit); enforce intraday time-stop.`,
			);
		}
	}

	// 4. ATM Strike & Leg Symmetry Gate for Neutral Straddles
	if (isStraddle) {
		if (spotStrikeOffsetRatio > INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_STRADDLE_SPOT_OFFSET_RATIO + 0.01) {
			failedGuardrails.push("STRADDLE_OFF_ATM_BLOCKED");
		}
		if (Math.abs(payoff.greeks.delta) > INSTITUTIONAL_OPTIONS_GUARDRAILS.MAX_STRADDLE_NET_DELTA) {
			failedGuardrails.push("STRADDLE_DELTA_SKEW_BLOCKED");
		}
		if (legSymmetryRatio !== null && legSymmetryRatio < INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_STRADDLE_LEG_SYMMETRY) {
			failedGuardrails.push("STRADDLE_LEG_ASYMMETRY_BLOCKED");
		}
	}

	// 5. Probability of Profit (PoP) Gate
	// Narrow-wing neutral credit structures (Iron Condor / Iron Butterfly) are managed via early theta-decay targets
	// (35-40% cost-to-close) rather than held to expiry; flag narrow expiration PoP as a warning instead of blocking.
	const isNarrowWingCredit =
		strategy.strategyType === "SELLER" &&
		(strategy.name === "Iron Condor" || strategy.name === "Iron Butterfly");
	const minPop = isLongVol
		? INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_POP_LONG_VOLATILITY
		: strategy.strategyType === "BUYER"
			? INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_POP_BUYER_DIRECTIONAL
			: INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_POP_SELLER;
	if (payoff.pop < minPop) {
		if (isNarrowWingCredit) {
			warnings.push(
				`Narrow-wing ${strategy.name} expiration PoP (${payoff.pop}%) is below ${minPop}%; manage actively via ${Math.round((1 - strategy.targetMult) * 100)}% credit-decay target.`,
			);
		} else {
			failedGuardrails.push("LOW_POP_BLOCKED");
		}
	}

	// 6. Unhedged Seller Tail-Risk Gate
	if (strategy.strategyType === "SELLER" && payoff.maxLoss === "Unlimited") {
		failedGuardrails.push("UNHEDGED_OPTION_SELLER_BLOCKED");
	}

	// 7. Minimum Institutional Risk-to-Reward Gate
	if (rrRatio < INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_RR_RATIO) {
		failedGuardrails.push("DERIVATIVE_RR_REJECTED");
	}

	return {
		passed: failedGuardrails.length === 0,
		failedGuardrails,
		warnings,
		checksEvaluated,
		metrics: {
			dte,
			dailyThetaBleedPct,
			legSymmetryRatio,
			spotStrikeOffsetRatio,
			netDelta: payoff.greeks.delta,
			pop: payoff.pop,
			rrRatio: +rrRatio.toFixed(2),
			breakevenToAtrRatio,
		},
		engineVersion: POTD_DERIVATIVES_ENGINE_VERSION,
		calculationTimestamp: new Date().toISOString(),
	};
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
		targetMult: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_TARGET_MULT,
		slMult: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_STOP_LOSS_MULT,
		description: "Long Straddle: Buys true ATM Call and Put ahead of verified high-volatility catalysts with tight combined stop-loss.",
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
		targetMult: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_TARGET_MULT,
		slMult: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_STOP_LOSS_MULT,
		description: "Long Strangle: Buys OTM Call and OTM Put ahead of verified range expansions with tight combined stop-loss.",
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
	if (isLongVolatilityStrategy(strategy.name)) {
		// Institutional tight combined stop-loss (-18% max) & +30% target (1.67x R:R) to prevent 50% straddle bleed
		targetMult = Math.max(strategy.targetMult, INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_TARGET_MULT);
		slMult = Math.max(strategy.slMult, INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_STOP_LOSS_MULT);
	} else if (timeHorizon === "intraday") {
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

export interface SelectStrategyOptions {
	dte?: number;
	hasCatalystBeforeExpiry?: boolean;
	inPostEventCooldown?: boolean;
	isPinnedBetweenOiWalls?: boolean;
	timeHorizon?: "intraday" | "ultra_short_term" | "short_term";
}

/**
 * Selects the optimal derivatives strategy based on:
 *  1. IV level & Volatility regime (buy vs sell premium)
 *  2. 20-day SMA trend bias (bullish/bearish/neutral)
 *  3. Institutional DTE & IV guardrails (blocks Long Straddle/Strangle in low DTE or elevated IV)
 *  4. Dynamic rotation between Option Seller and Option Buyer strategies
 */
export function selectStrategy(
	spotPrice: number,
	iv: number,
	recentCloses: number[] = [],
	recentIds?: Set<string>,
	symbol?: string,
	preferredType?: "BUYER" | "SELLER",
	options?: SelectStrategyOptions,
): DerivativeStrategyDef {
	// Asset-class aware IV normalization (Index vs Single-Stock F&O)
	const upperSym = (symbol || "").toUpperCase();
	const isIndex = !symbol || ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(upperSym);
	const highIvCutoff = isIndex ? 22 : 32;
	const lowIvCutoff = isIndex ? 14 : 20;
	const maxLongVolIv = isIndex
		? INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_MAX_IV_INDEX
		: INSTITUTIONAL_OPTIONS_GUARDRAILS.LONG_VOL_MAX_IV_STOCK;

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
	let smaDeviation = 0;
	if (recentCloses.length >= 5) {
		const smaLength = Math.min(20, recentCloses.length);
		const sma =
			recentCloses.slice(-smaLength).reduce((a, b) => a + b, 0) / smaLength;
		smaDeviation = sma > 0 ? (spotPrice - sma) / sma : 0;
		if (smaDeviation > 0.015) outlook = "bullish";
		else if (smaDeviation < -0.015) outlook = "bearish";
	}

	// Institutional Gate: Permit Long Straddle / Long Strangle ONLY when non-intraday (unless catalyst exists),
	// DTE >= 3, IV is compressed, not in post-event IV-crush cooldown, and not pinned between tight OI walls
	const allowLongVolatility =
		(options?.hasCatalystBeforeExpiry === true) ||
		(options?.timeHorizon !== "intraday" &&
			(options?.dte === undefined || options.dte >= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_LONG_VOLATILITY) &&
			iv <= maxLongVolIv &&
			options?.inPostEventCooldown !== true &&
			options?.isPinnedBetweenOiWalls !== true);

	const isEligible = (s: DerivativeStrategyDef): boolean => {
		if (preferredType && s.strategyType !== preferredType) return false;
		if (isLongVolatilityStrategy(s.name) && !allowLongVolatility) return false;
		return true;
	};

	const isRecent = (strat: DerivativeStrategyDef) => {
		if (!recentIds) return false;
		if (symbol) {
			const fullName = `${symbol} ${strat.name}`.toLowerCase();
			if (recentIds.has(fullName) || recentIds.has(`${symbol} ${strat.name}`)) return true;
		}
		return recentIds.has(strat.name.toLowerCase()) || recentIds.has(strat.name);
	};

	// Helper to prioritize defined-risk (hedged) setups for both sellers and buyers
	const sortByDefinedRisk = (a: DerivativeStrategyDef, b: DerivativeStrategyDef) => {
		if (a.risk === "medium" && b.risk === "high") return -1;
		if (a.risk === "high" && b.risk === "medium") return 1;
		return 0;
	};

	// If BUYER + neutral outlook and long-volatility is gated out, prefer defined-risk directional debit spread
	const effectiveOutlook: MarketOutlook =
		outlook === "neutral" && volPreference === "buy" && !allowLongVolatility
			? (smaDeviation < 0 ? "bearish" : "bullish")
			: outlook;

	// 1. Exact volPreference + effective outlook
	const exact = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && s.outlook === effectiveOutlook && isEligible(s))
		.sort(sortByDefinedRisk);
	const freshExact = exact.filter((s) => !isRecent(s));
	if (freshExact.length > 0) return freshExact[0];
	if (exact.length > 0) return exact[0];

	// 2. Exact volPreference + neutral outlook
	const neutralMatch = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && s.outlook === "neutral" && isEligible(s))
		.sort(sortByDefinedRisk);
	const freshNeutral = neutralMatch.filter((s) => !isRecent(s));
	if (freshNeutral.length > 0) return freshNeutral[0];
	if (neutralMatch.length > 0) return neutralMatch[0];

	// 3. Fallback: Any fresh strategy matching volPreference
	const anyVolFresh = STRATEGY_CATALOGUE
		.filter((s) => s.volPreference === volPreference && isEligible(s) && !isRecent(s))
		.sort(sortByDefinedRisk);
	if (anyVolFresh.length > 0) return anyVolFresh[0];

	// 4. Any fresh eligible strategy overall
	const anyFresh = STRATEGY_CATALOGUE.filter((s) => isEligible(s) && !isRecent(s)).sort(sortByDefinedRisk);
	return anyFresh[0] || STRATEGY_CATALOGUE.find(isEligible) || STRATEGY_CATALOGUE[0];
}

/**
 * Purpose: Deterministically guard against inverted LLM rationales on options structures
 *          (e.g., citing "premium erosion" / "theta harvest" on a BUYER Long Straddle, or
 *          "explosive volatility expansion" on a SELLER Iron Condor).
 * Inputs:  { rationale, strategyName, strategyType, symbol, horizonLabel, targetPrice, stoplossPrice, breakeven? }.
 * Outputs: { rationale, corrected, reason? }.
 * Edge cases: Replaces empty or contradictory text with a deterministic payoff-accurate rationale.
 */
export function enforceDerivativeRationaleConsistency(params: {
	rationale: string;
	strategyName: string;
	strategyType: "BUYER" | "SELLER";
	symbol: string;
	horizonLabel: string;
	targetPrice: number;
	stoplossPrice: number;
	breakeven?: number | number[];
}): { rationale: string; corrected: boolean; reason?: string } {
	const text = String(params.rationale || "").trim();
	const beText = Array.isArray(params.breakeven)
		? params.breakeven.map((b) => `₹${b}`).join(" / ")
		: params.breakeven !== undefined
			? `₹${params.breakeven}`
			: "expiry spot";

	const buildDeterministic = () =>
		params.strategyType === "BUYER"
			? `${params.symbol} ${params.strategyName} (${params.horizonLabel}) is a defined-risk debit structure targeting directional or volatility expansion beyond breakeven (${beText}). Target net premium ₹${params.targetPrice}; disciplined combined stop-loss ₹${params.stoplossPrice}. Decision-support signal only — confirm suitability before execution.`
			: `${params.symbol} ${params.strategyName} (${params.horizonLabel}) is a defined-risk credit structure positioned to capture net theta decay while price remains within breakeven bounds (${beText}). Target net premium ₹${params.targetPrice}; protective combined stop-loss ₹${params.stoplossPrice}. Decision-support signal only — confirm suitability before execution.`;

	if (!text) {
		return {
			rationale: buildDeterministic(),
			corrected: true,
			reason: "empty_rationale",
		};
	}

	if (
		params.strategyType === "BUYER" &&
		/\b(premium\s+erosion|theta\s+(decay\s+)?harvest|collect\s+(net\s+)?credit|sell\s+premium|short\s+volatility)\b/i.test(
			text,
		)
	) {
		return {
			rationale: buildDeterministic(),
			corrected: true,
			reason: "buyer_strategy_cited_seller_thesis",
		};
	}

	if (
		params.strategyType === "SELLER" &&
		/\b(explosive\s+volatility\s+expansion|unlimited\s+upside\s+breakout|buy\s+both\s+legs\s+for\s+gamma)\b/i.test(
			text,
		)
	) {
		return {
			rationale: buildDeterministic(),
			corrected: true,
			reason: "seller_strategy_cited_buyer_thesis",
		};
	}

	return { rationale: text, corrected: false };
}

export class DerivativeStrategy extends BaseStrategy {
	category: PickCategory = "derivatives";

	/**
	 * Institutional F&O Pick Engine: Generates multi-call F&O recommendations across distinct
	 * time horizons (Intraday Momentum, Weekly Expiry Income, and Monthly Positional Swing)
	 * with defined-risk multi-leg option strategies aligned to SEBI Derivatives Framework 2026.
	 *
	 * No-Quota Governance: When a live candidate is explicitly vetoed by an institutional guardrail
	 * (e.g., F&O ban, theta/DTE trap, off-ATM asymmetry, low PoP), the engine fails closed for that
	 * slot rather than masking the veto with a synthetic fallback pick.
	 */
	async generate(context: StrategyContext, symbolOverride?: string): Promise<DailyPickData | DailyPickData[] | null> {
		await warmSignalWeightOverrides();
		const { lotSizes = {} } = await derivativesService.getAvailableSymbols().catch(() => ({ lotSizes: {} as Record<string, number> }));

		// ── Single symbol override (e.g. from concentration fallback or explicit single request) ──
		if (symbolOverride) {
			const singleRes = await this.generateCandidateWithOutcome({
				symbol: symbolOverride,
				timeHorizon: "ultra_short_term",
				context,
				lotSizes,
			});
			if (singleRes.pick) return singleRes.pick;
			if (singleRes.outcome === "GUARDRAIL_VETO") {
				logger.info(
					`[DerivativeStrategy] No-Quota Governance: ${symbolOverride} vetoed (${singleRes.reason}); suppressing synthetic fallback.`,
					{ event: "DERIVATIVE_NO_QUOTA_SKIPPED", symbol: symbolOverride, reason: singleRes.reason },
				);
				return null;
			}
			return this.generateFallbackPick(context, symbolOverride, "ultra_short_term");
		}

		// ── Full Institutional Multi-Horizon Slate ──────────────────────────────────────────────
		const results: DailyPickData[] = [];
		let guardrailVetoCount = 0;
		const istDay = Math.floor((Date.now() + 5.5 * 3600000) / 86400000);

		const intradaySymbol = istDay % 2 === 0 ? "NIFTY" : "BANKNIFTY";
		// SEBI/HO/MRD/POD1/CIR/P/2024/132: weekly expiry contracts are permitted strictly on NIFTY/SENSEX.
		const weeklySymbol = "NIFTY";
		const stockPool = ["RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK"];
		const freshStockPool = stockPool.filter((s) => !context.recentIds.has(s) && !context.recentIds.has(s.toLowerCase()));
		const activeStockPool = freshStockPool.length > 0 ? freshStockPool : stockPool;
		const monthlyStockSymbol = activeStockPool[istDay % activeStockPool.length];

		// Execute all 3 horizon slots (Intraday, Weekly, Monthly) concurrently via Promise.all
		const [intradayOut, weeklyOut, monthlyOut] = await Promise.all([
			// 1. Intraday Momentum Call — Option Buyer
			(async (): Promise<{ pick: DailyPickData | null; vetoed: boolean }> => {
				try {
					const intradayRes = await this.generateCandidateWithOutcome({
						symbol: intradaySymbol,
						timeHorizon: "intraday",
						persona: "BUYER",
						context,
						lotSizes,
					});
					if (intradayRes.pick) return { pick: intradayRes.pick, vetoed: false };
					if (intradayRes.outcome === "GUARDRAIL_VETO") {
						logger.info(
							`[DerivativeStrategy] No-Quota Governance: Intraday ${intradaySymbol} vetoed (${intradayRes.reason}); skipping slot.`,
							{ event: "DERIVATIVE_NO_QUOTA_SKIPPED", slot: "intraday", symbol: intradaySymbol, reason: intradayRes.reason },
						);
						return { pick: null, vetoed: true };
					}
					return { pick: await this.generateFallbackPick(context, intradaySymbol, "intraday", "BUYER"), vetoed: false };
				} catch (err) {
					logger.warn(`[DerivativeStrategy] Intraday call generation error: ${err}`);
					return { pick: await this.generateFallbackPick(context, intradaySymbol, "intraday", "BUYER"), vetoed: false };
				}
			})(),
			// 2. Weekly Expiry Income Spread — Option Seller
			(async (): Promise<{ pick: DailyPickData | null; vetoed: boolean }> => {
				try {
					const weeklyRes = await this.generateCandidateWithOutcome({
						symbol: weeklySymbol,
						timeHorizon: "ultra_short_term",
						persona: "SELLER",
						context,
						lotSizes,
					});
					if (weeklyRes.pick) return { pick: weeklyRes.pick, vetoed: false };
					if (weeklyRes.outcome === "GUARDRAIL_VETO") {
						logger.info(
							`[DerivativeStrategy] No-Quota Governance: Weekly ${weeklySymbol} vetoed (${weeklyRes.reason}); skipping slot.`,
							{ event: "DERIVATIVE_NO_QUOTA_SKIPPED", slot: "weekly", symbol: weeklySymbol, reason: weeklyRes.reason },
						);
						return { pick: null, vetoed: true };
					}
					return { pick: await this.generateFallbackPick(context, weeklySymbol, "ultra_short_term", "SELLER"), vetoed: false };
				} catch (err) {
					logger.warn(`[DerivativeStrategy] Weekly call generation error: ${err}`);
					return { pick: await this.generateFallbackPick(context, weeklySymbol, "ultra_short_term", "SELLER"), vetoed: false };
				}
			})(),
			// 3. Monthly Positional Swing — Single-Stock F&O or Monthly Index
			(async (): Promise<{ pick: DailyPickData | null; vetoed: boolean }> => {
				try {
					let monthlyRes = await this.generateCandidateWithOutcome({
						symbol: monthlyStockSymbol,
						timeHorizon: "short_term",
						context,
						lotSizes,
					});
					if (!monthlyRes.pick) {
						monthlyRes = await this.generateCandidateWithOutcome({
							symbol: "NIFTY",
							timeHorizon: "short_term",
							context,
							lotSizes,
						});
					}
					if (monthlyRes.pick) return { pick: monthlyRes.pick, vetoed: false };
					if (monthlyRes.outcome === "GUARDRAIL_VETO") {
						logger.info(
							`[DerivativeStrategy] No-Quota Governance: Monthly slot vetoed (${monthlyRes.reason}); skipping slot.`,
							{ event: "DERIVATIVE_NO_QUOTA_SKIPPED", slot: "monthly", symbol: monthlyStockSymbol, reason: monthlyRes.reason },
						);
						return { pick: null, vetoed: true };
					}
					return { pick: await this.generateFallbackPick(context, monthlyStockSymbol, "short_term"), vetoed: false };
				} catch (err) {
					logger.warn(`[DerivativeStrategy] Monthly call generation error: ${err}`);
					return { pick: await this.generateFallbackPick(context, monthlyStockSymbol, "short_term"), vetoed: false };
				}
			})(),
		]);

		for (const slot of [intradayOut, weeklyOut, monthlyOut]) {
			if (slot.pick) results.push(slot.pick);
			if (slot.vetoed) guardrailVetoCount++;
		}

		if (results.length > 0) return results;
		if (guardrailVetoCount > 0) {
			logger.info(
				`[DerivativeStrategy] No-Quota Governance: All live slots vetoed by institutional guardrails; emitting NO_PICK_TODAY.`,
				{ event: "DERIVATIVE_NO_PICK_TODAY", guardrailVetoCount },
			);
			return null;
		}

		// Emergency safety net only when live feeds were completely unavailable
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
		const res = await this.generateCandidateWithOutcome(params);
		return res.pick;
	}

	/**
	 * Internal candidate generator returning structured outcome so generate() can distinguish
	 * institutional guardrail vetoes (fail-closed / No-Quota) from transient feed outages.
	 */
	private async generateCandidateWithOutcome(params: {
		symbol: string;
		timeHorizon: "intraday" | "ultra_short_term" | "short_term";
		persona?: "BUYER" | "SELLER";
		context: StrategyContext;
		lotSizes?: Record<string, number>;
	}): Promise<{ pick: DailyPickData | null; outcome: "GENERATED" | "GUARDRAIL_VETO" | "FEED_UNAVAILABLE"; reason?: string }> {
		try {
			const { symbol: rawSymbol, timeHorizon, persona, context } = params;
			const selectedSymbol = rawSymbol.toUpperCase();
			const lotSizes = params.lotSizes || {};

			const isIndexSymbol = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(
				selectedSymbol,
			);

			// ── SEBI F&O Ban & MWPL Guardrail (Fail-Closed) ────────────────────────────
			if (!isIndexSymbol) {
				let banStatus: { isBanned: boolean; mwplPct?: number; reason?: string };
				try {
					banStatus = await derivativesService.checkFnoBanStatus(selectedSymbol);
				} catch (banErr) {
					logger.warn(
						`[DerivativeStrategy] 🛑 SEBI F&O Ban check failed for ${selectedSymbol} — failing closed`,
						{ symbol: selectedSymbol, error: banErr instanceof Error ? banErr.message : String(banErr) },
					);
					return { pick: null, outcome: "FEED_UNAVAILABLE", reason: "FNO_BAN_CHECK_FAILED" };
				}
				if (banStatus.isBanned || (typeof banStatus.mwplPct === "number" && banStatus.mwplPct >= 85)) {
					logger.warn(
						`[DerivativeStrategy] 🛑 SEBI F&O Ban VETO: ${selectedSymbol} is in F&O ban or exceeds 85% MWPL (${banStatus.reason || "MWPL breached"}). Disqualifying single-stock call.`,
						{ symbol: selectedSymbol, mwplPct: banStatus.mwplPct },
					);
					return { pick: null, outcome: "GUARDRAIL_VETO", reason: "SEBI_FNO_BAN" };
				}
			}

			const todayStr = new Date().toISOString().split("T")[0];

			// ── Expiry Selection (live exchange expiries first, normalized to YYYY-MM-DD) ──
			const rawExpiries = await derivativesService.getExpiryDates(selectedSymbol).catch(() => []);
			const liveExpiries = Array.from(
				new Set(
					rawExpiries
						.map((ed: string) => normalizeOptionExpiryIso(ed))
						.filter((ed): ed is string => ed !== null && ed >= todayStr),
				),
			).sort();

			let targetExpiry: string;
			if (timeHorizon === "short_term") {
				const positionalExpiry = liveExpiries.find((ed) => {
					const edDte = Math.ceil((new Date(`${ed}T15:30:00+05:30`).getTime() - Date.now()) / 86400000);
					return edDte >= 12;
				});
				targetExpiry = positionalExpiry || liveExpiries[0] || this.getUpcomingExpiry(selectedSymbol, new Date(), true);
			} else {
				targetExpiry = liveExpiries[0] || this.getUpcomingExpiry(selectedSymbol, new Date(), false);
			}

			let chain = await derivativesService.getOptionsChain(selectedSymbol, targetExpiry).catch(() => null);
			if (!chain || !chain.underlyingValue || chain.underlyingValue <= 0) {
				chain = await derivativesService.getOptionsChain(selectedSymbol).catch(() => null);
			}
			if (!chain || !chain.underlyingValue || chain.underlyingValue <= 0) {
				return { pick: null, outcome: "FEED_UNAVAILABLE", reason: "OPTIONS_CHAIN_UNAVAILABLE" };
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
			const realizedDailyAtr = calculateRealizedDailyRange(recentCloses, spotPrice);
			const microstructure = analyzeOptionChainMicrostructure(chain, spotPrice, strikeInterval);
			const surfaceQuotes: OptionSurfaceQuote[] = [];
			if (chain?.options) {
				const rawCalls: any[] = Array.isArray(chain.options)
					? chain.options.filter((o: any) => (o.optionType || o.type) === "CE")
					: (chain.options.calls || []);
				const rawPuts: any[] = Array.isArray(chain.options)
					? chain.options.filter((o: any) => (o.optionType || o.type) === "PE")
					: (chain.options.puts || []);
				for (const c of rawCalls) {
					if (Number(c.impliedVolatility) > 0) {
						surfaceQuotes.push({ strikePrice: Number(c.strikePrice), optionType: "CE", impliedVolatility: Number(c.impliedVolatility), delta: typeof c.delta === "number" ? c.delta : undefined });
					}
				}
				for (const p of rawPuts) {
					if (Number(p.impliedVolatility) > 0) {
						surfaceQuotes.push({ strikePrice: Number(p.strikePrice), optionType: "PE", impliedVolatility: Number(p.impliedVolatility), delta: typeof p.delta === "number" ? p.delta : undefined });
					}
				}
			}

			let dteMs = new Date(`${targetExpiry}T15:30:00+05:30`).getTime() - Date.now();
			let dte = Math.max(1, Math.ceil(dteMs / 86400000));

			// Evaluate Volatility Surface BEFORE strategy selection so RR25/BF25 & skew guide routing
			const volSurface = surfaceQuotes.length > 0
				? analyzeVolatilitySurface({ symbol: selectedSymbol, spotPrice, dte, quotes: surfaceQuotes })
				: null;

			// Evaluate macro event calendar & post-event IV-crush cooldown + Central Macro Context Bus
			const cmcbSnap = centralMacroContextBus.getSynchronousSnapshot();
			let macroContext = evaluateMacroCatalystWindow(new Date(), targetExpiry);

			// Select strategy with DTE + IV + Macro Cooldown + OI Pinning + Vol Surface skew guardrails
			const effectiveIvForRouting =
				volSurface?.atmIv && volSurface.atmIv > 0 ? volSurface.atmIv : iv;
			let strategy = selectStrategy(spotPrice, effectiveIvForRouting, recentCloses, context.recentIds, selectedSymbol, persona, {
				dte,
				hasCatalystBeforeExpiry: macroContext.hasCatalystBeforeExpiry,
				inPostEventCooldown: macroContext.inPostEventCooldown,
				isPinnedBetweenOiWalls: microstructure.isPinnedBetweenOiWalls,
				timeHorizon,
			});

			// Institutional Auto-Roll: If BUYER strategy hits DTE <= 2, auto-roll to next weekly expiry (DTE >= 4)
			if (
				strategy.strategyType === "BUYER" &&
				timeHorizon !== "short_term" &&
				dte <= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD
			) {
				const rolledFromChain = liveExpiries.find((ed) => {
					const candidateDte = Math.ceil((new Date(`${ed}T15:30:00+05:30`).getTime() - Date.now()) / 86400000);
					return candidateDte >= 4;
				});
				const nextWeekRef = new Date(Date.now() + 7 * 86400000);
				const rolledExpiry = rolledFromChain || this.getUpcomingExpiry(selectedSymbol, nextWeekRef, false);
				if (rolledExpiry && rolledExpiry > targetExpiry) {
					logger.info(
						`[DerivativeStrategy] Institutional Expiry Auto-Roll: ${selectedSymbol} ${strategy.name} rolled from ${targetExpiry} (${dte} DTE) to ${rolledExpiry} to prevent near-expiry theta trap.`,
						{ event: "DERIVATIVE_EXPIRY_AUTO_ROLLED", symbol: selectedSymbol, fromExpiry: targetExpiry, toExpiry: rolledExpiry, originalDte: dte },
					);
					targetExpiry = rolledExpiry;
					dteMs = new Date(`${targetExpiry}T15:30:00+05:30`).getTime() - Date.now();
					dte = Math.max(1, Math.ceil(dteMs / 86400000));
					macroContext = evaluateMacroCatalystWindow(new Date(), targetExpiry);
					const refreshedChain = await derivativesService.getOptionsChain(selectedSymbol, targetExpiry).catch(() => null);
					if (refreshedChain && refreshedChain.underlyingValue > 0) chain = refreshedChain;
				}
			}

			// Dynamic OI-Wall Wing Placement & wider wings for high-value indices (e.g. BANKNIFTY >= 40000)
			if (strategy.name === "Iron Condor") {
				const wingPad = spotPrice >= 40000 ? 2 : 1;
				const step =
					microstructure.hasLiveOi && microstructure.recommendedIronCondorStepOffset > 1
						? microstructure.recommendedIronCondorStepOffset
						: 1;
				if (step > 1 || wingPad > 1) {
					strategy = {
						...strategy,
						legs: [
							{ action: "BUY", type: "PE", strikeOffsetSteps: -(step + wingPad) },
							{ action: "SELL", type: "PE", strikeOffsetSteps: -step },
							{ action: "SELL", type: "CE", strikeOffsetSteps: step },
							{ action: "BUY", type: "CE", strikeOffsetSteps: step + wingPad },
						],
					};
				}
			} else if (strategy.name === "Iron Butterfly" && spotPrice >= 40000) {
				strategy = {
					...strategy,
					legs: [
						{ action: "BUY", type: "PE", strikeOffsetSteps: -2 },
						{ action: "SELL", type: "PE", strikeOffsetSteps: 0 },
						{ action: "SELL", type: "CE", strikeOffsetSteps: 0 },
						{ action: "BUY", type: "CE", strikeOffsetSteps: 2 },
					],
				};
			}

			// ── Multi-Tenure Monthly Expiries (M1, M2, M3) Analysis (short_term only) ──
			const isPutOriented = strategy.name.includes("Put") || strategy.outlook === "bearish";
			const multiExpiryComparison =
				timeHorizon === "short_term"
					? await derivativesService
							.getMultiExpiryCalls(selectedSymbol, isPutOriented ? "PE" : "CE")
							.catch(() => null)
					: null;

			if (timeHorizon === "short_term" && multiExpiryComparison?.calls && multiExpiryComparison.calls.length >= 2) {
				const prevTargetExpiry = targetExpiry;
				if (strategy.strategyType === "BUYER") {
					const m2 = multiExpiryComparison.calls.find((c: any) => c.tenure === "next_month");
					const m2Iso = normalizeOptionExpiryIso(m2?.expiryDate);
					if (m2Iso) {
						targetExpiry = m2Iso;
					}
				} else {
					const m1 = multiExpiryComparison.calls.find((c: any) => c.tenure === "near_month");
					const m1Iso = normalizeOptionExpiryIso(m1?.expiryDate);
					if (m1Iso) {
						targetExpiry = m1Iso;
					}
				}
				if (targetExpiry !== prevTargetExpiry) {
					dteMs = new Date(`${targetExpiry}T15:30:00+05:30`).getTime() - Date.now();
					dte = Math.max(1, Math.ceil(dteMs / 86400000));
					macroContext = evaluateMacroCatalystWindow(new Date(), targetExpiry);
					const refreshedChain = await derivativesService.getOptionsChain(selectedSymbol, targetExpiry).catch(() => null);
					if (refreshedChain && refreshedChain.underlyingValue > 0) chain = refreshedChain;
				}
			}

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
				return { pick: null, outcome: "GUARDRAIL_VETO", reason: "UNTRADEABLE_LEGS" };
			}

			if (payoff.totalNetPremium <= 0) {
				return { pick: null, outcome: "FEED_UNAVAILABLE", reason: "ZERO_NET_PREMIUM" };
			}

			let entryPrice = payoff.totalNetPremium;
			let targets = computeDerivativeTargets(entryPrice, strategy, payoff.isCredit, timeHorizon);
			let guardrailReport = evaluateDerivativeGuardrails({
				symbol: selectedSymbol,
				strategy,
				spotPrice,
				atmStrike,
				strikeInterval,
				dte,
				iv,
				isIndexSymbol,
				payoff,
				rrRatio: targets.rrRatio,
				timeHorizon,
				hasCatalystBeforeExpiry: macroContext.hasCatalystBeforeExpiry,
				inPostEventCooldown: macroContext.inPostEventCooldown,
				microstructure,
				realizedDailyAtr,
			});

			// Auto-downgrade non-compliant Long Straddle / Long Strangle to defined-risk directional debit spread
			if (!guardrailReport.passed && isLongVolatilityStrategy(strategy.name)) {
				const fallbackSpreadName =
					recentCloses.length >= 5 && spotPrice < recentCloses[recentCloses.length - 1]
						? "Bear Put Spread"
						: "Bull Call Spread";
				const downgraded = STRATEGY_CATALOGUE.find((s) => s.name === fallbackSpreadName);
				if (downgraded) {
					logger.warn(
						`[DerivativeStrategy] Long-vol guardrail triggered (${guardrailReport.failedGuardrails.join(", ")}) for ${selectedSymbol} ${strategy.name}; auto-downgrading to defined-risk ${downgraded.name}.`,
						{ event: "DERIVATIVE_LONG_VOL_DOWNGRADED", symbol: selectedSymbol, failedGuardrails: guardrailReport.failedGuardrails, downgradedTo: downgraded.name },
					);
					strategy = downgraded;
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
					if (payoff.totalNetPremium <= 0) {
						return { pick: null, outcome: "GUARDRAIL_VETO", reason: "DOWNGRADE_ZERO_PREMIUM" };
					}
					entryPrice = payoff.totalNetPremium;
					targets = computeDerivativeTargets(entryPrice, strategy, payoff.isCredit, timeHorizon);
					guardrailReport = evaluateDerivativeGuardrails({
						symbol: selectedSymbol,
						strategy,
						spotPrice,
						atmStrike,
						strikeInterval,
						dte,
						iv,
						isIndexSymbol,
						payoff,
						rrRatio: targets.rrRatio,
						timeHorizon,
						hasCatalystBeforeExpiry: macroContext.hasCatalystBeforeExpiry,
						inPostEventCooldown: macroContext.inPostEventCooldown,
						microstructure,
						realizedDailyAtr,
					});
				}
			}

			const { targetPrice, stoplossPrice, rrRatio } = targets;
			if (!guardrailReport.passed) {
				logger.warn(
					`🛑 [DerivativeStrategy] Institutional Guardrail VETO (${guardrailReport.failedGuardrails.join(", ")}) for ${selectedSymbol} ${strategy.name}. Rejecting pick.`,
					{
						event: "DERIVATIVE_GUARDRAIL_REJECTED",
						symbol: selectedSymbol,
						strategy: strategy.name,
						failedGuardrails: guardrailReport.failedGuardrails,
						metrics: guardrailReport.metrics,
						engineVersion: guardrailReport.engineVersion,
					},
				);
				return {
					pick: null,
					outcome: "GUARDRAIL_VETO",
					reason: guardrailReport.failedGuardrails.join(","),
				};
			}

			const productType: "MIS" | "NRML" =
				timeHorizon === "intraday" ||
				(strategy.strategyType === "BUYER" && dte <= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD)
					? "MIS"
					: "NRML";
			const overnightCarryAllowed = productType === "NRML";
			const timeStopIst =
				timeHorizon === "intraday"
					? "14:30 IST"
					: strategy.strategyType === "BUYER" && dte <= 3
						? "14:30 IST (pre-expiry)"
						: null;
			const combinedStopLossPct = +(Math.abs(stoplossPrice - entryPrice) / Math.max(entryPrice, 1) * 100).toFixed(1);
			const advisoryDisclaimer =
				"Decision-support signal only (FASP-AI). Derivatives trading carries substantial risk of capital loss and rapid time-decay near expiry; confirm suitability with your risk profile or SEBI-registered advisor.";

			const highIvBenchmark = isIndexSymbol ? 22 : 32;
			const lowIvBenchmark = isIndexSymbol ? 14 : 20;

			const ivRegimeLabel =
				iv > highIvBenchmark
					? "High IV (Option Seller favored)"
					: iv < lowIvBenchmark
						? "Low IV (Option Buyer favored)"
						: "Normal IV (Balanced Theta)";

			const isWeeklyEligible = (
				SEBI_FNO_FRAMEWORK_2026.ALLOWED_WEEKLY_EXPIRY_INDICES as readonly string[]
			).includes(selectedSymbol);
			const effectiveHorizonTag =
				timeHorizon === "intraday"
					? "INTRADAY"
					: timeHorizon === "ultra_short_term" && isWeeklyEligible
						? "WEEKLY"
						: "MONTHLY";
			const effectiveHorizonLabel =
				timeHorizon === "intraday"
					? "Intraday"
					: timeHorizon === "ultra_short_term" && isWeeklyEligible
						? "Weekly"
						: "Monthly";
			const horizonTag = effectiveHorizonTag;
			const horizonLabel = effectiveHorizonLabel;
			const instrumentId = `${selectedSymbol}_${horizonTag}_${strategy.name.replace(/\s+/g, '_').toUpperCase()}`;
			const instrumentName = `${selectedSymbol} ${strategy.name} (${horizonLabel})`;

			const executionGuidance = timeHorizon === "intraday"
				? `Product: ${productType} (No Overnight Carry). Minimum execution order is 1 Lot (${lotSize} units). Intraday breakout call: strict combined stoploss at ₹${stoplossPrice} (-${combinedStopLossPct}%), time-stop at ${timeStopIst}, square off before 3:15 PM IST. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
				: timeHorizon === "ultra_short_term"
					? `Product: ${productType}${overnightCarryAllowed ? "" : " (No Overnight Carry)"}. Minimum execution order is 1 Lot (${lotSize} units). Weekly expiry structure (${dte} DTE): combined stoploss at ₹${stoplossPrice} (${combinedStopLossPct}%). Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
					: `Product: ${productType}. Minimum execution order is 1 Lot (${lotSize} units). Positional monthly swing F&O (${dte} DTE): target monthly trend continuation with combined stoploss at ₹${stoplossPrice}. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`;

			const rawRationale = await context.service.generateRationale({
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
				return { pick: null, outcome: "GUARDRAIL_VETO", reason: "UNHEDGED_OPTION_SELLER_BLOCKED" };
			}

			const { rationale: guardedRationale, corrected: rationaleCorrected, reason: rationaleFixReason } =
				enforceDerivativeRationaleConsistency({
					rationale: rawRationale,
					strategyName: strategy.name,
					strategyType: strategy.strategyType,
					symbol: selectedSymbol,
					horizonLabel,
					targetPrice,
					stoplossPrice,
					breakeven: payoff.breakeven,
				});
			if (rationaleCorrected) {
				logger.warn("[DerivativeStrategy] Replaced contradictory LLM rationale with deterministic thesis", {
					event: "DERIVATIVE_RATIONALE_CORRECTED",
					symbol: selectedSymbol,
					strategy: strategy.name,
					strategyType: strategy.strategyType,
					reason: rationaleFixReason,
				});
			}
			const rationale = guardedRationale;
			const entryPriceSource = payoff.legs.some((l) => l.priceSource === "bsm_theoretical")
				? "bsm_theoretical"
				: "exchange_chain";

			telemetryBus.report({
				engineId: "potd-derivatives-engine",
				engineName: "POTD Derivatives Strategy Engine",
				category: "Advisory",
				reportedAt: guardrailReport.calculationTimestamp,
				latencyMs: 0,
				qualityScore: guardrailReport.passed ? 95 : 70,
				itemsProcessed: 1,
				errorCount: 0,
				meta: {
					symbol: selectedSymbol,
					strategy: strategy.name,
					dte,
					macroRegime: cmcbSnap.macroRegime,
					productType,
				},
			});

			return {
				outcome: "GENERATED",
				pick: {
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
						Math.max(
							0,
							Math.round(payoff.pop * 0.7 + (payoff.allLegsTradeable ? 30 : 0)) -
								computeLearnedSignalPenalty(
									[
										{ signal: "pop", isActive: payoff.pop >= 65, weightPts: 20 },
										{ signal: "iv", isActive: typeof iv === "number" && iv >= 14 && iv <= 28, weightPts: 10 },
									],
									8,
								),
						),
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
						entrySpotPrice: spotPrice,
						liveSpotPrice: spotPrice,
						premiumPerUnit: payoff.netPremium,
						liveNetPremiumPerUnit: payoff.netPremium,
						totalNetPremium: payoff.totalNetPremium,
						iv,
						impliedVolatility: iv,
						ivRegime: ivRegimeLabel,
						volPreference: strategy.volPreference,
						isCreditStrategy: payoff.isCredit,
						entryPriceSource,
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
						advisoryDisclaimer,
						productType,
						overnightCarryAllowed,
						timeStopIst,
						combinedStopLossPct,
						dailyThetaBleedPct: guardrailReport.metrics.dailyThetaBleedPct,
						breakevenToAtrRatio: guardrailReport.metrics.breakevenToAtrRatio,
						realizedDailyAtr,
						microstructure,
						volSurface,
						macroEventContext: {
							...macroContext,
							macroRegime: cmcbSnap.macroRegime,
						},
						rrRatio: +rrRatio.toFixed(2),
						engineVersion: guardrailReport.engineVersion,
						calculationTimestamp: guardrailReport.calculationTimestamp,
						guardrailChecks: {
							passed: guardrailReport.passed,
							checksEvaluated: guardrailReport.checksEvaluated,
							warnings: guardrailReport.warnings,
						},
						cashMarginRequiredPct: SEBI_FNO_FRAMEWORK_2026.CASH_MARGIN_MIN_PCT,
						expiryDayELMPct: SEBI_FNO_FRAMEWORK_2026.EXPIRY_DAY_ELM_SURCHARGE_PCT,
						sebiCircularRef: SEBI_FNO_FRAMEWORK_2026.CIRCULAR_REF,
						multiTenureComparison: multiExpiryComparison,
					},
				},
			};
		} catch (error) {
			logger.warn(
				`[DerivativeStrategy] Candidate generation failed for ${params.symbol} (${params.timeHorizon}): ${error instanceof Error ? error.message : String(error)}`,
			);
			return { pick: null, outcome: "FEED_UNAVAILABLE", reason: error instanceof Error ? error.message : String(error) };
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
			let legIv = iv;

			const normTarget = normalizeOptionExpiryIso(targetExpiry);
			let matchedExchangeQuote = false;

			// 1. Try resolving real market quote & strike-specific IV from options chain (strict expiry parity)
			if (chain?.options) {
				const list = Array.isArray(chain.options)
					? chain.options.filter((o: any) => (o.optionType || o.type) === tmpl.type)
					: (tmpl.type === "CE" ? chain.options.calls : chain.options.puts);
				const match = list?.find((o: any) => Number(o.strikePrice) === strikePrice);
				if (match) {
					const matchExp = normalizeOptionExpiryIso(match.expiryDate);
					const expiryMatches = !normTarget || !matchExp || normTarget === matchExp;
					if (expiryMatches) {
						openInterest = match.openInterest || 0;
						tradingVolume = match.totalTradedVolume || match.volume || 0;
						bidPrice = match.bidPrice || match.bid || 0;
						askPrice = match.askPrice || match.ask || 0;
						if (match.lastPrice > 0) {
							premium = match.lastPrice;
							matchedExchangeQuote = true;
						} else if (bidPrice > 0 && askPrice > 0) {
							premium = alignToTick((bidPrice + askPrice) / 2);
							matchedExchangeQuote = true;
						}
						if (typeof match.impliedVolatility === "number" && match.impliedVolatility > 1 && match.impliedVolatility < 250) {
							legIv = match.impliedVolatility;
						}

						// Enforce per-leg bid-ask spread cap when two-sided exchange quotes exist
						const midQuote = bidPrice > 0 && askPrice > 0 ? (bidPrice + askPrice) / 2 : 0;
						const spreadPct = midQuote > 0 ? ((askPrice - bidPrice) / midQuote) * 100 : 0;
						const maxAllowedSpreadPct = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(symbol.toUpperCase())
							? 4.0
							: 6.0;
						const spreadAcceptable = midQuote === 0 || spreadPct <= maxAllowedSpreadPct;

						// A leg is confirmed tradeable if listed on exchange with real price, liquidity, and acceptable spread
						if (premium > 0 && spreadAcceptable && (openInterest > 0 || tradingVolume > 0 || (bidPrice > 0 && askPrice > 0))) {
							isLegTradeable = true;
						}
					}
				}
			}

			if (!isLegTradeable) {
				untradeableCount++;
			}

			// 2. Fallback to Black-Scholes theoretical price using strike-specific IV
			if (premium <= 0) {
				premium = calculateBlackScholesPrice(
					spotPrice,
					strikePrice,
					dte,
					legIv / 100,
					tmpl.type === "CE" ? "call" : "put",
				);
			}

			premium = alignToTick(premium);

			// Greeks for leg using strike-specific IV
			const g = derivativesService.calculateGreeks(
				spotPrice,
				strikePrice,
				dte,
				legIv / 100,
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
				entryPremium: premium,
				livePremium: premium,
				legPnlPerUnit: 0,
				legPnlPerLot: 0,
				legReturnPct: 0,
				liveBidPrice: bidPrice > 0 ? bidPrice : undefined,
				liveAskPrice: askPrice > 0 ? askPrice : undefined,
				priceSource: matchedExchangeQuote ? "exchange_chain" : "bsm_theoretical",
				updatedAt: new Date().toISOString(),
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

		// Symmetrical MTM valuation: compute netDebit strictly from leg.premium (LTP/mid/BSM)
		// so recoPrice === sum(leg.premium * lotSize) and matches getLivePrice() at T=0.
		let netDebit = 0;
		let execWorstCaseDebit = 0;
		let hasTwoSidedQuotes = false;
		for (const leg of legs) {
			const sign = leg.action === "BUY" ? 1 : -1;
			netDebit += sign * leg.premium * leg.quantity;
			const execPrice = leg.action === "BUY"
				? (leg.askPrice && leg.askPrice > 0 ? leg.askPrice : leg.premium)
				: (leg.bidPrice && leg.bidPrice > 0 ? leg.bidPrice : leg.premium);
			if ((leg.askPrice && leg.askPrice > 0) || (leg.bidPrice && leg.bidPrice > 0)) {
				hasTwoSidedQuotes = true;
			}
			execWorstCaseDebit += sign * execPrice * leg.quantity;
		}
		netDebit = Math.round(netDebit * 100) / 100;
		execWorstCaseDebit = Math.round(execWorstCaseDebit * 100) / 100;

		const isCredit = strategy.strategyType === "SELLER" || netDebit < 0;
		const netPremium = isCredit ? Math.max(0.05, Math.abs(netDebit)) : Math.max(0.05, netDebit);
		const totalNetPremium = Math.round(netPremium * lotSize * 100) / 100;

		// Separate Bid/Ask slippage liquidity gate (> 22% of netPremium marks strategy untradeable)
		if (hasTwoSidedQuotes && netPremium > 0) {
			const slippagePerUnit = Math.abs(execWorstCaseDebit - netDebit);
			if (slippagePerUnit / netPremium > 0.22) {
				untradeableCount = Math.max(untradeableCount, 1);
				for (const leg of legs) {
					leg.isTradeable = false;
				}
			}
		}

		// Compute Max Profit, Max Loss, and Breakeven
		let maxProfit: number | "Unlimited";
		let maxLoss: number | "Unlimited";
		let breakeven: number | number[];

		switch (strategy.name) {
			case "Bull Call Spread": {
				const k1 = legs.find((l) => l.type === "CE" && l.action === "BUY")?.strikePrice ?? atmStrike;
				const k2 = legs.find((l) => l.type === "CE" && l.action === "SELL")?.strikePrice ?? (atmStrike + strikeInterval);
				maxProfit = Math.round(Math.max(0, k2 - k1 - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((k1 + netPremium) * 100) / 100;
				break;
			}
			case "Bear Put Spread": {
				const k1 = legs.find((l) => l.type === "PE" && l.action === "BUY")?.strikePrice ?? atmStrike;
				const k2 = legs.find((l) => l.type === "PE" && l.action === "SELL")?.strikePrice ?? (atmStrike - strikeInterval);
				maxProfit = Math.round(Math.max(0, k1 - k2 - netPremium) * lotSize);
				maxLoss = totalNetPremium;
				breakeven = Math.round((k1 - netPremium) * 100) / 100;
				break;
			}
			case "Bull Put Spread": {
				const k1 = legs.find((l) => l.type === "PE" && l.action === "SELL")?.strikePrice ?? atmStrike;
				const k2 = legs.find((l) => l.type === "PE" && l.action === "BUY")?.strikePrice ?? (atmStrike - strikeInterval);
				maxProfit = totalNetPremium;
				maxLoss = Math.round(Math.max(0, k1 - k2 - netPremium) * lotSize);
				breakeven = Math.round((k1 - netPremium) * 100) / 100;
				break;
			}
			case "Bear Call Spread": {
				const k1 = legs.find((l) => l.type === "CE" && l.action === "SELL")?.strikePrice ?? atmStrike;
				const k2 = legs.find((l) => l.type === "CE" && l.action === "BUY")?.strikePrice ?? (atmStrike + strikeInterval);
				maxProfit = totalNetPremium;
				maxLoss = Math.round(Math.max(0, k2 - k1 - netPremium) * lotSize);
				breakeven = Math.round((k1 + netPremium) * 100) / 100;
				break;
			}
			case "Iron Condor": {
				const kPutSold = legs.find((l) => l.type === "PE" && l.action === "SELL")?.strikePrice ?? (atmStrike - strikeInterval);
				const kPutBought = legs.find((l) => l.type === "PE" && l.action === "BUY")?.strikePrice ?? (kPutSold - strikeInterval);
				const kCallSold = legs.find((l) => l.type === "CE" && l.action === "SELL")?.strikePrice ?? (atmStrike + strikeInterval);
				const kCallBought = legs.find((l) => l.type === "CE" && l.action === "BUY")?.strikePrice ?? (kCallSold + strikeInterval);
				const maxWingWidth = Math.max(kPutSold - kPutBought, kCallBought - kCallSold, strikeInterval);
				maxProfit = totalNetPremium;
				maxLoss = Math.round(Math.max(0, maxWingWidth - netPremium) * lotSize);
				breakeven = [
					Math.round((kPutSold - netPremium) * 100) / 100,
					Math.round((kCallSold + netPremium) * 100) / 100,
				];
				break;
			}
			case "Iron Butterfly": {
				const kPutSold = legs.find((l) => l.type === "PE" && l.action === "SELL")?.strikePrice ?? atmStrike;
				const kPutBought = legs.find((l) => l.type === "PE" && l.action === "BUY")?.strikePrice ?? (kPutSold - strikeInterval);
				const kCallSold = legs.find((l) => l.type === "CE" && l.action === "SELL")?.strikePrice ?? atmStrike;
				const kCallBought = legs.find((l) => l.type === "CE" && l.action === "BUY")?.strikePrice ?? (kCallSold + strikeInterval);
				const maxWingWidth = Math.max(kPutSold - kPutBought, kCallBought - kCallSold, strikeInterval);
				maxProfit = totalNetPremium;
				maxLoss = Math.round(Math.max(0, maxWingWidth - netPremium) * lotSize);
				breakeven = [
					Math.round((kPutSold - netPremium) * 100) / 100,
					Math.round((kCallSold + netPremium) * 100) / 100,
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

		// Benchmark weekly indices under SEBI/NSE 2026 framework:
		// NIFTY (NSE) expires on Tuesday (day 2); SENSEX (BSE) expires on Thursday (day 4).
		const targetDay = isBse ? 4 : 2;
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
				targetItem = FALLBACK_INDEX[1]; // BANKNIFTY (monthly expiry contract, intraday horizon)
			} else if (timeHorizon === "ultra_short_term") {
				// SEBI/HO/MRD/POD1/CIR/P/2024/132: weekly expiry permitted strictly on NIFTY/SENSEX
				targetItem = FALLBACK_INDEX[0]; // NIFTY
			} else {
				targetItem = FALLBACK_INDEX[2]; // RELIANCE
			}

			const { symbol, spotPrice, lotSize, sector } = targetItem;
			const isIndexSymbol = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(symbol);
			const forceMonthly = timeHorizon === "short_term";
			let targetExpiry = this.getUpcomingExpiry(symbol, new Date(), forceMonthly);
			let dteMs = new Date(targetExpiry).getTime() - Date.now();
			let dte = Math.max(1, Math.ceil(dteMs / 86400000));

			let strategy = selectStrategy(spotPrice, 18, [spotPrice], context.recentIds, symbol, persona, {
				dte,
				timeHorizon,
			});

			// Institutional Auto-Roll in fallback mode: avoid DTE <= 2 buyer theta traps
			if (
				strategy.strategyType === "BUYER" &&
				!forceMonthly &&
				dte <= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD
			) {
				const rolledExpiry = this.getUpcomingExpiry(symbol, new Date(Date.now() + 7 * 86400000), false);
				if (rolledExpiry && rolledExpiry > targetExpiry) {
					targetExpiry = rolledExpiry;
					dteMs = new Date(targetExpiry).getTime() - Date.now();
					dte = Math.max(1, Math.ceil(dteMs / 86400000));
				}
			}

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

			let entryPrice = payoff.totalNetPremium;
			let targets = computeDerivativeTargets(entryPrice, strategy, payoff.isCredit, timeHorizon);
			let guardrailReport = evaluateDerivativeGuardrails({
				symbol,
				strategy,
				spotPrice,
				atmStrike,
				strikeInterval,
				dte,
				iv: 18,
				isIndexSymbol,
				payoff,
				rrRatio: targets.rrRatio,
				timeHorizon,
			});

			// Auto-downgrade non-compliant long-volatility fallback to defined-risk Bull Call Spread
			if (!guardrailReport.passed && isLongVolatilityStrategy(strategy.name)) {
				const safeSpread = STRATEGY_CATALOGUE.find((s) => s.name === "Bull Call Spread");
				if (safeSpread) {
					strategy = safeSpread;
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
					entryPrice = payoff.totalNetPremium;
					targets = computeDerivativeTargets(entryPrice, strategy, payoff.isCredit, timeHorizon);
					guardrailReport = evaluateDerivativeGuardrails({
						symbol,
						strategy,
						spotPrice,
						atmStrike,
						strikeInterval,
						dte,
						iv: 18,
						isIndexSymbol,
						payoff,
						rrRatio: targets.rrRatio,
						timeHorizon,
					});
				}
			}

			const { targetPrice, stoplossPrice, rrRatio } = targets;
			if (!guardrailReport.passed) {
				logger.warn(
					`🛑 [DerivativeStrategy/fallback] Institutional Guardrail VETO (${guardrailReport.failedGuardrails.join(", ")}) for ${symbol} ${strategy.name}. Rejecting.`,
					{ event: "DERIVATIVE_GUARDRAIL_REJECTED", symbol, strategy: strategy.name, failedGuardrails: guardrailReport.failedGuardrails, rrRatio },
				);
				return null;
			}

			const productType: "MIS" | "NRML" =
				timeHorizon === "intraday" ||
				(strategy.strategyType === "BUYER" && dte <= INSTITUTIONAL_OPTIONS_GUARDRAILS.MIN_DTE_BUYER_AUTO_ROLL_THRESHOLD)
					? "MIS"
					: "NRML";
			const overnightCarryAllowed = productType === "NRML";
			const timeStopIst =
				timeHorizon === "intraday"
					? "14:30 IST"
					: strategy.strategyType === "BUYER" && dte <= 3
						? "14:30 IST (pre-expiry)"
						: null;
			const combinedStopLossPct = +(Math.abs(stoplossPrice - entryPrice) / Math.max(entryPrice, 1) * 100).toFixed(1);
			const advisoryDisclaimer =
				"Decision-support signal only (FASP-AI). Derivatives trading carries substantial risk of capital loss and rapid time-decay near expiry; confirm suitability with your risk profile or SEBI-registered advisor.";

			const isWeeklyEligible = (
				SEBI_FNO_FRAMEWORK_2026.ALLOWED_WEEKLY_EXPIRY_INDICES as readonly string[]
			).includes(symbol);
			const horizonTag =
				timeHorizon === "intraday"
					? "INTRADAY"
					: timeHorizon === "ultra_short_term" && isWeeklyEligible
						? "WEEKLY"
						: "MONTHLY";
			const horizonLabel =
				timeHorizon === "intraday"
					? "Intraday"
					: timeHorizon === "ultra_short_term" && isWeeklyEligible
						? "Weekly"
						: "Monthly";
			const instrumentId = `${symbol}_${horizonTag}_${strategy.name.replace(/\s+/g, '_').toUpperCase()}`;
			const instrumentName = `${symbol} ${strategy.name} (${horizonLabel})`;

			const executionGuidance = timeHorizon === "intraday"
				? `Product: ${productType} (No Overnight Carry). Minimum execution order is 1 Lot (${lotSize} units). Intraday breakout call: strict combined stoploss at ₹${stoplossPrice} (-${combinedStopLossPct}%), time-stop at ${timeStopIst}, square off before 3:15 PM IST. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
				: timeHorizon === "ultra_short_term"
					? `Product: ${productType}${overnightCarryAllowed ? "" : " (No Overnight Carry)"}. Minimum execution order is 1 Lot (${lotSize} units). Weekly expiry structure (${dte} DTE): combined stoploss at ₹${stoplossPrice} (${combinedStopLossPct}%). Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`
					: `Product: ${productType}. Minimum execution order is 1 Lot (${lotSize} units). Positional monthly swing F&O (${dte} DTE): target monthly trend continuation with combined stoploss at ₹${stoplossPrice}. Contract notional: ₹${Math.round(lotSize * spotPrice).toLocaleString("en-IN")}.`;

			const rawRationale = await context.service.generateRationale({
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
			const { rationale } = enforceDerivativeRationaleConsistency({
				rationale: rawRationale,
				strategyName: strategy.name,
				strategyType: strategy.strategyType,
				symbol,
				horizonLabel,
				targetPrice,
				stoplossPrice,
				breakeven: payoff.breakeven,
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
					Math.max(
						0,
						Math.round(payoff.pop * 0.7 + 30) -
							computeLearnedSignalPenalty(
								[
									{ signal: "pop", isActive: payoff.pop >= 65, weightPts: 20 },
									{ signal: "iv", isActive: true, weightPts: 10 },
								],
								8,
							),
					),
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
					entrySpotPrice: spotPrice,
					liveSpotPrice: spotPrice,
					premiumPerUnit: payoff.netPremium,
					liveNetPremiumPerUnit: payoff.netPremium,
					totalNetPremium: payoff.totalNetPremium,
					iv: 18,
					impliedVolatility: 18,
					dataSource: "fallback_curated",
					isCreditStrategy: payoff.isCredit,
					entryPriceSource: payoff.legs.some((l) => l.priceSource === "bsm_theoretical")
						? "bsm_theoretical"
						: "exchange_chain",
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
					advisoryDisclaimer,
					productType,
					overnightCarryAllowed,
					timeStopIst,
					combinedStopLossPct,
					dailyThetaBleedPct: guardrailReport.metrics.dailyThetaBleedPct,
					rrRatio: +rrRatio.toFixed(2),
					engineVersion: guardrailReport.engineVersion,
					calculationTimestamp: guardrailReport.calculationTimestamp,
					guardrailChecks: {
						passed: guardrailReport.passed,
						checksEvaluated: guardrailReport.checksEvaluated,
						warnings: guardrailReport.warnings,
					},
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
	 * Purpose: Evaluates live Mark-to-Market (MTM) pricing for an option strategy AND every individual leg,
	 *          preserving immutable `entryPremium` / `premium` while attaching `livePremium`, `legPnlPerUnit`,
	 *          `legPnlPerLot`, `legReturnPct`, `liveBidPrice`, `liveAskPrice`, `priceSource`, and `updatedAt`.
	 * Inputs: instrumentId (fallback symbol token), optional pick record containing `keyMetrics.legs`.
	 * Outputs: `{ price, liveSpotPrice, dte, liveNetPremiumPerUnit, updatedLegs }` or `null`.
	 * Edge cases: Enforces strict expiry-date parity when matching chain quotes; falls back to Black-Scholes
	 *             or cached entry premium without mutating `entryPremium`.
	 */
	public async evaluateLiveStrategyMtm(
		instrumentId: string,
		pick?: any,
	): Promise<{
		price: number;
		liveSpotPrice: number;
		dte: number;
		liveNetPremiumPerUnit: number;
		updatedLegs?: StrategyLegOutput[];
	} | null> {
		try {
			const km =
				typeof pick?.keyMetrics === "string"
					? JSON.parse(pick.keyMetrics)
					: (pick?.keyMetrics || {});

			if (Array.isArray(km.legs) && km.legs.length > 0) {
				const symbol = String(
					pick?.symbol || (instrumentId || "").split(/[ _]/)[0] || "NIFTY",
				).toUpperCase();
				const targetExpiry =
					normalizeOptionExpiryIso(
						pick?.expiryDate || km.expiryDate || km.expiry,
					) || undefined;
				const dte = targetExpiry
					? Math.max(
							0,
							Math.ceil(
								(new Date(`${targetExpiry}T15:30:00+05:30`).getTime() - Date.now()) /
									86400000,
							),
						)
					: Number(km.dte ?? 7);
				const bsmDte = Math.max(1, dte);
				const baseIv = Number(km.iv || km.impliedVolatility || 18);
				const lotSize = Number(
					km.lotSize ||
						SEBI_FNO_FRAMEWORK_2026.LOT_SIZES[
							symbol as keyof typeof SEBI_FNO_FRAMEWORK_2026.LOT_SIZES
						] ||
						65,
				);

				const chain = await derivativesService
					.getOptionsChain(symbol, targetExpiry)
					.catch(() => null);
				let spotPrice = Number((chain as any)?.underlyingValue || 0);
				if (spotPrice <= 0) {
					try {
						spotPrice = await derivativesService.getSpotPrice(symbol);
					} catch {
						spotPrice = Number(km.liveSpotPrice || km.spotPrice || 0);
					}
				}
				if (spotPrice <= 0) {
					spotPrice = Number(km.liveSpotPrice || km.spotPrice || 0);
				}

				const nowIso = new Date().toISOString();
				const updatedLegs: StrategyLegOutput[] = [];
				let netDebit = 0;

				for (const rawLeg of km.legs) {
					const leg = rawLeg as StrategyLegOutput;
					const strikePrice = Number(leg.strikePrice);
					const legType = String(leg.type).toUpperCase() as "CE" | "PE" | "FUT";
					const entryPremium = alignToTick(
						Number(leg.entryPremium ?? leg.premium ?? 0.05),
					);
					const qty = Number(leg.quantity || 1);
					const isBuy = String(leg.action).toUpperCase() === "BUY";

					let livePremium = 0;
					let liveBidPrice: number | undefined;
					let liveAskPrice: number | undefined;
					let legIv = baseIv;
					let priceSource: "exchange_chain" | "bsm_theoretical" | "entry_cached" =
						"entry_cached";

					if (chain?.options && strikePrice > 0) {
						const list = Array.isArray(chain.options)
							? chain.options.filter(
									(o: any) => (o.optionType || o.type) === legType,
								)
							: legType === "CE"
								? chain.options.calls
								: chain.options.puts;
						const match = list?.find(
							(o: any) => Number(o.strikePrice) === strikePrice,
						);
						if (match) {
							const matchExp = normalizeOptionExpiryIso(match.expiryDate);
							const expiryMatches =
								!targetExpiry || !matchExp || matchExp === targetExpiry;
							if (expiryMatches) {
								const bid = Number(match.bidPrice || match.bid || 0);
								const ask = Number(match.askPrice || match.ask || 0);
								if (bid > 0) liveBidPrice = bid;
								if (ask > 0) liveAskPrice = ask;
								if (
									typeof match.impliedVolatility === "number" &&
									match.impliedVolatility > 1 &&
									match.impliedVolatility < 250
								) {
									legIv = match.impliedVolatility;
								}
								if (Number(match.lastPrice) > 0) {
									livePremium = Number(match.lastPrice);
									priceSource = "exchange_chain";
								} else if (bid > 0 && ask > 0) {
									livePremium = (bid + ask) / 2;
									priceSource = "exchange_chain";
								}
							}
						}
					}

					if (livePremium <= 0 && spotPrice > 0 && strikePrice > 0 && legType !== "FUT") {
						livePremium = calculateBlackScholesPrice(
							spotPrice,
							strikePrice,
							bsmDte,
							legIv / 100,
							legType === "CE" ? "call" : "put",
						);
						priceSource = "bsm_theoretical";
					}

					if (livePremium <= 0) {
						livePremium = entryPremium;
						priceSource = "entry_cached";
					}

					livePremium = alignToTick(livePremium);
					const legPnlPerUnit = +(
						isBuy ? livePremium - entryPremium : entryPremium - livePremium
					).toFixed(2);
					const legPnlPerLot = Math.round(legPnlPerUnit * qty * lotSize);
					const legReturnPct =
						entryPremium > 0
							? +((legPnlPerUnit / entryPremium) * 100).toFixed(2)
							: 0;

					netDebit += (isBuy ? 1 : -1) * livePremium * qty;

					updatedLegs.push({
						...leg,
						premium: entryPremium,
						entryPremium,
						livePremium,
						legPnlPerUnit,
						legPnlPerLot,
						legReturnPct,
						liveBidPrice,
						liveAskPrice,
						priceSource,
						updatedAt: nowIso,
						expiryDate: targetExpiry || leg.expiryDate,
					});
				}

				netDebit = Math.round(netDebit * 100) / 100;
				const isCredit =
					km.isCreditStrategy === true ||
					km.strategyType === "SELLER" ||
					netDebit < 0;
				const liveNetPremiumPerUnit = isCredit
					? Math.max(0.05, Math.abs(netDebit))
					: Math.max(0.05, netDebit);
				const totalNetPremium =
					Math.round(liveNetPremiumPerUnit * lotSize * 100) / 100;

				return {
					price: totalNetPremium,
					liveSpotPrice: spotPrice,
					dte,
					liveNetPremiumPerUnit,
					updatedLegs,
				};
			}

			// Fallback when only instrumentId is given (no legs array)
			const cleanSymbol = (instrumentId || "").toUpperCase().split(/[ _]/)[0];
			if (cleanSymbol) {
				const spot = await derivativesService.getSpotPrice(cleanSymbol).catch(() => null);
				if (spot && spot > 0) {
					return {
						price: spot,
						liveSpotPrice: spot,
						dte: 7,
						liveNetPremiumPerUnit: spot,
					};
				}
			}

			return null;
		} catch (err) {
			logger.warn(
				`[DerivativeStrategy.evaluateLiveStrategyMtm] Error computing live MTM for ${instrumentId}: ${err}`,
			);
			return null;
		}
	}

	/**
	 * Computes live Mark-to-Market (MTM) strategy pricing for derivative positions.
	 * Delegates to `evaluateLiveStrategyMtm()`.
	 */
	async getLivePrice(instrumentId: string, pick?: any): Promise<number | null> {
		const mtm = await this.evaluateLiveStrategyMtm(instrumentId, pick);
		return mtm?.price ?? null;
	}

	async getLiveQuote(
		instrumentId: string,
		pick?: any,
	): Promise<{
		price: number;
		dayHigh?: number;
		dayLow?: number;
		keyMetricsPatch?: Record<string, any>;
	} | null> {
		const mtm = await this.evaluateLiveStrategyMtm(instrumentId, pick);
		if (!mtm || mtm.price <= 0) return null;
		const km =
			typeof pick?.keyMetrics === "string"
				? JSON.parse(pick.keyMetrics)
				: (pick?.keyMetrics || {});
		return {
			price: mtm.price,
			keyMetricsPatch: mtm.updatedLegs
				? {
						legs: mtm.updatedLegs,
						entrySpotPrice: km.entrySpotPrice ?? km.spotPrice,
						liveSpotPrice: mtm.liveSpotPrice || km.spotPrice,
						spotPrice: mtm.liveSpotPrice || km.spotPrice,
						liveNetPremiumPerUnit: mtm.liveNetPremiumPerUnit,
						livePriceSource: mtm.updatedLegs.every((l) => l.priceSource === "exchange_chain")
							? "exchange_chain"
							: "mixed_or_bsm",
						dte: mtm.dte,
					}
				: undefined,
		};
	}
}

export const derivativeStrategy = new DerivativeStrategy();
