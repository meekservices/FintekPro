/**
 * FintekPro Google Workspace Sheets Market Data Feed Service
 * Adheres strictly to FintekPro GCR v1.0 + SEBI FASP-AI v1.0
 *
 * Purpose:
 *   Reads verified, delayed (~15 min) market benchmarks from the FintekPro
 *   Google Workspace Master Sheet (`Live_Quotes` via =GOOGLEFINANCE() +
 *   `Official_Macro_Rates` for RBI/CCIL/FBIL/MCX) using Google Sheets API v4.
 *   Eliminates datacenter IP-blocking (Yahoo 429 / BSE 301 / NSE timeouts)
 *   for advisory-only Partner Portal & Daily Market Brief workflows.
 *
 * Architecture:
 *   - Layered service (/services), Drizzle ORM only for DB persistence
 *   - Zero hardcoded credentials (uses env vars / GCP ADC via google-auth-library)
 *   - Bounded retries (max 3) with exponential backoff & graceful degradation
 *   - Full GCR v1.0 explainability, engine_version, calculation_timestamp,
 *     and structured logs: { event, user_id, latency_ms, status }
 */

import { GoogleAuth } from "google-auth-library";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { goldenPrices } from "@shared/schema";
import { logger } from "../logger";
import { distributedCache } from "../utils/distributed-cache";
import { googleWorkspaceAuth, WORKSPACE_SCOPES } from "./google-workspace-auth";
import { MARKET_BRIEF_CORRIDORS, resolveRegionDate } from "./market-brief-engine";

export const GOOGLE_SHEETS_FEED_VERSION = "2.0.0-workspace-advisory";
export const GOOGLE_SHEETS_ADVISORY_DISCLAIMER =
	"Indicative market data sourced via Google Workspace / Google Finance (~15 min delayed). For advisory and proposal preparation only; not for live trade execution. Investments in securities market are subject to market risks.";

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 250;
const REQUEST_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 2 * 60 * 1000; // 2-minute in-process cache
const CACHE_TTL_SECONDS = 120;
const DISTRIBUTED_CACHE_KEY = "gsheets:benchmarks:snapshot:v2";
const OPTIONAL_TABS_BACKOFF_MS = 15 * 60 * 1000; // 15-minute backoff when optional tabs are absent
const GOLDEN_PRICE_BATCH_SIZE = 100;

export interface SheetBenchmarkRow {
	isin: string;
	symbol: string;
	name: string;
	category: string;
	price: number;
	changePercent: number | null;
	high52w?: number | null;
	low52w?: number | null;
	currency: string;
	exchange: string;
	source: string;
	asOfDate: string;
}

export interface SheetScreenerQuote {
	symbol: string;
	companyName: string;
	exchange: string;
	country: string;
	sector: string;
	price: number;
	changePercent: number | null;
	pe: number | null;
	eps: number | null;
	marketCap: number | null;
	high52w: number | null;
	low52w: number | null;
	volume?: number | null;
	avgVolume?: number | null;
	beta?: number | null;
	currency: string;
	asOfDate: string;
}

export interface SheetBenchmarkHistoryRow {
	isin: string;
	symbol: string;
	priceDate: string;
	closePrice: number;
}

