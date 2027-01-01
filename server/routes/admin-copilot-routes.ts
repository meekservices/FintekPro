/**
 * admin-copilot-routes.ts — FintekPro Admin Copilot API Router
 * ALL routes require role = 'admin' | 'superadmin' (RBAC enforced by requireAdminOrSuperadmin).
 * All responses follow: { success, data, meta: { timestamp, version } }
 * All list endpoints support: page, limit, total pagination.
 */

import {
	Router,
	type Request,
	type Response,
	type NextFunction,
} from "express";
import { db } from "../db";
import {
	aiEmailClassifications,
	aiAdminTasks,
	aiProposalDrafts,
	aiBiReports,
	aiComplianceAlerts,
	aiAuditLogs,
	aiInvoiceDrafts,
	aiPayoutSuggestions,
	aiRevenueReconciliation,
	aiMeetingActions,
	aiMeetingNotes,
	aiMeetingFollowups,
} from "@shared/schema/admin-copilot";
import { desc, eq, and, or, sql } from "drizzle-orm";
import {
	syncAndClassifyEmails,
	redraftReply,
	sendApprovedEmailReply,
} from "../services/admin-copilot/mailAgent";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";
import {
	createTaskFromSource,
	updateTaskStatus,
} from "../services/admin-copilot/taskAgent";
import { generateProposalDraft } from "../services/admin-copilot/proposalAgent";
import {
	generateBiSummary,
	answerBiQuestion,
} from "../services/admin-copilot/biAgent";
import { processApproval } from "../services/admin-copilot/approvalService";
import { auditLog } from "../logger";
// Phase 2 agents
import {
	syncCrmLeads,
	generateLeadIntelligence,
	updateLeadStage,
} from "../services/admin-copilot/crmAgent";
import {
	syncDeskTickets,
	generateDraftResponse as deskDraftResponse,
	flagSlaBreachRisk,
	escalateTicket,
} from "../services/admin-copilot/deskAgent";
import {
	syncBooksData,
	draftInvoiceFromCrmDeal,
	calculatePayoutSuggestion,
	runRevenueReconciliation,
	getGstSummary,
	issueInvoiceToZohoBooks,
} from "../services/admin-copilot/booksAgent";
import {
	scheduleMeeting,
	sendMeetingInvite,
	generatePostMeetingSummary,
	extractFollowupTasks,
	trackNoShows,
} from "../services/admin-copilot/meetingAgent";
import {
	aiCrmLeadActions,
	aiDeskTicketActions,
} from "@shared/schema/admin-copilot";
import { zohoConnections } from "@shared/schema";
import {
	executiveSubAgentEngine,
	type ExecutiveRole,
} from "../services/admin-copilot/executiveSubAgents";
import {
	createConciergeRequest,
	listConciergeRequests,
	updateConciergeDecision,
	getEaExecutiveOverview,
	getEaFinancialBriefing,
} from "../services/admin-copilot/eaConciergeService";
import {
	getOwnAccountPolicy,
	updateOwnAccountPolicy,
	createOwnAccountActionDraft,
	listOwnAccountActions,
	confirmOwnAccountAction,
} from "../services/admin-copilot/eaOwnAccountService";
import { monthlyProfitTargetService } from "../services/own-account/monthly-profit-target-service";
import { claraEaTodayService } from "../services/admin-copilot/claraEaTodayService";
import {
	applyExecutiveSopAmendment,
	getAudienceQualitySnapshot,
	issueFederatedGurukulReferralCoupon,
	rollbackGurukulExecutiveSopAmendment,
	rollbackSopAmendment,
	runCboAudienceEvolutionCycle,
	triggerFederatedGurukulB2bCampaignBatch,
	triggerGurukulExecutiveSopEvolution,
	updateFederatedGurukulCommercialPolicy,
} from "../services/executive-sop-governance-service";
import { z } from "zod";

export const adminCopilotRouter = Router();

const API_VERSION = "1.0";

function successResponse(data: unknown, meta?: Record<string, unknown>) {
	return {
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: API_VERSION,
			...meta,
		},
	};
}

function errorResponse(
	message: string,
	errorCode = "INTERNAL_ERROR",
	retryable = false,
) {
	return {
		success: false,
		error: { error_code: errorCode, message, retryable },
		meta: { timestamp: new Date().toISOString(), version: API_VERSION },
	};
}

/**
 * RBAC guard: admin and superadmin only.
 * Purpose: Allow Admin / Super Admin while normalising legacy role shapes.
 * Inputs: req.user with `role` (string) and/or `roles` (string[]).
 * Outputs: next() or 403 FORBIDDEN.
 * Edge cases: Accepts "super_admin" (legacy) as "superadmin" and checks the `roles` array,
 *             matching the normalisation used by roleMiddleware/mfa-enforcement.
 */
function requireAdminOrSuperadmin(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const user = (req as any).user;
	const rawRoles: string[] = [
		...(Array.isArray(user?.roles) ? user.roles : []),
		...(typeof user?.role === "string" ? [user.role] : []),
	];
	const roles = rawRoles.map((r) => (r === "super_admin" ? "superadmin" : r));
	if (!user || !roles.some((r) => r === "admin" || r === "superadmin")) {
		return res
			.status(403)
			.json(errorResponse("Admin or Superadmin role required", "FORBIDDEN"));
	}
	next();
}

adminCopilotRouter.use(requireAdminOrSuperadmin);

// ── Helper: pagination ────────────────────────────────────────────────────────
function getPagination(query: Record<string, any>) {
	const page = Math.max(1, Number.parseInt(query.page ?? "1", 10));
	const limit = Math.min(100, Number.parseInt(query.limit ?? "20", 10));
	return { page, limit, offset: (page - 1) * limit };
}

// ─────────────────────────────────────────────────────────────────────────────
// HEALTH
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.get("/health", async (_req, res) => {
	try {
		await db.execute(sql`SELECT 1`);
		res.json(
			successResponse({
				status: "ok",
				phase: 2,
				agents: [
					"mail",
					"task",
					"proposal",
					"bi",
					"approval",
					"audit", // Phase 1
					"crm",
					"desk",
					"books",
					"meeting", // Phase 2 — LIVE
					"clara_ea", // Executive Assistant — LIVE
				],
			}),
		);
	} catch {
		res
			.status(503)
			.json(errorResponse("Database unavailable", "DB_UNAVAILABLE", true));
	}
});

// ─────────────────────────────────────────────────────────────────────────────
// MAIL AGENT (Google Workspace Gmail DWD)
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.get(
	"/mail/workspace-status",
	async (_req: Request, res: Response) => {
		try {
			const status = googleWorkspaceAuth.getHealthStatus();
			res.json(successResponse(status));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "WORKSPACE_STATUS_ERROR"));
		}
	},
);

adminCopilotRouter.post("/mail/sync", async (req: Request, res: Response) => {
	try {
		const {
			mailboxEmail: rawMailboxEmail,
			connectionId: rawConnectionId,
			accountId: rawAccountId,
			limit = 50,
		} = (req.body || {}) as {
			mailboxEmail?: string;
			connectionId?: string;
			accountId?: string;
			limit?: number;
		};

		if (!googleWorkspaceAuth.isDwdConfigured()) {
			return res.status(503).json(
				errorResponse(
					"Google Workspace Domain-Wide Delegation (DWD) is not configured. Set GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON, GOOGLE_WORKSPACE_DOMAIN, and GOOGLE_WORKSPACE_ADMIN_EMAIL.",
					"WORKSPACE_DWD_NOT_CONFIGURED",
					false,
				),
			);
		}

		const resolvedMailbox =
			(rawMailboxEmail?.trim().includes("@") ? rawMailboxEmail.trim() : undefined) ||
			(rawAccountId?.trim().includes("@") ? rawAccountId.trim() : undefined) ||
			googleWorkspaceAuth.getDefaultSubjectEmail();

		const resolvedConnectionId =
			rawConnectionId && rawConnectionId !== "default"
				? rawConnectionId
				: "google-workspace-dwd";

		const adminId = (req as any).user.id;
		const result = await syncAndClassifyEmails(
			resolvedConnectionId,
			resolvedMailbox,
			adminId,
			Math.min(Math.max(1, Number(limit) || 50), 100),
		);
		res.json(
			successResponse({
				...result,
				mailbox: resolvedMailbox,
			}),
		);
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "MAIL_SYNC_ERROR", true));
	}
});

