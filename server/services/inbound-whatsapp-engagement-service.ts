import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import {
	agentLeads,
	campaignRecipients,
	clientAgentRelationships,
	crmActivityLog,
	crmTasks,
	leadActivities,
	marketingCampaigns,
	prospectClients,
	prospectLeads,
	users,
} from "@shared/schema";
import {
	computePhoneHash,
	maskPhoneForLog,
	normalizePhoneLast10,
} from "../core/marketing-guardrails";
import { db } from "../db";
import { logger } from "../logger";
import type { MetaWebhookInboundMessage } from "./meta-whatsapp-service";

export interface InboundEngagementResult {
	processed: boolean;
	deduplicated: boolean;
	stageAdvanced: boolean;
	taskCreated: boolean;
	matchedOrigin?: string;
	agentId?: string | null;
	reason?: string;
}

const MAX_SEEN_IDS = 1000;

/**
 * Automates lead stage progression (new -> contacted) and partner follow-up task creation
 * when a prospect or client responds to a Meta WhatsApp message or taps a quick-reply CTA.
 */
class InboundWhatsAppEngagementService {
	private seenMessageIds = new Set<string>();

	/**
	 * Purpose: Keep a bounded in-memory set of recently processed Meta message IDs for fast replay suppression.
	 * Inputs: messageId - Meta wamid.
	 * Outputs: Void.
	 * Edge cases: Evicts oldest entry when size exceeds MAX_SEEN_IDS.
	 */
	private rememberMessageId(messageId: string): void {
		if (this.seenMessageIds.size >= MAX_SEEN_IDS) {
			const first = this.seenMessageIds.values().next().value;
			if (first) this.seenMessageIds.delete(first);
		}
		this.seenMessageIds.add(messageId);
	}

