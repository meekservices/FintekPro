import crypto from "crypto";
import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from "axios";
import { logger } from "./logger";
import { getAppBaseUrl } from "./utils/app-url";
import {
	getPhonePeBaseUrl,
	getPhonePeEnvironment,
	getPhonePeMerchantId,
	getPhonePeSaltIndex,
	getPhonePeSaltKey,
	hasPhonePeCredentials,
} from "./utils/phonepe-config";

export interface PhonePePaymentRequest {
	amount: number;
	userId: string;
	phone?: string;
	name?: string;
	email?: string;
	redirectUrl?: string;
	redirectMode?: "REDIRECT" | "POST";
	merchantTransactionId?: string;
}

export interface PhonePeOrderResponse {
	success: boolean;
	orderId?: string;
	merchantTransactionId?: string;
	instrumentResponse?: {
		redirectInfo?: {
			url: string;
			method: string;
		};
	};
	paymentUrl?: string;
	environment?: "PRODUCTION" | "SANDBOX";
	message?: string;
	/** HTTP status code from PhonePe — undefined means a network/transport error */
	statusCode?: number;
	/** 'business' = PhonePe rejected request (4xx), 'network' = transport/5xx/auth failure */
	errorType?: "business" | "network";
}

export interface PhonePeOrderStatus {
	merchantId: string;
	merchantTransactionId: string;
	transactionId?: string;
	/** Amount in paise as returned by PhonePe */
	amount: number;
	/** Amount in INR rupees derived from paise */
	amountInRupees?: number;
	state: string;
	responseCode: string;
	paymentInstrument?: {
		type: string;
		[key: string]: unknown;
	};
}