adminCopilotRouter.get("/mail/inbox", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { category, urgency } = req.query as {
			category?: string;
			urgency?: string;
		};

		const conditions = [];
		if (category)
			conditions.push(eq(aiEmailClassifications.category, category));
		if (urgency) conditions.push(eq(aiEmailClassifications.urgency, urgency));

		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiEmailClassifications)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiEmailClassifications.receivedAt))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiEmailClassifications)
				.where(conditions.length ? and(...conditions) : undefined),
		]);

		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

adminCopilotRouter.post(
	"/mail/draft-reply",
	async (req: Request, res: Response) => {
		try {
			const { classificationId, extraContext } = req.body as {
				classificationId: string;
				extraContext?: string;
			};
			const adminId = (req as any).user.id;
			const draft = await redraftReply(classificationId, adminId, extraContext);
			res.json(successResponse({ draftReply: draft, approvalStatus: "draft" }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "DRAFT_REPLY_ERROR"));
		}
	},
);

/**
 * POST /mail/:id/send
 * 2-step Admin-confirmed Gmail reply dispatch (FASP-AI v1.0 compliant).
 * Step 1 (no confirmationToken): returns { confirmationRequired: true, confirmationToken }.
 * Step 2 (with confirmationToken): approves and sends reply via Google Workspace Gmail DWD.
 */
adminCopilotRouter.post(
	"/mail/:id/send",
	async (req: Request, res: Response) => {
		try {
			const user = (req as any).user;
			const { confirmationToken, editedBody, mailboxEmail, notes } =
				(req.body || {}) as {
					confirmationToken?: string;
					editedBody?: string;
					mailboxEmail?: string;
					notes?: string;
				};

			const approval = await processApproval({
				agentType: "mail",
				entityId: req.params.id,
				entityType: "ai_email_classifications",
				action: "send_email_after_confirm",
				adminId: user.id,
				adminRole: user.role,
				editedContent: editedBody ? { draftReply: editedBody } : undefined,
				notes,
				confirmationToken,
			});

			if (!approval.success) {
				return res
					.status(400)
					.json(errorResponse(approval.message, "CONFIRMATION_INVALID"));
			}

			if (approval.confirmationRequired) {
				return res.json(successResponse(approval));
			}

			const sent = await sendApprovedEmailReply(req.params.id, user.id, {
				editedBody,
				mailboxEmail,
			});

			res.json(
				successResponse({
					...approval,
					sent,
				}),
			);
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "MAIL_SEND_ERROR", true));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// TASK AGENT
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post(
	"/tasks/create",
	async (req: Request, res: Response) => {
		try {
			const adminId = (req as any).user.id;
			const task = await createTaskFromSource({
				...req.body,
				adminUserId: adminId,
			});
			res.status(201).json(successResponse(task));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "TASK_CREATE_ERROR"));
		}
	},
);

adminCopilotRouter.get("/tasks", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { status, priority, source } = req.query as {
			status?: string;
			priority?: string;
			source?: string;
		};

		const conditions = [];
		if (status) conditions.push(eq(aiAdminTasks.status, status));
		if (priority) conditions.push(eq(aiAdminTasks.priority, priority));
		if (source) conditions.push(eq(aiAdminTasks.source, source));

		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiAdminTasks)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiAdminTasks.createdAt))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiAdminTasks)
				.where(conditions.length ? and(...conditions) : undefined),
		]);

		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

adminCopilotRouter.patch("/tasks/:id", async (req: Request, res: Response) => {
	try {
		const { id } = req.params;
		const { status, notes } = req.body as { status: string; notes?: string };
		const adminId = (req as any).user.id;
		await updateTaskStatus(id, status as any, adminId, notes);
		res.json(successResponse({ id, status }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

// ─────────────────────────────────────────────────────────────────────────────
// CRM AGENT — Phase 2 LIVE
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post("/crm/sync", async (req: Request, res: Response) => {
	try {
		const { connectionId } = req.body as { connectionId: string };
		if (!connectionId)
			return res
				.status(400)
				.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
		const adminId = (req as any).user.id;
		const result = await syncCrmLeads(connectionId, adminId);
		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "CRM_SYNC_ERROR", true));
	}
});

adminCopilotRouter.get("/crm/leads", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { approvalStatus, connectionId } = req.query as {
			approvalStatus?: string;
			connectionId?: string;
		};
		const conditions = [];
		if (approvalStatus)
			conditions.push(eq(aiCrmLeadActions.approvalStatus, approvalStatus));
		if (connectionId)
			conditions.push(eq(aiCrmLeadActions.connectionId, connectionId));
		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiCrmLeadActions)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiCrmLeadActions.syncedAt))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiCrmLeadActions)
				.where(conditions.length ? and(...conditions) : undefined),
		]);
		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

adminCopilotRouter.get(
	"/crm/leads/:id",
	async (req: Request, res: Response) => {
		try {
			const [lead] = await db
				.select()
				.from(aiCrmLeadActions)
				.where(eq(aiCrmLeadActions.id, req.params.id))
				.limit(1);
			if (!lead)
				return res
					.status(404)
					.json(errorResponse("Lead not found", "NOT_FOUND"));
			res.json(successResponse(lead));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);

adminCopilotRouter.post(
	"/crm/leads/:id/stage",
	async (req: Request, res: Response) => {
		try {
			const { newStage, connectionId } = req.body as {
				newStage: string;
				connectionId: string;
			};
			if (!newStage || !connectionId)
				return res
					.status(400)
					.json(
						errorResponse(
							"newStage and connectionId are required",
							"VALIDATION_ERROR",
						),
					);
			const adminId = (req as any).user.id;
			await updateLeadStage(req.params.id, newStage, connectionId, adminId);
			res.json(
				successResponse({
					id: req.params.id,
					newStage,
					approvalStatus: "approved",
				}),
			);
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "CRM_STAGE_ERROR"));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// DESK AGENT — Phase 2 LIVE
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post("/desk/sync", async (req: Request, res: Response) => {
	try {
		const { connectionId } = req.body as { connectionId: string };
		if (!connectionId)
			return res
				.status(400)
				.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
		const adminId = (req as any).user.id;
		const result = await syncDeskTickets(connectionId, adminId);
		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "DESK_SYNC_ERROR", true));
	}
});

adminCopilotRouter.get("/desk/tickets", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { category, isHighRisk, slaBreach } = req.query as {
			category?: string;
			isHighRisk?: string;
			slaBreach?: string;
		};
		const conditions = [];
		if (category) conditions.push(eq(aiDeskTicketActions.category, category));
		if (isHighRisk === "true")
			conditions.push(eq(aiDeskTicketActions.isHighRisk, true));
		if (slaBreach === "true")
			conditions.push(eq(aiDeskTicketActions.slaBreach, true));
		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiDeskTicketActions)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiDeskTicketActions.syncedAt))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiDeskTicketActions)
				.where(conditions.length ? and(...conditions) : undefined),
		]);
		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

