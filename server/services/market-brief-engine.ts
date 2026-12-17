/**
 * FintekPro Daily Market Brief Engine (v4.0 — Institutional Singleflight SWR Engine)
 * Adheres strictly to FintekPro GCR v1.0 + SEBI FASP-AI v1.0
 *
 * Institutional Capabilities:
 * 1. Deep-cloned immutable canonical fallback snapshots (zero cross-request state mutation)
 * 2. Per-region L1 in-process SWR + L2 Redis caching with singleflight request coalescing
 *    and strict STALE_MAX_MS enforcement
 * 3. Parallelized upstream ingestion with bounded timeouts and exponential backoff retries
 * 4. Tokenized narrative engine with NaN/Infinity guards and mathematical parity guarantees
 * 5. Full GCR v1.0 Explainability Layer (inputs_used, formula_applied, intermediate_steps),
 *    engine_version, calculation_timestamp, and per-feed health provenance ledger
 * 6. Region-aware trading calendar date resolution (IST / US Eastern / UTC)
 */

import { desc, eq, inArray, isNotNull, and } from "drizzle-orm";
import { db } from "../db";
import {
	goldenPrices,
	sovereignYieldCurve,
	fiiDiiDailyFlows,
	marketBriefs,
} from "@shared/schema";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";
import type { MultiExchangeSnapshot } from "./multi-exchange-market-service";
import type { InstitutionalCdsIrdBriefPulse } from "./currency-ird-analytics-service";

export const MARKET_BRIEF_ENGINE_VERSION = "4.1.0-institutional-eod";
export const INDIA_CRUDE_COMFORT_THRESHOLD_USD = 80;
export const INDIA_CRUDE_STRESS_THRESHOLD_USD = 90;

export const GOLDEN_PRICES_EOD_BENCHMARK_ISINS = [
	"FX_USDINR",
	"FX_DXY",
	"DXY_INDEX",
	"MACRO_IN_CPI",
	"MACRO_INDIA_CPI",
	"YIELD_IN_10Y",
	"YIELD_IN_5Y",
	"YIELD_IN_2Y",
	"RATE_TREPS_WAR",
	"RATE_FBIL_MIBOR",
	"YIELD_US_10Y",
	"YIELD_US_2Y",
	"YIELD_DE_10Y",
	"YIELD_GB_10Y",
	"YIELD_JP_10Y",
	"RATE_US_MORTGAGE_30Y",
	"COMM_GOLD_MCX",
	"COMM_GOLD_USD",
	"COMM_SILVER_MCX",
	"COMM_SILVER_USD",
	"COMM_BRENT",
	"COMM_BRENT_MCX",
	"COMM_NATGAS",
	"COMM_COPPER",
	"IDX_NIFTY_50",
	"IDX_SENSEX",
	"IDX_BANKNIFTY",
	"IDX_SP500",
	"IDX_NASDAQ",
	"IDX_DOW",
	"IDX_NIKKEI225",
] as const;

export type SupportedBriefRegion = "india" | "us" | "uk" | "europe" | "japan" | "china" | "global";

/**
 * Institutional Single-Source-of-Truth (SSOT) validation corridors shared across
 * MarketBriefEngine, KnowledgeHubService, and KnowledgeHubAutoHealSentinel.
 */
export const MARKET_BRIEF_CORRIDORS = {
	gsec10Y: { min: 4.5, max: 9.5 },
	trepsWar: { min: 4.0, max: 8.5 },
	usdInr: { min: 75.0, max: 100.0 },
	brentUsd: { min: 35.0, max: 145.0 },
	brentMcxInr: { min: 3500, max: 13000 },
	goldMcxInr: { min: 55000, max: 175000 },
	goldComexUsd: { min: 1800, max: 4500 },
	silverMcxInr: { min: 60000, max: 220000 },
	silverComexUsd: { min: 15, max: 70 },
	naturalGasMcxInr: { min: 100, max: 800 },
	naturalGasHenryHubUsd: { min: 1.0, max: 10.0 },
	copperMcxInr: { min: 500, max: 1600 },
	copperComexUsd: { min: 2.5, max: 8.0 },
	dxyIndex: { min: 88.0, max: 118.0 },
	us10YTreasury: { min: 2.5, max: 7.0 },
	us2YTreasury: { min: 2.0, max: 6.5 },
	indiaCpi: { min: 1.5, max: 10.5 },
} as const;

export interface MarketBriefFeedHealth {
	feedId: string;
	status: "live" | "db_eod_fallback" | "cached" | "fallback" | "error";
	latencyMs: number;
	asOf: string;
	sourceTable?: string;
	settledDate?: string;
	error?: string;
}

export interface MarketBriefExplainability {
	inputs_used: {
		gsec10Y: number;
		gsec2Y: number;
		indiaCpiAssumed: number;
		usdInr: number;
		brentUsd: number;
		crudeComfortThresholdUsd: number;
		liveFeedsLoaded: number;
		dbEodFallbackFeeds: number;
		totalExpectedFeeds: number;
		dbEodTablesUsed: string[];
	};
	formula_applied: {
		realYield10Y: string;
		spread10Y2YBps: string;
		inrUsd: string;
		crudeRegime: string;
		qualityScore: string;
	};
	intermediate_steps: string[];
}

export interface MarketBriefSnapshot {
	engine_version: string;
	calculation_timestamp: string;
	asOfDate: string;
	timestamp: string;
	isLiveMarketHours: boolean;
	forex: {
		usdInr: number; // e.g. 92.3200
		inrUsd: number; // e.g. 0.010832 (1 / usdInr)
		eurInr?: number;
		gbpInr?: number;
		eurUsd?: number;
		gbpUsd?: number;
		usdJpy?: number;
		usdCny?: number;
		changePercent?: number;
		platform: "CCIL FX-CLEAR";
		settlementType: "T+2 Spot";
		source: string;
	};
	sovereign: {
		gsec10Y: number; // e.g. 6.79
		/** 2Y G-Sec yield (%) — dynamic SSOT from sovereign_yield_curve */
		gsec2Y?: number;
		/** 5Y G-Sec yield (%) — dynamic SSOT from sovereign_yield_curve */
		gsec5Y?: number;
		/** 10Y minus 2Y term spread in bps (arithmetically derived from gsec10Y & gsec2Y) */
		spread10Y2YBps?: number;
		realYield10Y: number; // e.g. 1.58 (6.79 - 5.21 CPI)
		trepsWar: number; // e.g. 6.42
		miborOvernight: number; // e.g. 6.50
		yieldCurveSlope: string;
		sovereignYields: Array<{
			tenor: string;
			securityName: string;
			yieldPercent: number;
			changeBps: number;
			cleanPrice: number;
		}>;
	};
	commodities: {
		goldMcxPrice: number; // 124870 (Ahmedabad 10g 24K)
		goldMcxUnit: string;
		goldComexPrice: number; // 2685.50
		silverMcxPrice: number; // 152181 (Ahmedabad 1kg)
		silverMcxUnit: string;
		silverComexPrice: number; // 31.40
		brentUsd: number; // 82.50 (CFD)
		brentMcxInr: number; // 7250 (MCX LTP)
		naturalGasMcxPrice: number; // 320.00 (MCX pure spot, no subsidy distortion)
		naturalGasHenryHubUsd: number; // 2.75
		copperMcxPrice: number; // 1162.80 (Thane)
		copperComexUsd: number; // 4.35
		crudeInflationRiskStatus: string;
	};
	topMovers: Array<{
		name: string;
		symbol?: string;
		price: number;
		change: number;
		direction: "up" | "down";
		currency: string;
	}>;
	macro: {
		dxyIndex: number;
		us10YTreasury: number;
		us2YTreasury: number;
		indiaCpiAssumed: number;
		bund10YYield?: number;
		gilt10YYield?: number;
		jgb10YYield?: number;
		usMortgage30Y?: number;
	};
	indices?: {
		nifty50?: { price: number; changePercent: number };
		sensex?: { price: number; changePercent: number };
		bankNifty?: { price: number; changePercent: number };
		indiaVix?: { price: number; changePercent: number };
		sp500?: { price: number; changePercent: number };
		nasdaq?: { price: number; changePercent: number };
		dow?: { price: number; changePercent: number };
		cboeVix?: { price: number; changePercent: number };
		nikkei225?: { price: number; changePercent: number };
		ftse100?: { price: number; changePercent: number };
		dax40?: { price: number; changePercent: number };
		euroStoxx50?: { price: number; changePercent: number };
		hangSeng?: { price: number; changePercent: number };
		hscei?: { price: number; changePercent: number };
	};
	multiExchange?: MultiExchangeSnapshot;
	cdsIrdPulse?: InstitutionalCdsIrdBriefPulse;
	dataMode?: "LIVE" | "EOD_SETTLED";
	settledAsOfDate?: string;
	provenance?: {
		indicesSource: string;
		fxSource: string;
		ratesSource: string;
		mcxSource: string;
		ncdexSource: string;
	};
	feedStatus?: MarketBriefFeedHealth[];
	explainability?: MarketBriefExplainability;
}

/**
 * Normalizes an arbitrary region string to a canonical supported region.
 *
 * @param region - Raw region identifier (e.g. "india", "US", "global")
 * @returns Normalized SupportedBriefRegion ("india" | "us" | "global")
 * @edgeCases Unknown/empty values default deterministically to "india".
 */
export function normalizeBriefRegion(region?: string | null): SupportedBriefRegion {
	const cleaned = (region || "india").trim().toLowerCase();
	if (cleaned === "us" || cleaned === "usa") return "us";
	if (cleaned === "uk" || cleaned === "gb" || cleaned === "britain") return "uk";
	if (cleaned === "europe" || cleaned === "eu" || cleaned === "eurozone" || cleaned === "germany") return "europe";
	if (cleaned === "japan" || cleaned === "jp") return "japan";
	if (cleaned === "china" || cleaned === "hk" || cleaned === "hongkong" || cleaned === "apac") return "china";
	if (cleaned === "global") return "global";
	return "india";
}

/**
 * Resolves the canonical calendar date (YYYY-MM-DD) for a given market region's timezone.
 *
 * @param region - Target market region
 * @param referenceDate - Optional Date instance (defaults to current time)
 * @returns ISO calendar date string (YYYY-MM-DD) in the region's local timezone
 * @edgeCases Handles midnight IST/UTC skew cleanly so EOD crons and readers never drift.
 */
export function resolveRegionDate(region: string = "india", referenceDate: Date = new Date()): string {
	const normalized = normalizeBriefRegion(region);
	const tzMap: Record<SupportedBriefRegion, string> = {
		india: "Asia/Kolkata",
		us: "America/New_York",
		uk: "Europe/London",
		europe: "Europe/Berlin",
		japan: "Asia/Tokyo",
		china: "Asia/Hong_Kong",
		global: "UTC",
	};
	return referenceDate.toLocaleDateString("en-CA", { timeZone: tzMap[normalized] });
}

/**
 * Classifies Brent crude inflation pressure relative to India's macro comfort band.
 *
 * @param brentUsd - Brent crude price in USD/bbl
 * @returns Structured regime status string and risk band
 * @edgeCases Non-finite inputs default to the canonical comfort threshold evaluation.
 */
export function classifyCrudeInflationRegime(brentUsd: number): {
	isElevated: boolean;
	band: "Benign" | "Elevated" | "High Stress";
	statusText: string;
} {
	const safeBrent = Number.isFinite(brentUsd) ? brentUsd : 82.5;
	if (safeBrent > INDIA_CRUDE_STRESS_THRESHOLD_USD) {
		return {
			isElevated: true,
			band: "High Stress",
			statusText: "trading sharply above India's $80 comfort threshold, creating acute imported inflation and CAD pressure",
		};
	}
	if (safeBrent > INDIA_CRUDE_COMFORT_THRESHOLD_USD) {
		return {
			isElevated: true,
			band: "Elevated",
			statusText: "monitored above India's $80 comfort threshold for imported inflation and CAD risk",
		};
	}
	return {
		isElevated: false,
		band: "Benign",
		statusText: "trading comfortably within India's $80 threshold, limiting imported inflation",
	};
}

function isInCorridor(value: unknown, corridor: { min: number; max: number }): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= corridor.min && value <= corridor.max;
}

