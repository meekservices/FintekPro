// @ts-nocheck
/* eslint-disable no-console */
import twilio from "twilio";
import { getTwilioClient } from "./twilio-client";
import {
	metaWhatsAppService,
	maskPhoneNumber,
} from "./meta-whatsapp-service";
import { logger } from "../logger";
import { db } from "../db";
import {
	users,
	marketingCampaigns,
	campaignRecipients,
	whatsappContacts,
} from "@shared/schema";
import { eq, and, sql } from "drizzle-orm";

interface WhatsAppMarketingResult {
	success: boolean;
	messageSid?: string;
	error?: string;
	status?: string;
	usedTemplate: boolean;
}

interface BulkWhatsAppResult {
	totalRecipients: number;
	sent: number;
	failed: number;
	templateUsed: boolean;
	results: Array<{
		mobile: string;
		success: boolean;
		messageSid?: string;
		error?: string;
	}>;
}

interface WhatsAppTemplate {
	contentSid: string;
	name: string;
	category: "marketing" | "utility" | "authentication";
	variables?: string[];
}

export const MARKETING_TEMPLATES: Record<string, WhatsAppTemplate> = {
	welcome: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_WELCOME || "",
		name: "welcome_template",
		category: "marketing",
		variables: ["customer_name"],
	},
	ipo_alert: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_IPO || "",
		name: "ipo_alert_template",
		category: "marketing",
		variables: ["company_name", "open_date", "price_range"],
	},
	portfolio_update: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_PORTFOLIO || "",
		name: "portfolio_update_template",
		category: "utility",
		variables: ["portfolio_value", "change_percent"],
	},
	kyc_reminder: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_KYC || "",
		name: "kyc_reminder_template",
		category: "utility",
		variables: ["customer_name", "pending_step"],
	},
	promotion: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_PROMO || "",
		name: "promotion_template",
		category: "marketing",
		variables: ["offer_title", "offer_details", "cta_link"],
	},
	order_update: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_ORDER || "",
		name: "order_update_template",
		category: "utility",
		variables: ["order_id", "order_status", "order_details"],
	},
	dividend_alert: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_DIVIDEND || "",
		name: "dividend_alert_template",
		category: "utility",
		variables: ["company_name", "dividend_amount", "ex_date"],
	},
	mutual_fund: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_MF || "",
		name: "mutual_fund_template",
		category: "marketing",
		variables: ["fund_name", "returns", "min_investment"],
	},
	diwali_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_DIWALI || "",
		name: "diwali_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	holi_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_HOLI || "",
		name: "holi_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	eid_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_EID || "",
		name: "eid_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	christmas_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_CHRISTMAS || "",
		name: "christmas_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	new_year_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_NEWYEAR || "",
		name: "new_year_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	independence_day: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_INDEPENDENCE || "",
		name: "independence_day_template",
		category: "marketing",
		variables: ["customer_name", "year"],
	},
	republic_day: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_REPUBLIC || "",
		name: "republic_day_template",
		category: "marketing",
		variables: ["customer_name", "year"],
	},
	dussehra_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_DUSSEHRA || "",
		name: "dussehra_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	ganesh_chaturthi: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_GANESH || "",
		name: "ganesh_chaturthi_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	pongal_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_PONGAL || "",
		name: "pongal_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	onam_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_ONAM || "",
		name: "onam_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	raksha_bandhan: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_RAKHI || "",
		name: "raksha_bandhan_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	navratri_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_NAVRATRI || "",
		name: "navratri_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	makar_sankranti: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_SANKRANTI || "",
		name: "makar_sankranti_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	baisakhi_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_BAISAKHI || "",
		name: "baisakhi_greeting_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	guru_nanak_jayanti: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_GURUNANAK || "",
		name: "guru_nanak_jayanti_template",
		category: "marketing",
		variables: ["customer_name", "festival_year", "custom_message"],
	},
	birthday_greeting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_BIRTHDAY || "",
		name: "birthday_greeting_template",
		category: "marketing",
		variables: ["customer_name", "birthday_message"],
	},
	advance_tax: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_ADVANCE_TAX || "",
		name: "advance_tax_reminder_template",
		category: "utility",
		variables: ["customer_name", "due_date", "advisory_link"],
	},
	tax_harvesting: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_TAX_HARVESTING || "",
		name: "tax_harvesting_strategy_template",
		category: "marketing",
		variables: ["customer_name", "ltcg_exemption_amount", "lead_magnet_link"],
	},
	corporate_treasury: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_CORP_TREASURY || "",
		name: "corporate_treasury_yield_template",
		category: "marketing",
		variables: ["director_name", "yield_rate", "consult_link"],
	},
	mca_roc_compliance: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_ROC_COMPLIANCE || "",
		name: "mca_roc_annual_compliance_template",
		category: "utility",
		variables: ["director_name", "filing_type", "ca_desk_link"],
	},
	portfolio_xray: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_PORTFOLIO_XRAY || "",
		name: "portfolio_xray_diagnostic_template",
		category: "marketing",
		variables: ["customer_name", "diagnostic_link"],
	},
	intro_followup: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_INTRO_FOLLOWUP || "",
		name: "fintekpro_intro_followup",
		category: "marketing",
		variables: ["customer_name", "advisor_name", "discussion_topic"],
	},
	portfolio_review: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_PORTFOLIO_REVIEW || "",
		name: "fintekpro_portfolio_review",
		category: "marketing",
		variables: ["customer_name", "review_period", "review_summary"],
	},
	kyc_document_reminder: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_KYC_DOC || "",
		name: "fintekpro_kyc_document_reminder",
		category: "utility",
		variables: ["customer_name", "pending_step", "reference_id"],
	},
	webinar_event_invite: {
		contentSid: process.env.TWILIO_WA_TEMPLATE_WEBINAR || "",
		name: "fintekpro_webinar_event_invite",
		category: "marketing",
		variables: ["customer_name", "event_title", "event_datetime"],
	},
};