adminCopilotRouter.get(
	"/desk/tickets/:id",
	async (req: Request, res: Response) => {
		try {
			const [ticket] = await db
				.select()
				.from(aiDeskTicketActions)
				.where(eq(aiDeskTicketActions.id, req.params.id))
				.limit(1);
			if (!ticket)
				return res
					.status(404)
					.json(errorResponse("Ticket not found", "NOT_FOUND"));
			res.json(successResponse(ticket));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);

adminCopilotRouter.post(
	"/desk/tickets/:id/draft-response",
	async (req: Request, res: Response) => {
		try {
			const adminId = (req as any).user.id;
			const result = await deskDraftResponse(
				req.params.id,
				adminId,
				req.body?.extraContext,
			);
			res.json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "DESK_DRAFT_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/desk/tickets/:id/escalate",
	async (req: Request, res: Response) => {
		try {
			const { reason, connectionId } = req.body as {
				reason: string;
				connectionId: string;
			};
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			await escalateTicket(
				req.params.id,
				reason || "Admin escalation",
				connectionId,
				adminId,
			);
			res.json(successResponse({ id: req.params.id, escalated: true }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "DESK_ESCALATE_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/desk/sla-check",
	async (req: Request, res: Response) => {
		try {
			const { connectionId } = req.body as { connectionId: string };
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const flagged = await flagSlaBreachRisk(connectionId, adminId);
			res.json(successResponse({ flagged }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "DESK_SLA_ERROR", true));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// PROPOSAL AGENT
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post(
	"/proposals/generate",
	async (req: Request, res: Response) => {
		try {
			const adminId = (req as any).user.id;
			const result = await generateProposalDraft(req.body, adminId);
			res.status(201).json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "PROPOSAL_GENERATE_ERROR"));
		}
	},
);

adminCopilotRouter.get("/proposals", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { approvalStatus, productType } = req.query as {
			approvalStatus?: string;
			productType?: string;
		};

		const conditions = [];
		if (approvalStatus)
			conditions.push(eq(aiProposalDrafts.approvalStatus, approvalStatus));
		if (productType)
			conditions.push(eq(aiProposalDrafts.productType, productType));

		const [items, [{ count }]] = await Promise.all([
			db
				.select({
					id: aiProposalDrafts.id,
					investorName: aiProposalDrafts.investorName,
					productType: aiProposalDrafts.productType,
					amount: aiProposalDrafts.amount,
					riskProfile: aiProposalDrafts.riskProfile,
					approvalStatus: aiProposalDrafts.approvalStatus,
					confidenceScore: aiProposalDrafts.confidenceScore,
					createdAt: aiProposalDrafts.createdAt,
				})
				.from(aiProposalDrafts)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiProposalDrafts.createdAt))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiProposalDrafts)
				.where(conditions.length ? and(...conditions) : undefined),
		]);

		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

adminCopilotRouter.get(
	"/proposals/:id",
	async (req: Request, res: Response) => {
		try {
			const [proposal] = await db
				.select()
				.from(aiProposalDrafts)
				.where(eq(aiProposalDrafts.id, req.params.id))
				.limit(1);
			if (!proposal)
				return res
					.status(404)
					.json(errorResponse("Proposal not found", "NOT_FOUND"));
			res.json(successResponse(proposal));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// BI AGENT
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.get("/bi/summary", async (req: Request, res: Response) => {
	try {
		const adminId = (req as any).user.id;
		const date = req.query.date as string | undefined;
		const summary = await generateBiSummary(adminId, date);
		res.json(successResponse(summary));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "BI_SUMMARY_ERROR"));
	}
});

adminCopilotRouter.post("/bi/ask", async (req: Request, res: Response) => {
	try {
		const { question, biSummary } = req.body as {
			question: string;
			biSummary: any;
		};
		if (!question)
			return res
				.status(400)
				.json(errorResponse("question is required", "VALIDATION_ERROR"));
		const adminId = (req as any).user.id;
		const answer = await answerBiQuestion(question, biSummary, adminId);
		res.json(successResponse(answer));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "BI_ASK_ERROR"));
	}
});

// ─────────────────────────────────────────────────────────────────────────────
// BOOKS FINANCE AGENT — Phase 2 LIVE
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post("/books/sync", async (req: Request, res: Response) => {
	try {
		const { connectionId } = req.body as { connectionId: string };
		if (!connectionId)
			return res
				.status(400)
				.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
		const adminId = (req as any).user.id;
		const result = await syncBooksData(connectionId, adminId);
		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "BOOKS_SYNC_ERROR", true));
	}
});
adminCopilotRouter.get(
	"/books/invoices",
	async (req: Request, res: Response) => {
		try {
			const { page, limit, offset } = getPagination(req.query as any);
			const [items, [{ count }]] = await Promise.all([
				db
					.select()
					.from(aiInvoiceDrafts)
					.orderBy(desc(aiInvoiceDrafts.createdAt))
					.limit(limit)
					.offset(offset),
				db.select({ count: sql<number>`count(*)` }).from(aiInvoiceDrafts),
			]);
			res.json(successResponse(items, { page, limit, total: Number(count) }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
adminCopilotRouter.get(
	"/books/invoices/overdue",
	async (req: Request, res: Response) => {
		try {
			const items = await db
				.select()
				.from(aiInvoiceDrafts)
				.where(
					and(
						eq(aiInvoiceDrafts.issuedToZohoBooks, false),
						sql`due_date < NOW()`,
					),
				)
				.orderBy(desc(aiInvoiceDrafts.dueDate));
			res.json(successResponse(items));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
adminCopilotRouter.post(
	"/books/invoices/draft",
	async (req: Request, res: Response) => {
		try {
			const {
				connectionId,
				dealName,
				customerName,
				customerEmail,
				amount,
				description,
				zohoCrmDealId,
			} = req.body as {
				connectionId: string;
				dealName: string;
				customerName: string;
				customerEmail?: string;
				amount: number;
				description: string;
				zohoCrmDealId?: string;
			};
			if (!connectionId || !customerName || !amount || !description) {
				return res
					.status(400)
					.json(
						errorResponse(
							"connectionId, customerName, amount, description required",
							"VALIDATION_ERROR",
						),
					);
			}
			const adminId = (req as any).user.id;
			const result = await draftInvoiceFromCrmDeal(
				{
					dealName: dealName || description,
					customerName,
					customerEmail,
					amount,
					description,
					zohoCrmDealId,
				},
				connectionId,
				adminId,
			);
			res.status(201).json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "BOOKS_DRAFT_INVOICE_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/books/invoices/:id/issue",
	async (req: Request, res: Response) => {
		try {
			const { connectionId } = req.body as { connectionId: string };
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const result = await issueInvoiceToZohoBooks(
				req.params.id,
				connectionId,
				adminId,
			);
			res.json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "BOOKS_ISSUE_INVOICE_ERROR"));
		}
	},
);
adminCopilotRouter.get(
	"/books/payouts",
	async (req: Request, res: Response) => {
		try {
			const { page, limit, offset } = getPagination(req.query as any);
			const [items, [{ count }]] = await Promise.all([
				db
					.select()
					.from(aiPayoutSuggestions)
					.orderBy(desc(aiPayoutSuggestions.createdAt))
					.limit(limit)
					.offset(offset),
				db.select({ count: sql<number>`count(*)` }).from(aiPayoutSuggestions),
			]);
			res.json(successResponse(items, { page, limit, total: Number(count) }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
adminCopilotRouter.get(
	"/books/reconciliation",
	async (req: Request, res: Response) => {
		try {
			const items = await db
				.select()
				.from(aiRevenueReconciliation)
				.orderBy(desc(aiRevenueReconciliation.periodEnd))
				.limit(12);
			res.json(successResponse(items));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
adminCopilotRouter.get(
	"/books/gst-summary",
	async (req: Request, res: Response) => {
		try {
			const { connectionId, startDate, endDate } = req.query as {
				connectionId?: string;
				startDate?: string;
				endDate?: string;
			};
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const period = {
				start: startDate
					? new Date(startDate)
					: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
				end: endDate ? new Date(endDate) : new Date(),
			};
			const result = await getGstSummary(connectionId, adminId, period);
			res.json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "BOOKS_GST_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/books/payouts/calculate",
	async (req: Request, res: Response) => {
		try {
			const { connectionId, ...params } = req.body as {
				connectionId: string;
				recipientId: string;
				recipientName: string;
				recipientType: "agent" | "partner" | "ca";
				periodStart: string;
				periodEnd: string;
				brokerageAmount: number;
				trailAmount: number;
				incentiveAmount: number;
			};
			if (!connectionId || !params.recipientId) {
				return res
					.status(400)
					.json(
						errorResponse(
							"connectionId and recipientId required",
							"VALIDATION_ERROR",
						),
					);
			}
			const adminId = (req as any).user.id;
			const result = await calculatePayoutSuggestion(
				{
					...params,
					periodStart: new Date(params.periodStart),
					periodEnd: new Date(params.periodEnd),
				},
				connectionId,
				adminId,
			);
			res.status(201).json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "BOOKS_PAYOUT_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/books/reconciliation/run",
	async (req: Request, res: Response) => {
		try {
			const { connectionId, startDate, endDate } = req.body as {
				connectionId: string;
				startDate: string;
				endDate: string;
			};
			if (!connectionId || !startDate || !endDate) {
				return res
					.status(400)
					.json(
						errorResponse(
							"connectionId, startDate, endDate required",
							"VALIDATION_ERROR",
						),
					);
			}
			const adminId = (req as any).user.id;
			const result = await runRevenueReconciliation(connectionId, adminId, {
				start: new Date(startDate),
				end: new Date(endDate),
			});
			res.json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "BOOKS_RECONCILIATION_ERROR", true));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// MEETING AGENT — Phase 2 LIVE
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post(
	"/meetings/schedule",
	async (req: Request, res: Response) => {
		try {
			const { connectionId, ...params } = req.body as {
				connectionId: string;
				meetingType: string;
				title: string;
				description?: string;
				scheduledAt: string;
				durationMin?: number;
				timezone?: string;
				hostEmail?: string;
				attendees?: { name: string; email: string; role?: string }[];
				linkedCrmLeadId?: string;
				linkedTicketId?: string;
				linkedProposalId?: string;
			};
			if (
				!connectionId ||
				!params.meetingType ||
				!params.title ||
				!params.scheduledAt
			) {
				return res
					.status(400)
					.json(
						errorResponse(
							"connectionId, meetingType, title, scheduledAt required",
							"VALIDATION_ERROR",
						),
					);
			}
			const adminId = (req as any).user.id;
			const result = await scheduleMeeting(
				{ ...params, scheduledAt: new Date(params.scheduledAt) },
				connectionId,
				adminId,
			);
			res.status(201).json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "MEETING_SCHEDULE_ERROR"));
		}
	},
);
adminCopilotRouter.get("/meetings", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiMeetingActions)
				.orderBy(desc(aiMeetingActions.scheduledAt))
				.limit(limit)
				.offset(offset),
			db.select({ count: sql<number>`count(*)` }).from(aiMeetingActions),
		]);
		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});
adminCopilotRouter.get(
	"/meetings/no-shows",
	async (req: Request, res: Response) => {
		try {
			const items = await db
				.select()
				.from(aiMeetingActions)
				.where(eq(aiMeetingActions.meetingStatus, "no_show"))
				.orderBy(desc(aiMeetingActions.scheduledAt));
			res.json(successResponse(items));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
adminCopilotRouter.get("/meetings/:id", async (req: Request, res: Response) => {
	try {
		const [meeting] = await db
			.select()
			.from(aiMeetingActions)
			.where(eq(aiMeetingActions.id, req.params.id))
			.limit(1);
		if (!meeting)
			return res
				.status(404)
				.json(errorResponse("Meeting not found", "NOT_FOUND"));
		res.json(successResponse(meeting));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});
adminCopilotRouter.get(
	"/meetings/:id/agenda",
	async (req: Request, res: Response) => {
		try {
			const [meeting] = await db
				.select()
				.from(aiMeetingActions)
				.where(eq(aiMeetingActions.id, req.params.id))
				.limit(1);
			if (!meeting)
				return res
					.status(404)
					.json(errorResponse("Meeting not found", "NOT_FOUND"));
			res.json(
				successResponse({ agenda: meeting.description, meetingId: meeting.id }),
			);
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);

adminCopilotRouter.post(
	"/meetings/:id/invite",
	async (req: Request, res: Response) => {
		try {
			const { connectionId } = req.body as { connectionId: string };
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const result = await sendMeetingInvite(
				req.params.id,
				connectionId,
				adminId,
			);
			res.json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "MEETING_INVITE_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/meetings/:id/summary",
	async (req: Request, res: Response) => {
		try {
			const {
				transcript,
				attendeesPresent,
				attendeesAbsent,
				actualDurationMin,
			} = req.body as {
				transcript: string;
				attendeesPresent?: { name: string; email?: string }[];
				attendeesAbsent?: { name: string; email?: string }[];
				actualDurationMin?: number;
			};
			if (!transcript)
				return res
					.status(400)
					.json(errorResponse("transcript is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const result = await generatePostMeetingSummary(
				req.params.id,
				transcript,
				{
					present: attendeesPresent,
					absent: attendeesAbsent,
					actualDurationMin,
				},
				adminId,
			);
			res.json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "MEETING_SUMMARY_ERROR"));
		}
	},
);
adminCopilotRouter.post(
	"/meetings/:id/followups/extract",
	async (req: Request, res: Response) => {
		try {
			const adminId = (req as any).user.id;
			const result = await extractFollowupTasks(req.params.id, adminId);
			res.json(successResponse(result));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "MEETING_FOLLOWUP_ERROR"));
		}
	},
);

adminCopilotRouter.post(
	"/meetings/track-no-shows",
	async (req: Request, res: Response) => {
		try {
			const { connectionId } = req.body as { connectionId: string };
			if (!connectionId)
				return res
					.status(400)
					.json(errorResponse("connectionId is required", "VALIDATION_ERROR"));
			const adminId = (req as any).user.id;
			const count = await trackNoShows(connectionId, adminId);
			res.json(successResponse({ noShowsFollowedUp: count }));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "MEETING_NO_SHOW_ERROR", true));
		}
	},
);

adminCopilotRouter.get(
	"/meetings/:id/followups",
	async (req: Request, res: Response) => {
		try {
			const items = await db
				.select()
				.from(aiMeetingFollowups)
				.where(eq(aiMeetingFollowups.meetingActionId, req.params.id))
				.orderBy(desc(aiMeetingFollowups.createdAt));
			res.json(successResponse(items));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);
// ─────────────────────────────────────────────────────────────────────────────
// COMPLIANCE ALERTS
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.get(
	"/compliance/alerts",
	async (req: Request, res: Response) => {
		try {
			const { page, limit, offset } = getPagination(req.query as any);
			const { severity, status } = req.query as {
				severity?: string;
				status?: string;
			};

			const conditions = [];
			if (severity) conditions.push(eq(aiComplianceAlerts.severity, severity));
			if (status) conditions.push(eq(aiComplianceAlerts.status, status));
			else conditions.push(eq(aiComplianceAlerts.status, "open"));

			const [items, [{ count }]] = await Promise.all([
				db
					.select()
					.from(aiComplianceAlerts)
					.where(and(...conditions))
					.orderBy(desc(aiComplianceAlerts.createdAt))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)` })
					.from(aiComplianceAlerts)
					.where(and(...conditions)),
			]);

			res.json(successResponse(items, { page, limit, total: Number(count) }));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message));
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// UNIVERSAL APPROVAL
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.post("/approve", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const result = await processApproval({
			...req.body,
			adminId: user.id,
			adminRole: user.role,
		});

		if (
			result.success &&
			!result.confirmationRequired &&
			req.body?.action === "send_email_after_confirm" &&
			req.body?.entityId
		) {
			const sent = await sendApprovedEmailReply(req.body.entityId, user.id, {
				editedBody: req.body?.editedContent?.draftReply,
				mailboxEmail: req.body?.mailboxEmail,
			});
			return res.json(successResponse({ ...result, sent }));
		}

		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "APPROVAL_ERROR"));
	}
});

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOGS
// ─────────────────────────────────────────────────────────────────────────────
adminCopilotRouter.get("/audit-logs", async (req: Request, res: Response) => {
	try {
		const { page, limit, offset } = getPagination(req.query as any);
		const { agentType, agentAction, status, userId } = req.query as {
			agentType?: string;
			agentAction?: string;
			status?: string;
			userId?: string;
		};

		const conditions = [];
		if (agentType) conditions.push(eq(aiAuditLogs.agentType, agentType));
		if (agentAction) conditions.push(eq(aiAuditLogs.agentAction, agentAction));
		if (status) conditions.push(eq(aiAuditLogs.status, status));
		if (userId) conditions.push(eq(aiAuditLogs.userId, userId));

		const [items, [{ count }]] = await Promise.all([
			db
				.select()
				.from(aiAuditLogs)
				.where(conditions.length ? and(...conditions) : undefined)
				.orderBy(desc(aiAuditLogs.timestamp))
				.limit(limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)` })
				.from(aiAuditLogs)
				.where(conditions.length ? and(...conditions) : undefined),
		]);

		res.json(successResponse(items, { page, limit, total: Number(count) }));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

// ─────────────────────────────────────────────────────────────────────────────
// EXECUTIVE C-SUITE DESK SUB-AGENTS (COO, CFO, CBO, CCO, CTO)
// ─────────────────────────────────────────────────────────────────────────────

const VALID_DESK_ROLES: ExecutiveRole[] = ["coo", "cfo", "cbo", "cco", "cto", "cio", "ea"];

// ─────────────────────────────────────────────────────────────────────────────
// CLARA-EA EXECUTIVE ASSISTANT CONTROL CENTER (Inbox, Meetings, Travel & Bookings)
// ─────────────────────────────────────────────────────────────────────────────

const conciergeRequestSchema = z.object({
	bookingType: z.enum([
		"flight",
		"train",
		"hotel",
		"cab_transfer",
		"client_appointment",
		"executive_meeting",
		"event_ticket",
	]),
	title: z.string().min(3).max(200),
	travelerOrClient: z.string().min(2).max(120),
	origin: z.string().max(120).optional(),
	destination: z.string().max(120).optional(),
	scheduledDate: z.string().min(4).max(64),
	returnDate: z.string().max(64).optional(),
	budgetInr: z.number().nonnegative().optional(),
	attendeeEmails: z.array(z.string().email()).max(20).optional(),
	preferences: z.string().max(1000).optional(),
	priority: z.enum(["critical", "high", "medium", "low"]).optional(),
});

const conciergeDecisionSchema = z.object({
	decision: z.enum(["approve", "complete", "reject"]),
	notes: z.string().max(500).optional(),
});

/**
 * GET /ea/overview
 * Unified Clara-EA operational telemetry (Gmail DWD status, pending drafts, meetings, bookings).
 */
adminCopilotRouter.get("/ea/overview", async (_req: Request, res: Response) => {
	try {
		const overview = await getEaExecutiveOverview();
		res.json(successResponse(overview));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "EA_OVERVIEW_ERROR"));
	}
});

/**
 * GET /ea/financial-briefing
 * Strictly READ-ONLY Demat, Holdings, Bank & RBI Account Aggregator briefing for the signed-in Admin.
 */
adminCopilotRouter.get(
	"/ea/financial-briefing",
	async (req: Request, res: Response) => {
		try {
			const user = (req as any).user;
			const briefing = await getEaFinancialBriefing(user.id);
			res.json(successResponse(briefing));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "EA_FINANCIAL_BRIEFING_ERROR"));
		}
	},
);

const ownAccountPolicySchema = z.object({
	enabled: z.boolean().optional(),
	allowDematOrderDrafts: z.boolean().optional(),
	allowBankTransferDrafts: z.boolean().optional(),
	allowAutoMonitoringAlerts: z.boolean().optional(),
	maxSingleDraftAmountInr: z.number().min(1000).max(5_000_000).optional(),
});

const ownAccountActionSchema = z.object({
	actionType: z.enum([
		"demat_buy_draft",
		"demat_sell_draft",
		"demat_rebalance_draft",
		"sip_schedule_draft",
		"bank_transfer_draft",
		"bill_payment_draft",
		"aa_consent_refresh",
	]),
	title: z.string().min(3).max(200),
	instrumentOrPayee: z.string().min(2).max(160),
	amountInr: z.number().nonnegative(),
	quantity: z.number().nonnegative().optional(),
	accountLabel: z.string().max(120).optional(),
	rationale: z.string().max(1000).optional(),
	priority: z.enum(["critical", "high", "medium", "low"]).optional(),
});

const ownAccountConfirmSchema = z.object({
	decision: z.enum(["approve", "reject"]),
	confirmationToken: z.string().optional(),
	notes: z.string().max(500).optional(),
});

/**
 * GET /ea/own-account/policy
 * Returns the signed-in Admin's Clara-EA Own-Account delegation policy.
 */
adminCopilotRouter.get(
	"/ea/own-account/policy",
	async (req: Request, res: Response) => {
		try {
			const user = (req as any).user;
			const policy = await getOwnAccountPolicy(user.id);
			res.json(successResponse(policy));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "EA_OWN_ACCOUNT_POLICY_ERROR"));
		}
	},
);

/**
 * PUT /ea/own-account/policy
 * Allows the signed-in Admin to enable/disable Clara-EA own-account scopes & INR draft cap.
 */
adminCopilotRouter.put(
	"/ea/own-account/policy",
	async (req: Request, res: Response) => {
		try {
			const parsed = ownAccountPolicySchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(
						errorResponse(
							parsed.error.issues.map((i) => i.message).join("; "),
							"VALIDATION_ERROR",
						),
					);
			}
			const user = (req as any).user;
			const updated = await updateOwnAccountPolicy(user.id, parsed.data);
			res.json(successResponse(updated));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "EA_OWN_ACCOUNT_POLICY_UPDATE_ERROR"));
		}
	},
);

/**
 * GET /ea/own-account/actions
 * Paginated list of Clara-EA own-account Demat & Bank action drafts for the signed-in Admin.
 */
adminCopilotRouter.get(
	"/ea/own-account/actions",
	async (req: Request, res: Response) => {
		try {
			const user = (req as any).user;
			const { page, limit } = getPagination(req.query as any);
			const status =
				typeof req.query.status === "string" && req.query.status.trim()
					? req.query.status.trim()
					: undefined;
			const result = await listOwnAccountActions(user.id, {
				page,
				limit,
				status,
			});
			res.json(
				successResponse(result.items, {
					page: result.page,
					limit: result.limit,
					total: result.total,
					engine_version: result.engine_version,
					calculation_timestamp: result.calculation_timestamp,
				}),
			);
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "EA_OWN_ACCOUNT_LIST_ERROR"));
		}
	},
);

/**
 * POST /ea/own-account/actions
 * Stages an own-account Demat/Bank draft (enforces Admin's policy toggles & INR cap).
 */
adminCopilotRouter.post(
	"/ea/own-account/actions",
	async (req: Request, res: Response) => {
		try {
			const parsed = ownAccountActionSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(
						errorResponse(
							parsed.error.issues.map((i) => i.message).join("; "),
							"VALIDATION_ERROR",
						),
					);
			}
			const user = (req as any).user;
			const created = await createOwnAccountActionDraft(user.id, parsed.data);
			res.status(201).json(successResponse(created));
		} catch (err: any) {
			const statusCode =
				err?.message?.includes("disabled") || err?.message?.includes("exceeds")
					? 403
					: 500;
			res
				.status(statusCode)
				.json(errorResponse(err.message, "EA_OWN_ACCOUNT_CREATE_ERROR"));
		}
	},
);

/**
 * POST /ea/own-account/actions/:id/confirm
 * 2-step Admin confirmation or cancellation of an own-account Demat/Bank draft.
 */
adminCopilotRouter.post(
	"/ea/own-account/actions/:id/confirm",
	async (req: Request, res: Response) => {
		try {
			const parsed = ownAccountConfirmSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(
						errorResponse(
							parsed.error.issues.map((i) => i.message).join("; "),
							"VALIDATION_ERROR",
						),
					);
			}
			const user = (req as any).user;
			const result = await confirmOwnAccountAction(
				user.id,
				req.params.id,
				parsed.data.decision,
				{
					confirmationToken: parsed.data.confirmationToken,
					notes: parsed.data.notes,
				},
			);
			res.json(successResponse(result));
		} catch (err: any) {
			res
				.status(400)
				.json(errorResponse(err.message, "EA_OWN_ACCOUNT_CONFIRM_ERROR"));
		}
	},
);

// ── CLARA EA "Today" business briefing ──

/**
 * GET /ea/today
 * Ranked top-5 recommended next steps for the Admin, desk pulse, approval backlog (decision support only).
 */
adminCopilotRouter.get("/ea/today", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const briefing = await claraEaTodayService.getTodayBriefing(user.id);
		res.json(
			successResponse(briefing, {
				engine_version: briefing.engine_version,
				partial: briefing.warnings.length > 0,
			}),
		);
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "EA_TODAY_BRIEFING_ERROR", true));
	}
});

// ── Own-Account Monthly Profit Target Mode (expiry-to-expiry cycles, 5th-of-month withdrawal) ──

const profitTargetConfigSchema = z.object({
	enabled: z.boolean().optional(),
	targetPct: z.number().min(0.25).max(5).optional(),
	monthlyLossLimitPct: z.number().min(0.5).max(10).optional(),
	dailyLossLimitPct: z.number().min(0.25).max(5).optional(),
	withdrawalDayOfMonth: z.number().int().min(3).max(10).optional(),
	onTargetReached: z.enum(["halt", "defensive"]).optional(),
	withdrawalMode: z.enum(["reserve", "cycle_profit"]).optional(),
	warmupMonths: z.number().int().min(0).max(12).optional(),
	profitSideGuards: z.boolean().optional(),
	maxRiskPerTradePct: z.number().min(0.1).max(50).optional(),
	resetPrincipal: z.boolean().optional(),
	engineIds: z.array(z.string().min(1).max(80)).max(10).optional(),
	beneficiaryLabel: z.string().min(1).max(120).optional(),
});

/**
 * GET /ea/own-account/profit-target
 * Config, live expiry-cycle P&L, current sizing modulation, 12-cycle withdrawal calendar, recent sweeps.
 */
adminCopilotRouter.get(
	"/ea/own-account/profit-target",
	async (_req: Request, res: Response) => {
		try {
			const status = await monthlyProfitTargetService.getStatus();
			res.json(successResponse(status));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "EA_PROFIT_TARGET_STATUS_ERROR"));
		}
	},
);

/**
 * PUT /ea/own-account/profit-target
 * Updates the monthly profit target config. The signed-in admin becomes the withdrawal draft owner.
 */
adminCopilotRouter.put(
	"/ea/own-account/profit-target",
	async (req: Request, res: Response) => {
		try {
			const parsed = profitTargetConfigSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(
						errorResponse(
							parsed.error.issues.map((i) => i.message).join("; "),
							"VALIDATION_ERROR",
						),
					);
			}
			const user = (req as any).user;
			const updated = await monthlyProfitTargetService.updateConfig(user.id, parsed.data);
			res.json(successResponse(updated));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "EA_PROFIT_TARGET_UPDATE_ERROR"));
		}
	},
);

/**
 * POST /ea/own-account/profit-target/sweep
 * Manually runs the withdrawal sweep (idempotent per cycle). Body: { dryRun?: boolean }.
 * Only stages a Clara-EA bank_transfer_draft — never moves money.
 */
adminCopilotRouter.post(
	"/ea/own-account/profit-target/sweep",
	async (req: Request, res: Response) => {
		try {
			const dryRun = req.body?.dryRun === true;
			const result = await monthlyProfitTargetService.runProfitSweep(new Date(), {
				dryRun,
				triggeredBy: "api",
			});
			res.json(successResponse(result));
		} catch (err: any) {
			res.status(500).json(errorResponse(err.message, "EA_PROFIT_SWEEP_ERROR"));
		}
	},
);

/**
 * GET /ea/bookings
 * Paginated list of Clara-EA travel, ticket, and appointment booking requests.
 */
adminCopilotRouter.get("/ea/bookings", async (req: Request, res: Response) => {
	try {
		const { page, limit } = getPagination(req.query as any);
		const status =
			typeof req.query.status === "string" && req.query.status.trim()
				? req.query.status.trim()
				: undefined;
		const result = await listConciergeRequests({ page, limit, status });
		res.json(
			successResponse(result.items, {
				page: result.page,
				limit: result.limit,
				total: result.total,
				engine_version: result.engine_version,
				calculation_timestamp: result.calculation_timestamp,
			}),
		);
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "EA_BOOKINGS_LIST_ERROR"));
	}
});

