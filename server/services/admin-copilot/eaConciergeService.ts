/**
 * eaConciergeService.ts — Clara-EA Executive Assistant Concierge & Booking Service
 *
 * Purpose:
 *   Powers Admin control of Clara as an Executive Assistant (Clara-EA):
 *   - Unified EA Overview (Gmail drafts, upcoming meetings, support tickets, travel/booking queue)
 *   - Structured booking & concierge drafts (flights, trains, hotels, cabs, client appointments,
 *     executive meetings, event tickets) stored via Drizzle ORM in `ai_admin_tasks`
 *     with `source = "clara_ea_concierge"`.
 *
 * FASP-AI v1.0 & GCR v1.0 Compliance:
 *   - Decision Support Only: Clara-EA prepares itineraries, meeting drafts, and checklists.
 *   - NEVER purchases tickets, charges cards, or sends external invites autonomously.
 *   - Every response includes: engine_version, calculation_timestamp, confidence_score,
 *     factors_considered, model_version.
 *   - Structured logs: { event, user_id, latency_ms, status }
 */

import { db } from "../../db";
import {
	aiAdminTasks,
	aiEmailClassifications,
	aiMeetingActions,
	aiDeskTicketActions,
} from "@shared/schema/admin-copilot";
import {
	userBankAccounts,
	userDematAccounts,
	comprehensiveHoldings,
	aaConsentSessions,
} from "@shared/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { auditLog, logCopilotEvent } from "../../logger";
import { googleWorkspaceAuth } from "../google-workspace-auth";
import { scheduleMeeting } from "./meetingAgent";

export type ConciergeBookingType =
	| "flight"
	| "train"
	| "hotel"
	| "cab_transfer"
	| "client_appointment"
	| "executive_meeting"
	| "event_ticket";

export interface ConciergeRequestInput {
	bookingType: ConciergeBookingType;
	title: string;
	travelerOrClient: string;
	origin?: string;
	destination?: string;
	scheduledDate: string; // ISO date/datetime
	returnDate?: string;
	budgetInr?: number;
	attendeeEmails?: string[];
	preferences?: string;
	priority?: "critical" | "high" | "medium" | "low";
}

export interface ConciergeBookingRecord {
	id: string;
	title: string;
	bookingType: ConciergeBookingType;
	travelerOrClient: string;
	origin?: string;
	destination?: string;
	scheduledDate: string;
	returnDate?: string;
	budgetInr?: number;
	attendeeEmails: string[];
	preferences?: string;
	checklist: string[];
	priority: string;
	status: string;
	approvalStatus: string;
	linkedMeetingId?: string | null;
	confidenceScore: number;
	modelVersion: string;
	createdAt: string;
	updatedAt: string;
}

export interface EaExecutiveOverview {
	engine_version: string;
	calculation_timestamp: string;
	workspaceStatus: ReturnType<typeof googleWorkspaceAuth.getHealthStatus>;
	metrics: {
		pendingEmailDrafts: number;
		urgentEmails: number;
		sentEmailReplies: number;
		draftMeetings: number;
		scheduledMeetings: number;
		openDeskTickets: number;
		pendingConciergeBookings: number;
		confirmedConciergeBookings: number;
	};
	guardrails: {
		autoSendEmails: false;
		autoBookPayments: false;
		twoStepConfirmationRequired: true;
		policy: string;
	};
}

