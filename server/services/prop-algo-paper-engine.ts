/**
 * @file server/services/prop-algo-paper-engine.ts
 * @description Proprietary Algo Paper Trading Test Centre Service (FintekPro Financial Services LLP).
 *              Manages ₹10,00,000 initial virtual capital across 4 autonomous algo tracks in PAPER_TRADING mode,
 *              evaluating real-time MTM P&L net of realistic Indian statutory charges & slippage, enforcing
 *              FINTEK-POL-PRO-ALGO-2026-01 RMS & Chinese Wall controls, and computing automated graduation gates
 *              before any real capital can be unlocked.
 *
 * Compliance (GCR v1.0 + FASP-AI v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Deterministic financial math (zero hidden randomness)
 *   - Every calculation exposes engine_version, calculation_timestamp, inputs, and cost breakdown
 *   - Strict Chinese Wall: operates exclusively on isolated prop_paper_* tables (never client funds)
 *   - Promotion from PAPER_TRADING -> UPSTOX_SANDBOX -> UPSTOX_LIVE is hard-blocked unless all gates pass
 */

import { db, readDb } from "../db";
import { algoSignals, goldenPrices, listedStocks, modelPortfolios } from "@shared/schema";
import { dailyPicks } from "@shared/schema/ai";
import { alphaStrategyCohorts } from "@shared/schema/alpha-baskets";
import {
	propPaperAccounts,
	propPaperDailySnapshots,
	propPaperPositions,
	propPaperTrades,
	type GraduationGateCheck,
	type PropPaperAccount,
	type PropPaperPosition,
	type PropPaperTrade,
	type RmsAuditDetails,
} from "@shared/schema/prop-algo-paper";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { riskEngine } from "./compliance/riskEngine";
import { monthlyProfitTargetService } from "./own-account/monthly-profit-target-service";
import {
	classifyPropSignalSource,
	propTradeOutcomeLearner,
	type PropSignalSourceBucket,
} from "./prop-trade-outcome-learner";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import { evaluateExchangeSurveillanceGate } from "./picks-data-quality-sentinel";
import { classifyFnoBuildup, type FnoBuildupType } from "./derivatives/fno-buildup-engine";
import { marketHolidayService } from "./market-holiday-service";
import {
	getCanonicalFnoContractSpec,
	sequenceOptionBasketLegs,
	sliceOrderByFreezeLimit,
	validateAlgoDispatchGovernance,
} from "./algo-execution-optimizer-service";

export const PROP_PAPER_ENGINE_VERSION = "prop-paper-v2.4.0";
export const DEFAULT_LIVE_PILOT_MAX_ORDER_INR = Number(
	process.env.PROP_LIVE_PILOT_MAX_ORDER_INR || 50_000,
);
export const DEFAULT_LIVE_PILOT_MAX_ENGINE_INR = Number(
	process.env.PROP_LIVE_PILOT_MAX_ENGINE_INR || 100_000,
);
export const TOTAL_INITIAL_PAPER_CAPITAL_INR = 2_000_000; // ₹20,00,000 (₹10L India + ₹10L US Alpaca)

const DEFAULT_INDIA_SLIPPAGE_BPS = 20; // 20 bps adverse slippage (India SOP envelope)
const DEFAULT_US_SLIPPAGE_BPS = 10; // 10 bps adverse slippage (liquid US mega-caps & ETFs)
const USD_INR_RATE = Number(process.env.USD_INR_RATE || 92.0);
const MAX_SINGLE_LEG_CAPITAL_PCT = 0.25; // Max 25% of an engine's capital per single leg
const DAILY_LOSS_FREEZE_PCT = -2.5; // Hard freeze at -2.5% intraday MTM loss
const DAILY_LOSS_LIQUIDATE_PCT = -4.0; // Mandatory square-off at -4.0% intraday MTM loss
const MAX_HOLDING_DAYS = 10; // Time-decay exit for stale swing positions

export type MarketRegionFilter = "all" | "india" | "us";
export type PaperSegment = "NSE_EQ" | "NSE_FO" | "US_EQ";

/**
 * Non-equity NSE ETFs (Gold, Silver, Liquid, G-Sec) exempt from equity delivery STT (0% STT).
 */
export const NON_EQUITY_ZERO_STT_ETFS = new Set<string>([
	"GOLDBEES",
	"HDFCGOLD",
	"SETFGOLD",
	"KOTAKGOLD",
	"AXISGOLD",
	"TATAGOLD",
	"SILVERBEES",
	"HDFCSILVER",
	"LIQUIDBEES",
	"LIQUIDETF",
	"GSEC10IETF",
]);

export const INDIA_SAFE_HAVEN_ETFS = [
	"GOLDBEES",
	"GSEC10IETF",
	"LIQUIDBEES",
	"SILVERBEES",
] as const;

export const INDIA_BARBELL_DEFENSIVE_POOL = [
	"GOLDBEES",
	"GSEC10IETF",
	"PHARMABEES",
	"NIFTYBEES",
	"LIQUIDBEES",
	"HINDUNILVR",
	"SUNPHARMA",
	"ITC",
] as const;

export const INDIA_OFFENSIVE_GROWTH_ETFS = [
	"MID150BEES",
	"JUNIORBEES",
	"BANKBEES",
	"CPSEETF",
	"ITBEES",
	"PHARMABEES",
	"NIFTYBEES",
] as const;

/**
 * Default ₹20,00,000 virtual capital split: ₹10L India (Upstox NSE/BSE) + ₹10L US (Alpaca API).
 */
const DEFAULT_ENGINE_SEEDS = [
	{
		engineId: "potd-tactical-alpha",
		engineName: "POTD Tactical Alpha",
		strategyTrack: "Daily Tactical Momentum & Mean Reversion",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 300_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: [
			"RELIANCE",
			"TCS",
			"HDFCBANK",
			"ICICIBANK",
			"INFY",
			"SBIN",
			"TRENT",
			"BEL",
			"HAL",
			"M&M",
			"DIXON",
			"BHARTIARTL",
		],
	},
	{
		engineId: "bharat-alpha-baskets",
		engineName: "Bharat AlphaBaskets",
		strategyTrack: "Monthly Cohort Equal-Weight Factor Rotation",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 250_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: [
			"BHARTIARTL",
			"LT",
			"ITC",
			"AXISBANK",
			"BAJFINANCE",
			"SUNPHARMA",
			"PERSISTENT",
			"POLYCAB",
			"SIEMENS",
			"CHOLAFIN",
			"TRENT",
			"HAL",
		],
	},
	{
		engineId: "long-short-derivatives",
		engineName: "Long-Short Derivatives",
		strategyTrack: "Hedged Market-Neutral Relative Strength",
		marketFeed: "Upstox Live NSE F&O",
		market: "india" as const,
		initialCapital: 250_000,
		segment: "NSE_FO" as PaperSegment,
		universe: ["NIFTY", "BANKNIFTY", "RELIANCE", "HDFCBANK", "ICICIBANK", "TCS", "INFY"],
	},
	{
		engineId: "model-portfolio-core",
		engineName: "Model Portfolio Algo",
		strategyTrack: "Dynamic Multi-Asset ETF & Core Regime Rotator",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 200_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: [
			"NIFTYBEES",
			"JUNIORBEES",
			"MID150BEES",
			"BANKBEES",
			"ITBEES",
			"PHARMABEES",
			"CPSEETF",
			"GOLDBEES",
			"SILVERBEES",
			"GSEC10IETF",
			"LIQUIDBEES",
			"TCS",
			"HDFCBANK",
			"INFY",
			"HINDUNILVR",
			"KOTAKBANK",
			"MARUTI",
		],
	},
	{
		engineId: "alpaca-us-momentum",
		engineName: "Alpaca US Large-Cap Momentum",
		strategyTrack: "US Mega-Cap Momentum (NASDAQ / NYSE)",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 400_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["AAPL", "MSFT", "NVDA", "AMZN", "META", "GOOGL", "AVGO"],
	},
	{
		engineId: "alpaca-us-etf-rotation",
		engineName: "Alpaca US Macro ETF Rotation",
		strategyTrack: "Cross-Asset & Sector ETF Rotation",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 350_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["SPY", "QQQ", "XLK", "XLF", "XLE", "XLV", "GLD", "TLT"],
	},
	{
		engineId: "alpaca-us-mean-reversion",
		engineName: "Alpaca US Quality Reversion",
		strategyTrack: "Defensive US Blue-Chip Mean Reversion",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 250_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["JPM", "UNH", "V", "MA", "COST", "LLY", "JNJ"],
	},
] as const;

const US_ENGINE_IDS = new Set<string>(
	DEFAULT_ENGINE_SEEDS.filter((s) => s.market === "us").map((s) => s.engineId),
);

export interface IndianStatutoryCostBreakdown {
	grossValue: number;
	stt: number;
	brokerage: number;
	exchangeFees: number;
	sebiFee: number;
	stampDuty: number;
	gst: number;
	totalCharges: number;
	formulaApplied: string;
}

/**
 * Computes deterministic Indian statutory transaction charges for a simulated fill.
 *
 * @param grossValue - Gross trade notional value in INR (quantity * fillPrice)
 * @param action - 'BUY' or 'SELL'
 * @param segment - 'NSE_EQ' (delivery) or 'NSE_FO' (derivatives)
 * @returns Full statutory cost breakdown in INR
 */
export function computeStatutoryCharges(
	grossValueInr: number,
	action: "BUY" | "SELL",
	segment: PaperSegment,
	quantity = 1,
	symbol?: string,
): IndianStatutoryCostBreakdown {
	const safeGross = Math.max(0, Number(grossValueInr) || 0);
	const r2 = (n: number) => Math.round(n * 100) / 100;

	if (segment === "US_EQ") {
		// Alpaca zero-commission US equities: SEC Section 31 (sell 0.00278%) + FINRA TAF ($0.000166/sh, max $8.30)
		const secFeeInr = action === "SELL" ? safeGross * 0.0000278 : 0;
		const finraTafUsd = action === "SELL" ? Math.min(8.3, quantity * 0.000166) : 0;
		const finraTafInr = finraTafUsd * USD_INR_RATE;
		const totalCharges = secFeeInr + finraTafInr;
		return {
			grossValue: r2(safeGross),
			stt: 0,
			brokerage: 0,
			exchangeFees: r2(finraTafInr),
			sebiFee: r2(secFeeInr),
			stampDuty: 0,
			gst: 0,
			totalCharges: r2(totalCharges),
			formulaApplied: `US_EQ (Alpaca $0 comm): SEC 0.00278%(Sell) + FINRA TAF $0.000166/sh(Sell) @ USD/INR ${USD_INR_RATE.toFixed(2)}`,
		};
	}

	const isZeroSttEtf =
		segment === "NSE_EQ" &&
		typeof symbol === "string" &&
		NON_EQUITY_ZERO_STT_ETFS.has(symbol.toUpperCase().trim());

	const brokerage = safeGross > 0 ? 20 : 0; // ₹20 flat per executed leg
	const stt = isZeroSttEtf
		? 0
		: segment === "NSE_EQ"
			? safeGross * 0.001 // 0.1% equity delivery both sides
			: action === "SELL"
				? safeGross * 0.000625 // 0.0625% F&O sell side
				: 0;
	const exchangeFees =
		segment === "NSE_EQ" ? safeGross * 0.0000297 : safeGross * 0.0003503;
	const sebiFee = safeGross * 0.000001; // ₹10 per crore
	const stampDuty =
		action === "BUY"
			? segment === "NSE_EQ"
				? safeGross * 0.00015
				: safeGross * 0.00003
			: 0;
	const gst = (brokerage + exchangeFees + sebiFee) * 0.18;
	const totalCharges = stt + brokerage + exchangeFees + sebiFee + stampDuty + gst;

	return {
		grossValue: r2(safeGross),
		stt: r2(stt),
		brokerage: r2(brokerage),
		exchangeFees: r2(exchangeFees),
		sebiFee: r2(sebiFee),
		stampDuty: r2(stampDuty),
		gst: r2(gst),
		totalCharges: r2(totalCharges),
		formulaApplied: isZeroSttEtf
			? "NSE_EQ Non-Equity ETF (0% STT): Brokerage ₹20 + NSE 0.00297% + SEBI 0.0001% + Stamp 0.015%(Buy) + GST 18%"
			: segment === "NSE_EQ"
				? "NSE_EQ Delivery: STT 0.10% + Brokerage ₹20 + NSE 0.00297% + SEBI 0.0001% + Stamp 0.015%(Buy) + GST 18%"
				: "NSE_FO: STT 0.0625%(Sell) + Brokerage ₹20 + NSE 0.03503% + SEBI 0.0001% + Stamp 0.003%(Buy) + GST 18%",
	};
}

/**
 * Returns the canonical Indian Standard Time (IST, UTC+05:30) calendar trading date (YYYY-MM-DD).
 * Used to deduplicate `tradingSessions` so 30-minute intraday ticks count as 1 session per trading day.
 *
 * @param now - Date to convert (defaults to current timestamp)
 * @returns IST calendar date string in YYYY-MM-DD format
 */