/**
 * POST /ea/bookings
 * Creates a new Clara-EA booking / appointment draft (FASP-AI v1.0 draft-only guardrail).
 */
adminCopilotRouter.post("/ea/bookings", async (req: Request, res: Response) => {
	try {
		const parsed = conciergeRequestSchema.safeParse(req.body);
		if (!parsed.success) {
			return res
				.status(400)
				.json(
					errorResponse(
						parsed.error.issues.map((i) => i.message).join("; "),
						"VALIDATION_ERROR",
					),
				);
		}
		const user = (req as any).user;
		const created = await createConciergeRequest(parsed.data, user.id);
		res.status(201).json(successResponse(created));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "EA_BOOKING_CREATE_ERROR"));
	}
});

/**
 * POST /ea/bookings/:id/decision
 * Admin human-in-the-loop approval, completion, or cancellation of a Clara-EA booking draft.
 */
adminCopilotRouter.post(
	"/ea/bookings/:id/decision",
	async (req: Request, res: Response) => {
		try {
			const parsed = conciergeDecisionSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(
						errorResponse(
							parsed.error.issues.map((i) => i.message).join("; "),
							"VALIDATION_ERROR",
						),
					);
			}
			const user = (req as any).user;
			const updated = await updateConciergeDecision(
				req.params.id,
				parsed.data.decision,
				user.id,
				parsed.data.notes,
			);
			res.json(successResponse(updated));
		} catch (err: any) {
			res
				.status(500)
				.json(errorResponse(err.message, "EA_BOOKING_DECISION_ERROR"));
		}
	},
);