export interface GoogleSheetsFeedSnapshot {
	engine_version: string;
	calculation_timestamp: string;
	sheetId: string;
	asOfDate: string;
	delayedMinutes: number;
	advisoryDisclaimer: string;
	rowsLoaded: number;
	rowsRejected: number;
	indices: {
		nifty50?: { price: number; changePercent: number };
		sensex?: { price: number; changePercent: number };
		bankNifty?: { price: number; changePercent: number };
		niftyIt?: { price: number; changePercent: number };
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
	forex: {
		usdInr?: number;
		usdInrChangePct?: number;
		eurInr?: number;
		gbpInr?: number;
		eurUsd?: number;
		gbpUsd?: number;
		usdJpy?: number;
		usdCny?: number;
		aedInr?: number;
		sgdInr?: number;
		jpyInr?: number;
	};
	macro: {
		gsec10Y?: number;
		gsec5Y?: number;
		gsec2Y?: number;
		trepsWar?: number;
		miborOvernight?: number;
		indiaCpi?: number;
		rbiRepo?: number;
		us10Y?: number;
		us2Y?: number;
		dxyIndex?: number;
		brentUsd?: number;
		brentMcxInr?: number;
		goldMcxInr?: number;
		goldComexUsd?: number;
		silverMcxInr?: number;
		silverComexUsd?: number;
		natGasMcxInr?: number;
		copperMcxInr?: number;
	};
	equities: SheetBenchmarkRow[];
	screenerUniverse: SheetScreenerQuote[];
	globalEquities?: SheetScreenerQuote[];
	benchmarkHistory?: SheetBenchmarkHistoryRow[];
	allRows: SheetBenchmarkRow[];
	explainability: {
		inputs_used: {
			sheetIdConfigured: boolean;
			liveQuoteRowsParsed: number;
			macroOverrideRowsParsed: number;
			rowsRejectedByCorridor: number;
		};
		formula_applied: string;
		intermediate_steps: string[];
	};
}

let cachedSnapshot: { data: GoogleSheetsFeedSnapshot; fetchedAt: number } | null = null;
let inFlightFetch: Promise<GoogleSheetsFeedSnapshot | null> | null = null;
let optionalTabsBackoffUntil = 0;
let dwdSheetsBackoffUntil = 0;
const DWD_SCOPE_BACKOFF_MS = 30 * 60 * 1000;

/**
 * Clears in-process snapshot cache and optional-tab/DWD backoffs (useful after provisioning or in tests).
 */
export function resetGoogleSheetsFeedCache(): void {
	cachedSnapshot = null;
	optionalTabsBackoffUntil = 0;
	dwdSheetsBackoffUntil = 0;
}

/**
 * Checks whether the Google Sheets benchmark feed is configured via environment variables.
 *
 * @returns True if FINTEKPRO_BENCHMARKS_SHEET_ID is set
 * @edgeCases Returns false if env var is empty or whitespace-only.
 */
export function isGoogleSheetsFeedConfigured(): boolean {
	return Boolean(process.env.FINTEKPRO_BENCHMARKS_SHEET_ID?.trim());
}

/**
 * Resolves Google Sheets API authorization headers with precedence:
 *   1. Fast-path API key when neither DWD nor Service Account JSON is configured
 *   2. Google Workspace Domain-Wide Delegation (DWD) via googleWorkspaceAuth
 *   3. GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_JSON (raw or base64)
 *   4. GOOGLE_SHEETS_API_KEY fallback
 *   5. Workload Identity / Application Default Credentials (ADC)
 *
 * @param scope - OAuth scope (defaults to spreadsheets.readonly)
 * @returns Object containing optional Bearer header and optional API key query parameter
 * @edgeCases Never logs or exposes credentials; falls back cleanly if ADC is unavailable.
 */
async function resolveSheetsAuth(
	scope: string = WORKSPACE_SCOPES.SHEETS_READONLY,
): Promise<{ authHeader?: string; apiKey?: string }> {
	const apiKey = process.env.GOOGLE_SHEETS_API_KEY?.trim();
	const wsSaRaw = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON?.trim();
	const gcpSaRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
	const dwdReady = googleWorkspaceAuth.isDwdConfigured();

	// 1. Deterministic API-key fast path when no service account / DWD is configured
	if (apiKey && !dwdReady && !wsSaRaw && !gcpSaRaw) {
		return { apiKey };
	}

	// 2. Google Workspace Domain-Wide Delegation (DWD)
	if (dwdReady && Date.now() >= dwdSheetsBackoffUntil) {
		try {
			const token = await googleWorkspaceAuth.getDelegatedAccessToken([scope]);
			if (token) {
				return { authHeader: `Bearer ${token}` };
			}
		} catch (dwdErr) {
			const errMsg = dwdErr instanceof Error ? dwdErr.message : String(dwdErr);
			if (
				errMsg.includes("unauthorized_client") ||
				errMsg.includes("invalid_scope") ||
				errMsg.includes("invalid_grant")
			) {
				dwdSheetsBackoffUntil = Date.now() + DWD_SCOPE_BACKOFF_MS;
			}
			// Fall through to raw Service Account JSON / API key / ADC
		}
	}

	// 3. Explicit Service Account JSON (Workspace or legacy env var, raw or base64)
	const saJson = wsSaRaw || gcpSaRaw;
	if (saJson) {
		try {
			const decoded = saJson.startsWith("{")
				? saJson
				: Buffer.from(saJson, "base64").toString("utf8");
			const auth = new GoogleAuth({
				scopes: [scope],
				credentials: JSON.parse(decoded) as Record<string, unknown>,
			});
			const client = await auth.getClient();
			const tokenResponse = await client.getAccessToken();
			if (tokenResponse?.token) {
				return { authHeader: `Bearer ${tokenResponse.token}` };
			}
		} catch {
			// Fall through to API key / ADC
		}
	}

	// 4. API key fallback
	if (apiKey) {
		return { apiKey };
	}

	// 5. Workload Identity / ADC fallback
	try {
		const auth = new GoogleAuth({ scopes: [scope] });
		const client = await auth.getClient();
		const tokenResponse = await client.getAccessToken();
		if (tokenResponse?.token) {
			return { authHeader: `Bearer ${tokenResponse.token}` };
		}
	} catch {
		// Unauthenticated fallback
	}

	return {};
}

/**
 * Normalizes a Google Sheets date value (ISO string, slash date, or Excel serial number) to YYYY-MM-DD.
 *
 * @param raw - Cell value returned with UNFORMATTED_VALUE render option
 * @returns YYYY-MM-DD string or null if invalid
 */
function parseSheetDate(raw: unknown): string | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === "number" && Number.isFinite(raw) && raw > 25569 && raw < 80000) {
		// Google Sheets serial date epoch is 1899-12-30
		const epochMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86_400_000;
		return new Date(epochMs).toISOString().slice(0, 10);
	}
	const s = String(raw).trim();
	if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
	const parsed = new Date(s);
	if (!Number.isNaN(parsed.getTime())) {
		return parsed.toISOString().slice(0, 10);
	}
	return null;
}

/**
 * Parses a numeric cell string safely.
 *
 * @param raw - Raw cell value from Google Sheets API
 * @returns Finite number or null
 * @edgeCases Rejects empty strings, #N/A, #ERROR!, NaN, and Infinity.
 */
function parseSheetNumber(raw: unknown): number | null {
	if (raw === null || raw === undefined) return null;
	const cleaned = String(raw).replace(/[,₹$%\s]/g, "").trim();
	if (!cleaned || cleaned.startsWith("#") || cleaned === "-" || cleaned === "N/A") {
		return null;
	}
	const num = Number(cleaned);
	return Number.isFinite(num) ? num : null;
}

/**
 * Validates a benchmark ISIN value against institutional MARKET_BRIEF_CORRIDORS.
 *
 * @param isin - Canonical benchmark ISIN
 * @param value - Parsed numeric price or yield
 * @returns True if value is finite, positive, and inside its institutional corridor
 * @edgeCases Unknown ISINs pass if strictly positive and finite.
 */
