/**
 * eaConciergeService.ts — Iris-EA Executive Assistant Concierge & Booking Service
 *
 * Purpose:
 *   Powers Admin control of Iris as an Executive Assistant (Iris-EA):
 *   - Unified EA Overview (Gmail drafts, upcoming meetings, support tickets, travel/booking queue)
 *   - Structured booking & concierge drafts (flights, trains, hotels, cabs, client appointments,
 *     executive meetings, event tickets) stored via Drizzle ORM in `ai_admin_tasks`
 *     with `source = "iris_ea_concierge"`.
 *
 * FASP-AI v1.0 & GCR v1.0 Compliance:
 *   - Decision Support Only: Iris-EA prepares itineraries, meeting drafts, and checklists.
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
import { and, desc, eq, sql } from "drizzle-orm";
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

const ENGINE_VERSION = "iris-ea-concierge@1.0";
const MODEL_VERSION = "Iris-EA Core v3.0";
const CONCIERGE_SOURCE = "iris_ea_concierge";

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
 * Purpose: Creates a new Iris-EA booking / appointment / travel concierge draft.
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
					description: input.preferences || `Scheduled via Iris-EA for ${input.travelerOrClient}`,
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
		agentType: "iris_ea",
		agentAction: "concierge_draft_created",
		entityId: booking.id,
		entityType: "ai_admin_tasks",
		inputContext: {
			bookingType: input.bookingType,
			destination: input.destination,
			scheduledDate: input.scheduledDate,
		},
		outputSummary: `Iris-EA drafted ${input.bookingType} request: "${input.title}"`,
		confidenceScore: 0.94,
		modelVersion: MODEL_VERSION,
		approvalStatus: "draft",
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	logCopilotEvent("IRIS_EA_CONCIERGE_CREATED", adminUserId, Date.now() - startMs, "success", {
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
			"FASP-AI v1.0 Guardrail: Iris-EA is a Decision Support System. No external tickets, payments, or client invites are executed without explicit Admin approval.",
	};
}

/**
 * Purpose: Lists paginated Iris-EA concierge / travel / appointment requests.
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

	const conditions = [eq(aiAdminTasks.source, CONCIERGE_SOURCE)];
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
 * Purpose: Admin approves, completes, or cancels an Iris-EA concierge booking draft.
 * Inputs: bookingId, decision ('approve' | 'complete' | 'reject'), adminUserId, optional notes.
 * Outputs: Updated ConciergeBookingRecord.
 * Edge cases: Throws if bookingId does not exist or is not an Iris-EA concierge task.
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
		.where(and(eq(aiAdminTasks.id, bookingId), eq(aiAdminTasks.source, CONCIERGE_SOURCE)))
		.limit(1);

	if (!existing) {
		throw new Error("Iris-EA concierge request not found");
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
		agentType: "iris_ea",
		agentAction: `concierge_${decision}`,
		entityId: bookingId,
		entityType: "ai_admin_tasks",
		outputSummary: `Admin ${decision}d Iris-EA concierge request "${existing.title}"${notes ? ` (${notes})` : ""}`,
		approvalStatus: nextApproval,
		approvingAdmin: adminUserId,
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	return parseTaskToConcierge(updated);
}

/**
 * Purpose: Aggregates real-time operational telemetry for the Iris-EA Control Center.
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
						eq(aiAdminTasks.source, CONCIERGE_SOURCE),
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
						eq(aiAdminTasks.source, CONCIERGE_SOURCE),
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
				"FASP-AI v1.0: Iris-EA drafts emails, agendas, and bookings; Admin 2-step confirmation is required before external dispatch.",
		},
	};
}