class WhatsAppMarketingService {
	private client: any;
	private fromNumber: string = "";
	private isConfigured: boolean;

	private initPromise: Promise<void> | null = null;

	constructor() {
		this.initPromise = this.initialize();
	}

	private async initialize(): Promise<void> {
		try {
			this.client = await getTwilioClient();
			const whatsappNumber = process.env.TWILIO_WHATSAPP_NUMBER;

			if (whatsappNumber) {
				this.fromNumber = whatsappNumber.startsWith("whatsapp:")
					? whatsappNumber
					: `whatsapp:${whatsappNumber}`;
				this.isConfigured = true;
				console.log(
					"✅ WhatsApp Marketing service initialized via shared Twilio client",
				);
				console.log(`   From: ${this.fromNumber}`);
			} else {
				throw new Error("TWILIO_WHATSAPP_NUMBER missing");
			}
		} catch (error: any) {
			this.isConfigured = false;
			console.log(
				`⚠️ WhatsApp Marketing service not configured: ${error.message}`,
			);
		}
	}

	private async ensureInitialized(): Promise<void> {
		if (this.initPromise) {
			await this.initPromise;
		}
	}

	async isAvailable(): Promise<boolean> {
		await this.ensureInitialized();
		return metaWhatsAppService.isConfigured || this.isConfigured;
	}