function isWithinBenchmarkCorridor(isin: string, value: number): boolean {
	if (!Number.isFinite(value) || value <= 0) return false;
	const corridorMap: Record<string, { min: number; max: number }> = {
		FX_USDINR: MARKET_BRIEF_CORRIDORS.usdInr,
		FX_DXY: MARKET_BRIEF_CORRIDORS.dxyIndex,
		YIELD_IN_10Y: MARKET_BRIEF_CORRIDORS.gsec10Y,
		YIELD_IN_5Y: MARKET_BRIEF_CORRIDORS.gsec10Y,
		YIELD_IN_2Y: MARKET_BRIEF_CORRIDORS.gsec10Y,
		RATE_TREPS_WAR: MARKET_BRIEF_CORRIDORS.trepsWar,
		RATE_FBIL_MIBOR: MARKET_BRIEF_CORRIDORS.trepsWar,
		MACRO_IN_CPI: MARKET_BRIEF_CORRIDORS.indiaCpi,
		YIELD_US_10Y: MARKET_BRIEF_CORRIDORS.us10YTreasury,
		YIELD_US_2Y: MARKET_BRIEF_CORRIDORS.us2YTreasury,
		COMM_BRENT: MARKET_BRIEF_CORRIDORS.brentUsd,
		COMM_BRENT_MCX: MARKET_BRIEF_CORRIDORS.brentMcxInr,
		COMM_GOLD_MCX: MARKET_BRIEF_CORRIDORS.goldMcxInr,
		COMM_GOLD_USD: MARKET_BRIEF_CORRIDORS.goldComexUsd,
		COMM_SILVER_MCX: MARKET_BRIEF_CORRIDORS.silverMcxInr,
		COMM_SILVER_USD: MARKET_BRIEF_CORRIDORS.silverComexUsd,
		COMM_NATGAS: MARKET_BRIEF_CORRIDORS.naturalGasMcxInr,
		COMM_COPPER: MARKET_BRIEF_CORRIDORS.copperMcxInr,
	};
	const corridor = corridorMap[isin];
	if (!corridor) return true;
	return value >= corridor.min && value <= corridor.max;
}

/**
 * Maps a sheet row category to the canonical `golden_prices.asset_class` column value.
 *
 * @param category - Category string from the Google Sheet
 * @returns Normalized asset class ("index" | "forex" | "bond" | "commodity" | "macro" | "equity")
 */
function mapCategoryToAssetClass(category: string): string {
	const c = category.toUpperCase();
	if (c.startsWith("INDEX")) return "index";
	if (c.startsWith("FX")) return "forex";
	if (c.startsWith("RATES")) return "bond";
	if (c.startsWith("COMMODITY")) return "commodity";
	if (c.startsWith("MACRO")) return "macro";
	return "equity";
}

/**
 * Fetches and parses the FintekPro Google Workspace Live Benchmarks Sheet with
 * bounded exponential backoff retries (max 3) and 2-minute singleflight caching.
 *
 * @param forceRefresh - Bypass in-process cache when true
 * @returns Validated GoogleSheetsFeedSnapshot, or null if unconfigured / unreachable
 * @edgeCases Never throws; logs structured error and returns null so callers degrade gracefully.
 */
