/* eslint-disable no-console */
import type { Express, Request, Response } from "express";
import { desc, eq, or, sql } from "drizzle-orm";
import { marketingCampaigns } from "@shared/schema";
import { lintMarketingCopy } from "../../core/marketing-guardrails";
import { db } from "../../db";
import { requireAgent, requireAuth } from "../../middleware/roleMiddleware";
import { SebiComplianceError } from "../../services/campaign-dispatch-service";
import { smsMarketingService } from "../../services/sms-marketing-service";
import { whatsAppMarketingService } from "../../services/whatsapp-marketing-service";
import { apiResponse } from "../../utils/responses";
import { sanitizeMetaTemplateParam } from "./festival-helpers";

/**
 * Purpose: Hydrate WhatsApp marketing template copy with recipient name and template variables.
 * Inputs: templateKeyOrName, optional variables object/array, optional recipientName.
 * Outputs: Personalized message string.
 * Edge cases: Falls back cleanly to a generic advisory header for unknown keys.
 */
function hydrateWhatsAppTemplate(
	templateKeyOrName: string,
	variables?: Record<string, string> | unknown[],
	recipientName?: string,
): string {
	const templateMap: Record<string, string> = {
		advance_tax:
			"🚨 Advance Tax Reminder: Ensure your installment is deposited before {{due_date}} to avoid 12% annual interest under Sec 234B/234C. Calculate your liability: {{advisory_link}}",
		tax_harvesting:
			"⚖️ LTCG 12.5% Tax Strategy: Harvest up to {{ltcg_exemption_amount}} in equity capital gains tax-free before March 31. Audit your portfolio: {{lead_magnet_link}}",
		corporate_treasury:
			"💼 Corporate Treasury Yield: Optimize idle current account balances with institutional liquid & overnight funds yielding {{yield_rate}} with T+1 liquidity. Consult: {{consult_link}}",
		mca_roc_compliance:
			"📋 MCA & ROC Filing Notice: Ensure timely filing of {{filing_type}} to prevent ₹100/day penal fees and director DIN deactivation. Access CA Desk: {{ca_desk_link}}",
		portfolio_xray:
			"📊 Portfolio X-Ray Diagnostic: Review asset allocation, commission drag, and risk diversification in 60 seconds: {{diagnostic_link}}",
		welcome:
			"👋 Welcome to FintekPro! We are thrilled to partner with you on your financial compounding journey.",
		ipo_alert:
			"🎯 IPO Alert: {{company_name}} opens on {{open_date}} in the price band {{price_range}}.",
		portfolio_update:
			"📊 Portfolio Update: Your current valuation is {{portfolio_value}} ({{change_percent}}%).",
		kyc_reminder:
			"🔐 KYC Action Required: Please complete your {{pending_step}} to unlock all trading and advisory features.",
		promotion:
			"🎁 Special Advisory Offer: {{offer_title}}. Details: {{offer_details}}.",
		mutual_fund:
			"📈 Mutual Fund Update: {{fund_name}} has delivered {{returns}}. Start SIP from {{min_investment}}.",
		dividend_alert:
			"💰 Dividend Alert: {{company_name}} declared {{dividend_amount}} dividend with ex-date {{ex_date}}.",
		intro_followup:
			"Hello {{customer_name}}, this is {{advisor_name}} from FintekPro Advisory. Following up regarding {{discussion_topic}} tailored to your financial goals and risk profile. Investments are subject to market risks. Tap below if you would like to schedule a brief discussion.",
		portfolio_review:
			"Hello {{customer_name}}, your {{review_period}} portfolio health check is ready for review with FintekPro. Summary: {{review_summary}}. Periodic asset-allocation reviews help align investments with your horizon. Market investments are subject to volatility.",
		kyc_document_reminder:
			"Hello {{customer_name}}, action is required on your FintekPro account to complete {{pending_step}} (Reference: {{reference_id}}). Please submit the pending details in your portal or tap below if you need assistance from our compliance desk.",
		webinar_event_invite:
			"Hello {{customer_name}}, you are invited to an educational FintekPro briefing on {{event_title}} scheduled for {{event_datetime}}. Educational session only; securities market investments are subject to market risks.",
	};

	let rawText = templateMap[templateKeyOrName];
	if (!rawText) {
		const matchedKey = Object.keys(templateMap).find(
			(k) =>
				templateKeyOrName.toLowerCase().includes(k.toLowerCase()) ||
				k.toLowerCase().includes(templateKeyOrName.toLowerCase()),
		);
		rawText = matchedKey
			? templateMap[matchedKey]
			: `FintekPro Advisory: ${templateKeyOrName.replace(/_/g, " ")}`;
	}

	let text = rawText;
	const name = recipientName || "Valued Client";
	text = text.replace(/\{\{customer_name\}\}/gi, name);
	text = text.replace(/\{\{director_name\}\}/gi, name);

	if (variables) {
		if (Array.isArray(variables)) {
			variables.forEach((val, i) => {
				text = text.replace(
					new RegExp(`\\{\\{${i + 1}\\}\\}`, "g"),
					String(val),
				);
			});
			const matches = text.match(/\{\{[^}]+\}\}/g);
			if (matches) {
				matches.forEach((m, idx) => {
					if (variables[idx] !== undefined) {
						text = text.replace(m, String(variables[idx]));
					}
				});
			}
		} else if (typeof variables === "object") {
			for (const [k, v] of Object.entries(variables)) {
				text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, "gi"), String(v));
			}
		}
	}

	return text;
}