export interface EaFinancialBriefing {
	engine_version: string;
	calculation_timestamp: string;
	model_version: string;
	confidence_score: number;
	factors_considered: string[];
	accessMode: "READ_ONLY";
	guardrails: {
		canExecuteTrades: false;
		canInitiateTransfers: false;
		canPledgeOrDebitDemat: false;
		disclaimer: string;
	};
	bankAccounts: Array<{
		id: string;
		bankName: string;
		maskedAccountNumber: string;
		ifscCode: string;
		accountType: string;
		isPrimary: boolean;
		isVerified: boolean;
		verificationStatus: string;
	}>;
	dematAccounts: Array<{
		id: string;
		depositoryType: string;
		dpName: string;
		brokerName: string | null;
		maskedDematNumber: string;
		isDefaultForEquity: boolean;
		isActive: boolean;
	}>;
	holdingsSummary: {
		totalHoldingsCount: number;
		totalMarketValueInr: number;
		totalInvestedValueInr: number;
		totalGainLossInr: number;
		totalGainLossPct: number;
		asOfDate: string | null;
		topHoldings: Array<{
			symbol: string;
			assetName: string;
			assetType: string;
			quantity: number;
			marketValueInr: number;
			gainLossPct: number;
			dataSource: string;
		}>;
	};
	accountAggregator: {
		activeConsents: number;
		latestProvider: string | null;
		latestStatus: string | null;
		lastDataFetchAt: string | null;
		expiresAt: string | null;
		assetTypes: string[];
	};
	alerts: Array<{
		severity: "info" | "warning";
		category: "bank" | "demat" | "aa_consent";
		message: string;
	}>;
	warnings: string[];
}

const ENGINE_VERSION = "clara-ea-concierge@1.0";
const MODEL_VERSION = "Clara-EA Core v3.0";
const CONCIERGE_SOURCE = "clara_ea_concierge";
const LEGACY_CONCIERGE_SOURCE = "iris_ea_concierge";
const CONCIERGE_SOURCES = [CONCIERGE_SOURCE, LEGACY_CONCIERGE_SOURCE];

function buildDeterministicChecklist(input: ConciergeRequestInput): string[] {
	switch (input.bookingType) {
		case "flight":
			return [
				`Verify traveler ID & GST invoice details for ${input.travelerOrClient}`,
				`Compare refundable corporate fares (${input.origin || "Origin"} -> ${input.destination || "Destination"})`,
				"Block calendar travel buffer (2h pre-departure, 1h post-arrival)",
				"Await Admin confirmation before payment & ticket issuance",
			];
		case "train":
			return [
				`Confirm preferred class (1A/2A/Executive Chair) for ${input.travelerOrClient}`,
				`Check IRCTC availability (${input.origin || "Origin"} -> ${input.destination || "Destination"})`,
				"Await Admin confirmation before ticket booking",
			];
		case "hotel":
			return [
				`Shortlist corporate-policy hotels near ${input.destination || "destination"}`,
				"Verify GST billing & free cancellation window",
				"Await Admin confirmation before room reservation",
			];
		case "client_appointment":
		case "executive_meeting":
			return [
				"Verify Admin & attendee calendar availability",
				"Generate AI meeting agenda & pre-read brief",
				"Await Admin 2-step approval before sending Google Calendar/Meet invite",
			];
		case "cab_transfer":
			return [
				`Schedule pickup from ${input.origin || "pickup"} to ${input.destination || "drop"}`,
				"Share driver confirmation with executive 30 minutes prior",
				"Await Admin confirmation before dispatch",
			];
		case "event_ticket":
		default:
			return [
				`Verify event registration / delegate pass for ${input.travelerOrClient}`,
				"Confirm compliance & expense budget approval",
				"Await Admin confirmation before purchase",
			];
	}
}

function serializePayload(
	input: ConciergeRequestInput,
	checklist: string[],
): string {
	return JSON.stringify({
		bookingType: input.bookingType,
		travelerOrClient: input.travelerOrClient,
		origin: input.origin || null,
		destination: input.destination || null,
		scheduledDate: input.scheduledDate,
		returnDate: input.returnDate || null,
		budgetInr: input.budgetInr ?? null,
		attendeeEmails: input.attendeeEmails || [],
		preferences: input.preferences || null,
		checklist,
	});
}