export async function fetchGoogleSheetsBenchmarks(
	forceRefresh = false,
): Promise<GoogleSheetsFeedSnapshot | null> {
	const sheetId = process.env.FINTEKPRO_BENCHMARKS_SHEET_ID?.trim();
	if (!sheetId) return null;

	const now = Date.now();
	if (!forceRefresh && cachedSnapshot && now - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
		return cachedSnapshot.data;
	}

	if (!forceRefresh) {
		try {
			const shared = await distributedCache.getJson<GoogleSheetsFeedSnapshot>(DISTRIBUTED_CACHE_KEY);
			if (shared && shared.sheetId === sheetId && Array.isArray(shared.allRows)) {
				cachedSnapshot = { data: shared, fetchedAt: Date.now() };
				return shared;
			}
		} catch {
			/* fall through to HTTP fetch */
		}
	}

	if (!forceRefresh && inFlightFetch) {
		return inFlightFetch;
	}

	const run = async (): Promise<GoogleSheetsFeedSnapshot | null> => {
		const t0 = Date.now();
		const auth = await resolveSheetsAuth(WORKSPACE_SCOPES.SHEETS_READONLY);
		if (!auth.authHeader && !auth.apiKey) {
			logger.warn("[GoogleSheetsMarketFeed] Missing GCP credentials or GOOGLE_SHEETS_API_KEY", {
				event: "GOOGLE_SHEETS_FEED_UNAUTHENTICATED",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "skipped",
			});
			return null;
		}

		const ranges = [
			"Live_Quotes!A2:L120",
			"Official_Macro_Rates!A2:J60",
			"Screener_Universe!A2:P650",
		];
		const params = new URLSearchParams();
		for (const r of ranges) params.append("ranges", r);
		params.set("valueRenderOption", "UNFORMATTED_VALUE");
		if (auth.apiKey) params.set("key", auth.apiKey);

		const url = `${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}/values:batchGet?${params.toString()}`;
		const headers: Record<string, string> = { Accept: "application/json" };
		if (auth.authHeader) headers.Authorization = auth.authHeader;

		let lastError = "Unknown error";
		let payload: { valueRanges?: Array<{ range?: string; values?: unknown[][] }> } | null = null;

		for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
			try {
				const res = await fetch(url, {
					headers,
					signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
				});
				if (!res.ok) {
					throw new Error(`Sheets API HTTP ${res.status}`);
				}
				payload = (await res.json()) as { valueRanges?: Array<{ range?: string; values?: unknown[][] }> };
				break;
			} catch (err: unknown) {
				lastError = err instanceof Error ? err.message : String(err);
				if (attempt < MAX_RETRIES - 1) {
					await new Promise((r) => setTimeout(r, BASE_BACKOFF_MS * Math.pow(2, attempt)));
				}
			}
		}

		if (!payload?.valueRanges) {
			logger.error("[GoogleSheetsMarketFeed] Failed to fetch benchmark sheet after retries", {
				event: "GOOGLE_SHEETS_FEED_ERROR",
				user_id: "SYSTEM",
				latency_ms: Date.now() - t0,
				status: "error",
				error: lastError,
			});
			return null;
		}

		const todayIst = resolveRegionDate("india");
		const liveRowsRaw = payload.valueRanges[0]?.values ?? [];
		const macroRowsRaw = payload.valueRanges[1]?.values ?? [];
		const screenerRowsRaw = payload.valueRanges[2]?.values ?? [];

		const allRows: SheetBenchmarkRow[] = [];
		const equities: SheetBenchmarkRow[] = [];
		const screenerUniverse: SheetScreenerQuote[] = [];
		const indices: GoogleSheetsFeedSnapshot["indices"] = {};
		const forex: GoogleSheetsFeedSnapshot["forex"] = {};
		const macro: GoogleSheetsFeedSnapshot["macro"] = {};

		let liveQuoteRowsParsed = 0;
		let macroOverrideRowsParsed = 0;
		let rowsRejected = 0;

		// 1. Parse Live_Quotes tab (=GOOGLEFINANCE evaluated values)
		for (const row of liveRowsRaw) {
			const isin = String(row[0] ?? "").trim();
			const symbol = String(row[1] ?? "").trim();
			const name = String(row[2] ?? "").trim();
			const category = String(row[3] ?? "").trim();
			const price = parseSheetNumber(row[5]);
			if (!isin || price === null) continue;

			if (!isWithinBenchmarkCorridor(isin, price)) {
				rowsRejected++;
				continue;
			}

			const changePercent = parseSheetNumber(row[6]);
			const high52w = parseSheetNumber(row[7]);
			const low52w = parseSheetNumber(row[8]);
			const currency = String(row[9] ?? "INR").trim() || "INR";
			const exchange = String(row[10] ?? "NSE").trim() || "NSE";

			const parsed: SheetBenchmarkRow = {
				isin,
				symbol: symbol || isin,
				name: name || symbol || isin,
				category: category || "EQUITY_INDIA",
				price,
				changePercent,
				high52w,
				low52w,
				currency,
				exchange,
				source: "google_workspace_sheets",
				asOfDate: todayIst,
			};

			allRows.push(parsed);
			liveQuoteRowsParsed++;

			const chg = changePercent ?? 0;
			switch (isin) {
				case "IDX_NIFTY_50":
					indices.nifty50 = { price, changePercent: chg };
					break;
				case "IDX_SENSEX":
					indices.sensex = { price, changePercent: chg };
					break;
				case "IDX_BANKNIFTY":
					indices.bankNifty = { price, changePercent: chg };
					break;
				case "IDX_NIFTY_IT":
					indices.niftyIt = { price, changePercent: chg };
					break;
				case "IDX_INDIA_VIX":
					indices.indiaVix = { price, changePercent: chg };
					break;
				case "IDX_SP500":
					indices.sp500 = { price, changePercent: chg };
					break;
				case "IDX_NASDAQ":
					indices.nasdaq = { price, changePercent: chg };
					break;
				case "IDX_DOW":
					indices.dow = { price, changePercent: chg };
					break;
				case "IDX_CBOE_VIX":
					indices.cboeVix = { price, changePercent: chg };
					break;
				case "IDX_NIKKEI225":
					indices.nikkei225 = { price, changePercent: chg };
					break;
				case "IDX_FTSE100":
					indices.ftse100 = { price, changePercent: chg };
					break;
				case "IDX_DAX40":
					indices.dax40 = { price, changePercent: chg };
					break;
				case "IDX_EUROSTOXX50":
					indices.euroStoxx50 = { price, changePercent: chg };
					break;
				case "IDX_HANGSENG":
					indices.hangSeng = { price, changePercent: chg };
					break;
				case "IDX_HSCEI":
					indices.hscei = { price, changePercent: chg };
					break;
				case "FX_USDINR":
					forex.usdInr = price;
					if (changePercent !== null) forex.usdInrChangePct = changePercent;
					break;
				case "FX_EURINR":
					forex.eurInr = price;
					break;
				case "FX_GBPINR":
					forex.gbpInr = price;
					break;
				case "FX_EUR_USD":
					forex.eurUsd = price;
					break;
				case "FX_GBP_USD":
					forex.gbpUsd = price;
					break;
				case "FX_USD_JPY":
					forex.usdJpy = price;
					break;
				case "FX_USD_CNY":
					forex.usdCny = price;
					break;
				case "FX_AEDINR":
					forex.aedInr = price;
					break;
				case "FX_SGDINR":
					forex.sgdInr = price;
					break;
				case "FX_JPYINR":
					forex.jpyInr = price;
					break;
				default:
					if (category.toUpperCase() === "EQUITY_INDIA") {
						equities.push(parsed);
					}
			}
		}

		// 2. Parse Official_Macro_Rates tab (only rows with verified numeric value AND YYYY-MM-DD AsOfDate)
		const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
		for (const row of macroRowsRaw) {
			const isin = String(row[0] ?? "").trim();
			const symbol = String(row[1] ?? "").trim();
			const name = String(row[2] ?? "").trim();
			const category = String(row[3] ?? "").trim();
			const value = parseSheetNumber(row[4]);
			const changePercent = parseSheetNumber(row[6]);
			const asOfDate = String(row[7] ?? "").trim();
			const sourceLabel = String(row[8] ?? "Official Desk Verified").trim();

			if (!isin || value === null || !dateRegex.test(asOfDate)) continue;
			if (!isWithinBenchmarkCorridor(isin, value)) {
				rowsRejected++;
				continue;
			}

			const parsed: SheetBenchmarkRow = {
				isin,
				symbol: symbol || isin,
				name: name || symbol || isin,
				category: category || "MACRO_INDIA",
				price: value,
				changePercent,
				currency: isin.includes("USD") || isin.includes("US_") || isin === "COMM_BRENT" ? "USD" : "INR",
				exchange: sourceLabel,
				source: "google_workspace_sheets",
				asOfDate,
			};

			allRows.push(parsed);
			macroOverrideRowsParsed++;

			switch (isin) {
				case "YIELD_IN_10Y": macro.gsec10Y = value; break;
				case "YIELD_IN_5Y": macro.gsec5Y = value; break;
				case "YIELD_IN_2Y": macro.gsec2Y = value; break;
				case "RATE_TREPS_WAR": macro.trepsWar = value; break;
				case "RATE_FBIL_MIBOR": macro.miborOvernight = value; break;
				case "MACRO_IN_CPI": macro.indiaCpi = value; break;
				case "MACRO_IN_REPO": macro.rbiRepo = value; break;
				case "YIELD_US_10Y": macro.us10Y = value; break;
				case "YIELD_US_2Y": macro.us2Y = value; break;
				case "FX_DXY": macro.dxyIndex = value; break;
				case "COMM_BRENT": macro.brentUsd = value; break;
				case "COMM_BRENT_MCX": macro.brentMcxInr = value; break;
				case "COMM_GOLD_MCX": macro.goldMcxInr = value; break;
				case "COMM_GOLD_USD": macro.goldComexUsd = value; break;
				case "COMM_SILVER_MCX": macro.silverMcxInr = value; break;
				case "COMM_SILVER_USD": macro.silverComexUsd = value; break;
				case "COMM_NATGAS": macro.natGasMcxInr = value; break;
				case "COMM_COPPER": macro.copperMcxInr = value; break;
			}
		}

		// 3. Parse Screener_Universe tab (live =GOOGLEFINANCE equity prices, PE, EPS, MarketCap, 52W H/L, volume, avgVolume, beta)
		for (const row of screenerRowsRaw) {
			const symbol = String(row[0] ?? "").trim().toUpperCase();
			const companyName = String(row[1] ?? "").trim();
			const exchange = String(row[2] ?? "NSE").trim().toUpperCase();
			const country = String(row[3] ?? "IN").trim().toUpperCase();
			const sector = String(row[4] ?? "General").trim();
			const price = parseSheetNumber(row[6]);
			if (!symbol || price === null || price <= 0) continue;

			screenerUniverse.push({
				symbol,
				companyName: companyName || symbol,
				exchange,
				country,
				sector,
				price,
				changePercent: parseSheetNumber(row[7]),
				pe: parseSheetNumber(row[8]),
				eps: parseSheetNumber(row[9]),
				marketCap: parseSheetNumber(row[10]),
				high52w: parseSheetNumber(row[11]),
				low52w: parseSheetNumber(row[12]),
				volume: parseSheetNumber(row[13]),
				avgVolume: parseSheetNumber(row[14]),
				beta: parseSheetNumber(row[15]),
				currency: country === "US" ? "USD" : "INR",
				asOfDate: todayIst,
			});
		}

		// 4. Guarded secondary batchGet for optional Workspace tabs (Global_Equities + Benchmark_History_365D)
		// Skipped on minimal <3-range responses, when disabled, or during HTTP 400 backoff so missing tabs never break core sync.
		const globalEquities: SheetScreenerQuote[] = [];
		const benchmarkHistory: SheetBenchmarkHistoryRow[] = [];
		if (
			payload.valueRanges.length >= 3 &&
			process.env.GOOGLE_SHEETS_DISABLE_OPTIONAL_TABS !== "true" &&
			Date.now() >= optionalTabsBackoffUntil
		) {
			try {
				const optParams = new URLSearchParams();
				optParams.append("ranges", "Global_Equities!A2:P150");
				optParams.append("ranges", "Benchmark_History_365D!A2:D400");
				optParams.set("valueRenderOption", "UNFORMATTED_VALUE");
				if (auth.apiKey) optParams.set("key", auth.apiKey);

				const optUrl = `${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}/values:batchGet?${optParams.toString()}`;
				const optRes = await fetch(optUrl, {
					headers,
					signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
				});

				if (optRes.status === 400) {
					optionalTabsBackoffUntil = Date.now() + OPTIONAL_TABS_BACKOFF_MS;
				} else if (optRes.ok) {
					const optPayload = (await optRes.json()) as {
						valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
					};
					const globalRows = optPayload.valueRanges?.[0]?.values ?? [];
					const histRows = optPayload.valueRanges?.[1]?.values ?? [];
					const existingSymbols = new Set(screenerUniverse.map((q) => q.symbol));

					for (const row of globalRows) {
						const symbol = String(row[0] ?? "").trim().toUpperCase();
						const companyName = String(row[1] ?? "").trim();
						const exchange = String(row[2] ?? "NASDAQ").trim().toUpperCase();
						const country = String(row[3] ?? "US").trim().toUpperCase();
						const sector = String(row[4] ?? "Global Equities").trim();
						const price = parseSheetNumber(row[6]);
						if (!symbol || price === null || price <= 0) continue;
						const quote: SheetScreenerQuote = {
							symbol,
							companyName: companyName || symbol,
							exchange,
							country,
							sector,
							price,
							changePercent: parseSheetNumber(row[7]),
							pe: parseSheetNumber(row[8]),
							eps: parseSheetNumber(row[9]),
							marketCap: parseSheetNumber(row[10]),
							high52w: parseSheetNumber(row[11]),
							low52w: parseSheetNumber(row[12]),
							volume: parseSheetNumber(row[13]),
							avgVolume: parseSheetNumber(row[14]),
							beta: parseSheetNumber(row[15]),
							currency: country === "IN" ? "INR" : "USD",
							asOfDate: todayIst,
						};
						globalEquities.push(quote);
						if (!existingSymbols.has(symbol)) {
							screenerUniverse.push(quote);
							existingSymbols.add(symbol);
						}
					}

					for (const row of histRows) {
						// Supports raw 2-col [Date, Close] from =GOOGLEFINANCE("INDEXNSE:NIFTY_50","close",...)
						// and explicit 4-col [ISIN, Symbol, Date, Close].
						const isFourCol = row.length >= 4 && String(row[0] ?? "").includes("_");
						const isin = isFourCol ? String(row[0] ?? "").trim() : "IDX_NIFTY_50";
						const symbol = isFourCol ? String(row[1] ?? "NIFTY50").trim() : "NIFTY50";
						const priceDate = parseSheetDate(isFourCol ? row[2] : row[0]);
						const closePrice = parseSheetNumber(isFourCol ? row[3] : row[1]);
						if (!priceDate || closePrice === null || !isWithinBenchmarkCorridor(isin, closePrice)) {
							continue;
						}
						benchmarkHistory.push({ isin, symbol, priceDate, closePrice });
					}
				}
			} catch {
				// Optional tabs must never fail core market brief/screener sync
			}
		}

		const nowIso = new Date().toISOString();
		const snapshot: GoogleSheetsFeedSnapshot = {
			engine_version: GOOGLE_SHEETS_FEED_VERSION,
			calculation_timestamp: nowIso,
			sheetId,
			asOfDate: todayIst,
			delayedMinutes: 15,
			advisoryDisclaimer: GOOGLE_SHEETS_ADVISORY_DISCLAIMER,
			rowsLoaded: allRows.length,
			rowsRejected,
			indices,
			forex,
			macro,
			equities,
			screenerUniverse,
			globalEquities,
			benchmarkHistory,
			allRows,
			explainability: {
				inputs_used: {
					sheetIdConfigured: true,
					liveQuoteRowsParsed,
					macroOverrideRowsParsed,
					rowsRejectedByCorridor: rowsRejected,
				},
				formula_applied: "Google Sheets API v4 batchGet -> corridor validation -> deterministic ISIN mapping",
				intermediate_steps: [
					`Fetched ${liveQuoteRowsParsed} live GOOGLEFINANCE quotes from Live_Quotes`,
					`Fetched ${macroOverrideRowsParsed} date-verified macro benchmarks from Official_Macro_Rates`,
					`Fetched ${globalEquities.length} global equities and ${benchmarkHistory.length} 365d benchmark closes`,
					`Rejected ${rowsRejected} out-of-corridor values`,
				],
			},
		};

		cachedSnapshot = { data: snapshot, fetchedAt: Date.now() };
		distributedCache
			.setJson(DISTRIBUTED_CACHE_KEY, snapshot, CACHE_TTL_SECONDS)
			.catch(() => {});

		logger.info("[GoogleSheetsMarketFeed] Benchmark snapshot synced", {
			event: "GOOGLE_SHEETS_FEED_SYNCED",
			user_id: "SYSTEM",
			latency_ms: Date.now() - t0,
			status: allRows.length > 0 ? "success" : "degraded",
			rowsLoaded: allRows.length,
			rowsRejected,
			engine_version: GOOGLE_SHEETS_FEED_VERSION,
		});

		return snapshot;
	};

	inFlightFetch = run().finally(() => {
		inFlightFetch = null;
	});
	return inFlightFetch;
}