	/**
	 * Purpose: Process a non-opt-out inbound Meta WhatsApp message to advance CRM stages and create a follow-up task.
	 * Inputs: inbound - structured MetaWebhookInboundMessage from webhook parser.
	 * Outputs: InboundEngagementResult describing deduplication, stage progression, and task creation.
	 * Edge cases: Skips opt-outs, invalid phones, and duplicate wamid replays (in-memory + DB check).
	 *             Never logs raw phone numbers or message secrets.
	 */
	async processInboundMessage(
		inbound: MetaWebhookInboundMessage,
	): Promise<InboundEngagementResult> {
		const t0 = Date.now();
		if (inbound.isOptOut || inbound.intent === "opt_out") {
			return {
				processed: false,
				deduplicated: false,
				stageAdvanced: false,
				taskCreated: false,
				reason: "opt_out",
			};
		}

		const last10 = normalizePhoneLast10(inbound.from);
		if (!last10) {
			return {
				processed: false,
				deduplicated: false,
				stageAdvanced: false,
				taskCreated: false,
				reason: "invalid_phone",
			};
		}

		if (this.seenMessageIds.has(inbound.messageId)) {
			return {
				processed: false,
				deduplicated: true,
				stageAdvanced: false,
				taskCreated: false,
			};
		}

		try {
			// Durable idempotency guard against multi-instance or retried Meta webhooks
			const existingLog = await db
				.select({ id: crmActivityLog.id })
				.from(crmActivityLog)
				.where(
					and(
						eq(crmActivityLog.action, "whatsapp_inbound_reply"),
						eq(crmActivityLog.entityId, inbound.messageId),
					),
				)
				.limit(1);

			if (existingLog.length > 0) {
				this.rememberMessageId(inbound.messageId);
				return {
					processed: false,
					deduplicated: true,
					stageAdvanced: false,
					taskCreated: false,
				};
			}

			const now = new Date();
			const due24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
			const intent = inbound.intent || "general_reply";
			const safeSnippet = (inbound.text || inbound.buttonPayload || "WhatsApp reply")
				.replace(/\s+/g, " ")
				.trim()
				.slice(0, 140);
			const actionLabel =
				intent === "engaged_action" ? safeSnippet : "Reply Received";

			let resolvedAgentId: string | null = null;
			let matchedRegisteredUserId: string | null = null;
			let matchedOrigin = "unknown";
			let contactName = inbound.profileName?.trim() || "WhatsApp Contact";
			let stageAdvanced = false;

			// 1. Match hand-picked agent_leads
			const matchedAgentLeads = await db
				.select({
					id: agentLeads.id,
					agentId: agentLeads.agentId,
					name: agentLeads.name,
					stage: agentLeads.stage,
				})
				.from(agentLeads)
				.where(
					sql`RIGHT(REGEXP_REPLACE(COALESCE(${agentLeads.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
				)
				.limit(10);

			for (const lead of matchedAgentLeads) {
				if (!resolvedAgentId && lead.agentId) resolvedAgentId = lead.agentId;
				if (matchedOrigin === "unknown") {
					matchedOrigin = "agent_lead";
					if (lead.name?.trim()) contactName = lead.name.trim();
				}
				if (lead.stage === "new") {
					await db
						.update(agentLeads)
						.set({
							stage: "contacted",
							lastContactAt: now,
							nextFollowUpAt: due24h,
							updatedAt: now,
						})
						.where(eq(agentLeads.id, lead.id));
					stageAdvanced = true;
				} else if (lead.stage !== "converted" && lead.stage !== "lost") {
					await db
						.update(agentLeads)
						.set({
							lastContactAt: now,
							updatedAt: now,
						})
						.where(eq(agentLeads.id, lead.id));
				}
			}

			// 2. Match B2B / MCA prospect_leads across primary, secondary, tertiary mobiles
			const matchedB2bLeads = await db
				.select({
					id: prospectLeads.id,
					assignedTo: prospectLeads.assignedTo,
					companyName: prospectLeads.companyName,
					primaryContactName: prospectLeads.primaryContactName,
					status: prospectLeads.status,
				})
				.from(prospectLeads)
				.where(
					or(
						sql`RIGHT(REGEXP_REPLACE(COALESCE(${prospectLeads.primaryMobile}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
						sql`RIGHT(REGEXP_REPLACE(COALESCE(${prospectLeads.secondaryMobile}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
						sql`RIGHT(REGEXP_REPLACE(COALESCE(${prospectLeads.tertiaryMobile}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
					),
				)
				.limit(10);

			for (const b2b of matchedB2bLeads) {
				if (!resolvedAgentId && b2b.assignedTo) resolvedAgentId = b2b.assignedTo;
				if (matchedOrigin === "unknown") {
					matchedOrigin = "prospect_lead";
					contactName =
						b2b.primaryContactName?.trim() ||
						b2b.companyName?.trim() ||
						contactName;
				}
				if (b2b.status === "new") {
					await db
						.update(prospectLeads)
						.set({
							status: "contacted",
							lastContactedAt: now,
							nextFollowUpAt: due24h,
							updatedAt: now,
						})
						.where(eq(prospectLeads.id, b2b.id));
					stageAdvanced = true;
				} else if (b2b.status !== "converted" && b2b.status !== "rejected") {
					await db
						.update(prospectLeads)
						.set({
							lastContactedAt: now,
							updatedAt: now,
						})
						.where(eq(prospectLeads.id, b2b.id));
				}

				await db
					.insert(leadActivities)
					.values({
						leadId: b2b.id,
						activityType: "whatsapp",
						subject: "Inbound WhatsApp Reply",
						description: `Inbound WhatsApp ${intent === "engaged_action" ? "quick-reply" : "message"}: "${safeSnippet}"`,
						outcome:
							intent === "engaged_action" ? "callback_requested" : "successful",
						nextAction: "Partner follow-up call within 24h",
						nextActionDate: due24h,
						performedBy: b2b.assignedTo ?? null,
					})
					.catch(() => {});
			}

			// 3. Match active prospect_clients (soft-archived rows excluded)
			const matchedProspectClients = await db
				.select({
					id: prospectClients.id,
					agentId: prospectClients.agentId,
					name: prospectClients.name,
					state: prospectClients.state,
				})
				.from(prospectClients)
				.where(
					and(
						ne(prospectClients.state, "inactive"),
						sql`RIGHT(REGEXP_REPLACE(COALESCE(${prospectClients.mobile}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
					),
				)
				.limit(10);

			for (const pc of matchedProspectClients) {
				if (!resolvedAgentId && pc.agentId) resolvedAgentId = pc.agentId;
				if (matchedOrigin === "unknown") {
					matchedOrigin = "prospect_client";
					if (pc.name?.trim()) contactName = pc.name.trim();
				}
				if (pc.state === "prospect") {
					await db
						.update(prospectClients)
						.set({
							state: "invited",
							updatedAt: now,
						})
						.where(eq(prospectClients.id, pc.id));
					stageAdvanced = true;
				}
			}

			// 4. Match registered users
			const [matchedUser] = await db
				.select({
					id: users.id,
					agentId: users.agentId,
					firstName: users.firstName,
					lastName: users.lastName,
				})
				.from(users)
				.where(
					sql`RIGHT(REGEXP_REPLACE(COALESCE(${users.mobile}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
				)
				.limit(1);

			if (matchedUser) {
				matchedRegisteredUserId = matchedUser.id;
				if (matchedOrigin === "unknown") {
					matchedOrigin = "client";
					const fullName = [matchedUser.firstName, matchedUser.lastName]
						.filter(Boolean)
						.join(" ")
						.trim();
					if (fullName) contactName = fullName;
				}
				if (!resolvedAgentId && matchedUser.agentId) {
					resolvedAgentId = matchedUser.agentId;
				}
				if (!resolvedAgentId) {
					const [rel] = await db
						.select({ agentId: clientAgentRelationships.agentId })
						.from(clientAgentRelationships)
						.where(
							and(
								eq(clientAgentRelationships.clientId, matchedUser.id),
								eq(clientAgentRelationships.isActive, true),
							),
						)
						.limit(1);
					if (rel?.agentId) resolvedAgentId = rel.agentId;
				}
			}

			// 5. Fallback owner attribution via outbound campaign reply context or phone hash
			if (!resolvedAgentId && inbound.contextMessageId) {
				const [rec] = await db
					.select({ campaignId: campaignRecipients.campaignId })
					.from(campaignRecipients)
					.where(
						eq(campaignRecipients.externalMessageId, inbound.contextMessageId),
					)
					.limit(1);
				if (rec?.campaignId) {
					const [camp] = await db
						.select({ createdBy: marketingCampaigns.createdBy })
						.from(marketingCampaigns)
						.where(eq(marketingCampaigns.id, rec.campaignId))
						.limit(1);
					if (camp?.createdBy) resolvedAgentId = camp.createdBy;
				}
			}

			if (!resolvedAgentId) {
				const phoneHash = computePhoneHash(inbound.from);
				if (phoneHash) {
					const recentCampaigns = await db
						.select({
							createdBy: marketingCampaigns.createdBy,
							customFilters: marketingCampaigns.customFilters,
						})
						.from(marketingCampaigns)
						.where(eq(marketingCampaigns.campaignType, "whatsapp"))
						.orderBy(desc(marketingCampaigns.createdAt))
						.limit(20);
					const matchedCamp = recentCampaigns.find((c) => {
						const cf = c.customFilters as Record<string, unknown> | null;
						return (
							cf &&
							Array.isArray(cf.contactHashes) &&
							cf.contactHashes.includes(phoneHash) &&
							typeof c.createdBy === "string"
						);
					});
					if (matchedCamp?.createdBy) resolvedAgentId = matchedCamp.createdBy;
				}
			}

			let taskCreated = false;
			if (resolvedAgentId) {
				await db.insert(crmTasks).values({
					agentId: resolvedAgentId,
					clientId: matchedRegisteredUserId,
					title: `WhatsApp Follow-Up: ${contactName} (${actionLabel})`,
					description: `Inbound WhatsApp ${intent === "engaged_action" ? "quick-reply" : "message"}: "${safeSnippet}".${stageAdvanced ? " Lead automatically moved to Contacted." : ""}`,
					type: "follow_up",
					priority: intent === "engaged_action" ? "high" : "medium",
					status: "pending",
					dueDate: due24h,
					tags: [
						"whatsapp_inbound",
						intent,
						`wamid:${inbound.messageId}`,
					],
				});
				taskCreated = true;

				await db.insert(crmActivityLog).values({
					agentId: resolvedAgentId,
					clientId: matchedRegisteredUserId,
					activityType: "interaction",
					action: "whatsapp_inbound_reply",
					entityId: inbound.messageId,
					entityType: matchedOrigin,
					summary: `Inbound WhatsApp ${intent}: "${safeSnippet}"`,
					metadata: {
						intent,
						stageAdvanced,
						maskedFrom: maskPhoneForLog(inbound.from),
						source: "system",
					},
				});
			}

			this.rememberMessageId(inbound.messageId);

			logger.info("[InboundWhatsApp] Engagement processed", {
				event: "WA_INBOUND_ENGAGEMENT_PROCESSED",
				user_id: resolvedAgentId ?? "unassigned",
				mobile: maskPhoneForLog(inbound.from),
				intent,
				matchedOrigin,
				stageAdvanced,
				taskCreated,
				latency_ms: Date.now() - t0,
				status: "success",
			});

			return {
				processed: true,
				deduplicated: false,
				stageAdvanced,
				taskCreated,
				matchedOrigin,
				agentId: resolvedAgentId,
			};
		} catch (err: unknown) {
			logger.error("[InboundWhatsApp] Failed processing inbound engagement", {
				event: "WA_INBOUND_ENGAGEMENT_ERROR",
				mobile: maskPhoneForLog(inbound.from),
				error: err instanceof Error ? err.message : String(err),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return {
				processed: false,
				deduplicated: false,
				stageAdvanced: false,
				taskCreated: false,
				reason: "error",
			};
		}
	}
}

export const inboundWhatsAppEngagementService =
	new InboundWhatsAppEngagementService();