/**
 * GET /desks/:role/status
 * Fetches real-time sub-agent telemetry, Clara executive briefing, and pending action drafts.
 */
adminCopilotRouter.get("/desks/:role/status", async (req: Request, res: Response) => {
	try {
		const role = req.params.role as ExecutiveRole;
		if (!VALID_DESK_ROLES.includes(role)) {
			return res
				.status(400)
				.json(errorResponse(`Invalid desk role: ${role}. Valid roles: ${VALID_DESK_ROLES.join(", ")}`, "INVALID_ROLE"));
		}

		const user = (req as any).user;
		const status = await executiveSubAgentEngine.getDeskStatus(role, user?.id);
		res.json(successResponse(status));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * POST /desks/:role/audit
 * Triggers an on-demand deep autonomous audit by the specialized sub-agent (e.g. Clara-COO, Clara-CTO).
 */
adminCopilotRouter.post("/desks/:role/audit", async (req: Request, res: Response) => {
	try {
		const role = req.params.role as ExecutiveRole;
		if (!VALID_DESK_ROLES.includes(role)) {
			return res
				.status(400)
				.json(errorResponse(`Invalid desk role: ${role}`, "INVALID_ROLE"));
		}

		const user = (req as any).user;
		const result = await executiveSubAgentEngine.runAutonomousAudit(role, user?.id || "admin");
		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * POST /desks/:role/execute-action
 * Human-in-the-loop 1-click execution or dismissal of an action draft (FASP-AI v1.0 compliant).
 */
adminCopilotRouter.post("/desks/:role/execute-action", async (req: Request, res: Response) => {
	try {
		const role = req.params.role as ExecutiveRole;
		if (!VALID_DESK_ROLES.includes(role)) {
			return res
				.status(400)
				.json(errorResponse(`Invalid desk role: ${role}`, "INVALID_ROLE"));
		}
		const { draftId, action, notes } = req.body;
		const user = (req as any).user;

		if (!draftId) {
			return res.status(400).json(errorResponse("draftId is required", "BAD_REQUEST"));
		}

		const result = await executiveSubAgentEngine.executeDeskAction({
			role,
			draftId,
			action,
			adminUserId: user?.id,
			userRole: user?.role,
			userEmail: user?.email,
			notes,
		});

		res.json(successResponse(result));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * GET /desks/master-mentorship
 * Retrieves Clara Copilot's master cross-desk coordination matrix and tailored executive mentorship directives.
 */
adminCopilotRouter.get("/desks/master-mentorship", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const mentorship = await executiveSubAgentEngine.getMasterMentorship(user?.id);
		res.json(successResponse(mentorship));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * POST /desks/mentorship-advice
 * Allows executives or team members to consult Clara Mentor on operational, financial, or regulatory challenges.
 */
adminCopilotRouter.post("/desks/mentorship-advice", async (req: Request, res: Response) => {
	try {
		const { role, topic, question } = req.body;
		const user = (req as any).user;
		const guidance = await executiveSubAgentEngine.askMentorshipCoach(
			(role as ExecutiveRole) || "coo",
			topic || "General Execution",
			question || "",
			user?.id,
		);
		res.json(successResponse(guidance));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * GET /desks/coo/ca-portal-operations
 * Returns live CA Portal operational telemetry (ITR filing assistance, TDS/GST/ROC
 * statutory filings, notice reconciliation queue, expiring DSC tokens & empanelled CAs)
 * formally owned and assisted by the Clara-COO Executive Desk.
 */
adminCopilotRouter.get("/desks/coo/ca-portal-operations", async (_req: Request, res: Response) => {
	try {
		const snapshot = await executiveSubAgentEngine.getCaPortalOversightSnapshot();
		res.json(successResponse(snapshot));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * GET /desks/cto/resilience-cockpit
 * Detailed SEBI CSCRF, NTP time sync, Disaster Recovery, and DevSecOps telemetry for the CTO Desk.
 */
adminCopilotRouter.get("/desks/cto/resilience-cockpit", async (_req: Request, res: Response) => {
	try {
		const cockpitData = await executiveSubAgentEngine.getCTOResilienceCockpit();
		res.json(successResponse(cockpitData));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

const sopAmendmentRequestSchema = z.object({
	parameterKey: z.string().min(2).max(64),
	proposedValue: z.unknown(),
	rationale: z.string().min(5).max(1000),
	proposedByDesk: z.enum(["cbo", "cco", "cfo", "cto"]).default("cbo"),
});

/**
 * GET /desks/cbo/academy-sop
 * Returns active Green-Zone YT-SOP v3.5.0 parameters, live AQS audience telemetry, queue runway,
 * and the versioned Executive Desk SOP amendment audit ledger.
 */
adminCopilotRouter.get("/desks/cbo/academy-sop", async (_req: Request, res: Response) => {
	try {
		const snapshot = await getAudienceQualitySnapshot();
		res.json(successResponse(snapshot));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "SOP_SNAPSHOT_ERROR"));
	}
});

/**
 * POST /desks/cbo/academy-sop/evolve
 * Empowers Clara-CBO to autonomously evolve Green-Zone SOP parameters from live AQS audience telemetry
 * OR apply an explicit CBO/Executive Desk parameter override gated by the Clara-CCO Veto Firewall.
 */
adminCopilotRouter.post("/desks/cbo/academy-sop/evolve", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const actorId = user?.id || "clara-cbo-executive";

		if (req.body && typeof req.body.parameterKey === "string") {
			const parsed = sopAmendmentRequestSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(errorResponse(parsed.error.issues.map((i) => i.message).join("; "), "VALIDATION_ERROR"));
			}
			const snapshot = await getAudienceQualitySnapshot();
			const prev =
				(snapshot.activeParameters as unknown as Record<string, unknown>)[parsed.data.parameterKey] ?? null;
			const result = await applyExecutiveSopAmendment(
				{
					parameterKey: parsed.data.parameterKey,
					previousValue: prev,
					proposedValue: parsed.data.proposedValue,
					rationale: parsed.data.rationale,
					proposedByDesk: parsed.data.proposedByDesk,
					aqsScore: snapshot.telemetry.avgAqsScore,
					evidenceMetrics: { channelTelemetry: snapshot.telemetry },
				},
				actorId,
				"api",
			);
			return res.json(successResponse(result));
		}

		const evolution = await runCboAudienceEvolutionCycle(actorId, "api");
		res.json(successResponse(evolution));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "SOP_EVOLVE_ERROR"));
	}
});

/**
 * POST /desks/cbo/academy-sop/:id/rollback
 * 1-click Executive Desk rollback of a previously applied SOP amendment.
 */
adminCopilotRouter.post("/desks/cbo/academy-sop/:id/rollback", async (req: Request, res: Response) => {
	try {
		const amendmentId = Number(req.params.id);
		if (!Number.isInteger(amendmentId) || amendmentId <= 0) {
			return res.status(400).json(errorResponse("Valid numeric amendment id is required", "INVALID_ID"));
		}
		const user = (req as any).user;
		const updated = await rollbackSopAmendment(amendmentId, user?.id || "admin");
		if (!updated) {
			return res.status(404).json(errorResponse("SOP amendment not found", "NOT_FOUND"));
		}
		res.json(successResponse(updated));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "SOP_ROLLBACK_ERROR"));
	}
});

/**
 * POST /desks/cbo/gurukul-sop/evolve
 * Federated proxy empowering Clara-CBO to trigger profit-weighted Gurukul GAPS+AQS SOP Evolution.
 */
adminCopilotRouter.post("/desks/cbo/gurukul-sop/evolve", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const actorId = user?.id || "clara-cbo-executive";
		let override: { parameterKey: string; proposedValue: unknown; rationale: string } | undefined;
		if (req.body && typeof req.body.parameterKey === "string") {
			const parsed = sopAmendmentRequestSchema.safeParse(req.body);
			if (!parsed.success) {
				return res
					.status(400)
					.json(errorResponse(parsed.error.issues.map((i) => i.message).join("; "), "VALIDATION_ERROR"));
			}
			override = {
				parameterKey: parsed.data.parameterKey,
				proposedValue: parsed.data.proposedValue,
				rationale: parsed.data.rationale,
			};
		}
		const result = await triggerGurukulExecutiveSopEvolution(actorId, override);
		if (!result.ok) {
			return res.status(502).json(errorResponse(result.reason || "Gurukul evolution failed", "GURUKUL_SOP_EVOLVE_FAILED"));
		}
		res.json(successResponse(result.data));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "GURUKUL_SOP_EVOLVE_ERROR"));
	}
});

/**
 * POST /desks/cbo/gurukul-sop/:id/rollback
 * Federated 1-click Executive Desk rollback of a Gurukul SOP amendment.
 */
adminCopilotRouter.post("/desks/cbo/gurukul-sop/:id/rollback", async (req: Request, res: Response) => {
	try {
		const amendmentId = Number(req.params.id);
		if (!Number.isInteger(amendmentId) || amendmentId <= 0) {
			return res.status(400).json(errorResponse("Valid numeric amendment id is required", "INVALID_ID"));
		}
		const user = (req as any).user;
		const result = await rollbackGurukulExecutiveSopAmendment(amendmentId, user?.id || "admin");
		if (!result.ok) {
			return res.status(502).json(errorResponse(result.reason || "Gurukul rollback failed", "GURUKUL_SOP_ROLLBACK_FAILED"));
		}
		res.json(successResponse(result.data));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "GURUKUL_SOP_ROLLBACK_ERROR"));
	}
});

/**
 * POST /desks/cbo/gurukul-commercial
 * Executive Desk control to tune Gurukul's live featured promo offer and bounded free-tier quotas.
 */
adminCopilotRouter.post("/desks/cbo/gurukul-commercial", async (req: Request, res: Response) => {
	try {
		const schema = z.object({
			featuredPromoCode: z
				.enum(["NONE", "GURUKUL15", "BOARD20", "FAMILY25", "TEACHER20"])
				.optional(),
			sprintPassBannerEnabled: z.boolean().optional(),
			freeDailyGuruLimit: z.number().int().min(3).max(10).optional(),
			freeWeeklyChapterLimit: z.number().int().min(1).max(5).optional(),
			freeDailyMockLimit: z.number().int().min(1).max(3).optional(),
			freeDailyStudioLimit: z.number().int().min(1).max(5).optional(),
			freeDailyVivaLimit: z.number().int().min(1).max(3).optional(),
			b2bOutreachPromoCode: z.enum(["TEACHER20", "GURUKUL15"]).optional(),
		});
		const parsed = schema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return res
				.status(400)
				.json(errorResponse(parsed.error.issues.map((i) => i.message).join("; "), "VALIDATION_ERROR"));
		}
		const user = (req as any).user;
		const result = await updateFederatedGurukulCommercialPolicy(parsed.data, user?.id || "clara-cbo-executive");
		if (!result.ok) {
			return res.status(502).json(errorResponse(result.reason || "Commercial update failed", "GURUKUL_COMMERCIAL_FAILED"));
		}
		res.json(successResponse(result.data));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "GURUKUL_COMMERCIAL_ERROR"));
	}
});

/**
 * POST /desks/cbo/gurukul-coupons/issue
 * 1-click signed referral/partner coupon minter (`GRKREF-...`) verified offline by gurukul.fintekpro.com.
 */
adminCopilotRouter.post("/desks/cbo/gurukul-coupons/issue", async (req: Request, res: Response) => {
	try {
		const schema = z.object({
			discountPct: z.number().int().min(5).max(40).default(15),
			validDays: z.number().int().min(1).max(180).default(30),
			partnerLabel: z.string().min(2).max(80).default("Executive Partner"),
		});
		const parsed = schema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return res
				.status(400)
				.json(errorResponse(parsed.error.issues.map((i) => i.message).join("; "), "VALIDATION_ERROR"));
		}
		const user = (req as any).user;
		const issued = await issueFederatedGurukulReferralCoupon({
			...parsed.data,
			actorId: user?.id || "clara-cbo-executive",
		});
		if (!issued.ok) {
			return res.status(500).json(errorResponse(issued.reason || "Coupon minting failed", "GURUKUL_COUPON_MINT_FAILED"));
		}
		res.json(successResponse(issued));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "GURUKUL_COUPON_MINT_ERROR"));
	}
});