function parseTaskToConcierge(row: any): ConciergeBookingRecord {
	let parsed: Record<string, any> = {};
	try {
		parsed = row.description ? JSON.parse(row.description) : {};
	} catch {
		parsed = { preferences: row.description };
	}

	return {
		id: row.id,
		title: row.title,
		bookingType: (parsed.bookingType || "client_appointment") as ConciergeBookingType,
		travelerOrClient: parsed.travelerOrClient || "Admin",
		origin: parsed.origin || undefined,
		destination: parsed.destination || undefined,
		scheduledDate:
			parsed.scheduledDate ||
			(row.dueDate ? new Date(row.dueDate).toISOString() : new Date().toISOString()),
		returnDate: parsed.returnDate || undefined,
		budgetInr: typeof parsed.budgetInr === "number" ? parsed.budgetInr : undefined,
		attendeeEmails: Array.isArray(parsed.attendeeEmails) ? parsed.attendeeEmails : [],
		preferences: parsed.preferences || undefined,
		checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
		priority: row.priority || "medium",
		status: row.status || "draft",
		approvalStatus: row.approvalStatus || "draft",
		linkedMeetingId: row.linkedMeetingId ?? null,
		confidenceScore: typeof row.confidenceScore === "number" ? row.confidenceScore : 0.92,
		modelVersion: row.modelVersion || MODEL_VERSION,
		createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
		updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
	};
}

/**
 * Purpose: Creates a new Clara-EA booking / appointment / travel concierge draft.
 * Inputs: ConciergeRequestInput + adminUserId.
 * Outputs: Created ConciergeBookingRecord + explainability metadata.
 * Edge cases: Invalid date falls back safely; never executes external purchase.
 */
export async function createConciergeRequest(
	input: ConciergeRequestInput,
	adminUserId: string,
): Promise<{
	booking: ConciergeBookingRecord;
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	engine_version: string;
	calculation_timestamp: string;
	disclaimer: string;
}> {
	const startMs = Date.now();
	const dueDate = new Date(input.scheduledDate);
	const validDueDate = Number.isNaN(dueDate.getTime()) ? new Date() : dueDate;
	const checklist = buildDeterministicChecklist(input);
	const serialized = serializePayload(input, checklist);

	let linkedMeetingId: string | undefined;
	if (
		input.bookingType === "client_appointment" ||
		input.bookingType === "executive_meeting"
	) {
		try {
			const meetingDraft = await scheduleMeeting(
				{
					meetingType: input.bookingType,
					title: input.title,
					description: input.preferences || `Scheduled via Clara-EA for ${input.travelerOrClient}`,
					scheduledAt: validDueDate,
					durationMin: 45,
					attendees: (input.attendeeEmails || []).map((email) => ({
						name: email.split("@")[0],
						email,
						role: "attendee",
					})),
				},
				"google-workspace-dwd",
				adminUserId,
			);
			linkedMeetingId = meetingDraft.meetingId;
		} catch {
			// Non-fatal: concierge draft still persists cleanly even if Gemini agenda generation fails
		}
	}

	const [row] = await db
		.insert(aiAdminTasks)
		.values({
			title: input.title.trim(),
			description: serialized,
			source: CONCIERGE_SOURCE,
			priority: input.priority || "medium",
			status: "draft",
			assignedToRole: "admin",
			assignedToUserId: adminUserId,
			dueDate: validDueDate,
			linkedMeetingId: linkedMeetingId || null,
			confidenceScore: 0.94,
			modelVersion: MODEL_VERSION,
			approvalStatus: "draft",
		})
		.returning();

	const booking = parseTaskToConcierge(row);
	const nowIso = new Date().toISOString();

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "clara_ea",
		agentAction: "concierge_draft_created",
		entityId: booking.id,
		entityType: "ai_admin_tasks",
		inputContext: {
			bookingType: input.bookingType,
			destination: input.destination,
			scheduledDate: input.scheduledDate,
		},
		outputSummary: `Clara-EA drafted ${input.bookingType} request: "${input.title}"`,
		confidenceScore: 0.94,
		modelVersion: MODEL_VERSION,
		approvalStatus: "draft",
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	logCopilotEvent("CLARA_EA_CONCIERGE_CREATED", adminUserId, Date.now() - startMs, "success", {
		bookingId: booking.id,
		bookingType: input.bookingType,
	});

	return {
		booking,
		recommendation: `Review the ${input.bookingType.replace("_", " ")} draft and approve to confirm execution.`,
		confidence_score: 0.94,
		factors_considered: [
			`Booking type: ${input.bookingType}`,
			`Scheduled date: ${validDueDate.toISOString()}`,
			input.budgetInr ? `Budget cap: INR ${input.budgetInr}` : "No budget cap specified",
			linkedMeetingId ? `Linked calendar/meeting draft: ${linkedMeetingId}` : "Standalone concierge workflow",
		],
		model_version: MODEL_VERSION,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: nowIso,
		disclaimer:
			"FASP-AI v1.0 Guardrail: Clara-EA is a Decision Support System. No external tickets, payments, or client invites are executed without explicit Admin approval.",
	};
}

