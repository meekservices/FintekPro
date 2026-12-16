import axios, { type AxiosInstance } from "axios";
import { logger } from "../../../logger";
import { alpacaAuthManager } from "./alpacaAuthManager";

export interface AlpacaQuote {
	ap?: number;
	as?: number;
	ax?: string;
	bp?: number;
	bs?: number;
	bx?: string;
	c?: string[];
	t?: string;
	z?: string;
}

export interface AlpacaBar {
	t: string;
	o: number;
	h: number;
	l: number;
	c: number;
	v: number;
	n?: number;
	vw?: number;
}

export interface AlpacaTrade {
	p?: number;
	s?: number;
	t?: string;
	x?: string;
}

export interface AlpacaSnapshot {
	latestTrade?: AlpacaTrade;
	latestQuote?: AlpacaQuote;
	minuteBar?: AlpacaBar;
	dailyBar?: AlpacaBar;
	prevDailyBar?: AlpacaBar;
}

export interface AlpacaTradingAccount {
	id: string;
	account_number: string;
	status: string;
	currency: string;
	buying_power: string;
	equity: string;
	cash: string;
	trading_blocked: boolean;
}

/**
 * Alpaca Market Data & Trading API Client (v2).
 *
 * Purpose:
 *   Fetches live US equity quotes and historical bars from `data.alpaca.markets/v2`
 *   using Alpaca Trading API header auth (`APCA-API-KEY-ID` / `APCA-API-SECRET-KEY`)
 *   when configured, with automatic fallback to Broker API OAuth Bearer auth.
 *
 * Compliance (FintekPro GCR v1.0):
 *   - Max 3 retries with exponential backoff on transient 429 / 5xx / timeout errors
 *   - Structured observability logging without exposing API secrets
 */
export class AlpacaMarketDataService {
	private readonly dataClient: AxiosInstance;

	constructor() {
		this.dataClient = axios.create({
			baseURL: alpacaAuthManager.getMarketDataUrl(),
			timeout: 15_000,
		});
	}