/**
 * Fetches verified benchmarks from Google Workspace Sheets and upserts them
 * into FintekPro's `golden_prices` table via Drizzle ORM.
 *
 * @param forceRefresh - Bypass in-process cache before persisting
 * @returns Summary of synced and skipped rows with latency metadata
 * @edgeCases Idempotent on (isin, price_date); never throws on DB or network failure.
 */
export async function syncGoogleSheetsToGoldenPrices(forceRefresh = true): Promise<{
	success: boolean;
	upserted: number;
	rejected: number;
	latencyMs: number;
	asOfDate?: string;
}> {
	const t0 = Date.now();
	const snapshot = await fetchGoogleSheetsBenchmarks(forceRefresh);
	if (!snapshot || snapshot.allRows.length === 0) {
		return {
			success: false,
			upserted: 0,
			rejected: snapshot?.rowsRejected ?? 0,
			latencyMs: Date.now() - t0,
		};
	}

	let upserted = 0;
	const nowDate = new Date();

	try {
		// Combine live snapshot rows + 365D benchmark history, deduplicated on (isin, priceDate)
		const deduped = new Map<string, typeof goldenPrices.$inferInsert>();
		for (const row of snapshot.allRows) {
			const key = `${row.isin}|${row.asOfDate}`;
			deduped.set(key, {
				isin: row.isin,
				symbol: row.symbol,
				priceDate: row.asOfDate,
				assetClass: mapCategoryToAssetClass(row.category),
				price: row.price.toFixed(6),
				rawPrice: row.price.toFixed(6),
				changePercent: row.changePercent !== null ? row.changePercent.toFixed(4) : null,
				source: "google_workspace_sheets",
				confidenceScore: 90,
				isValidated: true,
				isStale: false,
				isFlagged: false,
				currency: row.currency,
				metadata: {
					name: row.name,
					exchange: row.exchange,
					high52w: row.high52w ?? null,
					low52w: row.low52w ?? null,
					delayedMinutes: snapshot.delayedMinutes,
					engine_version: GOOGLE_SHEETS_FEED_VERSION,
					syncedAt: snapshot.calculation_timestamp,
				},
				createdAt: nowDate,
				updatedAt: nowDate,
			});
		}

		for (const h of snapshot.benchmarkHistory ?? []) {
			const key = `${h.isin}|${h.priceDate}`;
			if (deduped.has(key)) continue;
			deduped.set(key, {
				isin: h.isin,
				symbol: h.symbol,
				priceDate: h.priceDate,
				assetClass: "index",
				price: h.closePrice.toFixed(6),
				rawPrice: h.closePrice.toFixed(6),
				changePercent: null,
				source: "google_workspace_sheets",
				confidenceScore: 90,
				isValidated: true,
				isStale: false,
				isFlagged: false,
				currency: "INR",
				metadata: {
					name: "Nifty 50 Index (365D History)",
					exchange: "NSE",
					delayedMinutes: snapshot.delayedMinutes,
					engine_version: GOOGLE_SHEETS_FEED_VERSION,
					syncedAt: snapshot.calculation_timestamp,
				},
				createdAt: nowDate,
				updatedAt: nowDate,
			});
		}

		const batchRows = Array.from(deduped.values());
		for (let i = 0; i < batchRows.length; i += GOLDEN_PRICE_BATCH_SIZE) {
			const chunk = batchRows.slice(i, i + GOLDEN_PRICE_BATCH_SIZE);
			await db
				.insert(goldenPrices)
				.values(chunk)
				.onConflictDoUpdate({
					target: [goldenPrices.isin, goldenPrices.priceDate],
					set: {
						symbol: sql`excluded.symbol`,
						price: sql`excluded.price`,
						rawPrice: sql`excluded.raw_price`,
						changePercent: sql`excluded.change_percent`,
						source: sql`excluded.source`,
						confidenceScore: sql`excluded.confidence_score`,
						isValidated: sql`excluded.is_validated`,
						isStale: sql`excluded.is_stale`,
						isFlagged: sql`excluded.is_flagged`,
						metadata: sql`excluded.metadata`,
						updatedAt: nowDate,
					},
				});
			upserted += chunk.length;
		}

		logger.info("[GoogleSheetsMarketFeed] Persisted benchmarks to golden_prices (batched)", {
			event: "GOOGLE_SHEETS_GOLDEN_PRICES_UPSERTED",
			user_id: "SYSTEM",
			latency_ms: Date.now() - t0,
			status: "success",
			upserted,
			batches: Math.ceil(batchRows.length / GOLDEN_PRICE_BATCH_SIZE),
			rejected: snapshot.rowsRejected,
			asOfDate: snapshot.asOfDate,
		});

		return {
			success: true,
			upserted,
			rejected: snapshot.rowsRejected,
			latencyMs: Date.now() - t0,
			asOfDate: snapshot.asOfDate,
		};
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err);
		const cause = (
			err as {
				cause?: {
					code?: string;
					message?: string;
					detail?: string;
					constraint?: string;
				};
			}
		)?.cause;
		logger.error("[GoogleSheetsMarketFeed] DB upsert failed", {
			event: "GOOGLE_SHEETS_DB_UPSERT_ERROR",
			user_id: "SYSTEM",
			latency_ms: Date.now() - t0,
			status: "error",
			pgCode: cause?.code,
			pgMessage: cause?.message,
			pgDetail: cause?.detail,
			pgConstraint: cause?.constraint,
			error: message.slice(0, 500),
			upsertedBeforeFailure: upserted,
		});
		return {
			success: false,
			upserted,
			rejected: snapshot.rowsRejected,
			latencyMs: Date.now() - t0,
			asOfDate: snapshot.asOfDate,
		};
	}
}