/**
 * Purpose: Lists paginated Clara-EA concierge / travel / appointment requests.
 * Inputs: page, limit, optional status filter.
 * Outputs: { items, total, page, limit, engine_version, calculation_timestamp }
 * Edge cases: Clamps page >= 1 and limit 1..100.
 */
export async function listConciergeRequests(params: {
	page?: number;
	limit?: number;
	status?: string;
}): Promise<{
	items: ConciergeBookingRecord[];
	total: number;
	page: number;
	limit: number;
	engine_version: string;
	calculation_timestamp: string;
}> {
	const page = Math.max(1, params.page ?? 1);
	const limit = Math.min(100, Math.max(1, params.limit ?? 20));
	const offset = (page - 1) * limit;

	const conditions = [inArray(aiAdminTasks.source, CONCIERGE_SOURCES)];
	if (params.status) {
		conditions.push(eq(aiAdminTasks.status, params.status));
	}

	const [rows, [{ count }]] = await Promise.all([
		db
			.select()
			.from(aiAdminTasks)
			.where(and(...conditions))
			.orderBy(desc(aiAdminTasks.createdAt))
			.limit(limit)
			.offset(offset),
		db
			.select({ count: sql<number>`count(*)` })
			.from(aiAdminTasks)
			.where(and(...conditions)),
	]);

	return {
		items: rows.map(parseTaskToConcierge),
		total: Number(count),
		page,
		limit,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Purpose: Admin approves, completes, or cancels a Clara-EA concierge booking draft.
 * Inputs: bookingId, decision ('approve' | 'complete' | 'reject'), adminUserId, optional notes.
 * Outputs: Updated ConciergeBookingRecord.
 * Edge cases: Throws if bookingId does not exist or is not a Clara-EA concierge task.
 */
export async function updateConciergeDecision(
	bookingId: string,
	decision: "approve" | "complete" | "reject",
	adminUserId: string,
	notes?: string,
): Promise<ConciergeBookingRecord> {
	const startMs = Date.now();
	const [existing] = await db
		.select()
		.from(aiAdminTasks)
		.where(and(eq(aiAdminTasks.id, bookingId), inArray(aiAdminTasks.source, CONCIERGE_SOURCES)))
		.limit(1);

	if (!existing) {
		throw new Error("Clara-EA concierge request not found");
	}

	const now = new Date();
	const nextStatus =
		decision === "approve"
			? "approved"
			: decision === "complete"
				? "completed"
				: "closed";
	const nextApproval = decision === "reject" ? "rejected" : "approved";

	const [updated] = await db
		.update(aiAdminTasks)
		.set({
			status: nextStatus,
			approvalStatus: nextApproval,
			approvedBy: adminUserId,
			approvedAt: now,
			completedAt: decision === "complete" ? now : existing.completedAt,
			updatedAt: now,
		})
		.where(eq(aiAdminTasks.id, bookingId))
		.returning();

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "clara_ea",
		agentAction: `concierge_${decision}`,
		entityId: bookingId,
		entityType: "ai_admin_tasks",
		outputSummary: `Admin ${decision}d Clara-EA concierge request "${existing.title}"${notes ? ` (${notes})` : ""}`,
		approvalStatus: nextApproval,
		approvingAdmin: adminUserId,
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	return parseTaskToConcierge(updated);
}

/**
 * Purpose: Aggregates real-time operational telemetry for the Clara-EA Control Center.
 * Inputs: None.
 * Outputs: EaExecutiveOverview with Workspace health, queue counts, and active guardrails.
 * Edge cases: Individual table count failures degrade gracefully to 0 rather than crashing.
 */
export async function getEaExecutiveOverview(): Promise<EaExecutiveOverview> {
	const safeCount = async (query: Promise<Array<{ count: number }>>): Promise<number> => {
		try {
			const rows = await query;
			return Number(rows[0]?.count ?? 0);
		} catch {
			return 0;
		}
	};

	const [
		pendingEmailDrafts,
		urgentEmails,
		sentEmailReplies,
		draftMeetings,
		scheduledMeetings,
		openDeskTickets,
		pendingConciergeBookings,
		confirmedConciergeBookings,
	] = await Promise.all([
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiEmailClassifications)
				.where(eq(aiEmailClassifications.approvalStatus, "draft")),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiEmailClassifications)
				.where(
					and(
						eq(aiEmailClassifications.approvalStatus, "draft"),
						sql`${aiEmailClassifications.urgency} IN ('critical', 'high')`,
					),
				),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiEmailClassifications)
				.where(eq(aiEmailClassifications.draftReplyStatus, "sent")),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiMeetingActions)
				.where(eq(aiMeetingActions.approvalStatus, "draft")),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiMeetingActions)
				.where(eq(aiMeetingActions.meetingStatus, "invite_sent")),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiDeskTicketActions)
				.where(eq(aiDeskTicketActions.approvalStatus, "draft")),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiAdminTasks)
				.where(
					and(
						inArray(aiAdminTasks.source, CONCIERGE_SOURCES),
						eq(aiAdminTasks.status, "draft"),
					),
				),
		),
		safeCount(
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiAdminTasks)
				.where(
					and(
						inArray(aiAdminTasks.source, CONCIERGE_SOURCES),
						sql`${aiAdminTasks.status} IN ('approved', 'completed')`,
					),
				),
		),
	]);

	return {
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		workspaceStatus: googleWorkspaceAuth.getHealthStatus(),
		metrics: {
			pendingEmailDrafts,
			urgentEmails,
			sentEmailReplies,
			draftMeetings,
			scheduledMeetings,
			openDeskTickets,
			pendingConciergeBookings,
			confirmedConciergeBookings,
		},
		guardrails: {
			autoSendEmails: false,
			autoBookPayments: false,
			twoStepConfirmationRequired: true,
			policy:
				"FASP-AI v1.0: Clara-EA drafts emails, agendas, and bookings; Admin 2-step confirmation is required before external dispatch.",
		},
	};
}