	private async withRetry<T>(operation: string, fn: () => Promise<T>): Promise<T> {
		let lastErr: unknown;
		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				return await fn();
			} catch (err: unknown) {
				lastErr = err;
				const status = axios.isAxiosError(err) ? err.response?.status : undefined;
				const retryable = !status || status === 429 || status >= 500;
				if (!retryable || attempt === 3) {
					break;
				}
				const backoffMs = 400 * 2 ** (attempt - 1);
				logger.warn(`[AlpacaMarketData] Transient error on ${operation}, retrying`, {
					event: "ALPACA_MARKET_DATA_RETRY",
					attempt,
					status: status ?? "network",
					backoffMs,
				});
				await new Promise((r) => setTimeout(r, backoffMs));
			}
		}
		throw lastErr;
	}

	/**
	 * Fetches latest US equity quotes for a batch of symbols.
	 * Inputs: symbols (non-empty string array, e.g. ["AAPL", "MSFT"])
	 * Outputs: map of symbol -> AlpacaQuote
	 * Edge cases: returns empty object if symbols is empty; defaults to IEX feed for Trading API paper keys.
	 */
	async getLatestQuotes(symbols: string[]): Promise<Record<string, AlpacaQuote>> {
		if (!symbols.length) return {};
		const start = Date.now();
		const feed = process.env.ALPACA_DATA_FEED || "iex";
		try {
			const quotes = await this.withRetry("getLatestQuotes", async () => {
				const headers = await alpacaAuthManager.getMarketDataAuthHeaders();
				const response = await this.dataClient.get<{ quotes?: Record<string, AlpacaQuote> }>(
					"/stocks/quotes/latest",
					{
						params: { symbols: symbols.join(","), feed },
						headers,
					},
				);
				return response.data.quotes ?? {};
			});
			logger.info("[AlpacaMarketData] Fetched latest quotes", {
				event: "ALPACA_QUOTES_FETCHED",
				symbolCount: symbols.length,
				resolvedCount: Object.keys(quotes).length,
				feed,
				latency_ms: Date.now() - start,
				status: "success",
			});
			return quotes;
		} catch (error: unknown) {
			const message = error instanceof Error ? error.message : String(error);
			logger.error("[AlpacaMarketData] Failed to fetch quotes", {
				event: "ALPACA_QUOTES_ERROR",
				symbolCount: symbols.length,
				latency_ms: Date.now() - start,
				status: "error",
				error: message,
			});
			throw error;
		}
	}

	/**
	 * Fetches multi-symbol snapshots (latestTrade, latestQuote, dailyBar, prevDailyBar)
	 * in a single call so intraday dayChangePct and volatility dispersion are exact.
	 *
	 * Inputs: symbols (non-empty string array, e.g. ["AAPL", "MSFT"])
	 * Outputs: map of symbol -> AlpacaSnapshot
	 * Edge cases: returns empty object if symbols is empty; defaults to IEX feed.
	 */
	async getLatestSnapshots(symbols: string[]): Promise<Record<string, AlpacaSnapshot>> {
		if (!symbols.length) return {};
		const start = Date.now();
		const feed = process.env.ALPACA_DATA_FEED || "iex";
		try {
			const snapshots = await this.withRetry("getLatestSnapshots", async () => {
				const headers = await alpacaAuthManager.getMarketDataAuthHeaders();
				const response = await this.dataClient.get<Record<string, AlpacaSnapshot>>(
					"/stocks/snapshots",
					{
						params: { symbols: symbols.join(","), feed },
						headers,
					},
				);
				return response.data ?? {};
			});
			logger.info("[AlpacaMarketData] Fetched latest snapshots", {
				event: "ALPACA_SNAPSHOTS_FETCHED",
				symbolCount: symbols.length,
				resolvedCount: Object.keys(snapshots).length,
				feed,
				latency_ms: Date.now() - start,
				status: "success",
			});
			return snapshots;
		} catch (error: unknown) {
			const message = error instanceof Error ? error.message : String(error);
			logger.error("[AlpacaMarketData] Failed to fetch snapshots", {
				event: "ALPACA_SNAPSHOTS_ERROR",
				symbolCount: symbols.length,
				latency_ms: Date.now() - start,
				status: "error",
				error: message,
			});
			throw error;
		}
	}

	/**
	 * Fetches historical OHLCV bars for a single US equity symbol.
	 * Inputs: symbol, timeframe (e.g. "1Day", "15Min"), start ISO string, optional end ISO string
	 * Outputs: array of AlpacaBar
	 * Edge cases: defaults to IEX feed; returns empty array if API returns null bars.
	 */
	async getHistoricalBars(
		symbol: string,
		timeframe: string,
		start: string,
		end?: string,
	): Promise<AlpacaBar[]> {
		const startMs = Date.now();
		const feed = process.env.ALPACA_DATA_FEED || "iex";
		try {
			const bars = await this.withRetry(`getHistoricalBars:${symbol}`, async () => {
				const headers = await alpacaAuthManager.getMarketDataAuthHeaders();
				const params: Record<string, string> = { timeframe, start, feed };
				if (end) params.end = end;
				const response = await this.dataClient.get<{ bars?: AlpacaBar[] }>(
					`/stocks/${encodeURIComponent(symbol)}/bars`,
					{ params, headers },
				);
				return response.data.bars ?? [];
			});
			logger.info("[AlpacaMarketData] Fetched historical bars", {
				event: "ALPACA_BARS_FETCHED",
				symbol,
				count: bars.length,
				latency_ms: Date.now() - startMs,
				status: "success",
			});
			return bars;
		} catch (error: unknown) {
			const message = error instanceof Error ? error.message : String(error);
			logger.error(`[AlpacaMarketData] Failed to fetch bars for ${symbol}`, {
				event: "ALPACA_BARS_ERROR",
				symbol,
				latency_ms: Date.now() - startMs,
				status: "error",
				error: message,
			});
			throw error;
		}
	}

	/**
	 * Fetches the connected Alpaca Paper/Live Trading API account summary.
	 * Inputs: none (reads Trading API credentials from alpacaAuthManager)
	 * Outputs: AlpacaTradingAccount
	 * Edge cases: throws if ALPACA_TRADING_API_KEY / ALPACA_TRADING_SECRET_KEY are unset.
	 */
	async getTradingAccount(): Promise<AlpacaTradingAccount> {
		const startMs = Date.now();
		const baseUrl = alpacaAuthManager.getTradingBaseUrl();
		const account = await this.withRetry("getTradingAccount", async () => {
			const headers = alpacaAuthManager.getTradingAuthHeaders();
			const response = await axios.get<AlpacaTradingAccount>(`${baseUrl}/account`, {
				headers,
				timeout: 15_000,
			});
			return response.data;
		});
		logger.info("[AlpacaMarketData] Verified Trading API account", {
			event: "ALPACA_TRADING_ACCOUNT_CHECK",
			accountStatus: account.status,
			latency_ms: Date.now() - startMs,
			status: "success",
		});
		return account;
	}
}

export const alpacaMarketDataService = new AlpacaMarketDataService();