function safeFinite(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Builds an explainability record for derived financial metrics on a MarketBriefSnapshot.
 *
 * @param snapshot - Populated MarketBriefSnapshot
 * @param liveFeedsLoaded - Number of upstream feeds that succeeded
 * @param totalExpectedFeeds - Expected upstream feed count
 * @returns GCR v1.0 compliant explainability block
 * @edgeCases Safely falls back to zero-spread if 2Y yield is unavailable.
 */
export function buildSnapshotExplainability(
	snapshot: MarketBriefSnapshot,
	liveFeedsLoaded: number,
	totalExpectedFeeds: number,
	dbEodFallbackFeeds: number = 0,
	dbEodTablesUsed: string[] = [],
): MarketBriefExplainability {
	const gsec10Y = safeFinite(snapshot.sovereign.gsec10Y, 7.35);
	const gsec2Y = safeFinite(
		snapshot.sovereign.gsec2Y ?? snapshot.sovereign.sovereignYields.find((s) => s.tenor === "2Y")?.yieldPercent,
		6.55,
	);
	const cpi = safeFinite(snapshot.macro.indiaCpiAssumed, 6.09);
	const usdInr = safeFinite(snapshot.forex.usdInr, 92.32);
	const brentUsd = safeFinite(snapshot.commodities.brentUsd, 82.5);
	const realYield = parseFloat((gsec10Y - cpi).toFixed(2));
	const spreadBps = Math.round((gsec10Y - gsec2Y) * 100);
	const inrUsd = Number((1 / usdInr).toFixed(6));
	const crudeRegime = classifyCrudeInflationRegime(brentUsd);
	const effectiveFeeds = liveFeedsLoaded + dbEodFallbackFeeds * 0.85;
	const feedRatio = totalExpectedFeeds > 0 ? Math.min(1, effectiveFeeds / totalExpectedFeeds) : 0;
	const qualityScore = Math.max(50, Math.min(100, Math.round(52 + feedRatio * 48)));

	return {
		inputs_used: {
			gsec10Y,
			gsec2Y,
			indiaCpiAssumed: cpi,
			usdInr,
			brentUsd,
			crudeComfortThresholdUsd: INDIA_CRUDE_COMFORT_THRESHOLD_USD,
			liveFeedsLoaded,
			dbEodFallbackFeeds,
			totalExpectedFeeds,
			dbEodTablesUsed,
		},
		formula_applied: {
			realYield10Y: "gsec10Y - indiaCpiAssumed",
			spread10Y2YBps: "round((gsec10Y - gsec2Y) * 100)",
			inrUsd: "round(1 / usdInr, 6)",
			crudeRegime: "brentUsd <= 80 ? Benign : brentUsd <= 90 ? Elevated : High Stress",
			qualityScore: "clamp(round(52 + min(1, (liveFeeds + 0.85 * dbEodFeeds) / totalExpectedFeeds) * 48), 50, 100)",
		},
		intermediate_steps: [
			`Real 10Y G-Sec Yield: ${gsec10Y.toFixed(2)}% - ${cpi.toFixed(2)}% CPI = ${realYield >= 0 ? "+" : ""}${realYield.toFixed(2)}%`,
			`10Y-2Y Sovereign Term Spread: (${gsec10Y.toFixed(2)}% - ${gsec2Y.toFixed(2)}%) * 100 = ${spreadBps >= 0 ? "+" : ""}${spreadBps} bps`,
			`Inverse FX Parity: 1 / ${usdInr.toFixed(4)} = ${inrUsd.toFixed(6)} USD/INR`,
			`Crude Inflation Regime: $${brentUsd.toFixed(2)}/bbl vs $${INDIA_CRUDE_COMFORT_THRESHOLD_USD} threshold -> ${crudeRegime.band}`,
			`Composite Feed Quality: ${liveFeedsLoaded} live + ${dbEodFallbackFeeds} DB EOD / ${totalExpectedFeeds} feeds -> ${qualityScore}/100${dbEodTablesUsed.length > 0 ? ` (DB EOD tables: ${dbEodTablesUsed.join(", ")})` : ""}`,
		],
	};
}

/**
 * Creates a fresh, deeply cloned canonical fallback snapshot so callers can never mutate
 * shared reference state across requests or regions.
 *
 * @param region - Target region for date resolution
 * @returns Fresh immutable-origin MarketBriefSnapshot
 * @edgeCases Always recalculates asOfDate and timestamps dynamically at call time.
 */
export function createCanonicalFallbackSnapshot(region: string = "india"): MarketBriefSnapshot {
	const nowIso = new Date().toISOString();
	const snapshot: MarketBriefSnapshot = {
		engine_version: MARKET_BRIEF_ENGINE_VERSION,
		calculation_timestamp: nowIso,
		asOfDate: resolveRegionDate(region),
		timestamp: nowIso,
		isLiveMarketHours: false,
		forex: {
			usdInr: 92.3200,
			inrUsd: 0.010832,
			changePercent: 0.0,
			platform: "CCIL FX-CLEAR",
			settlementType: "T+2 Spot",
			source: "The Clearing Corporation of India Limited (ccilindia.com/Forex)",
		},
		sovereign: {
			gsec10Y: 7.35,
			gsec2Y: 6.55,
			gsec5Y: 6.95,
			spread10Y2YBps: 80,
			realYield10Y: 1.26,
			trepsWar: 5.92,
			miborOvernight: 6.00,
			yieldCurveSlope: "Normal Upward (+80 bps)",
			sovereignYields: [
				{ tenor: "10Y", securityName: "7.10% GS 2034 (10Y Benchmark)", yieldPercent: 7.35, changeBps: 0, cleanPrice: 98.45 },
				{ tenor: "5Y", securityName: "7.04% GS 2029 (5Y Benchmark)", yieldPercent: 6.95, changeBps: 0, cleanPrice: 100.32 },
				{ tenor: "2Y", securityName: "6.85% GS 2028 (2Y Sovereign)", yieldPercent: 6.55, changeBps: 0, cleanPrice: 100.55 },
			],
		},
		commodities: {
			goldMcxPrice: 124870,
			goldMcxUnit: "₹ / 10g",
			goldComexPrice: 2685.50,
			silverMcxPrice: 152181,
			silverMcxUnit: "₹ / 1kg",
			silverComexPrice: 31.40,
			brentUsd: 82.50,
			brentMcxInr: 7250,
			naturalGasMcxPrice: 320.00,
			naturalGasHenryHubUsd: 2.75,
			copperMcxPrice: 1162.80,
			copperComexUsd: 4.35,
			crudeInflationRiskStatus: classifyCrudeInflationRegime(82.50).statusText,
		},
		topMovers: [
			{ name: "ICICI Bank Limited", symbol: "ICICIBANK", price: 1287.50, change: 1.23, direction: "up", currency: "INR" },
			{ name: "HDFC Bank Limited", symbol: "HDFCBANK", price: 1771.40, change: 1.10, direction: "up", currency: "INR" },
			{ name: "Reliance Industries", symbol: "RELIANCE", price: 1384.10, change: 0.85, direction: "up", currency: "INR" },
			{ name: "Power Grid Corporation", symbol: "POWERGRID", price: 314.80, change: -1.43, direction: "down", currency: "INR" },
			{ name: "Tata Motors", symbol: "TATAMOTORS", price: 812.05, change: -1.26, direction: "down", currency: "INR" },
			{ name: "Bharat Electronics", symbol: "BEL", price: 419.20, change: -1.17, direction: "down", currency: "INR" },
		],
		macro: {
			dxyIndex: 104.25,
			us10YTreasury: 4.42,
			us2YTreasury: 4.30,
			indiaCpiAssumed: 6.09,
			bund10YYield: 2.35,
			gilt10YYield: 4.25,
			jgb10YYield: 1.15,
			usMortgage30Y: 6.78,
		},
		indices: {
			nifty50: { price: 23053.1, changePercent: 0.51 },
			sensex: { price: 74459.53, changePercent: 0.42 },
			bankNifty: { price: 50850.0, changePercent: 0.35 },
			sp500: { price: 5950.0, changePercent: 0.75 },
			nasdaq: { price: 20850.0, changePercent: 1.12 },
			dow: { price: 42114.4, changePercent: 0.33 },
			nikkei225: { price: 39800.0, changePercent: 0.95 },
		},
		dataMode: "EOD_SETTLED",
		feedStatus: [],
	};

	snapshot.explainability = buildSnapshotExplainability(snapshot, 0, 6);
	return snapshot;
}

export const CANONICAL_FALLBACK_SNAPSHOT_INDIA: MarketBriefSnapshot = createCanonicalFallbackSnapshot("india");

export const DEFAULT_INDIA_BRIEF_TEMPLATES = {
	marketSnapshot:
		"Indian equity benchmarks (Nifty 50 & Sensex) traded with positive bias supported by domestic institutional inflows (DIIs). The 10-year benchmark Indian Government Bond (G-Sec) yield hovered at {{sovereign.gsec10Y}}, offering {{sovereign.realYield10Y}} real yield over CPI ({{macro.indiaCpiAssumed}}). CCIL TREPS overnight funding rate printed at {{sovereign.trepsWar}}, signaling comfortable systemic money market liquidity. Brent crude traded at {{commodity.brentStr}}, while the CCIL FX-CLEAR USD/INR spot rate hovered near {{forex.usdInr}}.",
	whatChanged:
		"1. RBI Monetary Policy, FBIL & Sovereign Debt Desk: FBIL USD/INR Reference Rate at {{forex.usdInr}}; CCIL 10Y Benchmark G-Sec yield at {{sovereign.gsec10Y}} (10Y–2Y: {{sovereign.spread10Y2YBps}}); CCIL TREPS WAR at {{sovereign.trepsWar}}.\n2. Commodity Radar: Brent crude CFD at {{commodity.brentStr}}, {{macro.brentInflationRiskStatus}}. MCX Gold at {{commodity.goldMcx}} (COMEX: {{commodity.goldComex}}) on steady safe-haven demand.\n3. Institutional Liquidity: Domestic Mutual Funds SIP inflows ({{flows.monthlySipCr}} monthly run-rate) absorbing FPI outflows.\n4. Global & US Market Radar: US 10Y Treasury at {{macro.us10YTreasury}} (10Y–2Y: {{macro.usSpread10Y2YBps}}), DXY at {{macro.dxyIndex}}, with USD/INR at {{forex.usdInr}}.",
	keyRisks:
		"Elevated crude oil volatility (Brent currently at {{commodity.brentStr}}), US Dollar Index (DXY {{macro.dxyIndex}}) movements, global trade tariff negotiations, and shifting foreign institutional (FPI) derivative positions.",
};

/**
 * Hydrates mustache tokens and reconciles legacy numeric strings against the active SSOT snapshot,
 * guaranteeing mathematical parity across all brief narrative sections.
 *
 * @param template - Narrative string containing optional `{{...}}` tokens
 * @param snapshot - Active MarketBriefSnapshot SSOT
 * @param region - Target region ("india" | "us" | "global"); India-specific regex reconciliation is gated to "india"
 * @returns Deterministically hydrated narrative string with zero NaN/undefined/double-unit artifacts
 * @edgeCases Handles empty/non-string templates, negative real yields, and non-finite upstream fields gracefully.
 */
export function hydrateMarketTokens(
	template: string,
	snapshot: MarketBriefSnapshot,
	region: string = "india",
): string {
	if (!template || typeof template !== "string") return "";

	const goldMcx = safeFinite(snapshot.commodities?.goldMcxPrice, 124870);
	const goldComex = safeFinite(snapshot.commodities?.goldComexPrice, 2685.5);
	const silverMcx = safeFinite(snapshot.commodities?.silverMcxPrice, 152181);
	const silverComex = safeFinite(snapshot.commodities?.silverComexPrice, 31.4);
	const brentUsd = safeFinite(snapshot.commodities?.brentUsd, 82.5);
	const brentMcxInr = safeFinite(snapshot.commodities?.brentMcxInr, 7250);
	const natGasMcx = safeFinite(snapshot.commodities?.naturalGasMcxPrice, 320.0);
	const copperMcx = safeFinite(snapshot.commodities?.copperMcxPrice, 1162.8);

	const usdInr = safeFinite(snapshot.forex?.usdInr, 92.32);
	const inrUsd = safeFinite(snapshot.forex?.inrUsd, Number((1 / usdInr).toFixed(6)));

	const gsec10Y = safeFinite(snapshot.sovereign?.gsec10Y, 7.35);
	const gsec5Y = safeFinite(
		snapshot.sovereign?.gsec5Y ?? snapshot.sovereign?.sovereignYields?.find((s) => s.tenor === "5Y")?.yieldPercent,
		6.95,
	);
	const gsec2Y = safeFinite(
		snapshot.sovereign?.gsec2Y ?? snapshot.sovereign?.sovereignYields?.find((s) => s.tenor === "2Y")?.yieldPercent,
		6.55,
	);
	const cpi = safeFinite(snapshot.macro?.indiaCpiAssumed, 6.09);
	const realYieldVal = safeFinite(snapshot.sovereign?.realYield10Y, parseFloat((gsec10Y - cpi).toFixed(2)));
	const trepsWar = safeFinite(snapshot.sovereign?.trepsWar, 5.92);
	const miborOvernight = safeFinite(snapshot.sovereign?.miborOvernight, 6.00);
	const spreadBps = safeFinite(snapshot.sovereign?.spread10Y2YBps, Math.round((gsec10Y - gsec2Y) * 100));

	const dxyIndex = safeFinite(snapshot.macro?.dxyIndex, 104.25);
	const us10Y = safeFinite(snapshot.macro?.us10YTreasury, 4.42);
	const us2Y = safeFinite(snapshot.macro?.us2YTreasury, 4.30);
	const usSpreadBps = Math.round((us10Y - us2Y) * 100);

	const monthlySipCr = safeFinite(snapshot.multiExchange?.institutionalFlows?.monthlyMfSipRunRateCr, 26425);

	const goldInrStr = `₹${goldMcx.toLocaleString("en-IN")}/10g`;
	const goldComexStr = `$${goldComex.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/oz`;
	const silverInrStr = `₹${silverMcx.toLocaleString("en-IN")}/kg`;
	const silverComexStr = `$${silverComex.toFixed(2)}/oz`;
	const brentStr = `$${brentUsd.toFixed(2)}/bbl (MCX LTP: ₹${brentMcxInr.toLocaleString("en-IN")}/bbl)`;
	const natGasStr = `₹${natGasMcx.toFixed(2)}/mmBtu`;
	const copperStr = `₹${copperMcx.toFixed(2)}/kg`;
	const usdInrStr = `₹${usdInr.toFixed(4)}`;
	const inrUsdStr = `$${inrUsd.toFixed(6)}`;
	const gsecStr = `${gsec10Y.toFixed(2)}%`;
	const gsec5Str = `${gsec5Y.toFixed(2)}%`;
	const gsec2Str = `${gsec2Y.toFixed(2)}%`;
	const realYieldStr = `${realYieldVal >= 0 ? "+" : ""}${realYieldVal.toFixed(2)}%`;
	const trepsStr = `${trepsWar.toFixed(2)}%`;
	const miborStr = `${miborOvernight.toFixed(2)}%`;
	const spreadStr = `${spreadBps >= 0 ? "+" : ""}${spreadBps} bps`;
	const usSpreadStr = `${usSpreadBps >= 0 ? "+" : ""}${usSpreadBps} bps`;
	const monthlySipStr = `₹${monthlySipCr.toLocaleString("en-IN")} Cr`;
	const crudeRegime = classifyCrudeInflationRegime(brentUsd);

	let hydrated = template
		// Canonical mustache tokens
		.replace(/\{\{sovereign\.gsec10Y\}\}/g, gsecStr)
		.replace(/\{\{sovereign\.gsec5Y\}\}/g, gsec5Str)
		.replace(/\{\{sovereign\.gsec2Y\}\}/g, gsec2Str)
		.replace(/\{\{sovereign\.realYield10Y\}\}/g, realYieldStr)
		.replace(/\{\{sovereign\.trepsWar\}\}/g, trepsStr)
		.replace(/\{\{sovereign\.miborOvernight\}\}/g, miborStr)
		.replace(/\{\{sovereign\.spread10Y2YBps\}\}/g, spreadStr)
		.replace(/\{\{commodity\.goldMcx\}\}/g, goldInrStr)
		.replace(/\{\{commodity\.goldComex\}\}/g, goldComexStr)
		.replace(/\{\{commodity\.silverMcx\}\}/g, silverInrStr)
		.replace(/\{\{commodity\.silverComex\}\}/g, silverComexStr)
		.replace(/\{\{commodity\.brentStr\}\}/g, brentStr)
		.replace(/\{\{commodity\.brentUsd\}\}/g, `$${brentUsd.toFixed(2)}/bbl`)
		.replace(/\{\{commodity\.brentMcxInr\}\}/g, `₹${brentMcxInr.toLocaleString("en-IN")}/bbl`)
		.replace(/\{\{commodity\.naturalGasMcx\}\}/g, natGasStr)
		.replace(/\{\{commodity\.copperMcx\}\}/g, copperStr)
		.replace(/\{\{forex\.usdInr\}\}/g, usdInrStr)
		.replace(/\{\{forex\.inrUsd\}\}/g, inrUsdStr)
		.replace(/\{\{macro\.dxyIndex\}\}/g, dxyIndex.toFixed(2))
		.replace(/\{\{macro\.us10YTreasury\}\}/g, `${us10Y.toFixed(2)}%`)
		.replace(/\{\{macro\.us2YTreasury\}\}/g, `${us2Y.toFixed(2)}%`)
		.replace(/\{\{macro\.usSpread10Y2YBps\}\}/g, usSpreadStr)
		.replace(/\{\{macro\.indiaCpiAssumed\}\}/g, `${cpi.toFixed(2)}%`)
		.replace(/\{\{macro\.brentInflationRiskStatus\}\}/g, snapshot.commodities?.crudeInflationRiskStatus || crudeRegime.statusText)
		.replace(/\{\{flows\.monthlySipCr\}\}/g, monthlySipStr);

	// Region-scoped legacy artifact sanitization & reconciliation (prevents clobbering US/Global narratives)
	if (normalizeBriefRegion(region) === "india") {
		hydrated = hydrated
			.replace(/\$74\.80?\/bbl( \(MCX (LTP|Spot): ₹[0-9,]+\/bbl\))?/g, brentStr)
			.replace(/\$74\.80?/g, `$${brentUsd.toFixed(2)}`)
			.replace(/₹?94\.8606?/g, usdInrStr)
			.replace(/Brent crude traded (?:firm )?at \$[0-9.]+\/bbl( \(MCX (LTP|Spot): ₹[0-9,]+\/bbl\))?/g, `Brent crude traded at ${brentStr}`)
			.replace(/Brent crude CFD at \$[0-9.]+\/bbl( \(MCX (LTP|Spot): ₹[0-9,]+\/bbl\))?/g, `Brent crude CFD at ${brentStr}`)
			.replace(/Brent currently at \$[0-9.]+\/bbl( \(MCX (LTP|Spot): ₹[0-9,]+\/bbl\))?/g, `Brent currently at ${brentStr}`)
			.replace(/CCIL TREPS overnight funding rate printed at [0-9.]+(%%|%)/g, `CCIL TREPS overnight funding rate printed at ${trepsStr}`)
			.replace(/CCIL TREPS WAR at [0-9.]+(%%|%)/g, `CCIL TREPS WAR at ${trepsStr}`)
			.replace(/TREPS overnight WAR at [0-9.]+(%%|%)/g, `TREPS overnight WAR at ${trepsStr}`)
			.replace(/MCX Gold at ₹[0-9,]+(\/10g)*/g, `MCX Gold at ${goldInrStr}`)
			.replace(/MCX Gold printed at ₹[0-9,]+(\/10g)*/g, `MCX Gold printed at ${goldInrStr}`)
			.replace(/(G-Sec\) yield hovered (?:at|near) )[0-9.]+(%%|%)/g, `$1${gsecStr}`)
			.replace(/10Y Benchmark G-Sec yield at [0-9.]+(%%|%)/g, `10Y Benchmark G-Sec yield at ${gsecStr}`);
	}

	return hydrated
		.replace(/(\/10g)+/g, "/10g")
		.replace(/(\/bbl)+/g, "/bbl")
		.replace(/(\/kg)+/g, "/kg")
		.replace(/%%/g, "%");
}

