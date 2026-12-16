import { logger } from "../logger";
import { maskPhoneNumber } from "./meta-whatsapp-service";

// ─── Types ────────────────────────────────────────────────────────────────────

export type Fast2SmsRoute = "dlt" | "otp" | "q";

export interface Fast2SmsSendOptions {
	/** Recipient Indian mobile number (10-digit, +91, 91, or 0-prefixed). */
	mobile: string;
	/** Plain-text message body (used for quick route) or pipe-delimited variables for DLT route. */
	message: string;
	/** Optional TRAI DLT 19-digit template ID (enables DLT route). */
	dltTemplateId?: string;
	/** Optional ordered DLT template variable values (joined with `|`). */
	variablesValues?: string[];
	/** Optional 6-character TRAI DLT sender ID (defaults to FAST2SMS_DLT_SENDER_ID). */
	senderId?: string;
	/** Optional explicit route override (`dlt`, `otp`, or `q`). */
	route?: Fast2SmsRoute;
}

export interface Fast2SmsSendResult {
	success: boolean;
	requestId?: string;
	route?: Fast2SmsRoute;
	error?: string;
	errorCode?: string;
	retryable?: boolean;
}

interface Fast2SmsApiResponse {
	return?: boolean;
	request_id?: string;
	message?: string[] | string;
	status_code?: number;
}

// ─── Constants & Helpers ──────────────────────────────────────────────────────

const FAST2SMS_API_URL = "https://www.fast2sms.com/dev/bulkV2";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRY_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 300;

/**
 * Extracts a 10-digit Indian mobile number for Fast2SMS.
 *
 * Purpose : Normalize `+91`, `91`, or `0`-prefixed Indian numbers; reject non-Indian numbers
 *           so callers can route international SMS to Twilio fallback.
 * Inputs  : raw - Raw mobile phone string
 * Outputs : 10-digit Indian mobile string starting with 6-9, or null if non-Indian/invalid
 * Edge cases: Strips spaces, dashes, parentheses, and `sms:` prefixes.
 */
export function normalizeIndianMobileForFast2Sms(raw: string): string | null {
	let digits = raw.replace(/^sms:/i, "").replace(/\D/g, "");
	if (digits.startsWith("0091") && digits.length === 14) {
		digits = digits.slice(4);
	} else if (digits.startsWith("91") && digits.length === 12) {
		digits = digits.slice(2);
	} else if (digits.startsWith("0") && digits.length === 11) {
		digits = digits.slice(1);
	}
	if (/^[6-9]\d{9}$/.test(digits)) {
		return digits;
	}
	return null;
}

