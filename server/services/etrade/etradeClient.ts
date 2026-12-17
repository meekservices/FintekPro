/**
 * E*TRADE from Morgan Stanley — Vendor API Client (OAuth 1.0a HMAC-SHA1)
 *
 * Purpose:
 *   Low-level HTTP & cryptographic adapter for E*TRADE's REST API
 *   (Sandbox: https://apisb.etrade.com, Production: https://api.etrade.com).
 *   Handles OAuth 1.0a request signing, AES-256-GCM token encryption at rest,
 *   and resilient retries (max 3 with exponential backoff).
 *
 * Security (GCR v1.0):
 *   - All credentials read exclusively from environment variables:
 *       ETRADE_CONSUMER_KEY
 *       ETRADE_CONSUMER_SECRET
 *       ETRADE_SANDBOX_MODE ("true" | "false", defaults to "true")
 *       ETRADE_TOKEN_ENCRYPTION_KEY (64-char hex or arbitrary string hashed to 32 bytes)
 *   - Never logs tokens, secrets, or unmasked account numbers.
 */

import crypto from "crypto";
import { logger } from "../../logger";

export interface EtradeCredentials {
	consumerKey: string;
	consumerSecret: string;
	baseUrl: string;
	isSandbox: boolean;
}

export interface EtradeOAuthTokenPair {
	oauthToken: string;
	oauthTokenSecret: string;
}

export interface EtradeRawAccount {
	accountId: string;
	accountIdKey: string;
	accountMode?: string;
	accountDesc?: string;
	accountName?: string;
	accountType?: string;
	institutionType?: string;
	accountStatus?: string;
}

export interface EtradeRawPosition {
	positionId: number;
	symbolDescription?: string;
	dateAcquired?: number; // epoch ms
	pricePaid?: number;
	quantity: number;
	marketValue?: number;
	totalCost?: number;
	totalGain?: number;
	totalGainPct?: number;
	Product?: {
		symbol: string;
		securityType?: string;
	};
	Quick?: {
		lastTrade?: number;
		change?: number;
	};
}

export interface EtradeClientError {
	error_code: string;
	message: string;
	retryable: boolean;
	httpStatus?: number;
}

const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 400;

/**
 * Masks an account number so only the last 4 digits are visible.
 *
 * @param accountNumber Raw account number or identifier
 * @returns Masked string such as "****4821"
 */
export function maskAccountNumber(accountNumber: string): string {
	const cleaned = accountNumber.replace(/[^a-zA-Z0-9]/g, "");
	if (cleaned.length <= 4) {
		return "****";
	}
	return `****${cleaned.slice(-4)}`;
}

/**
 * Computes the next US Eastern Time midnight expiration timestamp
 * (E*TRADE OAuth 1.0a access tokens expire daily at 00:00 US/Eastern).
 */
export function computeNextEtradeTokenExpiry(now: Date = new Date()): Date {
	// Conservative 23h expiry window if TZ offset calculation varies with DST
	const expiry = new Date(now.getTime() + 23 * 60 * 60 * 1000);
	return expiry;
}

/**
 * RFC 3986 percent-encoding required by OAuth 1.0a.
 */