/**
 * POST /desks/cbo/gurukul-b2b/campaign-batch
 * Zero-PII federated trigger dispatching a bounded CBSE principal outreach batch inside gurukul-app.
 */
adminCopilotRouter.post("/desks/cbo/gurukul-b2b/campaign-batch", async (req: Request, res: Response) => {
	try {
		const schema = z.object({
			regionFilter: z.enum(["all", "odisha_only", "metro_only"]).optional().default("odisha_only"),
			batchSize: z.number().int().min(1).max(10).optional().default(5),
			couponCode: z.enum(["TEACHER20", "GURUKUL15"]).optional().default("TEACHER20"),
			dryRun: z.boolean().optional().default(true),
		});
		const parsed = schema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return res
				.status(400)
				.json(errorResponse(parsed.error.issues.map((i) => i.message).join("; "), "VALIDATION_ERROR"));
		}
		const user = (req as any).user;
		const idempotencyKey =
			typeof req.header("Idempotency-Key") === "string"
				? req.header("Idempotency-Key")
				: undefined;
		const result = await triggerFederatedGurukulB2bCampaignBatch(
			{ ...parsed.data, idempotencyKey },
			user?.id || "clara-cbo-executive",
		);
		if (!result.ok) {
			return res
				.status(502)
				.json(errorResponse(result.reason || "B2B campaign trigger failed", "GURUKUL_B2B_CAMPAIGN_FAILED"));
		}
		res.json(successResponse(result.data));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message, "GURUKUL_B2B_CAMPAIGN_ERROR"));
	}
});

