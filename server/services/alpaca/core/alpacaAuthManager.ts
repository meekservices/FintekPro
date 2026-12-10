import axios from "axios";
import { logger } from "../../../logger";

export class AlpacaAuthManager {
	private keyId: string;
	private secretKey: string;
	private isPaper: boolean;

	private accessToken: string | null = null;
	private tokenExpiry: number = 0;

	constructor() {
		this.keyId =
			process.env.ALPACA_BROKER_KEY_ID ||
			process.env.ALPACA_KEY_ID ||
			process.env.ALPACA_API_KEY ||
			"";
		this.secretKey =
			process.env.ALPACA_BROKER_SECRET_KEY ||
			process.env.ALPACA_KEY_SECRET ||
			process.env.ALPACA_SECRET_KEY ||
			"";
		this.isPaper = process.env.ALPACA_ENV !== "production";
	}

	get isConfigured(): boolean {
		return !!(this.keyId && this.secretKey);
	}

	/**
	 * Checks whether Alpaca Trading API (Paper or Live) credentials are available.
	 * Uses dedicated ALPACA_TRADING_API_KEY / ALPACA_TRADING_SECRET_KEY env vars
	 * to preserve Chinese Wall separation from client Broker API credentials,
	 * with a fallback if ALPACA_API_KEY is a Trading API key (PK/AK prefix).
	 */
	get isTradingApiConfigured(): boolean {
		const { keyId, secretKey } = this.getTradingCredentials();
		return !!(keyId && secretKey);
	}

	/**
	 * Returns Alpaca Trading API key/secret read dynamically from environment variables.
	 */
	getTradingCredentials(): { keyId: string; secretKey: string } {
		const explicitKey = process.env.ALPACA_TRADING_API_KEY?.trim() || "";
		const explicitSecret = process.env.ALPACA_TRADING_SECRET_KEY?.trim() || "";
		if (explicitKey && explicitSecret) {
			return { keyId: explicitKey, secretKey: explicitSecret };
		}
		const fallbackKey = (process.env.ALPACA_API_KEY || this.keyId || "").trim();
		const fallbackSecret = (process.env.ALPACA_SECRET_KEY || this.secretKey || "").trim();
		if (/^(PK|AK)/i.test(fallbackKey) && fallbackSecret) {
			return { keyId: fallbackKey, secretKey: fallbackSecret };
		}
		return { keyId: "", secretKey: "" };
	}

	/**
	 * Returns the Alpaca Trading API base URL (defaults to Paper Trading v2).
	 */
	getTradingBaseUrl(): string {
		const configured = process.env.ALPACA_TRADING_BASE_URL?.trim();
		if (configured) {
			return configured.replace(/\/+$/, "");
		}
		return this.isPaper
			? "https://paper-api.alpaca.markets/v2"
			: "https://api.alpaca.markets/v2";
	}

	/**
	 * Returns the Alpaca Market Data v2 base URL.
	 */
	getMarketDataUrl(): string {
		return (process.env.ALPACA_DATA_URL || "https://data.alpaca.markets/v2").replace(/\/+$/, "");
	}

	/**
	 * Returns header-based authentication for Alpaca Trading API & Market Data API.
	 * Throws if Trading API credentials are not configured.
	 */
	getTradingAuthHeaders(): Record<string, string> {
		const { keyId, secretKey } = this.getTradingCredentials();
		if (!keyId || !secretKey) {
			throw new Error("Alpaca Trading API credentials not configured (ALPACA_TRADING_API_KEY / ALPACA_TRADING_SECRET_KEY)");
		}
		return {
			"APCA-API-KEY-ID": keyId,
			"APCA-API-SECRET-KEY": secretKey,
			"Content-Type": "application/json",
		};
	}

	/**
	 * Resolves authentication headers for Alpaca Market Data v2.
	 * Prefers Trading API headers when configured; falls back to Broker API OAuth Bearer token.
	 */
	async getMarketDataAuthHeaders(): Promise<Record<string, string>> {
		if (this.isTradingApiConfigured) {
			return this.getTradingAuthHeaders();
		}
		return this.getAuthHeaders();
	}

	getCredentials() {
		if (!this.isConfigured) {
			logger.warn(
				"[AlpacaAuthManager] Credentials missing. Check GCP Secret Manager or environment variables.",
			);
		}
		return {
			keyId: this.keyId,
			secretKey: this.secretKey,
		};
	}

	getBaseUrl(): string {
		return this.isPaper
			? "https://broker-api.sandbox.alpaca.markets/v1"
			: "https://broker-api.alpaca.markets/v1";
	}

	getAuthUrl(): string {
		return this.isPaper
			? "https://authx.sandbox.alpaca.markets/v1/oauth2/token"
			: "https://authx.alpaca.markets/v1/oauth2/token";
	}

	/**
	 * Fetches a short-lived access token using Client Credentials flow
	 * Tokens are typically valid for 15 minutes.
	 */
	async getAccessToken(): Promise<string> {
		// Return cached token if still valid (with 30s buffer)
		if (this.accessToken && Date.now() < this.tokenExpiry - 30000) {
			return this.accessToken;
		}

		try {
			logger.info(
				"[AlpacaAuthManager] Requesting new access token (Client Credentials flow)",
			);

			const params = new URLSearchParams();
			params.append("grant_type", "client_credentials");
			params.append("client_id", this.keyId);
			params.append("client_secret", this.secretKey);

			const response = await axios.post(this.getAuthUrl(), params, {
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
			});

			const { access_token, expires_in } = response.data;

			this.accessToken = access_token;
			this.tokenExpiry = Date.now() + expires_in * 1000;

			logger.info(
				`[AlpacaAuthManager] Token acquired. Expires in ${expires_in}s`,
			);
			return this.accessToken!;
		} catch (error: any) {
			logger.error(
				"[AlpacaAuthManager] Failed to fetch access token",
				error.response?.data || error.message,
			);
			throw new Error(
				`Alpaca Auth Failed: ${error.response?.data?.message || error.message}`,
			);
		}
	}

	/**
	 * Gets headers for API requests.
	 * Transitioning from Basic Auth to Bearer tokens for Production readiness.
	 */
	async getAuthHeaders() {
		const token = await this.getAccessToken();
		return {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		};
	}
}

export const alpacaAuthManager = new AlpacaAuthManager();