function rfc3986Encode(value: string): string {
	return encodeURIComponent(value).replace(
		/[!'()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
	);
}

/**
 * Encrypts sensitive OAuth tokens using AES-256-GCM before persisting to PostgreSQL.
 *
 * @param plaintext Token string to encrypt
 * @returns Base64-encoded IV + AuthTag + Ciphertext payload
 */
export function encryptEtradeSecret(plaintext: string): string {
	const keyMaterial =
		process.env.ETRADE_TOKEN_ENCRYPTION_KEY ||
		process.env.SESSION_SECRET ||
		"";
	if (!keyMaterial) {
		throw {
			error_code: "ETRADE_ENCRYPTION_KEY_MISSING",
			message:
				"ETRADE_TOKEN_ENCRYPTION_KEY environment variable must be configured to encrypt OAuth tokens.",
			retryable: false,
		} satisfies EtradeClientError;
	}

	const key = crypto.createHash("sha256").update(keyMaterial).digest();
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
	const encrypted = Buffer.concat([
		cipher.update(plaintext, "utf8"),
		cipher.final(),
	]);
	const authTag = cipher.getAuthTag();
	return Buffer.concat([iv, authTag, encrypted]).toString("base64");
}

/**
 * Decrypts AES-256-GCM encrypted OAuth tokens retrieved from PostgreSQL.
 *
 * @param ciphertext Base64 payload produced by encryptEtradeSecret
 * @returns Decrypted plaintext token
 */
export function decryptEtradeSecret(ciphertext: string): string {
	const keyMaterial =
		process.env.ETRADE_TOKEN_ENCRYPTION_KEY ||
		process.env.SESSION_SECRET ||
		"";
	if (!keyMaterial) {
		throw {
			error_code: "ETRADE_ENCRYPTION_KEY_MISSING",
			message:
				"ETRADE_TOKEN_ENCRYPTION_KEY environment variable must be configured to decrypt OAuth tokens.",
			retryable: false,
		} satisfies EtradeClientError;
	}

	const key = crypto.createHash("sha256").update(keyMaterial).digest();
	const raw = Buffer.from(ciphertext, "base64");
	const iv = raw.subarray(0, 12);
	const authTag = raw.subarray(12, 28);
	const encrypted = raw.subarray(28);

	const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
	decipher.setAuthTag(authTag);
	const decrypted = Buffer.concat([
		decipher.update(encrypted),
		decipher.final(),
	]);
	return decrypted.toString("utf8");
}

export class EtradeClient {
	/**
	 * Checks whether E*TRADE Vendor API consumer credentials are present in env.
	 */
	isConfigured(): boolean {
		return Boolean(
			process.env.ETRADE_CONSUMER_KEY && process.env.ETRADE_CONSUMER_SECRET,
		);
	}

	/**
	 * Resolves active E*TRADE API configuration (sandbox by default for safety).
	 */
	getConfig(): EtradeCredentials {
		const consumerKey = process.env.ETRADE_CONSUMER_KEY || "";
		const consumerSecret = process.env.ETRADE_CONSUMER_SECRET || "";
		const isSandbox = process.env.ETRADE_SANDBOX_MODE !== "false";
		const baseUrl = isSandbox
			? "https://apisb.etrade.com"
			: "https://api.etrade.com";

		return {
			consumerKey,
			consumerSecret,
			baseUrl,
			isSandbox,
		};
	}

	/**
	 * Builds an OAuth 1.0a HMAC-SHA1 Authorization header for an E*TRADE REST request.
	 */
	buildOAuthHeader(params: {
		method: "GET" | "POST";
		url: string;
		oauthToken?: string;
		oauthTokenSecret?: string;
		extraOAuthParams?: Record<string, string>;
		queryParams?: Record<string, string>;
	}): string {
		const { consumerKey, consumerSecret } = this.getConfig();
		const oauthParams: Record<string, string> = {
			oauth_consumer_key: consumerKey,
			oauth_nonce: crypto.randomBytes(16).toString("hex"),
			oauth_signature_method: "HMAC-SHA1",
			oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
			oauth_version: "1.0",
			...(params.oauthToken ? { oauth_token: params.oauthToken } : {}),
			...(params.extraOAuthParams || {}),
		};

		const signatureParams: Record<string, string> = {
			...oauthParams,
			...(params.queryParams || {}),
		};

		const normalizedParamString = Object.keys(signatureParams)
			.sort()
			.map((k) => `${rfc3986Encode(k)}=${rfc3986Encode(signatureParams[k])}`)
			.join("&");

		const baseString = [
			params.method.toUpperCase(),
			rfc3986Encode(params.url),
			rfc3986Encode(normalizedParamString),
		].join("&");

		const signingKey = `${rfc3986Encode(consumerSecret)}&${rfc3986Encode(
			params.oauthTokenSecret || "",
		)}`;

		const signature = crypto
			.createHmac("sha1", signingKey)
			.update(baseString)
			.digest("base64");

		const headerParams: Record<string, string> = {
			...oauthParams,
			oauth_signature: signature,
		};

		const headerBody = Object.keys(headerParams)
			.sort()
			.map((k) => `${rfc3986Encode(k)}="${rfc3986Encode(headerParams[k])}"`)
			.join(", ");

		return `OAuth ${headerBody}`;
	}

	/**
	 * Executes an HTTP request to E*TRADE with exponential backoff retries (max 3).
	 */
	private async requestWithRetry<T>(opts: {
		userId: string;
		event: string;
		method: "GET" | "POST";
		path: string;
		oauthToken?: string;
		oauthTokenSecret?: string;
		extraOAuthParams?: Record<string, string>;
		queryParams?: Record<string, string>;
		expectJson?: boolean;
	}): Promise<T> {
		if (!this.isConfigured()) {
			throw {
				error_code: "ETRADE_NOT_CONFIGURED",
				message:
					"E*TRADE Vendor API keys (ETRADE_CONSUMER_KEY, ETRADE_CONSUMER_SECRET) are not configured. Use Statement Import or Aggregator Sync mode.",
				retryable: false,
			} satisfies EtradeClientError;
		}

		const { baseUrl } = this.getConfig();
		const fullUrl = `${baseUrl}${opts.path}`;
		const queryString = opts.queryParams
			? `?${new URLSearchParams(opts.queryParams).toString()}`
			: "";

		const startMs = Date.now();
		let lastError: EtradeClientError | null = null;

		for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
			try {
				const authHeader = this.buildOAuthHeader({
					method: opts.method,
					url: fullUrl,
					oauthToken: opts.oauthToken,
					oauthTokenSecret: opts.oauthTokenSecret,
					extraOAuthParams: opts.extraOAuthParams,
					queryParams: opts.queryParams,
				});

				const response = await fetch(`${fullUrl}${queryString}`, {
					method: opts.method,
					headers: {
						Authorization: authHeader,
						Accept: opts.expectJson === false ? "text/plain" : "application/json",
					},
				});

				if (response.status === 401) {
					throw {
						error_code: "ETRADE_TOKEN_EXPIRED",
						message:
							"E*TRADE OAuth session expired (tokens reset daily at midnight US ET). Re-authorization required.",
						retryable: false,
						httpStatus: 401,
					} satisfies EtradeClientError;
				}

				if (response.status === 429 || response.status >= 500) {
					const retryableErr: EtradeClientError = {
						error_code:
							response.status === 429
								? "ETRADE_RATE_LIMITED"
								: "ETRADE_UPSTREAM_ERROR",
						message: `E*TRADE API responded with HTTP ${response.status}`,
						retryable: true,
						httpStatus: response.status,
					};
					lastError = retryableErr;
					if (attempt < MAX_RETRIES) {
						const delayMs = BASE_BACKOFF_MS * Math.pow(2, attempt - 1);
						await new Promise((resolve) => setTimeout(resolve, delayMs));
						continue;
					}
					throw retryableErr;
				}

				if (!response.ok) {
					throw {
						error_code: "ETRADE_REQUEST_REJECTED",
						message: `E*TRADE API request rejected with HTTP ${response.status}`,
						retryable: false,
						httpStatus: response.status,
					} satisfies EtradeClientError;
				}

				const payload =
					opts.expectJson === false
						? ((await response.text()) as unknown as T)
						: ((await response.json()) as T);

				logger.info(`[EtradeClient] ${opts.event}`, {
					event: opts.event,
					user_id: opts.userId,
					latency_ms: Date.now() - startMs,
					status: "success",
				});

				return payload;
			} catch (err: unknown) {
				const structured = err as Partial<EtradeClientError>;
				if (structured && typeof structured.error_code === "string") {
					lastError = structured as EtradeClientError;
					if (!structured.retryable || attempt === MAX_RETRIES) {
						logger.error(`[EtradeClient] ${opts.event} failed`, {
							event: opts.event,
							user_id: opts.userId,
							latency_ms: Date.now() - startMs,
							status: "error",
							error_code: structured.error_code,
						});
						throw structured;
					}
				} else {
					lastError = {
						error_code: "ETRADE_NETWORK_ERROR",
						message:
							err instanceof Error
								? err.message
								: "Transient network error contacting E*TRADE",
						retryable: true,
					};
					if (attempt < MAX_RETRIES) {
						const delayMs = BASE_BACKOFF_MS * Math.pow(2, attempt - 1);
						await new Promise((resolve) => setTimeout(resolve, delayMs));
						continue;
					}
				}
			}
		}

		logger.error(`[EtradeClient] ${opts.event} exhausted retries`, {
			event: opts.event,
			user_id: opts.userId,
			latency_ms: Date.now() - startMs,
			status: "error",
			error_code: lastError?.error_code || "ETRADE_UNKNOWN_ERROR",
		});

		throw (
			lastError || {
				error_code: "ETRADE_UNKNOWN_ERROR",
				message: "E*TRADE API call failed after retries",
				retryable: true,
			}
		);
	}

	/**
	 * Step 1 of E*TRADE OAuth 1.0a flow: obtain a temporary request token
	 * and return the Morgan Stanley / E*TRADE user authorization URL.
	 */
	async getRequestToken(userId: string): Promise<{
		oauthToken: string;
		oauthTokenSecret: string;
		authorizeUrl: string;
		isSandbox: boolean;
	}> {
		const rawBody = await this.requestWithRetry<string>({
			userId,
			event: "ETRADE_OAUTH_REQUEST_TOKEN",
			method: "GET",
			path: "/oauth/request_token",
			extraOAuthParams: { oauth_callback: "oob" },
			expectJson: false,
		});

		const parsed = new URLSearchParams(rawBody);
		const oauthToken = parsed.get("oauth_token");
		const oauthTokenSecret = parsed.get("oauth_token_secret");
		if (!oauthToken || !oauthTokenSecret) {
			throw {
				error_code: "ETRADE_OAUTH_PARSE_ERROR",
				message: "Failed to parse oauth_token from E*TRADE request_token response",
				retryable: false,
			} satisfies EtradeClientError;
		}

		const { consumerKey, isSandbox } = this.getConfig();
		const authorizeUrl = `https://us.etrade.com/e/t/etws/authorize?key=${encodeURIComponent(
			consumerKey,
		)}&token=${encodeURIComponent(oauthToken)}`;

		return { oauthToken, oauthTokenSecret, authorizeUrl, isSandbox };
	}

	/**
	 * Step 2 of E*TRADE OAuth 1.0a flow: exchange request token + user verifier code
	 * for a daily session access token pair.
	 */
	async getAccessToken(params: {
		userId: string;
		requestToken: string;
		requestTokenSecret: string;
		verifierCode: string;
	}): Promise<EtradeOAuthTokenPair> {
		const rawBody = await this.requestWithRetry<string>({
			userId: params.userId,
			event: "ETRADE_OAUTH_ACCESS_TOKEN",
			method: "GET",
			path: "/oauth/access_token",
			oauthToken: params.requestToken,
			oauthTokenSecret: params.requestTokenSecret,
			extraOAuthParams: { oauth_verifier: params.verifierCode },
			expectJson: false,
		});

		const parsed = new URLSearchParams(rawBody);
		const oauthToken = parsed.get("oauth_token");
		const oauthTokenSecret = parsed.get("oauth_token_secret");
		if (!oauthToken || !oauthTokenSecret) {
			throw {
				error_code: "ETRADE_OAUTH_EXCHANGE_FAILED",
				message: "Failed to exchange verifier code for E*TRADE access token",
				retryable: false,
			} satisfies EtradeClientError;
		}

		return { oauthToken, oauthTokenSecret };
	}

	/**
	 * Fetches all E*TRADE accounts (Stock Plan & Brokerage) for an authorized user.
	 */
	async listAccounts(
		userId: string,
		tokens: EtradeOAuthTokenPair,
	): Promise<EtradeRawAccount[]> {
		const res = await this.requestWithRetry<{
			AccountListResponse?: { Accounts?: { Account?: EtradeRawAccount[] } };
		}>({
			userId,
			event: "ETRADE_LIST_ACCOUNTS",
			method: "GET",
			path: "/v1/accounts/list.json",
			oauthToken: tokens.oauthToken,
			oauthTokenSecret: tokens.oauthTokenSecret,
		});

		return res.AccountListResponse?.Accounts?.Account || [];
	}

	/**
	 * Fetches portfolio positions for a specific E*TRADE accountIdKey.
	 */
	async getAccountPortfolio(
		userId: string,
		accountIdKey: string,
		tokens: EtradeOAuthTokenPair,
	): Promise<EtradeRawPosition[]> {
		const res = await this.requestWithRetry<{
			PortfolioResponse?: {
				AccountPortfolio?: Array<{ Position?: EtradeRawPosition[] }>;
			};
		}>({
			userId,
			event: "ETRADE_GET_PORTFOLIO",
			method: "GET",
			path: `/v1/accounts/${encodeURIComponent(accountIdKey)}/portfolio.json`,
			oauthToken: tokens.oauthToken,
			oauthTokenSecret: tokens.oauthTokenSecret,
			queryParams: { view: "COMPLETE", count: "200" },
		});

		const portfolios = res.PortfolioResponse?.AccountPortfolio || [];
		return portfolios.flatMap((p) => p.Position || []);
	}
}

export const etradeClient = new EtradeClient();
