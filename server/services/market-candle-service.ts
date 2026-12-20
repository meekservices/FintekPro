/**
 * @module market-candle-service
 * @description Self-healing OHLCV market candle service with freshness/continuity validation,
 *              multi-tier live fallback (Upstox -> Yahoo Finance -> FMP -> Finnhub),
 *              and asynchronous read-through backfill into `screener_price_history`.
 *
 * GCR v1.0 compliance:
 *   - Strict layered architecture (services layer)
 *   - Drizzle ORM / readDb replica for read-only lookups
 *   - Deterministic freshness evaluation (`engine_version`, `calculation_timestamp`)
 *   - Structured logs: { event, user_id, latency_ms, status }
 */

import { and, asc, eq, gte, lte, or, sql } from "drizzle-orm";
import { db, readDb } from "../db";
import { finnhubService } from "../finnhub-service";
import { logger } from "../logger";
import { goldenPrices, listedStocks, screenerPriceHistory } from "@shared/schema";
import { getSharedRedis } from "../utils/redis-client";
import { upstoxMarketDataService } from "./upstox-market-data-service";

export const MARKET_CANDLE_ENGINE_VERSION = "market-candles-v2.0.0";

const MAX_DAILY_STALENESS_DAYS = 6;
const MAX_DAILY_GAP_DAYS = 14;
const MIN_COMPLETE_DB_BARS = 15;
const FETCH_TIMEOUT_MS = 8_000;
const BACKFILL_BATCH_SIZE = 150;
const BACKFILL_COOLDOWN_MS = 10 * 60 * 1000;

const COMMODITY_YAHOO_MAP: Record<string, string> = {
	GOLD: "GC=F",
	SILVER: "SI=F",
	CRUDEOIL: "CL=F",
	CRUDE_OIL: "CL=F",
	BRENT: "BZ=F",
	BRENT_CRUDE: "BZ=F",
	NATURALGAS: "NG=F",
	NATURAL_GAS: "NG=F",
	COPPER: "HG=F",
};

const MCX_SYMBOLS = new Set([
	"GOLD",
	"SILVER",
	"CRUDEOIL",
	"CRUDE_OIL",
	"BRENT",
	"BRENT_CRUDE",
	"NATURALGAS",
	"NATURAL_GAS",
	"COPPER",
	"ALUMINIUM",
	"ZINC",
]);

export interface NormalizedCandleBar {
	date: string; // YYYY-MM-DD (UTC)
	ts: number; // unix epoch seconds
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
}

export interface CandleFreshnessReport {
	isFreshAndContinuous: boolean;
	stalenessDays: number;
	maxGapDays: number;
}

export interface MarketCandlesResponse {
	s: "ok";
	c: number[];
	h: number[];
	l: number[];
	o: number[];
	t: number[];
	v: number[];
	source: string;
	engine_version: string;
	calculation_timestamp: string;
	warning?: string;
}

export interface GetMarketCandlesInput {
	symbol: string;
	resolution: string;
	fromTs: number;
	toTs: number;
}

/**
 * Purpose: Evaluate whether a sorted ascending daily candle timestamp series is fresh and continuous.
 * Inputs: `timestampsSec` (unix seconds array), `targetEndSec` (requested window end in unix seconds), optional `nowSec` override for deterministic testing.
 * Outputs: `{ isFreshAndContinuous, stalenessDays, maxGapDays }`.
 * Edge cases: Returns `isFreshAndContinuous: false` for empty series, series shorter than 15 bars, latest bar older than 6 days relative to `min(targetEndSec, nowSec)`, or any interior calendar gap exceeding 14 days.
 */
