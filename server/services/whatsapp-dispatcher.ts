/**
 * WhatsApp Dispatcher — Meta Cloud API → IRIS KFintech → Twilio Fallback
 *
 * Purpose : Single entry point for all non-OTP WhatsApp messages across FintekPro.
 *           Follows configurable provider order (`WHATSAPP_PROVIDER_ORDER`, default
 *           `meta,iris,twilio`). On any provider failure (or when unconfigured),
 *           automatically falls back to the next configured provider.
 *
 * Usage:
 *   import { whatsappDispatcher } from './whatsapp-dispatcher';
 *   const result = await whatsappDispatcher.send({ mobile, message, category });
 */

import { irisKfintechService } from "./iris-kfintech-service";
import { twilioWhatsAppService } from "./twilio-whatsapp-service";
import {
	metaWhatsAppService,
	maskPhoneNumber,
} from "./meta-whatsapp-service";
import { logger } from "../logger";

// ─── Types ────────────────────────────────────────────────────────────────────

export type WhatsAppProvider = "meta" | "iris" | "twilio";

export interface WhatsAppDispatchOptions {
	/** Recipient phone number. E.164 (e.g. +919876543210) or 10-digit Indian mobile. */
	mobile: string;
	/** Plain-text message body. */
	message: string;
	/** Optional media / image URL (Meta Cloud API and Twilio). */
	mediaUrl?: string;
	/** Optional media type when mediaUrl is provided (Meta Cloud API). */
	mediaType?: "image" | "document";
	/**
	 * IRIS notification category (e.g. 'FESTIVAL_GREETING', 'PORTFOLIO_ALERT').
	 * Falls back to 'GENERAL' when omitted.
	 */
	category?: string;
	/** Investor PAN — enriches IRIS investor lookup. Not sent to Meta or Twilio. */
	pan?: string;
	/** Agent/sender display name. Appended as footer in IRIS messages. */
	agentName?: string;
	/** IRIS DLT-registered template ID. */
	templateId?: string;
	/** Twilio template key (e.g. 'kyc_update', 'notification'). */
	templateType?: string;
	/** Meta-approved template name for business-initiated messages. */
	metaTemplateName?: string;
	/** Ordered body parameters for Meta template placeholders ({{1}}, {{2}}, ...). */
	metaTemplateParams?: string[];
	/** Meta template language code (default: META_WHATSAPP_TEMPLATE_LANG or 'en'). */
	metaLanguageCode?: string;
	/** Any additional fields passed through verbatim to the IRIS payload. */
	extra?: Record<string, unknown>;
}

export interface WhatsAppDispatchResult {
	/** Whether the message was delivered by any provider. */
	success: boolean;
	/** Which provider ultimately delivered (or attempted) the message. */
	provider: WhatsAppProvider | "none";
	/** Meta or IRIS message ID on success. */
	messageId?: string;
	/** Twilio message SID on Twilio success. */
	messageSid?: string;
	/** Error string when success===false. */
	error?: string;
	/** Meta error code on Meta failure (useful for audit). */
	metaErrorCode?: string;
	/** IRIS error code on IRIS failure (useful for audit). */
	irisErrorCode?: string;
}

const DEFAULT_PROVIDER_ORDER: WhatsAppProvider[] = ["meta", "iris", "twilio"];

/**
 * Resolves the active WhatsApp provider failover order from env or default.
 *
 * Purpose : Allow ops to switch between `meta,iris,twilio` and `iris,meta,twilio` via env.
 * Inputs  : envValue - Optional comma-separated provider list
 * Outputs : Deduplicated array of valid WhatsAppProvider values
 * Edge cases: Falls back to `["meta", "iris", "twilio"]` if env is empty or invalid.
 */