const STARTER_GLOBAL_EQUITIES: Array<[string, string, string, string, string, string]> = [
	["AAPL", "Apple Inc.", "NASDAQ", "US", "Technology", "NASDAQ:AAPL"],
	["MSFT", "Microsoft Corp.", "NASDAQ", "US", "Technology", "NASDAQ:MSFT"],
	["GOOGL", "Alphabet Inc.", "NASDAQ", "US", "Communication", "NASDAQ:GOOGL"],
	["AMZN", "Amazon.com Inc.", "NASDAQ", "US", "Consumer/Cloud", "NASDAQ:AMZN"],
	["NVDA", "NVIDIA Corp.", "NASDAQ", "US", "Semiconductors", "NASDAQ:NVDA"],
	["META", "Meta Platforms", "NASDAQ", "US", "Communication", "NASDAQ:META"],
	["TSLA", "Tesla Inc.", "NASDAQ", "US", "Auto/EV", "NASDAQ:TSLA"],
	["ASML", "ASML Holding", "NASDAQ", "US", "Semiconductors", "NASDAQ:ASML"],
	["TSM", "Taiwan Semiconductor (ADR)", "NYSE", "US", "Semiconductors", "NYSE:TSM"],
	["JPM", "JPMorgan Chase", "NYSE", "US", "Financials", "NYSE:JPM"],
	["V", "Visa Inc.", "NYSE", "US", "Financials", "NYSE:V"],
	["UNH", "UnitedHealth Group", "NYSE", "US", "Healthcare", "NYSE:UNH"],
	["INFY", "Infosys Ltd (ADR)", "NYSE", "US", "IT Services", "NYSE:INFY"],
	["HDB", "HDFC Bank Ltd (ADR)", "NYSE", "US", "Banking", "NYSE:HDB"],
	["IBN", "ICICI Bank Ltd (ADR)", "NYSE", "US", "Banking", "NYSE:IBN"],
];