export interface PhonePeCallbackPayload {
	success?: boolean;
	code?: string;
	message?: string;
	data?: {
		merchantId?: string;
		merchantTransactionId?: string;
		transactionId?: string;
		amount?: number;
		state?: string;
		responseCode?: string;
		paymentInstrument?: {
			type?: string;
			[key: string]: unknown;
		};
		[key: string]: unknown;
	};
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 300;

/**
 * Sanitize a user ID into a PhonePe-compliant `merchantUserId`.
 *
 * Purpose: PhonePe PG v1 requires `merchantUserId` to contain only alphanumeric,
 *          underscore, or hyphen characters with a maximum length of 36.
 * Inputs: Raw user ID string.
 * Outputs: Sanitized string (3..36 chars).
 * Edge cases: Empty or symbol-only IDs fall back to `"MUID_GUEST"`.
 */
function sanitizeMerchantUserId(rawUserId: string): string {
	const cleaned = (rawUserId || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 36);
	return cleaned.length >= 3 ? cleaned : `MUID_${cleaned || "GUEST"}`;
}

/**
 * Sanitize a phone number into a 10-digit Indian mobile number for PhonePe.
 *
 * Purpose: PhonePe rejects `mobileNumber` values with `+91`, spaces, or dashes.
 * Inputs: Optional raw phone string.
 * Outputs: 10-digit numeric string.
 * Edge cases: Falls back to `"9999999999"` when fewer than 10 digits are present.
 */
function sanitizeMobileNumber(rawPhone?: string): string {
	const digits = (rawPhone || "").replace(/\D/g, "");
	if (digits.length >= 10) {
		return digits.slice(-10);
	}
	return "9999999999";
}

/**
 * Determine whether an Axios error is transient and safe to retry.
 *
 * Purpose: Classify network timeouts, DNS/socket errors, HTTP 429, and 5xx as retryable.
 * Inputs: Unknown caught error.
 * Outputs: `true` if transient; `false` for 4xx business/validation errors.
 * Edge cases: Non-Axios errors return `false`.
 */
function isTransientAxiosError(error: unknown): boolean {
	if (!axios.isAxiosError(error)) {
		return false;
	}
	const status = error.response?.status;
	if (status === undefined) {
		return true; // Network timeout, ECONNRESET, DNS failure, etc.
	}
	return status === 429 || status >= 500;
}

/**
 * Sleep for a bounded duration during exponential backoff.
 *
 * Purpose: Introduce backoff delay between transient retry attempts.
 * Inputs: Delay in milliseconds.
 * Outputs: Promise resolving after `ms`.
 * Edge cases: Non-positive values resolve immediately.
 */
function sleep(ms: number): Promise<void> {
	if (ms <= 0) return Promise.resolve();
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PhonePeService {
	private apiClient: AxiosInstance;

	constructor() {
		if (!hasPhonePeCredentials()) {
			logger.warn(
				"[PhonePe] Credentials (PHONEPE_MERCHANT_ID, PHONEPE_SALT_KEY) not yet loaded at module init — will resolve dynamically per request",
				{
					event: "PHONEPE_INIT_DEFERRED",
					user_id: "system",
					latency_ms: 0,
					status: "warning",
				},
			);
		}

		// Create axios instance with strict timeout; baseURL is supplied dynamically per request
		// so async GCP Secret Manager bootstrap and secret rotation work without restart.
		this.apiClient = axios.create({
			baseURL: getPhonePeBaseUrl(),
			timeout: REQUEST_TIMEOUT_MS,
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json",
			},
		});

		logger.info(`[PhonePe] Service initialized (${getPhonePeEnvironment()} mode)`, {
			event: "PHONEPE_SERVICE_INITIALIZED",
			user_id: "system",
			latency_ms: 0,
			status: "ok",
			environment: getPhonePeEnvironment(),
		});
	}

	/**
	 * Check whether PhonePe credentials are currently configured.
	 *
	 * Purpose: Expose dynamic credential readiness to callers and health checks.
	 * Inputs: None.
	 * Outputs: `true` if merchant ID and salt key are set.
	 * Edge cases: Reflects secrets loaded asynchronously after startup.
	 */
	hasValidCredentials(): boolean {
		return hasPhonePeCredentials();
	}

	/**
	 * Generate SHA256 X-VERIFY signature for PhonePe PG v1 requests and callbacks.
	 *
	 * Purpose: Compute `SHA256(base64Payload + endpoint + saltKey) + "###" + saltIndex`.
	 *          For S2S callback verification, `endpoint` MUST be `""` per PhonePe spec.
	 *          For status checks, `base64Payload` is `""` and `endpoint` is `/pg/v1/status/{merchantId}/{merchantTransactionId}`.
	 * Inputs: `base64Payload`, `endpoint`, `saltKey`, `saltIndex`.
	 * Outputs: Formatted `X-VERIFY` header value.
	 * Edge cases: Preserves exact string concatenation order required by PhonePe.
	 */
	private generateSignature(
		base64Payload: string,
		endpoint: string,
		saltKey: string,
		saltIndex: string,
	): string {
		const stringToHash = `${base64Payload}${endpoint}${saltKey}`;
		const sha256Hash = crypto
			.createHash("sha256")
			.update(stringToHash)
			.digest("hex");
		return `${sha256Hash}###${saltIndex}`;
	}

	/**
	 * Execute an outbound PhonePe HTTP call with bounded exponential backoff retries.
	 *
	 * Purpose: Self-heal transient network/5xx/429 failures up to MAX_RETRY_ATTEMPTS.
	 * Inputs: Async request factory `fn`.
	 * Outputs: Resolved response from `fn`.
	 * Edge cases: Never retries 4xx business/validation errors.
	 */
	private async executeWithRetry<T>(fn: () => Promise<T>): Promise<T> {
		let lastError: unknown;
		for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
			try {
				return await fn();
			} catch (error) {
				lastError = error;
				if (attempt >= MAX_RETRY_ATTEMPTS || !isTransientAxiosError(error)) {
					throw error;
				}
				const delayMs = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
				await sleep(delayMs);
			}
		}
		throw lastError;
	}

	/**
	 * Generate a cryptographically random unique merchant transaction ID.
	 *
	 * Purpose: Produce a collision-resistant ID conforming to PhonePe's <= 38 char
	 *          alphanumeric/`_`/`-` constraint.
	 * Inputs: None.
	 * Outputs: Transaction ID string (e.g. `TXN_1734456789123_a1b2c3d4e5f6`, 30 chars).
	 * Edge cases: Always uses `crypto.randomBytes`, never `Math.random()`.
	 */
	generateTransactionId(): string {
		const randomHex = crypto.randomBytes(6).toString("hex");
		return `TXN_${Date.now()}_${randomHex}`;
	}