/**
 * Purpose: Register all Agent/Partner omnichannel campaign, preview, status, analytics, and template endpoints.
 * Inputs: app - Express application instance.
 * Outputs: Void.
 * Edge cases: Static paths (/preview, /whatsapp, /email, /sms) are registered cleanly with zero mock :channel fallback.
 */
export function registerAgentCampaignRoutes(app: Express): void {
	// Dry-run preview for omnichannel campaigns (reachability, opt-outs, 24h dupes, 7d cap, IST quiet hours)
	app.post("/api/agent/campaigns/preview", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}
			const {
				channel,
				templateKey,
				templateName,
				templateId,
				templateVariables,
				message,
				subject,
				recipients,
				forceResend,
			} = req.body ?? {};
			if (
				!channel ||
				!["whatsapp", "email", "sms"].includes(String(channel).toLowerCase()) ||
				!Array.isArray(recipients)
			) {
				return res.status(400).json({
					error_code: "INVALID_PREVIEW_REQUEST",
					message:
						"channel (whatsapp|email|sms) and recipients array are required",
					retryable: false,
				});
			}

			const normalizedChannel = String(channel).toLowerCase() as
				| "whatsapp"
				| "email"
				| "sms";
			const resolvedTemplateKey = String(
				templateKey || templateId || templateName || "default",
			);
			const effectiveMessage =
				typeof message === "string" && message.trim().length > 0
					? message
					: normalizedChannel === "whatsapp" && resolvedTemplateKey !== "default"
						? hydrateWhatsAppTemplate(resolvedTemplateKey, templateVariables)
						: "";

			const { campaignDispatchService } = await import(
				"../../services/campaign-dispatch-service"
			);
			const preview = await campaignDispatchService.previewCampaign({
				channel: normalizedChannel,
				templateKey: resolvedTemplateKey,
				message: effectiveMessage,
				subject: typeof subject === "string" ? subject : undefined,
				recipients,
				forceResend: Boolean(forceResend),
			});

			res.json({
				success: true,
				data: preview,
				meta: {
					timestamp: preview.calculation_timestamp,
					version: preview.engine_version,
				},
			});
		} catch (error) {
			console.error("Error previewing campaign:", error);
			res.status(500).json({
				error_code: "CAMPAIGN_PREVIEW_FAILED",
				message: "Failed to preview campaign eligibility",
				retryable: true,
			});
		}
	});

	// Live campaign list backed by real PostgreSQL marketing_campaigns ledger
	app.get(
		"/api/agent/campaigns",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const userId = req.user?.id;
				const rows = await db
					.select({
						id: marketingCampaigns.id,
						name: marketingCampaigns.name,
						campaignType: marketingCampaigns.campaignType,
						status: marketingCampaigns.status,
						recipientCount: marketingCampaigns.recipientCount,
						sentCount: marketingCampaigns.sentCount,
						deliveredCount: marketingCampaigns.deliveredCount,
						openedCount: marketingCampaigns.openedCount,
						clickedCount: marketingCampaigns.clickedCount,
						bouncedCount: marketingCampaigns.bouncedCount,
						unsubscribedCount: marketingCampaigns.unsubscribedCount,
						description: marketingCampaigns.description,
						emailSubject: marketingCampaigns.emailSubject,
						whatsappTemplateName: marketingCampaigns.whatsappTemplateName,
						whatsappMessage: marketingCampaigns.whatsappMessage,
						customFilters: marketingCampaigns.customFilters,
						scheduledAt: marketingCampaigns.scheduledAt,
						sendAt: marketingCampaigns.sendAt,
						completedAt: marketingCampaigns.completedAt,
						createdAt: marketingCampaigns.createdAt,
					})
					.from(marketingCampaigns)
					.where(
						userId
							? or(
									eq(marketingCampaigns.createdBy, userId),
									sql`${marketingCampaigns.createdBy} IS NULL`,
								)
							: undefined,
					)
					.orderBy(desc(marketingCampaigns.createdAt))
					.limit(100);

				res.json(
					rows.map((c) => {
						const cf =
							c.customFilters &&
							typeof c.customFilters === "object" &&
							!Array.isArray(c.customFilters)
								? (c.customFilters as Record<string, unknown>)
								: {};
						return {
							id: c.id,
							name: c.name,
							channel: c.campaignType,
							status: c.status,
							recipientCount: c.recipientCount ?? 0,
							sentCount: c.sentCount ?? 0,
							deliveredCount: c.deliveredCount ?? 0,
							readCount: c.openedCount ?? 0,
							openedCount: c.openedCount ?? 0,
							clickedCount: c.clickedCount ?? 0,
							failedCount: c.bouncedCount ?? 0,
							bouncedCount: c.bouncedCount ?? 0,
							unsubscribedCount: c.unsubscribedCount ?? 0,
							skippedDuplicates: Number(cf.skippedDuplicates24h ?? 0),
							skippedOptOuts: Number(cf.skippedOptOuts ?? 0),
							skippedFrequencyCap: Number(cf.skippedFrequencyCap ?? 0),
							quietHoursDeferred: Boolean(cf.quietHoursDeferred),
							progressProcessed: Number(
								cf.progressProcessed ?? c.sentCount ?? 0,
							),
							progressTotal: Number(
								cf.progressTotal ?? c.recipientCount ?? 0,
							),
							message: c.whatsappMessage || c.description || undefined,
							subject: c.emailSubject || undefined,
							templateName: c.whatsappTemplateName || undefined,
							createdAt: c.createdAt?.toISOString() || new Date().toISOString(),
							scheduledAt: c.scheduledAt?.toISOString(),
							sentAt: (c.sendAt || c.createdAt)?.toISOString(),
							completedAt: c.completedAt?.toISOString(),
						};
					}),
				);
			} catch (error) {
				console.error("Error getting agent campaigns:", error);
				return apiResponse.serverError(res, "Failed to get campaigns");
			}
		},
	);

	// Live progress polling endpoint for async/scheduled campaigns
	app.get("/api/agent/campaigns/:id/status", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}
			const { campaignDispatchService } = await import(
				"../../services/campaign-dispatch-service"
			);
			const snapshot = await campaignDispatchService.getCampaignStatus(
				req.params.id,
				req.user.id,
			);
			if (!snapshot) {
				return res.status(404).json({
					error_code: "CAMPAIGN_NOT_FOUND",
					message: "Campaign not found",
					retryable: false,
				});
			}
			res.json({
				success: true,
				data: snapshot,
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.0",
				},
			});
		} catch (error) {
			console.error("Error fetching campaign status:", error);
			res.status(500).json({
				error_code: "CAMPAIGN_STATUS_FAILED",
				message: "Failed to fetch campaign status",
				retryable: true,
			});
		}
	});

	// Sync campaign analytics from real campaign_recipients ledger
	app.post(
		"/api/agent/campaigns/:campaignId/sync-analytics",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { campaignId } = req.params;
				const { campaignDispatchService } = await import(
					"../../services/campaign-dispatch-service"
				);
				const synced =
					await campaignDispatchService.syncCampaignAnalytics(campaignId);
				if (!synced) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				res.json({
					success: true,
					message: "Analytics synced from delivery ledger",
					...synced,
				});
			} catch (error) {
				console.error("Error syncing analytics:", error);
				return apiResponse.serverError(res, "Failed to sync analytics");
			}
		},
	);

	// Agent Campaigns - POST /api/agent/campaigns/sms
	app.post("/api/agent/campaigns/sms", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const {
				name,
				message,
				recipients,
				scheduleType,
				scheduledAt,
				bypassQuietHours,
				forceResend,
				idempotencyKey,
			} = req.body;

			if (
				!name ||
				!message ||
				!recipients ||
				!Array.isArray(recipients) ||
				recipients.length === 0
			) {
				return res.status(400).json({
					error: "Campaign name, message, and recipients are required",
				});
			}

			const headerKey =
				typeof req.headers["x-idempotency-key"] === "string"
					? req.headers["x-idempotency-key"]
					: undefined;
			const { campaignDispatchService } = await import(
				"../../services/campaign-dispatch-service"
			);

			const result = await campaignDispatchService.enqueueAndDispatchCampaign({
				userId: req.user.id,
				name: String(name),
				channel: "sms",
				templateKey: String(name).slice(0, 60),
				message: String(message),
				recipients,
				idempotencyKey: idempotencyKey || headerKey,
				scheduleType,
				scheduledAt,
				bypassQuietHours: Boolean(bypassQuietHours),
				forceResend: Boolean(forceResend),
				preparedItemsBuilder: (eligible) =>
					eligible.map((r) => ({
						id: r.id ? String(r.id) : null,
						phone: r.phone ? String(r.phone) : null,
						recipientName:
							[r.firstName, r.lastName].filter(Boolean).join(" ").trim() ||
							r.name ||
							"Valued Client",
						message: String(message),
					})),
			});

			res.status(result.deduplicated ? 200 : 202).json(result);
		} catch (error) {
			if (error instanceof SebiComplianceError) {
				return res.status(422).json({
					success: false,
					error_code: error.error_code,
					message: error.message,
					retryable: false,
					data: { sebiLint: error.sebiLint },
				});
			}
			console.error("Error sending SMS campaign:", error);
			res.status(500).json({ error: "Failed to send SMS campaign" });
		}
	});

	// Agent Campaigns - POST /api/agent/campaigns/email
	app.post("/api/agent/campaigns/email", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const {
				name,
				subject,
				htmlContent,
				recipients,
				scheduleType,
				scheduledAt,
				forceResend,
				idempotencyKey,
			} = req.body;

			if (
				!name ||
				!subject ||
				!htmlContent ||
				!recipients ||
				!Array.isArray(recipients) ||
				recipients.length === 0
			) {
				return res.status(400).json({
					error:
						"Campaign name, subject, content, and recipients are required",
				});
			}

			const headerKey =
				typeof req.headers["x-idempotency-key"] === "string"
					? req.headers["x-idempotency-key"]
					: undefined;
			const { campaignDispatchService } = await import(
				"../../services/campaign-dispatch-service"
			);

			const result = await campaignDispatchService.enqueueAndDispatchCampaign({
				userId: req.user.id,
				name: String(name),
				channel: "email",
				templateKey: String(subject).slice(0, 60),
				subject: String(subject),
				htmlContent: String(htmlContent),
				message: String(subject),
				recipients,
				idempotencyKey: idempotencyKey || headerKey,
				scheduleType,
				scheduledAt,
				forceResend: Boolean(forceResend),
				preparedItemsBuilder: (eligible) =>
					eligible.map((r) => ({
						id: r.id ? String(r.id) : null,
						email: r.email ? String(r.email) : null,
						recipientName:
							[r.firstName, r.lastName].filter(Boolean).join(" ").trim() ||
							r.name ||
							"Valued Client",
						subject: String(subject),
						htmlContent: String(htmlContent),
						message: String(subject),
					})),
			});

			res.status(result.deduplicated ? 200 : 202).json(result);
		} catch (error) {
			if (error instanceof SebiComplianceError) {
				return res.status(422).json({
					success: false,
					error_code: error.error_code,
					message: error.message,
					retryable: false,
					data: { sebiLint: error.sebiLint },
				});
			}
			console.error("Error sending email campaign:", error);
			res.status(500).json({ error: "Failed to send email campaign" });
		}
	});

	// Agent Campaigns - POST /api/agent/campaigns/whatsapp
	app.post("/api/agent/campaigns/whatsapp", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const {
				name,
				templateName,
				templateId,
				templateParams,
				bodyParams,
				templateVariables,
				mediaUrl,
				recipients,
				scheduleType,
				scheduledAt,
				bypassQuietHours,
				forceResend,
				idempotencyKey,
			} = req.body;

			if (
				!name ||
				(!templateName && !templateId) ||
				!recipients ||
				!Array.isArray(recipients) ||
				recipients.length === 0
			) {
				return res.status(400).json({
					error: "Campaign name, template name, and recipients are required",
				});
			}

			const vars = templateVariables || templateParams || bodyParams;
			const targetKey = String(templateId || templateName);
			const headerKey =
				typeof req.headers["x-idempotency-key"] === "string"
					? req.headers["x-idempotency-key"]
					: undefined;

			const [
				{ campaignDispatchService },
				{ MARKETING_TEMPLATES },
			] = await Promise.all([
				import("../../services/campaign-dispatch-service"),
				import("../../services/whatsapp-marketing-service"),
			]);

			const varRecord: Record<string, string> =
				vars && !Array.isArray(vars) && typeof vars === "object"
					? (vars as Record<string, string>)
					: {};
			const isKnownTemplate = targetKey in MARKETING_TEMPLATES;
			const fallbackFestivalTemplate =
				process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
				"fintekpro_festival_greeting";

			const result = await campaignDispatchService.enqueueAndDispatchCampaign({
				userId: req.user.id,
				name: String(name),
				channel: "whatsapp",
				templateKey: targetKey,
				templateName: templateName ? String(templateName) : targetKey,
				mediaUrl: mediaUrl ? String(mediaUrl) : undefined,
				recipients,
				idempotencyKey: idempotencyKey || headerKey,
				scheduleType,
				scheduledAt,
				bypassQuietHours: Boolean(bypassQuietHours),
				forceResend: Boolean(forceResend),
				preparedItemsBuilder: (eligible) =>
					eligible.map((r) => {
						const recipientName =
							[r.firstName, r.lastName].filter(Boolean).join(" ").trim() ||
							r.name ||
							"Valued Client";
						const personalizedMessage = hydrateWhatsAppTemplate(
							targetKey,
							vars,
							r.firstName || undefined,
						);

						let metaTemplateName = fallbackFestivalTemplate;
						let metaTemplateParams = [
							sanitizeMetaTemplateParam(recipientName, 80),
							sanitizeMetaTemplateParam(String(name || "New Year 2027"), 80),
							sanitizeMetaTemplateParam(personalizedMessage, 400),
						];

						if (isKnownTemplate) {
							const resolved =
								whatsAppMarketingService.resolveMetaTemplatePayload(
									targetKey,
									{ ...varRecord, customer_name: recipientName },
								);
							metaTemplateName = resolved.templateName;
							metaTemplateParams = resolved.templateParams.map((p, idx) =>
								sanitizeMetaTemplateParam(p, idx < 2 ? 80 : 400),
							);
						}

						return {
							id: r.id ? String(r.id) : null,
							phone: r.phone ? String(r.phone) : null,
							recipientName,
							message: personalizedMessage,
							mediaUrl: mediaUrl ? String(mediaUrl) : undefined,
							templateType: targetKey,
							metaTemplateName,
							metaTemplateParams,
						};
					}),
			});

			res.status(result.deduplicated ? 200 : 202).json(result);
		} catch (error) {
			if (error instanceof SebiComplianceError) {
				return res.status(422).json({
					success: false,
					error_code: error.error_code,
					message: error.message,
					retryable: false,
					data: { sebiLint: error.sebiLint },
				});
			}
			console.error("Error sending WhatsApp campaign:", error);
			res.status(500).json({ error: "Failed to send WhatsApp campaign" });
		}
	});

	// Get WhatsApp templates for agents
	app.get(
		"/api/marketing/whatsapp/templates",
		requireAuth,
		async (_req: Request, res: Response) => {
			try {
				const templates = whatsAppMarketingService.getAvailableTemplates();
				res.json({ success: true, templates });
			} catch (error) {
				console.error("Error getting templates:", error);
				return apiResponse.serverError(res, "Failed to get templates");
			}
		},
	);

	// Send single WhatsApp marketing message (agent)
	app.post(
		"/api/marketing/whatsapp/send",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { mobile, templateType, variables, fallbackMessage } = req.body;
				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}
				if (!templateType) {
					return apiResponse.badRequest(res, "Template type is required");
				}
				const textToLint = [
					typeof fallbackMessage === "string" ? fallbackMessage : "",
					variables && typeof variables === "object"
						? Object.values(variables).map(String).join(" ")
						: "",
				]
					.filter(Boolean)
					.join(" ");
				if (textToLint) {
					const sebiLint = lintMarketingCopy({
						body: textToLint,
						channel: "whatsapp",
						isPromotional: true,
					});
					if (!sebiLint.passed) {
						return res.status(422).json({
							success: false,
							error_code: "SEBI_COMPLIANCE_VIOLATION",
							message: "Message blocked by SEBI compliance linter",
							retryable: false,
							data: { sebiLint },
						});
					}
				}
				const result = await whatsAppMarketingService.sendMarketingMessage(
					mobile,
					templateType,
					variables || {},
					fallbackMessage,
				);
				res.json(result);
			} catch (error) {
				console.error("Error sending WhatsApp:", error);
				return apiResponse.serverError(res, "Failed to send WhatsApp message");
			}
		},
	);

	// Get SMS templates for agents
	app.get(
		"/api/marketing/sms/templates",
		requireAuth,
		async (_req: Request, res: Response) => {
			try {
				const templates = smsMarketingService.getAvailableTemplates();
				res.json({ success: true, templates });
			} catch (error) {
				console.error("Error getting SMS templates:", error);
				return apiResponse.serverError(res, "Failed to get templates");
			}
		},
	);

	// Send single SMS marketing message (agent)
	app.post(
		"/api/marketing/sms/send",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { mobile, templateType, variables, customMessage } = req.body;
				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}
				if (!templateType && !customMessage) {
					return apiResponse.badRequest(
						res,
						"Template type or custom message is required",
					);
				}
				if (typeof customMessage === "string" && customMessage.trim()) {
					const sebiLint = lintMarketingCopy({
						body: customMessage,
						channel: "sms",
						isPromotional: true,
					});
					if (!sebiLint.passed) {
						return res.status(422).json({
							success: false,
							error_code: "SEBI_COMPLIANCE_VIOLATION",
							message: "SMS blocked by SEBI compliance linter",
							retryable: false,
							data: { sebiLint },
						});
					}
				}
				const result = await smsMarketingService.sendMarketingMessage(
					mobile,
					templateType || "custom",
					variables || {},
					customMessage,
				);
				res.json(result);
			} catch (error) {
				console.error("Error sending SMS:", error);
				return apiResponse.serverError(res, "Failed to send SMS");
			}
		},
	);

	// Contact hygiene dry-run preview (duplicates & flagged test records)
	app.get(
		"/api/agent/marketing/contact-hygiene",
		requireAgent,
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}
				const { contactHygieneService } = await import(
					"../../services/contact-hygiene-service"
				);
				const plan = await contactHygieneService.previewHygiene(req.user.id);
				res.json({
					success: true,
					data: plan,
					meta: {
						timestamp: plan.calculation_timestamp,
						version: plan.engine_version,
					},
				});
			} catch (error) {
				console.error("Error previewing contact hygiene:", error);
				res.status(500).json({
					error_code: "CONTACT_HYGIENE_PREVIEW_FAILED",
					message: "Failed to analyze prospect duplicates",
					retryable: true,
				});
			}
		},
	);

	// Apply contact hygiene merge & soft-archival (idempotent transaction)
	app.post(
		"/api/agent/marketing/contact-hygiene/apply",
		requireAgent,
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}
				const headerKey =
					typeof req.headers["x-idempotency-key"] === "string"
						? req.headers["x-idempotency-key"]
						: undefined;
				const { idempotencyKey, dryRun, archiveTestContacts } = req.body ?? {};
				const { contactHygieneService } = await import(
					"../../services/contact-hygiene-service"
				);
				const result = await contactHygieneService.applyHygiene(req.user.id, {
					idempotencyKey: idempotencyKey || headerKey,
					dryRun: Boolean(dryRun),
					archiveTestContacts: Boolean(archiveTestContacts),
				});
				res.json({
					success: true,
					data: result,
					meta: {
						timestamp: result.calculation_timestamp,
						version: result.engine_version,
					},
				});
			} catch (error) {
				console.error("Error applying contact hygiene:", error);
				res.status(500).json({
					error_code: "CONTACT_HYGIENE_APPLY_FAILED",
					message: "Failed to merge and archive duplicate contacts",
					retryable: true,
				});
			}
		},
	);
}
