import crypto from "crypto";
import { logger } from "../logger";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MetaWhatsAppSendOptions {
	/** Recipient mobile number (10-digit Indian, E.164, or legacy @c.us JID). */
	mobile: string;
	/** Plain-text message body (used for session replies or non-template sends). */
	message: string;
	/** Optional public HTTPS media URL (image or document). */
	mediaUrl?: string;
	/** Optional media type when mediaUrl is provided. Defaults to "image". */
	mediaType?: "image" | "document";
	/** Optional Meta-approved template name for business-initiated messages. */
	templateName?: string;
	/** Language code for template messages (default: META_WHATSAPP_TEMPLATE_LANG or "en"). */
	languageCode?: string;
	/** Ordered body parameter values for template placeholders ({{1}}, {{2}}, ...). */
	templateParams?: string[];
	/**
	 * Optional dynamic URL / Copy-Code button parameter (index 0, sub_type "url").
	 * Required by Meta Cloud API for Authentication templates with a Copy Code button.
	 */
	buttonUrlParam?: string;
	/**
	 * Optional override Phone Number ID for post-100-client multi-number segmentation.
	 * Defaults to `META_WHATSAPP_PHONE_NUMBER_ID` (single consolidated line +91 96868 54321).
	 */
	phoneNumberId?: string;
	/** Optional idempotency / correlation key for structured audit logging. */
	correlationId?: string;
}

export interface MetaWhatsAppSendResult {
	success: boolean;
	messageId?: string;
	error?: string;
	errorCode?: string;
	retryable?: boolean;
}

export interface MetaWebhookVerificationResult {
	valid: boolean;
	reason?: string;
}

export interface MetaWebhookStatusEvent {
	messageId: string;
	status: string;
	recipientId?: string;
	timestamp?: string;
	errors?: Array<{ code?: number; title?: string; message?: string }>;
}

export type MetaInboundIntent = "opt_out" | "engaged_action" | "general_reply";

export interface MetaWebhookInboundMessage {
	messageId: string;
	from: string;
	type: string;
	text?: string;
	timestamp?: string;
	/** Raw quick-reply button payload / interactive button ID when present. */
	buttonPayload?: string;
	/** Original outbound wamid this message replied to (from Meta context.id). */
	contextMessageId?: string;
	/** WhatsApp profile display name from webhook contacts array. */
	profileName?: string;
	/** Deterministic intent classification for routing opt-outs vs lead engagement. */
	intent?: MetaInboundIntent;
	/** True when inbound message matches an explicit marketing opt-out phrase or quick-reply button. */
	isOptOut?: boolean;
}

export interface MetaWebhookProcessResult {
	processedMessages: number;
	processedStatuses: number;
	inboundMessages: MetaWebhookInboundMessage[];
	statuses: MetaWebhookStatusEvent[];
}

interface MetaGraphErrorBody {
	error?: {
		message?: string;
		type?: string;
		code?: number;
		error_subcode?: number;
	};
}