	/**
	 * Create a new PhonePe Standard Checkout payment order (`POST /pg/v1/pay`).
	 *
	 * Purpose: Initiate a PhonePe payment page order and return the hosted redirect URL.
	 * Inputs: `PhonePePaymentRequest` (`amount` in INR, `userId`, optional phone/redirectUrl/redirectMode).
	 * Outputs: `PhonePeOrderResponse` with `orderId`, `merchantTransactionId`, `paymentUrl`, `environment`, and error classification.
	 * Edge cases:
	 *  - Fails fast if credentials are not configured or amount < ₹1.
	 *  - Defaults `redirectMode` to `"REDIRECT"` (GET) so SPA return routes work cleanly.
	 *  - Retries transient 5xx/network errors with the same `merchantTransactionId` for idempotency.
	 */
	async createOrder(
		paymentRequest: PhonePePaymentRequest,
	): Promise<PhonePeOrderResponse> {
		const start = Date.now();
		const merchantId = getPhonePeMerchantId();
		const saltKey = getPhonePeSaltKey();
		const saltIndex = getPhonePeSaltIndex();
		const environment = getPhonePeEnvironment(merchantId);
		const baseURL = getPhonePeBaseUrl(environment);

		if (!merchantId || !saltKey) {
			logger.error("[PhonePe] Order creation aborted — credentials not configured", {
				event: "PHONEPE_ORDER_CREATE_UNCONFIGURED",
				user_id: paymentRequest.userId,
				latency_ms: Date.now() - start,
				status: "error",
			});
			return {
				success: false,
				environment,
				errorType: "network",
				message:
					"PhonePe payment gateway is not configured. Set PHONEPE_MERCHANT_ID and PHONEPE_SALT_KEY.",
			};
		}

		const numericAmount = Number(paymentRequest.amount);
		if (!Number.isFinite(numericAmount) || numericAmount < 1) {
			return {
				success: false,
				environment,
				statusCode: 400,
				errorType: "business",
				message: "Invalid payment amount. Minimum PhonePe transaction is ₹1.",
			};
		}

		try {
			const merchantTransactionId =
				paymentRequest.merchantTransactionId?.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 38) ||
				this.generateTransactionId();
			const appBaseUrl = getAppBaseUrl().replace(/\/$/, "");
			const callbackUrl = `${appBaseUrl}/api/payments/phonepe/callback`;
			const redirectUrl =
				paymentRequest.redirectUrl?.trim() || `${appBaseUrl}/payment-success`;
			const redirectMode = paymentRequest.redirectMode || "REDIRECT";

			const payload = {
				merchantId,
				merchantTransactionId,
				merchantUserId: sanitizeMerchantUserId(paymentRequest.userId),
				amount: Math.round(numericAmount * 100), // Convert INR to paise
				redirectUrl,
				redirectMode,
				callbackUrl,
				mobileNumber: sanitizeMobileNumber(paymentRequest.phone),
				paymentInstrument: {
					type: "PAY_PAGE",
				},
			};

			const payloadBase64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
				"base64",
			);

			const endpoint = "/pg/v1/pay";
			const xVerify = this.generateSignature(
				payloadBase64,
				endpoint,
				saltKey,
				saltIndex,
			);