export function resolveProviderOrder(
	envValue: string | undefined = process.env.WHATSAPP_PROVIDER_ORDER,
): WhatsAppProvider[] {
	if (!envValue?.trim()) return [...DEFAULT_PROVIDER_ORDER];
	const valid = new Set<WhatsAppProvider>(["meta", "iris", "twilio"]);
	const parsed = envValue
		.split(",")
		.map((p) => p.trim().toLowerCase() as WhatsAppProvider)
		.filter((p) => valid.has(p));
	const deduped = Array.from(new Set(parsed));
	return deduped.length > 0 ? deduped : [...DEFAULT_PROVIDER_ORDER];
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

class WhatsAppDispatcher {
	/**
	 * Whether at least one WhatsApp provider (Meta, IRIS, or Twilio) is configured.
	 *
	 * Purpose : Expose aggregate readiness without performing external network calls.
	 * Inputs  : None
	 * Outputs : boolean
	 * Edge cases: Returns false only if all three providers are unconfigured.
	 */
	get isAnyProviderConfigured(): boolean {
		const isTwilioConfigured = Boolean(
			(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
				process.env.REPLIT_CONNECTORS_HOSTNAME,
		);
		return (
			metaWhatsAppService.isConfigured ||
			irisKfintechService.isConfigured ||
			isTwilioConfigured
		);
	}

	/**
	 * Send a WhatsApp message using the configured provider failover chain.
	 *
	 * Purpose : Universal send method with automatic failover across Meta Cloud API,
	 *           IRIS KFintech, and Twilio.
	 * Inputs  : WhatsAppDispatchOptions (mobile + message required; rest optional)
	 * Outputs : WhatsAppDispatchResult (success, provider, messageId/messageSid)
	 * Edge cases:
	 *   - Unconfigured provider     → skipped automatically
	 *   - Provider failure / error  → logged with masked phone & falls through to next provider
	 *   - All providers fail        → provider:'none', success:false with last error details
	 */
	async send(opts: WhatsAppDispatchOptions): Promise<WhatsAppDispatchResult> {
		const maskedMobile = maskPhoneNumber(opts.mobile);
		const t0 = Date.now();
		const order = resolveProviderOrder();

		let lastError = "No WhatsApp provider configured or available";
		let metaErrorCode: string | undefined;
		let irisErrorCode: string | undefined;

		for (const provider of order) {
			if (provider === "meta") {
				if (!metaWhatsAppService.isConfigured) continue;
				const metaResult = await metaWhatsAppService.sendMessage({
					mobile: opts.mobile,
					message: opts.message,
					mediaUrl: opts.mediaUrl,
					mediaType: opts.mediaType,
					templateName: opts.metaTemplateName,
					templateParams: opts.metaTemplateParams,
					languageCode: opts.metaLanguageCode,
				});

				if (metaResult.success) {
					logger.info("[WhatsAppDispatcher] Delivered via Meta Cloud API", {
						event: "WA_DISPATCH_SUCCESS",
						provider: "meta",
						mobile: maskedMobile,
						category: opts.category ?? "GENERAL",
						messageId: metaResult.messageId,
						latency_ms: Date.now() - t0,
						status: "success",
					});
					return {
						success: true,
						provider: "meta",
						messageId: metaResult.messageId,
					};
				}

				metaErrorCode = metaResult.errorCode;
				lastError = metaResult.error ?? "Meta Cloud API delivery failed";
				logger.warn(
					"[WhatsAppDispatcher] Meta Cloud API failed, trying next provider",
					{
						event: "WA_DISPATCH_META_FAIL",
						mobile: maskedMobile,
						metaErrorCode,
						retryable: metaResult.retryable,
						latency_ms: Date.now() - t0,
						status: "fallback",
					},
				);
				continue;
			}

			if (provider === "iris") {
				if (!irisKfintechService.isConfigured) continue;
				const irisResult = await irisKfintechService.sendWhatsAppMessage({
					mobile: opts.mobile,
					message: opts.message,
					category: opts.category,
					pan: opts.pan,
					agentName: opts.agentName,
					templateId: opts.templateId,
					extra: opts.extra,
				});

				if (irisResult.success) {
					logger.info("[WhatsAppDispatcher] Delivered via IRIS", {
						event: "WA_DISPATCH_SUCCESS",
						provider: "iris",
						mobile: maskedMobile,
						category: opts.category ?? "GENERAL",
						messageId: irisResult.messageId,
						latency_ms: Date.now() - t0,
						status: "success",
					});
					return {
						success: true,
						provider: "iris",
						messageId: irisResult.messageId,
					};
				}

				irisErrorCode = irisResult.errorCode;
				lastError = irisErrorCode
					? `IRIS delivery failed (${irisErrorCode})`
					: "IRIS delivery failed";
				logger.warn("[WhatsAppDispatcher] IRIS failed, trying next provider", {
					event: "WA_DISPATCH_IRIS_FAIL",
					mobile: maskedMobile,
					irisErrorCode,
					retryable: irisResult.retryable,
					latency_ms: Date.now() - t0,
					status: "fallback",
				});
				continue;
			}

			if (provider === "twilio") {
				try {
					const twilioResult = await twilioWhatsAppService.sendMessage(
						opts.mobile,
						opts.message,
						opts.mediaUrl,
						opts.templateType,
					);

					if (twilioResult.success) {
						logger.info("[WhatsAppDispatcher] Delivered via Twilio", {
							event: "WA_DISPATCH_SUCCESS",
							provider: "twilio",
							mobile: maskedMobile,
							messageSid: twilioResult.messageSid,
							latency_ms: Date.now() - t0,
							status: "success",
						});
						return {
							success: true,
							provider: "twilio",
							messageSid: twilioResult.messageSid,
						};
					}

					lastError = twilioResult.error ?? "Twilio delivery failed";
					logger.warn(
						"[WhatsAppDispatcher] Twilio failed, trying next provider",
						{
							event: "WA_DISPATCH_TWILIO_FAIL",
							mobile: maskedMobile,
							error: lastError,
							latency_ms: Date.now() - t0,
							status: "fallback",
						},
					);
				} catch (err: unknown) {
					lastError =
						err instanceof Error
							? err.message
							: "Unknown Twilio WhatsApp delivery error";
					logger.error("[WhatsAppDispatcher] Twilio threw exception", {
						event: "WA_DISPATCH_TWILIO_EXCEPTION",
						mobile: maskedMobile,
						error: lastError,
						latency_ms: Date.now() - t0,
						status: "error",
					});
				}
			}
		}

		logger.error("[WhatsAppDispatcher] All WhatsApp providers failed", {
			event: "WA_DISPATCH_ALL_FAILED",
			mobile: maskedMobile,
			order,
			metaErrorCode,
			irisErrorCode,
			error: lastError,
			latency_ms: Date.now() - t0,
			status: "error",
		});

		return {
			success: false,
			provider: "none",
			error: lastError,
			metaErrorCode,
			irisErrorCode,
		};
	}

	/**
	 * Convenience: send to multiple recipients sequentially.
	 *
	 * Purpose : Batch dispatch with per-provider delivery counts for reporting.
	 * Inputs  : recipients[] each with { mobile, ...opts }
	 * Outputs : { results, metaSent, irisSent, twilioSent, failed }
	 * Edge cases: Empty recipients array returns zero counts without error.
	 */
	async sendBulk(recipients: Array<WhatsAppDispatchOptions>): Promise<{
		results: WhatsAppDispatchResult[];
		metaSent: number;
		irisSent: number;
		twilioSent: number;
		failed: number;
	}> {
		const results: WhatsAppDispatchResult[] = [];
		let metaSent = 0;
		let irisSent = 0;
		let twilioSent = 0;
		let failed = 0;

		for (const recipient of recipients) {
			const r = await this.send(recipient);
			results.push(r);
			if (r.provider === "meta") metaSent++;
			else if (r.provider === "iris") irisSent++;
			else if (r.provider === "twilio") twilioSent++;
			else failed++;
		}

		logger.info("[WhatsAppDispatcher] Bulk send complete", {
			event: "WA_DISPATCH_BULK_DONE",
			total: recipients.length,
			metaSent,
			irisSent,
			twilioSent,
			failed,
			status:
				recipients.length > 0 && failed === recipients.length
					? "error"
					: "success",
		});

		return { results, metaSent, irisSent, twilioSent, failed };
	}
}

export const whatsappDispatcher = new WhatsAppDispatcher();