export function evaluateCandleSeriesFreshness(
	timestampsSec: number[],
	targetEndSec: number,
	nowSec: number = Math.floor(Date.now() / 1000),
): CandleFreshnessReport {
	if (timestampsSec.length === 0) {
		return {
			isFreshAndContinuous: false,
			stalenessDays: Number.POSITIVE_INFINITY,
			maxGapDays: Number.POSITIVE_INFINITY,
		};
	}

	const sorted = [...timestampsSec].filter((ts) => Number.isFinite(ts) && ts > 0).sort((a, b) => a - b);
	if (sorted.length === 0) {
		return {
			isFreshAndContinuous: false,
			stalenessDays: Number.POSITIVE_INFINITY,
			maxGapDays: Number.POSITIVE_INFINITY,
		};
	}

	const effectiveEndSec = Math.min(targetEndSec, nowSec);
	const latestBarSec = sorted[sorted.length - 1];
	const stalenessDays = Math.max(0, (effectiveEndSec - latestBarSec) / 86400);

	let maxGapDays = 0;
	for (let i = 1; i < sorted.length; i++) {
		const gapDays = (sorted[i] - sorted[i - 1]) / 86400;
		if (gapDays > maxGapDays) {
			maxGapDays = gapDays;
		}
	}

	const isFreshAndContinuous =
		sorted.length >= MIN_COMPLETE_DB_BARS &&
		stalenessDays <= MAX_DAILY_STALENESS_DAYS &&
		maxGapDays <= MAX_DAILY_GAP_DAYS;

	return {
		isFreshAndContinuous,
		stalenessDays: Number(stalenessDays.toFixed(2)),
		maxGapDays: Number(maxGapDays.toFixed(2)),
	};
}

function barsToResponse(
	bars: NormalizedCandleBar[],
	source: string,
	warning?: string,
): MarketCandlesResponse {
	return {
		s: "ok",
		c: bars.map((b) => b.close),
		h: bars.map((b) => b.high),
		l: bars.map((b) => b.low),
		o: bars.map((b) => b.open),
		t: bars.map((b) => b.ts),
		v: bars.map((b) => b.volume),
		source,
		engine_version: MARKET_CANDLE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		...(warning ? { warning } : {}),
	};
}

function normalizeDateFromTs(tsSec: number): string {
	return new Date(tsSec * 1000).toISOString().split("T")[0];
}

function sanitizeAndSortBars(rawBars: NormalizedCandleBar[]): NormalizedCandleBar[] {
	const byTs = new Map<number, NormalizedCandleBar>();
	for (const b of rawBars) {
		if (
			Number.isFinite(b.ts) &&
			b.ts > 0 &&
			Number.isFinite(b.open) &&
			b.open > 0 &&
			Number.isFinite(b.high) &&
			b.high > 0 &&
			Number.isFinite(b.low) &&
			b.low > 0 &&
			Number.isFinite(b.close) &&
			b.close > 0
		) {
			byTs.set(b.ts, {
				...b,
				volume: Number.isFinite(b.volume) && b.volume >= 0 ? b.volume : 0,
			});
		}
	}
	return Array.from(byTs.values()).sort((a, b) => a.ts - b.ts);
}

class MarketCandleService {
	private readonly _backfillCooldown = new Map<string, number>();