			const requestConfig: AxiosRequestConfig = {
				baseURL,
				timeout: REQUEST_TIMEOUT_MS,
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json",
					"X-VERIFY": xVerify,
				},
			};

			const response = await this.executeWithRetry(() =>
				this.apiClient.post(
					endpoint,
					{ request: payloadBase64 },
					requestConfig,
				),
			);

			const data = response.data;
			const paymentUrl: string | undefined =
				data?.data?.instrumentResponse?.redirectInfo?.url;

			if (data?.success && data?.code === "PAYMENT_INITIATED" && paymentUrl) {
				logger.info("[PhonePe] Payment order initiated", {
					event: "PHONEPE_ORDER_CREATED",
					user_id: paymentRequest.userId,
					latency_ms: Date.now() - start,
					status: "success",
					merchant_transaction_id: merchantTransactionId,
					environment,
				});
				return {
					success: true,
					orderId: merchantTransactionId,
					merchantTransactionId,
					instrumentResponse: data.data?.instrumentResponse,
					paymentUrl,
					environment,
					message: "Payment initiated successfully",
				};
			}

			logger.warn("[PhonePe] Order initiation rejected by gateway", {
				event: "PHONEPE_ORDER_REJECTED",
				user_id: paymentRequest.userId,
				latency_ms: Date.now() - start,
				status: "failure",
				code: data?.code,
				environment,
			});

			return {
				success: false,
				environment,
				statusCode: response.status,
				errorType: "business",
				message: data?.message || "Failed to initiate payment",
			};
		} catch (error: unknown) {
			const axiosErr = axios.isAxiosError(error) ? (error as AxiosError<Record<string, unknown>>) : null;
			const statusCode = axiosErr?.response?.status;
			const responseData = axiosErr?.response?.data;
			const errorMessage =
				(typeof responseData?.message === "string" && responseData.message) ||
				(error instanceof Error ? error.message : "Payment initiation failed");

			const isGatewayOrAuthOutage =
				statusCode === undefined ||
				statusCode === 401 ||
				statusCode === 403 ||
				statusCode === 429 ||
				statusCode >= 500;

			logger.error("[PhonePe] Order creation failed", {
				event: "PHONEPE_ORDER_CREATE_ERROR",
				user_id: paymentRequest.userId,
				latency_ms: Date.now() - start,
				status: "error",
				http_status: statusCode,
				code: responseData?.code,
				environment,
				error_message: errorMessage,
			});

			return {
				success: false,
				environment,
				statusCode,
				errorType: isGatewayOrAuthOutage ? "network" : "business",
				message: errorMessage,
			};
		}
	}

	/**
	 * Check payment status (`GET /pg/v1/status/{merchantId}/{merchantTransactionId}`).
	 *
	 * Purpose: Query PhonePe's authoritative status endpoint for reconciliation or post-redirect verification.
	 * Inputs: `merchantTransactionId` string.
	 * Outputs: `PhonePeOrderStatus` if found/valid, or `null` on failure.
	 * Edge cases:
	 *  - Sends both mandatory `X-VERIFY` and `X-MERCHANT-ID` headers.
	 *  - Retries transient 5xx/network errors up to 3 times.
	 *  - Fails fast if credentials or transaction ID are missing.
	 */
	async checkOrderStatus(
		merchantTransactionId: string,
	): Promise<PhonePeOrderStatus | null> {
		const start = Date.now();
		const merchantId = getPhonePeMerchantId();
		const saltKey = getPhonePeSaltKey();
		const saltIndex = getPhonePeSaltIndex();
		const environment = getPhonePeEnvironment(merchantId);
		const baseURL = getPhonePeBaseUrl(environment);

		const cleanTxnId = (merchantTransactionId || "").trim();
		if (!merchantId || !saltKey || !cleanTxnId) {
			logger.warn("[PhonePe] Status check skipped — missing credentials or transaction ID", {
				event: "PHONEPE_STATUS_CHECK_INVALID",
				user_id: "system",
				latency_ms: Date.now() - start,
				status: "error",
			});
			return null;
		}

		try {
			const endpoint = `/pg/v1/status/${encodeURIComponent(merchantId)}/${encodeURIComponent(cleanTxnId)}`;
			const xVerify = this.generateSignature("", endpoint, saltKey, saltIndex);

			const requestConfig: AxiosRequestConfig = {
				baseURL,
				timeout: REQUEST_TIMEOUT_MS,
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json",
					"X-VERIFY": xVerify,
					"X-MERCHANT-ID": merchantId,
				},
			};

			const response = await this.executeWithRetry(() =>
				this.apiClient.get(endpoint, requestConfig),
			);

			const data = response.data;

			if (data?.success && data?.data) {
				const amountPaise = Number(data.data.amount || 0);
				logger.info("[PhonePe] Order status checked", {
					event: "PHONEPE_STATUS_CHECKED",
					user_id: "system",
					latency_ms: Date.now() - start,
					status: "success",
					merchant_transaction_id: cleanTxnId,
					payment_state: data.data.state,
					environment,
				});
				return {
					merchantId: data.data.merchantId,
					merchantTransactionId: data.data.merchantTransactionId,
					transactionId: data.data.transactionId,
					amount: amountPaise,
					amountInRupees: Number((amountPaise / 100).toFixed(2)),
					state: data.data.state,
					responseCode: data.data.responseCode,
					paymentInstrument: data.data.paymentInstrument,
				};
			}

			logger.warn("[PhonePe] Status check returned unsuccessful response", {
				event: "PHONEPE_STATUS_CHECK_EMPTY",
				user_id: "system",
				latency_ms: Date.now() - start,
				status: "warning",
				merchant_transaction_id: cleanTxnId,
				code: data?.code,
			});
			return null;
		} catch (error: unknown) {
			const axiosErr = axios.isAxiosError(error) ? (error as AxiosError<Record<string, unknown>>) : null;
			logger.error("[PhonePe] Status check failed", {
				event: "PHONEPE_STATUS_CHECK_ERROR",
				user_id: "system",
				latency_ms: Date.now() - start,
				status: "error",
				merchant_transaction_id: cleanTxnId,
				http_status: axiosErr?.response?.status,
				error_message:
					(typeof axiosErr?.response?.data?.message === "string" &&
						axiosErr.response.data.message) ||
					(error instanceof Error ? error.message : "Status check failed"),
			});
			return null;
		}
	}

	/**
	 * Verify PhonePe S2S callback / webhook `X-VERIFY` signature.
	 *
	 * Purpose: Authenticate incoming PhonePe callbacks using timing-safe SHA256 verification.
	 *          Per PhonePe PG v1 spec, S2S callback checksum is:
	 *          `SHA256(base64Response + saltKey) + "###" + saltIndex` (NO endpoint path).
	 * Inputs: `base64Response` (from `req.body.response`) and `receivedSignature` (from `X-VERIFY` header or `checksum`).
	 * Outputs: `true` if signature matches; `false` otherwise.
	 * Edge cases:
	 *  - Fails closed if `PHONEPE_SALT_KEY` is unset or inputs are empty/non-string.
	 *  - Uses `crypto.timingSafeEqual` to prevent timing-oracle attacks (SEBI CSCRF).
	 */
	verifyCallback(base64Response: string, receivedSignature: string): boolean {
		try {
			const saltKey = getPhonePeSaltKey();
			const saltIndex = getPhonePeSaltIndex();

			if (!saltKey) {
				logger.error(
					"[PhonePe] PHONEPE_SALT_KEY is not set — cannot verify callback signature",
					{
						event: "PHONEPE_CALLBACK_NO_SALT_KEY",
						user_id: "system",
						latency_ms: 0,
						status: "error",
					},
				);
				return false;
			}

			if (
				typeof base64Response !== "string" ||
				!base64Response.trim() ||
				typeof receivedSignature !== "string" ||
				!receivedSignature.trim()
			) {
				return false;
			}

			// Official PhonePe PG v1 S2S callback signature: SHA256(base64Response + saltKey) + "###" + saltIndex
			const expectedSignature = this.generateSignature(
				base64Response,
				"",
				saltKey,
				saltIndex,
			);

			const expectedBuf = Buffer.from(expectedSignature, "utf8");
			const receivedBuf = Buffer.from(receivedSignature.trim(), "utf8");
			if (expectedBuf.length !== receivedBuf.length) {
				return false;
			}
			return crypto.timingSafeEqual(expectedBuf, receivedBuf);
		} catch (error) {
			logger.error("[PhonePe] Callback signature verification threw error", {
				event: "PHONEPE_CALLBACK_VERIFY_ERROR",
				user_id: "system",
				latency_ms: 0,
				status: "error",
				error_message: error instanceof Error ? error.message : String(error),
			});
			return false;
		}
	}

	/**
	 * Decode a base64-encoded PhonePe callback response payload.
	 *
	 * Purpose: Safely decode and parse the JSON payload inside `req.body.response`.
	 * Inputs: `base64Response` string.
	 * Outputs: Parsed `PhonePeCallbackPayload` object, or `null` if invalid/malformed.
	 * Edge cases: Rejects empty strings, invalid base64, and non-object JSON values.
	 */
	decodeCallbackResponse(base64Response: string): PhonePeCallbackPayload | null {
		try {
			if (typeof base64Response !== "string" || !base64Response.trim()) {
				return null;
			}
			const jsonString = Buffer.from(base64Response, "base64").toString(
				"utf-8",
			);
			const parsed = JSON.parse(jsonString);
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
				return null;
			}
			return parsed as PhonePeCallbackPayload;
		} catch (error) {
			logger.error("[PhonePe] Failed to decode callback response", {
				event: "PHONEPE_CALLBACK_DECODE_ERROR",
				user_id: "system",
				latency_ms: 0,
				status: "error",
				error_message: error instanceof Error ? error.message : String(error),
			});
			return null;
		}
	}
}

// Export singleton instance
export const phonePeService = new PhonePeService();