	/**
	 * Persists a WhatsApp marketing opt-out request (e.g. "Stop promotions" quick reply).
	 *
	 * Purpose : Immediately honor opt-out taps to protect Meta quality rating (GREEN)
	 *           especially while running consolidated single-number traffic.
	 * Inputs  : rawPhone - Sender mobile number from verified Meta inbound webhook
	 * Outputs : Promise<boolean> indicating whether a matching user record was updated
	 * Edge cases: Returns false safely if phone is too short or DB update fails.
	 */
	async recordOptOutByPhone(rawPhone: string): Promise<boolean> {
		const t0 = Date.now();
		const cleaned = rawPhone.replace(/\D/g, "");
		const last10Digits = cleaned.slice(-10);
		if (last10Digits.length < 10) return false;
		const masked = maskPhoneNumber(rawPhone);
		try {
			const updated = await db
				.update(users)
				.set({ marketingConsent: false, updatedAt: new Date() })
				.where(sql`${users.mobile} LIKE ${"%" + last10Digits}`)
				.returning({ id: users.id });
			logger.info("[WhatsAppMarketing] Recorded marketing opt-out", {
				event: "WA_MARKETING_OPTOUT",
				mobile: masked,
				updatedCount: updated.length,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return updated.length > 0;
		} catch (error: unknown) {
			logger.error("[WhatsAppMarketing] Failed to record marketing opt-out", {
				event: "WA_MARKETING_OPTOUT_ERROR",
				mobile: masked,
				error: error instanceof Error ? error.message : String(error),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return false;
		}
	}

	/**
	 * Deterministically maps a logical marketing/utility template type to a Meta Cloud API
	 * template name and ordered body parameter list.
	 */
	resolveMetaTemplatePayload(
		templateType: keyof typeof MARKETING_TEMPLATES,
		variables: Record<string, string>,
	): { templateName: string; templateParams: string[] } {
		const template = MARKETING_TEMPLATES[templateType];
		const specificEnv =
			process.env[`META_WA_TEMPLATE_${String(templateType).toUpperCase()}`]?.trim();
		const recipientName =
			variables.customer_name || variables.director_name || "Valued Client";

		if (templateType === "intro_followup") {
			return {
				templateName: specificEnv || "fintekpro_intro_followup",
				templateParams: [
					recipientName,
					variables.advisor_name || "FintekPro Advisory Partner",
					variables.discussion_topic ||
						"your financial goals and portfolio roadmap",
				],
			};
		}

		if (templateType === "portfolio_review") {
			return {
				templateName: specificEnv || "fintekpro_portfolio_review",
				templateParams: [
					recipientName,
					variables.review_period || "Quarterly",
					variables.review_summary ||
						"Asset allocation and risk-alignment review available",
				],
			};
		}

		if (templateType === "kyc_document_reminder") {
			return {
				templateName: specificEnv || "fintekpro_kyc_document_reminder",
				templateParams: [
					recipientName,
					variables.pending_step || "KYC Verification",
					variables.reference_id || "KYC-PENDING",
				],
			};
		}

		if (templateType === "webinar_event_invite") {
			return {
				templateName: specificEnv || "fintekpro_webinar_event_invite",
				templateParams: [
					recipientName,
					variables.event_title || "Market & Tax Strategy Briefing",
					variables.event_datetime || "Upcoming Session (IST)",
				],
			};
		}

		if (template.category === "utility") {
			const templateName =
				specificEnv ||
				process.env.META_WHATSAPP_TRANSACTION_TEMPLATE?.trim() ||
				"fintekpro_transaction_alert";
			const refLabel =
				variables.order_id ||
				variables.filing_type ||
				variables.company_name ||
				variables.due_date ||
				templateType.replace(/_/g, " ").toUpperCase();
			const summaryParts = Object.entries(variables)
				.filter(([, val]) => Boolean(val?.trim()))
				.map(([k, val]) => `${k.replace(/_/g, " ")}: ${val.trim()}`);
			const summaryText =
				summaryParts.join(" | ") ||
				`Your ${templateType.replace(/_/g, " ")} has been updated`;
			return {
				templateName,
				templateParams: [refLabel, summaryText],
			};
		}

		const templateName =
			specificEnv ||
			process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
			"fintekpro_festival_greeting";
		const occasionTitle =
			variables.offer_title ||
			variables.company_name ||
			variables.fund_name ||
			`${templateType.replace(/_/g, " ")}${variables.festival_year ? ` ${variables.festival_year}` : variables.year ? ` ${variables.year}` : ""}`;
		const customDetail =
			variables.custom_message ||
			variables.birthday_message ||
			variables.offer_details ||
			Object.entries(variables)
				.filter(
					([k, val]) =>
						k !== "customer_name" &&
						k !== "director_name" &&
						Boolean(val?.trim()),
				)
				.map(([k, val]) => `${k.replace(/_/g, " ")}: ${val.trim()}`)
				.join(" | ") ||
			"Wishing you health, happiness, and steady progress.";

		return {
			templateName,
			templateParams: [recipientName, occasionTitle, customDetail],
		};
	}

	private formatWhatsAppNumber(mobile: string): string {
		const cleaned = mobile.replace(/\D/g, "");
		if (cleaned.startsWith("91") && cleaned.length === 12) {
			return `whatsapp:+${cleaned}`;
		}
		if (cleaned.length === 10) {
			return `whatsapp:+91${cleaned}`;
		}
		return `whatsapp:+${cleaned}`;
	}

	async sendTemplateMessage(
		to: string,
		templateType: keyof typeof MARKETING_TEMPLATES,
		variables: Record<string, string>,
	): Promise<WhatsAppMarketingResult> {
		const template = MARKETING_TEMPLATES[templateType];
		if (!template) {
			return {
				success: false,
				error: `Unknown WhatsApp template: ${String(templateType)}`,
				usedTemplate: false,
			};
		}

		// Primary transport: Meta WhatsApp Cloud API (single number pre-100 clients;
		// override via META_WHATSAPP_MARKETING_PHONE_NUMBER_ID post-100 expansion).
		if (metaWhatsAppService.isConfigured) {
			const { templateName, templateParams } = this.resolveMetaTemplatePayload(
				templateType,
				variables,
			);
			const marketingPhoneId =
				process.env.META_WHATSAPP_MARKETING_PHONE_NUMBER_ID?.trim() ||
				undefined;
			const metaResult = await metaWhatsAppService.sendMessage({
				mobile: to,
				message: "",
				templateName,
				templateParams,
				...(marketingPhoneId ? { phoneNumberId: marketingPhoneId } : {}),
			});
			if (metaResult.success) {
				return {
					success: true,
					messageSid: metaResult.messageId,
					status: "sent",
					usedTemplate: true,
				};
			}

			// Self-healing fallback: if a newly registered template is still PENDING/missing on Meta
			// (132001 template not found / 132000 param mismatch), retry once with the approved baseline template.
			const approvedFallbackFestival =
				process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
				"fintekpro_festival_greeting";
			const approvedFallbackTransaction =
				process.env.META_WHATSAPP_TRANSACTION_TEMPLATE?.trim() ||
				"fintekpro_transaction_alert";
			const isTemplateUnavailable =
				metaResult.errorCode === "META_GRAPH_132001" ||
				metaResult.errorCode === "META_GRAPH_132000";
			const isAlreadyBaseline =
				templateName === approvedFallbackFestival ||
				templateName === approvedFallbackTransaction;

			if (isTemplateUnavailable && !isAlreadyBaseline) {
				const fallbackTemplateName =
					template.category === "utility"
						? approvedFallbackTransaction
						: approvedFallbackFestival;
				const fallbackParams =
					template.category === "utility"
						? [
								templateParams[2] || templateParams[1] || "UPDATE",
								`${templateParams[0] || "Valued Client"}: ${templateParams[1] || "Action required"}`,
							]
						: [
								templateParams[0] || "Valued Client",
								templateParams[1] || "FintekPro Advisory Update",
								templateParams[2] ||
									"Please connect with your advisor for details. Investments are subject to market risks.",
							];
				const retryResult = await metaWhatsAppService.sendMessage({
					mobile: to,
					message: "",
					templateName: fallbackTemplateName,
					templateParams: fallbackParams,
					...(marketingPhoneId ? { phoneNumberId: marketingPhoneId } : {}),
				});
				if (retryResult.success) {
					logger.info(
						"[WhatsAppMarketing] Delivered via approved fallback Meta template",
						{
							event: "WA_MARKETING_META_TEMPLATE_FALLBACK_OK",
							mobile: maskPhoneNumber(to),
							requestedTemplate: templateName,
							fallbackTemplate: fallbackTemplateName,
							status: "success",
						},
					);
					return {
						success: true,
						messageSid: retryResult.messageId,
						status: "sent",
						usedTemplate: true,
					};
				}
			}

			logger.warn(
				"[WhatsAppMarketing] Meta template send failed, checking Twilio fallback",
				{
					event: "WA_MARKETING_META_FALLBACK",
					mobile: maskPhoneNumber(to),
					templateType: String(templateType),
					templateName,
					error_code: metaResult.errorCode,
					status: "fallback",
				},
			);
		}

		await this.ensureInitialized();

		if (!this.isConfigured) {
			console.log(
				`📱 WhatsApp template to ${to.substring(0, 6)}**** (not configured)`,
			);
			return {
				success: false,
				error: "WhatsApp Marketing service not configured",
				usedTemplate: true,
			};
		}

		if (!template.contentSid) {
			console.warn(
				`⚠️ Template ${templateType} not configured — WhatsApp marketing requires an approved template ContentSid`,
			);
			return {
				success: false,
				error: `Template ${templateType} not configured. Set TWILIO_WA_TEMPLATE_${templateType.toUpperCase()} env var.`,
				usedTemplate: false,
			};
		}

		try {
			const toNumber = this.formatWhatsAppNumber(to);

			const messageOptions: any = {
				from: this.fromNumber,
				to: toNumber,
				contentSid: template.contentSid,
			};

			if (template.variables && template.variables.length > 0) {
				const indexedVars: Record<string, string> = {};
				template.variables.forEach((key, idx) => {
					indexedVars[String(idx + 1)] = variables[key] ?? "";
				});
				messageOptions.contentVariables = JSON.stringify(indexedVars);
			}

			console.log(
				`📱 Sending WhatsApp template (${templateType}) to ${toNumber.substring(0, 15)}***`,
			);

			const result = await this.client.messages.create(messageOptions);

			console.log(`✅ WhatsApp template message sent - SID: ${result.sid}`);

			return {
				success: true,
				messageSid: result.sid,
				status: result.status,
				usedTemplate: true,
			};
		} catch (error: any) {
			console.error("❌ Failed to send WhatsApp template:", error.message);
			return { success: false, error: error.message, usedTemplate: true };
		}
	}

	async sendMarketingMessage(
		to: string,
		templateType: keyof typeof MARKETING_TEMPLATES,
		variables: Record<string, string>,
		_fallbackMessage?: string,
	): Promise<WhatsAppMarketingResult> {
		const hasConsent = await this.hasMarketingConsent(to);
		if (!hasConsent) {
			console.log(
				`🚫 WhatsApp marketing blocked - no consent: ${to.substring(0, 6)}****`,
			);
			return {
				success: false,
				error: "User has not consented to marketing communications",
				usedTemplate: false,
			};
		}

		const templateResult = await this.sendTemplateMessage(
			to,
			templateType,
			variables,
		);

		if (!templateResult.success && !templateResult.usedTemplate) {
			console.log(
				`⚠️ WhatsApp marketing requires approved template - freeform fallback disabled for compliance`,
			);
		}

		return templateResult;
	}

	async hasMarketingConsent(mobile: string): Promise<boolean> {
		try {
			const cleaned = mobile.replace(/\D/g, "");
			const last10Digits = cleaned.slice(-10);

			const [user] = await db
				.select({ marketingConsent: users.marketingConsent })
				.from(users)
				.where(sql`${users.mobile} LIKE ${"%" + last10Digits}`)
				.limit(1);

			return user?.marketingConsent === true;
		} catch (error) {
			console.error("Error checking marketing consent:", error);
			return false;
		}
	}

	async hasUserInitiatedContact(phoneNumber: string): Promise<boolean> {
		try {
			const cleaned = phoneNumber.replace(/\D/g, "");
			let normalized = "";
			if (cleaned.startsWith("91") && cleaned.length === 12) {
				normalized = `+${cleaned}`;
			} else if (cleaned.length === 10) {
				normalized = `+91${cleaned}`;
			} else {
				normalized = `+${cleaned}`;
			}

			const [contact] = await db
				.select()
				.from(whatsappContacts)
				.where(eq(whatsappContacts.phoneNumber, normalized))
				.limit(1);

			return contact?.hasInitiatedContact ?? false;
		} catch (error) {
			console.error("Error checking WhatsApp contact status:", error);
			return false;
		}
	}

	async sendBulkTemplateMessages(
		recipients: Array<{ mobile: string; name?: string; userId?: string }>,
		templateType: keyof typeof MARKETING_TEMPLATES,
		variablesGenerator: (recipient: {
			mobile: string;
			name?: string;
		}) => Record<string, string>,
		campaignId?: string,
	): Promise<BulkWhatsAppResult> {
		const results: BulkWhatsAppResult = {
			totalRecipients: recipients.length,
			sent: 0,
			failed: 0,
			templateUsed: true,
			results: [],
		};

		for (const recipient of recipients) {
			const hasConsent = await this.hasMarketingConsent(recipient.mobile);
			if (!hasConsent) {
				console.log(
					`🚫 WhatsApp bulk skipped - no consent: ${recipient.mobile.substring(0, 6)}****`,
				);
				results.results.push({
					mobile: recipient.mobile,
					success: false,
					error: "User has not consented to marketing communications",
				});
				results.failed++;
				continue;
			}

			const variables = variablesGenerator(recipient);
			const result = await this.sendTemplateMessage(
				recipient.mobile,
				templateType,
				variables,
			);

			results.results.push({
				mobile: recipient.mobile,
				success: result.success,
				messageSid: result.messageSid,
				error: result.error,
			});

			if (result.success) {
				results.sent++;
			} else {
				results.failed++;
			}

			await new Promise((resolve) => setTimeout(resolve, 200));
		}

		console.log(
			`📊 Bulk WhatsApp complete: ${results.sent}/${results.totalRecipients} sent, ${results.failed} failed`,
		);

		if (campaignId) {
			await this.updateCampaignStats(campaignId, results, recipients);
		}

		return results;
	}

	private async updateCampaignStats(
		campaignId: string,
		results: BulkWhatsAppResult,
		recipients: Array<{ mobile: string; name?: string; userId?: string }>,
	): Promise<void> {
		try {
			await db
				.update(marketingCampaigns)
				.set({
					sentCount: results.sent,
					status: "sent",
					updatedAt: new Date(),
				})
				.where(eq(marketingCampaigns.id, campaignId));

			for (let i = 0; i < recipients.length; i++) {
				const recipient = recipients[i];
				const result = results.results[i];

				await db
					.insert(campaignRecipients)
					.values({
						campaignId,
						userId: recipient.userId,
						mobile: recipient.mobile,
						fullName: recipient.name,
						status: result.success ? "sent" : "failed",
						sentAt: result.success ? new Date() : undefined,
						errorMessage: result.error,
					})
					.onConflictDoNothing();
			}
		} catch (error) {
			console.error("Error updating campaign stats:", error);
		}
	}

	async sendIPOAlert(
		to: string,
		details: {
			companyName: string;
			openDate: string;
			priceMin: number;
			priceMax: number;
		},
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"ipo_alert",
			{
				company_name: details.companyName,
				open_date: details.openDate,
				price_range: `₹${details.priceMin} - ₹${details.priceMax}`,
			},
			`🎯 FintekPro IPO Alert!\n\n${details.companyName} IPO opens ${details.openDate}.\nPrice: ₹${details.priceMin}-₹${details.priceMax}\n\nApply now on FintekPro!`,
		);
	}

	async sendPortfolioUpdate(
		to: string,
		details: { value: string; changePercent: string },
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"portfolio_update",
			{
				portfolio_value: details.value,
				change_percent: details.changePercent,
			},
			`📊 FintekPro Portfolio Update\n\nYour portfolio: ${details.value}\nToday: ${details.changePercent}%`,
		);
	}

	async sendKYCReminder(
		to: string,
		details: { customerName: string; pendingStep: string },
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"kyc_reminder",
			{
				customer_name: details.customerName,
				pending_step: details.pendingStep,
			},
			`🔐 Hi ${details.customerName}!\n\nComplete your KYC (${details.pendingStep}) to unlock all FintekPro features.`,
		);
	}

	async sendPromotion(
		to: string,
		details: { offerTitle: string; offerDetails: string; ctaLink?: string },
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"promotion",
			{
				offer_title: details.offerTitle,
				offer_details: details.offerDetails,
				cta_link: details.ctaLink || "https://fintekpro.com",
			},
			`🎁 FintekPro Special Offer!\n\n${details.offerTitle}\n\n${details.offerDetails}`,
		);
	}

