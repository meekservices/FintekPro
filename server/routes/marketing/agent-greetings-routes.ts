/* eslint-disable no-console */
import type { Express, Request, Response } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
	agentLeads,
	dailyPicks,
	leadActivities,
	prospectClients,
	prospectProposals,
	users,
} from "@shared/schema";
import { prospectLeads } from "@shared/schema/crm";
import { db } from "../../db";
import { lintMarketingCopy } from "../../core/marketing-guardrails";
import { emailService } from "../../email-service";
import { campaignDispatchService } from "../../services/campaign-dispatch-service";
import { unifiedAudienceService } from "../../services/unified-audience-service";
import { whatsappDispatcher } from "../../services/whatsapp-dispatcher";
import { getAppBaseUrl } from "../../utils/app-url";
import { apiResponse } from "../../utils/responses";
import {
	generateFestivalEmailHtml,
	getFestivalData,
	sanitizeMetaTemplateParam,
} from "./festival-helpers";

/**
 * Purpose: Register all Agent/Partner festival greeting, contact email editing, and daily-pick sharing routes.
 * Inputs: app - Express application instance.
 * Outputs: Void.
 * Edge cases: Delegates audience loading to UnifiedAudienceService and logs WhatsApp deliveries into campaign_recipients.
 */
export function registerAgentGreetingRoutes(app: Express): void {
	/**
	 * Get agent's unified audience for Festival Greetings / Pick Sharing
	 */
	app.get(
		"/api/agent/marketing/clients",
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}

				const unified = await unifiedAudienceService.getAgentAudience(
					req.user.id,
					{
						includeProspects: true,
						includeProposals: true,
						respectRegisteredOptOut: true,
					},
				);

				res.json(
					unified.map((m) => ({
						id: m.id,
						name: m.name,
						email: m.email || null,
						phone: m.phone || null,
						status: m.status,
						source:
							m.origin === "client"
								? ("client" as const)
								: ("prospect" as const),
					})),
				);
			} catch (error) {
				console.error("Error fetching agent clients:", error);
				return apiResponse.serverError(res, "Failed to fetch clients");
			}
		},
	);

	/**
	 * POST /api/agent/marketing/upload-greeting-image
	 * Accepts { imageBase64, festivalId }, stores in public object storage, returns { url }
	 */
	app.post(
		"/api/agent/marketing/upload-greeting-image",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { imageBase64, festivalId } = req.body;
				if (!imageBase64 || !festivalId) {
					return res
						.status(400)
						.json({ error: "imageBase64 and festivalId are required" });
				}

				const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
				const buffer = Buffer.from(base64Data, "base64");

				const publicSearchPaths = (process.env.PUBLIC_OBJECT_SEARCH_PATHS || "")
					.split(",")
					.map((p) => p.trim())
					.filter(Boolean);
				if (publicSearchPaths.length === 0) {
					return res
						.status(500)
						.json({ error: "Object storage not configured" });
				}

				const publicPath = publicSearchPaths[0];
				const parts = publicPath.replace(/^\//, "").split("/");
				const bucketName = parts[0];
				const objectPrefix = parts.slice(1).join("/");

				const { objectStorageClient } = await import("../../objectStorage");
				const fileName = `greetings/${festivalId}-${req.user.id}-${Date.now()}.png`;
				const objectName = objectPrefix
					? `${objectPrefix}/${fileName}`
					: fileName;

				const bucket = objectStorageClient.bucket(bucketName);
				const file = bucket.file(objectName);
				await file.save(buffer, { metadata: { contentType: "image/png" } });

				const appUrl = getAppBaseUrl();
				const url = `${appUrl}/api/objects/public/${fileName}`;

				res.json({ success: true, url });
			} catch (error) {
				console.error("Error uploading greeting image:", error);
				res.status(500).json({ error: "Failed to upload greeting image" });
			}
		},
	);

	/**
	 * POST /api/agent/marketing/send-greetings
	 * Dispatches festival greetings via Meta Cloud API WhatsApp and/or Workspace Email with opt-out & webhook ledger tracking
	 */
	app.post(
		"/api/agent/marketing/send-greetings",
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}

				const { festivalId, clientIds, channel, customMessage, imageUrl } =
					req.body;

				const validClientIds: string[] = Array.isArray(clientIds)
					? clientIds.filter(
							(id): id is string =>
								typeof id === "string" && id.trim().length > 0,
						)
					: [];

				if (!festivalId || validClientIds.length === 0) {
					return apiResponse.badRequest(
						res,
						"Festival ID and client IDs are required",
					);
				}

				if (typeof customMessage === "string" && customMessage.trim()) {
					const sebiLint = lintMarketingCopy({
						body: customMessage,
						channel: "whatsapp",
						isPromotional: true,
					});
					if (!sebiLint.passed) {
						return res.status(422).json({
							success: false,
							error_code: "SEBI_COMPLIANCE_VIOLATION",
							message: "Greeting message blocked by SEBI compliance linter",
							retryable: false,
							data: { sebiLint },
						});
					}
				}

				const [
					userRows,
					leadsRows,
					prospectsRows,
					agentLeadRows,
					proposalRows,
				] = await Promise.all([
					db
						.select({
							id: users.id,
							firstName: users.firstName,
							lastName: users.lastName,
							email: users.email,
							mobile: users.mobile,
							marketingConsent: users.marketingConsent,
						})
						.from(users)
						.where(inArray(users.id, validClientIds)),
					db
						.select({
							id: prospectLeads.id,
							companyName: prospectLeads.companyName,
							primaryEmail: prospectLeads.primaryEmail,
							primaryMobile: prospectLeads.primaryMobile,
						})
						.from(prospectLeads)
						.where(inArray(prospectLeads.id, validClientIds)),
					db
						.select({
							id: prospectClients.id,
							name: prospectClients.name,
							email: prospectClients.email,
							mobile: prospectClients.mobile,
						})
						.from(prospectClients)
						.where(inArray(prospectClients.id, validClientIds)),
					db
						.select({
							id: agentLeads.id,
							name: agentLeads.name,
							email: agentLeads.email,
							phone: agentLeads.phone,
						})
						.from(agentLeads)
						.where(inArray(agentLeads.id, validClientIds)),
					db
						.select({
							id: prospectProposals.id,
							prospectName: prospectProposals.prospectName,
							prospectEmail: prospectProposals.prospectEmail,
							prospectMobile: prospectProposals.prospectMobile,
						})
						.from(prospectProposals)
						.where(inArray(prospectProposals.id, validClientIds)),
				]);

				const clients = [
					...userRows
						.filter((u) => u.marketingConsent !== false)
						.map((u) => ({
							id: u.id,
							name:
								[u.firstName, u.lastName].filter(Boolean).join(" ").trim() ||
								"Valued Client",
							email: u.email || null,
							phone: u.mobile || null,
						})),
					...leadsRows.map((p) => ({
						id: p.id,
						name: p.companyName || "Valued Client",
						email: p.primaryEmail || null,
						phone: p.primaryMobile || null,
					})),
					...prospectsRows.map((p) => ({
						id: p.id,
						name: p.name || "Valued Client",
						email: p.email || null,
						phone: p.mobile || null,
					})),
					...agentLeadRows.map((l) => ({
						id: l.id,
						name: l.name || "Valued Client",
						email: l.email || null,
						phone: l.phone || null,
					})),
					...proposalRows.map((p) => ({
						id: p.id,
						name: p.prospectName || "Valued Client",
						email: p.prospectEmail || null,
						phone: p.prospectMobile || null,
					})),
				];

				if (clients.length === 0) {
					return apiResponse.badRequest(res, "No valid clients found");
				}

				const emailClients = clients.filter((c) => c.email);
				const resolvedChannel =
					channel === "email" || channel === "whatsapp" || channel === "both"
						? channel
						: "whatsapp";

				console.log(
					`📧 Agent ${req.user.id} sending ${festivalId} greetings to ${clients.length} contacts via ${resolvedChannel}`,
				);

				let metaSent = 0;
				let irisSent = 0;
				let twilioSent = 0;
				let emailSent = 0;
				let failedCount = 0;
				let optOutSkipped = 0;
				const zohoCampaignKey: string | null = null;

				const [agent] = await db
					.select({
						firstName: users.firstName,
						lastName: users.lastName,
					})
					.from(users)
					.where(eq(users.id, req.user.id))
					.limit(1);
				const agentName =
					[agent?.firstName, agent?.lastName].filter(Boolean).join(" ") ||
					(req.user as { username?: string })?.username ||
					"Your Financial Advisor";
				const festivalData = getFestivalData(festivalId);

				if (
					(resolvedChannel === "email" || resolvedChannel === "both") &&
					emailClients.length > 0
				) {
					try {
						const htmlContent = generateFestivalEmailHtml({
							festivalName: festivalData.name,
							festivalEmoji: festivalData.emoji,
							message: customMessage || festivalData.message,
							agentName,
							gradient: festivalData.gradient,
							primaryColor: festivalData.primaryColor,
						});

						const subject = `${festivalData.emoji} Happy ${festivalData.name} from ${agentName}!`;
						for (const c of emailClients) {
							if (!c.email) continue;
							const ok = await emailService.sendEmail({
								to: c.email,
								subject,
								html: htmlContent,
							});
							if (ok) emailSent++;
							else failedCount++;
						}
					} catch (emailErr) {
						console.warn(
							"⚠️ Workspace email dispatch failed for festival greetings:",
							emailErr,
						);
						failedCount += emailClients.length;
					}
				}

				const greetingRecipientResults: Array<{
					userId?: string | null;
					phone?: string | null;
					email?: string | null;
					success: boolean;
					externalMessageId?: string | null;
					errorCode?: string | null;
					errorMessage?: string | null;
				}> = [];

				if (resolvedChannel === "whatsapp" || resolvedChannel === "both") {
					const optedOutHashes =
						await campaignDispatchService.loadOptedOutHashes("whatsapp");
					const festivalTemplate =
						process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
						"fintekpro_festival_greeting";
					const currentYear = new Date().getFullYear();
					const occasionLabel = festivalData.name.includes(String(currentYear))
						? festivalData.name
						: `${festivalData.name} ${currentYear}`;
					const greetingText =
						customMessage ||
						`${festivalData.message} Warm wishes from ${agentName}.`;

					const waEligibleClients = clients.filter((c) => {
						if (!c.phone?.trim() || c.phone.startsWith("+XXXX")) return false;
						if (
							campaignDispatchService.isPhoneOptedOut(c.phone, optedOutHashes)
						) {
							optOutSkipped += 1;
							return false;
						}
						return true;
					});

					const dispatchList = waEligibleClients.map((c) => ({
						mobile: c.phone!.trim(),
						message: `${festivalData.emoji} ${greetingText}`,
						category: "FESTIVAL_GREETING" as const,
						agentName,
						mediaUrl: imageUrl || undefined,
						metaTemplateName: festivalTemplate,
						metaTemplateParams: [
							sanitizeMetaTemplateParam(c.name || "Valued Client", 80),
							sanitizeMetaTemplateParam(occasionLabel, 80),
							sanitizeMetaTemplateParam(greetingText, 400),
						],
					}));

					const bulk = await whatsappDispatcher.sendBulk(dispatchList);
					metaSent = bulk.metaSent;
					irisSent = bulk.irisSent;
					twilioSent = bulk.twilioSent;
					failedCount += bulk.failed;

					bulk.results.forEach((r, idx) => {
						const target = waEligibleClients[idx];
						greetingRecipientResults.push({
							userId: target?.id ?? null,
							phone: target?.phone ?? null,
							email: target?.email ?? null,
							success: r.success,
							externalMessageId: r.messageId || r.messageSid || null,
							errorCode: r.metaErrorCode || r.irisErrorCode || null,
							errorMessage: r.error || null,
						});
					});
				}

				const sentCount = metaSent + irisSent + twilioSent + emailSent;
				if (greetingRecipientResults.length > 0) {
					void campaignDispatchService.recordGreetingLedger({
						userId: req.user.id,
						festivalId,
						festivalName: festivalData.name,
						channel: resolvedChannel,
						sentCount,
						failedCount,
						recipientResults: greetingRecipientResults,
					});
				}

				console.log(
					`📱 Festival greetings [${festivalId}] via ${resolvedChannel}: meta=${metaSent} iris=${irisSent} twilio=${twilioSent} email=${emailSent} failed=${failedCount} optOutSkipped=${optOutSkipped}`,
				);

				const leadIdForLog = leadsRows[0]?.id ?? null;
				if (leadIdForLog) {
					try {
						await db.insert(leadActivities).values({
							leadId: leadIdForLog,
							activityType: "festival_greeting",
							subject: `${festivalId} Greetings Sent`,
							description: `Sent ${festivalId} festival greetings to ${sentCount} clients via ${resolvedChannel}`,
							performedBy: req.user.id,
						});
					} catch (_logErr) {
						/* non-fatal */
					}
				}

				res.json({
					success: true,
					message: `Festival greetings sent to ${sentCount} clients`,
					sentCount,
					zohoCampaignKey,
					channel: resolvedChannel,
					metaSent,
					irisSent,
					twilioSent,
					emailSent,
					optOutSkipped,
					failedCount,
					meta: {
						timestamp: new Date().toISOString(),
						version: "2.2.0",
					},
				});
			} catch (error) {
				console.error("Error sending agent greetings:", error);
				return apiResponse.serverError(res, "Failed to send greetings");
			}
		},
	);

	/**
	 * PATCH /api/agent/marketing/contacts/:id/email
	 * Update email for an agent lead, wizard prospect, or assigned B2B lead
	 */
	app.patch(
		"/api/agent/marketing/contacts/:id/email",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { id } = req.params;
				const { email, source } = req.body;

				if (!email || !source) {
					return apiResponse.badRequest(res, "email and source are required");
				}
				const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
				if (!emailRegex.test(email)) {
					return apiResponse.badRequest(res, "Invalid email format");
				}

				const [agentLeadUpdated, prospectUpdated, b2bUpdated] =
					await Promise.all([
						db
							.update(agentLeads)
							.set({ email, updatedAt: new Date() })
							.where(
								and(eq(agentLeads.id, id), eq(agentLeads.agentId, req.user.id)),
							)
							.returning({ id: agentLeads.id }),
						db
							.update(prospectClients)
							.set({ email, updatedAt: new Date() })
							.where(
								and(
									eq(prospectClients.id, id),
									eq(prospectClients.agentId, req.user.id),
								),
							)
							.returning({ id: prospectClients.id }),
						db
							.update(prospectLeads)
							.set({ primaryEmail: email, updatedAt: new Date() })
							.where(
								and(
									eq(prospectLeads.id, id),
									eq(prospectLeads.assignedTo, req.user.id),
								),
							)
							.returning({ id: prospectLeads.id }),
					]);

				const updatedCount =
					agentLeadUpdated.length + prospectUpdated.length + b2bUpdated.length;
				if (updatedCount === 0) {
					return apiResponse.notFound(res, "Contact not found for this agent");
				}

				res.json({ success: true, email });
			} catch (error) {
				console.error("Error updating contact email:", error);
				return apiResponse.serverError(res, "Failed to update email");
			}
		},
	);

	/**
	 * GET /api/agent/marketing/greeting-history
	 * Returns the agent's festival greeting send history from leadActivities
	 */
	app.get(
		"/api/agent/marketing/greeting-history",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const rows = await db
					.select()
					.from(leadActivities)
					.where(
						and(
							eq(leadActivities.performedBy, req.user.id),
							eq(leadActivities.activityType, "festival_greeting"),
						),
					)
					.orderBy(desc(leadActivities.createdAt))
					.limit(50);

				const history = rows.map((r) => {
					const descMatch =
						r.description?.match(
							/^Sent (\S+) festival greetings to (\d+) .* via (\S+)/,
						) || [];
					return {
						id: r.id,
						festivalId: descMatch[1] || "unknown",
						clientCount: Number.parseInt(descMatch[2] || "0", 10),
						channel: descMatch[3] || "email",
						sentAt: r.createdAt,
						description: r.description,
					};
				});

				res.json(history);
			} catch (error) {
				console.error("Error fetching greeting history:", error);
				return apiResponse.serverError(res, "Failed to fetch greeting history");
			}
		},
	);

	/**
	 * POST /api/agent/marketing/share-pick
	 * Bulk-share a daily pick with selected clients/prospects via email or WhatsApp
	 */
	app.post(
		"/api/agent/marketing/share-pick",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { pickId, clientIds, channel } = req.body;
				const validClientIds: string[] = Array.isArray(clientIds)
					? clientIds.filter(
							(id): id is string =>
								typeof id === "string" && id.trim().length > 0,
						)
					: [];

				if (!pickId || validClientIds.length === 0 || !channel) {
					return apiResponse.badRequest(
						res,
						"pickId, clientIds and channel are required",
					);
				}

				const [pick] = await db
					.select()
					.from(dailyPicks)
					.where(eq(dailyPicks.id, Number.parseInt(String(pickId), 10)))
					.limit(1);

				if (!pick) return apiResponse.badRequest(res, "Pick not found");

				const [leadsRows, prospectsRows, agentLeadRows] = await Promise.all([
					db
						.select({
							id: prospectLeads.id,
							companyName: prospectLeads.companyName,
							primaryEmail: prospectLeads.primaryEmail,
							primaryMobile: prospectLeads.primaryMobile,
						})
						.from(prospectLeads)
						.where(inArray(prospectLeads.id, validClientIds)),
					db
						.select({
							id: prospectClients.id,
							name: prospectClients.name,
							email: prospectClients.email,
							mobile: prospectClients.mobile,
						})
						.from(prospectClients)
						.where(inArray(prospectClients.id, validClientIds)),
					db
						.select({
							id: agentLeads.id,
							name: agentLeads.name,
							email: agentLeads.email,
							phone: agentLeads.phone,
						})
						.from(agentLeads)
						.where(inArray(agentLeads.id, validClientIds)),
				]);

				const contacts = [
					...leadsRows.map((p) => ({
						id: p.id,
						name: p.companyName || "",
						email: p.primaryEmail,
						phone: p.primaryMobile,
						source: "client",
					})),
					...prospectsRows.map((p) => ({
						id: p.id,
						name: p.name || "",
						email: p.email,
						phone: p.mobile,
						source: "prospect",
					})),
					...agentLeadRows.map((l) => ({
						id: l.id,
						name: l.name || "",
						email: l.email,
						phone: l.phone,
						source: "prospect",
					})),
				];

				if (contacts.length === 0)
					return apiResponse.badRequest(res, "No valid contacts found");

				const direction =
					pick.recoPrice && pick.targetPrice
						? pick.targetPrice > pick.recoPrice
							? "BUY"
							: "SELL"
						: "BUY";
				const upside =
					pick.recoPrice && pick.targetPrice
						? (
								((Number(pick.targetPrice) - Number(pick.recoPrice)) /
									Number(pick.recoPrice)) *
								100
							).toFixed(1)
						: null;

				let sentCount = 0;
				let whatsappUrl: string | null = null;

				if (channel === "whatsapp") {
					const appUrl = getAppBaseUrl();
					const category = pick.category || "listed_stocks";
					let title = `📊 *Stock Pick: ${pick.symbol || pick.instrumentName}*`;
					let executionPartner = "Upstox (NSE / BSE)";
					let pricingLine = `Entry: ₹${pick.recoPrice} | Target: ₹${pick.targetPrice} | Stop: ₹${pick.stoplossPrice}`;
					let linkUrl = `${appUrl}/agent/picks`;

					if (category === "mutual_funds" || category === "fixed_deposits") {
						title = `📈 *Fund Advisory: ${pick.instrumentName || pick.symbol}*`;
						executionPartner = "KFintech IRIS";
						pricingLine = pick.recoPrice
							? `NAV: ₹${pick.recoPrice}`
							: "SIP / Lumpsum eligible";
						linkUrl = `${appUrl}/agent/mutual-funds`;
					} else if (category === "global_stocks") {
						title = `🌎 *US Global Equity Pick: ${pick.symbol || pick.instrumentName}*`;
						executionPartner = "Alpaca Markets (US LRS Route)";
						pricingLine = `Entry: $${pick.recoPrice} | Target: $${pick.targetPrice} | Stop: $${pick.stoplossPrice}`;
						linkUrl = `${appUrl}/agent/picks`;
					}

					const text = [
						title,
						`Execution Provider: ${executionPartner}`,
						`Direction: ${direction}`,
						upside ? `Target Upside: ${upside}%` : null,
						pricingLine,
						pick.rationale
							? `Rationale: ${pick.rationale.slice(0, 200)}`
							: null,
						`\n_Shared by your financial advisor via FintekPro_`,
						`_Statutory Disclaimer: Investments are subject to market risks. Read all related offer documents carefully._`,
						`\n🔗 View details: ${linkUrl}`,
					]
						.filter(Boolean)
						.join("\n");
					whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
					sentCount = contacts.length;
				} else {
					const emailContacts = contacts.filter((c) => c.email);
					sentCount = emailContacts.length;
				}

				const leadContact = leadsRows[0];
				if (leadContact) {
					try {
						await db.insert(leadActivities).values({
							leadId: leadContact.id,
							activityType: "pick_share",
							subject: `Pick shared: ${pick.symbol || pick.instrumentName}`,
							description: `Shared ${direction} pick for ${pick.symbol || pick.instrumentName} with ${sentCount} contacts via ${channel}`,
							performedBy: req.user.id,
						});
					} catch (_logErr) {
						/* non-fatal */
					}
				}

				res.json({ success: true, sentCount, whatsappUrl, channel });
			} catch (error) {
				console.error("Error sharing pick:", error);
				return apiResponse.serverError(res, "Failed to share pick");
			}
		},
	);
}
