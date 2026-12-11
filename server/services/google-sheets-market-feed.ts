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
import { db } from "../db";
import { goldenPrices } from "@shared/schema";
import { logger } from "../logger";
import { MARKET_BRIEF_CORRIDORS, resolveRegionDate } from "./market-brief-engine";

export const GOOGLE_SHEETS_FEED_VERSION = "1.0.0-workspace-advisory";
export const GOOGLE_SHEETS_ADVISORY_DISCLAIMER =
	"Indicative market data sourced via Google Workspace / Google Finance (~15 min delayed). For advisory and proposal preparation only; not for live trade execution. Investments in securities market are subject to market risks.";

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 250;
const REQUEST_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 2 * 60 * 1000; // 2-minute in-process cache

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
	currency: string;
	asOfDate: string;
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
 * Resolves Google Sheets API authorization headers using GCP Service Account JSON,
 * Workload Identity / ADC, or an optional API Key for read-only public/domain sheets.
 *
 * @returns Object containing optional Bearer header and optional API key query parameter
 * @edgeCases Never logs or exposes credentials; falls back cleanly if ADC is unavailable.
 */
async function resolveSheetsAuth(): Promise<{ authHeader?: string; apiKey?: string }> {
	const apiKey = process.env.GOOGLE_SHEETS_API_KEY?.trim();
	const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();

	try {
		const authOptions: ConstructorParameters<typeof GoogleAuth>[0] = {
			scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
		};
		if (serviceAccountJson) {
			authOptions.credentials = JSON.parse(serviceAccountJson);
		}
		const auth = new GoogleAuth(authOptions);
		const client = await auth.getClient();
		const tokenResponse = await client.getAccessToken();
		if (tokenResponse?.token) {
			return { authHeader: `Bearer ${tokenResponse.token}` };
		}
	} catch {
		// Fall through to API key if ADC/Service Account is not configured in local dev
	}

	if (apiKey) {
		return { apiKey };
	}

	return {};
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

	if (!forceRefresh && inFlightFetch) {
		return inFlightFetch;
	}

	const run = async (): Promise<GoogleSheetsFeedSnapshot | null> => {
		const t0 = Date.now();
		const auth = await resolveSheetsAuth();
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
			"Live_Quotes!A2:L100",
			"Official_Macro_Rates!A2:J50",
			"Screener_Universe!A2:M250",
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

		// 3. Parse Screener_Universe tab (live =GOOGLEFINANCE equity prices, PE, EPS, MarketCap, 52W H/L)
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
				currency: country === "US" ? "USD" : "INR",
				asOfDate: todayIst,
			});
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
					`Rejected ${rowsRejected} out-of-corridor values`,
				],
			},
		};

		cachedSnapshot = { data: snapshot, fetchedAt: Date.now() };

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
		for (const row of snapshot.allRows) {
			await db
				.insert(goldenPrices)
				.values({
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
				})
				.onConflictDoUpdate({
					target: [goldenPrices.isin, goldenPrices.priceDate],
					set: {
						symbol: row.symbol,
						price: row.price.toFixed(6),
						rawPrice: row.price.toFixed(6),
						changePercent: row.changePercent !== null ? row.changePercent.toFixed(4) : null,
						source: "google_workspace_sheets",
						confidenceScore: 90,
						isValidated: true,
						isStale: false,
						isFlagged: false,
						metadata: {
							name: row.name,
							exchange: row.exchange,
							high52w: row.high52w ?? null,
							low52w: row.low52w ?? null,
							delayedMinutes: snapshot.delayedMinutes,
							engine_version: GOOGLE_SHEETS_FEED_VERSION,
							syncedAt: snapshot.calculation_timestamp,
						},
						updatedAt: nowDate,
					},
				});
			upserted++;
		}

		logger.info("[GoogleSheetsMarketFeed] Persisted benchmarks to golden_prices", {
			event: "GOOGLE_SHEETS_GOLDEN_PRICES_UPSERTED",
			user_id: "SYSTEM",
			latency_ms: Date.now() - t0,
			status: "success",
			upserted,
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
		logger.error("[GoogleSheetsMarketFeed] DB upsert failed", {
			event: "GOOGLE_SHEETS_DB_UPSERT_ERROR",
			user_id: "SYSTEM",
			latency_ms: Date.now() - t0,
			status: "error",
			error: message,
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