interface MetaGraphSuccessBody {
	messages?: Array<{ id?: string }>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DEFAULT_API_VERSION = "v22.0";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRY_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 300;

/**
 * Normalizes a phone number into Meta Cloud API format (digits only with country code, no "+").
 *
 * Purpose : Convert Indian 10-digit numbers, E.164 numbers, or legacy `@c.us` JIDs into Meta's
 *           expected recipient format.
 * Inputs  : raw - Phone string (e.g. "+91 98765-43210", "9876543210", "919876543210@c.us")
 * Outputs : Digits-only international number (e.g. "919876543210")
 * Edge cases: Strips whatsapp: prefix, @c.us suffix, spaces, dashes, leading zeros.
 */
export function normalizeMetaWhatsAppPhone(raw: string): string {
	const withoutJid = raw.replace(/^whatsapp:/i, "").split("@")[0];
	let digits = withoutJid.replace(/\D/g, "");
	if (digits.startsWith("00")) {
		digits = digits.slice(2);
	} else if (digits.length === 11 && digits.startsWith("0")) {
		digits = `91${digits.slice(1)}`;
	} else if (digits.length === 10) {
		digits = `91${digits}`;
	}
	return digits;
}

/**
 * Masks a phone number for safe structured logging (zero PII leakage).
 *
 * Purpose : Ensure mobile numbers are never logged in full.
 * Inputs  : phone - Raw or normalized phone string
 * Outputs : Masked string retaining only country prefix and last 2 digits (e.g. "91******10")
 * Edge cases: Short strings (< 5 chars) return "****".
 */
export function maskPhoneNumber(phone: string): string {
	const digits = phone.replace(/\D/g, "");
	if (digits.length < 5) return "****";
	return `${digits.slice(0, 2)}${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}`;
}

/**
 * Verifies Meta's `X-Hub-Signature-256` HMAC-SHA256 webhook signature (fail-closed).
 *
 * Purpose : Cryptographically authenticate inbound Meta WhatsApp webhook POST requests.
 * Inputs  : rawBody - Exact raw request body Buffer or UTF-8 string
 *           signatureHeader - Value of `x-hub-signature-256` header (`sha256=<hex>`)
 *           appSecret - Meta App Secret (defaults to process.env.META_WHATSAPP_APP_SECRET)
 * Outputs : { valid, reason? }
 * Edge cases: Fails closed if secret, rawBody, or signatureHeader is missing or malformed.
 */
export function verifyMetaWebhookSignature(
	rawBody: Buffer | string | undefined,
	signatureHeader: string | undefined,
	appSecret: string | undefined = process.env.META_WHATSAPP_APP_SECRET,
): MetaWebhookVerificationResult {
	if (!appSecret) {
		return { valid: false, reason: "META_WHATSAPP_APP_SECRET_NOT_CONFIGURED" };
	}
	if (!rawBody || (Buffer.isBuffer(rawBody) && rawBody.length === 0)) {
		return { valid: false, reason: "MISSING_RAW_BODY" };
	}
	if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
		return { valid: false, reason: "MISSING_OR_MALFORMED_SIGNATURE" };
	}

	const providedHex = signatureHeader.slice("sha256=".length).trim().toLowerCase();
	if (!/^[a-f0-9]{64}$/.test(providedHex)) {
		return { valid: false, reason: "INVALID_SIGNATURE_FORMAT" };
	}

	const bodyBuffer = Buffer.isBuffer(rawBody)
		? rawBody
		: Buffer.from(rawBody, "utf8");
	const expectedHex = crypto
		.createHmac("sha256", appSecret)
		.update(bodyBuffer)
		.digest("hex");

	const providedBuf = Buffer.from(providedHex, "hex");
	const expectedBuf = Buffer.from(expectedHex, "hex");

	if (
		providedBuf.length !== expectedBuf.length ||
		!crypto.timingSafeEqual(providedBuf, expectedBuf)
	) {
		return { valid: false, reason: "SIGNATURE_MISMATCH" };
	}

	return { valid: true };
}

/**
 * Verifies Meta's `GET` webhook subscription handshake challenge (fail-closed).
 *
 * Purpose : Validate `hub.mode`, `hub.verify_token`, and `hub.challenge` during Meta webhook setup.
 * Inputs  : mode, token, challenge from query params; expectedToken (defaults to env)
 * Outputs : { valid, challenge?, reason? }
 * Edge cases: Uses constant-time token comparison; rejects empty or mismatched tokens.
 */
export function verifyMetaWebhookChallenge(
	mode: string | undefined,
	token: string | undefined,
	challenge: string | undefined,
	expectedToken: string | undefined = process.env.META_WHATSAPP_VERIFY_TOKEN,
): { valid: boolean; challenge?: string; reason?: string } {
	if (!expectedToken) {
		return { valid: false, reason: "META_WHATSAPP_VERIFY_TOKEN_NOT_CONFIGURED" };
	}
	if (mode !== "subscribe" || !token || !challenge) {
		return { valid: false, reason: "INVALID_CHALLENGE_PARAMS" };
	}

	const providedBuf = Buffer.from(token, "utf8");
	const expectedBuf = Buffer.from(expectedToken, "utf8");
	if (
		providedBuf.length !== expectedBuf.length ||
		!crypto.timingSafeEqual(providedBuf, expectedBuf)
	) {
		return { valid: false, reason: "VERIFY_TOKEN_MISMATCH" };
	}

	return { valid: true, challenge };
}