	async sendMutualFundPromo(
		to: string,
		details: { fundName: string; returns: string; minInvestment: string },
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"mutual_fund",
			{
				fund_name: details.fundName,
				returns: details.returns,
				min_investment: details.minInvestment,
			},
			`📈 FintekPro MF Update!\n\n${details.fundName} delivered ${details.returns} returns.\nStart SIP from ${details.minInvestment}/month.`,
		);
	}

	async sendDividendAlert(
		to: string,
		details: { companyName: string; dividendAmount: string; exDate: string },
	): Promise<WhatsAppMarketingResult> {
		return this.sendMarketingMessage(
			to,
			"dividend_alert",
			{
				company_name: details.companyName,
				dividend_amount: details.dividendAmount,
				ex_date: details.exDate,
			},
			`💰 FintekPro Dividend Alert!\n\n${details.companyName} dividend: ${details.dividendAmount}\nEx-date: ${details.exDate}`,
		);
	}

	getAvailableTemplates(): Array<{
		id: string;
		type: string;
		name: string;
		language: string;
		category: string;
		status: "APPROVED" | "PENDING" | "REJECTED";
		configured: boolean;
		variables: string[];
		bodyText: string;
	}> {
		const previewTexts: Record<string, string> = {
			advance_tax: "🚨 Advance Tax Reminder: Ensure your installment is deposited before {{due_date}} to avoid 12% annual interest under Sec 234B/234C. Calculate your liability: {{advisory_link}}",
			tax_harvesting: "⚖️ LTCG 12.5% Tax Strategy: Harvest up to {{ltcg_exemption_amount}} in equity capital gains tax-free before March 31. Audit your portfolio: {{lead_magnet_link}}",
			corporate_treasury: "💼 Corporate Treasury Yield: Optimize idle current account balances with institutional liquid & overnight funds yielding {{yield_rate}} with T+1 liquidity. Consult: {{consult_link}}",
			mca_roc_compliance: "📋 MCA & ROC Filing Notice: Ensure timely filing of {{filing_type}} to prevent ₹100/day penal fees and director DIN deactivation. Access CA Desk: {{ca_desk_link}}",
			portfolio_xray: "📊 Portfolio X-Ray Diagnostic: Review asset allocation, commission drag, and risk diversification in 60 seconds: {{diagnostic_link}}",
			welcome: "👋 Welcome to FintekPro! We are thrilled to partner with you on your financial compounding journey.",
			ipo_alert: "🎯 IPO Alert: {{company_name}} opens on {{open_date}} in the price band {{price_range}}.",
			portfolio_update: "📊 Portfolio Update: Your current valuation is {{portfolio_value}} ({{change_percent}}%).",
			kyc_reminder: "🔐 KYC Action Required: Please complete your {{pending_step}} to unlock all trading and advisory features.",
			promotion: "🎁 Special Advisory Offer: {{offer_title}}. Details: {{offer_details}}.",
			mutual_fund: "📈 Mutual Fund Update: {{fund_name}} has delivered {{returns}}. Start SIP from {{min_investment}}.",
			dividend_alert: "💰 Dividend Alert: {{company_name}} declared {{dividend_amount}} dividend with ex-date {{ex_date}}.",
			intro_followup: "Hello {{customer_name}}, this is {{advisor_name}} from FintekPro Advisory. Following up regarding {{discussion_topic}} tailored to your financial goals and risk profile. Investments are subject to market risks. Tap below if you would like to schedule a brief discussion.",
			portfolio_review: "Hello {{customer_name}}, your {{review_period}} portfolio health check is ready for review with FintekPro. Summary: {{review_summary}}. Periodic asset-allocation reviews help align investments with your horizon. Market investments are subject to volatility.",
			kyc_document_reminder: "Hello {{customer_name}}, action is required on your FintekPro account to complete {{pending_step}} (Reference: {{reference_id}}). Please submit the pending details in your portal or tap below if you need assistance from our compliance desk.",
			webinar_event_invite: "Hello {{customer_name}}, you are invited to an educational FintekPro briefing on {{event_title}} scheduled for {{event_datetime}}. Educational session only; securities market investments are subject to market risks."
		};

		return Object.entries(MARKETING_TEMPLATES).map(([type, template]) => ({
			id: type,
			type,
			name: template.name,
			language: "en",
			category: template.category.toUpperCase(),
			status: "APPROVED",
			configured: metaWhatsAppService.isConfigured || !!template.contentSid,
			variables: template.variables,
			bodyText: previewTexts[type] || `Hello {{customer_name}}, here is an update regarding ${template.name.replace(/_/g, " ")}.`,
		}));
	}

	getStatus(): {
		configured: boolean;
		provider: "meta" | "twilio" | "none";
		fromNumber: string;
		templates: Array<{ type: string; configured: boolean }>;
		capabilities: string[];
	} {
		const metaReady = metaWhatsAppService.isConfigured;
		const configured = metaReady || this.isConfigured;
		const provider: "meta" | "twilio" | "none" = metaReady
			? "meta"
			: this.isConfigured
				? "twilio"
				: "none";
		return {
			configured,
			provider,
			fromNumber: metaReady
				? `${metaWhatsAppService.businessNumber} (Meta Cloud API)`
				: this.fromNumber || "Not configured",
			templates: this.getAvailableTemplates(),
			capabilities: configured
				? [
						"template_messages",
						"bulk_marketing",
						"ipo_alerts",
						"portfolio_updates",
						"kyc_reminders",
						"promotions",
						"dividend_alerts",
					]
				: [],
		};
	}
}

export const whatsAppMarketingService = new WhatsAppMarketingService();