/**
 * Generates canonical, mathematically verified Sector Highlights matching SSOT snapshot metrics.
 *
 * @param snapshot - Active MarketBriefSnapshot SSOT
 * @param region - Target region ("india" | "us" | "global")
 * @returns Array of sector highlight cards with consistent yield, spread, and commodity figures
 * @edgeCases Handles missing optional 2Y yield by omitting the term spread clause cleanly.
 */
export function generateCanonicalSectorHighlights(
	snapshot: MarketBriefSnapshot,
	region: string = "india",
): Array<{ sector: string; trend: string; outlook: string }> {
	if (normalizeBriefRegion(region) === "india") {
		const brentUsd = safeFinite(snapshot.commodities?.brentUsd, 82.5);
		const crudeRegime = classifyCrudeInflationRegime(brentUsd);
		const gsec10Y = safeFinite(snapshot.sovereign?.gsec10Y, 7.35);
		const gsec2Y = snapshot.sovereign?.gsec2Y;
		const spreadBps =
			gsec2Y != null
				? safeFinite(snapshot.sovereign?.spread10Y2YBps, Math.round((gsec10Y - gsec2Y) * 100))
				: null;
		const realYield = safeFinite(snapshot.sovereign?.realYield10Y, parseFloat((gsec10Y - safeFinite(snapshot.macro?.indiaCpiAssumed, 6.09)).toFixed(2)));
		const trepsWar = safeFinite(snapshot.sovereign?.trepsWar, 5.92);
		const brentMcx = safeFinite(snapshot.commodities?.brentMcxInr, 7250);
		const natGasMcx = safeFinite(snapshot.commodities?.naturalGasMcxPrice, 320.0);
		const goldMcx = safeFinite(snapshot.commodities?.goldMcxPrice, 124870);
		const goldComex = safeFinite(snapshot.commodities?.goldComexPrice, 2685.5);

		return [
			{
				sector: "Banking & Financials (Nifty Bank)",
				trend: "Bullish",
				outlook: "Expanding credit growth (+14% YoY), benign credit costs, and resilient net interest margins (NIMs).",
			},
			{
				sector: "Fixed Income & CCIL Sovereign Debt",
				trend: "Stable / Attractive",
				outlook: `10-Year Benchmark G-Sec yield consolidated at ${gsec10Y.toFixed(2)}%${gsec2Y != null && spreadBps != null ? ` vs 2Y at ${gsec2Y.toFixed(2)}% (10Y–2Y: ${spreadBps >= 0 ? "+" : ""}${spreadBps} bps)` : ""} (Real Yield: ${realYield >= 0 ? "+" : ""}${realYield.toFixed(2)}% over CPI). CCIL TREPS WAR steady at ${trepsWar.toFixed(2)}%.`,
			},
			{
				sector: "Commodities & Energy (MCX / CMX)",
				trend: crudeRegime.isElevated ? "Elevated Input Pressure" : "Benign Comfort Band",
				outlook: `Brent Crude CFD at $${brentUsd.toFixed(2)}/bbl (MCX LTP: ₹${brentMcx.toLocaleString("en-IN")}/bbl) ${crudeRegime.statusText}; MCX Natural Gas at ₹${natGasMcx.toFixed(2)}/mmBtu; MCX Gold at ₹${goldMcx.toLocaleString("en-IN")}/10g (COMEX: $${goldComex.toFixed(2)}/oz).`,
			},
			{
				sector: "Information Technology (Nifty IT)",
				trend: "Neutral to Positive",
				outlook: "Cloud modernization and enterprise AI mandates underpinning multi-year pipeline deals.",
			},
			{
				sector: "Automobile & Auto Ancillary",
				trend: "Positive",
				outlook: "Healthy festive dispatch bookings, premium SUV product mix, and moderating input commodity costs.",
			},
		];
	}

	const us10Y = safeFinite(snapshot.macro?.us10YTreasury, 4.42);
	const us2Y = safeFinite(snapshot.macro?.us2YTreasury, 4.30);
	const usSpread = Math.round((us10Y - us2Y) * 100);

	return [
		{
			sector: "Tech & Megacap Growth",
			trend: "Bullish",
			outlook: "Hyperscaler capex investments in semiconductor & AI clusters continuing at scale.",
		},
		{
			sector: "Fixed Income / US Treasuries",
			trend: "Yield Consolidation",
			outlook: `US 10-Year Treasury hovering at ${us10Y.toFixed(2)}% (${usSpread >= 0 ? "+" : ""}${usSpread} bps vs 2Y at ${us2Y.toFixed(2)}%), anticipating orderly FOMC monetary policy adjustments.`,
		},
		{
			sector: "Healthcare & Pharmaceuticals",
			trend: "Defensive Growth",
			outlook: "GLP-1 therapeutics and clinical pipelines providing resilient earnings predictability.",
		},
		{
			sector: "Energy & Utilities",
			trend: "Contracted Demand",
			outlook: "Grid power demands for hyperscale datacenters supporting long-term utility power purchase agreements.",
		},
	];
}

/**
 * Executes an async operation with a hard upper timeout bound so a hung upstream
 * feed can never stall the market brief pipeline.
 */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

/**
 * Executes an async feed fetcher with bounded exponential backoff retries (GCR v1.0 Self-Healing).
 */
async function retryFeedWithBackoff<T>(
	fn: () => Promise<T>,
	options: { label: string; maxRetries?: number; baseDelayMs?: number; timeoutMs?: number },
): Promise<{ ok: true; data: T; latencyMs: number } | { ok: false; error: string; latencyMs: number }> {
	const maxRetries = options.maxRetries ?? 2;
	const baseDelayMs = options.baseDelayMs ?? 150;
	const timeoutMs = options.timeoutMs ?? 4500;
	const t0 = Date.now();
	let lastError = "Unknown feed error";

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const data = await withTimeout(fn(), timeoutMs, options.label);
			return { ok: true, data, latencyMs: Date.now() - t0 };
		} catch (err: any) {
			lastError = err?.message || String(err);
			if (attempt < maxRetries) {
				const delay = baseDelayMs * Math.pow(2, attempt);
				await new Promise((r) => setTimeout(r, delay));
			}
		}
	}

	return { ok: false, error: lastError, latencyMs: Date.now() - t0 };
}

/**
 * Tier-2 FintekPro PostgreSQL EOD Data Fallback Hydrator (Drizzle ORM).
 * Whenever any Tier-1 live upstream feed fails or returns incomplete data, this function
 * hydrates every missing benchmark directly from FintekPro's settled EOD tables:
 *   - `golden_prices` (FX, Sovereign Yields, TREPS/MIBOR, CPI, US Yields, DXY, MCX/COMEX Commodities, Equity Top Movers)
 *   - `sovereign_yield_curve` (2Y/5Y/10Y G-Sec yields, spread, slope, clean prices, TREPS, CPI)
 *   - `fii_dii_daily_flows` (Latest settled FII/DII cash institutional flows)
 *   - `market_briefs` (Latest published multi-exchange snapshot & movers for the region)
 *
 * @param base - Partially populated MarketBriefSnapshot from Tier-1 live feeds
 * @param region - Normalized market region ("india" | "us" | "global")
 * @param missing - Flags indicating which Tier-1 feeds failed and need DB EOD hydration
 * @returns List of DB EOD feed health entries and table names used
 * @edgeCases Never throws — if PostgreSQL is unreachable, gracefully preserves Tier-3 canonical baseline.
 */
