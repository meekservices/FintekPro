import axios, { AxiosInstance } from "axios";
import { logger } from "../../../logger";
import {
	AlpacaAuthManager,
	getAlpacaAuthManager,
} from "./alpacaAuthManager";
import { AlpacaRegion } from "./alpacaRegionConfig";

const BLOCKED_SYMBOLS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export class AlpacaClient {
	public readonly region: AlpacaRegion;
	private readonly authManager: AlpacaAuthManager;
	private client: AxiosInstance;
	private failureCount = 0;
	private lastFailureTime = 0;
	private readonly MAX_FAILURES = 5;
	private readonly RESET_TIMEOUT = 60000; // 1 minute

	private blockedSymbolsCache: Set<string> | null = null;
	private blockedSymbolsFetchedAt = 0;

	/**
	 * Initializes a region-scoped resilient Alpaca Broker HTTP client.
	 *
	 * Purpose  : Isolate circuit breakers, auth tokens, and endpoints per region
	 *            so an outage in GIFT City never trips US Global (and vice versa).
	 * Inputs   : region ('US_GLOBAL' | 'IN_GIFT')
	 * Outputs  : AlpacaClient instance
	 * Edge cases: 429 rate-limits retry with Retry-After/exponential backoff; 5xx trips circuit breaker.
	 */
	constructor(region: AlpacaRegion = "US_GLOBAL") {
		this.region = region;
		this.authManager = getAlpacaAuthManager(region);
		this.client = axios.create({
			baseURL: this.authManager.getBaseUrl(),
			timeout: 30000,
		});

		// Request interceptor to attach dynamic region-scoped headers
		this.client.interceptors.request.use(async (config) => {
			const authHeaders = await this.authManager.getAuthHeaders();
			config.headers = {
				...config.headers,
				...authHeaders,
			} as any;
			return config;
		});

		logger.info("[AlpacaClient] Resilient Broker Client initialized", {
			event: "ALPACA_CLIENT_INIT",
			region: this.region,
			baseUrl: this.authManager.getBaseUrl(),
			isPaper: this.authManager.getBaseUrl().includes("sandbox"),
			status: "ready",
		});
	}

	getBaseUrl(): string {
		return this.authManager.getBaseUrl();
	}

	getCircuitState(): { region: AlpacaRegion; isOpen: boolean; failureCount: number } {
		return {
			region: this.region,
			isOpen: this.isCircuitOpen(),
			failureCount: this.failureCount,
		};
	}

	private isCircuitOpen(): boolean {
		if (this.failureCount >= this.MAX_FAILURES) {
			if (Date.now() - this.lastFailureTime > this.RESET_TIMEOUT) {
				this.failureCount = 0;
				return false;
			}
			return true;
		}
		return false;
	}

	private recordFailure() {
		this.failureCount++;
		this.lastFailureTime = Date.now();
		if (this.failureCount >= this.MAX_FAILURES) {
			logger.error("[AlpacaClient] Circuit Breaker OPEN. Too many failures.");
		}
	}

	private recordSuccess() {
		this.failureCount = 0;
	}

	async call<T = any>(
		endpoint: string,
		method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET",
		body?: any,
		retryCount = 0,
	): Promise<T> {
		if (this.isCircuitOpen()) {
			throw new Error(
				"Alpaca API is currently unavailable (Circuit Breaker Open)",
			);
		}

		try {
			const resp = await this.client.request<T>({
				url: endpoint,
				method,
				...(body ? { data: body } : {}),
			});

			this.recordSuccess();
			return resp.data;
		} catch (err: any) {
			// Handle Rate Limiting (429)
			if (err.response?.status === 429 && retryCount < 3) {
				const resetTime = err.response.headers["rate-limit-reset"];
				const backoff = resetTime
					? Number.parseInt(resetTime) * 1000 - Date.now()
					: 2 ** retryCount * 1000;
				logger.warn(
					`[AlpacaClient] Rate limited (429), retrying in ${backoff}ms...`,
				);
				await new Promise((r) => setTimeout(r, Math.max(backoff, 1000)));
				return this.call(endpoint, method, body, retryCount + 1);
			}

			if (err.response?.status >= 500 || err.code === "ECONNABORTED") {
				this.recordFailure();
				if (retryCount < 2) {
					const backoff = 2 ** retryCount * 1000;
					logger.warn(
						`[AlpacaClient] API error 5xx, retrying in ${backoff}ms...`,
					);
					await new Promise((r) => setTimeout(r, backoff));
					return this.call(endpoint, method, body, retryCount + 1);
				}
			}

			throw err;
		}
	}

	// --- Core API Abstractions ---

	async createAccount(accountData: any) {
		return this.call("/accounts", "POST", accountData);
	}

	async getAccount(accountId: string) {
		return this.call(`/accounts/${accountId}`);
	}

	async getPositions(accountId: string) {
		return this.call(`/trading/accounts/${accountId}/positions`);
	}

	async placeOrder(accountId: string, orderPayload: any) {
		// Broker API requires accountId in URL for trading
		return this.call(
			`/trading/accounts/${accountId}/orders`,
			"POST",
			orderPayload,
		);
	}

	async getOrders(accountId: string, params?: any) {
		const qs = params ? "?" + new URLSearchParams(params).toString() : "";
		return this.call(`/trading/accounts/${accountId}/orders${qs}`);
	}

	async uploadDocument(
		accountId: string,
		documentData: {
			document_type: string;
			content: string;
			description?: string;
			mime_type?: string;
		},
	) {
		// Alpaca document upload expects multipart/form-data or a specific object format
		// For simplicity in this environment, we'll use the documented API structure
		return this.call(`/accounts/${accountId}/documents`, "POST", documentData);
	}

	// --- Funding & Banking ---

	async createAchRelationship(accountId: string, achData: any) {
		return this.call(
			`/accounts/${accountId}/ach_relationships`,
			"POST",
			achData,
		);
	}

	async getAchRelationships(accountId: string) {
		return this.call(`/accounts/${accountId}/ach_relationships`);
	}

	async initiateTransfer(accountId: string, transferData: any) {
		return this.call(`/accounts/${accountId}/transfers`, "POST", transferData);
	}

	async getTransfers(accountId: string) {
		return this.call(`/accounts/${accountId}/transfers`);
	}

	// --- GIFT City (IFSCA) Extensions ---

	/**
	 * Fetches restricted/blocked symbols for GIFT City (IFSCA) accounts.
	 * Results are cached for 15 minutes to avoid per-order latency overhead.
	 */
	async getBlockedSymbols(forceRefresh = false): Promise<Set<string>> {
		if (
			!forceRefresh &&
			this.blockedSymbolsCache &&
			Date.now() - this.blockedSymbolsFetchedAt < BLOCKED_SYMBOLS_CACHE_TTL_MS
		) {
			return this.blockedSymbolsCache;
		}

		const response = await this.call<Array<string | { symbol?: string }>>(
			"/blocked-symbols",
			"GET",
		);
		const symbols = new Set<string>();
		if (Array.isArray(response)) {
			for (const entry of response) {
				const raw = typeof entry === "string" ? entry : entry?.symbol;
				if (raw) symbols.add(raw.trim().toUpperCase());
			}
		}
		this.blockedSymbolsCache = symbols;
		this.blockedSymbolsFetchedAt = Date.now();
		return symbols;
	}

	/**
	 * Checks whether a ticker symbol is restricted under GIFT City compliance rules.
	 */
	async isSymbolBlocked(symbol: string): Promise<boolean> {
		const blocked = await this.getBlockedSymbols();
		return blocked.has(symbol.trim().toUpperCase());
	}

	/**
	 * Fetches GIFT City LRS / PSP funding instructions.
	 */
	async getFundingInstructions(accountId?: string) {
		const qs = accountId ? `?account_id=${encodeURIComponent(accountId)}` : "";
		return this.call(`/funding${qs}`, "GET");
	}

	/**
	 * Fetches verified Indian source bank accounts linked for LRS repatriation.
	 */
	async getRecipientBanks(accountId: string) {
		return this.call(`/accounts/${accountId}/recipient_banks`, "GET");
	}
}

const clientRegistry = new Map<AlpacaRegion, AlpacaClient>();

/**
 * Returns the cached region-scoped AlpacaClient singleton with an isolated circuit breaker.
 */
export function getAlpacaClient(region: AlpacaRegion = "US_GLOBAL"): AlpacaClient {
	let instance = clientRegistry.get(region);
	if (!instance) {
		instance = new AlpacaClient(region);
		clientRegistry.set(region, instance);
	}
	return instance;
}

/**
 * Clears cached Alpaca clients (intended for test isolation).
 */
export function resetAlpacaClients(): void {
	clientRegistry.clear();
}

export const alpacaClient = getAlpacaClient("US_GLOBAL");