function isRetryableHttpStatus(status: number): boolean {
	return status === 429 || (status >= 500 && status <= 599);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Service ──────────────────────────────────────────────────────────────────

class Fast2SmsService {
	private get apiKey(): string | undefined {
		return process.env.FAST2SMS_API_KEY?.trim() || undefined;
	}

	private get defaultSenderId(): string | undefined {
		return process.env.FAST2SMS_DLT_SENDER_ID?.trim() || undefined;
	}

	private get dltEntityId(): string | undefined {
		return process.env.FAST2SMS_DLT_ENTITY_ID?.trim() || undefined;
	}

	/**
	 * Whether Fast2SMS API key is configured in environment.
	 *
	 * Purpose : Allow sms-service dispatcher to detect readiness without network calls.
	 * Inputs  : None
	 * Outputs : boolean
	 * Edge cases: Returns false if FAST2SMS_API_KEY is missing or blank.
	 */
	get isConfigured(): boolean {
		return Boolean(this.apiKey);
	}

	/**
	 * Builds the Fast2SMS Bulk V2 JSON payload for DLT, OTP, or Quick routes.
	 *
	 * Purpose : Deterministically construct Fast2SMS API payloads with TRAI DLT compliance.
	 * Inputs  : opts - Fast2SmsSendOptions; mobile10 - Normalized 10-digit Indian number
	 * Outputs : { route, payload }
	 * Edge cases:
	 *   - Prefers `dlt` route whenever a `dltTemplateId` and `senderId` are available
	 *   - Uses `otp` route when explicitly requested
	 *   - Falls back to `q` (quick transactional) when no DLT template is provided
	 */
	buildPayload(
		opts: Fast2SmsSendOptions,
		mobile10: string,
	): { route: Fast2SmsRoute; payload: Record<string, string | number> } {
		const senderId = opts.senderId?.trim() || this.defaultSenderId;
		const resolvedRoute: Fast2SmsRoute =
			opts.route ||
			(opts.dltTemplateId && senderId ? "dlt" : "q");

		if (resolvedRoute === "dlt") {
			const vars =
				opts.variablesValues && opts.variablesValues.length > 0
					? opts.variablesValues.join("|")
					: opts.message;
			const payload: Record<string, string | number> = {
				route: "dlt",
				sender_id: senderId || "FNTKPR",
				message: opts.dltTemplateId || "",
				variables_values: vars,
				flash: 0,
				numbers: mobile10,
			};
			if (this.dltEntityId) {
				payload.entity_id = this.dltEntityId;
			}
			return { route: "dlt", payload };
		}

		if (resolvedRoute === "otp") {
			const otpVal =
				opts.variablesValues && opts.variablesValues.length > 0
					? opts.variablesValues[0]
					: opts.message;
			return {
				route: "otp",
				payload: {
					route: "otp",
					variables_values: otpVal,
					flash: 0,
					numbers: mobile10,
				},
			};
		}

		return {
			route: "q",
			payload: {
				route: "q",
				message: opts.message,
				language: "english",
				flash: 0,
				numbers: mobile10,
			},
		};
	}

	/**
	 * Sends an SMS via Fast2SMS Bulk V2 API with retry & exponential backoff.
	 *
	 * Purpose : Cost-effective (~₹0.11–0.15/SMS) TRAI DLT-compliant Indian SMS delivery.
	 * Inputs  : opts - Fast2SmsSendOptions
	 * Outputs : Fast2SmsSendResult
	 * Edge cases:
	 *   - Unconfigured API key → returns { success: false, errorCode: "FAST2SMS_NOT_CONFIGURED", retryable: false }
	 *   - Non-Indian number → returns { success: false, errorCode: "NON_INDIAN_NUMBER", retryable: false }
	 *   - 429 / 5xx / timeout → retries up to 3 times with exponential backoff
	 *   - 4xx (non-429) → fails fast without retrying
	 */
	async sendSMS(opts: Fast2SmsSendOptions): Promise<Fast2SmsSendResult> {
		const t0 = Date.now();
		if (!this.isConfigured) {
			return {
				success: false,
				error: "Fast2SMS is not configured",
				errorCode: "FAST2SMS_NOT_CONFIGURED",
				retryable: false,
			};
		}

		const mobile10 = normalizeIndianMobileForFast2Sms(opts.mobile);
		const masked = maskPhoneNumber(opts.mobile);
		if (!mobile10) {
			return {
				success: false,
				error: "Fast2SMS supports Indian (+91) 10-digit mobile numbers only",
				errorCode: "NON_INDIAN_NUMBER",
				retryable: false,
			};
		}

		const { route, payload } = this.buildPayload(opts, mobile10);
		if (route === "dlt" && !payload.message) {
			return {
				success: false,
				error: "DLT template ID is required for Fast2SMS DLT route",
				errorCode: "FAST2SMS_MISSING_DLT_TEMPLATE",
				retryable: false,
			};
		}

		let lastError = "Fast2SMS delivery failed";
		let lastErrorCode = "FAST2SMS_SEND_FAILED";
		let lastRetryable = false;

		for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

			try {
				const response = await fetch(FAST2SMS_API_URL, {
					method: "POST",
					headers: {
						authorization: this.apiKey!,
						"Content-Type": "application/json",
					},
					body: JSON.stringify(payload),
					signal: controller.signal,
				});
				clearTimeout(timeout);

				const rawText = await response.text();
				let parsed: Fast2SmsApiResponse = {};
				if (rawText) {
					try {
						parsed = JSON.parse(rawText) as Fast2SmsApiResponse;
					} catch {
						// Non-JSON error body handled below
					}
				}

				if (response.ok && parsed.return === true) {
					logger.info("[Fast2SMS] SMS delivered", {
						event: "FAST2SMS_SENT",
						mobile: masked,
						route,
						requestId: parsed.request_id,
						attempt,
						latency_ms: Date.now() - t0,
						status: "success",
					});
					return {
						success: true,
						requestId: parsed.request_id,
						route,
					};
				}

				const retryable = isRetryableHttpStatus(response.status);
				const apiMsg = Array.isArray(parsed.message)
					? parsed.message.join("; ")
					: parsed.message;
				lastError = apiMsg || `Fast2SMS HTTP ${response.status}`;
				lastErrorCode = parsed.status_code
					? `FAST2SMS_${parsed.status_code}`
					: `FAST2SMS_HTTP_${response.status}`;
				lastRetryable = retryable;

				logger.warn("[Fast2SMS] API returned error", {
					event: "FAST2SMS_API_ERROR",
					mobile: masked,
					route,
					httpStatus: response.status,
					error_code: lastErrorCode,
					retryable,
					attempt,
					latency_ms: Date.now() - t0,
					status: "error",
				});

				if (!retryable || attempt === MAX_RETRY_ATTEMPTS) {
					break;
				}
			} catch (err: unknown) {
				clearTimeout(timeout);
				const isAbort = err instanceof Error && err.name === "AbortError";
				lastError = isAbort
					? "Fast2SMS API timeout"
					: err instanceof Error
						? err.message
						: String(err);
				lastErrorCode = isAbort
					? "FAST2SMS_TIMEOUT"
					: "FAST2SMS_NETWORK_ERROR";
				lastRetryable = true;

				logger.warn("[Fast2SMS] Network/timeout error", {
					event: "FAST2SMS_NETWORK_ERROR",
					mobile: masked,
					route,
					error_code: lastErrorCode,
					retryable: true,
					attempt,
					latency_ms: Date.now() - t0,
					status: "error",
				});

				if (attempt === MAX_RETRY_ATTEMPTS) {
					break;
				}
			}

			await sleep(BASE_BACKOFF_MS * Math.pow(2, attempt - 1));
		}

		return {
			success: false,
			route,
			error: lastError,
			errorCode: lastErrorCode,
			retryable: lastRetryable,
		};
	}

	/**
	 * Sends a login OTP via Fast2SMS (TRAI DLT template primary, OTP route fallback if enabled).
	 *
	 * Purpose : Deliver login OTPs to Indian mobile numbers without logging plaintext OTPs.
	 * Inputs  : mobile - Indian mobile number; otp - Numeric OTP
	 * Outputs : Fast2SmsSendResult
	 * Edge cases: Never logs the OTP value.
	 */
	async sendOTP(mobile: string, otp: string): Promise<Fast2SmsSendResult> {
		const dltTemplateId = process.env.FAST2SMS_DLT_OTP_TEMPLATE_ID?.trim();
		if (dltTemplateId && this.defaultSenderId) {
			return this.sendSMS({
				mobile,
				message: otp,
				dltTemplateId,
				variablesValues: [otp],
				route: "dlt",
			});
		}

		return this.sendSMS({
			mobile,
			message: otp,
			variablesValues: [otp],
			route: "otp",
		});
	}

	/**
	 * Sends a password reset OTP via Fast2SMS (TRAI DLT template primary, OTP route fallback).
	 *
	 * Purpose : Deliver password reset OTPs to Indian mobile numbers without logging plaintext OTPs.
	 * Inputs  : mobile - Indian mobile number; otp - Numeric OTP
	 * Outputs : Fast2SmsSendResult
	 * Edge cases: Reuses FAST2SMS_DLT_OTP_TEMPLATE_ID if reset-specific template is unset.
	 */
	async sendPasswordResetOTP(
		mobile: string,
		otp: string,
	): Promise<Fast2SmsSendResult> {
		const dltTemplateId =
			process.env.FAST2SMS_DLT_RESET_OTP_TEMPLATE_ID?.trim() ||
			process.env.FAST2SMS_DLT_OTP_TEMPLATE_ID?.trim();
		if (dltTemplateId && this.defaultSenderId) {
			return this.sendSMS({
				mobile,
				message: otp,
				dltTemplateId,
				variablesValues: [otp],
				route: "dlt",
			});
		}

		return this.sendSMS({
			mobile,
			message: otp,
			variablesValues: [otp],
			route: "otp",
		});
	}
}

export const fast2SmsService = new Fast2SmsService();