export async function hydrateSnapshotFromDbEod(
	base: MarketBriefSnapshot,
	region: SupportedBriefRegion,
	missing: {
		movers: boolean;
		goldenPricing: boolean;
		sovereignCurve: boolean;
		commodities: boolean;
		multiExchange: boolean;
	},
): Promise<{
	hydratedFeedIds: string[];
	tablesUsed: string[];
	feedHealth: MarketBriefFeedHealth[];
	latestSettledDate?: string;
}> {
	const hydratedFeedIds: string[] = [];
	const tablesUsedSet = new Set<string>();
	const feedHealth: MarketBriefFeedHealth[] = [];
	let latestSettledDate: string | undefined;

	const needsGoldenBenchmarks = missing.goldenPricing || missing.commodities;

	// 1. Batched Drizzle query against `golden_prices` for all EOD benchmarks (FX, Rates, Macro, Commodities)
	if (needsGoldenBenchmarks) {
		const t0 = Date.now();
		try {
			const rows = await withTimeout(
				db
					.select({
						isin: goldenPrices.isin,
						symbol: goldenPrices.symbol,
						price: goldenPrices.price,
						changePercent: goldenPrices.changePercent,
						priceDate: goldenPrices.priceDate,
						source: goldenPrices.source,
					})
					.from(goldenPrices)
					.where(inArray(goldenPrices.isin, [...GOLDEN_PRICES_EOD_BENCHMARK_ISINS]))
					.orderBy(desc(goldenPrices.priceDate), desc(goldenPrices.updatedAt))
					.limit(120),
				2500,
				"db-eod-golden-prices-benchmarks",
			);

			// Keep most recent row per ISIN
			const latestByIsin = new Map<string, (typeof rows)[number]>();
			for (const row of rows) {
				if (!latestByIsin.has(row.isin)) {
					latestByIsin.set(row.isin, row);
				}
			}

			const numOf = (isin: string): number | null => {
				const r = latestByIsin.get(isin);
				if (!r?.price) return null;
				const parsed = Number(r.price);
				return Number.isFinite(parsed) ? parsed : null;
			};

			let hydratedBenchmarkFields = 0;
			let hydratedCommodityFields = 0;
			let maxDate: string | undefined;
			for (const r of latestByIsin.values()) {
				const d = String(r.priceDate || "").split("T")[0];
				if (d && (!maxDate || d > maxDate)) maxDate = d;
			}
			if (maxDate) latestSettledDate = maxDate;

			if (missing.goldenPricing) {
				const usdInr = numOf("FX_USDINR");
				if (isInCorridor(usdInr, MARKET_BRIEF_CORRIDORS.usdInr)) {
					base.forex.usdInr = usdInr;
					base.forex.inrUsd = Number((1 / usdInr).toFixed(6));
					base.forex.source = "FintekPro DB EOD (golden_prices: FX_USDINR)";
					const chg = Number(latestByIsin.get("FX_USDINR")?.changePercent);
					if (Number.isFinite(chg)) base.forex.changePercent = chg;
					hydratedBenchmarkFields++;
				}
				const dxy = numOf("FX_DXY") ?? numOf("DXY_INDEX");
				if (isInCorridor(dxy, MARKET_BRIEF_CORRIDORS.dxyIndex)) {
					base.macro.dxyIndex = dxy;
					hydratedBenchmarkFields++;
				}
				const cpi = numOf("MACRO_IN_CPI") ?? numOf("MACRO_INDIA_CPI");
				if (isInCorridor(cpi, MARKET_BRIEF_CORRIDORS.indiaCpi)) {
					base.macro.indiaCpiAssumed = cpi;
					hydratedBenchmarkFields++;
				}
				const us10Y = numOf("YIELD_US_10Y");
				if (isInCorridor(us10Y, MARKET_BRIEF_CORRIDORS.us10YTreasury)) {
					base.macro.us10YTreasury = us10Y;
					hydratedBenchmarkFields++;
				}
				const us2Y = numOf("YIELD_US_2Y");
				if (isInCorridor(us2Y, MARKET_BRIEF_CORRIDORS.us2YTreasury)) {
					base.macro.us2YTreasury = us2Y;
					hydratedBenchmarkFields++;
				}
				const gsec10Y = numOf("YIELD_IN_10Y");
				if (isInCorridor(gsec10Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
					base.sovereign.gsec10Y = gsec10Y;
					hydratedBenchmarkFields++;
				}
				const gsec5Y = numOf("YIELD_IN_5Y");
				if (isInCorridor(gsec5Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
					base.sovereign.gsec5Y = gsec5Y;
					hydratedBenchmarkFields++;
				}
				const gsec2Y = numOf("YIELD_IN_2Y");
				if (isInCorridor(gsec2Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
					base.sovereign.gsec2Y = gsec2Y;
					hydratedBenchmarkFields++;
				}
				const treps = numOf("RATE_TREPS_WAR");
				if (isInCorridor(treps, MARKET_BRIEF_CORRIDORS.trepsWar)) {
					base.sovereign.trepsWar = treps;
					hydratedBenchmarkFields++;
				}
				const mibor = numOf("RATE_FBIL_MIBOR");
				if (isInCorridor(mibor, MARKET_BRIEF_CORRIDORS.trepsWar)) {
					base.sovereign.miborOvernight = mibor;
					hydratedBenchmarkFields++;
				}
				const bund10Y = numOf("YIELD_DE_10Y");
				if (bund10Y != null && bund10Y >= 0.5 && bund10Y <= 5.5) {
					base.macro.bund10YYield = bund10Y;
					hydratedBenchmarkFields++;
				}
				const gilt10Y = numOf("YIELD_GB_10Y");
				if (gilt10Y != null && gilt10Y >= 1.5 && gilt10Y <= 7.0) {
					base.macro.gilt10YYield = gilt10Y;
					hydratedBenchmarkFields++;
				}
				const jgb10Y = numOf("YIELD_JP_10Y");
				if (jgb10Y != null && jgb10Y >= 0.0 && jgb10Y <= 3.5) {
					base.macro.jgb10YYield = jgb10Y;
					hydratedBenchmarkFields++;
				}
				const mortgage30Y = numOf("RATE_US_MORTGAGE_30Y");
				if (mortgage30Y != null && mortgage30Y >= 3.0 && mortgage30Y <= 10.0) {
					base.macro.usMortgage30Y = mortgage30Y;
					hydratedBenchmarkFields++;
				}

				const idxOf = (isin: string): { price: number; changePercent: number } | null => {
					const r = latestByIsin.get(isin);
					if (!r?.price) return null;
					const p = Number(r.price);
					const c = r.changePercent != null ? Number(r.changePercent) : 0;
					return Number.isFinite(p) && p > 0 ? { price: p, changePercent: Number.isFinite(c) ? c : 0 } : null;
				};
				base.indices = { ...(base.indices || {}) };
				const niftyIdx = idxOf("IDX_NIFTY_50");
				if (niftyIdx) { base.indices.nifty50 = niftyIdx; hydratedBenchmarkFields++; }
				const sensexIdx = idxOf("IDX_SENSEX");
				if (sensexIdx) { base.indices.sensex = sensexIdx; hydratedBenchmarkFields++; }
				const bankNiftyIdx = idxOf("IDX_BANKNIFTY");
				if (bankNiftyIdx) { base.indices.bankNifty = bankNiftyIdx; hydratedBenchmarkFields++; }
				const sp500Idx = idxOf("IDX_SP500");
				if (sp500Idx) { base.indices.sp500 = sp500Idx; hydratedBenchmarkFields++; }
				const ndxIdx = idxOf("IDX_NASDAQ");
				if (ndxIdx) { base.indices.nasdaq = ndxIdx; hydratedBenchmarkFields++; }
				const dowIdx = idxOf("IDX_DOW");
				if (dowIdx) { base.indices.dow = dowIdx; hydratedBenchmarkFields++; }
				const n225Idx = idxOf("IDX_NIKKEI225");
				if (n225Idx) { base.indices.nikkei225 = n225Idx; hydratedBenchmarkFields++; }
			}

			if (missing.commodities || missing.goldenPricing) {
				const goldMcx = numOf("COMM_GOLD_MCX");
				if (isInCorridor(goldMcx, MARKET_BRIEF_CORRIDORS.goldMcxInr)) {
					base.commodities.goldMcxPrice = goldMcx;
					hydratedCommodityFields++;
				}
				const goldUsd = numOf("COMM_GOLD_USD");
				if (isInCorridor(goldUsd, MARKET_BRIEF_CORRIDORS.goldComexUsd)) {
					base.commodities.goldComexPrice = goldUsd;
					hydratedCommodityFields++;
				}
				const silverMcx = numOf("COMM_SILVER_MCX");
				if (isInCorridor(silverMcx, MARKET_BRIEF_CORRIDORS.silverMcxInr)) {
					base.commodities.silverMcxPrice = silverMcx;
					hydratedCommodityFields++;
				}
				const silverUsd = numOf("COMM_SILVER_USD");
				if (isInCorridor(silverUsd, MARKET_BRIEF_CORRIDORS.silverComexUsd)) {
					base.commodities.silverComexPrice = silverUsd;
					hydratedCommodityFields++;
				}
				const brentUsd = numOf("COMM_BRENT");
				if (isInCorridor(brentUsd, MARKET_BRIEF_CORRIDORS.brentUsd)) {
					base.commodities.brentUsd = brentUsd;
					hydratedCommodityFields++;
				}
				const brentMcx = numOf("COMM_BRENT_MCX");
				if (isInCorridor(brentMcx, MARKET_BRIEF_CORRIDORS.brentMcxInr)) {
					base.commodities.brentMcxInr = brentMcx;
					hydratedCommodityFields++;
				}
				const natGas = numOf("COMM_NATGAS");
				if (isInCorridor(natGas, MARKET_BRIEF_CORRIDORS.naturalGasMcxInr)) {
					base.commodities.naturalGasMcxPrice = natGas;
					hydratedCommodityFields++;
				}
				const copper = numOf("COMM_COPPER");
				if (isInCorridor(copper, MARKET_BRIEF_CORRIDORS.copperMcxInr)) {
					base.commodities.copperMcxPrice = copper;
					hydratedCommodityFields++;
				}
			}

			const latencyMs = Date.now() - t0;
			if (missing.goldenPricing && hydratedBenchmarkFields > 0) {
				tablesUsedSet.add("golden_prices");
				hydratedFeedIds.push("golden-pricing");
				feedHealth.push({
					feedId: "golden-pricing",
					status: "db_eod_fallback",
					latencyMs,
					asOf: base.timestamp,
					sourceTable: "golden_prices",
					settledDate: maxDate,
				});
			}
			if (missing.commodities && hydratedCommodityFields > 0) {
				tablesUsedSet.add("golden_prices");
				hydratedFeedIds.push("commodity-benchmarks");
				feedHealth.push({
					feedId: "commodity-benchmarks",
					status: "db_eod_fallback",
					latencyMs,
					asOf: base.timestamp,
					sourceTable: "golden_prices",
					settledDate: maxDate,
				});
			}
		} catch (err: any) {
			logger.debug("[MarketBriefEngine] DB EOD golden_prices benchmark fallback skipped", {
				event: "MARKET_BRIEF_DB_EOD_FALLBACK_SKIP",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "warn",
				table: "golden_prices",
				error: err?.message,
			});
		}
	}

	// 2. Sovereign Yield Curve EOD fallback from `sovereign_yield_curve`
	if (region === "india" && missing.sovereignCurve) {
		const t0 = Date.now();
		try {
			const curveRows = await withTimeout(
				db
					.select()
					.from(sovereignYieldCurve)
					.orderBy(desc(sovereignYieldCurve.curveDate), desc(sovereignYieldCurve.updatedAt))
					.limit(1),
				2000,
				"db-eod-sovereign-yield-curve",
			);

			const row = curveRows[0];
			if (row) {
				const y10 = Number(row.yield10y);
				const y2 = Number(row.yield2y);
				const y5 = row.yield5y != null ? Number(row.yield5y) : undefined;
				const treps = row.trepsWar != null ? Number(row.trepsWar) : undefined;
				const cpi = row.indiaCpiPct != null ? Number(row.indiaCpiPct) : undefined;
				const curveDateStr = String(row.curveDate || "").split("T")[0];

				if (isInCorridor(y10, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec10Y = y10;
				if (isInCorridor(y2, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec2Y = y2;
				if (isInCorridor(y5, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec5Y = y5;
				if (isInCorridor(treps, MARKET_BRIEF_CORRIDORS.trepsWar)) base.sovereign.trepsWar = treps;
				if (isInCorridor(cpi, MARKET_BRIEF_CORRIDORS.indiaCpi)) base.macro.indiaCpiAssumed = cpi;

				const spreadBps = row.spread10yMinus2yBps ?? Math.round((base.sovereign.gsec10Y - (base.sovereign.gsec2Y ?? 6.51)) * 100);
				base.sovereign.spread10Y2YBps = spreadBps;
				base.sovereign.yieldCurveSlope = `${row.curveSlope || (spreadBps >= 0 ? "Normal Upward" : "Inverted")} (${spreadBps >= 0 ? "+" : ""}${spreadBps} bps)`;
				base.sovereign.sovereignYields = [
					{
						tenor: "10Y",
						securityName: row.benchmarkSecurityName || "7.10% GS 2034 (10Y Benchmark)",
						yieldPercent: base.sovereign.gsec10Y,
						changeBps: 0,
						cleanPrice: safeFinite(Number(row.cleanPrice10y), 101.85),
					},
					...(base.sovereign.gsec5Y != null
						? [{
								tenor: "5Y",
								securityName: "7.04% GS 2029 (5Y Benchmark)",
								yieldPercent: base.sovereign.gsec5Y,
								changeBps: 0,
								cleanPrice: 101.42,
							}]
						: []),
					...(base.sovereign.gsec2Y != null
						? [{
								tenor: "2Y",
								securityName: row.benchmarkSecurityName2y || "6.85% GS 2028 (2Y Sovereign)",
								yieldPercent: base.sovereign.gsec2Y,
								changeBps: 0,
								cleanPrice: safeFinite(Number(row.cleanPrice2y), 100.55),
							}]
						: []),
				];

				if (curveDateStr && (!latestSettledDate || curveDateStr > latestSettledDate)) {
					latestSettledDate = curveDateStr;
				}
				tablesUsedSet.add("sovereign_yield_curve");
				hydratedFeedIds.push("sovereign-yield-curve");
				feedHealth.push({
					feedId: "sovereign-yield-curve",
					status: "db_eod_fallback",
					latencyMs: Date.now() - t0,
					asOf: base.timestamp,
					sourceTable: "sovereign_yield_curve",
					settledDate: curveDateStr,
				});
			}
		} catch (err: any) {
			logger.debug("[MarketBriefEngine] DB EOD sovereign_yield_curve fallback skipped", {
				event: "MARKET_BRIEF_DB_EOD_FALLBACK_SKIP",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "warn",
				table: "sovereign_yield_curve",
				error: err?.message,
			});
		}
	}

	// 3. Top Movers EOD fallback from `golden_prices` (latest settled equity prices)
	if (missing.movers) {
		const t0 = Date.now();
		try {
			const targetCurrency = region === "us" ? "USD" : "INR";
			const equityRows = await withTimeout(
				db
					.select({
						symbol: goldenPrices.symbol,
						price: goldenPrices.price,
						changePercent: goldenPrices.changePercent,
						currency: goldenPrices.currency,
						priceDate: goldenPrices.priceDate,
						metadata: goldenPrices.metadata,
					})
					.from(goldenPrices)
					.where(
						and(
							eq(goldenPrices.assetClass, "equity"),
							eq(goldenPrices.currency, targetCurrency),
							isNotNull(goldenPrices.changePercent),
							isNotNull(goldenPrices.symbol),
						),
					)
					.orderBy(desc(goldenPrices.priceDate), desc(goldenPrices.updatedAt))
					.limit(120),
				2500,
				"db-eod-golden-prices-movers",
			);

			// Deduplicate by symbol (keep latest settled date) and pick top 3 gainers & top 3 losers
			const deduped = new Map<string, { name: string; symbol: string; price: number; change: number; currency: string; priceDate: string }>();
			for (const r of equityRows) {
				const sym = r.symbol?.trim();
				const price = Number(r.price);
				const chg = Number(r.changePercent);
				if (!sym || deduped.has(sym) || !Number.isFinite(price) || price <= 0 || !Number.isFinite(chg)) continue;
				const metaName = typeof (r.metadata as any)?.name === "string" ? (r.metadata as any).name : sym;
				deduped.set(sym, {
					name: metaName,
					symbol: sym,
					price,
					change: chg,
					currency: r.currency || targetCurrency,
					priceDate: String(r.priceDate || "").split("T")[0],
				});
			}

			const allEquities = Array.from(deduped.values());
			if (allEquities.length >= 2) {
				const gainers = allEquities
					.filter((e) => e.change > 0)
					.sort((a, b) => b.change - a.change)
					.slice(0, 3)
					.map((g) => ({ name: g.name, symbol: g.symbol, price: g.price, change: Math.abs(g.change), direction: "up" as const, currency: g.currency }));
				const losers = allEquities
					.filter((e) => e.change < 0)
					.sort((a, b) => a.change - b.change)
					.slice(0, 3)
					.map((l) => ({ name: l.name, symbol: l.symbol, price: l.price, change: -Math.abs(l.change), direction: "down" as const, currency: l.currency }));

				const combined = [...gainers, ...losers];
				if (combined.length > 0) {
					base.topMovers = combined;
					const moversDate = allEquities[0]?.priceDate;
					if (moversDate && (!latestSettledDate || moversDate > latestSettledDate)) {
						latestSettledDate = moversDate;
					}
					tablesUsedSet.add("golden_prices");
					hydratedFeedIds.push("market-movers");
					feedHealth.push({
						feedId: "market-movers",
						status: "db_eod_fallback",
						latencyMs: Date.now() - t0,
						asOf: base.timestamp,
						sourceTable: "golden_prices",
						settledDate: moversDate,
					});
				}
			}
		} catch (err: any) {
			logger.debug("[MarketBriefEngine] DB EOD golden_prices movers fallback skipped", {
				event: "MARKET_BRIEF_DB_EOD_FALLBACK_SKIP",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "warn",
				table: "golden_prices",
				error: err?.message,
			});
		}
	}

	// 4. Multi-Exchange & FII/DII EOD fallback from `fii_dii_daily_flows` + `market_briefs`
	if (region === "india" && missing.multiExchange) {
		const t0 = Date.now();
		try {
			const [flowRows, briefRows] = await Promise.all([
				withTimeout(
					db
						.select()
						.from(fiiDiiDailyFlows)
						.orderBy(desc(fiiDiiDailyFlows.date))
						.limit(1),
					2000,
					"db-eod-fii-dii-flows",
				).catch(() => []),
				withTimeout(
					db
						.select({
							date: marketBriefs.date,
							multiExchangeData: marketBriefs.multiExchangeData,
							topMovers: marketBriefs.topMovers,
						})
						.from(marketBriefs)
						.where(and(eq(marketBriefs.region, "india"), eq(marketBriefs.status, "published")))
						.orderBy(desc(marketBriefs.date), desc(marketBriefs.version))
						.limit(1),
					2000,
					"db-eod-market-briefs",
				).catch(() => []),
			]);

			const latestBrief = briefRows[0];
			const latestFlow = flowRows[0];

			if (latestBrief?.multiExchangeData && typeof latestBrief.multiExchangeData === "object") {
				base.multiExchange = { ...(latestBrief.multiExchangeData as MultiExchangeSnapshot) };
				tablesUsedSet.add("market_briefs");
			}

			if (latestFlow) {
				const fiiNet = Number(latestFlow.fiiNetCr);
				const diiNet = Number(latestFlow.diiNetCr);
				const flowDateStr = String(latestFlow.date || "").split("T")[0];
				if (Number.isFinite(fiiNet) && Number.isFinite(diiNet)) {
					const existingFlows: any = base.multiExchange?.institutionalFlows || {};
					const absorptionRatio = fiiNet < 0 && diiNet > 0 ? Number((diiNet / Math.abs(fiiNet)).toFixed(2)) : existingFlows.absorptionRatio ?? 1.0;
					base.multiExchange = {
						...(base.multiExchange || ({} as MultiExchangeSnapshot)),
						institutionalFlows: {
							...existingFlows,
							fiiNetCr: fiiNet,
							fiiNetInflowCr: fiiNet,
							diiNetCr: diiNet,
							diiNetInflowCr: diiNet,
							absorptionRatio,
							monthlyMfSipRunRateCr: existingFlows.monthlyMfSipRunRateCr ?? 26425,
							asOfDate: flowDateStr,
							source: "FintekPro DB EOD (fii_dii_daily_flows)",
						},
					} as MultiExchangeSnapshot;
					tablesUsedSet.add("fii_dii_daily_flows");
					if (flowDateStr && (!latestSettledDate || flowDateStr > latestSettledDate)) {
						latestSettledDate = flowDateStr;
					}
				}
			}

			// If market-movers wasn't hydrated by golden_prices equity rows, recover from latest published brief
			if (
				missing.movers &&
				!hydratedFeedIds.includes("market-movers") &&
				Array.isArray(latestBrief?.topMovers) &&
				latestBrief.topMovers.length > 0
			) {
				base.topMovers = latestBrief.topMovers as MarketBriefSnapshot["topMovers"];
				tablesUsedSet.add("market_briefs");
				hydratedFeedIds.push("market-movers");
				feedHealth.push({
					feedId: "market-movers",
					status: "db_eod_fallback",
					latencyMs: Date.now() - t0,
					asOf: base.timestamp,
					sourceTable: "market_briefs",
					settledDate: String(latestBrief.date || "").split("T")[0],
				});
			}

			if (base.multiExchange) {
				hydratedFeedIds.push("multi-exchange");
				const srcTables = [
					...(tablesUsedSet.has("fii_dii_daily_flows") ? ["fii_dii_daily_flows"] : []),
					...(tablesUsedSet.has("market_briefs") ? ["market_briefs"] : []),
				];
				feedHealth.push({
					feedId: "multi-exchange",
					status: "db_eod_fallback",
					latencyMs: Date.now() - t0,
					asOf: base.timestamp,
					sourceTable: srcTables.join("+") || "fii_dii_daily_flows",
					settledDate: latestFlow ? String(latestFlow.date).split("T")[0] : String(latestBrief?.date || "").split("T")[0],
				});
			}
		} catch (err: any) {
			logger.debug("[MarketBriefEngine] DB EOD fii_dii_daily_flows/market_briefs fallback skipped", {
				event: "MARKET_BRIEF_DB_EOD_FALLBACK_SKIP",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "warn",
				table: "fii_dii_daily_flows",
				error: err?.message,
			});
		}
	}

	return {
		hydratedFeedIds,
		tablesUsed: Array.from(tablesUsedSet),
		feedHealth,
		latestSettledDate,
	};
}

/**
 * Institutional Stale-While-Revalidate Market Snapshot Store
 * Features per-region singleflight coalescing, L1/L2 cache hierarchy, and parallelized feed hydration.
 */
class InProcessMarketSnapshotStore {
	private snapshotCache: Map<SupportedBriefRegion, { snapshot: MarketBriefSnapshot; fetchedAt: number }> = new Map();
	private inFlightRefreshes: Map<SupportedBriefRegion, Promise<MarketBriefSnapshot>> = new Map();
	private readonly SWR_TTL_MS = 30 * 1000; // 30s fresh window
	private readonly STALE_MAX_MS = 24 * 60 * 60 * 1000; // 24hr absolute stale ceiling

	constructor() {
		// Prime L1 cache with fresh immutable canonical fallback for India
		this.snapshotCache.set("india", {
			snapshot: createCanonicalFallbackSnapshot("india"),
			fetchedAt: 0, // Epoch 0 ensures first live request triggers background SWR hydration immediately
		});

		// Subscribe to reactive benchmark updates for instant SWR invalidation
		try {
			import("./golden-pricing/pricing-event-bus").then(({ pricingEventBus }) => {
				pricingEventBus.onBenchmarkUpdate((_event) => {
					this.snapshotCache.delete("india");
					this.triggerBackgroundRefresh("india");
				});
			}).catch(() => {});
		} catch {
			/* non-fatal */
		}
	}

	/**
	 * Synchronous read of the latest cached snapshot for a region, falling back to a fresh
	 * canonical clone if L1 has not yet been hydrated.
	 *
	 * @param region - Market region
	 * @returns Deep-safe MarketBriefSnapshot
	 */
	public getCachedSnapshotSync(region: string = "india"): MarketBriefSnapshot {
		const norm = normalizeBriefRegion(region);
		const cached = this.snapshotCache.get(norm);
		if (cached?.snapshot) {
			return cached.snapshot;
		}
		return createCanonicalFallbackSnapshot(norm);
	}

	/**
	 * Retrieves the active MarketBriefSnapshot using L1 SWR -> L2 Redis -> Singleflight Refresh.
	 *
	 * @param region - Target market region ("india" | "us" | "global")
	 * @param forceFresh - When true, bypasses L1 & L2 caches and triggers a fresh upstream sync
	 * @returns Verified MarketBriefSnapshot with explainability and feed health metadata
	 * @edgeCases Enforces STALE_MAX_MS so entries older than 24h are never served via SWR.
	 */
	public async getSnapshot(region: string = "india", forceFresh = false): Promise<MarketBriefSnapshot> {
		const norm = normalizeBriefRegion(region);
		const cached = this.snapshotCache.get(norm);
		const now = Date.now();
		const ageMs = cached ? now - cached.fetchedAt : Infinity;

		if (cached && !forceFresh && ageMs < this.SWR_TTL_MS) {
			return cached.snapshot;
		}

		// Tier 2: Check distributed L2 Redis cache before triggering SWR/recompute
		if (!forceFresh) {
			try {
				const { getSharedRedis } = await import("../utils/redis-client");
				const redis = await getSharedRedis();
				if (redis?.isOpen) {
					const raw = await redis.get(`cache:market_brief_snapshot:${norm}`);
					if (raw) {
						const parsed = JSON.parse(raw) as MarketBriefSnapshot;
						if (parsed?.asOfDate && parsed?.engine_version === MARKET_BRIEF_ENGINE_VERSION) {
							this.snapshotCache.set(norm, { snapshot: parsed, fetchedAt: now });
							return parsed;
						}
					}
				}
			} catch {
				/* fall through to SWR / refresh */
			}
		}

		if (cached && !forceFresh && cached.fetchedAt > 0 && ageMs < this.STALE_MAX_MS) {
			// SWR trigger: return cached immediately, refresh asynchronously via per-region singleflight
			this.triggerBackgroundRefresh(norm);
			return cached.snapshot;
		}

		return await this.refreshSnapshot(norm);
	}

	private triggerBackgroundRefresh(region: SupportedBriefRegion): void {
		if (this.inFlightRefreshes.has(region)) return;
		Promise.resolve().then(async () => {
			try {
				await this.refreshSnapshot(region);
			} catch (err: any) {
				logger.warn("[MarketBriefEngine] SWR background refresh fallback", {
					event: "MARKET_BRIEF_SWR_FALLBACK",
					user_id: "SYSTEM",
					latency_ms: 0,
					status: "degraded",
					region,
					error: err?.message,
				});
			}
		});
	}

	/**
	 * Performs a singleflight-coalesced parallel refresh of all upstream market feeds for a region.
	 *
	 * @param region - Target market region
	 * @returns Freshly hydrated MarketBriefSnapshot persisted to L1 & L2 caches
	 * @edgeCases Concurrent callers for the same region share the identical in-flight Promise.
	 */
	public async refreshSnapshot(region: string = "india"): Promise<MarketBriefSnapshot> {
		const norm = normalizeBriefRegion(region);
		const existing = this.inFlightRefreshes.get(norm);
		if (existing) {
			return existing;
		}

		const refreshPromise = this.executeRefresh(norm).finally(() => {
			this.inFlightRefreshes.delete(norm);
		});
		this.inFlightRefreshes.set(norm, refreshPromise);
		return refreshPromise;
	}

	private async executeRefresh(region: SupportedBriefRegion): Promise<MarketBriefSnapshot> {
		const t0 = Date.now();
		const base = createCanonicalFallbackSnapshot(region);
		const feedStatus: MarketBriefFeedHealth[] = [];
		let liveFeedsLoaded = 0;
		const totalExpectedFeeds = region === "india" ? 6 : 3;

		// Resolve live market hours & settled trading date
		let nseOpen = false;
		try {
			const { marketHolidayService } = await import("./market-holiday-service");
			const nseStatus = marketHolidayService.getMarketStatus("NSE");
			nseOpen = nseStatus.isOpen;
			base.isLiveMarketHours = nseOpen;
			base.dataMode = nseOpen ? "LIVE" : "EOD_SETTLED";
			base.settledAsOfDate = nseOpen
				? base.asOfDate
				: marketHolidayService.getLatestSettledTradingDate("NSE");
		} catch {
			base.dataMode = "EOD_SETTLED";
		}

		// Execute independent upstream feeds concurrently with bounded timeouts & exponential backoff
		const [moversOutcome, gpeOutcome, yieldCurveOutcome, commOutcome, multiExOutcome, sheetsOutcome] = await Promise.all([
			retryFeedWithBackoff(
				async () => {
					const { marketMoversCache } = await import("./market-movers-cache");
					return await marketMoversCache.getMarketMovers();
				},
				{ label: "market-movers", maxRetries: 1, baseDelayMs: 100, timeoutMs: 3500 },
			),
			retryFeedWithBackoff(
				async () => {
					const { goldenPricingEngine } = await import("./golden-pricing/GoldenPricingEngine");
					return await goldenPricingEngine.getDailyMarketBriefLiveSnapshot(region, false);
				},
				{ label: "golden-pricing", maxRetries: 2, baseDelayMs: 150, timeoutMs: 5000 },
			),
			region === "india"
				? retryFeedWithBackoff(
						async () => {
							const { sovereignYieldCurveService } = await import("./sovereign-yield-curve-service");
							return await sovereignYieldCurveService.getLatestCurve({ persist: false });
						},
						{ label: "sovereign-yield-curve", maxRetries: 1, baseDelayMs: 120, timeoutMs: 3500 },
					)
				: Promise.resolve({ ok: false as const, error: "non-india-region", latencyMs: 0 }),
			region === "india"
				? retryFeedWithBackoff(
						async () => {
							const { commodityMarketService } = await import("./commodity-market-service");
							return await commodityMarketService.getCommodityBenchmarks();
						},
						{ label: "commodity-benchmarks", maxRetries: 1, baseDelayMs: 120, timeoutMs: 4000 },
					)
				: Promise.resolve({ ok: false as const, error: "non-india-region", latencyMs: 0 }),
			region === "india"
				? retryFeedWithBackoff(
						async () => {
							const { multiExchangeMarketService } = await import("./multi-exchange-market-service");
							return await multiExchangeMarketService.getMultiExchangeSnapshot();
						},
						{ label: "multi-exchange", maxRetries: 1, baseDelayMs: 120, timeoutMs: 4000 },
					)
				: Promise.resolve({ ok: false as const, error: "non-india-region", latencyMs: 0 }),
			retryFeedWithBackoff(
				async () => {
					const { fetchGoogleSheetsBenchmarks, isGoogleSheetsFeedConfigured } = await import("./google-sheets-market-feed");
					if (!isGoogleSheetsFeedConfigured()) return null;
					return await fetchGoogleSheetsBenchmarks(false);
				},
				{ label: "google-workspace-sheets", maxRetries: 1, baseDelayMs: 150, timeoutMs: 4500 },
			),
		]);

		// 1. Apply Upstox / Market Movers
		if (moversOutcome.ok && moversOutcome.data?.data && (moversOutcome.data.data.gainers?.length || moversOutcome.data.data.losers?.length)) {
			const dynamicList: MarketBriefSnapshot["topMovers"] = [];
			for (const g of (moversOutcome.data.data.gainers || []).slice(0, 3)) {
				dynamicList.push({
					name: g.name,
					symbol: g.symbol,
					price: g.price,
					change: Math.abs(g.changePercent || g.change),
					direction: "up",
					currency: "INR",
				});
			}
			for (const l of (moversOutcome.data.data.losers || []).slice(0, 3)) {
				dynamicList.push({
					name: l.name,
					symbol: l.symbol,
					price: l.price,
					change: -Math.abs(l.changePercent || l.change),
					direction: "down",
					currency: "INR",
				});
			}
			if (dynamicList.length > 0) {
				base.topMovers = dynamicList;
				const moversIsLive = base.isLiveMarketHours;
				if (moversIsLive) liveFeedsLoaded++;
				feedStatus.push({
					feedId: "market-movers",
					status: moversIsLive ? "live" : "db_eod_fallback",
					latencyMs: moversOutcome.latencyMs,
					asOf: base.timestamp,
					settledDate: base.settledAsOfDate,
				});
			} else {
				feedStatus.push({ feedId: "market-movers", status: "fallback", latencyMs: moversOutcome.latencyMs, asOf: base.timestamp });
			}
		} else {
			feedStatus.push({
				feedId: "market-movers",
				status: moversOutcome.ok ? "fallback" : "error",
				latencyMs: moversOutcome.latencyMs,
				asOf: base.timestamp,
				error: moversOutcome.ok ? undefined : moversOutcome.error,
			});
		}

		// 2. Apply Golden Pricing Engine benchmarks
		if (gpeOutcome.ok && gpeOutcome.data) {
			const gpe = gpeOutcome.data;
			const isGpeDbEod =
				gpe.provenance?.indicesSource === "GOLDEN_PRICES_EOD" ||
				gpe.dataMode === "EOD_SETTLED" ||
				!base.isLiveMarketHours;
			if (!isGpeDbEod) {
				liveFeedsLoaded++;
			}
			feedStatus.push({
				feedId: "golden-pricing",
				status: isGpeDbEod ? "db_eod_fallback" : "live",
				latencyMs: gpeOutcome.latencyMs,
				asOf: base.timestamp,
				sourceTable: isGpeDbEod ? "golden_prices" : undefined,
				settledDate: gpe.settledAsOfDate,
			});

			if (gpe.dataMode) base.dataMode = gpe.dataMode;
			if (gpe.settledAsOfDate) base.settledAsOfDate = gpe.settledAsOfDate;
			if (isInCorridor(gpe.currencies?.usdInr, MARKET_BRIEF_CORRIDORS.usdInr)) {
				base.forex.usdInr = gpe.currencies.usdInr;
				base.forex.inrUsd = Number((1 / gpe.currencies.usdInr).toFixed(6));
			}
			if (isInCorridor(gpe.currencies?.dxy, MARKET_BRIEF_CORRIDORS.dxyIndex)) {
				base.macro.dxyIndex = gpe.currencies.dxy;
			}
			if (isInCorridor(gpe.macroIndicators?.indiaCpiInflation?.value, MARKET_BRIEF_CORRIDORS.indiaCpi)) {
				base.macro.indiaCpiAssumed = gpe.macroIndicators.indiaCpiInflation.value;
			}
			if (isInCorridor(gpe.fixedIncome?.us10YTreasury, MARKET_BRIEF_CORRIDORS.us10YTreasury)) {
				base.macro.us10YTreasury = gpe.fixedIncome.us10YTreasury;
			}
			if (isInCorridor(gpe.fixedIncome?.us2YTreasury, MARKET_BRIEF_CORRIDORS.us2YTreasury)) {
				base.macro.us2YTreasury = gpe.fixedIncome.us2YTreasury;
			}
			if (isInCorridor(gpe.fixedIncome?.gsec10YYield, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
				base.sovereign.gsec10Y = gpe.fixedIncome.gsec10YYield;
				base.sovereign.realYield10Y = parseFloat((gpe.fixedIncome.gsec10YYield - base.macro.indiaCpiAssumed).toFixed(2));
			}
			if (isInCorridor(gpe.fixedIncome?.gsec2YYield, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
				base.sovereign.gsec2Y = gpe.fixedIncome.gsec2YYield;
			}
			if (isInCorridor(gpe.fixedIncome?.gsec5YYield, MARKET_BRIEF_CORRIDORS.gsec10Y)) {
				base.sovereign.gsec5Y = gpe.fixedIncome.gsec5YYield;
			}
			if (isInCorridor(gpe.fixedIncome?.trepsWar, MARKET_BRIEF_CORRIDORS.trepsWar)) {
				base.sovereign.trepsWar = gpe.fixedIncome.trepsWar;
			}
			if (gpe.fixedIncome?.sovereignYields && gpe.fixedIncome.sovereignYields.length > 0) {
				base.sovereign.sovereignYields = gpe.fixedIncome.sovereignYields.map((s) => ({
					tenor: s.tenor,
					securityName: s.securityName,
					yieldPercent: s.yieldPercent,
					changeBps: s.changeBps,
					cleanPrice: s.cleanPrice ?? 101.0,
				}));
			}
			if (isInCorridor(gpe.commodities?.brentCrudeUsd, MARKET_BRIEF_CORRIDORS.brentUsd)) {
				base.commodities.brentUsd = gpe.commodities.brentCrudeUsd;
			}
			if (isInCorridor(gpe.commodities?.brentCrudeMcxInr, MARKET_BRIEF_CORRIDORS.brentMcxInr)) {
				base.commodities.brentMcxInr = gpe.commodities.brentCrudeMcxInr;
			}
			if (isInCorridor(gpe.commodities?.goldMcxInr, MARKET_BRIEF_CORRIDORS.goldMcxInr)) {
				base.commodities.goldMcxPrice = gpe.commodities.goldMcxInr;
			}
			if (isInCorridor(gpe.commodities?.silverMcxInr, MARKET_BRIEF_CORRIDORS.silverMcxInr)) {
				base.commodities.silverMcxPrice = gpe.commodities.silverMcxInr;
			}
			if (isInCorridor(gpe.commodities?.naturalGasInr, MARKET_BRIEF_CORRIDORS.naturalGasMcxInr)) {
				base.commodities.naturalGasMcxPrice = gpe.commodities.naturalGasInr;
			}
			// Map GPE Indian & Global indices so base.indices is never left on static canonical fallbacks
			const allGpeIndices = [
				...(gpe.indices?.indian ?? []),
				...(gpe.indices?.global ?? []),
			];
			if (allGpeIndices.length > 0) {
				base.indices = { ...(base.indices || {}) };
				const findGpeIdx = (isin: string, symbol: string) => {
					const hit = allGpeIndices.find((item) => item.isin === isin || item.symbol === symbol);
					return hit && Number.isFinite(hit.price) && hit.price > 0
						? { price: hit.price, changePercent: Number.isFinite(hit.changePercent) ? hit.changePercent : 0 }
						: null;
				};
				const nifty = findGpeIdx("IDX_NIFTY_50", "NIFTY50");
				if (nifty) base.indices.nifty50 = nifty;
				const sensex = findGpeIdx("IDX_SENSEX", "SENSEX");
				if (sensex) base.indices.sensex = sensex;
				const bankNifty = findGpeIdx("IDX_BANKNIFTY", "BANKNIFTY");
				if (bankNifty) base.indices.bankNifty = bankNifty;
				const sp500 = findGpeIdx("IDX_SP500", "SPX");
				if (sp500) base.indices.sp500 = sp500;
				const nasdaq = findGpeIdx("IDX_NASDAQ", "NDX");
				if (nasdaq) base.indices.nasdaq = nasdaq;
				const dow = findGpeIdx("IDX_DOW", "DJI");
				if (dow) base.indices.dow = dow;
				const nikkei = findGpeIdx("IDX_NIKKEI225", "N225");
				if (nikkei) base.indices.nikkei225 = nikkei;
			}
			if (gpe.cdsIrdPulse) {
				base.cdsIrdPulse = gpe.cdsIrdPulse;
			}
			if (gpe.provenance) {
				base.provenance = gpe.provenance;
			}
		} else {
			feedStatus.push({
				feedId: "golden-pricing",
				status: gpeOutcome.ok ? "fallback" : "error",
				latencyMs: gpeOutcome.latencyMs,
				asOf: base.timestamp,
				error: gpeOutcome.ok ? undefined : gpeOutcome.error,
			});
		}

		// 2b. Apply Google Workspace Sheets Live Benchmarks (zero-block =GOOGLEFINANCE advisory feed)
		if (sheetsOutcome.ok && sheetsOutcome.data && sheetsOutcome.data.rowsLoaded > 0) {
			const gs = sheetsOutcome.data;
			base.indices = { ...(base.indices || {}) };
			if (gs.indices.nifty50) base.indices.nifty50 = gs.indices.nifty50;
			if (gs.indices.sensex) base.indices.sensex = gs.indices.sensex;
			if (gs.indices.bankNifty) base.indices.bankNifty = gs.indices.bankNifty;
			if (gs.indices.indiaVix) base.indices.indiaVix = gs.indices.indiaVix;
			if (gs.indices.sp500) base.indices.sp500 = gs.indices.sp500;
			if (gs.indices.nasdaq) base.indices.nasdaq = gs.indices.nasdaq;
			if (gs.indices.dow) base.indices.dow = gs.indices.dow;
			if (gs.indices.cboeVix) base.indices.cboeVix = gs.indices.cboeVix;
			if (gs.indices.nikkei225) base.indices.nikkei225 = gs.indices.nikkei225;
			if (gs.indices.ftse100) base.indices.ftse100 = gs.indices.ftse100;
			if (gs.indices.dax40) base.indices.dax40 = gs.indices.dax40;
			if (gs.indices.euroStoxx50) base.indices.euroStoxx50 = gs.indices.euroStoxx50;
			if (gs.indices.hangSeng) base.indices.hangSeng = gs.indices.hangSeng;
			if (gs.indices.hscei) base.indices.hscei = gs.indices.hscei;
			if (gs.forex.eurInr) base.forex.eurInr = gs.forex.eurInr;
			if (gs.forex.gbpInr) base.forex.gbpInr = gs.forex.gbpInr;
			if (gs.forex.eurUsd) base.forex.eurUsd = gs.forex.eurUsd;
			if (gs.forex.gbpUsd) base.forex.gbpUsd = gs.forex.gbpUsd;
			if (gs.forex.usdJpy) base.forex.usdJpy = gs.forex.usdJpy;
			if (gs.forex.usdCny) base.forex.usdCny = gs.forex.usdCny;

			if (isInCorridor(gs.forex.usdInr, MARKET_BRIEF_CORRIDORS.usdInr)) {
				base.forex.usdInr = gs.forex.usdInr;
				base.forex.inrUsd = Number((1 / gs.forex.usdInr).toFixed(6));
				if (gs.forex.usdInrChangePct !== undefined) {
					base.forex.changePercent = gs.forex.usdInrChangePct;
				}
				base.forex.source = "Google Finance via FintekPro Workspace (~15m delayed)";
			}

			// Apply verified Official_Macro_Rates overrides when explicitly populated with AsOfDate
			if (isInCorridor(gs.macro.gsec10Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec10Y = gs.macro.gsec10Y;
			if (isInCorridor(gs.macro.gsec5Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec5Y = gs.macro.gsec5Y;
			if (isInCorridor(gs.macro.gsec2Y, MARKET_BRIEF_CORRIDORS.gsec10Y)) base.sovereign.gsec2Y = gs.macro.gsec2Y;
			if (isInCorridor(gs.macro.trepsWar, MARKET_BRIEF_CORRIDORS.trepsWar)) base.sovereign.trepsWar = gs.macro.trepsWar;
			if (isInCorridor(gs.macro.miborOvernight, MARKET_BRIEF_CORRIDORS.trepsWar)) base.sovereign.miborOvernight = gs.macro.miborOvernight;
			if (isInCorridor(gs.macro.indiaCpi, MARKET_BRIEF_CORRIDORS.indiaCpi)) base.macro.indiaCpiAssumed = gs.macro.indiaCpi;
			if (isInCorridor(gs.macro.us10Y, MARKET_BRIEF_CORRIDORS.us10YTreasury)) base.macro.us10YTreasury = gs.macro.us10Y;
			if (isInCorridor(gs.macro.us2Y, MARKET_BRIEF_CORRIDORS.us2YTreasury)) base.macro.us2YTreasury = gs.macro.us2Y;
			if (isInCorridor(gs.macro.dxyIndex, MARKET_BRIEF_CORRIDORS.dxyIndex)) base.macro.dxyIndex = gs.macro.dxyIndex;
			if (isInCorridor(gs.macro.brentUsd, MARKET_BRIEF_CORRIDORS.brentUsd)) base.commodities.brentUsd = gs.macro.brentUsd;
			if (isInCorridor(gs.macro.brentMcxInr, MARKET_BRIEF_CORRIDORS.brentMcxInr)) base.commodities.brentMcxInr = gs.macro.brentMcxInr;
			if (isInCorridor(gs.macro.goldMcxInr, MARKET_BRIEF_CORRIDORS.goldMcxInr)) base.commodities.goldMcxPrice = gs.macro.goldMcxInr;
			if (isInCorridor(gs.macro.goldComexUsd, MARKET_BRIEF_CORRIDORS.goldComexUsd)) base.commodities.goldComexPrice = gs.macro.goldComexUsd;
			if (isInCorridor(gs.macro.silverMcxInr, MARKET_BRIEF_CORRIDORS.silverMcxInr)) base.commodities.silverMcxPrice = gs.macro.silverMcxInr;
			if (isInCorridor(gs.macro.silverComexUsd, MARKET_BRIEF_CORRIDORS.silverComexUsd)) base.commodities.silverComexPrice = gs.macro.silverComexUsd;
			if (isInCorridor(gs.macro.natGasMcxInr, MARKET_BRIEF_CORRIDORS.naturalGasMcxInr)) base.commodities.naturalGasMcxPrice = gs.macro.natGasMcxInr;
			if (isInCorridor(gs.macro.copperMcxInr, MARKET_BRIEF_CORRIDORS.copperMcxInr)) base.commodities.copperMcxPrice = gs.macro.copperMcxInr;

			// If Tier-1 market-movers failed, populate verified top movers from Google Sheets Indian equities
			const moversLive = feedStatus.some((f) => f.feedId === "market-movers" && f.status === "live");
			if (!moversLive && gs.equities.length >= 2) {
				const withChg = gs.equities.filter((e) => e.changePercent !== null);
				const gainers = withChg
					.filter((e) => (e.changePercent ?? 0) > 0)
					.sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0))
					.slice(0, 3)
					.map((g) => ({
						name: g.name,
						symbol: g.symbol,
						price: g.price,
						change: Math.abs(g.changePercent ?? 0),
						direction: "up" as const,
						currency: g.currency,
					}));
				const losers = withChg
					.filter((e) => (e.changePercent ?? 0) < 0)
					.sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0))
					.slice(0, 3)
					.map((l) => ({
						name: l.name,
						symbol: l.symbol,
						price: l.price,
						change: -Math.abs(l.changePercent ?? 0),
						direction: "down" as const,
						currency: l.currency,
					}));
				const combined = [...gainers, ...losers];
				if (combined.length > 0) {
					base.topMovers = combined;
					const idx = feedStatus.findIndex((f) => f.feedId === "market-movers");
					const entry: MarketBriefFeedHealth = {
						feedId: "market-movers",
						status: "live",
						latencyMs: sheetsOutcome.latencyMs,
						asOf: gs.calculation_timestamp,
						sourceTable: "google_workspace_sheets",
					};
					if (idx >= 0) feedStatus[idx] = entry;
					else feedStatus.push(entry);
					liveFeedsLoaded++;
				}
			}

			base.provenance = {
				indicesSource: "Google Finance (Google Workspace ~15m delayed)",
				fxSource: "Google Finance (Google Workspace ~15m delayed)",
				ratesSource: base.provenance?.ratesSource ?? "CCIL / FBIL",
				mcxSource: base.provenance?.mcxSource ?? "MCX / DB EOD",
				ncdexSource: base.provenance?.ncdexSource ?? "NCDEX / DB EOD",
			};

			feedStatus.push({
				feedId: "google-workspace-sheets",
				status: "live",
				latencyMs: sheetsOutcome.latencyMs,
				asOf: gs.calculation_timestamp,
				sourceTable: "google_workspace_sheets",
				settledDate: gs.asOfDate,
			});
		}

		// 3. Apply Sovereign Yield Curve SSOT (2Y / 5Y / 10Y) — guarantees 10Y–2Y arithmetic parity
		if (region === "india") {
			if (yieldCurveOutcome.ok && yieldCurveOutcome.data) {
				const curve = yieldCurveOutcome.data;
				const curveIsLive = base.isLiveMarketHours && curve.isLive;
				if (curveIsLive) liveFeedsLoaded++;
				feedStatus.push({
					feedId: "sovereign-yield-curve",
					status: curveIsLive ? "live" : "db_eod_fallback",
					latencyMs: yieldCurveOutcome.latencyMs,
					asOf: base.timestamp,
					sourceTable: curveIsLive ? undefined : "sovereign_yield_curve",
					settledDate: curve.curveDate,
				});
				base.sovereign.gsec10Y = curve.yield10y;
				base.sovereign.gsec2Y = curve.yield2y;
				base.sovereign.gsec5Y = curve.yield5y;
				base.sovereign.spread10Y2YBps = curve.spread10yMinus2yBps;
				base.sovereign.realYield10Y = parseFloat((curve.yield10y - base.macro.indiaCpiAssumed).toFixed(2));
				base.sovereign.yieldCurveSlope = curve.curveSlopeFormatted;
				base.sovereign.sovereignYields = curve.sovereignYields
					.filter((s) => s.tenor !== "1Y")
					.map((s) => ({
						tenor: s.tenor,
						securityName: s.securityName,
						yieldPercent: s.yieldPercent,
						changeBps: s.changeBps,
						cleanPrice: s.cleanPrice,
					}));
			} else {
				feedStatus.push({
					feedId: "sovereign-yield-curve",
					status: yieldCurveOutcome.ok ? "fallback" : "error",
					latencyMs: yieldCurveOutcome.latencyMs,
					asOf: base.timestamp,
					error: yieldCurveOutcome.ok ? undefined : yieldCurveOutcome.error,
				});
			}

			// 4. Apply Commodity Market Service authoritative MCX / COMEX quotes
			if (commOutcome.ok && commOutcome.data?.success && commOutcome.data.data?.commodities) {
				const commData = commOutcome.data.data;
				const commIsLive = base.isLiveMarketHours;
				if (commIsLive) liveFeedsLoaded++;
				feedStatus.push({
					feedId: "commodity-benchmarks",
					status: commIsLive ? "live" : "db_eod_fallback",
					latencyMs: commOutcome.latencyMs,
					asOf: base.timestamp,
					settledDate: commData.asOfDate || base.settledAsOfDate,
				});

				const gold = commData.commodities.find((c) => c.id === "GOLD");
				const silver = commData.commodities.find((c) => c.id === "SILVER");
				const crude = commData.commodities.find((c) => c.id === "CRUDE_OIL");
				const gas = commData.commodities.find((c) => c.id === "NATURAL_GAS");
				const copper = commData.commodities.find((c) => c.id === "COPPER");

				if (isInCorridor(gold?.mcxPrice, MARKET_BRIEF_CORRIDORS.goldMcxInr)) base.commodities.goldMcxPrice = gold.mcxPrice;
				if (isInCorridor(gold?.cmxPrice, MARKET_BRIEF_CORRIDORS.goldComexUsd)) base.commodities.goldComexPrice = gold.cmxPrice;
				if (isInCorridor(silver?.mcxPrice, MARKET_BRIEF_CORRIDORS.silverMcxInr)) base.commodities.silverMcxPrice = silver.mcxPrice;
				if (isInCorridor(silver?.cmxPrice, MARKET_BRIEF_CORRIDORS.silverComexUsd)) base.commodities.silverComexPrice = silver.cmxPrice;

				const resolvedBrent = isInCorridor(crude?.cmxPrice, MARKET_BRIEF_CORRIDORS.brentUsd)
					? crude.cmxPrice
					: isInCorridor(commData.crudeOilBreakevenStatus?.brentUsd, MARKET_BRIEF_CORRIDORS.brentUsd)
						? commData.crudeOilBreakevenStatus.brentUsd
						: null;
				if (resolvedBrent !== null) base.commodities.brentUsd = resolvedBrent;
				if (isInCorridor(crude?.mcxPrice, MARKET_BRIEF_CORRIDORS.brentMcxInr)) base.commodities.brentMcxInr = crude.mcxPrice;
				if (isInCorridor(gas?.mcxPrice, MARKET_BRIEF_CORRIDORS.naturalGasMcxInr)) base.commodities.naturalGasMcxPrice = gas.mcxPrice;
				if (isInCorridor(gas?.cmxPrice, MARKET_BRIEF_CORRIDORS.naturalGasHenryHubUsd)) base.commodities.naturalGasHenryHubUsd = gas.cmxPrice;
				if (isInCorridor(copper?.mcxPrice, MARKET_BRIEF_CORRIDORS.copperMcxInr)) base.commodities.copperMcxPrice = copper.mcxPrice;
				if (isInCorridor(copper?.cmxPrice, MARKET_BRIEF_CORRIDORS.copperComexUsd)) base.commodities.copperComexUsd = copper.cmxPrice;
			} else {
				feedStatus.push({
					feedId: "commodity-benchmarks",
					status: commOutcome.ok ? "fallback" : "error",
					latencyMs: commOutcome.latencyMs,
					asOf: base.timestamp,
					error: commOutcome.ok ? undefined : commOutcome.error,
				});
			}

			// 5. Apply Multi-Exchange Market Service (BSE Breadth, GIFT Nifty, FII/DII Cash Flows)
			if (multiExOutcome.ok && multiExOutcome.data?.success && multiExOutcome.data.data) {
				base.multiExchange = multiExOutcome.data.data;
				const multiExIsLive = base.isLiveMarketHours;
				if (multiExIsLive) liveFeedsLoaded++;
				feedStatus.push({
					feedId: "multi-exchange",
					status: multiExIsLive ? "live" : "db_eod_fallback",
					latencyMs: multiExOutcome.latencyMs,
					asOf: base.timestamp,
					settledDate: multiExOutcome.data.data.institutionalFlows?.asOfDate || base.settledAsOfDate,
				});
			} else {
				feedStatus.push({
					feedId: "multi-exchange",
					status: multiExOutcome.ok ? "fallback" : "error",
					latencyMs: multiExOutcome.latencyMs,
					asOf: base.timestamp,
					error: multiExOutcome.ok ? undefined : multiExOutcome.error,
				});
			}

			// 6. Hydrate CDS/IRD Pulse if GPE did not already supply it
			if (!base.cdsIrdPulse) {
				const cdsOutcome = await retryFeedWithBackoff(
					async () => {
						const { getInstitutionalDerivativesBriefPulse } = await import("./currency-ird-analytics-service");
						const { centralBankPolicyService } = await import("./macro/central-bank-policy-service");
						const rbiPolicy = await centralBankPolicyService.getActiveRate("RBI").catch(() => null);
						return await getInstitutionalDerivativesBriefPulse({
							usdInrSpot: base.forex.usdInr,
							rbiRepoRate: rbiPolicy?.policyRatePct ?? 6.00,
						});
					},
					{ label: "cds-ird-pulse", maxRetries: 1, baseDelayMs: 100, timeoutMs: 3000 },
				);
				if (cdsOutcome.ok && cdsOutcome.data) {
					base.cdsIrdPulse = cdsOutcome.data;
					const cdsIsLive = base.isLiveMarketHours && Boolean(cdsOutcome.data.isLiveExchangeFeed);
					if (cdsIsLive) liveFeedsLoaded++;
					feedStatus.push({
						feedId: "cds-ird-pulse",
						status: cdsIsLive ? "live" : "db_eod_fallback",
						latencyMs: cdsOutcome.latencyMs,
						asOf: base.timestamp,
					});
				} else {
					feedStatus.push({
						feedId: "cds-ird-pulse",
						status: cdsOutcome.ok ? "fallback" : "error",
						latencyMs: cdsOutcome.latencyMs,
						asOf: base.timestamp,
						error: cdsOutcome.ok ? undefined : cdsOutcome.error,
					});
				}
			} else {
				const cdsIsLive = base.isLiveMarketHours && Boolean(base.cdsIrdPulse.isLiveExchangeFeed);
				if (cdsIsLive) liveFeedsLoaded++;
				feedStatus.push({
					feedId: "cds-ird-pulse",
					status: cdsIsLive ? "live" : "db_eod_fallback",
					latencyMs: 0,
					asOf: base.timestamp,
				});
			}
		}

		// Tier-2 Fallback: Hydrate ONLY feeds that actually failed/errored (never overwrite
		// already-settled DB EOD / Google Sheets / live feeds during off-market hours or weekends).
		const hasResolvedFeed = (feedId: string) =>
			feedStatus.some((f) => f.feedId === feedId && (f.status === "live" || f.status === "db_eod_fallback"));
		const missingFeeds = {
			movers: !hasResolvedFeed("market-movers"),
			goldenPricing: !hasResolvedFeed("golden-pricing"),
			sovereignCurve: region === "india" && !hasResolvedFeed("sovereign-yield-curve"),
			commodities: region === "india" && !hasResolvedFeed("commodity-benchmarks"),
			multiExchange: region === "india" && !hasResolvedFeed("multi-exchange"),
		};

		let dbEodFallbackFeeds = feedStatus.filter((f) => f.status === "db_eod_fallback").length;
		let dbEodTablesUsed: string[] = Array.from(
			new Set(
				feedStatus
					.filter((f) => f.status === "db_eod_fallback" && f.sourceTable)
					.map((f) => f.sourceTable as string),
			),
		);

		if (Object.values(missingFeeds).some(Boolean)) {
			const eodResult = await hydrateSnapshotFromDbEod(base, region, missingFeeds);
			dbEodTablesUsed = Array.from(new Set([...dbEodTablesUsed, ...eodResult.tablesUsed]));

			// Replace failed feedHealth entries with db_eod_fallback provenance entries
			for (const eodHealth of eodResult.feedHealth) {
				const idx = feedStatus.findIndex((f) => f.feedId === eodHealth.feedId);
				if (idx >= 0) {
					feedStatus[idx] = eodHealth;
				} else {
					feedStatus.push(eodHealth);
				}
			}
			dbEodFallbackFeeds = feedStatus.filter((f) => f.status === "db_eod_fallback").length;

			if (eodResult.latestSettledDate && !base.isLiveMarketHours) {
				base.settledAsOfDate = eodResult.latestSettledDate;
			}
			if (dbEodTablesUsed.length > 0 && !base.provenance) {
				base.provenance = {
					indicesSource: `FintekPro DB EOD (${dbEodTablesUsed.join(", ")})`,
					fxSource: "FintekPro DB EOD (golden_prices: FX_USDINR)",
					ratesSource: dbEodTablesUsed.includes("sovereign_yield_curve")
						? "FintekPro DB EOD (sovereign_yield_curve)"
						: "FintekPro DB EOD (golden_prices)",
					mcxSource: "FintekPro DB EOD (golden_prices: COMM_*)",
					ncdexSource: "FintekPro DB EOD (golden_prices)",
				};
			}
		}

		// Finalize arithmetically derived fields so snapshot is 100% self-consistent
		base.commodities.crudeInflationRiskStatus = classifyCrudeInflationRegime(base.commodities.brentUsd).statusText;
		if (base.sovereign.gsec2Y != null) {
			const finalSpreadBps = Math.round((base.sovereign.gsec10Y - base.sovereign.gsec2Y) * 100);
			base.sovereign.spread10Y2YBps = finalSpreadBps;
			const finalSlopeLabel =
				finalSpreadBps < 0 ? "Inverted" : finalSpreadBps <= 15 ? "Flat" : "Normal Upward";
			base.sovereign.yieldCurveSlope = `${finalSlopeLabel} (${finalSpreadBps >= 0 ? "+" : ""}${finalSpreadBps} bps)`;
		}
		// Keep sovereignYields array strictly synchronized with headline gsec10Y / gsec5Y / gsec2Y
		if (Array.isArray(base.sovereign.sovereignYields) && base.sovereign.sovereignYields.length > 0) {
			base.sovereign.sovereignYields = base.sovereign.sovereignYields.map((entry) => {
				if (entry.tenor === "10Y") return { ...entry, yieldPercent: base.sovereign.gsec10Y };
				if (entry.tenor === "5Y" && base.sovereign.gsec5Y != null) return { ...entry, yieldPercent: base.sovereign.gsec5Y };
				if (entry.tenor === "2Y" && base.sovereign.gsec2Y != null) return { ...entry, yieldPercent: base.sovereign.gsec2Y };
				return entry;
			});
		}
		base.sovereign.realYield10Y = parseFloat((base.sovereign.gsec10Y - base.macro.indiaCpiAssumed).toFixed(2));
		base.forex.inrUsd = Number((1 / base.forex.usdInr).toFixed(6));
		base.calculation_timestamp = new Date().toISOString();
		base.feedStatus = feedStatus;
		base.explainability = buildSnapshotExplainability(base, liveFeedsLoaded, totalExpectedFeeds, dbEodFallbackFeeds, dbEodTablesUsed);

		this.snapshotCache.set(region, {
			snapshot: base,
			fetchedAt: Date.now(),
		});

		// Persist to distributed L2 Redis cache (60s during live market hours, 1800s off-market)
		try {
			const { getSharedRedis } = await import("../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis?.isOpen) {
				const ttl = base.isLiveMarketHours ? 60 : 1800;
				await redis.setEx(`cache:market_brief_snapshot:${region}`, ttl, JSON.stringify(base));
			}
		} catch {
			/* non-fatal */
		}

		// Operational Telemetry Bus & GCR v1.0 Structured Logging
		const latencyMs = Date.now() - t0;
		const effectiveFeeds = liveFeedsLoaded + dbEodFallbackFeeds * 0.85;
		const feedRatio = totalExpectedFeeds > 0 ? Math.min(1, effectiveFeeds / totalExpectedFeeds) : 0;
		const dynamicQualityScore = Math.max(50, Math.min(100, Math.round(52 + feedRatio * 48)));

		logger.info("[MarketBriefEngine] Snapshot synchronized", {
			event: "MARKET_BRIEF_SNAPSHOT_REFRESHED",
			user_id: "SYSTEM",
			latency_ms: latencyMs,
			status: liveFeedsLoaded > 0 || dbEodFallbackFeeds > 0 ? "success" : "degraded",
			region,
			engine_version: MARKET_BRIEF_ENGINE_VERSION,
			liveFeedsLoaded,
			dbEodFallbackFeeds,
			dbEodTablesUsed,
			totalExpectedFeeds,
			qualityScore: dynamicQualityScore,
		});

		telemetryBus.report({
			engineId: "market-brief-engine",
			engineName: "Daily Market Brief Engine",
			category: "AI Orchestration",
			reportedAt: new Date().toISOString(),
			latencyMs,
			qualityScore: dynamicQualityScore,
			itemsProcessed: 1,
			errorCount: liveFeedsLoaded === 0 && dbEodFallbackFeeds === 0 ? 1 : 0,
			meta: {
				region,
				engine_version: MARKET_BRIEF_ENGINE_VERSION,
				timestamp: base.timestamp,
				liveFeedsLoaded,
				dbEodFallbackFeeds,
				dbEodTablesUsed,
				totalExpectedFeeds,
				feedStatus,
			},
		});

		return base;
	}

	/**
	 * Explicitly purges cached snapshots (both L1 in-process and L2 Redis)
	 * and immediately re-hydrates with live multi-exchange & commodity feeds.
	 *
	 * @param region - Target region or "all"
	 * @returns Freshly refreshed MarketBriefSnapshot
	 */
	async purge(region: string = "india"): Promise<MarketBriefSnapshot> {
		if (region === "all") {
			this.snapshotCache.clear();
		} else {
			this.snapshotCache.delete(normalizeBriefRegion(region));
		}

		try {
			const { getSharedRedis } = await import("../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis?.isOpen) {
				if (region === "all") {
					// O(1) targeted deletion across all known normalized brief regions (eliminates blocking KEYS)
					const allRegionKeys = ["india", "us", "europe", "asia", "global"].map(
						(r) => `cache:market_brief_snapshot:${r}`,
					);
					await redis.del(allRegionKeys);
				} else {
					await redis.del(`cache:market_brief_snapshot:${normalizeBriefRegion(region)}`);
				}
			}
		} catch {
			/* non-fatal */
		}

		return await this.refreshSnapshot(region === "all" ? "india" : normalizeBriefRegion(region));
	}
}

export const inProcessMarketSnapshotStore = new InProcessMarketSnapshotStore();

/**
 * Institutional Single-Source-of-Truth (SSOT) macro benchmark contract shared across
 * Daily Market Brief, Global Macro Transmission, Central Macro Context Bus (CMCB),
 * and Pick of the Day (POTD) engines so conflicting or hardcoded values can never spread.
 */
export interface VerifiedMacroBenchmarks {
	engine_version: string;
	calculation_timestamp: string;
	asOfDate: string;
	dataMode: "LIVE" | "EOD_SETTLED";
	provenanceTier: "LIVE" | "DB_EOD_SETTLED" | "CANONICAL_FALLBACK";
	isFallbackSnapshot: boolean;
	gsec10YYield: number;
	gsec2YYield: number;
	tenMinusTwoBps: number;
	yieldCurveSlope: string;
	yieldCurveSlopeLabel: "Normal Upward" | "Flat" | "Inverted";
	indiaCpi: number;
	realYield10Y: number;
	trepsWar: number;
	brentCrudeUsd: number;
	brentMcxInr: number;
	crudeRegime: "comfort" | "elevated" | "stress";
	usdInr: number;
	inrUsd: number;
	dxyIndex: number;
	dxyBand: "weak" | "neutral" | "strong";
	us10YTreasury: number;
	us2YTreasury: number;
	fiiNetCr: number | null;
	diiNetCr: number | null;
	monthlyMfSipRunRateCr: number | null;
}

/**
 * Retrieves the canonical, cross-engine verified macro benchmarks from the Daily Market Brief SSOT.
 *
 * @param region - Target market region (defaults to "india")
 * @param forceFresh - Whether to bypass L1/L2 SWR cache
 * @returns VerifiedMacroBenchmarks with explicit provenanceTier and isFallbackSnapshot flags
 * @edgeCases Never throws; marks provenanceTier = "CANONICAL_FALLBACK" if both Tier-1 live and Tier-2 DB EOD feeds failed.
 */
export async function getVerifiedMacroBenchmarks(
	region: string = "india",
	forceFresh = false,
): Promise<VerifiedMacroBenchmarks> {
	const snap = await inProcessMarketSnapshotStore.getSnapshot(region, forceFresh);
	const feedHealth = snap.feedStatus || [];
	const liveCount = feedHealth.filter((f) => f.status === "live").length;
	const dbEodCount = feedHealth.filter((f) => f.status === "db_eod_fallback").length;

	const provenanceTier: VerifiedMacroBenchmarks["provenanceTier"] =
		snap.isLiveMarketHours && liveCount > 0
			? "LIVE"
			: liveCount > 0 || dbEodCount > 0
				? "DB_EOD_SETTLED"
				: "CANONICAL_FALLBACK";

	const gsec10YYield = snap.sovereign.gsec10Y;
	const gsec2YYield =
		snap.sovereign.gsec2Y ??
		snap.sovereign.sovereignYields.find((s) => s.tenor === "2Y")?.yieldPercent ??
		gsec10YYield;
	const tenMinusTwoBps = snap.sovereign.spread10Y2YBps ?? Math.round((gsec10YYield - gsec2YYield) * 100);
	const yieldCurveSlopeLabel: VerifiedMacroBenchmarks["yieldCurveSlopeLabel"] =
		tenMinusTwoBps < 0 ? "Inverted" : tenMinusTwoBps <= 15 ? "Flat" : "Normal Upward";
	const indiaCpi = snap.macro.indiaCpiAssumed;
	const realYield10Y = parseFloat((gsec10YYield - indiaCpi).toFixed(2));
	const brentCrudeUsd = snap.commodities.brentUsd;
	const dxyIndex = snap.macro.dxyIndex;

	const crudeRegime: VerifiedMacroBenchmarks["crudeRegime"] =
		brentCrudeUsd > INDIA_CRUDE_STRESS_THRESHOLD_USD
			? "stress"
			: brentCrudeUsd > INDIA_CRUDE_COMFORT_THRESHOLD_USD
				? "elevated"
				: "comfort";

	const dxyBand: VerifiedMacroBenchmarks["dxyBand"] =
		dxyIndex > 105.0 ? "strong" : dxyIndex < 98.0 ? "weak" : "neutral";

	const flows: any = snap.multiExchange?.institutionalFlows;
	const rawFii = flows?.fiiNetCr ?? flows?.fiiNetInflowCr;
	const rawDii = flows?.diiNetCr ?? flows?.diiNetInflowCr;
	const rawSip = flows?.monthlyMfSipRunRateCr ?? flows?.monthlySipCr;

	return {
		engine_version: snap.engine_version,
		calculation_timestamp: snap.calculation_timestamp,
		asOfDate: snap.settledAsOfDate || snap.asOfDate,
		dataMode: snap.dataMode || (snap.isLiveMarketHours ? "LIVE" : "EOD_SETTLED"),
		provenanceTier,
		isFallbackSnapshot: provenanceTier === "CANONICAL_FALLBACK",
		gsec10YYield,
		gsec2YYield,
		tenMinusTwoBps,
		yieldCurveSlope: `${yieldCurveSlopeLabel} (${tenMinusTwoBps >= 0 ? "+" : ""}${tenMinusTwoBps} bps)`,
		yieldCurveSlopeLabel,
		indiaCpi,
		realYield10Y,
		trepsWar: snap.sovereign.trepsWar,
		brentCrudeUsd,
		brentMcxInr: snap.commodities.brentMcxInr,
		crudeRegime,
		usdInr: snap.forex.usdInr,
		inrUsd: snap.forex.inrUsd,
		dxyIndex,
		dxyBand,
		us10YTreasury: snap.macro.us10YTreasury,
		us2YTreasury: snap.macro.us2YTreasury,
		fiiNetCr: typeof rawFii === "number" && Number.isFinite(rawFii) ? rawFii : null,
		diiNetCr: typeof rawDii === "number" && Number.isFinite(rawDii) ? rawDii : null,
		monthlyMfSipRunRateCr: typeof rawSip === "number" && Number.isFinite(rawSip) ? rawSip : null,
	};
}