/**
 * Purpose: Auto-provision `Global_Equities` and `Benchmark_History_365D` tabs inside the
 *          configured Google Workspace Master Sheet using Domain-Wide Delegation write scope,
 *          populating live `=GOOGLEFINANCE()` formulas so admins never maintain tickers manually.
 * Inputs: options.overwrite - when true, refreshes formula rows even if tabs already exist.
 * Outputs: Summary of created tabs, updated ranges, and subsequent golden_prices sync count.
 * Edge cases: Fails cleanly with descriptive error when DWD/Sheet ID is missing; preserves existing rows when overwrite is false.
 */
export async function provisionGoogleFinanceWorkspaceTabs(
	options: { overwrite?: boolean } = {},
): Promise<{
	createdTabs: string[];
	updatedRanges: string[];
	syncResult: Awaited<ReturnType<typeof syncGoogleSheetsToGoldenPrices>>;
}> {
	const sheetId = process.env.FINTEKPRO_BENCHMARKS_SHEET_ID?.trim();
	if (!sheetId) {
		throw new Error("FINTEKPRO_BENCHMARKS_SHEET_ID is not configured.");
	}
	const auth = await resolveSheetsAuth(WORKSPACE_SCOPES.SHEETS_READWRITE);
	if (!auth.authHeader) {
		throw new Error(
			"Google Workspace DWD or Service Account write credentials are required to provision sheet tabs.",
		);
	}

	const headers: Record<string, string> = {
		Authorization: auth.authHeader,
		"Content-Type": "application/json",
	};

	const metaRes = await fetch(
		`${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`,
		{ headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
	);
	if (!metaRes.ok) {
		throw new Error(`Sheets metadata HTTP ${metaRes.status}`);
	}
	const metaJson = (await metaRes.json()) as {
		sheets?: Array<{ properties?: { title?: string } }>;
	};
	const existingTitles = new Set(
		(metaJson.sheets ?? []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t)),
	);

	const createdTabs: string[] = [];
	const targetTabs = ["Global_Equities", "Benchmark_History_365D"];
	const addRequests = targetTabs
		.filter((t) => !existingTitles.has(t))
		.map((title) => ({ addSheet: { properties: { title } } }));

	if (addRequests.length > 0) {
		const batchRes = await fetch(
			`${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}:batchUpdate`,
			{
				method: "POST",
				headers,
				body: JSON.stringify({ requests: addRequests }),
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			},
		);
		if (!batchRes.ok) {
			throw new Error(`Sheets addSheet HTTP ${batchRes.status}`);
		}
		for (const req of addRequests) createdTabs.push(req.addSheet.properties.title);
	}

	const valueUpdates: Array<{ range: string; values: unknown[][] }> = [];
	if (options.overwrite || createdTabs.includes("Global_Equities")) {
		const rows: unknown[][] = [
			[
				"Symbol", "Company", "Exchange", "Country", "Sector", "Ticker",
				"Price", "ChangePct", "PE", "EPS", "MarketCap",
				"High52W", "Low52W", "Volume", "AvgVolume", "Beta",
			],
		];
		STARTER_GLOBAL_EQUITIES.forEach(([sym, name, ex, country, sector, ticker], idx) => {
			const r = idx + 2;
			rows.push([
				sym,
				name,
				ex,
				country,
				sector,
				ticker,
				`=IFERROR(GOOGLEFINANCE(F${r},"price"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"changepct"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"pe"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"eps"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"marketcap"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"high52"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"low52"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"volume"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"volumeavg"),"")`,
				`=IFERROR(GOOGLEFINANCE(F${r},"beta"),"")`,
			]);
		});
		valueUpdates.push({ range: "Global_Equities!A1:P16", values: rows });
	}

	if (options.overwrite || createdTabs.includes("Benchmark_History_365D")) {
		valueUpdates.push({
			range: "Benchmark_History_365D!A1:B1",
			values: [['=GOOGLEFINANCE("INDEXNSE:NIFTY_50","close",TODAY()-365,TODAY())', ""]],
		});
	}

	const updatedRanges: string[] = [];
	if (valueUpdates.length > 0) {
		const valRes = await fetch(
			`${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}/values:batchUpdate`,
			{
				method: "POST",
				headers,
				body: JSON.stringify({
					valueInputOption: "USER_ENTERED",
					data: valueUpdates,
				}),
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			},
		);
		if (!valRes.ok) {
			throw new Error(`Sheets values:batchUpdate HTTP ${valRes.status}`);
		}
		for (const u of valueUpdates) updatedRanges.push(u.range);
	}

	resetGoogleSheetsFeedCache();
	const syncResult = await syncGoogleSheetsToGoldenPrices(true);

	return { createdTabs, updatedRanges, syncResult };
}