function maskLast4(raw?: string | null): string {
	if (!raw) return "XXXX";
	const cleaned = raw.replace(/\s+/g, "");
	if (cleaned.length <= 4) return "XXXX";
	return `XXXX${cleaned.slice(-4)}`;
}

/**
 * Purpose: Builds a strictly READ-ONLY Demat, Holdings, Bank & RBI Account Aggregator
 *          briefing for the authenticated Admin inside Clara-EA Control Center.
 * Inputs: adminUserId (string).
 * Outputs: EaFinancialBriefing with masked account identifiers, holdings totals, AA consent
 *          status, actionable alerts, and FASP-AI v1.0 guardrails.
 * Edge cases:
 *  - Never exposes raw account numbers, BOIDs, or PANs.
 *  - Never executes trades, pledges, or bank transfers.
 *  - Individual query failures degrade gracefully with a warning rather than crashing.
 */
export async function getEaFinancialBriefing(
	adminUserId: string,
): Promise<EaFinancialBriefing> {
	const startMs = Date.now();
	const warnings: string[] = [];

	const [bankRows, dematRows, holdingRows, consentRows] = await Promise.all([
		db
			.select({
				id: userBankAccounts.id,
				bankName: userBankAccounts.bankName,
				accountNumber: userBankAccounts.accountNumber,
				ifscCode: userBankAccounts.ifscCode,
				accountType: userBankAccounts.accountType,
				isPrimary: userBankAccounts.isPrimary,
				isVerified: userBankAccounts.isVerified,
				verificationStatus: userBankAccounts.verificationStatus,
			})
			.from(userBankAccounts)
			.where(
				and(
					eq(userBankAccounts.userId, adminUserId),
					eq(userBankAccounts.isActive, true),
				),
			)
			.orderBy(desc(userBankAccounts.isPrimary), desc(userBankAccounts.createdAt))
			.limit(10)
			.catch(() => {
				warnings.push("Bank accounts table temporarily unavailable");
				return [];
			}),
		db
			.select({
				id: userDematAccounts.id,
				depositoryType: userDematAccounts.depositoryType,
				dematDpName: userDematAccounts.dematDpName,
				brokerName: userDematAccounts.brokerName,
				dematAccountNumber: userDematAccounts.dematAccountNumber,
				isDefaultForEquityTransactions:
					userDematAccounts.isDefaultForEquityTransactions,
				isActive: userDematAccounts.isActive,
			})
			.from(userDematAccounts)
			.where(
				and(
					eq(userDematAccounts.userId, adminUserId),
					eq(userDematAccounts.isActive, true),
				),
			)
			.orderBy(desc(userDematAccounts.createdAt))
			.limit(10)
			.catch(() => {
				warnings.push("Demat accounts table temporarily unavailable");
				return [];
			}),
		db
			.select({
				symbol: comprehensiveHoldings.symbol,
				assetName: comprehensiveHoldings.assetName,
				assetType: comprehensiveHoldings.assetType,
				quantity: comprehensiveHoldings.quantity,
				marketValue: comprehensiveHoldings.marketValue,
				investedValue: comprehensiveHoldings.investedValue,
				gainLoss: comprehensiveHoldings.gainLoss,
				gainLossPercent: comprehensiveHoldings.gainLossPercent,
				dataSource: comprehensiveHoldings.dataSource,
				holdingDate: comprehensiveHoldings.holdingDate,
			})
			.from(comprehensiveHoldings)
			.where(eq(comprehensiveHoldings.userId, adminUserId))
			.orderBy(desc(comprehensiveHoldings.marketValue))
			.limit(100)
			.catch(() => {
				warnings.push("Demat holdings table temporarily unavailable");
				return [];
			}),
		db
			.select({
				aaProvider: aaConsentSessions.aaProvider,
				status: aaConsentSessions.status,
				assetTypes: aaConsentSessions.assetTypes,
				expiresAt: aaConsentSessions.expiresAt,
				lastDataFetchAt: aaConsentSessions.lastDataFetchAt,
				createdAt: aaConsentSessions.createdAt,
			})
			.from(aaConsentSessions)
			.where(eq(aaConsentSessions.userId, adminUserId))
			.orderBy(desc(aaConsentSessions.createdAt))
			.limit(5)
			.catch(() => {
				warnings.push("Account Aggregator consent sessions unavailable");
				return [];
			}),
	]);

	const bankAccounts = bankRows.map((b) => ({
		id: b.id,
		bankName: b.bankName,
		maskedAccountNumber: maskLast4(b.accountNumber),
		ifscCode: b.ifscCode,
		accountType: b.accountType || "savings",
		isPrimary: Boolean(b.isPrimary),
		isVerified: Boolean(b.isVerified),
		verificationStatus: b.verificationStatus || "pending",
	}));

	const dematAccounts = dematRows.map((d) => ({
		id: d.id,
		depositoryType: d.depositoryType,
		dpName: d.dematDpName,
		brokerName: d.brokerName ?? null,
		maskedDematNumber: maskLast4(d.dematAccountNumber),
		isDefaultForEquity: Boolean(d.isDefaultForEquityTransactions),
		isActive: Boolean(d.isActive),
	}));

	let totalMarketValueInr = 0;
	let totalInvestedValueInr = 0;
	let asOfDate: string | null = null;

	for (const h of holdingRows) {
		totalMarketValueInr += Number(h.marketValue ?? 0);
		totalInvestedValueInr += Number(h.investedValue ?? 0);
		if (!asOfDate && h.holdingDate) {
			asOfDate = String(h.holdingDate);
		}
	}

	const totalGainLossInr = Number(
		(totalMarketValueInr - totalInvestedValueInr).toFixed(2),
	);
	const totalGainLossPct =
		totalInvestedValueInr > 0
			? Number(((totalGainLossInr / totalInvestedValueInr) * 100).toFixed(2))
			: 0;

	const topHoldings = holdingRows.slice(0, 6).map((h) => ({
		symbol: h.symbol,
		assetName: h.assetName,
		assetType: h.assetType,
		quantity: Number(h.quantity ?? 0),
		marketValueInr: Number(Number(h.marketValue ?? 0).toFixed(2)),
		gainLossPct: Number(Number(h.gainLossPercent ?? 0).toFixed(2)),
		dataSource: h.dataSource,
	}));

	const activeConsents = consentRows.filter(
		(c) => c.status === "approved" || c.status === "active",
	);
	const latestConsent = consentRows[0];
	const consentAssetTypes = Array.isArray(latestConsent?.assetTypes)
		? (latestConsent.assetTypes as string[])
		: [];

	const alerts: EaFinancialBriefing["alerts"] = [];
	if (bankAccounts.length === 0) {
		alerts.push({
			severity: "info",
			category: "bank",
			message:
				"No linked bank accounts found for your profile yet. Link a bank account or RBI Account Aggregator consent for balance & cashflow briefings.",
		});
	} else if (bankAccounts.some((b) => !b.isVerified)) {
		alerts.push({
			severity: "warning",
			category: "bank",
			message:
				"One or more linked bank accounts are pending verification (penny-drop).",
		});
	}

	if (dematAccounts.length === 0 && holdingRows.length === 0) {
		alerts.push({
			severity: "info",
			category: "demat",
			message:
				"No linked CDSL/NSDL demat accounts synced yet. Connect via Account Aggregator or Profile → Demat to view holdings here.",
		});
	}

	if (activeConsents.length === 0) {
		alerts.push({
			severity: "info",
			category: "aa_consent",
			message:
				"No active RBI Account Aggregator (Finvu) consent session. Approve an AA consent to enable automated read-only bank & demat refresh.",
		});
	} else if (
		latestConsent?.expiresAt &&
		new Date(latestConsent.expiresAt).getTime() - Date.now() <
			7 * 24 * 60 * 60 * 1000
	) {
		alerts.push({
			severity: "warning",
			category: "aa_consent",
			message:
				"Your RBI Account Aggregator consent expires within 7 days — renew to keep read-only briefings uninterrupted.",
		});
	}

	const nowIso = new Date().toISOString();
	logCopilotEvent(
		"CLARA_EA_FINANCIAL_BRIEFING_READ",
		adminUserId,
		Date.now() - startMs,
		"success",
		{
			bankCount: bankAccounts.length,
			dematCount: dematAccounts.length,
			holdingsCount: holdingRows.length,
			activeAaConsents: activeConsents.length,
		},
	);

	return {
		engine_version: "clara-ea-financial-briefing@1.0",
		calculation_timestamp: nowIso,
		model_version: MODEL_VERSION,
		confidence_score: warnings.length === 0 ? 0.99 : 0.78,
		factors_considered: [
			`Linked bank accounts: ${bankAccounts.length}`,
			`Linked demat accounts: ${dematAccounts.length}`,
			`Synced portfolio holdings: ${holdingRows.length}`,
			`Active RBI AA consents: ${activeConsents.length}`,
		],
		accessMode: "READ_ONLY",
		guardrails: {
			canExecuteTrades: false,
			canInitiateTransfers: false,
			canPledgeOrDebitDemat: false,
			disclaimer:
				"FASP-AI v1.0 & SEBI/RBI Guardrail: Strictly read-only briefing. Clara-EA cannot execute trades, initiate bank transfers, or debit/pledge demat holdings. Market investments are subject to market risks.",
		},
		bankAccounts,
		dematAccounts,
		holdingsSummary: {
			totalHoldingsCount: holdingRows.length,
			totalMarketValueInr: Number(totalMarketValueInr.toFixed(2)),
			totalInvestedValueInr: Number(totalInvestedValueInr.toFixed(2)),
			totalGainLossInr,
			totalGainLossPct,
			asOfDate,
			topHoldings,
		},
		accountAggregator: {
			activeConsents: activeConsents.length,
			latestProvider: latestConsent?.aaProvider ?? null,
			latestStatus: latestConsent?.status ?? null,
			lastDataFetchAt: latestConsent?.lastDataFetchAt
				? new Date(latestConsent.lastDataFetchAt).toISOString()
				: null,
			expiresAt: latestConsent?.expiresAt
				? new Date(latestConsent.expiresAt).toISOString()
				: null,
			assetTypes: consentAssetTypes,
		},
		alerts,
		warnings,
	};
}