/**
 * POST /desks/cto/cert-in-report
 * Generates an automated CERT-In Form-C Statutory Cyber Incident Dispatch Form complying with § 70B IT Act 2000 & SEBI CSCRF.
 */
adminCopilotRouter.post("/desks/cto/cert-in-report", async (req: Request, res: Response) => {
	try {
		const { classification, affectedSystems, containmentActions, rootCauseAnalysis } = req.body;
		const user = (req as any).user;
		const report = await executiveSubAgentEngine.generateCertInReport({
			classification,
			affectedSystems,
			containmentActions,
			rootCauseAnalysis,
			reportedBy: user ? `${user.username || user.email} (${user.role})` : "CTO Operational Desk",
		});
		res.json(successResponse(report));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * POST /desks/cto/trigger-dr-drill
 * Executes an automated Disaster Recovery simulated failover drill and verifies secondary region standby health.
 */
adminCopilotRouter.post("/desks/cto/trigger-dr-drill", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		const drillResult = await executiveSubAgentEngine.triggerDisasterRecoveryDrill(user?.id || "admin");
		res.json(successResponse(drillResult));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * GET /ai-budget
 * Returns live OpenAI $20 paid fallback budget & spend telemetry for Clara-CFO Desk.
 */
adminCopilotRouter.get("/ai-budget", async (_req: Request, res: Response) => {
	try {
		const { aiService } = await import("../services/ai-service");
		res.json(successResponse(aiService.getOpenAIBudgetStatus()));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});

/**
 * POST /ai-budget
 * Updates OpenAI paid fallback caps or pause state (human-in-the-loop CFO control).
 */
adminCopilotRouter.post("/ai-budget", async (req: Request, res: Response) => {
	try {
		const { dailyCapUsd, totalCapUsd, paused, resetDaily } = req.body ?? {};
		const { aiService } = await import("../services/ai-service");
		const user = (req as any).user;

		if (resetDaily === true) {
			aiService.resetOpenAIDailySpend();
		}

		const updated = aiService.updateOpenAIBudgetConfig({
			...(typeof dailyCapUsd === "number" ? { dailyCapUsd } : {}),
			...(typeof totalCapUsd === "number" ? { totalCapUsd } : {}),
			...(typeof paused === "boolean" ? { paused } : {}),
		});

		try {
			await db.insert(aiAuditLogs).values({
				agentType: "clara_cfo_agent",
				agentAction: "update_openai_fallback_budget",
				userId: user?.id,
				userRole: user?.role,
				entityType: "openai_fallback_budget",
				entityId: "gpt-5-nano",
				inputContext: { dailyCapUsd, totalCapUsd, paused, resetDaily },
				outputSummary: `Clara-CFO updated OpenAI fallback budget: dailyCap=$${updated.dailyCapUsd}, totalCap=$${updated.totalCapUsd}, paused=${updated.paused}.`,
				approvalStatus: "approved",
				approvingAdmin: user?.id || "admin",
				confidenceScore: 1.0,
				modelVersion: "Clara Core v3.0",
				status: "success",
			});
		} catch {
			// Non-fatal audit log write
		}

		res.json(successResponse(updated));
	} catch (err: any) {
		res.status(500).json(errorResponse(err.message));
	}
});