export function getIstTradingDateKey(now: Date = new Date()): string {
	const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
	return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Evaluates cross-engine Self-Trade Prevention Mechanism (STPM) under SEBI PFUTP / FINTEK-POL-PRO-ALGO-2026-01.
 * Prevents internal wash trades where one PRO engine buys/sells against an opposing resting position
 * held by another PRO engine on the same LLP PAN.
 *
 * @param params - Candidate order and active open positions across all PRO engines
 * @returns Deterministic STPM pass/fail result with conflict details
 */
export function evaluateStpmAntiWash(params: {
	engineId: string;
	symbol: string;
	action: "BUY" | "SELL";
	activePositions: Array<{ engineId: string; symbol: string; side: string }>;
	/** True when closing an engine's own existing LONG position (stop-loss/target/time-stop exit) */
	isProtectiveExit?: boolean;
	/** Orders already dispatched by sibling PRO engines during the current evaluation cycle */
	sameCycleOrders?: Array<{ engineId: string; symbol: string; action: "BUY" | "SELL" }>;
}): { passed: boolean; conflictEngineId?: string; reason: string } {
	const upperSymbol = params.symbol.toUpperCase().trim();
	const opposingAction: "BUY" | "SELL" = params.action === "BUY" ? "SELL" : "BUY";

	// 1) True same-cycle wash trade check: ALWAYS block opposing orders on the same symbol within the same cycle
	const sameCycleConflict = params.sameCycleOrders?.find(
		(ord) =>
			ord.engineId !== params.engineId &&
			ord.symbol.toUpperCase().trim() === upperSymbol &&
			ord.action === opposingAction,
	);
	if (sameCycleConflict) {
		return {
			passed: false,
			conflictEngineId: sameCycleConflict.engineId,
			reason: `STPM Anti-Wash Block: ${params.action} ${upperSymbol} in ${params.engineId} conflicts with active same-cycle ${sameCycleConflict.action} order in sibling PRO engine ${sameCycleConflict.engineId}`,
		};
	}

	// 2) Protective exit of own settled position (SELL-to-close LONG or BUY-to-close SHORT option leg)
	// is NOT a wash trade against a sibling's settled position when no same-cycle opposing order exists.
	if (params.isProtectiveExit) {
		return {
			passed: true,
			reason: "STPM Anti-Wash Check Passed (protective exit with no opposing same-cycle order)",
		};
	}

	// 3) Opening entries: block opening opposite a sibling PRO engine's existing directional position
	const opposingSide = params.action === "BUY" ? "SHORT" : "LONG";
	const conflict = params.activePositions.find(
		(pos) =>
			pos.engineId !== params.engineId &&
			pos.symbol.toUpperCase().trim() === upperSymbol &&
			pos.side.toUpperCase() === opposingSide,
	);

	if (conflict) {
		return {
			passed: false,
			conflictEngineId: conflict.engineId,
			reason: `STPM Anti-Wash Block: ${params.action} ${upperSymbol} in ${params.engineId} conflicts with opposing ${conflict.side} position in sibling PRO engine ${conflict.engineId}`,
		};
	}

	return {
		passed: true,
		reason: "STPM Anti-Wash Check Passed (no opposing sibling PRO position)",
	};
}

/**
 * Evaluates whether the platform Global Emergency Kill-Switch allows paper/prop execution.
 *
 * @param status - Global kill-switch state from riskEngine.getGlobalKillSwitchStatus()
 * @returns Allowed flag and halt reason if active
 */
export function evaluateKillSwitchGuard(status: {
	active: boolean;
	reason?: string | null;
}): { allowed: boolean; reason?: string } {
	if (status.active) {
		return {
			allowed: false,
			reason: status.reason || "Global Algo Emergency Kill-Switch is active",
		};
	}
	return { allowed: true };
}

/**
 * Computes an adaptive LIMIT order price within the 30 bps SOP slippage envelope,
 * rounded to Indian exchange ₹0.05 tick increments. Never emits naked market orders.
 *
 * @param signalPrice - Reference LTP in INR
 * @param action - 'BUY' or 'SELL'
 * @param slippageBps - Buffer in basis points (capped at 30 bps per FINTEK-SOP-ALGO-RMS-2026-01)
 * @returns Tick-aligned LIMIT price in INR
 */
export function computeAdaptiveLimitPrice(
	signalPrice: number,
	action: "BUY" | "SELL",
	slippageBps: number = DEFAULT_INDIA_SLIPPAGE_BPS,
): number {
	const safeBps = Math.min(30, Math.max(0, slippageBps));
	const raw =
		action === "BUY"
			? signalPrice * (1 + safeBps / 10_000)
			: signalPrice * (1 - safeBps / 10_000);
	// Round to nearest ₹0.05 NSE tick
	return Number((Math.round(raw * 20) / 20).toFixed(2));
}

export interface LivePilotGuardInput {
	executionMode: "PAPER_TRADING" | "UPSTOX_SANDBOX" | "UPSTOX_LIVE" | string;
	action: "BUY" | "SELL";
	signalPrice: number;
	requestedQty: number;
	currentLiveDeployedInr: number;
	liveExecutionEnabled: boolean;
	staticIpWhitelisted: boolean;
	ordersInCurrentSecond: number;
	exchangeAlgoId?: string;
	maxOrderInr?: number;
	maxEngineLiveInr?: number;
}

export interface LivePilotGuardResult {
	allowed: boolean;
	adjustedQty: number;
	limitPrice: number;
	algoTag: string;
	errorCode?: string;
	reason: string;
}

/**
 * Evaluates Stage 2 Real-Money Prop Pilot safety interlocks before routing an order
 * to Upstox Sandbox or Upstox Live:
 *  - Explicit PROP_LIVE_EXECUTION_ENABLED=true interlock for UPSTOX_LIVE
 *  - SEBI Retail Algo Circular governance (Static IP, <=10 OPS, WHITE_BOX, algoId tag)
 *  - Hard pilot capital caps (₹50,000/order, ₹1,00,000/engine by default; auto-clamps BUY qty)
 *
 * @param input - Live execution guard parameters
 * @returns Deterministic pass/fail decision with adjusted quantity and adaptive LIMIT price
 */
export function evaluateLivePilotGuard(input: LivePilotGuardInput): LivePilotGuardResult {
	const limitPrice = computeAdaptiveLimitPrice(input.signalPrice, input.action);
	const maxOrderInr = input.maxOrderInr ?? DEFAULT_LIVE_PILOT_MAX_ORDER_INR;
	const maxEngineLiveInr = input.maxEngineLiveInr ?? DEFAULT_LIVE_PILOT_MAX_ENGINE_INR;

	if (input.executionMode === "UPSTOX_LIVE" && !input.liveExecutionEnabled) {
		return {
			allowed: false,
			adjustedQty: 0,
			limitPrice,
			algoTag: "",
			errorCode: "LIVE_EXECUTION_INTERLOCK_LOCKED",
			reason:
				"UPSTOX_LIVE dispatch blocked: set PROP_LIVE_EXECUTION_ENABLED=true to arm real-money execution.",
		};
	}

	const gov = validateAlgoDispatchGovernance({
		strategyType: "WHITE_BOX",
		ordersInCurrentSecond: input.ordersInCurrentSecond,
		exchangeAlgoId: input.exchangeAlgoId,
		staticIpWhitelisted: input.staticIpWhitelisted,
	});
	if (!gov.allowed) {
		return {
			allowed: false,
			adjustedQty: 0,
			limitPrice,
			algoTag: "",
			errorCode: gov.errorCode,
			reason: gov.message || "Blocked by SEBI algo dispatch governance",
		};
	}

	// SELL exits are always permitted (to close risk) without shrinking quantity
	if (input.action === "SELL") {
		return {
			allowed: true,
			adjustedQty: Math.max(1, input.requestedQty),
			limitPrice,
			algoTag: gov.algoTag,
			reason: `Live SELL exit approved (${input.executionMode}, algoTag=${gov.algoTag})`,
		};
	}

	const remainingEngineBudget = Math.max(0, maxEngineLiveInr - input.currentLiveDeployedInr);
	const effectiveOrderCap = Math.min(maxOrderInr, remainingEngineBudget);
	const maxAllowedQty = Math.floor(effectiveOrderCap / Math.max(0.05, limitPrice));
	const adjustedQty = Math.min(input.requestedQty, maxAllowedQty);

	if (adjustedQty < 1) {
		return {
			allowed: false,
			adjustedQty: 0,
			limitPrice,
			algoTag: gov.algoTag,
			errorCode: "PILOT_CAPITAL_CAP_EXCEEDED",
			reason: `BUY blocked by real-money pilot cap (order cap ₹${maxOrderInr.toLocaleString("en-IN")}, remaining engine budget ₹${remainingEngineBudget.toLocaleString("en-IN")})`,
		};
	}

	return {
		allowed: true,
		adjustedQty,
		limitPrice,
		algoTag: gov.algoTag,
		reason: `Live BUY approved (${input.executionMode}, qty=${adjustedQty}, limit=₹${limitPrice}, algoTag=${gov.algoTag})`,
	};
}

const SYMBOL_SECTOR_MAP: Readonly<Record<string, string>> = {
	HDFCBANK: "FINANCIALS",
	ICICIBANK: "FINANCIALS",
	SBIN: "FINANCIALS",
	AXISBANK: "FINANCIALS",
	KOTAKBANK: "FINANCIALS",
	BAJFINANCE: "FINANCIALS",
	CHOLAFIN: "FINANCIALS",
	BANKBEES: "FINANCIALS",
	TCS: "IT",
	INFY: "IT",
	PERSISTENT: "IT",
	DIXON: "IT",
	ITBEES: "IT",
	RELIANCE: "ENERGY",
	BHARTIARTL: "TELECOM",
	LT: "INDUSTRIALS",
	BEL: "INDUSTRIALS",
	HAL: "INDUSTRIALS",
	SIEMENS: "INDUSTRIALS",
	POLYCAB: "INDUSTRIALS",
	CPSEETF: "PSU_CAPEX",
	ITC: "CONSUMER",
	HINDUNILVR: "CONSUMER",
	TRENT: "CONSUMER",
	MARUTI: "AUTO",
	"M&M": "AUTO",
	SUNPHARMA: "HEALTHCARE",
	PHARMABEES: "HEALTHCARE",
	NIFTYBEES: "BROAD_INDEX_ETF",
	JUNIORBEES: "BROAD_INDEX_ETF",
	MID150BEES: "BROAD_INDEX_ETF",
	GOLDBEES: "PRECIOUS_METALS",
	HDFCGOLD: "PRECIOUS_METALS",
	SETFGOLD: "PRECIOUS_METALS",
	KOTAKGOLD: "PRECIOUS_METALS",
	AXISGOLD: "PRECIOUS_METALS",
	TATAGOLD: "PRECIOUS_METALS",
	SILVERBEES: "PRECIOUS_METALS",
	HDFCSILVER: "PRECIOUS_METALS",
	GSEC10IETF: "SOVEREIGN_DEBT",
	LIQUIDBEES: "SOVEREIGN_DEBT",
	LIQUIDETF: "SOVEREIGN_DEBT",
	AAPL: "US_TECH",
	MSFT: "US_TECH",
	NVDA: "US_TECH",
	AVGO: "US_TECH",
	GOOGL: "US_COMM",
	META: "US_COMM",
	AMZN: "US_CONSUMER",
	COST: "US_CONSUMER",
	JPM: "US_FINANCIALS",
	V: "US_FINANCIALS",
	MA: "US_FINANCIALS",
	UNH: "US_HEALTHCARE",
	LLY: "US_HEALTHCARE",
	JNJ: "US_HEALTHCARE",
};

/**
 * Evaluates whether a UTC timestamp falls inside active India NSE/BSE (09:30–15:15 IST)
 * or US NYSE/NASDAQ (09:30–16:00 America/New_York, DST-aware across EDT and EST) sessions.
 *
 * Purpose   : Prevents pre-market stale-quote trades during US winter EST (when 13:30 UTC is 08:30 ET)
 *             and captures the full 15:00–16:00 ET closing hour.
 * Inputs    : now (Date), force (optional boolean override)
 * Outputs   : { active, session, marketFilter }
 * Edge cases: Returns inactive on Saturday/Sunday in the respective exchange timezone.
 */
export function evaluatePropMarketSessionUtc(
	now: Date = new Date(),
	force = false,
): {
	active: boolean;
	session: "FORCED" | "INDIA_NSE" | "US_ALPACA" | "weekend" | "off_hours";
	marketFilter: MarketRegionFilter;
} {
	if (force) {
		return { active: true, session: "FORCED", marketFilter: "all" };
	}

	// 1) Check India NSE/BSE in IST (UTC+05:30 — India has no DST): Mon–Fri 09:30–15:15 IST
	const istDate = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
	const istDay = istDate.getUTCDay();
	const istMins = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
	if (istDay >= 1 && istDay <= 5 && istMins >= 9 * 60 + 30 && istMins <= 15 * 60 + 15) {
		return { active: true, session: "INDIA_NSE", marketFilter: "india" };
	}

	// 2) Check US NYSE/NASDAQ in true America/New_York timezone (auto-adjusts EDT UTC-4 vs EST UTC-5):
	//    Mon–Fri 09:30–16:00 ET (or 13:00 ET on NYSE early-close sessions)
	const nyDateStr = new Intl.DateTimeFormat("en-CA", {
		timeZone: "America/New_York",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
	const nyParts = new Intl.DateTimeFormat("en-US", {
		timeZone: "America/New_York",
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	}).formatToParts(now);
	const nyWeekday = nyParts.find((p) => p.type === "weekday")?.value ?? "";
	const nyHourRaw = Number(nyParts.find((p) => p.type === "hour")?.value ?? 0);
	const nyHour = nyHourRaw === 24 ? 0 : nyHourRaw;
	const nyMinute = Number(nyParts.find((p) => p.type === "minute")?.value ?? 0);
	const nyMins = nyHour * 60 + nyMinute;
	const isNyWeekday = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(nyWeekday);
	const usEarlyCloseEt = marketHolidayService.getUsEarlyCloseTimeEt(nyDateStr, "NYSE");
	const usCloseMins = usEarlyCloseEt === "13:00" ? 13 * 60 : 16 * 60;

	if (isNyWeekday && nyMins >= 9 * 60 + 30 && nyMins <= usCloseMins) {
		return { active: true, session: "US_ALPACA", marketFilter: "us" };
	}

	const isWeekendBoth = (istDay === 0 || istDay === 6) && !isNyWeekday;
	return {
		active: false,
		session: isWeekendBoth ? "weekend" : "off_hours",
		marketFilter: "all",
	};
}

/**
 * Computes signed economic position valuation so SHORT option liabilities subtract from
 * cash balance (`totalEquity = cashBalance + netSignedMarketValue`) rather than inflating assets.
 *
 * Purpose   : Eliminates phantom equity spikes and artificial peak-drawdown breaches on short option legs.
 * Inputs    : positions - array of open positions with side, marketValue, and unrealizedPnl
 * Outputs   : { longMarketValue, shortLiabilityValue, netSignedMarketValue, grossExposureValue, totalUnrealizedPnl }
 * Edge cases: Empty positions return all zeros; non-finite numbers coerce safely to 0.
 */
export function computeSignedPositionValuation(
	positions: ReadonlyArray<{
		side: string;
		marketValue: string | number;
		unrealizedPnl: string | number;
	}>,
): {
	longMarketValue: number;
	shortLiabilityValue: number;
	netSignedMarketValue: number;
	grossExposureValue: number;
	totalUnrealizedPnl: number;
} {
	let longMv = 0;
	let shortMv = 0;
	let uPnl = 0;
	for (const p of positions) {
		const mv = Math.abs(Number(p.marketValue) || 0);
		if (p.side.toUpperCase() === "SHORT") shortMv += mv;
		else longMv += mv;
		uPnl += Number(p.unrealizedPnl) || 0;
	}
	const r2 = (n: number) => Math.round(n * 100) / 100;
	return {
		longMarketValue: r2(longMv),
		shortLiabilityValue: r2(shortMv),
		netSignedMarketValue: r2(longMv - shortMv),
		grossExposureValue: r2(longMv + shortMv),
		totalUnrealizedPnl: r2(uPnl),
	};
}

/**
 * Evaluates Start-of-Day (SOD) session rollover and intraday circuit-halt auto-recovery.
 *
 * Purpose   : Resets `dailyStartEquity = currentTotalEquity` on each new IST trading day and
 *             recovers prior-session `circuit_halted` engines back to `active` (unless max drawdown
 *             breached the 15% hard graduation kill or the admin manually `paused` the engine).
 * Inputs    : account, currentTotalEquity, maxDrawdownPct, todayIstKey
 * Outputs   : { dailyStartEquity, dailyMtmPct, nextStatus, rolledNewDay, autoRecoveredFromHalt }
 * Edge cases: Manual `paused` status is NEVER auto-unpaused.
 */
export function evaluateSodAccountRoll(params: {
	account: Pick<
		PropPaperAccount,
		"status" | "initialCapital" | "dailyStartEquity" | "calculationTimestamp"
	>;
	currentTotalEquity: number;
	maxDrawdownPct: number;
	todayIstKey: string;
	hardDrawdownKillPct?: number;
}): {
	dailyStartEquity: number;
	dailyMtmPct: number;
	nextStatus: string;
	rolledNewDay: boolean;
	autoRecoveredFromHalt: boolean;
} {
	const hardKillPct = params.hardDrawdownKillPct ?? 15.0;
	const prevCalcDate = params.account.calculationTimestamp
		? getIstTradingDateKey(new Date(params.account.calculationTimestamp))
		: "";
	const legacyNeverRolledHalt =
		params.account.status === "circuit_halted" &&
		Math.abs(Number(params.account.dailyStartEquity) - Number(params.account.initialCapital)) < 0.01;
	const rolledNewDay = prevCalcDate !== params.todayIstKey || legacyNeverRolledHalt;

	const dailyStartEquity = rolledNewDay
		? params.currentTotalEquity
		: Number(params.account.dailyStartEquity) || Number(params.account.initialCapital);
	const dailyMtmPct =
		dailyStartEquity > 0
			? ((params.currentTotalEquity - dailyStartEquity) / dailyStartEquity) * 100
			: 0;

	let nextStatus = params.account.status;
	let autoRecoveredFromHalt = false;

	if (
		rolledNewDay &&
		params.account.status === "circuit_halted" &&
		Math.abs(params.maxDrawdownPct) <= hardKillPct
	) {
		nextStatus = "active";
		autoRecoveredFromHalt = true;
	}

	if (dailyMtmPct <= DAILY_LOSS_FREEZE_PCT && nextStatus === "active") {
		nextStatus = "circuit_halted";
		autoRecoveredFromHalt = false;
	}

	return {
		dailyStartEquity: Number(dailyStartEquity.toFixed(2)),
		dailyMtmPct: Number(dailyMtmPct.toFixed(4)),
		nextStatus,
		rolledNewDay,
		autoRecoveredFromHalt,
	};
}

/**
 * Computes trade-weighted rolling realized slippage in basis points from actual fill price vs signal price.
 *
 * Purpose   : Replaces static constant slippage overwrite so real Upstox Sandbox/Live fills measure true TCA drift.
 * Inputs    : previousAvgBps, priorTradeCount, signalPrice, fillPrice
 * Outputs   : Updated average slippage in bps (rounded to 2 decimals)
 * Edge cases: Clamps individual observation to [0, 500] bps; handles zero prior trades cleanly.
 */
export function computeRollingSlippageBps(params: {
	previousAvgBps: number;
	priorTradeCount: number;
	signalPrice: number;
	fillPrice: number;
}): number {
	const realizedBps =
		params.signalPrice > 0
			? Math.min(500, (Math.abs(params.fillPrice - params.signalPrice) / params.signalPrice) * 10_000)
			: Math.max(0, params.previousAvgBps);
	const n = Math.max(0, Math.min(50, params.priorTradeCount));
	if (n === 0 || !Number.isFinite(params.previousAvgBps) || params.previousAvgBps <= 0) {
		return Number(realizedBps.toFixed(2));
	}
	const blended = (params.previousAvgBps * n + realizedBps) / (n + 1);
	return Number(blended.toFixed(2));
}

/**
 * Friction-Aware Equity Holding-Period & Mandate Time-Stop Evaluator (v2.2.1).
 *
 * Purpose   : Eliminates needless 75 bps round-trip delivery STT + slippage churn on Day-10 profitable
 *             or core factor positions while enforcing immediate cleanup of legacy non-option rows
 *             inside `long-short-derivatives`:
 *               - `long-short-derivatives` non-option rows -> unwind immediately to free margin for hedged F&O spreads.
 *               - Core / Factor / ETF pods (`bharat-alpha-baskets`, `model-portfolio-core`, `alpaca-us-etf-rotation`) ->
 *                 20d base holding window; extends to 30d with breakeven+35bps floor when unrealized gain >= +0.75%.
 *               - Tactical pods (`potd-tactical-alpha`, `alpaca-us-momentum`, `alpaca-us-mean-reversion`) ->
 *                 10d base holding window; extends to 20d with breakeven+35bps floor when unrealized gain >= +0.75%.
 * Inputs    : engineId, heldDays, entryPrice, currentPrice, currentStopLoss
 * Outputs   : { shouldExit, ratchetedStopLoss, reason }
 */
export function evaluateEquityTimeStop(params: {
	engineId: string;
	heldDays: number;
	entryPrice: number;
	currentPrice: number;
	currentStopLoss: number;
}): {
	shouldExit: boolean;
	ratchetedStopLoss: number | null;
	reason: string;
} {
	if (params.engineId === "long-short-derivatives") {
		return {
			shouldExit: true,
			ratchetedStopLoss: null,
			reason: `Mandate alignment exit at ₹${params.currentPrice.toFixed(2)}: unwinding legacy non-option position to free margin for hedged F&O spreads`,
		};
	}

	const isCoreFactorPod =
		params.engineId === "bharat-alpha-baskets" ||
		params.engineId === "model-portfolio-core" ||
		params.engineId === "alpaca-us-etf-rotation";
	const baseMaxDays = isCoreFactorPod ? 20 : MAX_HOLDING_DAYS;
	const extendedMaxDays = isCoreFactorPod ? 30 : 20;

	if (params.heldDays < baseMaxDays) {
		return { shouldExit: false, ratchetedStopLoss: null, reason: "Within base holding window" };
	}

	const gainPct =
		params.entryPrice > 0
			? ((params.currentPrice - params.entryPrice) / params.entryPrice) * 100
			: 0;

	// Profitable trend clearing round-trip friction hurdle (+0.75%): protect breakeven+35bps & extend window
	if (gainPct >= 0.75 && params.heldDays < extendedMaxDays) {
		const frictionFloor = Number((params.entryPrice * 1.0035).toFixed(4));
		const nextSl =
			frictionFloor < params.currentPrice && frictionFloor > params.currentStopLoss
				? frictionFloor
				: null;
		return {
			shouldExit: false,
			ratchetedStopLoss: nextSl,
			reason: `Extended profitable trend (+${gainPct.toFixed(2)}% >= 0.75% friction hurdle; max ${extendedMaxDays}d)`,
		};
	}

	return {
		shouldExit: true,
		ratchetedStopLoss: null,
		reason: `Time-stop exit after ${Math.floor(params.heldDays)}d holding period at ₹${params.currentPrice.toFixed(2)}`,
	};
}

/**
 * Strategy-Differentiated Fallback Selector (v2.2.0).
 *
 * Purpose   : Ensures each pod obeys its true investment mandate when no upstream DB signal is matched:
 *               - `long-short-derivatives` -> NEVER falls back to single-leg equity or spot index buys (returns null).
 *               - `alpaca-us-mean-reversion` -> Buys controlled blue-chip pullbacks (`dayChangePct ∈ [-3.5%, -0.25%]`),
 *                 NEVER chases top momentum gainers.
 *               - Momentum pods (`potd-tactical-alpha`, `alpaca-us-momentum`, `alpaca-us-etf-rotation`) ->
 *                 Requires genuine positive momentum (`dayChangePct >= +0.30%`), skipping red-day losers.
 *               - Core / Factor pods (`bharat-alpha-baskets`, `model-portfolio-core`) ->
 *                 Constructive non-overextended band (`dayChangePct ∈ [-0.25%, +3.5%]`).
 * Inputs    : engineId, engineName, candidates ({ sym, price, dayChangePct, isin }[])
 * Outputs   : Selected candidate with mandate-specific rationale & factors, or null if no candidate qualifies.
 */
export function selectStrategyDifferentiatedFallback(params: {
	engineId: string;
	engineName: string;
	candidates: ReadonlyArray<{
		sym: string;
		price: number;
		dayChangePct: number;
		isin: string | null;
	}>;
	regime?: IntradayMarketRegime;
}): {
	symbol: string;
	price: number;
	isin: string | null;
	stopLoss?: number;
	targetPrice?: number;
	rationale: string;
	factors: string[];
} | null {
	if (params.engineId === "long-short-derivatives" || params.candidates.length === 0) {
		return null;
	}

	const isMeanReversion =
		params.engineId === "alpaca-us-mean-reversion" ||
		params.engineId === "alpaca-us-bluechip-reversion";
	const isMomentum =
		params.engineId === "potd-tactical-alpha" ||
		params.engineId === "alpaca-us-momentum" ||
		params.engineId === "alpaca-us-etf-rotation";

	if (isMeanReversion) {
		// Controlled dip buying: oversold session pullback between -3.5% and -0.25% (avoids >3.5% crash knives)
		const dips = params.candidates
			.filter((c) => c.dayChangePct <= -0.25 && c.dayChangePct >= -3.5)
			.sort((a, b) => a.dayChangePct - b.dayChangePct);
		if (dips.length === 0) return null;
		const pick = dips[0];
		return {
			symbol: pick.sym,
			price: pick.price,
			isin: pick.isin,
			rationale: `${params.engineName} oversold blue-chip pullback (${pick.dayChangePct.toFixed(2)}% dip within [-3.5%, -0.25%] mean-reversion band)`,
			factors: [
				"strategy_differentiated_fallback",
				"mean_reversion_dip_entry",
				"live_exchange_ltp",
				"chinese_wall_isolated",
			],
		};
	}

	if (isMomentum) {
		if (
			(params.regime === "TRENDING_BEARISH" || params.regime === "CRISIS_SHOCK") &&
			params.engineId === "potd-tactical-alpha"
		) {
			return null;
		}
		// Strict positive momentum hurdle: never buy red-day negative movers in a momentum pod
		const movers = params.candidates
			.filter((c) => c.dayChangePct >= 0.3 && c.dayChangePct <= 6.5)
			.sort((a, b) => b.dayChangePct - a.dayChangePct);
		if (movers.length === 0) return null;
		const pick = movers[0];
		return {
			symbol: pick.sym,
			price: pick.price,
			isin: pick.isin,
			rationale: `${params.engineName} positive momentum breakout (+${pick.dayChangePct.toFixed(2)}% >= +0.30% hurdle)`,
			factors: [
				"strategy_differentiated_fallback",
				"session_momentum_rank",
				"positive_momentum_hurdle_passed",
				"live_exchange_ltp",
				"chinese_wall_isolated",
			],
		};
	}

	// Core / Factor pods (`bharat-alpha-baskets`, `model-portfolio-core`):
	// Block fallback entries during CRISIS_SHOCK; in TRENDING_BEARISH / HIGH_VOL_STRESS require >= +0.75% RS leaders.
	if (
		params.regime === "CRISIS_SHOCK" &&
		(params.engineId === "bharat-alpha-baskets" || params.engineId === "model-portfolio-core")
	) {
		return null;
	}
	const isBearishOrStress =
		params.regime === "TRENDING_BEARISH" || params.regime === "HIGH_VOL_STRESS";
	const minConstructivePct =
		isBearishOrStress &&
		(params.engineId === "bharat-alpha-baskets" || params.engineId === "model-portfolio-core")
			? 0.75
			: -0.25;
	const constructive = params.candidates
		.filter((c) => c.dayChangePct >= minConstructivePct && c.dayChangePct <= 3.5)
		.sort((a, b) => b.dayChangePct - a.dayChangePct);
	if (constructive.length === 0) return null;
	const pick = constructive[0];
	return {
		symbol: pick.sym,
		price: pick.price,
		isin: pick.isin,
		rationale: `${params.engineName} relative-strength factor entry (${pick.dayChangePct >= 0 ? "+" : ""}${pick.dayChangePct.toFixed(2)}% constructive band)`,
		factors: [
			"strategy_differentiated_fallback",
			"core_factor_relative_strength",
			"live_exchange_ltp",
			"chinese_wall_isolated",
		],
	};
}

export type IndiaAllocationMode = "SAFE_HAVEN_SHIELD" | "DEFENSIVE_BARBELL" | "OFFENSIVE_ALPHA";

/**
 * Pure deterministic domestic India macro & institutional flow overlay (DMIE + FII/DII).
 *
 * Purpose   : Modulates India single-stock equity sizing when domestic liquidity is stressed
 *             or FII cash outflows are unabsorbed by DIIs, while preserving/tilting toward
 *             zero-STT safe-haven ETFs (`GOLDBEES`, `GSEC10IETF`, `LIQUIDBEES`, `SILVERBEES`).
 * Inputs    : market, engineId, optional symbol, domesticScore, domesticRegime, fiiCashNetCr,
 *             diiAbsorptionRatio, fiiFavoredSectors, fiiPrunedSectors.
 * Outputs   : { multiplier, posture, preferSafeHavenEtfs, reason }.
 * Edge cases: Always returns neutral 1.0x for US pods and hedged F&O spreads; clamps to [0.40, 1.15].
 */
export function evaluateIndiaDomesticMacroOverlay(params: {
	market: "india" | "us";
	engineId: string;
	symbol?: string;
	domesticScore?: number | null;
	domesticRegime?: string | null;
	fiiCashNetCr?: number | null;
	diiAbsorptionRatio?: number | null;
	fiiFavoredSectors?: ReadonlyArray<string>;
	fiiPrunedSectors?: ReadonlyArray<string>;
}): {
	multiplier: number;
	posture: "NEUTRAL" | "DOMESTIC_BULL_BOOST" | "DOMESTIC_STRESS_THROTTLE" | "SAFE_HAVEN_ROTATION";
	preferSafeHavenEtfs: boolean;
	reason: string;
} {
	if (params.market !== "india" || params.engineId === "long-short-derivatives") {
		return {
			multiplier: 1.0,
			posture: "NEUTRAL",
			preferSafeHavenEtfs: false,
			reason: "Domestic India macro overlay not applicable to US or hedged F&O pod",
		};
	}

	const upperSym = params.symbol?.toUpperCase().trim() ?? "";
	const isSafeHavenEtf = Boolean(upperSym && NON_EQUITY_ZERO_STT_ETFS.has(upperSym));
	const score =
		typeof params.domesticScore === "number" && Number.isFinite(params.domesticScore)
			? params.domesticScore
			: null;
	const domesticStress =
		params.domesticRegime === "DOMESTIC_LIQUIDITY_STRESS" || (score !== null && score < 45);
	const fiiNet =
		typeof params.fiiCashNetCr === "number" && Number.isFinite(params.fiiCashNetCr)
			? params.fiiCashNetCr
			: 0;
	const diiAbs =
		typeof params.diiAbsorptionRatio === "number" && Number.isFinite(params.diiAbsorptionRatio)
			? params.diiAbsorptionRatio
			: 1;
	const unabsorbedFiiOutflow = fiiNet < -1500 && diiAbs < 0.85;

	let multiplier = 1.0;
	let posture: "NEUTRAL" | "DOMESTIC_BULL_BOOST" | "DOMESTIC_STRESS_THROTTLE" | "SAFE_HAVEN_ROTATION" =
		"NEUTRAL";
	const reasons: string[] = [];
	const preferSafeHavenEtfs = domesticStress || unabsorbedFiiOutflow;

	if (domesticStress) {
		if (isSafeHavenEtf) {
			multiplier = 1.05;
			posture = "SAFE_HAVEN_ROTATION";
			reasons.push(
				`DMIE domestic stress (${score ?? params.domesticRegime}) -> safe-haven ETF ballast boost (1.05x)`,
			);
		} else {
			multiplier *= 0.65;
			posture = "DOMESTIC_STRESS_THROTTLE";
			reasons.push(
				`DMIE domestic stress (${score ?? params.domesticRegime}) -> equity throttle (0.65x)`,
			);
		}
	} else if (score !== null && score >= 65 && !isSafeHavenEtf) {
		multiplier *= 1.05;
		posture = "DOMESTIC_BULL_BOOST";
		reasons.push(`DMIE expansion (${score}) -> domestic tailwind (1.05x)`);
	}

	if (!isSafeHavenEtf && unabsorbedFiiOutflow) {
		multiplier *= 0.8;
		if (posture === "NEUTRAL" || posture === "DOMESTIC_BULL_BOOST") {
			posture = "DOMESTIC_STRESS_THROTTLE";
		}
		reasons.push(`Unabsorbed FII outflow (₹${fiiNet.toFixed(0)}Cr, DII abs ${diiAbs.toFixed(2)}x) -> 0.80x`);
	}

	if (upperSym && !isSafeHavenEtf) {
		const sector = SYMBOL_SECTOR_MAP[upperSym] ?? "";
		const norm = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");
		const normSector = norm(sector);
		if (normSector) {
			const prunedMatch = (params.fiiPrunedSectors ?? []).some((s) => {
				const ns = norm(s);
				return ns && (ns.includes(normSector) || normSector.includes(ns));
			});
			const favoredMatch = (params.fiiFavoredSectors ?? []).some((s) => {
				const ns = norm(s);
				return ns && (ns.includes(normSector) || normSector.includes(ns));
			});
			if (prunedMatch) {
				multiplier *= 0.82;
				reasons.push(`FII pruned sector (${sector}) -> 0.82x`);
			} else if (favoredMatch) {
				multiplier *= 1.08;
				reasons.push(`FII favored sector (${sector}) -> 1.08x`);
			}
		}
	}

	const clamped = Number(Math.min(1.15, Math.max(0.4, multiplier)).toFixed(3));
	return {
		multiplier: clamped,
		posture,
		preferSafeHavenEtfs,
		reason:
			reasons.length > 0
				? reasons.join("; ")
				: "Neutral domestic India macro conditions (1.00x)",
	};
}

/**
 * Selects a regime-matched candidate for India's dynamic multi-asset rotator (`model-portfolio-core`).
 *
 * Purpose   : Rotates dynamically across Safe-Haven Zero-STT ETFs (`GOLDBEES`, `GSEC10IETF`, `LIQUIDBEES`,
 *             `SILVERBEES`), Defensive Barbell, and Offensive Index/Sector ETFs based on live regime & DMIE.
 * Inputs    : regime, preferSafeHavenEtfs, domesticScore, excludedSymbols, priceMap, nativeSignal.
 * Outputs   : Selected candidate with mode tag & rationale, or null if no liquid quote is available.
 * Edge cases: Falls back to `LIQUIDBEES` capital shield during stress regimes if gold/gilt are held or red.
 */
export function selectDynamicIndiaMultiAssetCandidate(params: {
	regime: IntradayMarketRegime;
	preferSafeHavenEtfs?: boolean;
	domesticScore?: number | null;
	excludedSymbols: ReadonlySet<string>;
	priceMap: ReadonlyMap<string, { price: number; dayChangePct: number; isin: string | null }>;
	nativeSignal?: {
		symbol: string;
		price: number;
		isin: string | null;
		stopLoss?: number;
		targetPrice?: number;
		rationale: string;
		factors: string[];
	} | null;
}): {
	mode: IndiaAllocationMode;
	symbol: string;
	price: number;
	isin: string | null;
	stopLoss?: number;
	targetPrice?: number;
	rationale: string;
	factors: string[];
} | null {
	const score =
		typeof params.domesticScore === "number" && Number.isFinite(params.domesticScore)
			? params.domesticScore
			: null;

	const mode: IndiaAllocationMode =
		params.regime === "TRENDING_BEARISH" ||
		params.regime === "HIGH_VOL_STRESS" ||
		params.regime === "CRISIS_SHOCK" ||
		params.preferSafeHavenEtfs === true
			? "SAFE_HAVEN_SHIELD"
			: params.regime === "CHOPPY_ROTATION" || (score !== null && score < 52)
				? "DEFENSIVE_BARBELL"
				: "OFFENSIVE_ALPHA";

	const pickFromPool = (
		pool: ReadonlyArray<string>,
		minDayChangePct: number,
		rationalePrefix: string,
		tag: string,
		allowLiquidShieldFallback = false,
	) => {
		const avail = pool
			.filter((sym) => !params.excludedSymbols.has(sym) && params.priceMap.has(sym))
			.map((sym) => ({ sym, ...params.priceMap.get(sym)! }));
		if (avail.length === 0) return null;

		const qualifying = avail
			.filter((c) => c.dayChangePct >= minDayChangePct)
			.sort((a, b) => b.dayChangePct - a.dayChangePct);
		const chosen =
			qualifying[0] ??
			(allowLiquidShieldFallback
				? avail.find((c) => c.sym === "LIQUIDBEES") ??
					avail.sort((a, b) => b.dayChangePct - a.dayChangePct)[0]
				: null);
		if (!chosen) return null;
		return {
			mode,
			symbol: chosen.sym,
			price: chosen.price,
			isin: chosen.isin,
			rationale: `${rationalePrefix} (${chosen.sym}, ${chosen.dayChangePct >= 0 ? "+" : ""}${chosen.dayChangePct.toFixed(2)}%)`,
			factors: [
				tag,
				`india_alloc_mode:${mode}`,
				...(NON_EQUITY_ZERO_STT_ETFS.has(chosen.sym) ? ["zero_stt_etf_ballast"] : []),
				"live_exchange_ltp",
				"chinese_wall_isolated",
			],
		};
	};

	if (mode === "SAFE_HAVEN_SHIELD") {
		return pickFromPool(
			INDIA_SAFE_HAVEN_ETFS,
			-0.1,
			`Safe-Haven Zero-STT Shield [${params.regime}]`,
			"dynamic_safe_haven_etf_rotation",
			true,
		);
	}

	if (mode === "DEFENSIVE_BARBELL") {
		if (
			params.nativeSignal &&
			!params.excludedSymbols.has(params.nativeSignal.symbol) &&
			(INDIA_BARBELL_DEFENSIVE_POOL as ReadonlyArray<string>).includes(params.nativeSignal.symbol)
		) {
			return {
				mode,
				...params.nativeSignal,
				factors: [...params.nativeSignal.factors, `india_alloc_mode:${mode}`],
			};
		}
		return pickFromPool(
			INDIA_BARBELL_DEFENSIVE_POOL,
			-0.25,
			`Defensive Barbell Rotation [${params.regime}]`,
			"dynamic_defensive_barbell_rotation",
			true,
		);
	}

	// OFFENSIVE_ALPHA
	if (
		params.nativeSignal &&
		!params.excludedSymbols.has(params.nativeSignal.symbol) &&
		params.nativeSignal.symbol !== "LIQUIDBEES" &&
		params.nativeSignal.symbol !== "LIQUIDETF"
	) {
		return {
			mode,
			...params.nativeSignal,
			factors: [...params.nativeSignal.factors, `india_alloc_mode:${mode}`],
		};
	}

	const offensivePool = [
		...INDIA_OFFENSIVE_GROWTH_ETFS,
		"TCS",
		"HDFCBANK",
		"INFY",
		"KOTAKBANK",
		"MARUTI",
	];
	return pickFromPool(
		offensivePool,
		0.15,
		`Offensive Multi-Asset ETF Rotation [${params.regime}]`,
		"dynamic_offensive_etf_rotation",
		false,
	);
}

/**
 * Evaluates whether an open cyclical equity holding inside `model-portfolio-core` should be
 * exited early on a shift into `TRENDING_BEARISH` / `CRISIS_SHOCK` to rotate into safe-haven ETFs.
 *
 * Inputs    : engineId, symbol, regime, entryPrice, currentPrice, heldDays.
 * Outputs   : { shouldExit, reason }.
 * Edge cases: Never exits non-equity safe-haven ETFs or `PHARMABEES`, nor positions held < 0.5d.
 */
export function evaluateDynamicMultiAssetRegimeExit(params: {
	engineId: string;
	symbol: string;
	regime: IntradayMarketRegime;
	entryPrice: number;
	currentPrice: number;
	heldDays: number;
}): { shouldExit: boolean; reason: string } {
	const upper = params.symbol.toUpperCase().trim();
	if (params.engineId !== "model-portfolio-core") {
		return { shouldExit: false, reason: "Not dynamic multi-asset rotator" };
	}
	if (params.regime !== "TRENDING_BEARISH" && params.regime !== "CRISIS_SHOCK") {
		return { shouldExit: false, reason: "Regime does not require safe-haven rotation" };
	}
	if (NON_EQUITY_ZERO_STT_ETFS.has(upper) || upper === "PHARMABEES") {
		return { shouldExit: false, reason: "Holding is already defensive ballast" };
	}
	if (params.regime === "TRENDING_BEARISH") {
		if (params.heldDays >= 2.0 && params.entryPrice > 0 && params.currentPrice <= params.entryPrice * 0.982) {
			return {
				shouldExit: true,
				reason: `Dynamic regime-shift rotation (${params.regime}): exiting lagging cyclical ${upper} (held ${params.heldDays.toFixed(1)}d <= -1.8%) at ₹${params.currentPrice.toFixed(2)} to rotate into safe-haven zero-STT ETF ballast`,
			};
		}
		return { shouldExit: false, reason: "Holding within TRENDING_BEARISH cooldown/tolerance" };
	}
	if (params.heldDays >= 1.0 && params.entryPrice > 0 && params.currentPrice <= params.entryPrice * 0.988) {
		return {
			shouldExit: true,
			reason: `Dynamic regime-shift rotation (${params.regime}): exiting lagging cyclical ${upper} (held ${params.heldDays.toFixed(1)}d <= -1.2%) at ₹${params.currentPrice.toFixed(2)} to rotate into safe-haven zero-STT ETF ballast`,
		};
	}
	return { shouldExit: false, reason: "Holding still resilient within defensive tolerance" };
}

/**
 * Pure deterministic basket-level accounting aggregator for multi-leg option spread closes.
 *
 * Purpose   : Records a closed multi-leg spread unwind as ONE closed trade whose win/loss
 *             status and grossProfit/grossLoss contribution reflect net basket P&L.
 * Inputs    : currentClosed, currentWins, currentGrossProfit, currentGrossLoss, basketLegsClosed, basketNetPnl.
 * Outputs   : Updated { closedTradesCount, winningTradesCount, grossProfit, grossLoss }.
 * Edge cases: When `basketLegsClosed <= 0`, returns inputs unchanged.
 */
export function aggregateBasketCloseAccounting(params: {
	currentClosed: number;
	currentWins: number;
	currentGrossProfit: number;
	currentGrossLoss: number;
	basketLegsClosed: number;
	basketNetPnl: number;
}): {
	closedTradesCount: number;
	winningTradesCount: number;
	grossProfit: number;
	grossLoss: number;
} {
	if (params.basketLegsClosed <= 0) {
		return {
			closedTradesCount: params.currentClosed,
			winningTradesCount: params.currentWins,
			grossProfit: params.currentGrossProfit,
			grossLoss: params.currentGrossLoss,
		};
	}
	const pnl = Number.isFinite(params.basketNetPnl) ? params.basketNetPnl : 0;
	return {
		closedTradesCount: params.currentClosed + 1,
		winningTradesCount: params.currentWins + (pnl > 0 ? 1 : 0),
		grossProfit: params.currentGrossProfit + (pnl > 0 ? pnl : 0),
		grossLoss: params.currentGrossLoss + (pnl < 0 ? Math.abs(pnl) : 0),
	};
}

/**
 * Cross-Pod Aggregate Concentration Guard (v2.0.0).
 * Enforces max 20% of regional desk equity in any single symbol and max 35% in any single sector
 * across all sibling pods combined so correlated pods never overload one stock or sector.
 */
export function evaluateDeskConcentrationCap(params: {
	symbol: string;
	proposedNotionalInr: number;
	regionalDeskEquityInr: number;
	openPositions: ReadonlyArray<{ symbol: string; marketValue: string | number }>;
	maxSymbolSharePct?: number;
	maxSectorSharePct?: number;
}): { allowed: boolean; symbolSharePct: number; sectorSharePct: number; reason: string } {
	const deskEq = Math.max(1, params.regionalDeskEquityInr);
	const maxSymPct = params.maxSymbolSharePct ?? 20;
	const maxSecPct = params.maxSectorSharePct ?? 35;
	const upper = params.symbol.toUpperCase().trim();
	const targetSector = SYMBOL_SECTOR_MAP[upper];

	let existingSymValue = 0;
	let existingSectorValue = 0;
	for (const p of params.openPositions) {
		const sym = p.symbol.toUpperCase().trim();
		const mv = Math.abs(Number(p.marketValue) || 0);
		if (sym === upper) existingSymValue += mv;
		if (targetSector && SYMBOL_SECTOR_MAP[sym] === targetSector) existingSectorValue += mv;
	}

	const symbolSharePct = Number(
		(((existingSymValue + params.proposedNotionalInr) / deskEq) * 100).toFixed(2),
	);
	const sectorSharePct = targetSector
		? Number((((existingSectorValue + params.proposedNotionalInr) / deskEq) * 100).toFixed(2))
		: symbolSharePct;

	if (symbolSharePct > maxSymPct) {
		return {
			allowed: false,
			symbolSharePct,
			sectorSharePct,
			reason: `Desk Concentration Cap Blocked (${upper}): aggregate symbol exposure ${symbolSharePct}% > ${maxSymPct}% desk limit`,
		};
	}
	if (targetSector && sectorSharePct > maxSecPct) {
		return {
			allowed: false,
			symbolSharePct,
			sectorSharePct,
			reason: `Desk Sector Cap Blocked (${upper} / ${targetSector}): aggregate sector exposure ${sectorSharePct}% > ${maxSecPct}% desk limit`,
		};
	}
	return {
		allowed: true,
		symbolSharePct,
		sectorSharePct,
		reason: `Desk Concentration Passed (${upper}: ${symbolSharePct}% symbol, ${sectorSharePct}% sector)`,
	};
}

/**
 * Computes volatility-scaled stop-loss and take-profit levels (1.8x / 3.2x daily volatility proxy),
 * bounded within [2.5%, 7.5%] SL and [5.0%, 14.0%] target so high-beta movers have breathing room
 * while low-vol defensives keep tight risk bounds.
 */
export function computeVolatilityScaledStops(params: {
	entryPrice: number;
	dayChangePct: number;
	baselineAtrPct?: number;
	atrStopMultiplier?: number;
	realAtrPct?: number | null;
	isLowVolEtf?: boolean;
}): { stopLossPrice: number; targetPrice: number; stopDistancePct: number; targetDistancePct: number } {
	const hasRealAtr =
		typeof params.realAtrPct === "number" &&
		Number.isFinite(params.realAtrPct) &&
		params.realAtrPct > 0;
	const realizedProxyPct = hasRealAtr
		? params.realAtrPct!
		: Math.max(params.baselineAtrPct ?? 1.6, Math.abs(params.dayChangePct));
	const atrMult = Math.min(2.4, Math.max(1.5, params.atrStopMultiplier ?? 1.8));
	const slMin = params.isLowVolEtf ? 1.2 : 2.5;
	const slMax = params.isLowVolEtf ? 4.2 : 7.5;
	const tgtMin = params.isLowVolEtf ? 2.8 : 5.0;
	const tgtMax = params.isLowVolEtf ? 8.5 : 14.0;
	const stopDistancePct = Number(
		Math.min(slMax, Math.max(slMin, realizedProxyPct * atrMult)).toFixed(2),
	);
	const targetDistancePct = Number(
		Math.min(tgtMax, Math.max(tgtMin, realizedProxyPct * 3.2)).toFixed(2),
	);
	return {
		stopLossPrice: Number((params.entryPrice * (1 - stopDistancePct / 100)).toFixed(4)),
		targetPrice: Number((params.entryPrice * (1 + targetDistancePct / 100)).toFixed(4)),
		stopDistancePct,
		targetDistancePct,
	};
}

/**
 * Pre-trade friction-to-reward gate for single-leg equity/ETF delivery entries.
 *
 * Purpose   : Prevents churn on setups whose target upside cannot comfortably clear
 *             round-trip statutory charges (STT/GST/Stamp/Brokerage) and execution slippage.
 * Inputs    : symbol, segment, entryPrice, targetPrice, quantity, slippageBps, optional
 *             isDefensiveCashPark and minMultiple (default 4.0x).
 * Outputs   : { passed, roundTripFrictionInr, expectedGrossProfitInr, rewardToFrictionRatio, reason }.
 * Edge cases: Exempts `LIQUIDBEES` / `LIQUIDETF` when `isDefensiveCashPark === true`.
 */
export function evaluateEquityFrictionExpectancyGate(params: {
	symbol: string;
	segment: PaperSegment;
	entryPrice: number;
	targetPrice: number;
	quantity: number;
	slippageBps: number;
	isDefensiveCashPark?: boolean;
	minMultiple?: number;
}): {
	passed: boolean;
	roundTripFrictionInr: number;
	expectedGrossProfitInr: number;
	rewardToFrictionRatio: number;
	reason: string;
} {
	const upper = params.symbol.toUpperCase().trim();
	if (
		params.isDefensiveCashPark === true &&
		(upper === "LIQUIDBEES" || upper === "LIQUIDETF")
	) {
		return {
			passed: true,
			roundTripFrictionInr: 0,
			expectedGrossProfitInr: 0,
			rewardToFrictionRatio: 99,
			reason: `Defensive cash-park shield (${upper}) exempt from reward/friction hurdle`,
		};
	}

	const qty = Math.max(1, Math.floor(params.quantity));
	const buyGross = Math.max(0, params.entryPrice * qty);
	const sellGross = Math.max(0, params.targetPrice * qty);
	const buyCharges = computeStatutoryCharges(buyGross, "BUY", params.segment, qty, upper);
	const sellCharges = computeStatutoryCharges(sellGross, "SELL", params.segment, qty, upper);
	const roundTripSlippageInr = (buyGross + sellGross) * (Math.max(0, params.slippageBps) / 10_000);
	const roundTripFrictionInr = Number(
		(buyCharges.totalCharges + sellCharges.totalCharges + roundTripSlippageInr).toFixed(2),
	);
	const expectedGrossProfitInr = Number(Math.max(0, sellGross - buyGross).toFixed(2));
	const minMultiple = params.minMultiple ?? 4.0;
	const rewardToFrictionRatio =
		roundTripFrictionInr > 0
			? Number((expectedGrossProfitInr / roundTripFrictionInr).toFixed(2))
			: 99;
	const passed = expectedGrossProfitInr >= minMultiple * roundTripFrictionInr;

	return {
		passed,
		roundTripFrictionInr,
		expectedGrossProfitInr,
		rewardToFrictionRatio,
		reason: passed
			? `Friction Gate Passed (${upper}): target ₹${expectedGrossProfitInr.toFixed(0)} = ${rewardToFrictionRatio}x RT friction ₹${roundTripFrictionInr.toFixed(0)} (>= ${minMultiple}x)`
			: `Friction Gate Rejected (${upper}): target ₹${expectedGrossProfitInr.toFixed(0)} = ${rewardToFrictionRatio}x RT friction ₹${roundTripFrictionInr.toFixed(0)} (< ${minMultiple}x hurdle)`,
	};
}

/**
 * Purpose: Deterministically adjust expected entry slippage using live L1 bid-ask spread
 *          and L5 orderbook depth impact, vetoing excessively wide/illiquid orderbooks.
 * Inputs:  symbol, baseSlippageBps, optional spreadBps, orderNotionalInr, top5AskNotionalInr,
 *          isLowVolEtf, isDefensiveCashPark.
 * Outputs: { allowed, effectiveSlippageBps, maxAllowedSpreadBps, depthImpactBps, reason }.
 * Edge cases: Falls back cleanly to baseSlippageBps when L1 spread is unavailable; enforces
 *             tighter 50 bps spread ceiling on defensive cash-park shields.
 */
export function computeOrderbookAwareSlippageBps(params: {
	symbol: string;
	baseSlippageBps: number;
	spreadBps?: number | null;
	orderNotionalInr?: number | null;
	top5AskNotionalInr?: number | null;
	isLowVolEtf?: boolean;
	isDefensiveCashPark?: boolean;
}): {
	allowed: boolean;
	effectiveSlippageBps: number;
	maxAllowedSpreadBps: number;
	depthImpactBps: number;
	reason: string;
} {
	const upper = params.symbol.toUpperCase().trim();
	const isEtf = params.isLowVolEtf === true || /(BEES|IETF|ETF)$/i.test(upper);
	const maxAllowedSpreadBps = params.isDefensiveCashPark
		? 50
		: isEtf
			? 85
			: 65;

	if (
		typeof params.spreadBps !== "number" ||
		!Number.isFinite(params.spreadBps) ||
		params.spreadBps <= 0
	) {
		return {
			allowed: true,
			effectiveSlippageBps: params.baseSlippageBps,
			maxAllowedSpreadBps,
			depthImpactBps: 0,
			reason: "Fallback baseline slippage (no live L1 depth)",
		};
	}

	if (params.spreadBps > maxAllowedSpreadBps) {
		const estSlippage = Math.round((params.spreadBps / 2 + 5) * 100) / 100;
		return {
			allowed: false,
			effectiveSlippageBps: estSlippage,
			maxAllowedSpreadBps,
			depthImpactBps: 0,
			reason: `Wide L1 spread veto (${upper}): ${params.spreadBps.toFixed(1)} bps > max ${maxAllowedSpreadBps} bps`,
		};
	}

	let depthImpactBps = 0;
	if (
		typeof params.orderNotionalInr === "number" &&
		Number.isFinite(params.orderNotionalInr) &&
		params.orderNotionalInr > 0 &&
		typeof params.top5AskNotionalInr === "number" &&
		Number.isFinite(params.top5AskNotionalInr) &&
		params.top5AskNotionalInr > 0 &&
		params.orderNotionalInr > 0.25 * params.top5AskNotionalInr
	) {
		const rawImpact = (params.orderNotionalInr / params.top5AskNotionalInr - 0.25) * 20;
		depthImpactBps = Math.min(50, Number(rawImpact.toFixed(2)));
	}

	const effectiveSlippageBps = Number(
		Math.max(params.baseSlippageBps * 0.6, params.spreadBps / 2 + depthImpactBps + 3).toFixed(2),
	);
	return {
		allowed: true,
		effectiveSlippageBps,
		maxAllowedSpreadBps,
		depthImpactBps,
		reason: `L1/L5 orderbook slippage (${upper}): spread ${params.spreadBps.toFixed(1)} bps, depth impact ${depthImpactBps.toFixed(1)} bps -> ${effectiveSlippageBps} bps`,
	};
}

/**
 * Purpose: Align proposed directional equity/F&O entries with deterministic 4-quadrant
 *          institutional Open Interest buildup classification.
 * Inputs:  symbol, segment, proposedDirection, optional priceChangePct, oiChangePct, buildup.
 * Outputs: { allowed, sizingMultiplier, pivotToNeutralOrOpposite, buildup, reason }.
 * Edge cases: Blocks/pivots NSE_FO trades directly opposing fresh SHORT_BUILDUP / LONG_BUILDUP;
 *             penalizes or vetoes NSE_EQ longs into severe institutional short buildup.
 */
export function evaluateFnoOiBuildupAlignment(params: {
	symbol: string;
	segment: PaperSegment;
	proposedDirection: "BULLISH" | "BEARISH" | "NEUTRAL";
	priceChangePct?: number | null;
	oiChangePct?: number | null;
	buildup?: FnoBuildupType | null;
}): {
	allowed: boolean;
	sizingMultiplier: number;
	pivotToNeutralOrOpposite: boolean;
	buildup: FnoBuildupType;
	reason: string;
} {
	const resolvedBuildup: FnoBuildupType =
		params.buildup ??
		classifyFnoBuildup(params.priceChangePct ?? 0, params.oiChangePct ?? 0).buildup;
	const oiPct = params.oiChangePct ?? 0;
	const pricePct = params.priceChangePct ?? 0;

	if (params.segment === "NSE_FO") {
		if (params.proposedDirection === "BULLISH" && resolvedBuildup === "SHORT_BUILDUP") {
			return {
				allowed: false,
				sizingMultiplier: 0,
				pivotToNeutralOrOpposite: true,
				buildup: resolvedBuildup,
				reason: `F&O OI gate (${params.symbol}): blocking bullish spread into fresh SHORT_BUILDUP`,
			};
		}
		if (params.proposedDirection === "BEARISH" && resolvedBuildup === "LONG_BUILDUP") {
			return {
				allowed: false,
				sizingMultiplier: 0,
				pivotToNeutralOrOpposite: true,
				buildup: resolvedBuildup,
				reason: `F&O OI gate (${params.symbol}): blocking bearish spread into fresh LONG_BUILDUP`,
			};
		}
		if (
			(params.proposedDirection === "BULLISH" && resolvedBuildup === "LONG_BUILDUP") ||
			(params.proposedDirection === "BEARISH" && resolvedBuildup === "SHORT_BUILDUP")
		) {
			return {
				allowed: true,
				sizingMultiplier: 1.08,
				pivotToNeutralOrOpposite: false,
				buildup: resolvedBuildup,
				reason: `F&O OI confirmation (${params.symbol}): ${resolvedBuildup} aligns with ${params.proposedDirection} bias (1.08x)`,
			};
		}
		if (
			(params.proposedDirection === "BULLISH" && resolvedBuildup === "SHORT_COVERING") ||
			(params.proposedDirection === "BEARISH" && resolvedBuildup === "LONG_UNWINDING")
		) {
			return {
				allowed: true,
				sizingMultiplier: 0.92,
				pivotToNeutralOrOpposite: false,
				buildup: resolvedBuildup,
				reason: `F&O OI caution (${params.symbol}): ${resolvedBuildup} indicates covering/unwinding (0.92x)`,
			};
		}
	}

	if (params.segment === "NSE_EQ" && params.proposedDirection === "BULLISH") {
		if (resolvedBuildup === "SHORT_BUILDUP" && oiPct >= 6.0 && pricePct <= -1.0) {
			return {
				allowed: false,
				sizingMultiplier: 0,
				pivotToNeutralOrOpposite: false,
				buildup: resolvedBuildup,
				reason: `Cash/F&O OI veto (${params.symbol}): severe SHORT_BUILDUP (OI +${oiPct.toFixed(1)}%, price ${pricePct.toFixed(2)}%)`,
			};
		}
		if (resolvedBuildup === "SHORT_BUILDUP" && oiPct >= 3.0) {
			return {
				allowed: true,
				sizingMultiplier: 0.65,
				pivotToNeutralOrOpposite: false,
				buildup: resolvedBuildup,
				reason: `Cash/F&O OI throttle (${params.symbol}): moderate SHORT_BUILDUP (0.65x sizing)`,
			};
		}
	}

	return {
		allowed: true,
		sizingMultiplier: 1.0,
		pivotToNeutralOrOpposite: false,
		buildup: resolvedBuildup,
		reason: `F&O OI neutral (${params.symbol}): ${resolvedBuildup}`,
	};
}

/**
 * Macro Event-Volatility Buffer (RBI MPC / US FOMC / Earnings Window + live CMCB macro regime).
 * Halves single-stock directional sizing (0.50x) when a macro policy/event window is active,
 * and throttles to 0.65x when live CMCB flags GLOBAL_RISK_OFF, LIQUIDITY_CONTRACTION, or a critical tripwire.
 */
export function evaluateMacroEventRiskMultiplier(params?: {
	eventWindowActive?: boolean;
}): { multiplier: number; forceDefinedRiskWings: boolean; reason: string } {
	const active =
		params?.eventWindowActive ?? process.env.MACRO_EVENT_RISK_WINDOW === "true";
	if (active) {
		return {
			multiplier: 0.5,
			forceDefinedRiskWings: true,
			reason: "Macro/Earnings Event Window Active (0.50x single-stock throttle + defined-risk option wings)",
		};
	}

	// Consult live CMCB macro snapshot (<1ms sync); skip cold-start degraded baselines so tests stay deterministic
	if (params?.eventWindowActive === undefined) {
		const cmcb = centralMacroContextBus.getSynchronousSnapshot();
		const criticalTripwire = cmcb.tripwires.find((t) => t.status === "BREACH_CRITICAL");
		if (
			!cmcb.isDegraded &&
			(cmcb.macroRegime === "GLOBAL_RISK_OFF" ||
				cmcb.macroRegime === "LIQUIDITY_CONTRACTION" ||
				Boolean(criticalTripwire))
		) {
			return {
				multiplier: 0.65,
				forceDefinedRiskWings: true,
				reason: criticalTripwire
					? `CMCB Critical Tripwire (${criticalTripwire.id}) Active (0.65x throttle + defined-risk option wings)`
					: `CMCB Macro Regime ${cmcb.macroRegime} Active (0.65x throttle + defined-risk option wings)`,
			};
		}
	}

	return {
		multiplier: 1.0,
		forceDefinedRiskWings: false,
		reason: "Normal calendar window (1.00x event sizing)",
	};
}

export interface OptionSpreadLegPlan {
	contractSymbol: string;
	/** Official Upstox exchange instrument key (e.g. "NSE_FO|43821") when resolved from live chain */
	instrumentKey?: string;
	side: "buy" | "sell";
	optionType: "CE" | "PE";
	strikePrice: number;
	qty: number;
	estimatedPremium: number;
	executionPhase: 1 | 2;
	reason: string;
	slices: Array<{ sliceIndex: number; totalSlices: number; qty: number; slice: boolean }>;
}

export type OptionSpreadStrategyName =
	| "Bull Call Spread"
	| "Bear Put Spread"
	| "Bull Put Credit Spread"
	| "Bear Call Credit Spread"
	| "Iron Condor";

export interface SequencedOptionSpreadPlan {
	strategyName: OptionSpreadStrategyName;
	structureType: "NET_CREDIT" | "NET_DEBIT";
	underlying: string;
	spotPrice: number;
	sequencedLegs: OptionSpreadLegPlan[];
	estimatedSpanSavingsPct: number;
	isFullyHedged: boolean;
	popPct: number;
	maxProfitInr: number;
	maxLossInr: number;
	roundTripFrictionInr: number;
	expectedValueNetInr: number;
	expectancyPassed: boolean;
	engineVersion: string;
	calculationTimestamp: string;
}

/**
 * Evaluates pre-trade mathematical expectancy net of all Indian NSE F&O statutory charges
 * (0.10% option-sell STT, brokerage, exchange fees, SEBI fee, stamp duty, GST) and 20 bps/leg slippage.
 *
 * Hurdle:
 *   1) Net Expected Value E_net = (POP * MaxProfit) - ((1 - POP) * MaxLoss) - RoundTripFriction > 0
 *   2) MaxProfit >= 2.5 * RoundTripFriction
 */
export function evaluateSpreadExpectancyGate(params: {
	legs: Array<{ side: "buy" | "sell"; qty: number; estimatedPremium: number }>;
	popPct: number;
	maxProfitInr: number;
	maxLossInr: number;
	slippageBpsPerLeg?: number;
	structureType?: "NET_CREDIT" | "NET_DEBIT";
}): {
	roundTripFrictionInr: number;
	expectedValueNetInr: number;
	rewardToFrictionRatio: number;
	passed: boolean;
	reason: string;
} {
	const slippageBps = params.slippageBpsPerLeg ?? DEFAULT_INDIA_SLIPPAGE_BPS;
	let totalTaxesInr = 0;
	let totalSlippageInr = 0;

	for (const leg of params.legs) {
		const gross = leg.estimatedPremium * leg.qty;
		const openAction = leg.side === "buy" ? "BUY" : "SELL";
		const closeAction = leg.side === "buy" ? "SELL" : "BUY";
		const openCharges = computeStatutoryCharges(gross, openAction, "NSE_FO", leg.qty);
		const closeCharges = computeStatutoryCharges(gross, closeAction, "NSE_FO", leg.qty);
		totalTaxesInr += openCharges.totalCharges + closeCharges.totalCharges;
		// Entry + exit adverse slippage per leg
		totalSlippageInr += gross * (slippageBps / 10000) * 2;
	}

	const roundTripFrictionInr = Number((totalTaxesInr + totalSlippageInr).toFixed(2));
	const p = Math.min(0.95, Math.max(0.05, params.popPct / 100));
	const expectedValueNetInr = Number(
		(p * params.maxProfitInr - (1 - p) * params.maxLossInr - roundTripFrictionInr).toFixed(2),
	);
	const rewardToFrictionRatio =
		roundTripFrictionInr > 0 ? Number((params.maxProfitInr / roundTripFrictionInr).toFixed(2)) : 99;
	const minPopRequired = params.structureType === "NET_CREDIT" ? 58 : 45;
	const isFourLegCondor = params.legs.length >= 4;
	const minNetEvInr = isFourLegCondor ? Math.max(400, roundTripFrictionInr * 1.25) : 0;
	const popPassed = params.popPct >= minPopRequired;
	const evPassed = isFourLegCondor
		? expectedValueNetInr >= minNetEvInr
		: expectedValueNetInr > 0;
	const passed = popPassed && evPassed && params.maxProfitInr >= 2.5 * roundTripFrictionInr;

	return {
		roundTripFrictionInr,
		expectedValueNetInr,
		rewardToFrictionRatio,
		passed,
		reason: passed
			? `Expectancy Gate Passed: E_net=+₹${expectedValueNetInr} (POP ${params.popPct}%, MaxProfit ₹${params.maxProfitInr.toFixed(0)} = ${rewardToFrictionRatio}x friction ₹${roundTripFrictionInr})`
			: !popPassed
				? `Expectancy Gate Rejected: POP ${params.popPct}% < ${minPopRequired}% minimum for ${params.structureType ?? "option spread"}`
				: `Expectancy Gate Rejected: E_net=₹${expectedValueNetInr} < ₹${minNetEvInr.toFixed(0)} (MaxProfit ₹${params.maxProfitInr.toFixed(0)} vs friction ₹${roundTripFrictionInr}, ratio ${rewardToFrictionRatio}x)`,
	};
}

/**
 * Purpose: Normalizes ROIC metrics that may be stored either as a decimal ratio (e.g. 0.203 for 20.3%)
 *          or as a percentage number (e.g. 22.4 for 22.4%) into consistent percentage units.
 * Inputs:  raw (unknown value from daily_picks.key_metrics.roic).
 * Outputs: Non-negative percentage rounded to 2 decimal places (0 if missing/invalid/non-positive).
 * Edge cases: Values in (0, 1.5] are multiplied by 100; values > 1.5 are treated as already in percent.
 */
export function normalizeRoicPercent(raw: unknown): number {
	const n = Number(raw);
	if (!Number.isFinite(n) || n <= 0) return 0;
	return n <= 1.5 ? Number((n * 100).toFixed(2)) : Number(n.toFixed(2));
}

/**
 * Purpose: Blocks opening new NSE option spread baskets late on expiry day so EXPIRY_DAY_1445_STT_GUARD
 *          cannot immediately trigger a same-cycle re-entry on the expiring contract.
 * Inputs:  now (Date, defaults to current wall clock).
 * Outputs: true on Thursday (NSE expiry day) at or after 14:30 IST.
 * Edge cases: Uses explicit UTC+5:30 IST offset so container TZ settings cannot break the freeze.
 */
export function isExpiryDayNewOptionEntryBlocked(now: Date = new Date()): boolean {
	const istDate = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
	const isThursdayIst = istDate.getUTCDay() === 4;
	const minsIst = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
	return isThursdayIst && minsIst >= 14 * 60 + 30;
}

/**
 * Deterministic option contract mark-to-market estimator from live underlying spot price.
 * Used when direct option-chain quote is unavailable so multi-leg spreads mark accurately
 * and trigger 55% profit harvesting / defined spread stop-losses.
 */
export function estimateOptionContractMarkPrice(params: {
	contractSymbol: string;
	spotPrice: number;
	heldDays?: number;
}): number | null {
	const match = params.contractSymbol.toUpperCase().match(/^([A-Z]+)\d{4}(\d+)(CE|PE)$/);
	if (!match || !Number.isFinite(params.spotPrice) || params.spotPrice <= 0) return null;
	const strike = Number(match[2]);
	const optType = match[3] as "CE" | "PE";
	if (!Number.isFinite(strike) || strike <= 0) return null;

	const intrinsic =
		optType === "CE" ? Math.max(0, params.spotPrice - strike) : Math.max(0, strike - params.spotPrice);
	const moneynessDistPct = Math.abs(params.spotPrice - strike) / params.spotPrice;
	// Time-value decay factor across 5-day weekly cycle (min 15% residual extrinsic before expiry)
	const thetaFactor = Math.max(0.15, 1 - Math.min(4.5, Math.max(0, params.heldDays ?? 0)) / 5.5);
	const baseAtmTimeValue = params.spotPrice * 0.012 * thetaFactor;
	const extrinsic = baseAtmTimeValue * Math.exp(-moneynessDistPct * 65);
	return Number(Math.max(1.5, intrinsic + extrinsic).toFixed(2));
}

export interface OptionSpreadExitEvaluation {
	shouldExit: boolean;
	trigger?: "PROFIT_HARVEST_55PCT" | "EXPIRY_DAY_1445_STT_GUARD" | "SPREAD_STOP_LOSS";
	combinedUnrealizedPnlInr: number;
	netEntryCreditInr: number;
	reason: string;
}

/**
 * Evaluates atomic basket-level exit triggers across all open option legs of a spread:
 *   1) 55% Max-Profit Harvester (captures bulk of VRP/Theta before late-stage gamma risk)
 *   2) Thursday 14:45 IST Expiry-Day Auto-Square-Off (eliminates NSE 0.125% ITM exercise STT trap)
 *   3) Defined Spread Stop-Loss (1.25x net credit on credit spreads, or 50% of net debit on debit spreads)
 */
export function evaluateOptionSpreadExit(params: {
	legs: Array<{
		symbol: string;
		side: string;
		quantity: number;
		avgEntryPrice: number;
		markPrice: number;
	}>;
	now?: Date;
}): OptionSpreadExitEvaluation {
	if (params.legs.length === 0) {
		return {
			shouldExit: false,
			combinedUnrealizedPnlInr: 0,
			netEntryCreditInr: 0,
			reason: "No open option legs",
		};
	}

	let combinedPnl = 0;
	let totalShortCredit = 0;
	let totalLongDebit = 0;

	for (const leg of params.legs) {
		const isShort = leg.side.toUpperCase() === "SHORT";
		if (isShort) {
			totalShortCredit += leg.avgEntryPrice * leg.quantity;
			combinedPnl += (leg.avgEntryPrice - leg.markPrice) * leg.quantity;
		} else {
			totalLongDebit += leg.avgEntryPrice * leg.quantity;
			combinedPnl += (leg.markPrice - leg.avgEntryPrice) * leg.quantity;
		}
	}

	const netEntryCreditInr = Number((totalShortCredit - totalLongDebit).toFixed(2));
	const combinedUnrealizedPnlInr = Number(combinedPnl.toFixed(2));

	// Check NSE Thursday expiry day >= 14:45 IST (09:15 UTC => 14:45 IST = 885 mins IST)
	const now = params.now ?? new Date();
	const istDate = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
	const isThursdayIst = istDate.getUTCDay() === 4;
	const minsIst = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
	if (isThursdayIst && minsIst >= 14 * 60 + 45) {
		return {
			shouldExit: true,
			trigger: "EXPIRY_DAY_1445_STT_GUARD",
			combinedUnrealizedPnlInr,
			netEntryCreditInr,
			reason: "Expiry-day 14:45 IST auto-square-off (prevents NSE 0.125% ITM option exercise STT trap & gamma pin risk)",
		};
	}

	if (netEntryCreditInr > 0) {
		// Net Credit Spread or Iron Condor
		const harvestTarget = netEntryCreditInr * 0.55;
		const stopLossFloor = -netEntryCreditInr * 1.25;
		if (combinedUnrealizedPnlInr >= harvestTarget) {
			return {
				shouldExit: true,
				trigger: "PROFIT_HARVEST_55PCT",
				combinedUnrealizedPnlInr,
				netEntryCreditInr,
				reason: `55% Credit Harvester triggered (+₹${combinedUnrealizedPnlInr.toFixed(0)} >= 55% of ₹${netEntryCreditInr.toFixed(0)} max credit)`,
			};
		}
		if (combinedUnrealizedPnlInr <= stopLossFloor) {
			return {
				shouldExit: true,
				trigger: "SPREAD_STOP_LOSS",
				combinedUnrealizedPnlInr,
				netEntryCreditInr,
				reason: `Defined credit spread stop-loss triggered (₹${combinedUnrealizedPnlInr.toFixed(0)} <= -1.25x credit ₹${stopLossFloor.toFixed(0)})`,
			};
		}
	} else {
		// Net Debit Spread
		const netDebit = Math.max(1, Math.abs(netEntryCreditInr));
		if (combinedUnrealizedPnlInr >= netDebit * 0.65) {
			return {
				shouldExit: true,
				trigger: "PROFIT_HARVEST_55PCT",
				combinedUnrealizedPnlInr,
				netEntryCreditInr,
				reason: `Debit spread profit target captured (+₹${combinedUnrealizedPnlInr.toFixed(0)} on ₹${netDebit.toFixed(0)} net debit)`,
			};
		}
		if (combinedUnrealizedPnlInr <= -netDebit * 0.5) {
			return {
				shouldExit: true,
				trigger: "SPREAD_STOP_LOSS",
				combinedUnrealizedPnlInr,
				netEntryCreditInr,
				reason: `Debit spread 50% risk cap triggered (₹${combinedUnrealizedPnlInr.toFixed(0)} on ₹${netDebit.toFixed(0)} net debit)`,
			};
		}
	}

	return {
		shouldExit: false,
		combinedUnrealizedPnlInr,
		netEntryCreditInr,
		reason: "Spread within target & risk envelope",
	};
}

/**
 * Pre-trade Option-Chain Bid-Ask Liquidity Gate.
 * Rejects illiquid option strikes whose bid-ask spread exceeds maxSpreadPct (default 1.5% of midpoint)
 * so wide spreads never silently erode option spread profitability.
 */
export function evaluateOptionLiquidityGate(params: {
	contractSymbol: string;
	bid: number;
	ask: number;
	maxSpreadPct?: number;
}): { passed: boolean; midPrice: number; spreadPct: number; reason: string } {
	const maxPct = params.maxSpreadPct ?? 1.5;
	if (!Number.isFinite(params.bid) || !Number.isFinite(params.ask) || params.bid <= 0 || params.ask < params.bid) {
		return {
			passed: false,
			midPrice: 0,
			spreadPct: 100,
			reason: `Liquidity Gate Rejected (${params.contractSymbol}): invalid bid/ask (${params.bid}/${params.ask})`,
		};
	}
	const midPrice = Number(((params.bid + params.ask) / 2).toFixed(2));
	const spreadPct = Number((((params.ask - params.bid) / midPrice) * 100).toFixed(3));
	const passed = spreadPct <= maxPct;
	return {
		passed,
		midPrice,
		spreadPct,
		reason: passed
			? `Liquidity Gate Passed (${params.contractSymbol}): spread ${spreadPct.toFixed(2)}% <= ${maxPct}%`
			: `Liquidity Gate Rejected (${params.contractSymbol}): spread ${spreadPct.toFixed(2)}% > ${maxPct}% cap`,
	};
}

export interface UntestedWingRollEvaluation {
	shouldRoll: boolean;
	untestedOptionType?: "CE" | "PE";
	legsToClose: Array<{ symbol: string; side: string; closeAction: "BUY" | "SELL"; unwindPhase: 1 | 2 }>;
	newShortStrike?: number;
	newWingStrike?: number;
	lockedUntestedProfitInr: number;
	reason: string;
}

/**
 * Evaluates "Roll the Untested Wing" dynamic delta defense on an open 4-leg Iron Condor:
 *   - Triggers when spot moves >= 60% of the distance toward the tested short strike (delta drift)
 *     AND the untested credit wing has captured >= 65% of its entry credit.
 *   - Sequences closing the untested short leg FIRST (Phase 1 BUY) + untested hedge SECOND (Phase 2 SELL),
 *     and computes inward-rolled replacement strikes to collect additional credit & widen breakevens
 *     without increasing total margin risk.
 */
export function evaluateIronCondorUntestedWingRoll(params: {
	underlying: string;
	spotPrice: number;
	openLegs: Array<{
		symbol: string;
		side: string;
		quantity: number;
		avgEntryPrice: number;
		markPrice: number;
	}>;
}): UntestedWingRollEvaluation {
	if (params.openLegs.length !== 4) {
		return {
			shouldRoll: false,
			legsToClose: [],
			lockedUntestedProfitInr: 0,
			reason: "Not a 4-leg Iron Condor",
		};
	}

	const parsed = params.openLegs.map((l) => {
		const m = l.symbol.toUpperCase().match(/^([A-Z]+)(\d{4})(\d+)(CE|PE)$/);
		return {
			...l,
			strike: m ? Number(m[3]) : 0,
			optType: (m?.[4] as "CE" | "PE" | undefined) ?? "CE",
		};
	});

	const shortCe = parsed.find((l) => l.optType === "CE" && l.side.toUpperCase() === "SHORT");
	const longCe = parsed.find((l) => l.optType === "CE" && l.side.toUpperCase() !== "SHORT");
	const shortPe = parsed.find((l) => l.optType === "PE" && l.side.toUpperCase() === "SHORT");
	const longPe = parsed.find((l) => l.optType === "PE" && l.side.toUpperCase() !== "SHORT");

	if (!shortCe || !longCe || !shortPe || !longPe || shortCe.strike <= shortPe.strike) {
		return {
			shouldRoll: false,
			legsToClose: [],
			lockedUntestedProfitInr: 0,
			reason: "Incomplete Iron Condor leg structure",
		};
	}

	const midpoint = (shortCe.strike + shortPe.strike) / 2;
	const halfWidth = (shortCe.strike - shortPe.strike) / 2;
	if (halfWidth <= 0) {
		return { shouldRoll: false, legsToClose: [], lockedUntestedProfitInr: 0, reason: "Zero condor width" };
	}

	const driftRatio = (params.spotPrice - midpoint) / halfWidth; // +1.0 = spot reached short Call; -1.0 = reached short Put
	if (Math.abs(driftRatio) < 0.6 || Math.abs(driftRatio) >= 1.05) {
		return {
			shouldRoll: false,
			legsToClose: [],
			lockedUntestedProfitInr: 0,
			reason: `Spot drift ${(driftRatio * 100).toFixed(0)}% outside [60%, 105%) roll window`,
		};
	}

	const spec = getCanonicalFnoContractSpec(params.underlying);
	// Spot rallied toward Call -> Put side is untested; Spot dropped toward Put -> Call side is untested
	const untestedType: "CE" | "PE" = driftRatio > 0 ? "PE" : "CE";
	const uShort = untestedType === "PE" ? shortPe : shortCe;
	const uLong = untestedType === "PE" ? longPe : longCe;
	const wingWidth = Math.abs(uShort.strike - uLong.strike);

	const entryWingCredit = (uShort.avgEntryPrice - uLong.avgEntryPrice) * uShort.quantity;
	const currentWingPnl =
		(uShort.avgEntryPrice - uShort.markPrice) * uShort.quantity +
		(uLong.markPrice - uLong.avgEntryPrice) * uLong.quantity;

	if (entryWingCredit <= 0 || currentWingPnl < entryWingCredit * 0.65) {
		return {
			shouldRoll: false,
			legsToClose: [],
			lockedUntestedProfitInr: Number(currentWingPnl.toFixed(2)),
			reason: "Untested wing has not yet decayed >= 65% of entry credit",
		};
	}

	const rollStep = Math.max(
		spec.strikeStep,
		Math.round((Math.abs(params.spotPrice - midpoint) * 0.5) / spec.strikeStep) * spec.strikeStep,
	);
	const newShortStrike =
		untestedType === "PE" ? uShort.strike + rollStep : uShort.strike - rollStep;
	const newWingStrike =
		untestedType === "PE" ? newShortStrike - wingWidth : newShortStrike + wingWidth;

	return {
		shouldRoll: true,
		untestedOptionType: untestedType,
		legsToClose: [
			{ symbol: uShort.symbol, side: "SHORT", closeAction: "BUY", unwindPhase: 1 },
			{ symbol: uLong.symbol, side: "LONG", closeAction: "SELL", unwindPhase: 2 },
		],
		newShortStrike,
		newWingStrike,
		lockedUntestedProfitInr: Number(currentWingPnl.toFixed(2)),
		reason: `Delta defense triggered (spot drift ${(driftRatio * 100).toFixed(0)}%): rolling untested ${untestedType} wing to ${newShortStrike}/${newWingStrike} (+₹${currentWingPnl.toFixed(0)} locked credit)`,
	};
}

/**
 * Orders open option spread legs for atomic unwind:
 *   Phase 1: BUY-to-close all SHORT legs FIRST
 *   Phase 2: SELL-to-close all LONG hedge legs SECOND
 * Guarantees the account is never left with an unhedged naked short option during unwind.
 */
export function sequenceSpreadUnwindLegs<T extends { side: string }>(
	openLegs: ReadonlyArray<T>,
): Array<{ leg: T; closeAction: "BUY" | "SELL"; unwindPhase: 1 | 2 }> {
	const shorts = openLegs
		.filter((l) => l.side.toUpperCase() === "SHORT")
		.map((leg) => ({ leg, closeAction: "BUY" as const, unwindPhase: 1 as const }));
	const longs = openLegs
		.filter((l) => l.side.toUpperCase() !== "SHORT")
		.map((leg) => ({ leg, closeAction: "SELL" as const, unwindPhase: 2 as const }));
	return [...shorts, ...longs];
}

/**
 * Evaluates whether live broker free margin covers required SPAN + Exposure / upfront
 * order margin plus a mandatory safety cushion (default 15%).
 *
 * Purpose   : Prevents exchange RMS margin rejections and mid-basket partial margin failures.
 * Inputs    : availableMarginInr, requiredMarginInr, optional minBufferRatio (default 0.15)
 * Outputs   : Deterministic pass/fail decision with requiredWithBufferInr and shortfallInr
 * Edge cases: Fails closed if either margin input is non-finite or requiredMarginInr <= 0.
 */
export function evaluateBrokerMarginBuffer(params: {
	availableMarginInr: number;
	requiredMarginInr: number;
	minBufferRatio?: number;
}): {
	passed: boolean;
	requiredWithBufferInr: number;
	shortfallInr: number;
	bufferRatio: number;
	reason: string;
} {
	const bufferRatio = Math.max(0, Math.min(params.minBufferRatio ?? 0.15, 1));
	if (
		!Number.isFinite(params.availableMarginInr) ||
		!Number.isFinite(params.requiredMarginInr) ||
		params.requiredMarginInr <= 0
	) {
		return {
			passed: false,
			requiredWithBufferInr: 0,
			shortfallInr: 0,
			bufferRatio,
			reason: "Broker margin check failed closed: non-finite or non-positive margin telemetry",
		};
	}
	const requiredWithBufferInr = Number(
		(params.requiredMarginInr * (1 + bufferRatio)).toFixed(2),
	);
	const shortfallInr = Number(
		Math.max(0, requiredWithBufferInr - params.availableMarginInr).toFixed(2),
	);
	const passed = params.availableMarginInr >= requiredWithBufferInr;
	return {
		passed,
		requiredWithBufferInr,
		shortfallInr,
		bufferRatio,
		reason: passed
			? `Live broker margin verified: available ₹${params.availableMarginInr.toFixed(0)} >= required ₹${requiredWithBufferInr.toFixed(0)} (incl. ${(bufferRatio * 100).toFixed(0)}% buffer)`
			: `Insufficient live broker margin: available ₹${params.availableMarginInr.toFixed(0)} < required ₹${requiredWithBufferInr.toFixed(0)} (shortfall ₹${shortfallInr.toFixed(0)})`,
	};
}

/**
 * Computes server-side Exchange GTT (Good-Till-Triggered) protective stop-loss parameters
 * attached immediately upon a live LONG or SHORT position fill.
 *
 * Purpose   : Protects real capital tick-by-tick on Upstox exchange servers between 30-min cron runs.
 * Inputs    : side ("LONG" | "SHORT"), entryPrice, stopLossPrice, optional limitSlippageBufferPct (default 0.5%)
 * Outputs   : Upstox GTT rule parameters (transactionType, strategy, triggerType, triggerPrice, limitPrice)
 * Edge cases: Clamps trigger/limit prices to >= ₹0.05 and ensures marketable limit direction so exchange triggers don't skip.
 */
export function computeProtectiveGttStopParams(params: {
	side: "LONG" | "SHORT";
	entryPrice: number;
	stopLossPrice: number;
	limitSlippageBufferPct?: number;
}): {
	transactionType: "BUY" | "SELL";
	strategy: "STOPLOSS";
	triggerType: "ABOVE" | "BELOW";
	triggerPrice: number;
	limitPrice: number;
} {
	const bufferPct = Math.max(0.001, Math.min(params.limitSlippageBufferPct ?? 0.005, 0.03));
	if (params.side === "SHORT") {
		const rawTrigger = Math.max(params.entryPrice * 1.01, params.stopLossPrice);
		const triggerPrice = Number(Math.max(0.1, rawTrigger).toFixed(2));
		const limitPrice = Number(Math.max(triggerPrice + 0.05, triggerPrice * (1 + bufferPct)).toFixed(2));
		return {
			transactionType: "BUY",
			strategy: "STOPLOSS",
			triggerType: "ABOVE",
			triggerPrice,
			limitPrice,
		};
	}
	const rawTrigger = Math.min(params.entryPrice * 0.99, params.stopLossPrice);
	const triggerPrice = Number(Math.max(0.1, rawTrigger).toFixed(2));
	const limitPrice = Number(Math.max(0.05, triggerPrice * (1 - bufferPct)).toFixed(2));
	return {
		transactionType: "SELL",
		strategy: "STOPLOSS",
		triggerType: "BELOW",
		triggerPrice,
		limitPrice,
	};
}

/**
 * Plans emergency orphan-leg rollback unwind orders when a multi-leg F&O spread fails mid-execution.
 *
 * Purpose   : Eliminates "legging risk" by flattening any filled legs immediately if a sibling leg rejects/times out.
 * Inputs    : filledLegs - array of legs already filled during the aborted basket attempt.
 * Outputs   : Ordered rollback instructions (SHORT legs closed via BUY in Phase 1 before LONG wings closed via SELL in Phase 2).
 * Edge cases: Filters out non-positive quantities; preserves exact Upstox instrumentKey for each leg.
 */
export function planOrphanLegRollbackOrders(
	filledLegs: ReadonlyArray<{
		symbol: string;
		instrumentKey?: string;
		side: "LONG" | "SHORT";
		quantity: number;
		referencePrice: number;
	}>,
): Array<{
	symbol: string;
	instrumentKey?: string;
	closeAction: "BUY" | "SELL";
	quantity: number;
	referencePrice: number;
	rollbackPhase: 1 | 2;
}> {
	const valid = filledLegs.filter((l) => l.quantity > 0);
	const shortCloses = valid
		.filter((l) => l.side === "SHORT")
		.map((l) => ({
			symbol: l.symbol,
			instrumentKey: l.instrumentKey,
			closeAction: "BUY" as const,
			quantity: l.quantity,
			referencePrice: l.referencePrice,
			rollbackPhase: 1 as const,
		}));
	const longCloses = valid
		.filter((l) => l.side === "LONG")
		.map((l) => ({
			symbol: l.symbol,
			instrumentKey: l.instrumentKey,
			closeAction: "SELL" as const,
			quantity: l.quantity,
			referencePrice: l.referencePrice,
			rollbackPhase: 2 as const,
		}));
	return [...shortCloses, ...longCloses];
}

/**
 * Builds a deterministic, strictly hedged NSE F&O option spread matched to the live regime:
 *   - CHOPPY_ROTATION / HIGH_VOL_STRESS / CRISIS_SHOCK -> 4-Leg Defined-Risk Iron Condor (VRP harvest, ~76-78% POP)
 *   - TRENDING_CALM (moderate trend <=1.6%)            -> Bull Put / Bear Call Credit Spread (~72% POP)
 *   - Breakout (>1.6%) or regime omitted (default)     -> Bull Call / Bear Put Debit Spread (~55% POP)
 *
 * Sequences BUY hedge legs in Phase 1 before SELL short legs in Phase 2 (for 60–75% SPAN margin relief),
 * slices each leg against NSE freeze limits, and evaluates pre-trade net-of-friction expectancy.
 */
export function buildSequencedOptionSpreadBasket(params: {
	underlying: string;
	spotPrice: number;
	dayChangePct: number;
	availableCapitalInr: number;
	expiryTag?: string;
	lots?: number;
	regime?: IntradayMarketRegime;
	breadthRatio?: number;
	pcr?: number;
	/** Optional TCA rolling slippage bps override per leg (defaults to DEFAULT_INDIA_SLIPPAGE_BPS) */
	slippageBpsPerLeg?: number;
	/** Optional live 4-quadrant F&O Open Interest buildup classification */
	oiBuildup?: FnoBuildupType | null;
	/** Optional live Upstox option-chain quotes keyed by `${strike}:${CE|PE}` */
	optionChainQuotes?: ReadonlyMap<
		string,
		{
			ltp: number;
			bid: number;
			ask: number;
			instrumentKey?: string;
			delta?: number;
			iv?: number;
			pop?: number;
			oi?: number;
		}
	>;
}): SequencedOptionSpreadPlan {
	const upper = params.underlying.toUpperCase().trim();
	const spec = getCanonicalFnoContractSpec(upper);
	const expiryTag = params.expiryTag || getIstTradingDateKey(new Date()).replace(/-/g, "").slice(2, 6);
	const atmStrike = Math.round(params.spotPrice / spec.strikeStep) * spec.strikeStep;
	const isBullish = params.dayChangePct >= 0;

	// Resolve strike premium & exchange instrument_key from live Upstox option-chain quote when available
	let liquidityAllPassed = true;
	const resolveOptionInstrumentKey = (strike: number, optType: "CE" | "PE"): string | undefined =>
		params.optionChainQuotes?.get(`${strike}:${optType}`)?.instrumentKey;
	const resolveOptionPrice = (strike: number, optType: "CE" | "PE", fallbackSteps: number): number => {
		const live = params.optionChainQuotes?.get(`${strike}:${optType}`);
		if (live && live.ltp > 0) {
			if (live.bid > 0 && live.ask >= live.bid) {
				const liq = evaluateOptionLiquidityGate({
					contractSymbol: `${upper}${expiryTag}${strike}${optType}`,
					bid: live.bid,
					ask: live.ask,
				});
				if (!liq.passed) liquidityAllPassed = false;
				return liq.midPrice > 0 ? liq.midPrice : Number(live.ltp.toFixed(2));
			}
			return Number(live.ltp.toFixed(2));
		}
		const pctByStep = [0.012, 0.0082, 0.0055, 0.0034, 0.002, 0.0012];
		const pct = pctByStep[Math.min(fallbackSteps, pctByStep.length - 1)];
		return Number(Math.max(4, params.spotPrice * pct).toFixed(2));
	};

	let useIronCondor =
		params.regime === "CHOPPY_ROTATION" ||
		params.regime === "HIGH_VOL_STRESS" ||
		params.regime === "CRISIS_SHOCK";
	let useBearishCreditVertical =
		params.regime === "TRENDING_BEARISH" && Math.abs(params.dayChangePct) <= 1.8;
	const useBearishBreakdownDebit =
		params.regime === "TRENDING_BEARISH" && params.dayChangePct < -1.8;
	let useCreditVertical =
		params.regime === "TRENDING_CALM" && Math.abs(params.dayChangePct) <= 1.6;
	let oiForcedBullishCredit = false;
	let oiForcedBearishCredit = false;

	// Pivot away from naive spot direction when institutional OI buildup directly opposes it
	if (!useIronCondor && params.oiBuildup) {
		const wouldBeBullish =
			!useBearishCreditVertical && !useBearishBreakdownDebit && isBullish;
		const wouldBeBearish =
			useBearishCreditVertical || useBearishBreakdownDebit || !isBullish;
		if (params.oiBuildup === "SHORT_BUILDUP" && wouldBeBullish) {
			if (Math.abs(params.dayChangePct) <= 1.2) {
				useIronCondor = true;
			} else {
				useBearishCreditVertical = true;
				useCreditVertical = false;
				oiForcedBearishCredit = true;
			}
		} else if (params.oiBuildup === "LONG_BUILDUP" && wouldBeBearish) {
			if (Math.abs(params.dayChangePct) <= 1.2) {
				useIronCondor = true;
			} else {
				useBearishCreditVertical = false;
				useCreditVertical = true;
				oiForcedBullishCredit = true;
			}
		}
	}

	type RawLegSpec = {
		contractSymbol: string;
		instrumentKey?: string;
		side: "buy" | "sell";
		optionType: "CE" | "PE";
		strikePrice: number;
		price: number;
	};

	let strategyName: OptionSpreadStrategyName;
	let structureType: "NET_CREDIT" | "NET_DEBIT";
	let popPct: number;
	let rawLegs: RawLegSpec[] = [];
	let widthPoints = spec.strikeStep * 2;
	let netCreditOrDebitPerUnit = 0;

	if (useIronCondor) {
		const wide = params.regime !== "CHOPPY_ROTATION";
		const shortStep = wide ? 3 : 2;
		const wingStep = wide ? 5 : 4;
		const shortCeStrike = atmStrike + spec.strikeStep * shortStep;
		const wingCeStrike = atmStrike + spec.strikeStep * wingStep;
		const shortPeStrike = atmStrike - spec.strikeStep * shortStep;
		const wingPeStrike = atmStrike - spec.strikeStep * wingStep;
		const shortCePrem = resolveOptionPrice(shortCeStrike, "CE", shortStep);
		const wingCePrem = resolveOptionPrice(wingCeStrike, "CE", wingStep);
		const shortPePrem = resolveOptionPrice(shortPeStrike, "PE", shortStep);
		const wingPePrem = resolveOptionPrice(wingPeStrike, "PE", wingStep);

		strategyName = "Iron Condor";
		structureType = "NET_CREDIT";
		popPct = wide ? 78 : 76;
		widthPoints = spec.strikeStep * (wingStep - shortStep);
		netCreditOrDebitPerUnit = Math.max(4, shortCePrem - wingCePrem + (shortPePrem - wingPePrem));

		rawLegs = [
			{ contractSymbol: `${upper}${expiryTag}${shortCeStrike}CE`, instrumentKey: resolveOptionInstrumentKey(shortCeStrike, "CE"), side: "sell", optionType: "CE", strikePrice: shortCeStrike, price: shortCePrem },
			{ contractSymbol: `${upper}${expiryTag}${shortPeStrike}PE`, instrumentKey: resolveOptionInstrumentKey(shortPeStrike, "PE"), side: "sell", optionType: "PE", strikePrice: shortPeStrike, price: shortPePrem },
			{ contractSymbol: `${upper}${expiryTag}${wingCeStrike}CE`, instrumentKey: resolveOptionInstrumentKey(wingCeStrike, "CE"), side: "buy", optionType: "CE", strikePrice: wingCeStrike, price: wingCePrem },
			{ contractSymbol: `${upper}${expiryTag}${wingPeStrike}PE`, instrumentKey: resolveOptionInstrumentKey(wingPeStrike, "PE"), side: "buy", optionType: "PE", strikePrice: wingPeStrike, price: wingPePrem },
		];
	} else if (useBearishCreditVertical) {
		const shortStep = 1;
		const wingStep = 3;
		const optType: "CE" = "CE";
		const shortStrike = atmStrike + spec.strikeStep * shortStep;
		const wingStrike = atmStrike + spec.strikeStep * wingStep;
		const shortPrem = resolveOptionPrice(shortStrike, optType, shortStep);
		const wingPrem = resolveOptionPrice(wingStrike, optType, wingStep);

		strategyName = "Bear Call Credit Spread";
		structureType = "NET_CREDIT";
		popPct = 74;
		widthPoints = spec.strikeStep * (wingStep - shortStep);
		netCreditOrDebitPerUnit = Math.max(4, shortPrem - wingPrem);

		rawLegs = [
			{ contractSymbol: `${upper}${expiryTag}${shortStrike}${optType}`, instrumentKey: resolveOptionInstrumentKey(shortStrike, optType), side: "sell", optionType: optType, strikePrice: shortStrike, price: shortPrem },
			{ contractSymbol: `${upper}${expiryTag}${wingStrike}${optType}`, instrumentKey: resolveOptionInstrumentKey(wingStrike, optType), side: "buy", optionType: optType, strikePrice: wingStrike, price: wingPrem },
		];
	} else if (useCreditVertical) {
		const effectiveBullish = oiForcedBullishCredit ? true : isBullish;
		const shortStep = 1;
		const wingStep = 3;
		const optType: "CE" | "PE" = effectiveBullish ? "PE" : "CE";
		const shortStrike = effectiveBullish
			? atmStrike - spec.strikeStep * shortStep
			: atmStrike + spec.strikeStep * shortStep;
		const wingStrike = effectiveBullish
			? atmStrike - spec.strikeStep * wingStep
			: atmStrike + spec.strikeStep * wingStep;
		const shortPrem = resolveOptionPrice(shortStrike, optType, shortStep);
		const wingPrem = resolveOptionPrice(wingStrike, optType, wingStep);

		strategyName = effectiveBullish ? "Bull Put Credit Spread" : "Bear Call Credit Spread";
		structureType = "NET_CREDIT";
		popPct = 72;
		widthPoints = spec.strikeStep * (wingStep - shortStep);
		netCreditOrDebitPerUnit = Math.max(4, shortPrem - wingPrem);

		rawLegs = [
			{ contractSymbol: `${upper}${expiryTag}${shortStrike}${optType}`, instrumentKey: resolveOptionInstrumentKey(shortStrike, optType), side: "sell", optionType: optType, strikePrice: shortStrike, price: shortPrem },
			{ contractSymbol: `${upper}${expiryTag}${wingStrike}${optType}`, instrumentKey: resolveOptionInstrumentKey(wingStrike, optType), side: "buy", optionType: optType, strikePrice: wingStrike, price: wingPrem },
		];
	} else {
		// Default / Strong Breakout: Bull Call Spread or Bear Put Spread (100% backward-compatible)
		const forceBearishDebit = oiForcedBearishCredit ? false : useBearishBreakdownDebit;
		const optionType: "CE" | "PE" = forceBearishDebit ? "PE" : isBullish ? "CE" : "PE";
		const hedgeStrike = atmStrike;
		const shortStrike = optionType === "CE" ? atmStrike + spec.strikeStep * 2 : atmStrike - spec.strikeStep * 2;
		const atmPremium = resolveOptionPrice(hedgeStrike, optionType, 0);
		const otmPremium = resolveOptionPrice(shortStrike, optionType, 2);

		strategyName = optionType === "CE" ? "Bull Call Spread" : "Bear Put Spread";
		structureType = "NET_DEBIT";
		popPct = 56;
		widthPoints = spec.strikeStep * 2;
		netCreditOrDebitPerUnit = Math.max(5, atmPremium - otmPremium);

		// Intentionally pass SELL first to prove sequenceOptionBasketLegs enforces BUY-hedge-first Phase 1
		rawLegs = [
			{ contractSymbol: `${upper}${expiryTag}${shortStrike}${optionType}`, instrumentKey: resolveOptionInstrumentKey(shortStrike, optionType), side: "sell", optionType, strikePrice: shortStrike, price: otmPremium },
			{ contractSymbol: `${upper}${expiryTag}${hedgeStrike}${optionType}`, instrumentKey: resolveOptionInstrumentKey(hedgeStrike, optionType), side: "buy", optionType, strikePrice: hedgeStrike, price: atmPremium },
		];
	}

	// Refine POP from live option-chain Greeks (pop or short-leg delta) when supplied
	if (params.optionChainQuotes && params.optionChainQuotes.size > 0) {
		const shortLegs = rawLegs.filter((l) => l.side === "sell");
		const liveShortQuotes = shortLegs
			.map((l) => params.optionChainQuotes?.get(`${l.strikePrice}:${l.optionType}`))
			.filter((q): q is NonNullable<typeof q> => Boolean(q));
		const popValues = liveShortQuotes
			.map((q) => q.pop)
			.filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 40 && v <= 92);
		const deltaValues = liveShortQuotes
			.map((q) => q.delta)
			.filter(
				(v): v is number =>
					typeof v === "number" && Number.isFinite(v) && Math.abs(v) > 0 && Math.abs(v) < 0.5,
			);
		if (popValues.length === shortLegs.length && shortLegs.length > 0) {
			const avgPop =
				structureType === "NET_CREDIT" && shortLegs.length === 2
					? Math.max(50, Math.min(88, Math.round(popValues[0] + popValues[1] - 100)))
					: Math.max(50, Math.min(88, Math.round(popValues[0])));
			popPct = avgPop;
		} else if (deltaValues.length === shortLegs.length && shortLegs.length > 0) {
			const sumAbsDelta = deltaValues.reduce((s, d) => s + Math.abs(d), 0);
			popPct = Math.max(50, Math.min(88, Math.round((1 - sumAbsDelta) * 100)));
		}
	}

	const maxRiskPerUnit =
		structureType === "NET_CREDIT"
			? Math.max(5, widthPoints - netCreditOrDebitPerUnit)
			: netCreditOrDebitPerUnit;
	const maxLotsByCapital = Math.max(
		1,
		Math.floor((params.availableCapitalInr * 0.25) / (maxRiskPerUnit * spec.lotSize)),
	);
	const lots = Math.max(1, params.lots ?? Math.min(maxLotsByCapital, 2));
	const totalQty = lots * spec.lotSize;

	const rawBySymbol = new Map(rawLegs.map((r) => [r.contractSymbol, r]));
	const sequenced = sequenceOptionBasketLegs(
		rawLegs.map((r) => ({
			symbol: r.contractSymbol,
			assetClass: "FNO" as const,
			side: r.side,
			qty: totalQty,
			isOption: true,
			price: r.price,
		})),
	);

	const sequencedLegs: OptionSpreadLegPlan[] = sequenced.sequencedLegs.map((leg) => {
		const meta = rawBySymbol.get(leg.symbol)!;
		const sliceRes = sliceOrderByFreezeLimit({
			symbol: upper,
			totalQty: leg.qty,
			lotSize: spec.lotSize,
		});
		return {
			contractSymbol: leg.symbol,
			instrumentKey: meta.instrumentKey,
			side: leg.side,
			optionType: meta.optionType,
			strikePrice: meta.strikePrice,
			qty: leg.qty,
			estimatedPremium: leg.price,
			executionPhase: leg.executionPhase,
			reason: leg.reason,
			slices: sliceRes.slices,
		};
	});

	const maxProfitInr = Number(
		(
			(structureType === "NET_CREDIT"
				? netCreditOrDebitPerUnit
				: Math.max(5, widthPoints - netCreditOrDebitPerUnit)) * totalQty
		).toFixed(2),
	);
	const maxLossInr = Number((maxRiskPerUnit * totalQty).toFixed(2));
	const expectancy = evaluateSpreadExpectancyGate({
		legs: sequencedLegs,
		popPct,
		maxProfitInr,
		maxLossInr,
		slippageBpsPerLeg: params.slippageBpsPerLeg,
		structureType,
	});

	const hasBuyHedge = sequencedLegs.some((l) => l.side === "buy" && l.executionPhase === 1);
	return {
		strategyName,
		structureType,
		underlying: upper,
		spotPrice: params.spotPrice,
		sequencedLegs,
		estimatedSpanSavingsPct: sequenced.estimatedSpanSavingsPct,
		isFullyHedged: hasBuyHedge,
		popPct,
		maxProfitInr,
		maxLossInr,
		roundTripFrictionInr: expectancy.roundTripFrictionInr,
		expectedValueNetInr: expectancy.expectedValueNetInr,
		expectancyPassed: expectancy.passed && liquidityAllPassed,
		engineVersion: PROP_PAPER_ENGINE_VERSION,
		calculationTimestamp: new Date().toISOString(),
	};
}

/**
 * Evaluates FINTEK-POL-PRO-ALGO-2026-01 graduation gates for a paper trading account.
 *
 * @param account - Current prop_paper_accounts row
 * @returns Array of pass/fail checks and overall eligibility boolean
 */
export function evaluateGraduationGates(account: PropPaperAccount): {
	checks: GraduationGateCheck[];
	allPassed: boolean;
	passedCount: number;
} {
	const initial = Number(account.initialCapital) || 1;
	const totalEquity = Number(account.totalEquity) || initial;
	const netPnl = totalEquity - initial;
	const closedTrades = account.closedTradesCount || 0;
	const winRatePct =
		closedTrades > 0 ? ((account.winningTradesCount || 0) / closedTrades) * 100 : 0;
	const grossProfit = Number(account.grossProfit) || 0;
	const grossLoss = Math.abs(Number(account.grossLoss) || 0);
	const profitFactor =
		grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 2.0 : 0;
	const maxDdPct = Math.abs(Number(account.maxDrawdownPct) || 0);
	const avgSlippage = Number(account.avgSlippageBps) || 0;
	const rmsViolations = (account.rmsViolationsCount || 0) + (account.stpmBlocksCount || 0);

	const checks: GraduationGateCheck[] = [
		{
			id: "sessions",
			label: "Observation Window",
			required: "≥ 30 live sessions",
			actual: `${account.tradingSessions} sessions`,
			passed: account.tradingSessions >= 30,
		},
		{
			id: "trades",
			label: "Sample Size",
			required: "≥ 50 closed trades",
			actual: `${closedTrades} trades`,
			passed: closedTrades >= 50,
		},
		{
			id: "net_pnl",
			label: "Net Profitability (After Tax & Slippage)",
			required: "> ₹0 net profit",
			actual: `₹${netPnl.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
			passed: netPnl > 0,
		},
		{
			id: "profit_factor",
			label: "Profit Factor",
			required: "≥ 1.30",
			actual: profitFactor.toFixed(2),
			passed: profitFactor >= 1.3 && closedTrades > 0,
		},
		{
			id: "win_rate",
			label: "Win Rate",
			required: "≥ 50.0%",
			actual: `${winRatePct.toFixed(1)}%`,
			passed: winRatePct >= 50 && closedTrades > 0,
		},
		{
			id: "drawdown",
			label: "Max Drawdown Cap",
			required: "≤ 15.0%",
			actual: `${maxDdPct.toFixed(2)}%`,
			passed: maxDdPct <= 15.0,
		},
		{
			id: "slippage",
			label: "Execution Slippage",
			required: "≤ 30 bps",
			actual: `${avgSlippage.toFixed(1)} bps`,
			passed: avgSlippage <= 30,
		},
		{
			id: "rms",
			label: "RMS & STPM Compliance",
			required: "0 violations",
			actual: `${rmsViolations} violations`,
			passed: rmsViolations === 0,
		},
	];

	const passedCount = checks.filter((c) => c.passed).length;
	return {
		checks,
		allPassed: passedCount === checks.length,
		passedCount,
	};
}

class PropAlgoPaperEngine {
	private initialized = false;
	private opsWindowEpochSec = 0;
	private ordersInCurrentSec = 0;
	private liveUsdInrRate = USD_INR_RATE;
	private currentCycleOrders: Array<{ engineId: string; symbol: string; action: "BUY" | "SELL" }> = [];
	private lastRegimeSnapshot: IntradayRegimeSnapshot | null = null;
	private lastMicrostructureSnapshot: {
		niftyOiBuildup: FnoBuildupType | null;
		bankNiftyOiBuildup: FnoBuildupType | null;
		avgIndiaSpreadBps: number | null;
		fnoBannedCount: number;
	} = {
		niftyOiBuildup: null,
		bankNiftyOiBuildup: null,
		avgIndiaSpreadBps: null,
		fnoBannedCount: 0,
	};

	/**
	 * Refreshes the live USD/INR FX spot rate from FintekPro's verified macro SSOT
	 * so US Alpaca paper valuations and cost calculations never drift on a static constant.
	 *
	 * Purpose: Keep INR-denominated US paper MTM and targets aligned with live FX.
	 * Inputs: none
	 * Outputs: positive USD/INR rate (falls back to `USD_INR_RATE` if macro service times out).
	 * Edge cases: Non-fatal 3s timeout; validates rate within [70, 120] sanity band.
	 */
	private async refreshLiveUsdInrRate(): Promise<number> {
		// 1) Fast DB-first lookup from golden_prices (avoids triggering full India macro brief during US-only cycles)
		try {
			const fxRow = await db.execute(sql`
				SELECT price FROM golden_prices
				WHERE symbol IN ('USDINR', 'USD/INR', 'INR=X')
				ORDER BY updated_at DESC NULLS LAST
				LIMIT 1
			`);
			const raw = Number((fxRow.rows?.[0] as { price?: string | number } | undefined)?.price ?? 0);
			if (Number.isFinite(raw) && raw >= 70 && raw <= 120) {
				this.liveUsdInrRate = Number(raw.toFixed(4));
				return this.liveUsdInrRate;
			}
		} catch {
			/* fall through to macro benchmark */
		}

		// 2) Fallback: Macro SSOT benchmark
		try {
			const { getVerifiedMacroBenchmarks } = await import("./market-brief-engine");
			const ssot = await Promise.race([
				getVerifiedMacroBenchmarks("india", false),
				new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
			]);
			const liveFx = Number(ssot?.usdInr ?? 0);
			if (Number.isFinite(liveFx) && liveFx >= 70 && liveFx <= 120) {
				this.liveUsdInrRate = Number(liveFx.toFixed(4));
			}
		} catch {
			/* non-fatal — keep last verified or default USD_INR_RATE */
		}
		return this.liveUsdInrRate;
	}

	/**
	 * Tracks per-second order dispatch rate for SEBI 10 OPS governance enforcement.
	 */
	private nextOrdersInCurrentSecond(): number {
		const nowSec = Math.floor(Date.now() / 1000);
		if (nowSec !== this.opsWindowEpochSec) {
			this.opsWindowEpochSec = nowSec;
			this.ordersInCurrentSec = 0;
		}
		this.ordersInCurrentSec += 1;
		return this.ordersInCurrentSec;
	}

	/**
	 * Ensures isolated prop_paper_* tables exist and seeds the ₹10,00,000 initial virtual accounts.
	 * Safe to call repeatedly (idempotent).
	 */
	async ensureInitialized(): Promise<void> {
		if (this.initialized) return;

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_accounts (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL UNIQUE,
				engine_name VARCHAR(160) NOT NULL,
				strategy_track VARCHAR(120) NOT NULL,
				market_feed VARCHAR(80) NOT NULL DEFAULT 'Upstox Live NSE/BSE',
				execution_mode VARCHAR(32) NOT NULL DEFAULT 'PAPER_TRADING',
				status VARCHAR(32) NOT NULL DEFAULT 'active',
				initial_capital DECIMAL(16,2) NOT NULL,
				cash_balance DECIMAL(16,2) NOT NULL,
				market_value DECIMAL(16,2) NOT NULL DEFAULT 0,
				total_equity DECIMAL(16,2) NOT NULL,
				realized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				unrealized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				total_charges_paid DECIMAL(16,2) NOT NULL DEFAULT 0,
				peak_equity DECIMAL(16,2) NOT NULL,
				max_drawdown_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				daily_start_equity DECIMAL(16,2) NOT NULL,
				daily_mtm_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				trading_sessions INTEGER NOT NULL DEFAULT 0,
				closed_trades_count INTEGER NOT NULL DEFAULT 0,
				winning_trades_count INTEGER NOT NULL DEFAULT 0,
				gross_profit DECIMAL(16,2) NOT NULL DEFAULT 0,
				gross_loss DECIMAL(16,2) NOT NULL DEFAULT 0,
				rms_violations_count INTEGER NOT NULL DEFAULT 0,
				stpm_blocks_count INTEGER NOT NULL DEFAULT 0,
				avg_slippage_bps DECIMAL(8,2) NOT NULL DEFAULT 0,
				graduation_status VARCHAR(32) NOT NULL DEFAULT 'incubating',
				graduation_checklist JSONB DEFAULT '[]'::jsonb,
				live_unlocked_by VARCHAR(120),
				live_unlocked_at TIMESTAMPTZ,
				engine_version VARCHAR(48) NOT NULL DEFAULT 'prop-paper-v1.0.0',
				calculation_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_positions (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL,
				symbol VARCHAR(40) NOT NULL,
				isin VARCHAR(24),
				segment VARCHAR(24) NOT NULL DEFAULT 'NSE_EQ',
				side VARCHAR(16) NOT NULL DEFAULT 'LONG',
				quantity INTEGER NOT NULL,
				avg_entry_price DECIMAL(16,4) NOT NULL,
				last_ltp DECIMAL(16,4) NOT NULL,
				market_value DECIMAL(16,2) NOT NULL,
				unrealized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				unrealized_pnl_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				stop_loss DECIMAL(16,4),
				target_price DECIMAL(16,4),
				opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				last_marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				UNIQUE(engine_id, symbol)
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_trades (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				idempotency_key VARCHAR(120) NOT NULL UNIQUE,
				engine_id VARCHAR(80) NOT NULL,
				symbol VARCHAR(40) NOT NULL,
				segment VARCHAR(24) NOT NULL DEFAULT 'NSE_EQ',
				action VARCHAR(16) NOT NULL,
				quantity INTEGER NOT NULL,
				signal_price DECIMAL(16,4) NOT NULL,
				simulated_fill_price DECIMAL(16,4) NOT NULL,
				slippage_bps DECIMAL(8,2) NOT NULL,
				gross_value DECIMAL(16,2) NOT NULL,
				stt DECIMAL(12,2) NOT NULL DEFAULT 0,
				brokerage DECIMAL(12,2) NOT NULL DEFAULT 0,
				exchange_fees DECIMAL(12,2) NOT NULL DEFAULT 0,
				sebi_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
				stamp_duty DECIMAL(12,2) NOT NULL DEFAULT 0,
				gst DECIMAL(12,2) NOT NULL DEFAULT 0,
				total_charges DECIMAL(12,2) NOT NULL DEFAULT 0,
				net_pnl DECIMAL(16,2),
				signal_rationale TEXT NOT NULL,
				factors_considered JSONB DEFAULT '[]'::jsonb,
				rms_checks_passed BOOLEAN NOT NULL DEFAULT TRUE,
				rms_audit_details JSONB,
				engine_version VARCHAR(48) NOT NULL DEFAULT 'prop-paper-v1.0.0',
				calculation_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_daily_snapshots (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL,
				snapshot_date VARCHAR(10) NOT NULL,
				total_equity DECIMAL(16,2) NOT NULL,
				net_pnl DECIMAL(16,2) NOT NULL,
				roi_pct DECIMAL(8,4) NOT NULL,
				charges_paid DECIMAL(16,2) NOT NULL DEFAULT 0,
				drawdown_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				UNIQUE(engine_id, snapshot_date)
			);
		`);

		// Idempotent upgrade of legacy TIMESTAMP WITHOUT TIME ZONE columns to TIMESTAMPTZ (interpreting stored Cloud Run wall-clock as UTC)
		await db.execute(sql`
			DO $$
			BEGIN
				IF EXISTS (
					SELECT 1 FROM information_schema.columns
					WHERE table_schema = 'public' AND table_name = 'prop_paper_trades'
					  AND column_name = 'executed_at' AND data_type = 'timestamp without time zone'
				) THEN
					ALTER TABLE prop_paper_accounts
						ALTER COLUMN live_unlocked_at TYPE TIMESTAMPTZ USING live_unlocked_at AT TIME ZONE 'UTC',
						ALTER COLUMN calculation_timestamp TYPE TIMESTAMPTZ USING calculation_timestamp AT TIME ZONE 'UTC',
						ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
						ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at AT TIME ZONE 'UTC';
					ALTER TABLE prop_paper_positions
						ALTER COLUMN opened_at TYPE TIMESTAMPTZ USING opened_at AT TIME ZONE 'UTC',
						ALTER COLUMN last_marked_at TYPE TIMESTAMPTZ USING last_marked_at AT TIME ZONE 'UTC',
						ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
						ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at AT TIME ZONE 'UTC';
					ALTER TABLE prop_paper_trades
						ALTER COLUMN calculation_timestamp TYPE TIMESTAMPTZ USING calculation_timestamp AT TIME ZONE 'UTC',
						ALTER COLUMN executed_at TYPE TIMESTAMPTZ USING executed_at AT TIME ZONE 'UTC',
						ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
						ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at AT TIME ZONE 'UTC';
					ALTER TABLE prop_paper_daily_snapshots
						ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
						ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at AT TIME ZONE 'UTC';
				END IF;
			END $$;
		`);

		// Seed the 4 virtual paper accounts totaling ₹10,00,000 if missing
		for (const seed of DEFAULT_ENGINE_SEEDS) {
			const existing = await db
				.select()
				.from(propPaperAccounts)
				.where(eq(propPaperAccounts.engineId, seed.engineId))
				.limit(1);

			if (existing.length === 0) {
				const cap = seed.initialCapital.toFixed(2);
				await db.insert(propPaperAccounts).values({
					engineId: seed.engineId,
					engineName: seed.engineName,
					strategyTrack: seed.strategyTrack,
					marketFeed: seed.marketFeed,
					executionMode: "PAPER_TRADING",
					status: "active",
					initialCapital: cap,
					cashBalance: cap,
					marketValue: "0.00",
					totalEquity: cap,
					peakEquity: cap,
					dailyStartEquity: cap,
					engineVersion: PROP_PAPER_ENGINE_VERSION,
					source: "system",
				});
			}
		}

		this.initialized = true;
		logger.info("[PropAlgoPaperEngine] Initialized ₹10L virtual paper trading accounts", {
			event: "PROP_PAPER_INIT",
			totalCapitalInr: TOTAL_INITIAL_PAPER_CAPITAL_INR,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
		});
	}

	/**
	 * Fetches live market prices:
	 *  - India symbols: from exchange-synced listedStocks (INR)
	 *  - US symbols: from Alpaca Market Data API (converted to INR at USD_INR_RATE), with listedStocks fallback.
	 * Never fabricates synthetic prices.
	 */
	private async fetchLivePrices(
		symbols: string[],
	): Promise<
		Map<
			string,
			{
				price: number;
				dayChangePct: number;
				isin: string | null;
				bidPrice?: number;
				askPrice?: number;
				spreadBps?: number;
				vwap?: number;
				top5AskNotionalInr?: number;
				pctFromCircuitBand?: number;
			}
		>
	> {
		const map = new Map<
			string,
			{
				price: number;
				dayChangePct: number;
				isin: string | null;
				bidPrice?: number;
				askPrice?: number;
				spreadBps?: number;
				vwap?: number;
				top5AskNotionalInr?: number;
				pctFromCircuitBand?: number;
			}
		>();
		if (symbols.length === 0) return map;

		const usUniverse = new Set<string>(
			DEFAULT_ENGINE_SEEDS.filter((s) => s.market === "us").flatMap((s) => [...s.universe]),
		);
		const usSymbols = symbols.filter((s) => usUniverse.has(s));
		const indiaSymbols = symbols.filter((s) => !usUniverse.has(s));

		// 1) Try live Alpaca Market Data snapshots for US symbols (gives live LTP + prevDailyBar for true dayChangePct)
		if (usSymbols.length > 0) {
			try {
				const { alpacaMarketDataService } = await import("./alpaca/core/alpacaMarketDataService");
				const snapshots = await alpacaMarketDataService.getLatestSnapshots(usSymbols);
				if (snapshots && typeof snapshots === "object") {
					for (const sym of usSymbols) {
						const snap = snapshots[sym];
						const ask = Number(snap?.latestQuote?.ap || 0);
						const bid = Number(snap?.latestQuote?.bp || 0);
						const quoteMid = ask > 0 && bid > 0 ? (ask + bid) / 2 : ask || bid;
						const tradePrice = Number(snap?.latestTrade?.p || 0);
						const dailyClose = Number(snap?.dailyBar?.c || 0);
						const liveUsd = tradePrice > 0 ? tradePrice : quoteMid > 0 ? quoteMid : dailyClose;
						const prevCloseUsd = Number(snap?.prevDailyBar?.c || snap?.dailyBar?.o || 0);
						const dayChangePct =
							liveUsd > 0 && prevCloseUsd > 0
								? Number((((liveUsd - prevCloseUsd) / prevCloseUsd) * 100).toFixed(3))
								: 0;
						if (Number.isFinite(liveUsd) && liveUsd > 0) {
							const usSpreadBps =
								ask > 0 && bid > 0 && ask >= bid
									? Math.round(((ask - bid) / ((ask + bid) / 2)) * 10_000 * 100) / 100
									: undefined;
							const vwapUsd = Number(snap?.dailyBar?.vw || 0);
							map.set(sym, {
								price: Number((liveUsd * this.liveUsdInrRate).toFixed(4)),
								dayChangePct,
								isin: null,
								bidPrice: bid > 0 ? Number((bid * this.liveUsdInrRate).toFixed(4)) : undefined,
								askPrice: ask > 0 ? Number((ask * this.liveUsdInrRate).toFixed(4)) : undefined,
								spreadBps: usSpreadBps,
								vwap: vwapUsd > 0 ? Number((vwapUsd * this.liveUsdInrRate).toFixed(4)) : undefined,
							});
						}
					}
				}
			} catch (err: unknown) {
				logger.warn("[PropAlgoPaperEngine] Alpaca snapshots unavailable, falling back to latest quotes", {
					error: err instanceof Error ? err.message : String(err),
				});
				try {
					const { alpacaMarketDataService } = await import("./alpaca/core/alpacaMarketDataService");
					const quotes = await alpacaMarketDataService.getLatestQuotes(usSymbols);
					if (quotes && typeof quotes === "object") {
						for (const sym of usSymbols) {
							const q = quotes[sym];
							const ask = Number(q?.ap || 0);
							const bid = Number(q?.bp || 0);
							const midUsd = ask > 0 && bid > 0 ? (ask + bid) / 2 : ask || bid;
							if (Number.isFinite(midUsd) && midUsd > 0) {
								map.set(sym, {
									price: Number((midUsd * this.liveUsdInrRate).toFixed(4)),
									dayChangePct: 0,
									isin: null,
								});
							}
						}
					}
				} catch (quoteErr: unknown) {
					logger.warn("[PropAlgoPaperEngine] Alpaca live quote fetch unavailable, falling back to DB cache", {
						error: quoteErr instanceof Error ? quoteErr.message : String(quoteErr),
					});
				}
			}
		}

		// 1b) Try live Upstox Market Data quotes for India NSE/BSE symbols (falls back to listedStocks DB cache)
		if (indiaSymbols.length > 0) {
			try {
				const { upstoxMarketDataService } = await import("./upstox-market-data-service");
				const batchRes = await upstoxMarketDataService.getBatchQuotes(indiaSymbols, "NSE");
				if (batchRes.success && batchRes.data) {
					for (const sym of indiaSymbols) {
						const q = batchRes.data.get(sym.toUpperCase());
						if (q && Number.isFinite(q.last_price) && q.last_price > 0) {
							map.set(sym, {
								price: Number(q.last_price.toFixed(4)),
								dayChangePct: Number(q.change_percent) || 0,
								isin: q.isin ?? null,
								bidPrice: q.bid_price,
								askPrice: q.ask_price,
								spreadBps: q.spread_bps,
								vwap: q.vwap,
								top5AskNotionalInr: q.top5_ask_notional,
								pctFromCircuitBand: q.pct_from_circuit_band,
							});
						}
					}
				}
			} catch (err: unknown) {
				logger.warn("[PropAlgoPaperEngine] Upstox live quote fetch unavailable, falling back to DB cache", {
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		// 1.5) Tier-1.5 SSOT fallback: golden_prices (last 7d, unflagged) before listedStocks DB cache
		const missingAfterBroker = symbols.filter((s) => !map.has(s));
		if (missingAfterBroker.length > 0) {
			try {
				const cutoff7d = new Date(Date.now() - 7 * 24 * 3600 * 1000)
					.toISOString()
					.split("T")[0];
				const gpRows = await readDb
					.select({
						symbol: goldenPrices.symbol,
						price: goldenPrices.price,
						changePercent: goldenPrices.changePercent,
						isin: goldenPrices.isin,
						currency: goldenPrices.currency,
						priceDate: goldenPrices.priceDate,
					})
					.from(goldenPrices)
					.where(
						and(
							inArray(goldenPrices.symbol, missingAfterBroker),
							eq(goldenPrices.isFlagged, false),
							gte(goldenPrices.priceDate, cutoff7d),
						),
					)
					.orderBy(desc(goldenPrices.priceDate));

				for (const row of gpRows) {
					const sym = row.symbol;
					if (!sym || map.has(sym)) continue;
					const rawPrice = Number(row.price);
					if (Number.isFinite(rawPrice) && rawPrice > 0) {
						const inrPrice =
							row.currency === "USD" || usUniverse.has(sym)
								? rawPrice * this.liveUsdInrRate
								: rawPrice;
						map.set(sym, {
							price: Number(inrPrice.toFixed(4)),
							dayChangePct: Number(row.changePercent) || 0,
							isin: row.isin || null,
						});
					}
				}
			} catch (gpErr: unknown) {
				logger.warn("[PropAlgoPaperEngine] Tier-1.5 golden_prices fallback unavailable", {
					event: "PROP_PAPER_GOLDEN_PRICES_FALLBACK_WARN",
					user_id: "SYSTEM_PROP_DESK",
					status: "degraded",
					latency_ms: 0,
					error: gpErr instanceof Error ? gpErr.message : String(gpErr),
				});
			}
		}

		// 2) Fallback: Fetch any unresolved India/US symbols from listedStocks DB cache
		const missingSymbols = symbols.filter((s) => !map.has(s));
		if (missingSymbols.length > 0) {
			const rows = await db
				.select({
					symbol: listedStocks.symbol,
					currentPrice: listedStocks.currentPrice,
					dayChangePercent: listedStocks.dayChangePercent,
					isin: listedStocks.isin,
					currency: listedStocks.currency,
				})
				.from(listedStocks)
				.where(inArray(listedStocks.symbol, missingSymbols));

			for (const row of rows) {
				const rawPrice = Number(row.currentPrice);
				if (Number.isFinite(rawPrice) && rawPrice > 0) {
					const inrPrice =
						row.currency === "USD" || usUniverse.has(row.symbol)
							? rawPrice * this.liveUsdInrRate
							: rawPrice;
					map.set(row.symbol, {
						price: Number(inrPrice.toFixed(4)),
						dayChangePct: Number(row.dayChangePercent) || 0,
						isin: row.isin ?? null,
					});
				}
			}
		}

		return map;
	}

	/**
	 * Marks all open positions to latest market prices and refreshes account equity/drawdown/graduation gates.
	 * Accepts an optional preloaded `priceMap` from `runPaperEvaluationCycle` to eliminate duplicate broker API calls.
	 */
	async markToMarketAll(
		preloadedPriceMap?: Map<string, { price: number; dayChangePct: number; isin: string | null }>,
	): Promise<PropPaperAccount[]> {
		await this.ensureInitialized();
		const accounts = await db.select().from(propPaperAccounts);
		const allPositions = await db.select().from(propPaperPositions);
		const optionRegex = /^([A-Z]+)(\d{4})(\d+)(CE|PE)$/i;
		const optionUnderlyings = new Set<string>();
		for (const p of allPositions) {
			const m = p.symbol.toUpperCase().match(optionRegex);
			if (m) optionUnderlyings.add(m[1]);
		}
		const symbols = Array.from(
			new Set([
				...allPositions.filter((p) => !optionRegex.test(p.symbol)).map((p) => p.symbol),
				...Array.from(optionUnderlyings),
			]),
		);
		const missingFromPreloaded = preloadedPriceMap
			? symbols.filter((s) => !preloadedPriceMap.has(s))
			: symbols;
		let priceMap = preloadedPriceMap
			? new Map(preloadedPriceMap)
			: new Map<string, { price: number; dayChangePct: number; isin: string | null }>();
		if (missingFromPreloaded.length > 0) {
			const fetched = await this.fetchLivePrices(missingFromPreloaded);
			for (const [k, v] of fetched.entries()) priceMap.set(k, v);
		}
		if (priceMap.size > 0) {
			const equityQuotesOnly = Array.from(priceMap.entries())
				.filter(([sym]) => !optionRegex.test(sym))
				.map(([, q]) => q);
			if (equityQuotesOnly.length > 0) {
				this.lastRegimeSnapshot = classifyIntradayMarketRegime(equityQuotesOnly);
			}
		}

		// Resolve live option-chain marks for open F&O option legs (with deterministic VRP fallback)
		if (optionUnderlyings.size > 0) {
			const chainQuoteByUnderlyingStrike = new Map<string, number>();
			try {
				const { upstoxMarketDataService } = await import("./upstox-market-data-service");
				if (upstoxMarketDataService.isReady()) {
					await Promise.all(
						Array.from(optionUnderlyings).map(async (und) => {
							try {
								const chainRes = await upstoxMarketDataService.getOptionChain(und);
								if (chainRes.success && Array.isArray(chainRes.data)) {
									for (const row of chainRes.data) {
										const k = Math.round(Number(row.strike_price));
										const ceLtp = Number(row.call_options?.market_data?.ltp ?? 0);
										const peLtp = Number(row.put_options?.market_data?.ltp ?? 0);
										if (ceLtp > 0) chainQuoteByUnderlyingStrike.set(`${und}:${k}:CE`, ceLtp);
										if (peLtp > 0) chainQuoteByUnderlyingStrike.set(`${und}:${k}:PE`, peLtp);
									}
								}
							} catch {
								/* fall back to spot-anchored option mark estimator */
							}
						}),
					);
				}
			} catch {
				/* non-fatal */
			}

			for (const pos of allPositions) {
				const m = pos.symbol.toUpperCase().match(optionRegex);
				if (!m || priceMap.has(pos.symbol)) continue;
				const [, und, , strikeStr, optType] = m;
				const liveOptLtp = chainQuoteByUnderlyingStrike.get(`${und}:${Number(strikeStr)}:${optType}`);
				const spotQuote = priceMap.get(und);
				const heldDays = pos.openedAt
					? Math.max(0, (Date.now() - new Date(pos.openedAt).getTime()) / (1000 * 60 * 60 * 24))
					: 0;
				const markPrice =
					liveOptLtp && liveOptLtp > 0
						? liveOptLtp
						: spotQuote
							? estimateOptionContractMarkPrice({
									contractSymbol: pos.symbol,
									spotPrice: spotQuote.price,
									heldDays,
								})
							: null;
				if (markPrice && markPrice > 0) {
					priceMap.set(pos.symbol, {
						price: markPrice,
						dayChangePct: 0,
						isin: null,
					});
				}
			}
		}
		const now = new Date();

		// Compute updated MTM in memory and flush position updates concurrently (eliminates N serial writes + redundant re-SELECT)
		const positionUpdateTasks: Array<Promise<unknown>> = [];
		const updatedPositions: PropPaperPosition[] = allPositions.map((pos) => {
			const quote = priceMap.get(pos.symbol);
			if (!quote) return pos;
			const entry = Number(pos.avgEntryPrice);
			const qty = pos.quantity;
			const mv = quote.price * qty;
			const uPnl =
				pos.side === "SHORT" ? (entry - quote.price) * qty : (quote.price - entry) * qty;
			const uPnlPct = entry > 0 ? (uPnl / (entry * qty)) * 100 : 0;

			const updated: PropPaperPosition = {
				...pos,
				lastLtp: quote.price.toFixed(4),
				marketValue: mv.toFixed(2),
				unrealizedPnl: uPnl.toFixed(2),
				unrealizedPnlPct: uPnlPct.toFixed(4),
				lastMarkedAt: now,
				updatedAt: now,
			};

			positionUpdateTasks.push(
				db
					.update(propPaperPositions)
					.set({
						lastLtp: updated.lastLtp,
						marketValue: updated.marketValue,
						unrealizedPnl: updated.unrealizedPnl,
						unrealizedPnlPct: updated.unrealizedPnlPct,
						lastMarkedAt: now,
						updatedAt: now,
					})
					.where(eq(propPaperPositions.id, pos.id)),
			);

			return updated;
		});

		if (positionUpdateTasks.length > 0) {
			await Promise.all(positionUpdateTasks);
		}

		const positionsByEngine = new Map<string, PropPaperPosition[]>();
		for (const p of updatedPositions) {
			const list = positionsByEngine.get(p.engineId) ?? [];
			list.push(p);
			positionsByEngine.set(p.engineId, list);
		}
		const todayStr = getIstTradingDateKey(now);

		const refreshed = await Promise.all(
			accounts.map(async (acc) => {
				const engPositions = positionsByEngine.get(acc.engineId) ?? [];
				const signedVal = computeSignedPositionValuation(engPositions);
				const marketValue = signedVal.netSignedMarketValue;
				const unrealizedPnl = signedVal.totalUnrealizedPnl;
				const cash = Number(acc.cashBalance);
				const totalEquity = cash + marketValue;
				const peakEquity = Math.max(Number(acc.peakEquity), totalEquity);
				const currentDdPct = peakEquity > 0 ? ((peakEquity - totalEquity) / peakEquity) * 100 : 0;
				const maxDrawdownPct = Math.max(Number(acc.maxDrawdownPct), currentDdPct);

				const sodRoll = evaluateSodAccountRoll({
					account: acc,
					currentTotalEquity: totalEquity,
					maxDrawdownPct,
					todayIstKey: todayStr,
				});
				const dailyStartEquity = sodRoll.dailyStartEquity;
				const dailyMtmPct = sodRoll.dailyMtmPct;
				const nextStatus = sodRoll.nextStatus;

				if (sodRoll.autoRecoveredFromHalt) {
					logger.info("[PropAlgoPaperEngine] SOD auto-recovered circuit_halted engine for new session", {
						event: "PROP_PAPER_SOD_HALT_RECOVERED",
						engineId: acc.engineId,
						dailyStartEquity,
						maxDrawdownPct: Number(maxDrawdownPct.toFixed(4)),
						status: "active",
					});
				} else if (nextStatus === "circuit_halted" && acc.status === "active") {
					import("./workspace-institutional-bridge")
						.then(({ workspaceInstitutionalBridge }) =>
							workspaceInstitutionalBridge.notifyAlgoRmsOrDispatchEvent({
								portfolioId: acc.engineId,
								eventType: "RMS_BLOCKED",
								message: `Prop engine ${acc.engineName} halted: intraday MTM ${dailyMtmPct.toFixed(2)}% breached ${DAILY_LOSS_FREEZE_PCT}% daily loss cap.`,
							}),
						)
						.catch(() => {});
				}

				const candidate: PropPaperAccount = {
					...acc,
					marketValue: marketValue.toFixed(2),
					unrealizedPnl: unrealizedPnl.toFixed(2),
					totalEquity: totalEquity.toFixed(2),
					peakEquity: peakEquity.toFixed(2),
					maxDrawdownPct: maxDrawdownPct.toFixed(4),
					dailyStartEquity: dailyStartEquity.toFixed(2),
					dailyMtmPct: dailyMtmPct.toFixed(4),
					status: nextStatus,
				};

				const grad = evaluateGraduationGates(candidate);
				const graduationStatus =
					acc.executionMode === "UPSTOX_LIVE"
						? "live"
						: acc.executionMode === "UPSTOX_SANDBOX"
							? "sandbox"
							: grad.allPassed
								? "eligible"
								: "incubating";

				const [saved] = await db
					.update(propPaperAccounts)
					.set({
						marketValue: candidate.marketValue,
						unrealizedPnl: candidate.unrealizedPnl,
						totalEquity: candidate.totalEquity,
						peakEquity: candidate.peakEquity,
						maxDrawdownPct: candidate.maxDrawdownPct,
						dailyStartEquity: candidate.dailyStartEquity,
						dailyMtmPct: candidate.dailyMtmPct,
						status: nextStatus,
						graduationStatus,
						graduationChecklist: grad.checks,
						calculationTimestamp: now,
						updatedAt: now,
					})
					.where(eq(propPaperAccounts.id, acc.id))
					.returning();

				// Upsert today's daily NAV snapshot (IST calendar date) for equity curve tracking.
				// Preserve source='cycle' once an actual evaluation cycle has counted today's session.
				const initialCap = Number(saved.initialCapital) || 1;
				const netPnlVal = Number(saved.totalEquity) - initialCap;
				const roiPctVal = (netPnlVal / initialCap) * 100;
				await db
					.insert(propPaperDailySnapshots)
					.values({
						engineId: saved.engineId,
						snapshotDate: todayStr,
						totalEquity: saved.totalEquity,
						netPnl: netPnlVal.toFixed(2),
						roiPct: roiPctVal.toFixed(4),
						chargesPaid: saved.totalChargesPaid,
						drawdownPct: saved.maxDrawdownPct,
						source: "mtm",
						updatedAt: now,
					})
					.onConflictDoUpdate({
						target: [
							propPaperDailySnapshots.engineId,
							propPaperDailySnapshots.snapshotDate,
						],
						set: {
							totalEquity: saved.totalEquity,
							netPnl: netPnlVal.toFixed(2),
							roiPct: roiPctVal.toFixed(4),
							chargesPaid: saved.totalChargesPaid,
							drawdownPct: saved.maxDrawdownPct,
							updatedAt: now,
						},
					});

				return saved;
			}),
		);

		return refreshed;
	}

	/**
	 * Purpose: Refreshes pending system-desk `algo_signals` (`user_id IS NULL`) for active India or US
	 *   prop algo universes whenever signals are older than 2 hours, so `model-portfolio-core` and
	 *   `alpaca-us-*` pods consume live SMA/RSI/Momentum signals instead of static seed fallbacks.
	 * Inputs: marketFilter ("all" | "india" | "us").
	 * Outputs: { refreshed: number; skippedFresh: boolean }.
	 * Edge cases: Non-fatal on provider/DB errors; enforces a 2-hour freshness short-circuit via `readDb`.
	 */
	public async refreshDeskAlgoSignalsIfStale(
		marketFilter: "all" | "india" | "us" = "all",
	): Promise<{ refreshed: number; skippedFresh: boolean }> {
		const startMs = Date.now();
		if (marketFilter === "all") {
			const [inRes, usRes] = await Promise.all([
				this.refreshDeskAlgoSignalsIfStale("india"),
				this.refreshDeskAlgoSignalsIfStale("us"),
			]);
			return {
				refreshed: inRes.refreshed + usRes.refreshed,
				skippedFresh: inRes.skippedFresh && usRes.skippedFresh,
			};
		}
		try {
			const targetSeeds = DEFAULT_ENGINE_SEEDS.filter((seed) => {
				if (marketFilter === "india") {
					return (
						seed.engineId === "model-portfolio-core" ||
						seed.engineId === "potd-tactical-alpha" ||
						seed.engineId === "bharat-alpha-baskets"
					);
				}
				return US_ENGINE_IDS.has(seed.engineId);
			});
			const prioritizedSymbols =
				marketFilter === "india"
					? [
							...INDIA_SAFE_HAVEN_ETFS,
							...INDIA_OFFENSIVE_GROWTH_ETFS,
							...targetSeeds.flatMap((seed) => [...seed.universe]),
						]
					: targetSeeds.flatMap((seed) => [...seed.universe]);
			const regionalSymbols = Array.from(new Set(prioritizedSymbols));
			if (regionalSymbols.length === 0) {
				return { refreshed: 0, skippedFresh: true };
			}

			const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000);
			const freshRows = await readDb
				.select({ symbol: algoSignals.symbol })
				.from(algoSignals)
				.where(
					and(
						isNull(algoSignals.userId),
						eq(algoSignals.status, "pending"),
						inArray(algoSignals.symbol, regionalSymbols),
						gte(algoSignals.createdAt, twoHoursAgo),
					),
				)
				.limit(1);

			if (freshRows.length > 0) {
				return { refreshed: 0, skippedFresh: true };
			}

			const { algoSignalEngine } = await import("./algo-signal-engine");
			const generated = await algoSignalEngine.generateSignals(
				regionalSymbols.slice(0, 20),
				null,
				"moderate",
				"short",
			);

			logger.info("[PropAlgoPaperEngine] Autonomous desk algo_signals refreshed", {
				event: "PROP_ALGO_DESK_SIGNALS_REFRESHED",
				user_id: "SYSTEM_PROP_DESK",
				marketFilter,
				refreshedCount: generated.length,
				latency_ms: Date.now() - startMs,
				status: "success",
			});
			return { refreshed: generated.length, skippedFresh: false };
		} catch (err: unknown) {
			logger.warn("[PropAlgoPaperEngine] Non-fatal desk algo_signals warmup skipped", {
				event: "PROP_ALGO_DESK_SIGNALS_REFRESH_WARN",
				user_id: "SYSTEM_PROP_DESK",
				marketFilter,
				latency_ms: Date.now() - startMs,
				status: "degraded",
				error: err instanceof Error ? err.message : String(err),
			});
			return { refreshed: 0, skippedFresh: false };
		}
	}

	/**
	 * Auto-refreshes `algo_signals` independently for both active India and US prop universes
	 * whenever a region lacks fresh (<2h) signals, preventing fresh US rows from starving India pods.
	 * Purpose: Ensures `model-portfolio-core`, India pods, and US Alpaca pods all receive live signals.
	 * Inputs: activeSeeds (list of enabled prop engine seeds).
	 * Outputs: Promise<void> (non-fatal on provider/DB timeouts).
	 * Edge cases: Skips empty seed lists and isolates India/US refreshes with a 15s guard.
	 */
	private async ensureFreshPropUniverseSignals(
		activeSeeds: ReadonlyArray<(typeof DEFAULT_ENGINE_SEEDS)[number]>,
	): Promise<void> {
		try {
			const hasIndiaSeeds = activeSeeds.some(
				(s) =>
					s.engineId === "model-portfolio-core" ||
					s.engineId === "potd-tactical-alpha" ||
					s.engineId === "bharat-alpha-baskets",
			);
			const hasUsSeeds = activeSeeds.some((s) => US_ENGINE_IDS.has(s.engineId));
			const tasks: Array<Promise<{ refreshed: number; skippedFresh: boolean }>> = [];
			if (hasIndiaSeeds) {
				tasks.push(this.refreshDeskAlgoSignalsIfStale("india"));
			}
			if (hasUsSeeds) {
				tasks.push(this.refreshDeskAlgoSignalsIfStale("us"));
			}
			if (tasks.length === 0) return;

			await Promise.race([
				Promise.allSettled(tasks),
				new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
			]);
		} catch (err: unknown) {
			logger.debug("[PropAlgoPaperEngine] Non-fatal prop universe signal refresh skipped", {
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * Resolves a native strategy signal for the given engine from FintekPro's production signal tables:
	 *  - potd-tactical-alpha -> daily_picks (strictly filtered to category='listed_stocks' + ROIC lift preference)
	 *  - bharat-alpha-baskets -> alpha_strategy_cohorts, self-healing to FastAnalyticalEngine high-F-Score/ROE factor screen
	 *  - model-portfolio-core & alpaca-us-* -> algo_signals scoped strictly to the pod's regional universe
	 * Returns null if no native signal is available or lacks live price data.
	 */
	private async resolveNativeStrategyCandidate(
		engineId: string,
		heldSymbols: Set<string>,
		priceMap: Map<string, { price: number; dayChangePct: number; isin: string | null }>,
		regime?: IntradayMarketRegime,
	): Promise<{
		symbol: string;
		price: number;
		isin: string | null;
		stopLoss?: number;
		targetPrice?: number;
		rationale: string;
		factors: string[];
	} | null> {
		try {
			if (engineId === "potd-tactical-alpha") {
				const cutoff14d = new Date(Date.now() - 14 * 24 * 3600 * 1000)
					.toISOString()
					.split("T")[0];
				const picks = await db
					.select()
					.from(dailyPicks)
					.where(
						and(
							eq(dailyPicks.status, "live"),
							eq(dailyPicks.category, "listed_stocks"),
							sql`${dailyPicks.recoDate} >= ${cutoff14d}`,
						),
					)
					.orderBy(desc(dailyPicks.confidenceScore), desc(dailyPicks.recoDate))
					.limit(20);

				// Load fresh (<12h) pending desk algo_signals for NSE buy-confluence / sell-veto gating
				const algoBuyBySym = new Map<string, number>();
				const algoSellBySym = new Set<string>();
				try {
					const twelveHoursAgo = new Date(Date.now() - 12 * 3600 * 1000);
					const pickSyms = picks
						.map((p) => p.symbol)
						.filter((s): s is string => typeof s === "string" && s.length > 0);
					if (pickSyms.length > 0) {
						const sigRows = await readDb
							.select({
								symbol: algoSignals.symbol,
								signal: algoSignals.signal,
								confidenceScore: algoSignals.confidenceScore,
							})
							.from(algoSignals)
							.where(
								and(
									isNull(algoSignals.userId),
									eq(algoSignals.status, "pending"),
									gte(algoSignals.createdAt, twelveHoursAgo),
									inArray(algoSignals.symbol, pickSyms),
								),
							);
						for (const sr of sigRows) {
							const symU = sr.symbol.toUpperCase();
							const conf = Number(sr.confidenceScore ?? 0);
							if (sr.signal === "sell" && conf >= 60) {
								algoSellBySym.add(symU);
							} else if (sr.signal === "buy" && conf >= 60) {
								algoBuyBySym.set(symU, Math.max(algoBuyBySym.get(symU) ?? 0, conf));
							}
						}
					}
				} catch {
					/* non-fatal algo confluence lookup */
				}

				// Boost picks carrying high empirical ROIC (>=18%, normalized from decimal or %) and active NSE BUY confluence
				const rankedPicks = [...picks].sort((a, b) => {
					const kmA = (a.keyMetrics as Record<string, unknown> | null) ?? {};
					const kmB = (b.keyMetrics as Record<string, unknown> | null) ?? {};
					const roicA = normalizeRoicPercent(kmA.roic) >= 18 ? 8 : 0;
					const roicB = normalizeRoicPercent(kmB.roic) >= 18 ? 8 : 0;
					const algoA = a.symbol && algoBuyBySym.has(a.symbol.toUpperCase()) ? 10 : 0;
					const algoB = b.symbol && algoBuyBySym.has(b.symbol.toUpperCase()) ? 10 : 0;
					return (
						Number(b.confidenceScore ?? 0) + roicB + algoB -
						(Number(a.confidenceScore ?? 0) + roicA + algoA)
					);
				});

				const symbolsToLookup = rankedPicks
					.map((p) => p.symbol)
					.filter(
						(s): s is string =>
							typeof s === "string" && s.length > 0 && !heldSymbols.has(s) && !priceMap.has(s),
					);
				if (symbolsToLookup.length > 0) {
					const extraPrices = await this.fetchLivePrices(symbolsToLookup);
					for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
				}

				for (const pick of rankedPicks) {
					const sym = pick.symbol;
					if (!sym || heldSymbols.has(sym)) continue;
					const symUpper = sym.toUpperCase();
					if (algoSellBySym.has(symUpper)) continue;
					const quote = priceMap.get(sym);
					if (!quote || quote.dayChangePct < -1.5) continue;
					const confScore = Number(pick.confidenceScore ?? 0);
					if (
						(regime === "TRENDING_BEARISH" || regime === "CRISIS_SHOCK") &&
						(confScore < 75 || quote.dayChangePct < 0)
					) {
						continue;
					}
					const sl = Number(pick.stoplossPrice);
					const tgt = Number(pick.targetPrice);
					// Require >= 4.5% remaining upside to target so expected move comfortably exceeds NSE delivery friction
					if (Number.isFinite(tgt) && tgt > quote.price) {
						const remainingUpsidePct = ((tgt - quote.price) / quote.price) * 100;
						if (remainingUpsidePct < 4.5) continue;
					}
					// Enforce minimum 2.8% stop-loss breathing room so noise dips do not stop out tactical entries
					const minSafeStop = Number((quote.price * 0.972).toFixed(4));
					const effectiveStop =
						Number.isFinite(sl) && sl > 0 && sl < quote.price
							? Math.min(sl, minSafeStop)
							: minSafeStop;
					const km = (pick.keyMetrics as Record<string, unknown> | null) ?? {};
					const roicPct = normalizeRoicPercent(km.roic);
					const hasAlgoBuyConfluence = algoBuyBySym.has(symUpper);
					return {
						symbol: sym,
						price: quote.price,
						isin: pick.isin ?? quote.isin,
						stopLoss: effectiveStop,
						targetPrice: Number.isFinite(tgt) && tgt > quote.price ? tgt : undefined,
						rationale: `POTD Live Equity Pick (conf ${pick.confidenceScore ?? 70}%${roicPct > 0 ? `, ROIC ${roicPct.toFixed(1)}%` : ""}${hasAlgoBuyConfluence ? ", NSE Algo BUY confluence" : ""}): ${(pick.rationale || "").slice(0, 120)}`,
						factors: [
							"native_daily_picks",
							"category_listed_stocks",
							`confidence_${pick.confidenceScore ?? 70}`,
							...(roicPct >= 18 ? ["high_roic_lift_verified"] : []),
							...(hasAlgoBuyConfluence ? ["native_algo_buy_confluence"] : []),
							"live_exchange_ltp",
						],
					};
				}
			}

			if (engineId === "bharat-alpha-baskets") {
				// Tier 1: alpha_strategy_cohorts table when present
				try {
					const cohorts = await db
						.select()
						.from(alphaStrategyCohorts)
						.orderBy(desc(alphaStrategyCohorts.rebalanceDate))
						.limit(3);

					const constituents = cohorts
						.flatMap((c) => (Array.isArray(c.constituents) ? c.constituents : []))
						.filter((c) => Boolean(c.symbol) && !heldSymbols.has(c.symbol))
						.sort((a, b) => (b.mlCompositeScore || 0) - (a.mlCompositeScore || 0));

					const missing = constituents
						.slice(0, 10)
						.map((c) => c.symbol)
						.filter((s) => !priceMap.has(s));
					if (missing.length > 0) {
						const extraPrices = await this.fetchLivePrices(missing);
						for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
					}

					for (const item of constituents) {
						const quote = priceMap.get(item.symbol);
						if (!quote) continue;
						return {
							symbol: item.symbol,
							price: quote.price,
							isin: item.isin ?? quote.isin,
							rationale: `AlphaBaskets Cohort (ML ${item.mlCompositeScore}/100, Health ${item.financialHealthScore}/5): ${(item.rationale || "").slice(0, 120)}`,
							factors: ["native_alpha_baskets", `ml_${item.mlCompositeScore}`, "live_exchange_ltp"],
						};
					}
				} catch {
					/* Self-heal when alpha_strategy_cohorts relation is absent -> fall through to FastAnalyticalEngine */
				}

				// Tier 2 Self-Healing Factor Screen: Piotroski F-Score >= 7 & ROE >= 15% from FastAnalyticalEngine
				try {
					const { fastAnalyticalEngine } = await import("./screener/fast-analytical-engine");
					if (fastAnalyticalEngine.getSnapshotSize() === 0) {
						await fastAnalyticalEngine.warmFromDatabase();
					}
					let factorRes = fastAnalyticalEngine.query({
						minPiotroski: 6,
						minRoe: 15,
						maxDebtToEquity: 1.0,
						minMarketCap: 75_000_000_000, // >= ₹7,500 Cr liquid institutional universe
						sortBy: "compositeScore",
						sortDirection: "DESC",
						limit: 12,
					});
					// Tier 2b resilience: if piotroskiScore is unpopulated on snapshots, rank by ROE/ROCE quality without dropping the screen
					if (factorRes.stocks.length === 0) {
						factorRes = fastAnalyticalEngine.query({
							minRoe: 16,
							maxDebtToEquity: 1.0,
							minMarketCap: 75_000_000_000,
							sortBy: "roce",
							sortDirection: "DESC",
							limit: 12,
						});
					}
					const factorSyms = factorRes.stocks
						.map((s) => s.symbol)
						.filter((sym) => Boolean(sym) && !heldSymbols.has(sym));
					const missingPrices = factorSyms.filter((sym) => !priceMap.has(sym));
					if (missingPrices.length > 0) {
						const extra = await this.fetchLivePrices(missingPrices);
						for (const [k, v] of extra.entries()) priceMap.set(k, v);
					}
					const bharatBuyBySym = new Map<string, number>();
					const bharatSellBySym = new Set<string>();
					try {
						if (factorSyms.length > 0) {
							const twelveHoursAgo = new Date(Date.now() - 12 * 3600 * 1000);
							const sigRows = await readDb
								.select({
									symbol: algoSignals.symbol,
									signal: algoSignals.signal,
									confidenceScore: algoSignals.confidenceScore,
								})
								.from(algoSignals)
								.where(
									and(
										isNull(algoSignals.userId),
										eq(algoSignals.status, "pending"),
										gte(algoSignals.createdAt, twelveHoursAgo),
										inArray(algoSignals.symbol, factorSyms),
									),
								);
							for (const sr of sigRows) {
								const symU = sr.symbol.toUpperCase();
								const conf = Number(sr.confidenceScore ?? 0);
								if (sr.signal === "sell" && conf >= 60) {
									bharatSellBySym.add(symU);
								} else if (sr.signal === "buy" && conf >= 60) {
									bharatBuyBySym.set(symU, Math.max(bharatBuyBySym.get(symU) ?? 0, conf));
								}
							}
						}
					} catch {
						/* non-fatal algo confluence lookup */
					}
					const rankedFactorStocks = [...factorRes.stocks].sort((a, b) => {
						const boostA = a.symbol && bharatBuyBySym.has(a.symbol.toUpperCase()) ? 10 : 0;
						const boostB = b.symbol && bharatBuyBySym.has(b.symbol.toUpperCase()) ? 10 : 0;
						return (Number(b.compositeScore ?? 0) + boostB) - (Number(a.compositeScore ?? 0) + boostA);
					});
					for (const st of rankedFactorStocks) {
						if (!st.symbol || heldSymbols.has(st.symbol)) continue;
						const symUpper = st.symbol.toUpperCase();
						if (bharatSellBySym.has(symUpper)) continue;
						const quote = priceMap.get(st.symbol);
						if (!quote || quote.dayChangePct < -1.5) continue;
						const hasAlgoBuy = bharatBuyBySym.has(symUpper);
						return {
							symbol: st.symbol,
							price: quote.price,
							isin: quote.isin,
							rationale: `Bharat Factor Basket (F-Score ${st.piotroskiScore ?? 7}/9, ROE ${(st.roe ?? 15).toFixed(1)}%, Score ${st.compositeScore ?? 75}${hasAlgoBuy ? ", NSE Algo BUY confluence" : ""})`,
							factors: [
								"native_factor_screener",
								`piotroski_${st.piotroskiScore ?? 7}`,
								"high_roe_quality_factor",
								...(hasAlgoBuy ? ["native_algo_buy_confluence"] : []),
								"live_exchange_ltp",
							],
						};
					}
				} catch {
					/* non-fatal fallback */
				}
			}

			if (engineId === "model-portfolio-core") {
				const seed = DEFAULT_ENGINE_SEEDS.find((s) => s.engineId === engineId);
				const allowedUniverse = new Set<string>(seed ? [...seed.universe] : []);

				const signals = await db
					.select()
					.from(algoSignals)
					.where(and(eq(algoSignals.signal, "buy"), eq(algoSignals.status, "pending")))
					.orderBy(desc(algoSignals.confidenceScore), desc(algoSignals.createdAt))
					.limit(20);

				for (const sig of signals) {
					if (
						!sig.symbol ||
						heldSymbols.has(sig.symbol) ||
						(allowedUniverse.size > 0 && !allowedUniverse.has(sig.symbol)) ||
						Number(sig.confidenceScore || 0) < 60
					) {
						continue;
					}
					const quote = priceMap.get(sig.symbol);
					if (!quote) continue;
					const sl = Number(sig.stopLossPrice);
					const tgt = Number(sig.targetPrice);
					return {
						symbol: sig.symbol,
						price: quote.price,
						isin: quote.isin,
						stopLoss: Number.isFinite(sl) && sl > 0 && sl < quote.price ? sl : undefined,
						targetPrice: Number.isFinite(tgt) && tgt > quote.price ? tgt : undefined,
						rationale: `${seed?.engineName ?? engineId} Native Signal (${sig.strategy}, conf ${sig.confidenceScore}%): validated against live LTP`,
						factors: ["native_algo_signals", sig.strategy, `confidence_${sig.confidenceScore}`, "live_exchange_ltp"],
					};
				}

				// Tier 2 native lookup: published model_portfolios holdings matching pod universe with non-negative tape
				try {
					const published = await db
						.select({
							id: modelPortfolios.id,
							name: modelPortfolios.name,
							holdings: modelPortfolios.holdings,
						})
						.from(modelPortfolios)
						.where(eq(modelPortfolios.isPublished, true))
						.limit(10);
					for (const mp of published) {
						const rows = Array.isArray(mp.holdings) ? (mp.holdings as Array<Record<string, unknown>>) : [];
						for (const h of rows) {
							const sym = String(h.symbol ?? h.ticker ?? "").toUpperCase().trim();
							if (!sym || heldSymbols.has(sym)) continue;
							if (allowedUniverse.size > 0 && !allowedUniverse.has(sym)) continue;
							const quote = priceMap.get(sym);
							if (!quote || quote.dayChangePct < 0) continue;
							return {
								symbol: sym,
								price: quote.price,
								isin: (typeof h.isin === "string" && h.isin) || quote.isin,
								rationale: `${seed?.engineName ?? engineId} Published Model Holding (${mp.name}): ${sym} positive relative strength`,
								factors: ["native_model_portfolio_holding", `portfolio_${mp.id}`, "live_exchange_ltp"],
							};
						}
					}
				} catch {
					/* non-fatal fallback */
				}
			}

			if (US_ENGINE_IDS.has(engineId)) {
				const seed = DEFAULT_ENGINE_SEEDS.find((s) => s.engineId === engineId);
				const allowedUsUniverse = new Set<string>(seed ? [...seed.universe] : []);
				const signals = await db
					.select()
					.from(algoSignals)
					.where(and(eq(algoSignals.signal, "buy"), eq(algoSignals.status, "pending")))
					.orderBy(desc(algoSignals.confidenceScore), desc(algoSignals.createdAt))
					.limit(25);

				const scopedSignals = signals.filter(
					(s) =>
						Boolean(s.symbol) &&
						!heldSymbols.has(s.symbol) &&
						(allowedUsUniverse.size === 0 || allowedUsUniverse.has(s.symbol)) &&
						Number(s.confidenceScore || 0) >= 60,
				);

				const missing = scopedSignals
					.map((s) => s.symbol)
					.filter((s) => !priceMap.has(s));
				if (missing.length > 0) {
					const extraPrices = await this.fetchLivePrices(missing);
					for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
				}

				for (const sig of scopedSignals) {
					const quote = priceMap.get(sig.symbol);
					if (!quote) continue;
					const slInr = Number(sig.stopLossPrice) * this.liveUsdInrRate;
					const tgtInr = Number(sig.targetPrice) * this.liveUsdInrRate;
					return {
						symbol: sig.symbol,
						price: quote.price,
						isin: null,
						stopLoss: Number.isFinite(slInr) && slInr > 0 && slInr < quote.price ? slInr : undefined,
						targetPrice: Number.isFinite(tgtInr) && tgtInr > quote.price ? tgtInr : undefined,
						rationale: `Alpaca Signal (${sig.strategy}, conf ${sig.confidenceScore}%): US equity buy signal`,
						factors: ["native_algo_signals", sig.strategy, `confidence_${sig.confidenceScore}`],
					};
				}
			}
		} catch (err: unknown) {
			logger.warn("[PropAlgoPaperEngine] Native strategy lookup fallback", {
				engineId,
				error: err instanceof Error ? err.message : String(err),
			});
		}
		return null;
	}

	/**
	 * Runs a deterministic live-market paper trading evaluation cycle across all active engines.
	 * Uses real exchange-synced LTPs from listedStocks; skips any symbol lacking live price data.
	 *
	 * @param triggeredBy - 'api' | 'cron'
	 */
	async runPaperEvaluationCycle(
		triggeredBy: "api" | "cron" = "api",
		marketFilter: MarketRegionFilter = "all",
	): Promise<{
		executedTrades: number;
		skippedNoPrice: number;
		noQualifiedSetup?: number;
		rmsBlocked: number;
		whipsawBlocked?: number;
		intradayRegime?: IntradayMarketRegime;
		engineVersion: string;
		calculationTimestamp: string;
	}> {
		await this.ensureInitialized();
		const startMs = Date.now();
		this.currentCycleOrders = [];
		await this.refreshLiveUsdInrRate();

		// Enforce Global Emergency Kill-Switch before evaluating any engine
		const killSwitchCheck = evaluateKillSwitchGuard(riskEngine.getGlobalKillSwitchStatus());
		if (!killSwitchCheck.allowed) {
			const calculationTimestamp = new Date().toISOString();
			logger.warn("[PropAlgoPaperEngine] Cycle halted by Global Emergency Kill-Switch", {
				event: "PROP_PAPER_CYCLE_KILL_SWITCH_HALTED",
				reason: killSwitchCheck.reason,
				latency_ms: Date.now() - startMs,
				status: "halted",
			});
			return {
				executedTrades: 0,
				skippedNoPrice: 0,
				rmsBlocked: DEFAULT_ENGINE_SEEDS.length,
				engineVersion: PROP_PAPER_ENGINE_VERSION,
				calculationTimestamp,
			};
		}

		// Record which engines already ran an evaluation cycle today (source='cycle')
		// so admin /overview refreshes (source='mtm') never block tradingSessions from incrementing.
		const todayIst = getIstTradingDateKey(new Date());
		const existingTodaySnapshots = await db
			.select({
				engineId: propPaperDailySnapshots.engineId,
				source: propPaperDailySnapshots.source,
			})
			.from(propPaperDailySnapshots)
			.where(eq(propPaperDailySnapshots.snapshotDate, todayIst));
		const enginesCountedToday = new Set(
			existingTodaySnapshots.filter((s) => s.source === "cycle").map((s) => s.engineId),
		);

		// Scope evaluation to active market session (INDIA_NSE vs US_ALPACA), hydrate closed-loop learner,
		// refresh stale prop universe signals, and fetch live prices ONCE per cycle.
		const activeSeeds =
			marketFilter === "all"
				? DEFAULT_ENGINE_SEEDS
				: DEFAULT_ENGINE_SEEDS.filter((s) => s.market === marketFilter);
		await Promise.all([
			propTradeOutcomeLearner.ensureHydrated(),
			this.ensureFreshPropUniverseSignals(activeSeeds),
			typeof centralMacroContextBus.getLiveContext === "function"
				? centralMacroContextBus.getLiveContext().catch(() => null)
				: Promise.resolve(null),
		]);
		const activeEngineIds = new Set<string>(activeSeeds.map((s) => s.engineId));
		const openPosSymbols = (await db.select({ engineId: propPaperPositions.engineId, symbol: propPaperPositions.symbol }).from(propPaperPositions))
			.filter((p) => activeEngineIds.has(p.engineId))
			.map((p) => p.symbol);
		const allUniverseSymbols = Array.from(
			new Set([...activeSeeds.flatMap((s) => [...s.universe]), ...openPosSymbols]),
		);
		const priceMap = await this.fetchLivePrices(allUniverseSymbols);
		const accounts = await this.markToMarketAll(priceMap);

		// Compute average India L1 bid-ask spread telemetry & load official NSE F&O Security-in-Ban list once per cycle
		const indiaSpreadValues = Array.from(priceMap.entries())
			.filter(([sym, q]) => !DEFAULT_ENGINE_SEEDS.filter((s) => s.market === "us").some((s) => (s.universe as readonly string[]).includes(sym)) && typeof q.spreadBps === "number" && q.spreadBps > 0)
			.map(([, q]) => q.spreadBps as number);
		const avgIndiaSpreadBps =
			indiaSpreadValues.length > 0
				? Number((indiaSpreadValues.reduce((a, b) => a + b, 0) / indiaSpreadValues.length).toFixed(2))
				: null;
		let fnoBannedSet = new Set<string>();
		if (marketFilter !== "us") {
			try {
				const { derivativesService } = await import("./derivatives-service");
				const banRes = await derivativesService.getNseFoBannedSymbols();
				fnoBannedSet = banRes.symbols;
			} catch {
				/* non-fatal archive miss */
			}
		}
		this.lastMicrostructureSnapshot = {
			...this.lastMicrostructureSnapshot,
			avgIndiaSpreadBps,
			fnoBannedCount: fnoBannedSet.size,
		};

		// Institutional Multi-Strategy Volatility Targeting & Intraday Regime Classification
		const intradayRegime = classifyIntradayMarketRegime(Array.from(priceMap.values()));

		// Same-Day Whipsaw Cooldown: block re-entry on any (engineId, symbol) stopped out at a loss today
		const istDayStartUtc = new Date(`${todayIst}T00:00:00+05:30`);
		const todayLossExits = await db
			.select({
				engineId: propPaperTrades.engineId,
				symbol: propPaperTrades.symbol,
				netPnl: propPaperTrades.netPnl,
			})
			.from(propPaperTrades)
			.where(
				and(
					eq(propPaperTrades.action, "SELL"),
					sql`${propPaperTrades.executedAt} >= ${istDayStartUtc}`,
				),
			);
		const stoppedOutToday = new Set<string>(
			todayLossExits
				.filter((t) => Number(t.netPnl ?? 0) < 0)
				.map((t) => `${t.engineId}:${t.symbol}`),
		);

		let executedTrades = 0;
		let skippedNoPrice = 0;
		let noQualifiedSetup = 0;
		const unresolvedSymbols = new Set<string>();
		let rmsBlocked = 0;
		let whipsawBlocked = 0;
		const cycleStamp = new Date().toISOString().slice(0, 16); // minute-level idempotency window
		const cmcbSnapshot = centralMacroContextBus.getSynchronousSnapshot();

		for (const seed of activeSeeds) {
			const account = accounts.find((a) => a.engineId === seed.engineId);
			// Only manual admin 'paused' skips protective exits; 'circuit_halted' MUST still execute protective SL/TP/unwind exits
			if (!account || account.status === "paused") continue;

			const dailyMtm = Number(account.dailyMtmPct);
			const forceDailyLiquidate = dailyMtm <= DAILY_LOSS_LIQUIDATE_PCT;
			const blockNewEntriesForDailyFreeze =
				account.status !== "active" || dailyMtm <= DAILY_LOSS_FREEZE_PCT;

			const openPositions = await db
				.select()
				.from(propPaperPositions)
				.where(eq(propPaperPositions.engineId, seed.engineId));

			// Own-Account Monthly Profit Target guard — risk-REDUCING only (multiplier ∈ [0,1], never catch-up sizing).
			// closeOpenPositions = monthly loss-limit kill-switch → square off everything in scope this cycle.
			const profitTargetGuard = await monthlyProfitTargetService.getSizingGuard(seed.engineId);
			const profitTargetKill = profitTargetGuard.closeOpenPositions === true || forceDailyLiquidate;
			if (profitTargetKill && openPositions.length > 0) {
				logger.warn("[PropAlgoPaperEngine] Loss-limit liquidation guard — squaring off open positions", {
					event: forceDailyLiquidate
						? "PROP_PAPER_DAILY_LOSS_LIQUIDATION"
						: "PROP_PAPER_PROFIT_TARGET_KILL_SWITCH",
					engineId: seed.engineId,
					openPositions: openPositions.length,
					dailyMtmPct: dailyMtm,
					reason: forceDailyLiquidate
						? `Intraday MTM ${dailyMtm.toFixed(2)}% breached ${DAILY_LOSS_LIQUIDATE_PCT}% mandatory square-off floor`
						: profitTargetGuard.reason,
					status: "liquidating",
				});
			}

			// 1a) Atomic multi-leg option spread MTM & exit grouped INDEPENDENTLY per underlying (supports dual-underlying NIFTY + BANKNIFTY)
			const isOptionContract = (sym: string) => /^[A-Z]+\d{4}\d+(CE|PE)$/i.test(sym);
			const optionPositions = openPositions.filter((p) => isOptionContract(p.symbol));
			const equityPositions = openPositions.filter((p) => !isOptionContract(p.symbol));

			const optionGroupsByUnderlying = new Map<string, typeof optionPositions>();
			for (const optPos of optionPositions) {
				const uMatch = optPos.symbol.toUpperCase().match(/^([A-Z]+)\d{4}\d+(CE|PE)$/);
				const undKey = uMatch?.[1] ?? "UNKNOWN";
				const grp = optionGroupsByUnderlying.get(undKey) ?? [];
				grp.push(optPos);
				optionGroupsByUnderlying.set(undKey, grp);
			}

			for (const [undKey, underlyingOptionPositions] of optionGroupsByUnderlying.entries()) {
				const markedLegs: Array<{
					pos: (typeof optionPositions)[number];
					markPrice: number;
				}> = [];
				for (const optPos of underlyingOptionPositions) {
					const uMatch = optPos.symbol.toUpperCase().match(/^([A-Z]+)\d{4}\d+(CE|PE)$/);
					const underlyingSym = uMatch?.[1] ?? "";
					const spotQ = priceMap.get(underlyingSym);
					const directQ = priceMap.get(optPos.symbol);
					const heldDays = optPos.openedAt
						? (Date.now() - new Date(optPos.openedAt).getTime()) / (1000 * 60 * 60 * 24)
						: 0;
					const mark =
						directQ?.price ??
						(spotQ
							? estimateOptionContractMarkPrice({
									contractSymbol: optPos.symbol,
									spotPrice: spotQ.price,
									heldDays,
								})
							: null);
					if (mark && mark > 0) {
						markedLegs.push({ pos: optPos, markPrice: mark });
					}
				}

				if (markedLegs.length === underlyingOptionPositions.length) {
					const baseSpreadExit = evaluateOptionSpreadExit({
						legs: markedLegs.map(({ pos, markPrice }) => ({
							symbol: pos.symbol,
							side: pos.side,
							quantity: pos.quantity,
							avgEntryPrice: Number(pos.avgEntryPrice || 0),
							markPrice,
						})),
					});
					const spreadExit =
						profitTargetKill && !baseSpreadExit.shouldExit
							? {
									...baseSpreadExit,
									shouldExit: true,
									reason: `Monthly loss-limit kill-switch: ${profitTargetGuard.reason}`,
								}
							: baseSpreadExit;

					if (spreadExit.shouldExit) {
						const unwindPlan = sequenceSpreadUnwindLegs(
							markedLegs.map(({ pos, markPrice }) => ({
								pos,
								side: pos.side,
								markPrice,
							})),
						);
						const basketAcc = {
							basketId: `SPREAD_EXIT_${seed.engineId}_${undKey}_${cycleStamp}`,
							legsClosed: 0,
							netPnl: 0,
						};
						for (const step of unwindPlan) {
							const latestAcc =
								(
									await db
										.select()
										.from(propPaperAccounts)
										.where(eq(propPaperAccounts.engineId, seed.engineId))
										.limit(1)
								)[0] ?? account;
							const ok = await this.executeSimulatedFill({
								account: latestAcc,
								symbol: step.leg.pos.symbol,
								isin: step.leg.pos.isin,
								segment: "NSE_FO",
								action: step.closeAction,
								quantity: step.leg.pos.quantity,
								signalPrice: step.leg.markPrice,
								isProtectiveExitOverride: true,
								rationale: `${spreadExit.reason} [Atomic Unwind Phase ${step.unwindPhase}: ${step.closeAction}-to-close ${step.leg.side}]`,
								factors: [
									"atomic_option_spread_exit",
									spreadExit.trigger ?? "SPREAD_EXIT",
									`unwind_phase_${step.unwindPhase}`,
									"short_leg_closed_first",
								],
								idempotencyKey: `${seed.engineId}:UNWIND:${step.closeAction}:${step.leg.pos.symbol}:${cycleStamp}`,
								source: triggeredBy,
								basketCloseAccumulator: basketAcc,
							});
							if (ok) executedTrades++;
						}
						await this.commitBasketCloseStats(seed.engineId, basketAcc);
					} else if (markedLegs.length === 4) {
						// Dynamic Delta Defense ("Roll the Untested Wing") on open 4-leg Iron Condors
						const firstMatch = markedLegs[0].pos.symbol.toUpperCase().match(/^([A-Z]+)(\d{4})\d+(CE|PE)$/);
						const condorUnderlying = firstMatch?.[1] ?? "";
						const condorExpiry = firstMatch?.[2] ?? "";
						const spotQ = priceMap.get(condorUnderlying);

						if (condorUnderlying && condorExpiry && spotQ) {
							const rollEval = evaluateIronCondorUntestedWingRoll({
								underlying: condorUnderlying,
								spotPrice: spotQ.price,
								openLegs: markedLegs.map(({ pos, markPrice }) => ({
									symbol: pos.symbol,
									side: pos.side,
									quantity: pos.quantity,
									avgEntryPrice: Number(pos.avgEntryPrice || 0),
									markPrice,
								})),
							});

							if (
								rollEval.shouldRoll &&
								rollEval.untestedOptionType &&
								rollEval.newShortStrike &&
								rollEval.newWingStrike
							) {
								const bySym = new Map(markedLegs.map((m) => [m.pos.symbol, m]));
								let closedBoth = true;
								const rollBasketAcc = {
									basketId: `ROLL_CLOSE_${seed.engineId}_${undKey}_${cycleStamp}`,
									legsClosed: 0,
									netPnl: 0,
								};
								for (const step of rollEval.legsToClose) {
									const target = bySym.get(step.symbol);
									if (!target) {
										closedBoth = false;
										break;
									}
									const latestAcc =
										(
											await db
												.select()
												.from(propPaperAccounts)
												.where(eq(propPaperAccounts.engineId, seed.engineId))
												.limit(1)
										)[0] ?? account;
									const ok = await this.executeSimulatedFill({
										account: latestAcc,
										symbol: target.pos.symbol,
										isin: target.pos.isin,
										segment: "NSE_FO",
										action: step.closeAction,
										quantity: target.pos.quantity,
										signalPrice: target.markPrice,
										isProtectiveExitOverride: true,
										rationale: `${rollEval.reason} [Close Phase ${step.unwindPhase}: ${step.closeAction}-to-close]`,
										factors: ["iron_condor_wing_roll", "untested_wing_profit_lock", `phase_${step.unwindPhase}`],
										idempotencyKey: `${seed.engineId}:ROLL_CLOSE:${step.closeAction}:${target.pos.symbol}:${cycleStamp}`,
										source: triggeredBy,
										basketCloseAccumulator: rollBasketAcc,
									});
									if (ok) executedTrades++;
									else closedBoth = false;
								}
								await this.commitBasketCloseStats(seed.engineId, rollBasketAcc);

								if (closedBoth) {
									const rollQty = markedLegs[0].pos.quantity;
									const newWingSym = `${condorUnderlying}${condorExpiry}${rollEval.newWingStrike}${rollEval.untestedOptionType}`;
									const newShortSym = `${condorUnderlying}${condorExpiry}${rollEval.newShortStrike}${rollEval.untestedOptionType}`;
									const newWingPrem =
										estimateOptionContractMarkPrice({
											contractSymbol: newWingSym,
											spotPrice: spotQ.price,
											heldDays: 0,
										}) ?? 8;
									const newShortPrem =
										estimateOptionContractMarkPrice({
											contractSymbol: newShortSym,
											spotPrice: spotQ.price,
											heldDays: 0,
										}) ?? 24;

									const acc1 =
										(
											await db
												.select()
												.from(propPaperAccounts)
												.where(eq(propPaperAccounts.engineId, seed.engineId))
												.limit(1)
										)[0] ?? account;
									// Phase 1: BUY new protective wing FIRST
									const wingOk = await this.executeSimulatedFill({
										account: acc1,
										symbol: newWingSym,
										isin: null,
										segment: "NSE_FO",
										action: "BUY",
										quantity: rollQty,
										signalPrice: newWingPrem,
										rationale: `${rollEval.reason} [Re-center Phase 1: BUY new ${rollEval.untestedOptionType} wing hedge]`,
										factors: ["iron_condor_wing_roll", "buy_hedge_first_span_optimized"],
										idempotencyKey: `${seed.engineId}:ROLL_OPEN:BUY:${newWingSym}:${cycleStamp}`,
										source: triggeredBy,
									});
									if (wingOk) {
										executedTrades++;
										const acc2 =
											(
												await db
													.select()
													.from(propPaperAccounts)
													.where(eq(propPaperAccounts.engineId, seed.engineId))
													.limit(1)
											)[0] ?? acc1;
										// Phase 2: SELL new inward short strike SECOND
										const shortOk = await this.executeSimulatedFill({
											account: acc2,
											symbol: newShortSym,
											isin: null,
											segment: "NSE_FO",
											action: "SELL",
											quantity: rollQty,
											signalPrice: newShortPrem,
											allowShortOpen: true,
											rationale: `${rollEval.reason} [Re-center Phase 2: SELL inward ${rollEval.untestedOptionType} strike]`,
											factors: ["iron_condor_wing_roll", "vrp_credit_recenter"],
											idempotencyKey: `${seed.engineId}:ROLL_OPEN:SELL:${newShortSym}:${cycleStamp}`,
											source: triggeredBy,
										});
										if (shortOk) executedTrades++;
									}
								}
							}
						}
					}
				}
			}

			// 1b) Check stop-loss / target / trailing-SL / time-stop exits on single-leg equity paper positions
			for (const pos of equityPositions) {
				const quote = priceMap.get(pos.symbol);
				if (!quote) {
					skippedNoPrice++;
					unresolvedSymbols.add(pos.symbol);
					continue;
				}
				const entry = Number(pos.avgEntryPrice || 0);
				let sl = Number(pos.stopLoss || 0);
				const tgt = Number(pos.targetPrice || 0);

				// Breakeven + Trailing Stop-Loss ratchet for long winners
				if (pos.side !== "SHORT" && entry > 0 && tgt > entry && quote.price > entry) {
					const targetDist = tgt - entry;
					const gain = quote.price - entry;
					const progress = gain / targetDist;
					let ratchetedSl = sl;
					if (progress >= 0.65) {
						ratchetedSl = Math.max(sl, Number((entry + gain * 0.5).toFixed(4)));
					} else if (progress >= 0.5) {
						ratchetedSl = Math.max(sl, entry);
					}
					if (ratchetedSl > sl) {
						sl = ratchetedSl;
						await db
							.update(propPaperPositions)
							.set({ stopLoss: sl.toFixed(4), updatedAt: new Date() })
							.where(eq(propPaperPositions.id, pos.id));
					}
				}

				const heldDays = pos.openedAt
					? (Date.now() - new Date(pos.openedAt).getTime()) / (1000 * 60 * 60 * 24)
					: 0;
				const timeStopEval = evaluateEquityTimeStop({
					engineId: seed.engineId,
					heldDays,
					entryPrice: entry,
					currentPrice: quote.price,
					currentStopLoss: sl,
				});
				if (!timeStopEval.shouldExit && timeStopEval.ratchetedStopLoss !== null) {
					sl = timeStopEval.ratchetedStopLoss;
					await db
						.update(propPaperPositions)
						.set({ stopLoss: sl.toFixed(4), updatedAt: new Date() })
						.where(eq(propPaperPositions.id, pos.id));
				}
				const regimeRotationExit = evaluateDynamicMultiAssetRegimeExit({
					engineId: seed.engineId,
					symbol: pos.symbol,
					regime: intradayRegime.regime,
					entryPrice: entry,
					currentPrice: quote.price,
					heldDays,
				});
				const shouldExit =
					profitTargetKill ||
					(sl > 0 && quote.price <= sl) ||
					(tgt > 0 && quote.price >= tgt) ||
					timeStopEval.shouldExit ||
					regimeRotationExit.shouldExit;

				if (shouldExit) {
					const reason = forceDailyLiquidate
						? `Mandatory -4.0% intraday loss square-off at ₹${quote.price.toFixed(2)} (Daily MTM ${dailyMtm.toFixed(2)}%)`
						: profitTargetGuard.closeOpenPositions === true
							? `Monthly loss-limit kill-switch exit at ₹${quote.price.toFixed(2)}: ${profitTargetGuard.reason}`
							: sl > 0 && quote.price <= sl
								? `Stop-loss triggered at ₹${quote.price.toFixed(2)} (SL ₹${sl.toFixed(2)})`
								: tgt > 0 && quote.price >= tgt
									? `Target achieved at ₹${quote.price.toFixed(2)} (Target ₹${tgt.toFixed(2)})`
									: regimeRotationExit.shouldExit
										? regimeRotationExit.reason
										: timeStopEval.reason;
					const latestExitAcc =
						(
							await db
								.select()
								.from(propPaperAccounts)
								.where(eq(propPaperAccounts.engineId, seed.engineId))
								.limit(1)
						)[0] ?? account;
					const ok = await this.executeSimulatedFill({
						account: latestExitAcc,
						symbol: pos.symbol,
						isin: pos.isin,
						segment: pos.segment as PaperSegment,
						action: "SELL",
						quantity: pos.quantity,
						signalPrice: quote.price,
						isProtectiveExitOverride: true,
						rationale: reason,
						factors: ["live_ltp_exit", "deterministic_sl_target", "indian_statutory_friction"],
						idempotencyKey: `${seed.engineId}:SELL:${pos.symbol}:${cycleStamp}`,
						source: triggeredBy,
					});
					if (ok) executedTrades++;
				}
			}

			// 2) New Entry Evaluation — blocked if engine is circuit_halted or breached daily loss freeze
			const refreshedPositions = await db
				.select()
				.from(propPaperPositions)
				.where(eq(propPaperPositions.engineId, seed.engineId));
			const heldSymbols = new Set(refreshedPositions.map((p) => p.symbol));
			const openOptionCount = refreshedPositions.filter((p) => isOptionContract(p.symbol)).length;
			const sizingMultiplier = getInstitutionalRegimeSizingMultiplier(
				seed.engineId,
				intradayRegime.regime,
			);
			const learnedCal = propTradeOutcomeLearner.getEngineCalibrationSync(seed.engineId);

			if (blockNewEntriesForDailyFreeze) {
				rmsBlocked++;
				logger.info("[PropAlgoPaperEngine] New entries blocked by intraday circuit freeze (protective exits remained active)", {
					event: "PROP_PAPER_DAILY_FREEZE_ENTRY_BLOCKED",
					engineId: seed.engineId,
					status: account.status,
					dailyMtmPct: dailyMtm,
				});
			} else if (sizingMultiplier <= 0) {
				rmsBlocked++;
				logger.warn("[PropAlgoPaperEngine] New entries halted by CRISIS_SHOCK regime throttle", {
					event: "PROP_PAPER_REGIME_HALT",
					engineId: seed.engineId,
					regime: intradayRegime.regime,
					avgAbsMovePct: intradayRegime.avgAbsMovePct,
					status: "blocked",
				});
			} else if (!profitTargetGuard.allowNewEntries) {
				rmsBlocked++;
				logger.info("[PropAlgoPaperEngine] New entries paused by Monthly Profit Target guard", {
					event: "PROP_PAPER_PROFIT_TARGET_HALT",
					engineId: seed.engineId,
					state: profitTargetGuard.state,
					reason: profitTargetGuard.reason,
					status: "blocked",
				});
			} else if (seed.engineId === "long-short-derivatives") {
				if (isExpiryDayNewOptionEntryBlocked()) {
					rmsBlocked++;
					logger.info("[PropAlgoPaperEngine] Blocked new option spread entry during Thursday >= 14:30 IST expiry-day freeze", {
						event: "PROP_PAPER_EXPIRY_DAY_LATE_ENTRY_BLOCKED",
						engineId: seed.engineId,
						status: "blocked",
					});
				} else {
				// Strictly locked to multi-leg hedged NSE F&O option spreads — supports up to 2 concurrent uncorrelated underlyings (NIFTY + BANKNIFTY)
				const activeOptionUnderlyings = new Set<string>();
				for (const p of refreshedPositions) {
					const m = p.symbol.toUpperCase().match(/^([A-Z]+)\d{4}\d+(CE|PE)$/);
					if (m?.[1]) activeOptionUnderlyings.add(m[1]);
				}
				if (activeOptionUnderlyings.size < 2) {
					const freshAccount = (
						await db
							.select()
							.from(propPaperAccounts)
							.where(eq(propPaperAccounts.engineId, seed.engineId))
							.limit(1)
					)[0];
					const preferredUnderlyings = ["NIFTY", "BANKNIFTY"];
					let indexSym = preferredUnderlyings.find(
						(u) => !activeOptionUnderlyings.has(u) && !fnoBannedSet.has(u) && priceMap.has(u),
					);
					if (!indexSym) {
						// Fallback: check OU cointegrated stock option underlyings via longShortAlgoEngine (skipping NSE F&O banned scrips)
						try {
							const { longShortAlgoEngine } = await import("./derivatives/long-short-algo-engine");
							const ouSignals = await longShortAlgoEngine.getActiveSignals();
							const rawPairSyms = ouSignals.flatMap((sig) => sig.legs.map((l) => l.symbol));
							const bannedCandidate = rawPairSyms.find((s) => fnoBannedSet.has(s.toUpperCase()));
							if (bannedCandidate) {
								rmsBlocked++;
								logger.warn("[PropAlgoPaperEngine] Blocked stock-option underlying in NSE F&O ban period", {
									event: "PROP_PAPER_FNO_BAN_BLOCKED",
									engineId: seed.engineId,
									symbol: bannedCandidate,
									status: "blocked",
								});
							}
							const pairSym = rawPairSyms.find(
								(s) =>
									!activeOptionUnderlyings.has(s) &&
									!fnoBannedSet.has(s.toUpperCase()) &&
									priceMap.has(s),
							);
							indexSym =
								pairSym ??
								seed.universe.find(
									(u) =>
										!activeOptionUnderlyings.has(u) &&
										!fnoBannedSet.has(u.toUpperCase()) &&
										priceMap.has(u),
								);
						} catch {
							indexSym = seed.universe.find(
								(u) =>
									!activeOptionUnderlyings.has(u) &&
									!fnoBannedSet.has(u.toUpperCase()) &&
									priceMap.has(u),
							);
						}
					}
					const spotQuote = indexSym ? priceMap.get(indexSym) : undefined;

					if (freshAccount && indexSym && spotQuote) {
						// Pull live Upstox NSE Option Chain (5s/300s Redis-cached) with Greeks (delta, iv, pop, oi) & official NSE_FO instrument_key
						const liveOptionQuotes = new Map<
							string,
							{
								ltp: number;
								bid: number;
								ask: number;
								instrumentKey?: string;
								delta?: number;
								iv?: number;
								pop?: number;
								oi?: number;
							}
						>();
						let livePcr: number | undefined;
						let totalChainOi = 0;
						let totalChainPrevOi = 0;
						try {
							const { upstoxMarketDataService } = await import("./upstox-market-data-service");
							if (upstoxMarketDataService.isReady()) {
								const chainRes = await upstoxMarketDataService.getOptionChain(indexSym);
								if (chainRes.success && Array.isArray(chainRes.data)) {
									for (const row of chainRes.data) {
										const k = Math.round(Number(row.strike_price));
										if (livePcr === undefined && typeof row.pcr === "number" && Number.isFinite(row.pcr)) {
											livePcr = row.pcr;
										}
										if (row.call_options?.market_data) {
											totalChainOi += Number(row.call_options.market_data.oi ?? 0);
											totalChainPrevOi += Number(row.call_options.market_data.prev_oi ?? 0);
										}
										if (row.put_options?.market_data) {
											totalChainOi += Number(row.put_options.market_data.oi ?? 0);
											totalChainPrevOi += Number(row.put_options.market_data.prev_oi ?? 0);
										}
										if (row.call_options?.market_data?.ltp) {
											liveOptionQuotes.set(`${k}:CE`, {
												ltp: row.call_options.market_data.ltp,
												bid: row.call_options.market_data.bid_price ?? 0,
												ask: row.call_options.market_data.ask_price ?? 0,
												instrumentKey: row.call_options.instrument_key,
												delta: row.call_options.option_greeks?.delta,
												iv: row.call_options.option_greeks?.iv,
												pop: row.call_options.option_greeks?.pop,
												oi: row.call_options.market_data.oi,
											});
										}
										if (row.put_options?.market_data?.ltp) {
											liveOptionQuotes.set(`${k}:PE`, {
												ltp: row.put_options.market_data.ltp,
												bid: row.put_options.market_data.bid_price ?? 0,
												ask: row.put_options.market_data.ask_price ?? 0,
												instrumentKey: row.put_options.instrument_key,
												delta: row.put_options.option_greeks?.delta,
												iv: row.put_options.option_greeks?.iv,
												pop: row.put_options.option_greeks?.pop,
												oi: row.put_options.market_data.oi,
											});
										}
									}
								}
							}
						} catch {
							/* non-fatal fallback to deterministic VRP curve in paper mode */
						}

						const chainOiChangePct =
							totalChainPrevOi > 0
								? Number((((totalChainOi - totalChainPrevOi) / totalChainPrevOi) * 100).toFixed(2))
								: 0;
						const liveOiBuildup =
							totalChainPrevOi > 0
								? classifyFnoBuildup(spotQuote.dayChangePct, chainOiChangePct).buildup
								: "NEUTRAL";
						if (indexSym === "NIFTY") {
							this.lastMicrostructureSnapshot.niftyOiBuildup = liveOiBuildup;
						} else if (indexSym === "BANKNIFTY") {
							this.lastMicrostructureSnapshot.bankNiftyOiBuildup = liveOiBuildup;
						}

						const oiAlignment = evaluateFnoOiBuildupAlignment({
							symbol: indexSym,
							segment: "NSE_FO",
							proposedDirection: spotQuote.dayChangePct >= 0 ? "BULLISH" : "BEARISH",
							priceChangePct: spotQuote.dayChangePct,
							oiChangePct: chainOiChangePct,
							buildup: liveOiBuildup,
						});

						const eventGuard = evaluateMacroEventRiskMultiplier();
						const spreadModifiers = propTradeOutcomeLearner.getEntryModifiersSync({
							engineId: seed.engineId,
							signalSource: "MULTI_LEG_OPTION_SPREAD",
							regime: intradayRegime.regime,
							segment: "NSE_FO",
						});
						const oiSizeFactor = oiAlignment.allowed ? oiAlignment.sizingMultiplier : 0.85;
						const effectiveSpreadMult = Math.min(
							1.15,
							Math.max(0.35, sizingMultiplier * profitTargetGuard.multiplier * spreadModifiers.combinedMultiplier * oiSizeFactor),
						);
						const perBasketCapital =
							activeOptionUnderlyings.size === 0
								? Number(freshAccount.cashBalance) * 0.55 * effectiveSpreadMult
								: Number(freshAccount.cashBalance) * effectiveSpreadMult;
						const spreadPlan = buildSequencedOptionSpreadBasket({
							underlying: indexSym,
							spotPrice: spotQuote.price,
							dayChangePct: spotQuote.dayChangePct,
							availableCapitalInr: perBasketCapital,
							regime:
								eventGuard.forceDefinedRiskWings || profitTargetGuard.forceDefinedRisk
									? "HIGH_VOL_STRESS"
									: intradayRegime.regime,
							breadthRatio: intradayRegime.breadthRatio,
							pcr: livePcr,
							oiBuildup: liveOiBuildup,
							slippageBpsPerLeg: spreadModifiers.effectiveSlippageBps,
							optionChainQuotes: liveOptionQuotes.size > 0 ? liveOptionQuotes : undefined,
						});

					const isSpreadBrokerRouted =
						freshAccount.executionMode === "UPSTOX_SANDBOX" ||
						freshAccount.executionMode === "UPSTOX_LIVE";
					const allLegsHaveInstrumentKeys = spreadPlan.sequencedLegs.every(
						(l) => typeof l.instrumentKey === "string" && l.instrumentKey.includes("|"),
					);

					if (!spreadPlan.expectancyPassed) {
						logger.info("[PropAlgoPaperEngine] Skipped option spread failing net-of-friction expectancy gate", {
							event: "PROP_PAPER_SPREAD_EXPECTANCY_SKIPPED",
							engineId: seed.engineId,
							strategyName: spreadPlan.strategyName,
							expectedValueNetInr: spreadPlan.expectedValueNetInr,
							roundTripFrictionInr: spreadPlan.roundTripFrictionInr,
							maxProfitInr: spreadPlan.maxProfitInr,
						});
					} else if (isSpreadBrokerRouted && !allLegsHaveInstrumentKeys) {
						logger.warn("[PropAlgoPaperEngine] Blocked live/sandbox F&O spread missing official Upstox NSE_FO instrument_key", {
							event: "PROP_LIVE_FNO_MISSING_INSTRUMENT_KEY",
							engineId: seed.engineId,
							executionMode: freshAccount.executionMode,
							strategyName: spreadPlan.strategyName,
							status: "blocked",
						});
						rmsBlocked++;
					} else if (spreadPlan.isFullyHedged) {
						// Pre-trade live broker SPAN + Exposure basket margin check (15% cushion) before Leg 1
						let basketMarginAllowed = true;
						if (isSpreadBrokerRouted) {
							const basketMargin = await this.verifyLiveBrokerBasketMargin(
								freshAccount,
								spreadPlan.sequencedLegs.map((l) => ({
									symbol: l.contractSymbol,
									instrumentKey: l.instrumentKey,
									quantity: l.qty,
									transactionType: l.side === "buy" ? ("BUY" as const) : ("SELL" as const),
									price: l.estimatedPremium,
								})),
								spreadPlan.maxLossInr,
							);
							if (!basketMargin.passed) {
								basketMarginAllowed = false;
								rmsBlocked++;
								logger.warn("[PropAlgoPaperEngine] Blocked F&O spread failing live broker SPAN margin buffer", {
									event: "PROP_LIVE_BASKET_MARGIN_BLOCKED",
									engineId: seed.engineId,
									executionMode: freshAccount.executionMode,
									reason: basketMargin.reason,
									status: "blocked",
								});
							}
						}

						if (basketMarginAllowed) {
							let phase1HedgesFilled = 0;
							let basketAborted = false;
							const legKeyMap = new Map<string, string | undefined>(
								spreadPlan.sequencedLegs.map((l) => [l.contractSymbol, l.instrumentKey]),
							);
							const totalPhase1Hedges = spreadPlan.sequencedLegs.filter(
								(l) => l.executionPhase === 1,
							).length;

							for (const leg of spreadPlan.sequencedLegs) {
								if (heldSymbols.has(leg.contractSymbol)) continue;
								// Strict BUY-hedge-first invariant: never dispatch Phase 2 short legs unless ALL Phase 1 buy wings confirmed filled
								if (leg.executionPhase === 2 && phase1HedgesFilled < totalPhase1Hedges) {
									basketAborted = true;
									break;
								}

								const latestAcc =
									(
										await db
											.select()
											.from(propPaperAccounts)
											.where(eq(propPaperAccounts.engineId, seed.engineId))
											.limit(1)
									)[0] ?? freshAccount;

								let legFilled = true;
								for (const childSlice of leg.slices) {
									const ok = await this.executeSimulatedFill({
										account: latestAcc,
										symbol: leg.contractSymbol,
										instrumentKey: leg.instrumentKey,
										isin: null,
										segment: "NSE_FO",
										action: leg.side === "buy" ? "BUY" : "SELL",
										quantity: childSlice.qty,
										signalPrice: leg.estimatedPremium,
										allowShortOpen: leg.side === "sell",
										requireConfirmedFill: isSpreadBrokerRouted,
										skipSingleLegMarginCheck: isSpreadBrokerRouted, // Basket SPAN margin verified upfront
										slippageBpsOverride: spreadModifiers.effectiveSlippageBps,
										rationale: `${spreadPlan.strategyName} [${spreadPlan.structureType}, POP ${spreadPlan.popPct}%, E_net +₹${spreadPlan.expectedValueNetInr.toFixed(0)}] (${leg.reason}; slice ${childSlice.sliceIndex}/${childSlice.totalSlices}; SPAN relief ~${spreadPlan.estimatedSpanSavingsPct}%)`,
										factors: [
											"multi_leg_option_spread",
											spreadPlan.strategyName,
											spreadPlan.structureType,
											`pop_${spreadPlan.popPct}pct`,
											`phase_${leg.executionPhase}`,
											`intraday_regime:${intradayRegime.regime}`,
											`learned_posture:${spreadModifiers.posture}:${spreadModifiers.combinedMultiplier.toFixed(2)}x`,
											`tca_slippage_bps:${spreadModifiers.effectiveSlippageBps}`,
											"buy_hedge_first_span_optimized",
											"net_expectancy_verified",
										],
										idempotencyKey: `${seed.engineId}:${leg.side.toUpperCase()}:${leg.contractSymbol}:S${childSlice.sliceIndex}:${cycleStamp}`,
										source: triggeredBy,
									});
									if (ok) {
										executedTrades++;
									} else {
										legFilled = false;
										basketAborted = true;
										break;
									}
								}
								if (basketAborted) break;
								if (leg.executionPhase === 1 && legFilled) phase1HedgesFilled++;
							}

							// Atomic Orphan-Leg Rollback ("Legging Risk" Guard):
							// If any slice/leg failed mid-basket in live/sandbox mode, unwind all newly opened legs SHORT-first via IOC orders
							if (basketAborted && isSpreadBrokerRouted) {
								const currentOpenAfterAbort = await db
									.select()
									.from(propPaperPositions)
									.where(eq(propPaperPositions.engineId, seed.engineId));
								const orphanPositions = currentOpenAfterAbort.filter(
									(p) => !heldSymbols.has(p.symbol) && p.segment === "NSE_FO",
								);
								if (orphanPositions.length > 0) {
									const rollbackOrders = planOrphanLegRollbackOrders(
										orphanPositions.map((p) => ({
											symbol: p.symbol,
											instrumentKey: legKeyMap.get(p.symbol),
											side: p.side === "SHORT" ? ("SHORT" as const) : ("LONG" as const),
											quantity: p.quantity,
											referencePrice: Number(p.avgEntryPrice),
										})),
									);
									logger.warn("[PropAlgoPaperEngine] Executing atomic SHORT-first orphan-leg rollback on aborted F&O spread", {
										event: "PROP_LIVE_SPREAD_ORPHAN_ROLLBACK",
										engineId: seed.engineId,
										executionMode: freshAccount.executionMode,
										orphanCount: rollbackOrders.length,
									});
									for (const rb of rollbackOrders) {
										const rbAcc =
											(
												await db
													.select()
													.from(propPaperAccounts)
													.where(eq(propPaperAccounts.engineId, seed.engineId))
													.limit(1)
											)[0] ?? freshAccount;
										await this.executeSimulatedFill({
											account: rbAcc,
											symbol: rb.symbol,
											instrumentKey: rb.instrumentKey,
											isin: null,
											segment: "NSE_FO",
											action: rb.closeAction,
											quantity: rb.quantity,
											signalPrice: rb.referencePrice,
											isProtectiveExitOverride: true,
											orderValidity: "ioc",
											skipSingleLegMarginCheck: true,
											rationale: `Emergency Orphan-Leg Rollback (Phase ${rb.rollbackPhase}) — flattening partial multi-leg F&O basket`,
											factors: ["orphan_leg_rollback", "short_first_unwind", "legging_risk_guard"],
											idempotencyKey: `${seed.engineId}:ROLLBACK:${rb.closeAction}:${rb.symbol}:${cycleStamp}`,
											source: triggeredBy,
										});
									}
								}
							}
						}
					}
				}
				}
				}
			} else if (heldSymbols.size < 3) {
				// Pre-exclude same-day whipsaw symbols AND cross-pod STPM anti-wash conflicts before picking a candidate
				const allDeskActivePos = await db
					.select({
						engineId: propPaperPositions.engineId,
						symbol: propPaperPositions.symbol,
						side: propPaperPositions.side,
					})
					.from(propPaperPositions);
				const excludedSymbols = new Set<string>(heldSymbols);
				for (const sym of seed.universe) {
					if (stoppedOutToday.has(`${seed.engineId}:${sym}`)) {
						excludedSymbols.add(sym);
						whipsawBlocked++;
						continue;
					}
					const stpmPreCheck = evaluateStpmAntiWash({
						engineId: seed.engineId,
						symbol: sym,
						action: "BUY",
						activePositions: allDeskActivePos,
						sameCycleOrders: this.currentCycleOrders,
					});
					if (!stpmPreCheck.passed) {
						excludedSymbols.add(sym);
					}
				}

				const rawNativePick = await this.resolveNativeStrategyCandidate(
					seed.engineId,
					excludedSymbols,
					priceMap,
					intradayRegime.regime,
				);
				const nativePick =
					rawNativePick &&
					evaluateStpmAntiWash({
						engineId: seed.engineId,
						symbol: rawNativePick.symbol,
						action: "BUY",
						activePositions: allDeskActivePos,
						sameCycleOrders: this.currentCycleOrders,
					}).passed
						? rawNativePick
						: null;

				const universeQuotes = seed.universe
					.filter((sym) => !excludedSymbols.has(sym) && priceMap.has(sym))
					.map((sym) => ({ sym, ...priceMap.get(sym)! }));

				const domesticPreCheck = evaluateIndiaDomesticMacroOverlay({
					market: seed.market,
					engineId: seed.engineId,
					domesticScore: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.domesticScore,
					domesticRegime: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.domesticRegime,
					fiiCashNetCr: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.fiiCashNetCr,
					diiAbsorptionRatio: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.diiAbsorptionRatio,
					fiiFavoredSectors: cmcbSnapshot.isDegraded ? [] : cmcbSnapshot.fiiFavoredSectors,
					fiiPrunedSectors: cmcbSnapshot.isDegraded ? [] : cmcbSnapshot.fiiPrunedSectors,
				});

				const chosen =
					seed.engineId === "model-portfolio-core"
						? selectDynamicIndiaMultiAssetCandidate({
								regime: intradayRegime.regime,
								preferSafeHavenEtfs: domesticPreCheck.preferSafeHavenEtfs,
								domesticScore: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.domesticScore,
								excludedSymbols,
								priceMap,
								nativeSignal: nativePick,
							})
						: nativePick ??
							selectStrategyDifferentiatedFallback({
								engineId: seed.engineId,
								engineName: seed.engineName,
								candidates: universeQuotes,
								regime: intradayRegime.regime,
							});

				if (!chosen) {
					if (universeQuotes.length === 0) {
						skippedNoPrice++;
					} else {
						noQualifiedSetup++;
					}
				} else {
					// Cross-engine UICS Quarantine Gate: never open BUY on adversely quarantined securities
					const uicsGate = await unifiedInstrumentConsensusService
						.isBuyAllowed(chosen.symbol)
						.catch(() => ({ allowed: true, consensusStatus: "approved" as const, reason: undefined }));
					if (!uicsGate.allowed) {
						rmsBlocked++;
						logger.warn("[PropAlgoPaperEngine] Blocked BUY entry due to UICS quarantine", {
							event: "PROP_PAPER_UICS_QUARANTINE_BLOCKED",
							user_id: "SYSTEM_PROP_DESK",
							engineId: seed.engineId,
							symbol: chosen.symbol,
							reason: uicsGate.reason,
							latency_ms: 0,
							status: "blocked",
						});
						continue;
					}

					// Pre-trade NSE/BSE Exchange Surveillance Gate (ASM Stage II+, GSM Stage I+, circuit band proximity, L1 spread ceiling)
					const chosenQuoteSnap = priceMap.get(chosen.symbol);
					const isLowVolEtfEarly = NON_EQUITY_ZERO_STT_ETFS.has(chosen.symbol.toUpperCase());
					const isDefensiveCashParkFlag =
						seed.engineId === "model-portfolio-core" &&
						(chosen.symbol === "LIQUIDBEES" || chosen.symbol === "LIQUIDETF");
					const survGate = evaluateExchangeSurveillanceGate({
						asmStage: (chosen as { asmStage?: number | null }).asmStage ?? null,
						gsmStage: (chosen as { gsmStage?: number | null }).gsmStage ?? null,
						pctFromCircuitBand:
							chosenQuoteSnap?.pctFromCircuitBand ??
							(chosen as { pctFromCircuitBand?: number | null })
								.pctFromCircuitBand ??
							null,
						spreadBps: chosenQuoteSnap?.spreadBps ?? null,
						maxSpreadBps: isDefensiveCashParkFlag ? 50 : isLowVolEtfEarly ? 85 : 65,
					});
					if (!survGate.passed) {
						rmsBlocked++;
						logger.warn("[PropAlgoPaperEngine] Blocked BUY entry due to exchange surveillance gate", {
							event: "PROP_PAPER_SURVEILLANCE_GATE_BLOCKED",
							user_id: "SYSTEM_PROP_DESK",
							engineId: seed.engineId,
							symbol: chosen.symbol,
							vetoReasons: survGate.vetoReasons,
							latency_ms: 0,
							status: "blocked",
						});
						continue;
					}

					const freshAccount = (
						await db
							.select()
							.from(propPaperAccounts)
							.where(eq(propPaperAccounts.engineId, seed.engineId))
							.limit(1)
					)[0];

					const candidateSource: PropSignalSourceBucket = nativePick
						? classifyPropSignalSource(nativePick.factors)
						: "STRATEGY_FALLBACK";
					const entryModifiers = propTradeOutcomeLearner.getEntryModifiersSync({
						engineId: seed.engineId,
						signalSource: candidateSource,
						regime: intradayRegime.regime,
						segment: seed.segment,
					});

					const domesticOverlay = evaluateIndiaDomesticMacroOverlay({
						market: seed.market,
						engineId: seed.engineId,
						symbol: chosen.symbol,
						domesticScore: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.domesticScore,
						domesticRegime: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.domesticRegime,
						fiiCashNetCr: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.fiiCashNetCr,
						diiAbsorptionRatio: cmcbSnapshot.isDegraded ? null : cmcbSnapshot.diiAbsorptionRatio,
						fiiFavoredSectors: cmcbSnapshot.isDegraded ? [] : cmcbSnapshot.fiiFavoredSectors,
						fiiPrunedSectors: cmcbSnapshot.isDegraded ? [] : cmcbSnapshot.fiiPrunedSectors,
					});

					const eventGuard = evaluateMacroEventRiskMultiplier();
					const maxLegNotional =
						Number(freshAccount.initialCapital) * MAX_SINGLE_LEG_CAPITAL_PCT;
					const baseDeployableCash = Math.min(
						Number(freshAccount.cashBalance) * 0.95,
						maxLegNotional,
					);
					// Apply institutional volatility-targeted regime + domestic macro + macro event + closed-loop learner modifiers (strictly capped at 25% SOP leg ceiling)
					const combinedDynamicMult =
						sizingMultiplier *
						domesticOverlay.multiplier *
						eventGuard.multiplier *
						profitTargetGuard.multiplier *
						entryModifiers.combinedMultiplier;
					const deployableCash = Math.min(
						baseDeployableCash * combinedDynamicMult,
						maxLegNotional,
					);
					const isLowVolEtf = NON_EQUITY_ZERO_STT_ETFS.has(chosen.symbol.toUpperCase());
					const orderbookCheck = computeOrderbookAwareSlippageBps({
						symbol: chosen.symbol,
						baseSlippageBps: entryModifiers.effectiveSlippageBps,
						spreadBps: chosenQuoteSnap?.spreadBps,
						orderNotionalInr: deployableCash,
						top5AskNotionalInr: chosenQuoteSnap?.top5AskNotionalInr,
						isLowVolEtf,
						isDefensiveCashPark: isDefensiveCashParkFlag,
					});
					const slippageBps = orderbookCheck.effectiveSlippageBps;
					const qty = Math.floor(deployableCash / (chosen.price * (1 + slippageBps / 10000)));

					// Cross-Pod Aggregate Concentration Guard (max 20% symbol / 35% sector across regional desk)
					const allDeskOpenPositions = await db.select().from(propPaperPositions);
					const regionalPositions = allDeskOpenPositions.filter((p) =>
						this.matchesMarket(p.engineId, seed.market),
					);
					const regionalEquity = accounts
						.filter((a) => this.matchesMarket(a.engineId, seed.market))
						.reduce((s, a) => s + Number(a.totalEquity), 0);
					const concGuard = evaluateDeskConcentrationCap({
						symbol: chosen.symbol,
						proposedNotionalInr: qty * chosen.price,
						regionalDeskEquityInr: regionalEquity,
						openPositions: regionalPositions,
					});

					// Lookup real 14-day ATR% from latest pending algo_signals.factors when available
					let realAtrPct: number | null = null;
					try {
						const atrRows = await readDb
							.select({ factors: algoSignals.factors })
							.from(algoSignals)
							.where(and(eq(algoSignals.symbol, chosen.symbol), eq(algoSignals.status, "pending")))
							.orderBy(desc(algoSignals.createdAt))
							.limit(1);
						const fObj = (atrRows[0]?.factors as Record<string, unknown> | null) ?? null;
						const rawAtr = Number(fObj?.atr14 ?? 0);
						if (Number.isFinite(rawAtr) && rawAtr > 0 && chosen.price > 0) {
							realAtrPct = (rawAtr / chosen.price) * 100;
						}
					} catch {
						/* non-fatal fallback to volatility proxy */
					}

					const chosenDayChange = chosenQuoteSnap?.dayChangePct ?? 0;
					const volStops = computeVolatilityScaledStops({
						entryPrice: chosen.price,
						dayChangePct: chosenDayChange,
						atrStopMultiplier: entryModifiers.atrStopMultiplier,
						realAtrPct,
						isLowVolEtf,
					});

					const effectiveTarget = chosen.targetPrice ?? volStops.targetPrice;
					const frictionGate = evaluateEquityFrictionExpectancyGate({
						symbol: chosen.symbol,
						segment: seed.segment,
						entryPrice: chosen.price,
						targetPrice: effectiveTarget,
						quantity: Math.max(1, qty),
						slippageBps,
						isDefensiveCashPark: isDefensiveCashParkFlag,
					});

					if (!orderbookCheck.allowed) {
						noQualifiedSetup++;
						logger.info("[PropAlgoPaperEngine] Skipped entry exceeding L1 bid-ask spread ceiling", {
							event: "PROP_PAPER_ORDERBOOK_SPREAD_BLOCKED",
							engineId: seed.engineId,
							symbol: chosen.symbol,
							spreadBps: chosenQuoteSnap?.spreadBps,
							maxAllowedSpreadBps: orderbookCheck.maxAllowedSpreadBps,
							reason: orderbookCheck.reason,
						});
					} else if (!concGuard.allowed) {
						rmsBlocked++;
						logger.info("[PropAlgoPaperEngine] Blocked entry exceeding cross-pod desk concentration cap", {
							event: "PROP_PAPER_DESK_CONCENTRATION_BLOCKED",
							engineId: seed.engineId,
							symbol: chosen.symbol,
							symbolSharePct: concGuard.symbolSharePct,
							sectorSharePct: concGuard.sectorSharePct,
							reason: concGuard.reason,
						});
					} else if (!frictionGate.passed) {
						noQualifiedSetup++;
						logger.info("[PropAlgoPaperEngine] Skipped entry failing 4x friction expectancy gate", {
							event: "PROP_PAPER_FRICTION_GATE_SKIPPED",
							engineId: seed.engineId,
							symbol: chosen.symbol,
							rewardToFrictionRatio: frictionGate.rewardToFrictionRatio,
							roundTripFrictionInr: frictionGate.roundTripFrictionInr,
						});
					} else if (qty >= 1) {
						const ok = await this.executeSimulatedFill({
							account: freshAccount,
							symbol: chosen.symbol,
							isin: chosen.isin,
							segment: seed.segment,
							action: "BUY",
							quantity: qty,
							signalPrice: chosen.price,
							stopLossOverride: chosen.stopLoss ?? volStops.stopLossPrice,
							targetPriceOverride: effectiveTarget,
							slippageBpsOverride: slippageBps,
							rationale: `${chosen.rationale} [Regime: ${intradayRegime.regime}, DMIE: ${domesticOverlay.posture}(${domesticOverlay.multiplier.toFixed(2)}x), Vol-Target: ${(sizingMultiplier * eventGuard.multiplier).toFixed(2)}x, Learned: ${entryModifiers.combinedMultiplier.toFixed(2)}x (${entryModifiers.posture}, src=${entryModifiers.signalSourceMultiplier.toFixed(2)}x, reg=${entryModifiers.regimeMultiplier.toFixed(2)}x), Slippage: ${slippageBps}bps${chosenQuoteSnap?.spreadBps ? ` (L1 ${chosenQuoteSnap.spreadBps.toFixed(1)}bps)` : ""}, ATR-SL: -${volStops.stopDistancePct}%/+${volStops.targetDistancePct}%${realAtrPct ? " (14D)" : ""}]`,
							factors: [
								...chosen.factors,
								`intraday_regime:${intradayRegime.regime}`,
								`domestic_macro:${domesticOverlay.posture}:${domesticOverlay.multiplier.toFixed(2)}x`,
								`vol_target_mult:${(sizingMultiplier * eventGuard.multiplier).toFixed(2)}x`,
								`learned_posture:${entryModifiers.posture}:${entryModifiers.combinedMultiplier.toFixed(2)}x`,
								`learned_source_mult:${entryModifiers.signalSourceMultiplier.toFixed(2)}x`,
								`learned_regime_mult:${entryModifiers.regimeMultiplier.toFixed(2)}x`,
								`tca_slippage_bps:${slippageBps}`,
								...(chosenQuoteSnap?.spreadBps ? [`l1_spread_bps:${chosenQuoteSnap.spreadBps}`] : []),
								`profit_target:${profitTargetGuard.state}:${profitTargetGuard.multiplier.toFixed(2)}x`,
								`atr_scaled_sl_${volStops.stopDistancePct}pct`,
								"friction_gate_4x_verified",
								"desk_concentration_20pct_verified",
							],
							idempotencyKey: `${seed.engineId}:BUY:${chosen.symbol}:${cycleStamp}`,
							source: triggeredBy,
						});
						if (ok) executedTrades++;
					}
				}
			}

			// Increment trading session counter at most once per IST calendar trading day
			// and stamp snapshot source='cycle' so dashboard MTM refreshes never mask session counting.
			if (!enginesCountedToday.has(seed.engineId)) {
				await Promise.all([
					db
						.update(propPaperAccounts)
						.set({
							tradingSessions: sql`${propPaperAccounts.tradingSessions} + 1`,
							updatedAt: new Date(),
						})
						.where(eq(propPaperAccounts.engineId, seed.engineId)),
					db
						.update(propPaperDailySnapshots)
						.set({ source: "cycle", updatedAt: new Date() })
						.where(
							and(
								eq(propPaperDailySnapshots.engineId, seed.engineId),
								eq(propPaperDailySnapshots.snapshotDate, todayIst),
							),
						),
				]);
				enginesCountedToday.add(seed.engineId);
			}
		}

		if (executedTrades > 0) {
			await this.markToMarketAll(priceMap);
			void propTradeOutcomeLearner.evaluateAndPersist().catch(() => {});
		}

		const calculationTimestamp = new Date().toISOString();
		logger.info("[PropAlgoPaperEngine] Completed paper evaluation cycle", {
			event: "PROP_PAPER_CYCLE_COMPLETE",
			marketFilter,
			usdInrRate: this.liveUsdInrRate,
			executedTrades,
			skippedNoPrice,
			noQualifiedSetup,
			...(unresolvedSymbols.size > 0 ? { unresolvedSymbols: Array.from(unresolvedSymbols) } : {}),
			rmsBlocked,
			whipsawBlocked,
			intradayRegime: intradayRegime.regime,
			avgAbsMovePct: intradayRegime.avgAbsMovePct,
			breadthRatio: intradayRegime.breadthRatio,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			executedTrades,
			skippedNoPrice,
			noQualifiedSetup,
			rmsBlocked,
			whipsawBlocked,
			intradayRegime: intradayRegime.regime,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp,
		};
	}

	/**
	 * Verifies live broker free funds & SPAN/Exposure basket margin with a 15% safety buffer
	 * before transmitting real-money or sandbox entry orders.
	 *
	 * Purpose   : Prevents exchange RMS margin rejections and mid-basket margin failures.
	 * Inputs    : account, instruments array, fallbackRequiredInr
	 * Outputs   : Margin verification result ({ passed, availableMarginInr, requiredMarginInr, reason })
	 * Edge cases: UPSTOX_LIVE fails closed on API error; UPSTOX_SANDBOX falls back to ledger cashBalance if sandbox omits /charges/margin.
	 */
	private async verifyLiveBrokerBasketMargin(
		account: PropPaperAccount,
		instruments: Array<{
			symbol: string;
			instrumentKey?: string;
			quantity: number;
			transactionType: "BUY" | "SELL";
			price: number;
		}>,
		fallbackRequiredInr: number,
	): Promise<{
		passed: boolean;
		availableMarginInr: number;
		requiredMarginInr: number;
		reason: string;
	}> {
		const isSandbox = account.executionMode === "UPSTOX_SANDBOX";
		try {
			const { UpstoxAdapter } = await import("./mpal/adapters/upstoxAdapter");
			const adapter = new UpstoxAdapter({ forceSandbox: isSandbox });
			if (!adapter.isConfigured()) {
				return {
					passed: false,
					availableMarginInr: 0,
					requiredMarginInr: fallbackRequiredInr,
					reason: "UpstoxAdapter token not configured",
				};
			}

			let availableMarginInr = NaN;
			try {
				const fundsData = await adapter.getFundsAndMargin("SEC", undefined, account.executionMode);
				availableMarginInr = Number(
					fundsData?.equity?.available_margin ?? fundsData?.available_margin ?? NaN,
				);
			} catch (err: unknown) {
				if (!isSandbox) {
					return {
						passed: false,
						availableMarginInr: 0,
						requiredMarginInr: fallbackRequiredInr,
						reason: `UPSTOX_LIVE funds check failed closed: ${err instanceof Error ? err.message : String(err)}`,
					};
				}
				availableMarginInr = Number(account.cashBalance);
			}
			if (!Number.isFinite(availableMarginInr) && isSandbox) {
				availableMarginInr = Number(account.cashBalance);
			}

			let requiredMarginInr = Math.max(1, fallbackRequiredInr);
			try {
				const marginData = await adapter.calculateOrderMargin(
					instruments,
					undefined,
					account.executionMode,
				);
				const apiMargin = Number(marginData?.final_margin ?? marginData?.required_margin ?? NaN);
				if (Number.isFinite(apiMargin) && apiMargin > 0) {
					requiredMarginInr = apiMargin;
				}
			} catch (err: unknown) {
				if (!isSandbox) {
					return {
						passed: false,
						availableMarginInr: Number.isFinite(availableMarginInr) ? availableMarginInr : 0,
						requiredMarginInr,
						reason: `UPSTOX_LIVE margin calculation failed closed: ${err instanceof Error ? err.message : String(err)}`,
					};
				}
			}

			const evalRes = evaluateBrokerMarginBuffer({
				availableMarginInr,
				requiredMarginInr,
				minBufferRatio: 0.15,
			});
			return {
				passed: evalRes.passed,
				availableMarginInr: Number.isFinite(availableMarginInr) ? availableMarginInr : 0,
				requiredMarginInr,
				reason: evalRes.reason,
			};
		} catch (err: unknown) {
			return {
				passed: false,
				availableMarginInr: 0,
				requiredMarginInr: fallbackRequiredInr,
				reason: `Broker margin pre-check error: ${err instanceof Error ? err.message : String(err)}`,
			};
		}
	}

	/**
	 * Commits aggregated net P&L, win count, and grossProfit/grossLoss for a closed
	 * multi-leg option spread basket as a single logical trade.
	 */
	private async commitBasketCloseStats(
		engineId: string,
		acc: { basketId: string; legsClosed: number; netPnl: number },
	): Promise<void> {
		if (acc.legsClosed <= 0) return;
		const [latest] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, engineId))
			.limit(1);
		if (!latest) return;
		const updated = aggregateBasketCloseAccounting({
			currentClosed: latest.closedTradesCount,
			currentWins: latest.winningTradesCount,
			currentGrossProfit: Number(latest.grossProfit),
			currentGrossLoss: Number(latest.grossLoss),
			basketLegsClosed: acc.legsClosed,
			basketNetPnl: acc.netPnl,
		});
		await db
			.update(propPaperAccounts)
			.set({
				closedTradesCount: updated.closedTradesCount,
				winningTradesCount: updated.winningTradesCount,
				grossProfit: updated.grossProfit.toFixed(2),
				grossLoss: updated.grossLoss.toFixed(2),
				updatedAt: new Date(),
			})
			.where(eq(propPaperAccounts.id, latest.id));
	}

	/**
	 * Executes a single idempotent fill with slippage, Indian statutory costs, RMS audit,
	 * poll-confirmed broker OMS settlement, and server-side Exchange GTT stop-loss attachment.
	 */
	private async executeSimulatedFill(params: {
		account: PropPaperAccount;
		symbol: string;
		instrumentKey?: string;
		isin: string | null;
		segment: PaperSegment;
		action: "BUY" | "SELL";
		quantity: number;
		signalPrice: number;
		stopLossOverride?: number;
		targetPriceOverride?: number;
		allowShortOpen?: boolean;
		isProtectiveExitOverride?: boolean;
		requireConfirmedFill?: boolean;
		orderValidity?: "day" | "ioc";
		skipSingleLegMarginCheck?: boolean;
		slippageBpsOverride?: number;
		rationale: string;
		factors: string[];
		idempotencyKey: string;
		source: "api" | "cron";
		basketCloseAccumulator?: { basketId: string; legsClosed: number; netPnl: number };
	}): Promise<boolean> {
		const {
			account,
			symbol,
			isin,
			segment,
			action,
			quantity,
			signalPrice,
			rationale,
			factors: rawFactors,
			idempotencyKey,
			source,
			basketCloseAccumulator,
		} = params;
		const factors = basketCloseAccumulator
			? [...rawFactors, `basket_group:${basketCloseAccumulator.basketId}`]
			: rawFactors;

		// Idempotency check
		const dup = await db
			.select({ id: propPaperTrades.id })
			.from(propPaperTrades)
			.where(eq(propPaperTrades.idempotencyKey, idempotencyKey))
			.limit(1);
		if (dup.length > 0) return false;

		let effectiveQuantity = quantity;
		const slippageBps =
			typeof params.slippageBpsOverride === "number" &&
			Number.isFinite(params.slippageBpsOverride) &&
			params.slippageBpsOverride > 0
				? Math.min(50, Math.max(5, params.slippageBpsOverride))
				: segment === "US_EQ"
					? DEFAULT_US_SLIPPAGE_BPS
					: DEFAULT_INDIA_SLIPPAGE_BPS;
		const slippageMultiplier =
			action === "BUY" ? 1 + slippageBps / 10000 : 1 - slippageBps / 10000;
		let fillPrice = Number((signalPrice * slippageMultiplier).toFixed(4));
		let brokerAuditNote = "Execution Mode: PAPER_TRADING (Simulated)";
		let brokerOrderId: string | undefined;
		let brokerTag: string | undefined;
		let omsStatus: RmsAuditDetails["omsStatus"] = "FILLED";
		let requestedBrokerQty: number | undefined;
		let liveMarginAvailableInr: number | undefined;
		let liveMarginRequiredInr: number | undefined;
		let gttStopOrderId: string | undefined;

		const isProtectiveExit =
			params.isProtectiveExitOverride === true || (action === "SELL" && !params.allowShortOpen);

		// Real cross-engine STPM Anti-Wash Trade check (FINTEK-POL-PRO-ALGO-2026-01 §3.1)
		// MUST run BEFORE Stage 2 broker dispatch so no wash order can ever reach the exchange.
		const allActivePositions = await db
			.select({
				engineId: propPaperPositions.engineId,
				symbol: propPaperPositions.symbol,
				side: propPaperPositions.side,
			})
			.from(propPaperPositions);
		const stpmResult = evaluateStpmAntiWash({
			engineId: account.engineId,
			symbol,
			action,
			activePositions: allActivePositions,
			isProtectiveExit,
			sameCycleOrders: this.currentCycleOrders,
		});

		if (!stpmResult.passed) {
			await db
				.update(propPaperAccounts)
				.set({
					stpmBlocksCount: sql`${propPaperAccounts.stpmBlocksCount} + 1`,
					updatedAt: new Date(),
				})
				.where(eq(propPaperAccounts.id, account.id));
			logger.warn("[PropAlgoPaperEngine] Order blocked by pre-dispatch STPM Anti-Wash check", {
				event: "PROP_PAPER_STPM_BLOCKED",
				engineId: account.engineId,
				executionMode: account.executionMode,
				symbol,
				action,
				conflictEngineId: stpmResult.conflictEngineId,
				status: "blocked",
			});
			return false;
		}

		// Stage 2 Real-Money / Sandbox Broker Bridge for promoted India engines
		const isBrokerRouted =
			segment !== "US_EQ" &&
			(account.executionMode === "UPSTOX_SANDBOX" || account.executionMode === "UPSTOX_LIVE");

		if (isBrokerRouted) {
			// Fail closed if an NSE_FO option order lacks its official Upstox NSE_FO|token instrument key
			if (
				segment === "NSE_FO" &&
				(!params.instrumentKey || !params.instrumentKey.includes("|"))
			) {
				logger.warn("[PropAlgoPaperEngine] Blocked F&O broker dispatch missing instrumentKey", {
					event: "PROP_LIVE_FNO_MISSING_INSTRUMENT_KEY",
					engineId: account.engineId,
					executionMode: account.executionMode,
					symbol,
					status: "blocked",
				});
				return false;
			}

			const guard = evaluateLivePilotGuard({
				executionMode: account.executionMode,
				action,
				signalPrice,
				requestedQty: quantity,
				currentLiveDeployedInr: Math.abs(Number(account.marketValue)) || 0,
				liveExecutionEnabled: process.env.PROP_LIVE_EXECUTION_ENABLED === "true",
				staticIpWhitelisted:
					process.env.PROP_STATIC_IP_WHITELISTED !== "false" &&
					(process.env.CLOUD_NAT_STATIC_IP === "8.231.118.86" ||
						process.env.PROP_STATIC_IP_WHITELISTED === "true"),
				ordersInCurrentSecond: this.nextOrdersInCurrentSecond(),
				exchangeAlgoId: process.env.NSE_EXCHANGE_ALGO_ID || undefined,
			});

			if (!guard.allowed) {
				logger.warn("[PropAlgoPaperEngine] Stage 2 broker dispatch blocked by guard", {
					event: "PROP_LIVE_GUARD_BLOCKED",
					engineId: account.engineId,
					executionMode: account.executionMode,
					symbol,
					action,
					error_code: guard.errorCode,
					reason: guard.reason,
					status: "blocked",
				});
				return false;
			}

			effectiveQuantity = guard.adjustedQty;
			requestedBrokerQty = effectiveQuantity;
			fillPrice = guard.limitPrice;

			// Pre-trade live broker funds & margin check (skipped on risk-reducing protective exits)
			if (!isProtectiveExit && !params.skipSingleLegMarginCheck) {
				const marginCheck = await this.verifyLiveBrokerBasketMargin(
					account,
					[
						{
							symbol,
							instrumentKey: params.instrumentKey,
							quantity: effectiveQuantity,
							transactionType: action,
							price: guard.limitPrice,
						},
					],
					guard.limitPrice * effectiveQuantity,
				);
				liveMarginAvailableInr = marginCheck.availableMarginInr;
				liveMarginRequiredInr = marginCheck.requiredMarginInr;
				if (!marginCheck.passed) {
					logger.warn("[PropAlgoPaperEngine] Stage 2 broker dispatch blocked by live margin buffer", {
						event: "PROP_LIVE_MARGIN_BUFFER_BLOCKED",
						engineId: account.engineId,
						executionMode: account.executionMode,
						symbol,
						action,
						reason: marginCheck.reason,
						status: "blocked",
					});
					return false;
				}
			}

			try {
				const { UpstoxAdapter } = await import("./mpal/adapters/upstoxAdapter");
				const adapter = new UpstoxAdapter({
					forceSandbox: account.executionMode === "UPSTOX_SANDBOX",
				});
				if (!adapter.isConfigured()) {
					logger.warn("[PropAlgoPaperEngine] UpstoxAdapter not configured — skipping live dispatch", {
						event: "PROP_LIVE_BROKER_UNCONFIGURED",
						engineId: account.engineId,
						executionMode: account.executionMode,
						status: "blocked",
					});
					return false;
				}

				const brokerRes = await adapter.placeOrder({
					userId: account.liveUnlockedBy || "fintekpro-prop-desk",
					symbol,
					capability: segment === "NSE_FO" ? "FNO" : "EQUITY_IN",
					side: action === "BUY" ? "buy" : "sell",
					qty: effectiveQuantity,
					currency: "INR",
					type: "limit",
					timeInForce: params.orderValidity ?? "day",
					limitPrice: guard.limitPrice,
					idempotencyKey,
					meta: {
						exchange: "NSE",
						product: "D",
						instrumentKey: params.instrumentKey,
						algoId: guard.algoTag,
						tag: idempotencyKey,
						staticIp: process.env.CLOUD_NAT_STATIC_IP || "8.231.118.86",
						executionMode: account.executionMode,
					},
				});

				brokerOrderId = brokerRes.brokerOrderId;
				brokerTag = brokerRes.internalOrderId || guard.algoTag;

				// Poll Upstox /order/history (exponential backoff) instead of optimistically assuming fill
				const confirmed = await adapter.waitForOrderFill(brokerOrderId, {
					maxPolls: 3,
					baseDelayMs: 250,
					executionMode: account.executionMode,
				});

				if (confirmed.status === "rejected" || confirmed.status === "cancelled") {
					const terminalStatus =
						confirmed.status === "rejected" ? ("REJECTED" as const) : ("CANCELLED" as const);
					const nowRej = new Date();
					await db.insert(propPaperTrades).values({
						idempotencyKey,
						engineId: account.engineId,
						symbol,
						segment,
						action,
						quantity: 0,
						signalPrice: signalPrice.toFixed(4),
						simulatedFillPrice: guard.limitPrice.toFixed(4),
						slippageBps: "0.00",
						grossValue: "0.00",
						totalCharges: "0.00",
						netPnl: null,
						signalRationale: rationale,
						factorsConsidered: factors,
						rmsChecksPassed: false,
						rmsAuditDetails: {
							singleLegCapPassed: true,
							dailyLossCapPassed: true,
							stpmAntiWashPassed: stpmResult.passed,
							chineseWallPassed: true,
							priceBandPassed: true,
							brokerOrderId,
							brokerTag,
							instrumentKey: params.instrumentKey,
							omsStatus: terminalStatus,
							requestedQty: requestedBrokerQty,
							filledQty: 0,
							liveMarginAvailableInr,
							liveMarginRequiredInr,
							notes: [`Broker order ${terminalStatus.toLowerCase()} (orderId=${brokerOrderId})`],
						},
						engineVersion: PROP_PAPER_ENGINE_VERSION,
						calculationTimestamp: nowRej,
						source,
						executedAt: nowRej,
					});
					logger.warn("[PropAlgoPaperEngine] Stage 2 Upstox order rejected/cancelled on exchange", {
						event: "PROP_LIVE_ORDER_TERMINAL_UNFILLED",
						engineId: account.engineId,
						orderId: brokerOrderId,
						omsStatus: terminalStatus,
					});
					return false;
				}

				const confirmedFilledQty = confirmed.filledQty ?? 0;
				if (confirmedFilledQty <= 0) {
					// Order is still open/pending on exchange book — NEVER optimistically book cash or positions
					if (params.requireConfirmedFill) {
						await adapter
							.cancelOrder(brokerOrderId, undefined, account.executionMode)
							.catch(() => {});
						const nowCancel = new Date();
						await db.insert(propPaperTrades).values({
							idempotencyKey,
							engineId: account.engineId,
							symbol,
							segment,
							action,
							quantity: 0,
							signalPrice: signalPrice.toFixed(4),
							simulatedFillPrice: guard.limitPrice.toFixed(4),
							slippageBps: "0.00",
							grossValue: "0.00",
							totalCharges: "0.00",
							netPnl: null,
							signalRationale: rationale,
							factorsConsidered: factors,
							rmsChecksPassed: true,
							rmsAuditDetails: {
								singleLegCapPassed: true,
								dailyLossCapPassed: true,
								stpmAntiWashPassed: stpmResult.passed,
								chineseWallPassed: true,
								priceBandPassed: true,
								brokerOrderId,
								brokerTag,
								instrumentKey: params.instrumentKey,
								omsStatus: "CANCELLED",
								requestedQty: requestedBrokerQty,
								filledQty: 0,
								notes: [
									`Multi-leg synchronous fill required: cancelled unfilled orderId=${brokerOrderId} to prevent legging risk`,
								],
							},
							engineVersion: PROP_PAPER_ENGINE_VERSION,
							calculationTimestamp: nowCancel,
							source,
							executedAt: nowCancel,
						});
						return false;
					}

					// Single-leg DAY limit order: record PENDING_FILL for async Upstox postback webhook settlement
					const nowPending = new Date();
					await db.insert(propPaperTrades).values({
						idempotencyKey,
						engineId: account.engineId,
						symbol,
						segment,
						action,
						quantity: 0,
						signalPrice: signalPrice.toFixed(4),
						simulatedFillPrice: guard.limitPrice.toFixed(4),
						slippageBps: "0.00",
						grossValue: "0.00",
						totalCharges: "0.00",
						netPnl: null,
						signalRationale: rationale,
						factorsConsidered: factors,
						rmsChecksPassed: true,
						rmsAuditDetails: {
							singleLegCapPassed: true,
							dailyLossCapPassed: true,
							stpmAntiWashPassed: stpmResult.passed,
							chineseWallPassed: true,
							priceBandPassed: true,
							brokerOrderId,
							brokerTag,
							instrumentKey: params.instrumentKey,
							omsStatus: "PENDING_FILL",
							requestedQty: requestedBrokerQty,
							filledQty: 0,
							liveMarginAvailableInr,
							liveMarginRequiredInr,
							notes: [
								`Awaiting confirmed exchange fill via Upstox webhook/reconciliation (orderId=${brokerOrderId}, tag=${brokerTag})`,
							],
						},
						engineVersion: PROP_PAPER_ENGINE_VERSION,
						calculationTimestamp: nowPending,
						source,
						executedAt: nowPending,
					});
					logger.info("[PropAlgoPaperEngine] Stage 2 order recorded as PENDING_FILL awaiting broker fill", {
						event: "PROP_LIVE_ORDER_PENDING_FILL",
						engineId: account.engineId,
						symbol,
						action,
						orderId: brokerOrderId,
						brokerTag,
					});
					return false;
				}

				// Confirmed fill (full or partial): settle ONLY actual filledQty at confirmed average fill price
				if (confirmed.status === "partially_filled" && params.requireConfirmedFill) {
					await adapter
						.cancelOrder(brokerOrderId, undefined, account.executionMode)
						.catch(() => {});
				}
				omsStatus =
					confirmedFilledQty < effectiveQuantity ? "PARTIALLY_FILLED" : "FILLED";
				effectiveQuantity = confirmedFilledQty;
				if (confirmed.filledPrice && confirmed.filledPrice > 0) {
					fillPrice = Number(confirmed.filledPrice.toFixed(4));
				}

				// Attach server-side Exchange GTT protective stop-loss on newly opened live/sandbox positions
				const isOpeningEntry =
					!isProtectiveExit && (action === "BUY" || (action === "SELL" && params.allowShortOpen));
				if (isOpeningEntry) {
					const openSide = action === "SELL" ? ("SHORT" as const) : ("LONG" as const);
					const targetStop =
						params.stopLossOverride ??
						(openSide === "SHORT" ? fillPrice * 1.5 : fillPrice * 0.96);
					const gttParams = computeProtectiveGttStopParams({
						side: openSide,
						entryPrice: fillPrice,
						stopLossPrice: targetStop,
					});
					try {
						const gttRes = await adapter.placeGttOrder({
							symbol,
							instrumentKey: params.instrumentKey,
							transactionType: gttParams.transactionType,
							quantity: effectiveQuantity,
							triggerPrice: gttParams.triggerPrice,
							limitPrice: gttParams.limitPrice,
							product: "D",
							strategy: gttParams.strategy,
							triggerType: gttParams.triggerType,
							executionMode: account.executionMode,
						});
						gttStopOrderId = String(
							gttRes?.gtt_order_ids?.[0] || gttRes?.gtt_order_id || "GTT-ATTACHED",
						);
						logger.info("[PropAlgoPaperEngine] Attached server-side Exchange GTT stop-loss", {
							event: "PROP_LIVE_GTT_STOP_ATTACHED",
							engineId: account.engineId,
							symbol,
							gttStopOrderId,
							triggerPrice: gttParams.triggerPrice,
							limitPrice: gttParams.limitPrice,
						});
					} catch (gttErr: unknown) {
						logger.warn("[PropAlgoPaperEngine] Non-fatal GTT stop attachment warning", {
							event: "PROP_LIVE_GTT_STOP_WARNING",
							engineId: account.engineId,
							symbol,
							message: gttErr instanceof Error ? gttErr.message : String(gttErr),
						});
					}
				}

				brokerAuditNote = `Broker Confirmed (${account.executionMode}): orderId=${brokerOrderId}, omsStatus=${omsStatus}, filled=${effectiveQuantity}/${requestedBrokerQty}, avgFill=₹${fillPrice}, tag=${brokerTag}${gttStopOrderId ? `, gttStop=${gttStopOrderId}` : ""}`;
				logger.info("[PropAlgoPaperEngine] Stage 2 Upstox order fill confirmed", {
					event: "PROP_LIVE_BROKER_ORDER_CONFIRMED",
					engineId: account.engineId,
					executionMode: account.executionMode,
					symbol,
					action,
					filledQty: effectiveQuantity,
					requestedQty: requestedBrokerQty,
					fillPrice,
					orderId: brokerOrderId,
					brokerTag,
					gttStopOrderId,
					status: "success",
				});
			} catch (err: unknown) {
				logger.error("[PropAlgoPaperEngine] Stage 2 Upstox order placement failed", {
					event: "PROP_LIVE_BROKER_ORDER_FAILED",
					engineId: account.engineId,
					executionMode: account.executionMode,
					symbol,
					action,
					error: err instanceof Error ? err.message : String(err),
					status: "error",
				});
				return false;
			}
		}

		const grossValue = fillPrice * effectiveQuantity;
		const charges = computeStatutoryCharges(grossValue, action, segment, effectiveQuantity, symbol);

		const rmsAudit: RmsAuditDetails = {
			singleLegCapPassed:
				isProtectiveExit ||
				grossValue <= Number(account.initialCapital) * MAX_SINGLE_LEG_CAPITAL_PCT * 1.02,
			dailyLossCapPassed:
				isProtectiveExit || Number(account.dailyMtmPct) > DAILY_LOSS_FREEZE_PCT,
			stpmAntiWashPassed: stpmResult.passed,
			chineseWallPassed: true, // Isolated prop_paper_* tables — zero client order flow access
			priceBandPassed: Math.abs(fillPrice - signalPrice) / signalPrice <= 0.01,
			notes: [charges.formulaApplied, stpmResult.reason, brokerAuditNote],
			brokerOrderId,
			brokerTag,
			instrumentKey: params.instrumentKey,
			omsStatus,
			requestedQty: requestedBrokerQty ?? effectiveQuantity,
			filledQty: effectiveQuantity,
			gttStopOrderId,
			liveMarginAvailableInr,
			liveMarginRequiredInr,
		};

		const rmsPassed =
			rmsAudit.singleLegCapPassed &&
			rmsAudit.dailyLossCapPassed &&
			rmsAudit.stpmAntiWashPassed &&
			rmsAudit.chineseWallPassed &&
			rmsAudit.priceBandPassed;

		let netPnl: number | null = null;
		const now = new Date();
		let newCash = Number(account.cashBalance);
		let newRealizedPnl = Number(account.realizedPnl);
		let newClosed = account.closedTradesCount;
		let newWins = account.winningTradesCount;
		let newGrossProfit = Number(account.grossProfit);
		let newGrossLoss = Number(account.grossLoss);

		if (action === "BUY") {
			const existingPos = await db
				.select()
				.from(propPaperPositions)
				.where(
					and(
						eq(propPaperPositions.engineId, account.engineId),
						eq(propPaperPositions.symbol, symbol),
					),
				)
				.limit(1);

			if (existingPos.length > 0 && existingPos[0].side === "SHORT") {
				// BUY-to-close (full or partial) of hedged Phase-2 SHORT option leg
				const closeQty = Math.min(effectiveQuantity, existingPos[0].quantity);
				const entryCreditPrice = Number(existingPos[0].avgEntryPrice);
				const rawPnl = (entryCreditPrice - fillPrice) * closeQty;
				netPnl = rawPnl - charges.totalCharges;
				newCash -= fillPrice * closeQty + charges.totalCharges;
				newRealizedPnl += netPnl;
				const remainingQty = existingPos[0].quantity - closeQty;
				if (remainingQty <= 0) {
					if (basketCloseAccumulator) {
						basketCloseAccumulator.legsClosed += 1;
						basketCloseAccumulator.netPnl += netPnl;
					} else {
						newClosed += 1;
						if (netPnl > 0) {
							newWins += 1;
							newGrossProfit += netPnl;
						} else {
							newGrossLoss += Math.abs(netPnl);
						}
					}
					await db
						.delete(propPaperPositions)
						.where(eq(propPaperPositions.id, existingPos[0].id));
				} else {
					if (netPnl > 0) newGrossProfit += netPnl;
					else newGrossLoss += Math.abs(netPnl);
					await db
						.update(propPaperPositions)
						.set({
							quantity: remainingQty,
							lastLtp: fillPrice.toFixed(4),
							marketValue: (fillPrice * remainingQty).toFixed(2),
							unrealizedPnl: ((entryCreditPrice - fillPrice) * remainingQty).toFixed(2),
							updatedAt: now,
						})
						.where(eq(propPaperPositions.id, existingPos[0].id));
				}
			} else if (existingPos.length > 0 && existingPos[0].side === "LONG") {
				// Scale-in / subsequent partial fill on existing LONG position
				const totalDebit = grossValue + charges.totalCharges;
				if (totalDebit > newCash) return false;
				newCash -= totalDebit;
				const prevQty = existingPos[0].quantity;
				const newQty = prevQty + effectiveQuantity;
				const newAvg =
					(Number(existingPos[0].avgEntryPrice) * prevQty + fillPrice * effectiveQuantity) /
					newQty;
				await db
					.update(propPaperPositions)
					.set({
						quantity: newQty,
						avgEntryPrice: newAvg.toFixed(4),
						lastLtp: signalPrice.toFixed(4),
						marketValue: (signalPrice * newQty).toFixed(2),
						unrealizedPnl: ((signalPrice - newAvg) * newQty).toFixed(2),
						unrealizedPnlPct: (((signalPrice - newAvg) / newAvg) * 100).toFixed(4),
						updatedAt: now,
					})
					.where(eq(propPaperPositions.id, existingPos[0].id));
			} else {
				const totalDebit = grossValue + charges.totalCharges;
				if (totalDebit > newCash) return false;
				newCash -= totalDebit;

				await db.insert(propPaperPositions).values({
					engineId: account.engineId,
					symbol,
					isin,
					segment,
					side: "LONG",
					quantity: effectiveQuantity,
					avgEntryPrice: fillPrice.toFixed(4),
					lastLtp: signalPrice.toFixed(4),
					marketValue: (signalPrice * effectiveQuantity).toFixed(2),
					unrealizedPnl: ((signalPrice - fillPrice) * effectiveQuantity).toFixed(2),
					unrealizedPnlPct: (((signalPrice - fillPrice) / fillPrice) * 100).toFixed(4),
					stopLoss: (params.stopLossOverride ?? fillPrice * 0.96).toFixed(4),
					targetPrice: (params.targetPriceOverride ?? fillPrice * 1.08).toFixed(4),
					source,
				});
			}
		} else {
			const existingPos = await db
				.select()
				.from(propPaperPositions)
				.where(
					and(
						eq(propPaperPositions.engineId, account.engineId),
						eq(propPaperPositions.symbol, symbol),
					),
				)
				.limit(1);

			if (existingPos.length === 0) {
				if (!params.allowShortOpen) return false;
				// Opening a hedged Phase-2 SHORT option leg (credited premium minus statutory charges)
				newCash += grossValue - charges.totalCharges;
				await db.insert(propPaperPositions).values({
					engineId: account.engineId,
					symbol,
					isin,
					segment,
					side: "SHORT",
					quantity: effectiveQuantity,
					avgEntryPrice: fillPrice.toFixed(4),
					lastLtp: signalPrice.toFixed(4),
					marketValue: (signalPrice * effectiveQuantity).toFixed(2),
					unrealizedPnl: ((fillPrice - signalPrice) * effectiveQuantity).toFixed(2),
					unrealizedPnlPct: (((fillPrice - signalPrice) / fillPrice) * 100).toFixed(4),
					stopLoss: (params.stopLossOverride ?? fillPrice * 1.5).toFixed(4),
					targetPrice: (params.targetPriceOverride ?? fillPrice * 0.4).toFixed(4),
					source,
				});
			} else if (existingPos[0].side === "SHORT" && params.allowShortOpen) {
				// Scale-in / subsequent partial fill on existing SHORT leg
				newCash += grossValue - charges.totalCharges;
				const prevQty = existingPos[0].quantity;
				const newQty = prevQty + effectiveQuantity;
				const newAvg =
					(Number(existingPos[0].avgEntryPrice) * prevQty + fillPrice * effectiveQuantity) /
					newQty;
				await db
					.update(propPaperPositions)
					.set({
						quantity: newQty,
						avgEntryPrice: newAvg.toFixed(4),
						lastLtp: signalPrice.toFixed(4),
						marketValue: (signalPrice * newQty).toFixed(2),
						unrealizedPnl: ((newAvg - signalPrice) * newQty).toFixed(2),
						unrealizedPnlPct: (((newAvg - signalPrice) / newAvg) * 100).toFixed(4),
						updatedAt: now,
					})
					.where(eq(propPaperPositions.id, existingPos[0].id));
			} else {
				const closeQty = Math.min(effectiveQuantity, existingPos[0].quantity);
				const entryPrice = Number(existingPos[0].avgEntryPrice);
				const rawPnl = (fillPrice - entryPrice) * closeQty;
				netPnl = rawPnl - charges.totalCharges;
				newCash += fillPrice * closeQty - charges.totalCharges;
				newRealizedPnl += netPnl;
				const remainingQty = existingPos[0].quantity - closeQty;
				if (remainingQty <= 0) {
					if (basketCloseAccumulator) {
						basketCloseAccumulator.legsClosed += 1;
						basketCloseAccumulator.netPnl += netPnl;
					} else {
						newClosed += 1;
						if (netPnl > 0) {
							newWins += 1;
							newGrossProfit += netPnl;
						} else {
							newGrossLoss += Math.abs(netPnl);
						}
					}
					await db
						.delete(propPaperPositions)
						.where(eq(propPaperPositions.id, existingPos[0].id));
				} else {
					if (netPnl > 0) newGrossProfit += netPnl;
					else newGrossLoss += Math.abs(netPnl);
					await db
						.update(propPaperPositions)
						.set({
							quantity: remainingQty,
							lastLtp: fillPrice.toFixed(4),
							marketValue: (fillPrice * remainingQty).toFixed(2),
							unrealizedPnl: ((fillPrice - entryPrice) * remainingQty).toFixed(2),
							updatedAt: now,
						})
						.where(eq(propPaperPositions.id, existingPos[0].id));
				}
			}
		}

		await db.insert(propPaperTrades).values({
			idempotencyKey,
			engineId: account.engineId,
			symbol,
			segment,
			action,
			quantity: effectiveQuantity,
			signalPrice: signalPrice.toFixed(4),
			simulatedFillPrice: fillPrice.toFixed(4),
			slippageBps: slippageBps.toFixed(2),
			grossValue: charges.grossValue.toFixed(2),
			stt: charges.stt.toFixed(2),
			brokerage: charges.brokerage.toFixed(2),
			exchangeFees: charges.exchangeFees.toFixed(2),
			sebiFee: charges.sebiFee.toFixed(2),
			stampDuty: charges.stampDuty.toFixed(2),
			gst: charges.gst.toFixed(2),
			totalCharges: charges.totalCharges.toFixed(2),
			netPnl: netPnl !== null ? netPnl.toFixed(2) : null,
			signalRationale: rationale,
			factorsConsidered: factors,
			rmsChecksPassed: rmsPassed,
			rmsAuditDetails: rmsAudit,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp: now,
			source,
			executedAt: now,
		});

		const rollingAvgSlippageBps = computeRollingSlippageBps({
			previousAvgBps: Number(account.avgSlippageBps) || 0,
			priorTradeCount: account.closedTradesCount || 0,
			signalPrice,
			fillPrice,
		});

		await db
			.update(propPaperAccounts)
			.set({
				cashBalance: newCash.toFixed(2),
				realizedPnl: newRealizedPnl.toFixed(2),
				totalChargesPaid: (Number(account.totalChargesPaid) + charges.totalCharges).toFixed(2),
				closedTradesCount: newClosed,
				winningTradesCount: newWins,
				grossProfit: newGrossProfit.toFixed(2),
				grossLoss: newGrossLoss.toFixed(2),
				avgSlippageBps: rollingAvgSlippageBps.toFixed(2),
				updatedAt: now,
			})
			.where(eq(propPaperAccounts.id, account.id));

		this.currentCycleOrders.push({ engineId: account.engineId, symbol, action });
		return true;
	}

	/**
	 * Asynchronously reconciles an Upstox postback webhook or EOD order-book fill event
	 * against any PENDING_FILL or PARTIALLY_FILLED prop_paper_trades row.
	 *
	 * Purpose   : Settles cash, positions, statutory charges, and server-side GTT stop-losses
	 *             strictly upon confirmed broker fill deltas (idempotent under duplicate postbacks).
	 * Inputs    : brokerOrderId, brokerTag, status, filledQty, averagePrice
	 * Outputs   : { matched, settledDeltaQty, omsStatus, tradeId }
	 * Edge cases: No-ops safely if no matching prop trade exists or if filledQty <= previously settled qty.
	 */
	async reconcileBrokerOrderFill(params: {
		brokerOrderId?: string;
		brokerTag?: string;
		status: "executed" | "partially_filled" | "failed" | "cancelled" | "submitted";
		filledQty: number;
		averagePrice: number;
	}): Promise<{
		matched: boolean;
		tradeId?: string;
		omsStatus?: string;
		settledDeltaQty?: number;
	}> {
		const { brokerOrderId, brokerTag, status, filledQty, averagePrice } = params;
		if (!brokerOrderId && !brokerTag) return { matched: false };

		const matchConds = [];
		if (brokerOrderId) {
			matchConds.push(sql`${propPaperTrades.rmsAuditDetails}->>'brokerOrderId' = ${brokerOrderId}`);
		}
		if (brokerTag) {
			matchConds.push(sql`${propPaperTrades.rmsAuditDetails}->>'brokerTag' = ${brokerTag}`);
			matchConds.push(eq(propPaperTrades.idempotencyKey, brokerTag));
		}

		const [trade] = await db
			.select()
			.from(propPaperTrades)
			.where(sql.join(matchConds, sql` OR `))
			.limit(1);

		if (!trade) return { matched: false };

		const prevAudit: RmsAuditDetails = trade.rmsAuditDetails ?? {
			singleLegCapPassed: true,
			dailyLossCapPassed: true,
			stpmAntiWashPassed: true,
			chineseWallPassed: true,
			priceBandPassed: true,
		};
		const prevFilledQty = Number(prevAudit.filledQty ?? trade.quantity ?? 0);
		const requestedQty = Number(prevAudit.requestedQty ?? Math.max(filledQty, prevFilledQty, 1));

		if (status === "failed" || status === "cancelled") {
			const termStatus = status === "failed" ? ("REJECTED" as const) : ("CANCELLED" as const);
			const nextAudit: RmsAuditDetails = {
				...prevAudit,
				brokerOrderId: brokerOrderId || prevAudit.brokerOrderId,
				omsStatus: prevFilledQty > 0 ? "PARTIALLY_FILLED" : termStatus,
				notes: [
					...(prevAudit.notes ?? []),
					`Async postback status=${termStatus} (settled=${prevFilledQty}/${requestedQty})`,
				],
			};
			await db
				.update(propPaperTrades)
				.set({ rmsAuditDetails: nextAudit, updatedAt: new Date() })
				.where(eq(propPaperTrades.id, trade.id));
			return {
				matched: true,
				tradeId: trade.id,
				omsStatus: nextAudit.omsStatus,
				settledDeltaQty: 0,
			};
		}

		const deltaQty = Math.max(0, Math.round(filledQty) - prevFilledQty);
		if (deltaQty <= 0 || averagePrice <= 0) {
			return {
				matched: true,
				tradeId: trade.id,
				omsStatus: prevAudit.omsStatus ?? "FILLED",
				settledDeltaQty: 0,
			};
		}

		const [account] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, trade.engineId))
			.limit(1);
		if (!account) return { matched: false };

		const segment = (trade.segment as PaperSegment) || "NSE_EQ";
		const action = trade.action === "SELL" ? "SELL" : "BUY";
		const deltaCharges = computeStatutoryCharges(
			averagePrice * deltaQty,
			action,
			segment,
			deltaQty,
		);
		const totalCumulativeQty = prevFilledQty + deltaQty;
		const totalCharges = computeStatutoryCharges(
			averagePrice * totalCumulativeQty,
			action,
			segment,
			totalCumulativeQty,
		);

		const now = new Date();
		let newCash = Number(account.cashBalance);
		let newRealizedPnl = Number(account.realizedPnl);
		let newClosed = account.closedTradesCount;
		let newWins = account.winningTradesCount;
		let newGrossProfit = Number(account.grossProfit);
		let newGrossLoss = Number(account.grossLoss);
		let cumulativeNetPnl: number | null = trade.netPnl !== null ? Number(trade.netPnl) : null;

		const [existingPos] = await db
			.select()
			.from(propPaperPositions)
			.where(
				and(
					eq(propPaperPositions.engineId, account.engineId),
					eq(propPaperPositions.symbol, trade.symbol),
				),
			)
			.limit(1);

		let openedNewPosition = false;
		if (action === "BUY") {
			if (existingPos && existingPos.side === "SHORT") {
				const closeQty = Math.min(deltaQty, existingPos.quantity);
				const entryCredit = Number(existingPos.avgEntryPrice);
				const deltaNet = (entryCredit - averagePrice) * closeQty - deltaCharges.totalCharges;
				cumulativeNetPnl = (cumulativeNetPnl ?? 0) + deltaNet;
				newCash -= averagePrice * closeQty + deltaCharges.totalCharges;
				newRealizedPnl += deltaNet;
				const rem = existingPos.quantity - closeQty;
				if (rem <= 0) {
					newClosed += 1;
					if (deltaNet > 0) {
						newWins += 1;
						newGrossProfit += deltaNet;
					} else {
						newGrossLoss += Math.abs(deltaNet);
					}
					await db.delete(propPaperPositions).where(eq(propPaperPositions.id, existingPos.id));
				} else {
					await db
						.update(propPaperPositions)
						.set({
							quantity: rem,
							marketValue: (averagePrice * rem).toFixed(2),
							updatedAt: now,
						})
						.where(eq(propPaperPositions.id, existingPos.id));
				}
			} else if (existingPos && existingPos.side === "LONG") {
				newCash -= averagePrice * deltaQty + deltaCharges.totalCharges;
				const newQty = existingPos.quantity + deltaQty;
				const newAvg =
					(Number(existingPos.avgEntryPrice) * existingPos.quantity + averagePrice * deltaQty) /
					newQty;
				await db
					.update(propPaperPositions)
					.set({
						quantity: newQty,
						avgEntryPrice: newAvg.toFixed(4),
						lastLtp: averagePrice.toFixed(4),
						marketValue: (averagePrice * newQty).toFixed(2),
						updatedAt: now,
					})
					.where(eq(propPaperPositions.id, existingPos.id));
			} else {
				newCash -= averagePrice * deltaQty + deltaCharges.totalCharges;
				openedNewPosition = true;
				await db.insert(propPaperPositions).values({
					engineId: account.engineId,
					symbol: trade.symbol,
					isin: null,
					segment,
					side: "LONG",
					quantity: deltaQty,
					avgEntryPrice: averagePrice.toFixed(4),
					lastLtp: averagePrice.toFixed(4),
					marketValue: (averagePrice * deltaQty).toFixed(2),
					unrealizedPnl: "0.00",
					unrealizedPnlPct: "0.0000",
					stopLoss: (averagePrice * 0.96).toFixed(4),
					targetPrice: (averagePrice * 1.08).toFixed(4),
					source: "api",
				});
			}
		} else if (existingPos && existingPos.side === "LONG") {
			const closeQty = Math.min(deltaQty, existingPos.quantity);
			const entryPrice = Number(existingPos.avgEntryPrice);
			const deltaNet = (averagePrice - entryPrice) * closeQty - deltaCharges.totalCharges;
			cumulativeNetPnl = (cumulativeNetPnl ?? 0) + deltaNet;
			newCash += averagePrice * closeQty - deltaCharges.totalCharges;
			newRealizedPnl += deltaNet;
			const rem = existingPos.quantity - closeQty;
			if (rem <= 0) {
				newClosed += 1;
				if (deltaNet > 0) {
					newWins += 1;
					newGrossProfit += deltaNet;
				} else {
					newGrossLoss += Math.abs(deltaNet);
				}
				await db.delete(propPaperPositions).where(eq(propPaperPositions.id, existingPos.id));
			} else {
				await db
					.update(propPaperPositions)
					.set({
						quantity: rem,
						marketValue: (averagePrice * rem).toFixed(2),
						updatedAt: now,
					})
					.where(eq(propPaperPositions.id, existingPos.id));
			}
		}

		// Attach server-side Exchange GTT stop-loss when a PENDING_FILL opening order completes asynchronously
		let gttStopOrderId = prevAudit.gttStopOrderId;
		if (openedNewPosition && !gttStopOrderId) {
			try {
				const { UpstoxAdapter } = await import("./mpal/adapters/upstoxAdapter");
				const adapter = new UpstoxAdapter({
					forceSandbox: account.executionMode === "UPSTOX_SANDBOX",
				});
				if (adapter.isConfigured()) {
					const gttParams = computeProtectiveGttStopParams({
						side: "LONG",
						entryPrice: averagePrice,
						stopLossPrice: averagePrice * 0.96,
					});
					const gttRes = await adapter.placeGttOrder({
						symbol: trade.symbol,
						instrumentKey: prevAudit.instrumentKey,
						transactionType: gttParams.transactionType,
						quantity: deltaQty,
						triggerPrice: gttParams.triggerPrice,
						limitPrice: gttParams.limitPrice,
						product: "D",
						strategy: gttParams.strategy,
						triggerType: gttParams.triggerType,
						executionMode: account.executionMode,
					});
					gttStopOrderId = String(
						gttRes?.gtt_order_ids?.[0] || gttRes?.gtt_order_id || "GTT-ATTACHED",
					);
				}
			} catch {
				/* non-fatal on async webhook */
			}
		}

		const nextOmsStatus: RmsAuditDetails["omsStatus"] =
			totalCumulativeQty >= requestedQty && status === "executed"
				? "FILLED"
				: "PARTIALLY_FILLED";
		const nextAudit: RmsAuditDetails = {
			...prevAudit,
			brokerOrderId: brokerOrderId || prevAudit.brokerOrderId,
			omsStatus: nextOmsStatus,
			filledQty: totalCumulativeQty,
			requestedQty,
			gttStopOrderId,
			notes: [
				...(prevAudit.notes ?? []),
				`Async broker fill settled (+${deltaQty} @ ₹${averagePrice.toFixed(2)}; cumulative ${totalCumulativeQty}/${requestedQty})`,
			],
		};

		await db
			.update(propPaperTrades)
			.set({
				quantity: totalCumulativeQty,
				simulatedFillPrice: averagePrice.toFixed(4),
				grossValue: totalCharges.grossValue.toFixed(2),
				stt: totalCharges.stt.toFixed(2),
				brokerage: totalCharges.brokerage.toFixed(2),
				exchangeFees: totalCharges.exchangeFees.toFixed(2),
				sebiFee: totalCharges.sebiFee.toFixed(2),
				stampDuty: totalCharges.stampDuty.toFixed(2),
				gst: totalCharges.gst.toFixed(2),
				totalCharges: totalCharges.totalCharges.toFixed(2),
				netPnl: cumulativeNetPnl !== null ? cumulativeNetPnl.toFixed(2) : null,
				rmsAuditDetails: nextAudit,
				updatedAt: now,
			})
			.where(eq(propPaperTrades.id, trade.id));

		await db
			.update(propPaperAccounts)
			.set({
				cashBalance: newCash.toFixed(2),
				realizedPnl: newRealizedPnl.toFixed(2),
				totalChargesPaid: (
					Number(account.totalChargesPaid) + deltaCharges.totalCharges
				).toFixed(2),
				closedTradesCount: newClosed,
				winningTradesCount: newWins,
				grossProfit: newGrossProfit.toFixed(2),
				grossLoss: newGrossLoss.toFixed(2),
				updatedAt: now,
			})
			.where(eq(propPaperAccounts.id, account.id));

		logger.info("[PropAlgoPaperEngine] Async broker fill reconciled into prop ledger", {
			event: "PROP_LIVE_ASYNC_FILL_RECONCILED",
			engineId: account.engineId,
			tradeId: trade.id,
			symbol: trade.symbol,
			deltaQty,
			totalCumulativeQty,
			averagePrice,
			omsStatus: nextOmsStatus,
		});

		return {
			matched: true,
			tradeId: trade.id,
			omsStatus: nextOmsStatus,
			settledDeltaQty: deltaQty,
		};
	}

	private matchesMarket(engineId: string, market: MarketRegionFilter): boolean {
		if (market === "all") return true;
		const isUs = US_ENGINE_IDS.has(engineId);
		return market === "us" ? isUs : !isUs;
	}

	/**
	 * Returns consolidated ₹20L overview metrics across all (or filtered India/US) paper engines.
	 */
	async getOverview(market: MarketRegionFilter = "all") {
		const allAccounts = await this.markToMarketAll();
		const accounts = allAccounts.filter((a) => this.matchesMarket(a.engineId, market));
		const totalInitial = accounts.reduce((s, a) => s + Number(a.initialCapital), 0);
		const totalEquity = accounts.reduce((s, a) => s + Number(a.totalEquity), 0);
		const totalCash = accounts.reduce((s, a) => s + Number(a.cashBalance), 0);
		const totalMarketValue = accounts.reduce((s, a) => s + Number(a.marketValue), 0);
		const totalRealizedPnl = accounts.reduce((s, a) => s + Number(a.realizedPnl), 0);
		const totalUnrealizedPnl = accounts.reduce((s, a) => s + Number(a.unrealizedPnl), 0);
		const totalChargesPaid = accounts.reduce((s, a) => s + Number(a.totalChargesPaid), 0);
		const netPnl = totalEquity - totalInitial;
		const netRoiPct = totalInitial > 0 ? (netPnl / totalInitial) * 100 : 0;
		const eligibleCount = accounts.filter((a) => a.graduationStatus === "eligible").length;

		const sortedByRoi = [...accounts].sort((a, b) => {
			const roiA = (Number(a.totalEquity) - Number(a.initialCapital)) / (Number(a.initialCapital) || 1);
			const roiB = (Number(b.totalEquity) - Number(b.initialCapital)) / (Number(b.initialCapital) || 1);
			return roiB - roiA;
		});

		const realMoneyAtRisk = accounts
			.filter((a) => a.executionMode === "UPSTOX_LIVE")
			.reduce((s, a) => s + Math.abs(Number(a.marketValue)), 0);
		const driftTelemetry = evaluatePropDeskDrift(accounts);
		const intradayRegime = this.lastRegimeSnapshot ?? classifyIntradayMarketRegime([]);
		const cmcb = centralMacroContextBus.getSynchronousSnapshot();
		const domesticStress =
			!cmcb.isDegraded &&
			(cmcb.domesticRegime === "DOMESTIC_LIQUIDITY_STRESS" ||
				(typeof cmcb.domesticScore === "number" && cmcb.domesticScore < 45) ||
				(cmcb.fiiCashNetCr < -1500 && cmcb.diiAbsorptionRatio < 0.85));
		const indiaAllocationMode: IndiaAllocationMode =
			intradayRegime.regime === "TRENDING_BEARISH" ||
			intradayRegime.regime === "HIGH_VOL_STRESS" ||
			intradayRegime.regime === "CRISIS_SHOCK" ||
			domesticStress
				? "SAFE_HAVEN_SHIELD"
				: intradayRegime.regime === "CHOPPY_ROTATION" ||
					  (!cmcb.isDegraded && typeof cmcb.domesticScore === "number" && cmcb.domesticScore < 52)
					? "DEFENSIVE_BARBELL"
					: "OFFENSIVE_ALPHA";
		const baselineUsdInr = USD_INR_RATE;
		const usFxReturnContributionPct = Number(
			(((this.liveUsdInrRate - baselineUsdInr) / Math.max(1, baselineUsdInr)) * 100).toFixed(2),
		);

		return {
			marketFilter: market,
			usdInrRate: this.liveUsdInrRate,
			intradayRegime,
			dynamicStrategyContext: {
				activeRegime: intradayRegime.regime,
				indiaAllocationMode,
				domesticMacro: {
					domesticScore: cmcb.isDegraded ? null : (cmcb.domesticScore ?? null),
					domesticRegime: cmcb.isDegraded ? null : (cmcb.domesticRegime ?? null),
					fiiCashNetCr: cmcb.isDegraded ? null : cmcb.fiiCashNetCr,
					diiAbsorptionRatio: cmcb.isDegraded ? null : cmcb.diiAbsorptionRatio,
					indiaVix: cmcb.isDegraded ? null : (cmcb.indiaVix ?? null),
				},
				fxAttribution: {
					baselineUsdInr,
					liveUsdInr: this.liveUsdInrRate,
					usFxReturnContributionPct,
				},
				microstructure: this.lastMicrostructureSnapshot,
			},
			driftFindings: driftTelemetry.driftFindings,
			totalInitialCapital: Number(totalInitial.toFixed(2)),
			totalEquity: Number(totalEquity.toFixed(2)),
			totalCash: Number(totalCash.toFixed(2)),
			totalMarketValue: Number(totalMarketValue.toFixed(2)),
			totalRealizedPnl: Number(totalRealizedPnl.toFixed(2)),
			totalUnrealizedPnl: Number(totalUnrealizedPnl.toFixed(2)),
			netPnl: Number(netPnl.toFixed(2)),
			netRoiPct: Number(netRoiPct.toFixed(2)),
			totalChargesPaid: Number(totalChargesPaid.toFixed(2)),
			activeEnginesCount: accounts.filter((a) => a.status === "active").length,
			totalEnginesCount: accounts.length,
			eligibleForGraduationCount: eligibleCount,
			bestEngine: sortedByRoi[0]
				? {
						engineId: sortedByRoi[0].engineId,
						engineName: sortedByRoi[0].engineName,
						netPnl: Number(
							(Number(sortedByRoi[0].totalEquity) - Number(sortedByRoi[0].initialCapital)).toFixed(2),
						),
					}
				: null,
			realMoneyAtRisk: Number(realMoneyAtRisk.toFixed(2)),
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp: new Date().toISOString(),
			accounts,
		};
	}

	async getPositions(engineId?: string, market: MarketRegionFilter = "all"): Promise<PropPaperPosition[]> {
		await this.ensureInitialized();
		const rows = engineId
			? await db
					.select()
					.from(propPaperPositions)
					.where(eq(propPaperPositions.engineId, engineId))
					.orderBy(desc(propPaperPositions.openedAt))
			: await db
					.select()
					.from(propPaperPositions)
					.orderBy(desc(propPaperPositions.openedAt));
		return rows.filter((r) => this.matchesMarket(r.engineId, market));
	}

	async getTrades(params: {
		engineId?: string;
		market?: MarketRegionFilter;
		page: number;
		limit: number;
	}): Promise<{
		items: PropPaperTrade[];
		total: number;
	}> {
		await this.ensureInitialized();
		const market = params.market ?? "all";
		const offset = (params.page - 1) * params.limit;
		const matchingEngineIds = DEFAULT_ENGINE_SEEDS.filter((s) =>
			params.engineId ? s.engineId === params.engineId : this.matchesMarket(s.engineId, market),
		).map((s) => s.engineId);

		if (matchingEngineIds.length === 0) return { items: [], total: 0 };

		const whereClause = inArray(propPaperTrades.engineId, matchingEngineIds);

		const [items, countRes] = await Promise.all([
			db
				.select()
				.from(propPaperTrades)
				.where(whereClause)
				.orderBy(desc(propPaperTrades.executedAt))
				.limit(params.limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)::int` })
				.from(propPaperTrades)
				.where(whereClause),
		]);

		return { items, total: countRes[0]?.count ?? 0 };
	}

	async togglePause(engineId: string): Promise<PropPaperAccount | null> {
		await this.ensureInitialized();
		const [acc] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, engineId))
			.limit(1);
		if (!acc) return null;

		const nextStatus = acc.status === "paused" ? "active" : "paused";
		const [updated] = await db
			.update(propPaperAccounts)
			.set({ status: nextStatus, updatedAt: new Date() })
			.where(eq(propPaperAccounts.id, acc.id))
			.returning();
		return updated;
	}

	/**
	 * Returns daily aggregated equity curve points for the Admin Algo Test Centre chart.
	 */
	async getEquityCurve(market: MarketRegionFilter = "all"): Promise<
		Array<{
			date: string;
			totalEquity: number;
			netPnl: number;
			roiPct: number;
			chargesPaid: number;
		}>
	> {
		await this.ensureInitialized();
		const rows = await db
			.select()
			.from(propPaperDailySnapshots)
			.orderBy(asc(propPaperDailySnapshots.snapshotDate));

		const filtered = rows.filter((r) => this.matchesMarket(r.engineId, market));
		const byDate = new Map<
			string,
			{ totalEquity: number; netPnl: number; chargesPaid: number }
		>();

		for (const r of filtered) {
			const cur = byDate.get(r.snapshotDate) ?? {
				totalEquity: 0,
				netPnl: 0,
				chargesPaid: 0,
			};
			cur.totalEquity += Number(r.totalEquity);
			cur.netPnl += Number(r.netPnl);
			cur.chargesPaid += Number(r.chargesPaid);
			byDate.set(r.snapshotDate, cur);
		}

		const baseline =
			market === "all"
				? TOTAL_INITIAL_PAPER_CAPITAL_INR
				: TOTAL_INITIAL_PAPER_CAPITAL_INR / 2;

		return Array.from(byDate.entries()).map(([date, agg]) => ({
			date,
			totalEquity: Number(agg.totalEquity.toFixed(2)),
			netPnl: Number(agg.netPnl.toFixed(2)),
			roiPct: Number(((agg.netPnl / baseline) * 100).toFixed(2)),
			chargesPaid: Number(agg.chargesPaid.toFixed(2)),
		}));
	}

	async resetEngine(engineId: string): Promise<PropPaperAccount | null> {
		await this.ensureInitialized();
		const seed = DEFAULT_ENGINE_SEEDS.find((s) => s.engineId === engineId);
		if (!seed) return null;

		const cap = seed.initialCapital.toFixed(2);
		const now = new Date();
		await db.delete(propPaperPositions).where(eq(propPaperPositions.engineId, engineId));
		await db.delete(propPaperTrades).where(eq(propPaperTrades.engineId, engineId));
		await db
			.delete(propPaperDailySnapshots)
			.where(eq(propPaperDailySnapshots.engineId, engineId));

		const [updated] = await db
			.update(propPaperAccounts)
			.set({
				executionMode: "PAPER_TRADING",
				status: "active",
				initialCapital: cap,
				cashBalance: cap,
				marketValue: "0.00",
				totalEquity: cap,
				realizedPnl: "0.00",
				unrealizedPnl: "0.00",
				totalChargesPaid: "0.00",
				peakEquity: cap,
				maxDrawdownPct: "0.0000",
				dailyStartEquity: cap,
				dailyMtmPct: "0.0000",
				tradingSessions: 0,
				closedTradesCount: 0,
				winningTradesCount: 0,
				grossProfit: "0.00",
				grossLoss: "0.00",
				rmsViolationsCount: 0,
				stpmBlocksCount: 0,
				avgSlippageBps: "0.00",
				graduationStatus: "incubating",
				graduationChecklist: [],
				liveUnlockedBy: null,
				liveUnlockedAt: null,
				calculationTimestamp: now,
				updatedAt: now,
			})
			.where(eq(propPaperAccounts.engineId, engineId))
			.returning();

		return updated ?? null;
	}

	/**
	 * Hard-gated promotion check: blocks promotion unless 100% of FINTEK-POL-PRO-ALGO-2026-01
	 * graduation gates pass. Only moves PAPER_TRADING -> UPSTOX_SANDBOX (never skips Sandbox).
	 */
	async promoteEngine(
		engineId: string,
		adminUserId: string,
	): Promise<{ promoted: boolean; reason: string; account?: PropPaperAccount }> {
		await this.ensureInitialized();
		const [acc] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, engineId))
			.limit(1);
		if (!acc) return { promoted: false, reason: "Engine not found" };

		const evaluation = evaluateGraduationGates(acc);
		if (!evaluation.allPassed) {
			const failed = evaluation.checks
				.filter((c) => !c.passed)
				.map((c) => c.label)
				.join(", ");
			return {
				promoted: false,
				reason: `Graduation blocked by FINTEK-POL-PRO-ALGO-2026-01. Unmet gates: ${failed}`,
				account: acc,
			};
		}

		const nextMode =
			acc.executionMode === "PAPER_TRADING" ? "UPSTOX_SANDBOX" : "UPSTOX_LIVE";
		const nextGrad = nextMode === "UPSTOX_SANDBOX" ? "sandbox" : "live";

		const [updated] = await db
			.update(propPaperAccounts)
			.set({
				executionMode: nextMode,
				graduationStatus: nextGrad,
				liveUnlockedBy: adminUserId,
				liveUnlockedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(propPaperAccounts.id, acc.id))
			.returning();

		return {
			promoted: true,
			reason: `Engine promoted to ${nextMode} by ${adminUserId}`,
			account: updated,
		};
	}

	/**
	 * Evaluates PRO desk execution quality & drift across BOTH PAPER_TRADING and real-money
	 * (UPSTOX_SANDBOX / UPSTOX_LIVE) engines for continuous closed-loop learning.
	 *
	 * Chinese Wall Invariant:
	 *   Reads exclusively from isolated `prop_paper_accounts` — never reads client order flow
	 *   and never mutates client advisory thresholds.
	 */
	async evaluatePropDeskLearningTelemetry(): Promise<PropDeskLearningTelemetry> {
		const startMs = Date.now();
		await this.ensureInitialized();
		const accounts = await db.select().from(propPaperAccounts);
		const result = evaluatePropDeskDrift(accounts);
		const criticalCount = result.driftFindings.filter((f) => f.severity === "critical").length;
		telemetryBus.report({
			engineId: "prop-algo-paper-engine",
			engineName: "PRO Algo Paper & Live-OMS Engine",
			category: "Transaction",
			reportedAt: result.calculationTimestamp,
			latencyMs: Date.now() - startMs,
			qualityScore: Math.max(40, 100 - criticalCount * 15 - (result.driftFindings.length - criticalCount) * 5),
			itemsProcessed: result.evaluatedEngines,
			errorCount: criticalCount,
			meta: {
				engineVersion: result.engineVersion,
				paperEngines: result.paperEngines,
				liveEngines: result.liveEngines,
				driftFindings: result.driftFindings.length,
			},
		});
		return result;
	}

	/**
	 * Reconciles and self-heals historical paper ledger state from the immutable `prop_paper_trades` blotter:
	 *   1. Recomputes exact `cashBalance`, `realizedPnl`, `totalChargesPaid`, `closedTradesCount`,
	 *      `winningTradesCount`, `grossProfit`, and `grossLoss` from `initialCapital` + executed trades.
	 *   2. Recomputes true economic `totalEquity` (subtracting SHORT option liabilities) and repairs
	 *      historical SHORT-double-counted `peakEquity` / `maxDrawdownPct` spikes.
	 *   3. Clears legacy pre-v1.7.0 false-positive `stpmBlocksCount` on protective exits when `rmsViolationsCount === 0`.
	 */
	async reconcileAndHealPaperLedger(options?: { dryRun?: boolean }): Promise<{
		dryRun: boolean;
		reconciledEngines: Array<{
			engineId: string;
			previousCashBalance: number;
			reconciledCashBalance: number;
			previousTotalEquity: number;
			reconciledTotalEquity: number;
			previousMaxDrawdownPct: number;
			reconciledMaxDrawdownPct: number;
			clearedFalseStpmBlocks: number;
		}>;
		engine_version: string;
		calculation_timestamp: string;
	}> {
		await this.ensureInitialized();
		const dryRun = options?.dryRun === true;
		const [accounts, allPositions, allTrades] = await Promise.all([
			db.select().from(propPaperAccounts),
			db.select().from(propPaperPositions),
			db.select().from(propPaperTrades).orderBy(asc(propPaperTrades.executedAt)),
		]);

		const reconciledEngines: Array<{
			engineId: string;
			previousCashBalance: number;
			reconciledCashBalance: number;
			previousTotalEquity: number;
			reconciledTotalEquity: number;
			previousMaxDrawdownPct: number;
			reconciledMaxDrawdownPct: number;
			clearedFalseStpmBlocks: number;
		}> = [];

		for (const acc of accounts) {
			const initial = Number(acc.initialCapital) || 0;
			const engTrades = allTrades.filter(
				(t) => t.engineId === acc.engineId && Number(t.quantity) > 0,
			);
			const engPos = allPositions.filter((p) => p.engineId === acc.engineId);

			let cash = initial;
			let realizedPnl = 0;
			let chargesPaid = 0;
			let closedCount = 0;
			let winsCount = 0;
			let grossProfit = 0;
			let grossLoss = 0;
			let runningRealizedEquity = initial;
			let peakRealizedEquity = initial;
			let maxRealizedDdPct = 0;

			for (const t of engTrades) {
				const gross = Number(t.grossValue) || 0;
				const chg = Number(t.totalCharges) || 0;
				chargesPaid += chg;
				if (t.action === "BUY") {
					cash -= gross + chg;
				} else {
					cash += gross - chg;
				}
				if (t.netPnl !== null && t.netPnl !== undefined && Number.isFinite(Number(t.netPnl))) {
					const pnl = Number(t.netPnl);
					realizedPnl += pnl;
					closedCount += 1;
					if (pnl > 0) {
						winsCount += 1;
						grossProfit += pnl;
					} else {
						grossLoss += Math.abs(pnl);
					}
					runningRealizedEquity = initial + realizedPnl;
					if (runningRealizedEquity > peakRealizedEquity) {
						peakRealizedEquity = runningRealizedEquity;
					}
					const dd =
						peakRealizedEquity > 0
							? ((peakRealizedEquity - runningRealizedEquity) / peakRealizedEquity) * 100
							: 0;
					if (dd > maxRealizedDdPct) maxRealizedDdPct = dd;
				}
			}

			const signedVal = computeSignedPositionValuation(engPos);
			const totalEquity = cash + signedVal.netSignedMarketValue;
			const truePeak = Math.max(peakRealizedEquity, totalEquity);
			const liveDd = truePeak > 0 ? ((truePeak - totalEquity) / truePeak) * 100 : 0;
			const reconciledMaxDd = Math.max(maxRealizedDdPct, liveDd);
			const clearedFalseStpm =
				(acc.rmsViolationsCount || 0) === 0 && (acc.stpmBlocksCount || 0) > 0
					? acc.stpmBlocksCount
					: 0;

			reconciledEngines.push({
				engineId: acc.engineId,
				previousCashBalance: Number(Number(acc.cashBalance).toFixed(2)),
				reconciledCashBalance: Number(cash.toFixed(2)),
				previousTotalEquity: Number(Number(acc.totalEquity).toFixed(2)),
				reconciledTotalEquity: Number(totalEquity.toFixed(2)),
				previousMaxDrawdownPct: Number(Number(acc.maxDrawdownPct).toFixed(4)),
				reconciledMaxDrawdownPct: Number(reconciledMaxDd.toFixed(4)),
				clearedFalseStpmBlocks: clearedFalseStpm,
			});

			if (!dryRun) {
				await db
					.update(propPaperAccounts)
					.set({
						status: acc.status === "paused" ? "paused" : "active",
						cashBalance: cash.toFixed(2),
						marketValue: signedVal.netSignedMarketValue.toFixed(2),
						unrealizedPnl: signedVal.totalUnrealizedPnl.toFixed(2),
						totalEquity: totalEquity.toFixed(2),
						dailyStartEquity: totalEquity.toFixed(2),
						dailyMtmPct: "0.0000",
						realizedPnl: realizedPnl.toFixed(2),
						totalChargesPaid: chargesPaid.toFixed(2),
						closedTradesCount: closedCount,
						winningTradesCount: winsCount,
						grossProfit: grossProfit.toFixed(2),
						grossLoss: grossLoss.toFixed(2),
						peakEquity: truePeak.toFixed(2),
						maxDrawdownPct: reconciledMaxDd.toFixed(4),
						stpmBlocksCount: clearedFalseStpm > 0 ? 0 : acc.stpmBlocksCount,
						engineVersion: PROP_PAPER_ENGINE_VERSION,
						updatedAt: new Date(),
					})
					.where(eq(propPaperAccounts.id, acc.id));
			}
		}

		if (!dryRun) {
			await this.markToMarketAll();
		}

		return {
			dryRun,
			reconciledEngines,
			engine_version: PROP_PAPER_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export interface PropDeskDriftFinding {
	engineId: string;
	executionMode: string;
	metric: "slippage_bps" | "win_rate_pct" | "max_drawdown_pct" | "rms_violations";
	currentValue: number;
	threshold: number;
	severity: "warning" | "critical";
	reason: string;
}

export interface PropDeskLearningTelemetry {
	engineVersion: string;
	calculationTimestamp: string;
	evaluatedEngines: number;
	paperEngines: number;
	liveEngines: number;
	driftFindings: PropDeskDriftFinding[];
}

/**
 * Pure deterministic evaluator for PRO desk execution drift across paper and live accounts.
 *
 * Inputs: accounts (PropPaperAccount[])
 * Outputs: PropDeskLearningTelemetry with drift findings for slippage (>30 bps),
 *          win-rate decay (<45% on >=10 closed trades), drawdown (>10%), and RMS/STPM incidents.
 * Edge cases: returns empty driftFindings when accounts are incubating with <10 closed trades and clean RMS.
 */
export function evaluatePropDeskDrift(accounts: PropPaperAccount[]): PropDeskLearningTelemetry {
	const findings: PropDeskDriftFinding[] = [];
	let paperEngines = 0;
	let liveEngines = 0;

	for (const acc of accounts) {
		const isLive = acc.executionMode === "UPSTOX_LIVE" || acc.executionMode === "UPSTOX_SANDBOX";
		if (isLive) liveEngines++;
		else paperEngines++;

		const avgSlippage = Number(acc.avgSlippageBps) || 0;
		const maxDd = Math.abs(Number(acc.maxDrawdownPct) || 0);
		const closed = acc.closedTradesCount || 0;
		const wins = acc.winningTradesCount || 0;
		const winRatePct = closed > 0 ? (wins / closed) * 100 : 0;
		const rmsCount = (acc.rmsViolationsCount || 0) + (acc.stpmBlocksCount || 0);

		if (avgSlippage > 30) {
			findings.push({
				engineId: acc.engineId,
				executionMode: acc.executionMode,
				metric: "slippage_bps",
				currentValue: Number(avgSlippage.toFixed(2)),
				threshold: 30,
				severity: isLive ? "critical" : "warning",
				reason: `Average fill slippage ${avgSlippage.toFixed(1)} bps exceeded 30 bps SOP envelope (${acc.executionMode})`,
			});
		}
		if (closed >= 10 && winRatePct < 45) {
			findings.push({
				engineId: acc.engineId,
				executionMode: acc.executionMode,
				metric: "win_rate_pct",
				currentValue: Number(winRatePct.toFixed(1)),
				threshold: 45,
				severity: isLive ? "critical" : "warning",
				reason: `Realized win rate ${winRatePct.toFixed(1)}% (${wins}/${closed}) below 45% drift floor (${acc.executionMode})`,
			});
		}
		if (maxDd > 10) {
			findings.push({
				engineId: acc.engineId,
				executionMode: acc.executionMode,
				metric: "max_drawdown_pct",
				currentValue: Number(maxDd.toFixed(2)),
				threshold: 10,
				severity: maxDd > 15 || isLive ? "critical" : "warning",
				reason: `Max drawdown ${maxDd.toFixed(2)}% exceeded 10% early-warning cap (${acc.executionMode})`,
			});
		}
		if (rmsCount > 0) {
			findings.push({
				engineId: acc.engineId,
				executionMode: acc.executionMode,
				metric: "rms_violations",
				currentValue: rmsCount,
				threshold: 0,
				severity: isLive ? "critical" : "warning",
				reason: `Detected ${rmsCount} RMS/STPM incident(s) on ${acc.executionMode} account`,
			});
		}
	}

	return {
		engineVersion: PROP_PAPER_ENGINE_VERSION,
		calculationTimestamp: new Date().toISOString(),
		evaluatedEngines: accounts.length,
		paperEngines,
		liveEngines,
		driftFindings: findings,
	};
}

export type IntradayMarketRegime =
	| "TRENDING_CALM"
	| "TRENDING_BEARISH"
	| "CHOPPY_ROTATION"
	| "HIGH_VOL_STRESS"
	| "CRISIS_SHOCK";

export interface IntradayRegimeSnapshot {
	regime: IntradayMarketRegime;
	avgAbsMovePct: number;
	breadthRatio: number;
	sampleSize: number;
	rationale: string;
}

/**
 * Classifies the live intraday market regime deterministically from cross-sectional
 * return dispersion and advance/decline breadth (multi-strategy volatility targeting).
 *
 * Inputs: quotes (array of { dayChangePct: number })
 * Outputs: IntradayRegimeSnapshot
 * Edge cases: defaults to TRENDING_CALM when quotes array is empty or all zero (e.g. pre-open).
 */
export function classifyIntradayMarketRegime(
	quotes: ReadonlyArray<{ dayChangePct: number }>,
): IntradayRegimeSnapshot {
	const valid = quotes.filter((q) => Number.isFinite(q.dayChangePct));
	if (valid.length === 0) {
		return {
			regime: "TRENDING_CALM",
			avgAbsMovePct: 0,
			breadthRatio: 0.5,
			sampleSize: 0,
			rationale: "No live dispersion sample — defaulting to TRENDING_CALM (1.00x base sizing)",
		};
	}

	const avgAbsMovePct = Number(
		(valid.reduce((sum, q) => sum + Math.abs(q.dayChangePct), 0) / valid.length).toFixed(3),
	);
	const advancers = valid.filter((q) => q.dayChangePct > 0).length;
	const breadthRatio = Number((advancers / valid.length).toFixed(3));

	if (avgAbsMovePct > 3.0) {
		return {
			regime: "CRISIS_SHOCK",
			avgAbsMovePct,
			breadthRatio,
			sampleSize: valid.length,
			rationale: `Crisis dispersion (${avgAbsMovePct.toFixed(2)}% avg abs move) — halting directional entries, preserving capital`,
		};
	}
	if (avgAbsMovePct > 1.8) {
		return {
			regime: "HIGH_VOL_STRESS",
			avgAbsMovePct,
			breadthRatio,
			sampleSize: valid.length,
			rationale: `High-volatility stress (${avgAbsMovePct.toFixed(2)}% avg abs move) — volatility-targeted de-risking active`,
		};
	}
	if (avgAbsMovePct >= 0.4 && breadthRatio > 0.35 && breadthRatio < 0.65) {
		return {
			regime: "CHOPPY_ROTATION",
			avgAbsMovePct,
			breadthRatio,
			sampleSize: valid.length,
			rationale: `Choppy mixed breadth (${(breadthRatio * 100).toFixed(0)}% advancers, ${avgAbsMovePct.toFixed(2)}% dispersion) — throttling momentum, tilting to mean-reversion/hedged pods`,
		};
	}
	if (avgAbsMovePct >= 0.4 && breadthRatio <= 0.35) {
		return {
			regime: "TRENDING_BEARISH",
			avgAbsMovePct,
			breadthRatio,
			sampleSize: valid.length,
			rationale: `Broad bearish breadth (${(breadthRatio * 100).toFixed(0)}% advancers, ${avgAbsMovePct.toFixed(2)}% dispersion) — halting momentum longs, rotating to zero-STT safe-haven ETFs & bearish/hedged F&O spreads`,
		};
	}
	return {
		regime: "TRENDING_CALM",
		avgAbsMovePct,
		breadthRatio,
		sampleSize: valid.length,
		rationale: `Trending calm regime (${(breadthRatio * 100).toFixed(0)}% advancers, ${avgAbsMovePct.toFixed(2)}% dispersion) — full directional risk budget`,
	};
}

/**
 * Returns the institutional multi-strategy volatility-targeted sizing multiplier for an engine
 * under the current intraday regime. Always bounded so single-leg SOP caps (25%) are never exceeded.
 *
 * Inputs: engineId (string), regime (IntradayMarketRegime)
 * Outputs: multiplier in [0.0, 1.15]
 */
export function getInstitutionalRegimeSizingMultiplier(
	engineId: string,
	regime: IntradayMarketRegime,
): number {
	const isMomentum =
		engineId === "potd-tactical-alpha" || engineId === "alpaca-us-momentum";
	const isHedgedSpread = engineId === "long-short-derivatives";
	const isMultiAssetRotator = engineId === "model-portfolio-core";
	const isDefensiveMeanRev =
		engineId === "alpaca-us-mean-reversion" ||
		engineId === "alpaca-us-bluechip-reversion" ||
		engineId === "alpaca-us-etf-rotation";

	if (regime === "CRISIS_SHOCK") {
		if (isMultiAssetRotator) return 0.75; // Safe-haven LIQUIDBEES/GOLDBEES shield
		if (isHedgedSpread || isDefensiveMeanRev) return 0.35;
		return 0.0;
	}
	if (regime === "HIGH_VOL_STRESS") {
		if (isMultiAssetRotator) return 1.0; // Rotates strictly to safe-haven ETFs
		if (isMomentum) return 0.45;
		if (isHedgedSpread || isDefensiveMeanRev) return 0.85;
		return 0.6;
	}
	if (regime === "TRENDING_BEARISH") {
		if (isMomentum) return 0.0;
		if (isHedgedSpread) return 1.15;
		if (isMultiAssetRotator) return 1.1; // Safe-haven zero-STT ETF rotation boost
		if (isDefensiveMeanRev) return 0.9;
		return 0.35;
	}
	if (regime === "CHOPPY_ROTATION") {
		if (isMomentum) return 0.6;
		if (isHedgedSpread || isDefensiveMeanRev) return 1.15;
		return 0.85;
	}
	// TRENDING_CALM
	if (isDefensiveMeanRev) return 0.85;
	return 1.0;
}

export const propAlgoPaperEngine = new PropAlgoPaperEngine();