/**
 * Classifies an inbound WhatsApp message/quick-reply into opt-out, engaged action, or general reply.
 *
 * Purpose : Deterministically route Meta webhook quick-reply button taps and free-text replies.
 * Inputs  : text - extracted message or button title; buttonPayload - optional raw button payload/ID.
 * Outputs : "opt_out" | "engaged_action" | "general_reply"
 * Edge cases: Checks opt-out first so suppression always takes priority over engagement.
 */
export function classifyInboundWhatsAppIntent(
	text?: string,
	buttonPayload?: string,
): MetaInboundIntent {
	const candidates = [text, buttonPayload]
		.map((v) => (v || "").trim())
		.filter(Boolean);
	for (const c of candidates) {
		if (/^(stop|stop promotions|unsubscribe|opt[- ]?out)$/i.test(c)) {
			return "opt_out";
		}
	}
	for (const c of candidates) {
		if (
			/^(schedule call|book review|need assistance|confirm seat|interested|call me|yes|book consultation)$/i.test(
				c,
			)
		) {
			return "engaged_action";
		}
	}
	return "general_reply";
}

function isRetryableStatus(status: number): boolean {
	return status === 429 || (status >= 500 && status <= 599);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Service ──────────────────────────────────────────────────────────────────

class MetaWhatsAppService {
	private get accessToken(): string | undefined {
		return process.env.META_WHATSAPP_ACCESS_TOKEN?.trim() || undefined;
	}

	private get phoneNumberId(): string | undefined {
		return process.env.META_WHATSAPP_PHONE_NUMBER_ID?.trim() || undefined;
	}

	private get apiVersion(): string {
		return process.env.META_WHATSAPP_API_VERSION?.trim() || DEFAULT_API_VERSION;
	}

	private get defaultLanguage(): string {
		return process.env.META_WHATSAPP_TEMPLATE_LANG?.trim() || "en";
	}

	/**
	 * Configured WhatsApp Business display number (E.164).
	 * Note: Meta Graph API routes sends via `META_WHATSAPP_PHONE_NUMBER_ID`,
	 * while this number identifies the linked India business line (+919686854321).
	 */
	get businessNumber(): string {
		return (
			process.env.META_WHATSAPP_BUSINESS_NUMBER?.trim() ||
			process.env.TWILIO_WHATSAPP_NUMBER?.trim() ||
			"+919686854321"
		);
	}

	/**
	 * Whether Meta WhatsApp Cloud API credentials are present.
	 *
	 * Purpose : Allow dispatchers and health checks to detect readiness without network calls.
	 * Inputs  : None
	 * Outputs : boolean
	 * Edge cases: Returns false if either access token or phone number ID is missing/blank.
	 */
	get isConfigured(): boolean {
		return Boolean(this.accessToken && this.phoneNumberId);
	}

	/**
	 * Builds the Meta Graph API message payload for text, media, or template messages.
	 *
	 * Purpose : Construct strict Graph API v22 payloads deterministically.
	 * Inputs  : opts - MetaWhatsAppSendOptions, to - Normalized recipient phone number
	 * Outputs : Graph API JSON payload object
	 * Edge cases: Prefers template > media > text when multiple fields are supplied.
	 */
	buildPayload(
		opts: MetaWhatsAppSendOptions,
		to: string,
	): Record<string, unknown> {
		if (opts.templateName) {
			const components: Array<Record<string, unknown>> = [];
			if (opts.templateParams && opts.templateParams.length > 0) {
				components.push({
					type: "body",
					parameters: opts.templateParams.map((text) => ({
						type: "text",
						text,
					})),
				});
			}
			if (opts.buttonUrlParam) {
				components.push({
					type: "button",
					sub_type: "url",
					index: "0",
					parameters: [{ type: "text", text: opts.buttonUrlParam }],
				});
			}
			return {
				messaging_product: "whatsapp",
				recipient_type: "individual",
				to,
				type: "template",
				template: {
					name: opts.templateName,
					language: { code: opts.languageCode || this.defaultLanguage },
					...(components.length > 0 ? { components } : {}),
				},
			};
		}

		if (opts.mediaUrl) {
			const mediaType = opts.mediaType || "image";
			return {
				messaging_product: "whatsapp",
				recipient_type: "individual",
				to,
				type: mediaType,
				[mediaType]: {
					link: opts.mediaUrl,
					...(opts.message ? { caption: opts.message } : {}),
				},
			};
		}

		return {
			messaging_product: "whatsapp",
			recipient_type: "individual",
			to,
			type: "text",
			text: {
				preview_url: false,
				body: opts.message,
			},
		};
	}

	/**
	 * Sends a WhatsApp message directly via Meta Cloud API with retry & exponential backoff.
	 *
	 * Purpose : Primary direct WhatsApp transport without BSP markup or Chromium overhead.
	 * Inputs  : opts - MetaWhatsAppSendOptions
	 * Outputs : MetaWhatsAppSendResult
	 * Edge cases:
	 *   - Unconfigured env → returns { success: false, errorCode: "META_WA_NOT_CONFIGURED", retryable: false }
	 *   - Invalid phone → returns { success: false, errorCode: "INVALID_PHONE_NUMBER", retryable: false }
	 *   - 429 / 5xx / timeout → retries up to 3 times with exponential backoff
	 *   - 4xx (non-429) → fails fast without retrying
	 */
	async sendMessage(
		opts: MetaWhatsAppSendOptions,
	): Promise<MetaWhatsAppSendResult> {
		const t0 = Date.now();
		const activePhoneId = opts.phoneNumberId?.trim() || this.phoneNumberId;
		if (!this.accessToken || !activePhoneId) {
			return {
				success: false,
				error: "Meta WhatsApp Cloud API is not configured",
				errorCode: "META_WA_NOT_CONFIGURED",
				retryable: false,
			};
		}

		const to = normalizeMetaWhatsAppPhone(opts.mobile);
		const masked = maskPhoneNumber(to);
		if (to.length < 10 || to.length > 15) {
			return {
				success: false,
				error: "Invalid recipient phone number",
				errorCode: "INVALID_PHONE_NUMBER",
				retryable: false,
			};
		}

		const url = `https://graph.facebook.com/${this.apiVersion}/${activePhoneId}/messages`;
		const payload = this.buildPayload(opts, to);

		let lastError = "Meta WhatsApp API request failed";
		let lastErrorCode = "META_WA_SEND_FAILED";
		let lastRetryable = false;

		for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

			try {
				const response = await fetch(url, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${this.accessToken}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify(payload),
					signal: controller.signal,
				});
				clearTimeout(timeout);

				const rawText = await response.text();
				let parsed: MetaGraphSuccessBody & MetaGraphErrorBody = {};
				if (rawText) {
					try {
						parsed = JSON.parse(rawText) as MetaGraphSuccessBody &
							MetaGraphErrorBody;
					} catch {
						// Non-JSON response body handled below
					}
				}

				if (response.ok) {
					const messageId = parsed.messages?.[0]?.id;
					logger.info("[MetaWhatsApp] Message delivered", {
						event: "META_WA_SENT",
						mobile: masked,
						messageId,
						templateName: opts.templateName,
						attempt,
						latency_ms: Date.now() - t0,
						status: "success",
					});
					return {
						success: true,
						messageId,
					};
				}

				const retryable = isRetryableStatus(response.status);
				lastError =
					parsed.error?.message || `Meta Graph API HTTP ${response.status}`;
				lastErrorCode = parsed.error?.code
					? `META_GRAPH_${parsed.error.code}`
					: `META_HTTP_${response.status}`;
				lastRetryable = retryable;

				logger.warn("[MetaWhatsApp] Graph API returned error", {
					event: "META_WA_API_ERROR",
					mobile: masked,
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
				const message = err instanceof Error ? err.message : String(err);
				const isAbort = err instanceof Error && err.name === "AbortError";
				lastError = isAbort ? "Meta WhatsApp API timeout" : message;
				lastErrorCode = isAbort ? "META_WA_TIMEOUT" : "META_WA_NETWORK_ERROR";
				lastRetryable = true;

				logger.warn("[MetaWhatsApp] Network/timeout error", {
					event: "META_WA_NETWORK_ERROR",
					mobile: masked,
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
			error: lastError,
			errorCode: lastErrorCode,
			retryable: lastRetryable,
		};
	}

	/**
	 * Sends a login or verification OTP via Meta WhatsApp Cloud API.
	 *
	 * Purpose : Deliver authentication OTPs using an approved Meta authentication template
	 *           (`META_WHATSAPP_OTP_TEMPLATE`) when configured, or session text fallback.
	 * Inputs  : mobile - Recipient phone number; otp - Numeric OTP code
	 * Outputs : MetaWhatsAppSendResult
	 * Edge cases: Never logs the OTP value in plaintext.
	 */
	async sendLoginOTP(
		mobile: string,
		otp: string,
	): Promise<MetaWhatsAppSendResult> {
		const otpTemplate = process.env.META_WHATSAPP_OTP_TEMPLATE?.trim();
		if (otpTemplate) {
			const includeCopyButton =
				process.env.META_WHATSAPP_OTP_COPY_BUTTON?.trim().toLowerCase() !==
				"false";
			return this.sendMessage({
				mobile,
				message: "",
				templateName: otpTemplate,
				templateParams: [otp],
				...(includeCopyButton ? { buttonUrlParam: otp } : {}),
			});
		}

		return this.sendMessage({
			mobile,
			message:
				`🔐 *FintekPro Login Verification*\n\n` +
				`Your login OTP is: *${otp}*\n\n` +
				`This code is valid for 5 minutes.\n` +
				`⚠️ Do not share this code with anyone.`,
		});
	}

	/**
	 * Sends a password reset OTP via Meta WhatsApp Cloud API.
	 *
	 * Purpose : Deliver password reset OTPs using an approved Meta authentication template
	 *           (`META_WHATSAPP_RESET_OTP_TEMPLATE` or `META_WHATSAPP_OTP_TEMPLATE`) with
	 *           Copy Code button support, or session text fallback when unconfigured.
	 * Inputs  : mobile - Recipient phone number; otp - Numeric OTP code
	 * Outputs : MetaWhatsAppSendResult
	 * Edge cases: Never logs the OTP value in plaintext.
	 */
	async sendPasswordResetOTP(
		mobile: string,
		otp: string,
	): Promise<MetaWhatsAppSendResult> {
		const resetTemplate =
			process.env.META_WHATSAPP_RESET_OTP_TEMPLATE?.trim() ||
			process.env.META_WHATSAPP_OTP_TEMPLATE?.trim();
		if (resetTemplate) {
			const includeCopyButton =
				process.env.META_WHATSAPP_OTP_COPY_BUTTON?.trim().toLowerCase() !==
				"false";
			return this.sendMessage({
				mobile,
				message: "",
				templateName: resetTemplate,
				templateParams: [otp],
				...(includeCopyButton ? { buttonUrlParam: otp } : {}),
			});
		}

		return this.sendMessage({
			mobile,
			message:
				`🔐 *FintekPro Password Reset*\n\n` +
				`Your password reset OTP is: *${otp}*\n\n` +
				`This code is valid for 5 minutes.\n\n` +
				`⚠️ If you didn't request this, please contact support immediately.`,
		});
	}

	/**
	 * Parses and logs inbound Meta WhatsApp webhook events (delivery statuses & inbound messages).
	 *
	 * Purpose : Extract structured delivery receipts and customer messages from Meta webhook payloads.
	 * Inputs  : payload - Parsed JSON body from Meta webhook POST
	 * Outputs : MetaWebhookProcessResult
	 * Edge cases: Ignores non-whatsapp objects or malformed entries without throwing.
	 */
	handleWebhookPayload(payload: unknown): MetaWebhookProcessResult {
		const t0 = Date.now();
		const inboundMessages: MetaWebhookInboundMessage[] = [];
		const statuses: MetaWebhookStatusEvent[] = [];

		if (!payload || typeof payload !== "object") {
			return {
				processedMessages: 0,
				processedStatuses: 0,
				inboundMessages,
				statuses,
			};
		}

		const root = payload as {
			object?: string;
			entry?: Array<{
				changes?: Array<{
					field?: string;
					value?: {
						contacts?: Array<{
							wa_id?: string;
							profile?: { name?: string };
						}>;
						messages?: Array<{
							id?: string;
							from?: string;
							type?: string;
							timestamp?: string;
							context?: { id?: string; from?: string };
							text?: { body?: string };
							button?: { text?: string; payload?: string };
							interactive?: {
								button_reply?: { id?: string; title?: string };
							};
						}>;
						statuses?: Array<{
							id?: string;
							status?: string;
							recipient_id?: string;
							timestamp?: string;
							errors?: Array<{
								code?: number;
								title?: string;
								message?: string;
							}>;
						}>;
					};
				}>;
			}>;
		};

		if (root.object !== "whatsapp_business_account" || !Array.isArray(root.entry)) {
			return {
				processedMessages: 0,
				processedStatuses: 0,
				inboundMessages,
				statuses,
			};
		}

		for (const entry of root.entry) {
			if (!Array.isArray(entry.changes)) continue;
			for (const change of entry.changes) {
				const value = change.value;
				if (!value) continue;

				if (Array.isArray(value.statuses)) {
					for (const st of value.statuses) {
						if (!st.id || !st.status) continue;
						const event: MetaWebhookStatusEvent = {
							messageId: st.id,
							status: st.status,
							recipientId: st.recipient_id,
							timestamp: st.timestamp,
							errors: st.errors,
						};
						statuses.push(event);
						logger.info("[MetaWhatsApp] Delivery status update", {
							event: "META_WA_STATUS_WEBHOOK",
							messageId: st.id,
							deliveryStatus: st.status,
							recipient: st.recipient_id
								? maskPhoneNumber(st.recipient_id)
								: undefined,
							errorCount: st.errors?.length ?? 0,
							latency_ms: Date.now() - t0,
							status: st.status === "failed" ? "error" : "success",
						});
					}
				}

				if (Array.isArray(value.messages)) {
					const contactProfileMap = new Map<string, string>();
					if (Array.isArray(value.contacts)) {
						for (const ct of value.contacts) {
							if (ct.wa_id && ct.profile?.name) {
								contactProfileMap.set(ct.wa_id, ct.profile.name);
							}
						}
					}
					for (const msg of value.messages) {
						if (!msg.id || !msg.from) continue;
						const extractedText =
							msg.text?.body ||
							msg.button?.text ||
							msg.interactive?.button_reply?.title;
						const buttonPayload =
							msg.button?.payload || msg.interactive?.button_reply?.id;
						const intent = classifyInboundWhatsAppIntent(
							extractedText,
							buttonPayload,
						);
						const isOptOut = intent === "opt_out";
						const profileName =
							contactProfileMap.get(msg.from) ||
							value.contacts?.[0]?.profile?.name;
						const inbound: MetaWebhookInboundMessage = {
							messageId: msg.id,
							from: msg.from,
							type: msg.type || "unknown",
							text: extractedText,
							timestamp: msg.timestamp,
							buttonPayload,
							contextMessageId: msg.context?.id,
							profileName,
							intent,
							isOptOut,
						};
						inboundMessages.push(inbound);
						logger.info("[MetaWhatsApp] Inbound message received", {
							event: "META_WA_INBOUND_WEBHOOK",
							messageId: msg.id,
							from: maskPhoneNumber(msg.from),
							messageType: inbound.type,
							intent,
							isOptOut,
							latency_ms: Date.now() - t0,
							status: "success",
						});
					}
				}
			}
		}

		return {
			processedMessages: inboundMessages.length,
			processedStatuses: statuses.length,
			inboundMessages,
			statuses,
		};
	}
}

export const metaWhatsAppService = new MetaWhatsAppService();