	/**
	 * Purpose: Resolve normalized historical OHLCV candles with stale-cache detection and self-healing DB backfill.
	 * Inputs: `{ symbol, resolution, fromTs, toTs }`.
	 * Outputs: `MarketCandlesResponse` containing ascending OHLCV arrays, `source`, `engine_version`, and `calculation_timestamp`.
	 * Edge cases: Bypasses poisoned v1 Redis keys; heals stale or gapped DB rows via Upstox -> Yahoo Finance -> FMP -> Finnhub; falls back gracefully to merged DB bars (+ latest `listed_stocks.current_price`) before deterministic baseline.
	 */
	async getCandles(input: GetMarketCandlesInput): Promise<MarketCandlesResponse> {
		const startedAt = Date.now();
		const resolution = input.resolution || "D";
		const fromTs = input.fromTs;
		const toTs = input.toTs;
		const rawUpper = input.symbol.toUpperCase();
		const isMcx =
			rawUpper.startsWith("MCX_") ||
			rawUpper.startsWith("MCX:") ||
			MCX_SYMBOLS.has(rawUpper.replace(/^MCX[:_]/, ""));
		const exchange: "NSE" | "BSE" | "MCX" = isMcx
			? "MCX"
			: rawUpper.endsWith(".BO")
				? "BSE"
				: "NSE";
		const cleanSym = rawUpper
			.replace(/\.NS$/, "")
			.replace(/\.BO$/, "")
			.replace(/^MCX[:_]/, "");

		const cacheKey = `market:candles:v2:${cleanSym}:${resolution}:${fromTs}:${toTs}`;

		// Versioned Redis cache lookup (validates daily freshness on read)
		try {
			const redis = await getSharedRedis();
			if (redis) {
				const cachedRaw = await redis.get(cacheKey);
				if (cachedRaw) {
					const parsed = JSON.parse(cachedRaw) as MarketCandlesResponse;
					if (parsed?.s === "ok" && Array.isArray(parsed.t) && parsed.t.length > 0) {
						if (
							resolution !== "D" ||
							evaluateCandleSeriesFreshness(parsed.t, toTs).stalenessDays <=
								MAX_DAILY_STALENESS_DAYS
						) {
							return parsed;
						}
					}
				}
			}
		} catch {
			// Non-fatal Redis lookup fallback
		}

		let mergedDbBars: NormalizedCandleBar[] = [];
		let dbWasIncomplete = true;

		// Tier 0: Merged screener_price_history + golden_prices via readDb replica
		if (resolution === "D" && !isMcx) {
			mergedDbBars = await this.loadMergedDbCandles(cleanSym, fromTs, toTs);
			const freshness = evaluateCandleSeriesFreshness(
				mergedDbBars.map((b) => b.ts),
				toTs,
			);
			if (freshness.isFreshAndContinuous) {
				const response = barsToResponse(mergedDbBars, "FINTEKPRO_DB");
				await this.cacheResponse(cacheKey, response, 3600);
				logger.info("[MarketCandleService] Served fresh DB candles", {
					event: "MARKET_CANDLES_SERVED",
					user_id: "SYSTEM",
					symbol: cleanSym,
					source: "FINTEKPRO_DB",
					count: mergedDbBars.length,
					latency_ms: Date.now() - startedAt,
					status: "success",
				});
				return response;
			}
			dbWasIncomplete = true;
		}

		const fromDateStr = normalizeDateFromTs(fromTs);
		const toDateStr = normalizeDateFromTs(toTs);

		// Tier 1: Upstox Historical V2 (SEBI licensed feed)
		if (upstoxMarketDataService.isReady()) {
			const upstoxBars = await this.fetchUpstoxCandles(
				cleanSym,
				resolution,
				fromDateStr,
				toDateStr,
				exchange,
			);
			if (upstoxBars.length > 0) {
				const freshEnough =
					resolution !== "D" ||
					evaluateCandleSeriesFreshness(
						upstoxBars.map((b) => b.ts),
						toTs,
					).stalenessDays <= MAX_DAILY_STALENESS_DAYS;
				if (freshEnough) {
					if (resolution === "D" && !isMcx && dbWasIncomplete) {
						void this.backfillScreenerPriceHistory(cleanSym, upstoxBars);
					}
					const response = barsToResponse(upstoxBars, "UPSTOX");
					await this.cacheResponse(cacheKey, response, resolution === "D" ? 3600 : 300);
					logger.info("[MarketCandleService] Served Upstox live candles", {
						event: "MARKET_CANDLES_SERVED",
						user_id: "SYSTEM",
						symbol: cleanSym,
						source: "UPSTOX",
						count: upstoxBars.length,
						latency_ms: Date.now() - startedAt,
						status: "success",
					});
					return response;
				}
			}
		}

		// Tier 2: Yahoo Finance v8 Historical OHLCV (tries alternate Indian exchange suffix)
		const yahooBars = await this.fetchYahooCandles(
			rawUpper,
			cleanSym,
			exchange,
			isMcx,
			resolution,
			fromTs,
			toTs,
		);
		if (yahooBars.length > 0) {
			if (resolution === "D" && !isMcx && dbWasIncomplete) {
				void this.backfillScreenerPriceHistory(cleanSym, yahooBars);
			}
			const response = barsToResponse(yahooBars, "yahoo-fallback");
			await this.cacheResponse(cacheKey, response, resolution === "D" ? 3600 : 300);
			logger.info("[MarketCandleService] Served Yahoo live candles", {
				event: "MARKET_CANDLES_SERVED",
				user_id: "SYSTEM",
				symbol: cleanSym,
				source: "yahoo-fallback",
				count: yahooBars.length,
				latency_ms: Date.now() - startedAt,
				status: "success",
			});
			return response;
		}

		// Tier 2b: Financial Modeling Prep (FMP) Historical EOD (active server secret on Cloud Run)
		if (resolution === "D" && !isMcx && process.env.FMP_API_KEY) {
			const fmpBars = await this.fetchFmpCandles(cleanSym, exchange, fromDateStr, toDateStr);
			if (fmpBars.length > 0) {
				if (dbWasIncomplete) {
					void this.backfillScreenerPriceHistory(cleanSym, fmpBars);
				}
				const response = barsToResponse(fmpBars, "fmp-fallback");
				await this.cacheResponse(cacheKey, response, 3600);
				logger.info("[MarketCandleService] Served FMP live candles", {
					event: "MARKET_CANDLES_SERVED",
					user_id: "SYSTEM",
					symbol: cleanSym,
					source: "fmp-fallback",
					count: fmpBars.length,
					latency_ms: Date.now() - startedAt,
					status: "success",
				});
				return response;
			}
		}

		// Tier 3: Finnhub Historical Candles
		if (process.env.FINNHUB_API_KEY) {
			try {
				const finnhubCandles = await finnhubService.getCandles(
					rawUpper,
					resolution || "D",
					fromTs,
					toTs,
				);
				const data = finnhubService.transformCandlesToMarketCandles(finnhubCandles);
				if (data.s === "ok" && data.c && data.c.length > 0) {
					return {
						s: "ok",
						c: data.c,
						h: data.h,
						l: data.l,
						o: data.o,
						t: data.t,
						v: data.v ?? data.c.map(() => 0),
						source: "finnhub",
						engine_version: MARKET_CANDLE_ENGINE_VERSION,
						calculation_timestamp: new Date().toISOString(),
					};
				}
			} catch (err) {
				logger.warn("[MarketCandleService] Finnhub fallback failed", {
					event: "MARKET_CANDLES_PROVIDER_ERROR",
					user_id: "SYSTEM",
					symbol: cleanSym,
					provider: "finnhub",
					latency_ms: Date.now() - startedAt,
					status: "warning",
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		// Tier 4: Graceful partial DB fallback (appending latest listed_stocks.currentPrice if newer)
		if (mergedDbBars.length > 0) {
			const withLatest = await this.appendLatestListedPriceIfNewer(cleanSym, mergedDbBars);
			return barsToResponse(
				withLatest,
				"FINTEKPRO_DB_PARTIAL",
				"Live historical providers temporarily unavailable; returning available DB bars.",
			);
		}

		// Last-resort deterministic baseline (only when 0 DB and 0 live bars exist)
		return this.buildDeterministicBaseline(rawUpper, cleanSym, fromTs, toTs);
	}

	private async loadMergedDbCandles(
		cleanSym: string,
		fromTs: number,
		toTs: number,
	): Promise<NormalizedCandleBar[]> {
		const reader = readDb ?? db;
		const fromDateStr = normalizeDateFromTs(fromTs);
		const toDateStr = normalizeDateFromTs(toTs);

		try {
			const [sphRows, gpRows] = await Promise.all([
				reader
					.select({
						date: screenerPriceHistory.date,
						open: screenerPriceHistory.open,
						high: screenerPriceHistory.high,
						low: screenerPriceHistory.low,
						close: screenerPriceHistory.close,
						volume: screenerPriceHistory.volume,
					})
					.from(screenerPriceHistory)
					.where(
						and(
							eq(screenerPriceHistory.symbol, cleanSym),
							gte(screenerPriceHistory.date, fromDateStr),
							lte(screenerPriceHistory.date, toDateStr),
						),
					)
					.orderBy(asc(screenerPriceHistory.date)),
				reader
					.select({
						priceDate: goldenPrices.priceDate,
						price: goldenPrices.price,
						openPrice: goldenPrices.openPrice,
						highPrice: goldenPrices.highPrice,
						lowPrice: goldenPrices.lowPrice,
						volume: goldenPrices.volume,
					})
					.from(goldenPrices)
					.where(
						and(
							or(eq(goldenPrices.symbol, cleanSym), eq(goldenPrices.isin, cleanSym)),
							eq(goldenPrices.isFlagged, false),
							gte(goldenPrices.priceDate, fromDateStr),
							lte(goldenPrices.priceDate, toDateStr),
						),
					)
					.orderBy(asc(goldenPrices.priceDate)),
			]);

			const byDate = new Map<string, NormalizedCandleBar>();

			for (const r of sphRows) {
				const date = String(r.date).split("T")[0];
				const close = Number(r.close ?? 0);
				if (!Number.isFinite(close) || close <= 0) continue;
				const open = Number(r.open ?? close) || close;
				const high = Number(r.high ?? close) || close;
				const low = Number(r.low ?? close) || close;
				const volume = Number(r.volume ?? 0);
				byDate.set(date, {
					date,
					ts: Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 1000),
					open,
					high,
					low,
					close,
					volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
				});
			}

			// Prefer validated golden_prices OHLCV when price > 0
			for (const g of gpRows) {
				const date = String(g.priceDate).split("T")[0];
				const close = Number(g.price ?? 0);
				if (!Number.isFinite(close) || close <= 0) continue;
				const prev = byDate.get(date);
				const open = Number(g.openPrice ?? prev?.open ?? close) || close;
				const high = Number(g.highPrice ?? prev?.high ?? close) || close;
				const low = Number(g.lowPrice ?? prev?.low ?? close) || close;
				const volume = Number(g.volume ?? prev?.volume ?? 0);
				byDate.set(date, {
					date,
					ts: Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 1000),
					open,
					high,
					low,
					close,
					volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
				});
			}

			return Array.from(byDate.values()).sort((a, b) => a.ts - b.ts);
		} catch (err) {
			logger.warn("[MarketCandleService] DB candle lookup failed (falling through to live)", {
				event: "MARKET_CANDLES_DB_ERROR",
				user_id: "SYSTEM",
				symbol: cleanSym,
				latency_ms: 0,
				status: "warning",
				error: err instanceof Error ? err.message : String(err),
			});
			return [];
		}
	}

	private async fetchUpstoxCandles(
		cleanSym: string,
		resolution: string,
		fromDateStr: string,
		toDateStr: string,
		exchange: "NSE" | "BSE" | "MCX",
	): Promise<NormalizedCandleBar[]> {
		try {
			const interval =
				resolution === "1"
					? "1minute"
					: resolution === "30"
						? "30minute"
						: resolution === "W"
							? "week"
							: resolution === "M"
								? "month"
								: "day";
			const histRes = await upstoxMarketDataService.getHistoricalData(
				cleanSym,
				interval,
				fromDateStr,
				toDateStr,
				exchange,
			);
			if (!histRes.success || !histRes.data || histRes.data.length === 0) {
				return [];
			}
			return sanitizeAndSortBars(
				histRes.data.map((item) => {
					const ts = Math.floor(new Date(item.timestamp).getTime() / 1000);
					return {
						date: normalizeDateFromTs(ts),
						ts,
						open: Number(item.open),
						high: Number(item.high),
						low: Number(item.low),
						close: Number(item.close),
						volume: Number(item.volume ?? 0),
					};
				}),
			);
		} catch (err) {
			logger.warn("[MarketCandleService] Upstox candles failed, falling back", {
				event: "UPSTOX_CANDLES_FALLBACK",
				user_id: "SYSTEM",
				symbol: cleanSym,
				latency_ms: 0,
				status: "warning",
				error: err instanceof Error ? err.message : String(err),
			});
			return [];
		}
	}

	private async fetchYahooCandles(
		rawUpper: string,
		cleanSym: string,
		exchange: "NSE" | "BSE" | "MCX",
		isMcx: boolean,
		resolution: string,
		fromTs: number,
		toTs: number,
	): Promise<NormalizedCandleBar[]> {
		const candidates: string[] = [];
		if (isMcx) {
			candidates.push(COMMODITY_YAHOO_MAP[cleanSym] || cleanSym);
		} else if (rawUpper.includes(".") || rawUpper.startsWith("^")) {
			candidates.push(rawUpper);
		} else if (exchange === "BSE") {
			candidates.push(`${cleanSym}.BO`, `${cleanSym}.NS`);
		} else {
			candidates.push(`${cleanSym}.NS`, `${cleanSym}.BO`);
		}

		const interval = resolution === "D" ? "1d" : "1h";

		for (const targetSym of candidates) {
			try {
				const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(targetSym)}?period1=${fromTs}&period2=${toTs}&interval=${interval}`;
				const resp = await fetch(url, {
					signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
					headers: {
						"User-Agent":
							"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
						Accept: "application/json",
					},
				});
				if (!resp.ok) continue;

				const json = (await resp.json()) as {
					chart?: {
						result?: Array<{
							timestamp?: number[];
							indicators?: {
								quote?: Array<{
									open?: Array<number | null>;
									high?: Array<number | null>;
									low?: Array<number | null>;
									close?: Array<number | null>;
									volume?: Array<number | null>;
								}>;
							};
						}>;
					};
				};
				const result = json.chart?.result?.[0];
				const rawT = result?.timestamp;
				const quote = result?.indicators?.quote?.[0];
				if (!rawT || !quote?.close || !quote?.open) continue;

				const parsed: NormalizedCandleBar[] = [];
				for (let i = 0; i < rawT.length; i++) {
					const ts = Number(rawT[i]);
					const close = Number(quote.close[i]);
					const open = Number(quote.open[i]);
					if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(close) || close <= 0 || !Number.isFinite(open) || open <= 0) {
						continue;
					}
					const high = Number(quote.high?.[i] ?? Math.max(close, open));
					const low = Number(quote.low?.[i] ?? Math.min(close, open));
					const volume = Number(quote.volume?.[i] ?? 0);
					parsed.push({
						date: normalizeDateFromTs(ts),
						ts,
						open,
						high: Number.isFinite(high) && high > 0 ? high : Math.max(close, open),
						low: Number.isFinite(low) && low > 0 ? low : Math.min(close, open),
						close,
						volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
					});
				}

				const clean = sanitizeAndSortBars(parsed);
				if (clean.length > 0) return clean;
			} catch {
				// Try next candidate suffix
			}
		}

		return [];
	}

	private async fetchFmpCandles(
		cleanSym: string,
		exchange: "NSE" | "BSE" | "MCX",
		fromDateStr: string,
		toDateStr: string,
	): Promise<NormalizedCandleBar[]> {
		const apiKey = process.env.FMP_API_KEY;
		if (!apiKey || exchange === "MCX" || cleanSym.startsWith("^")) return [];
		const suffix = exchange === "BSE" ? ".BO" : ".NS";
		const fmpSym = cleanSym.includes(".") ? cleanSym : `${cleanSym}${suffix}`;
		try {
			const url = `https://financialmodelingprep.com/api/v3/historical-price-full/${encodeURIComponent(fmpSym)}?from=${fromDateStr}&to=${toDateStr}&apikey=${encodeURIComponent(apiKey)}`;
			const resp = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
			if (!resp.ok) return [];
			const json = (await resp.json()) as {
				historical?: Array<{
					date?: string;
					open?: number;
					high?: number;
					low?: number;
					close?: number;
					volume?: number;
				}>;
			};
			const rows = json.historical ?? [];
			if (rows.length === 0) return [];
			return sanitizeAndSortBars(
				rows
					.filter((r) => Boolean(r.date))
					.map((r) => {
						const date = String(r.date).split("T")[0];
						return {
							date,
							ts: Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 1000),
							open: Number(r.open ?? r.close ?? 0),
							high: Number(r.high ?? r.close ?? 0),
							low: Number(r.low ?? r.close ?? 0),
							close: Number(r.close ?? 0),
							volume: Number(r.volume ?? 0),
						};
					}),
			);
		} catch {
			return [];
		}
	}

	private async backfillScreenerPriceHistory(
		cleanSym: string,
		bars: NormalizedCandleBar[],
	): Promise<void> {
		const now = Date.now();
		const lastRun = this._backfillCooldown.get(cleanSym);
		if (lastRun && now - lastRun < BACKFILL_COOLDOWN_MS) return;
		this._backfillCooldown.set(cleanSym, now);

		const t0 = Date.now();
		try {
			// Deduplicate by YYYY-MM-DD (keep latest bar per trading date)
			const byDate = new Map<string, NormalizedCandleBar>();
			for (const b of bars) {
				byDate.set(b.date, b);
			}
			const rows = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

			for (let i = 0; i < rows.length; i += BACKFILL_BATCH_SIZE) {
				const chunk = rows.slice(i, i + BACKFILL_BATCH_SIZE);
				await db
					.insert(screenerPriceHistory)
					.values(
						chunk.map((b) => ({
							symbol: cleanSym,
							date: b.date,
							open: b.open.toFixed(2),
							high: b.high.toFixed(2),
							low: b.low.toFixed(2),
							close: b.close.toFixed(2),
							adjClose: b.close.toFixed(2),
							volume: String(Math.round(b.volume)),
						})),
					)
					.onConflictDoUpdate({
						target: [screenerPriceHistory.symbol, screenerPriceHistory.date],
						set: {
							open: sql`excluded.open`,
							high: sql`excluded.high`,
							low: sql`excluded.low`,
							close: sql`excluded.close`,
							adjClose: sql`excluded.adj_close`,
							volume: sql`excluded.volume`,
						},
					});
			}
		} catch (err) {
			logger.warn("[MarketCandleService] Read-through backfill failed (non-fatal)", {
				event: "MARKET_CANDLES_BACKFILL_WARN",
				user_id: "SYSTEM",
				symbol: cleanSym,
				latency_ms: Date.now() - t0,
				status: "warning",
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	private async appendLatestListedPriceIfNewer(
		cleanSym: string,
		bars: NormalizedCandleBar[],
	): Promise<NormalizedCandleBar[]> {
		try {
			const reader = readDb ?? db;
			const [row] = await reader
				.select({
					currentPrice: listedStocks.currentPrice,
					lastUpdated: listedStocks.lastUpdated,
				})
				.from(listedStocks)
				.where(eq(listedStocks.symbol, cleanSym))
				.limit(1);
			const price = Number(row?.currentPrice ?? 0);
			if (price > 0 && row?.lastUpdated) {
				const updatedDate = new Date(row.lastUpdated).toISOString().split("T")[0];
				const lastBar = bars[bars.length - 1];
				if (updatedDate > lastBar.date) {
					return [
						...bars,
						{
							date: updatedDate,
							ts: Math.floor(new Date(`${updatedDate}T00:00:00Z`).getTime() / 1000),
							open: price,
							high: price,
							low: price,
							close: price,
							volume: 0,
						},
					];
				}
			}
		} catch {
			// Non-fatal
		}
		return bars;
	}

	private async buildDeterministicBaseline(
		rawUpper: string,
		cleanSym: string,
		fromTs: number,
		toTs: number,
	): Promise<MarketCandlesResponse> {
		let resolvedBasePrice =
			rawUpper.includes("BSESN") || rawUpper.includes("SENSEX")
				? 80000
				: rawUpper.includes("NSEI") || rawUpper.includes("NIFTY")
					? 24500
					: 0;

		if (resolvedBasePrice === 0) {
			try {
				const reader = readDb ?? db;
				const [ls] = await reader
					.select({ currentPrice: listedStocks.currentPrice })
					.from(listedStocks)
					.where(eq(listedStocks.symbol, cleanSym))
					.limit(1);
				if (ls?.currentPrice && Number(ls.currentPrice) > 0) {
					resolvedBasePrice = Number(ls.currentPrice);
				}
			} catch {
				// Non-fatal
			}
		}

		const basePrice = resolvedBasePrice > 0 ? resolvedBasePrice : 1500;
		const count = Math.min(Math.max(Math.floor((toTs - fromTs) / 86400), 10), 90);
		const stepSec = Math.floor((toTs - fromTs) / count) || 86400;
		const simulatedBars: NormalizedCandleBar[] = [];

		let current = basePrice;
		for (let i = 0; i < count; i++) {
			const ts = fromTs + i * stepSec;
			const deltaPct = Math.sin(i * 0.4) * 0.008 + (i / count) * 0.015;
			const open = Math.round(current * 100) / 100;
			const close = Math.round(basePrice * (1 + deltaPct) * 100) / 100;
			const high = Math.round(Math.max(open, close) * 1.004 * 100) / 100;
			const low = Math.round(Math.min(open, close) * 0.996 * 100) / 100;
			simulatedBars.push({
				date: normalizeDateFromTs(ts),
				ts,
				open,
				high,
				low,
				close,
				volume: Math.round(500000 + Math.sin(i) * 100000),
			});
			current = close;
		}

		return barsToResponse(
			simulatedBars,
			"deterministic-baseline",
			"Market data simulated via resilient baseline",
		);
	}

	private async cacheResponse(
		cacheKey: string,
		response: MarketCandlesResponse,
		ttlSec: number,
	): Promise<void> {
		try {
			const redis = await getSharedRedis();
			if (redis) {
				await redis.setEx(cacheKey, ttlSec, JSON.stringify(response));
			}
		} catch {
			// Non-fatal Redis cache write
		}
	}
}

export const marketCandleService = new MarketCandleService();
