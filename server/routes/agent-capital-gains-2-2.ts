/* eslint-disable no-console */
import { Express } from "express";
import { storage } from "../storage";
import { db } from "../db";
import { requireAdmin, requireAgent } from "../middleware/roleMiddleware";
import * as schema from "@shared/schema";
import {
	eq,
	desc,
	sql,
	and,
	or,
	gte,
	lte,
	inArray,
	lt,
	count,
} from "drizzle-orm";
import { agentAppointments, prospectClients, portfolios, marketingCampaigns } from "@shared/schema";

/**
 * Hydrates WhatsApp marketing template text with variables and recipient personalization.
 */
function hydrateWhatsAppTemplate(
	templateKeyOrName: string,
	variables?: Record<string, string> | any[],
	recipientName?: string,
): string {
	const templateMap: Record<string, string> = {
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
	};

	let rawText = templateMap[templateKeyOrName];
	if (!rawText) {
		const matchedKey = Object.keys(templateMap).find(k =>
			templateKeyOrName.toLowerCase().includes(k.toLowerCase()) ||
			k.toLowerCase().includes(templateKeyOrName.toLowerCase())
		);
		rawText = matchedKey ? templateMap[matchedKey] : `FintekPro Advisory: ${templateKeyOrName.replace(/_/g, " ")}`;
	}

	let text = rawText;
	const name = recipientName || "Valued Client";
	text = text.replace(/\{\{customer_name\}\}/gi, name);
	text = text.replace(/\{\{director_name\}\}/gi, name);

	if (variables) {
		if (Array.isArray(variables)) {
			variables.forEach((val, i) => {
				text = text.replace(new RegExp(`\\{\\{${i + 1}\\}\\}`, "g"), String(val));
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

export function registerAgentCapitalGainPart2Part2Routes(app: Express): void {
	// Dry-run preview for omnichannel campaigns (reachability, opt-outs, 24h dupes, 7d cap, IST quiet hours)
	app.post("/api/agent/campaigns/preview", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}
			const { channel, templateKey, templateName, templateId, recipients, forceResend } =
				req.body ?? {};
			if (
				!channel ||
				!["whatsapp", "email", "sms"].includes(String(channel).toLowerCase()) ||
				!Array.isArray(recipients)
			) {
				return res.status(400).json({
					error_code: "INVALID_PREVIEW_REQUEST",
					message: "channel (whatsapp|email|sms) and recipients array are required",
					retryable: false,
				});
			}

			const { campaignDispatchService } = await import(
				"../services/campaign-dispatch-service"
			);
			const preview = await campaignDispatchService.previewCampaign({
				channel: String(channel).toLowerCase() as "whatsapp" | "email" | "sms",
				templateKey: String(templateKey || templateId || templateName || "default"),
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

	// Live progress polling endpoint for async/scheduled campaigns
	app.get("/api/agent/campaigns/:id/status", requireAgent, async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}
			const { campaignDispatchService } = await import(
				"../services/campaign-dispatch-service"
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
				"../services/campaign-dispatch-service"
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
				"../services/campaign-dispatch-service"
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
			const sanitizeMetaParam = (value: string, maxLen = 400): string =>
				value
					.replace(/[\r\n\t]+/g, " ")
					.replace(/ {5,}/g, " ")
					.trim()
					.slice(0, maxLen);

			const headerKey =
				typeof req.headers["x-idempotency-key"] === "string"
					? req.headers["x-idempotency-key"]
					: undefined;

			const [
				{ campaignDispatchService },
				{ whatsAppMarketingService, MARKETING_TEMPLATES },
			] = await Promise.all([
				import("../services/campaign-dispatch-service"),
				import("../services/whatsapp-marketing-service"),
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
							sanitizeMetaParam(recipientName, 80),
							sanitizeMetaParam(String(name || "New Year 2027"), 80),
							sanitizeMetaParam(personalizedMessage, 400),
						];

						if (isKnownTemplate) {
							const resolved =
								whatsAppMarketingService.resolveMetaTemplatePayload(
									targetKey,
									{ ...varRecord, customer_name: recipientName },
								);
							metaTemplateName = resolved.templateName;
							metaTemplateParams = resolved.templateParams.map((p, idx) =>
								sanitizeMetaParam(p, idx < 2 ? 80 : 400),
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
			console.error("Error sending WhatsApp campaign:", error);
			res.status(500).json({ error: "Failed to send WhatsApp campaign" });
		}
	});

	// Interactive Brokers API integration routes
	app.get("/api/ib/accounts", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const accounts = await storage.getIBAccounts(req.user.id);
			res.json({ accounts });
		} catch (error) {
			console.error("Error fetching IB accounts:", error);
			res.status(500).json({ error: "Failed to fetch IB accounts" });
		}
	});

	app.post("/api/ib/accounts", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const {
				accountNumber,
				host = "127.0.0.1",
				port = 7497,
				clientId,
			} = req.body;

			if (!accountNumber || !clientId) {
				return res
					.status(400)
					.json({ error: "Account number and client ID are required" });
			}

			const account = await storage.createIBAccount({
				userId: req.user!.id,
				accountNumber,
				host,
				port,
				clientId,
				status: "disconnected",
			} as any);

			res.json({ account });
		} catch (error) {
			console.error("Error creating IB account:", error);
			res.status(500).json({ error: "Failed to create IB account" });
		}
	});

	app.post("/api/ib/accounts/:id/connect", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const { id } = req.params;
			const account = await storage.getIBAccount(id);

			if (!account || account.userId !== req.user.id) {
				return res.status(404).json({ error: "IB account not found" });
			}

			if (!process.env.IBKR_GATEWAY_URL) {
				return res.status(501).json({
					error_code: "IBKR_GATEWAY_NOT_CONFIGURED",
					message: "Interactive Brokers gateway integration is not configured",
					retryable: false,
				});
			}

			const updatedAccount = await storage.updateIBAccountConnectionStatus(
				id,
				"connected",
				new Date(),
			);

			res.json({ account: updatedAccount });
		} catch (error) {
			console.error("Error connecting to IB account:", error);
			res.status(500).json({ error: "Failed to connect to IB account" });
		}
	});

	app.get("/api/ib/positions", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const { accountId } = req.query;
			const positions = await storage.getIBPositions(
				req.user.id,
				accountId as string,
			);
			res.json({ positions });
		} catch (error) {
			console.error("Error fetching IB positions:", error);
			res.status(500).json({ error: "Failed to fetch IB positions" });
		}
	});

	app.get("/api/ib/orders", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const { accountId } = req.query;
			const orders = await storage.getIBOrders(
				req.user.id,
				accountId as string,
			);
			res.json({ orders });
		} catch (error) {
			console.error("Error fetching IB orders:", error);
			res.status(500).json({ error: "Failed to fetch IB orders" });
		}
	});

	app.post("/api/ib/orders", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const {
				ibAccountId,
				symbol,
				action,
				quantity,
				orderType,
				price,
				timeInForce,
			} = req.body;

			if (!ibAccountId || !symbol || !action || !quantity || !orderType) {
				return res
					.status(400)
					.json({ error: "Missing required order parameters" });
			}

			// Verify account ownership
			const account = await storage.getIBAccount(ibAccountId);
			if (!account || account.userId !== req.user.id) {
				return res.status(404).json({ error: "IB account not found" });
			}

			if (!process.env.IBKR_GATEWAY_URL) {
				return res.status(501).json({
					error_code: "IBKR_GATEWAY_NOT_CONFIGURED",
					message: "Interactive Brokers order submission is not configured",
					retryable: false,
				});
			}

			const order = await storage.createIBOrder({
				userId: req.user!.id,
				ibAccountId,
				symbol,
				action,
				quantity,
				orderType,
				price,
				timeInForce: timeInForce || "DAY",
				status: "pending",
			} as any);

			res.json({ order });
		} catch (error) {
			console.error("Error creating IB order:", error);
			res.status(500).json({ error: "Failed to create IB order" });
		}
	});

	app.get("/api/ib/account-summary", async (req, res) => {
		try {
			if (!req.user) {
				return res.status(401).json({ error: "Authentication required" });
			}

			const { accountId } = req.query;
			const summaries = await storage.getIBAccountSummary(
				req.user.id,
				accountId as string,
			);
			res.json({ summaries });
		} catch (error) {
			console.error("Error fetching IB account summary:", error);
			res.status(500).json({ error: "Failed to fetch IB account summary" });
		}
	});

	// Supplier API endpoints
	app.get("/api/suppliers", requireAdmin, async (req, res) => {
		try {
			const suppliers = await storage.getAllSuppliers();
			res.json({ suppliers });
		} catch (error) {
			console.error("Error fetching suppliers:", error);
			res.status(500).json({ error: "Failed to fetch suppliers" });
		}
	});
}
