/**
 * eaOwnAccountService.ts — Clara-EA Own-Account Management (Admin Self-Service)
 *
 * Purpose:
 *   Allows an authenticated Admin from the Admin Portal (/admin/copilot/ea) to
 *   explicitly grant/revoke Clara-EA permissions to assist with their OWN Demat &
 *   Bank accounts — strictly under FASP-AI v1.0 & SEBI/RBI guardrails:
 *   - Admin configures opt-in scopes and per-draft INR limits (persisted in `admin_settings`).
 *   - Clara-EA stages own-account order, SIP, rebalance, bank transfer, or bill-payment
 *     drafts in `ai_admin_tasks` (`source = "clara_ea_own_account"`), strictly scoped to
 *     the signed-in Admin's own `userId`.
 *   - Every approval requires a 2-step confirmation token before handoff to broker/bank
 *     2FA/OTP/eDIS execution.
 *   - Autonomous execution without Admin confirmation is permanently disabled.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0 + FASP-AI v1.0).
 */

import { db } from "../../db";
import { adminSettings } from "@shared/schema";
import { aiAdminTasks } from "@shared/schema/admin-copilot";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { auditLog, logCopilotEvent } from "../../logger";

export type OwnAccountActionType =
	| "demat_buy_draft"
	| "demat_sell_draft"
	| "demat_rebalance_draft"
	| "sip_schedule_draft"
	| "bank_transfer_draft"
	| "bill_payment_draft"
	| "aa_consent_refresh";

export interface ClaraEaOwnAccountPolicy {
	enabled: boolean;
	allowDematOrderDrafts: boolean;
	allowBankTransferDrafts: boolean;
	allowAutoMonitoringAlerts: boolean;
	maxSingleDraftAmountInr: number;
	/** Locked FASP-AI v1.0 invariant: always true */
	requireTwoStepConfirmation: true;
	/** Locked FASP-AI v1.0 invariant: always false */
	autonomousExecutionAllowed: false;
	updatedAt: string;
	updatedBy: string;
	engine_version: string;
	calculation_timestamp: string;
}

export interface OwnAccountActionInput {
	actionType: OwnAccountActionType;
	title: string;
	instrumentOrPayee: string;
	amountInr: number;
	quantity?: number;
	accountLabel?: string;
	rationale?: string;
	priority?: "critical" | "high" | "medium" | "low";
}

export interface OwnAccountActionRecord {
	id: string;
	actionType: OwnAccountActionType;
	title: string;
	instrumentOrPayee: string;
	amountInr: number;
	quantity?: number;
	accountLabel?: string;
	rationale?: string;
	checklist: string[];
	status: string;
	approvalStatus: string;
	priority: string;
	confidenceScore: number;
	modelVersion: string;
	createdAt: string;
	updatedAt: string;
}

const ENGINE_VERSION = "clara-ea-own-account@1.0";
const MODEL_VERSION = "Clara-EA Core v3.0";
const OWN_ACCOUNT_SOURCE = "clara_ea_own_account";
const LEGACY_OWN_ACCOUNT_SOURCE = "iris_ea_own_account";
const OWN_ACCOUNT_SOURCES = [OWN_ACCOUNT_SOURCE, LEGACY_OWN_ACCOUNT_SOURCE];
const MAX_ALLOWED_CAP_INR = 5_000_000; // ₹50 Lakh safety ceiling per draft

const pendingConfirmations = new Map<
	string,
	{ adminUserId: string; actionId: string; expiresAt: number }
>();

function policyKey(adminUserId: string): string {
	return `clara_ea_own_account_policy:${adminUserId}`;
}

function legacyPolicyKey(adminUserId: string): string {
	return `iris_ea_own_account_policy:${adminUserId}`;
}

function defaultPolicy(adminUserId: string): ClaraEaOwnAccountPolicy {
	const now = new Date().toISOString();
	return {
		enabled: false,
		allowDematOrderDrafts: false,
		allowBankTransferDrafts: false,
		allowAutoMonitoringAlerts: true,
		maxSingleDraftAmountInr: 100_000,
		requireTwoStepConfirmation: true,
		autonomousExecutionAllowed: false,
		updatedAt: now,
		updatedBy: adminUserId,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: now,
	};
}

function isDematAction(type: OwnAccountActionType): boolean {
	return (
		type === "demat_buy_draft" ||
		type === "demat_sell_draft" ||
		type === "demat_rebalance_draft" ||
		type === "sip_schedule_draft"
	);
}

function isBankAction(type: OwnAccountActionType): boolean {
	return type === "bank_transfer_draft" || type === "bill_payment_draft";
}

function buildOwnAccountChecklist(input: OwnAccountActionInput): string[] {
	switch (input.actionType) {
		case "demat_buy_draft":
		case "demat_rebalance_draft":
		case "sip_schedule_draft":
			return [
				`Verify ${input.instrumentOrPayee} allocation against Admin risk profile & margin`,
				`Confirm draft amount ₹${input.amountInr.toLocaleString("en-IN")} is within own-account policy cap`,
				"Complete 2-step Admin confirmation in Clara-EA",
				"Authorize final order execution in broker session (Upstox/exchange 2FA)",
			];
		case "demat_sell_draft":
			return [
				`Verify free (non-pledged) holdings for ${input.instrumentOrPayee}`,
				"Estimate STCG/LTCG tax impact prior to order placement",
				"Complete 2-step Admin confirmation in Clara-EA",
				"Authorize CDSL/NSDL eDIS (TPIN + OTP) at execution time",
			];
		case "bank_transfer_draft":
		case "bill_payment_draft":
			return [
				`Verify beneficiary / biller details for ${input.instrumentOrPayee}`,
				`Confirm debit amount ₹${input.amountInr.toLocaleString("en-IN")} is within own-account policy cap`,
				"Complete 2-step Admin confirmation in Clara-EA",
				"Complete bank OTP / MPIN authorization to release funds",
			];
		case "aa_consent_refresh":
		default:
			return [
				"Review RBI Account Aggregator (Finvu) consent scope & validity window",
				"Approve OTP consent on Finvu AA redirect to refresh read-only bank/demat feeds",
			];
	}
}

function parseTaskToOwnAccountAction(row: {
	id: string;
	title: string;
	description: string | null;
	status: string | null;
	approvalStatus: string | null;
	priority: string | null;
	confidenceScore: number | null;
	modelVersion: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
}): OwnAccountActionRecord {
	let parsed: Record<string, unknown> = {};
	try {
		parsed = row.description ? JSON.parse(row.description) : {};
	} catch {
		parsed = { rationale: row.description };
	}

	return {
		id: row.id,
		actionType: (parsed.actionType as OwnAccountActionType) || "demat_buy_draft",
		title: row.title,
		instrumentOrPayee: String(parsed.instrumentOrPayee || "—"),
		amountInr: Number(parsed.amountInr ?? 0),
		quantity: typeof parsed.quantity === "number" ? parsed.quantity : undefined,
		accountLabel:
			typeof parsed.accountLabel === "string" ? parsed.accountLabel : undefined,
		rationale:
			typeof parsed.rationale === "string" ? parsed.rationale : undefined,
		checklist: Array.isArray(parsed.checklist)
			? (parsed.checklist as string[])
			: [],
		status: row.status || "draft",
		approvalStatus: row.approvalStatus || "draft",
		priority: row.priority || "medium",
		confidenceScore:
			typeof row.confidenceScore === "number" ? row.confidenceScore : 0.94,
		modelVersion: row.modelVersion || MODEL_VERSION,
		createdAt: row.createdAt
			? new Date(row.createdAt).toISOString()
			: new Date().toISOString(),
		updatedAt: row.updatedAt
			? new Date(row.updatedAt).toISOString()
			: new Date().toISOString(),
	};
}

/**
 * Purpose: Fetches the signed-in Admin's Clara-EA Own-Account delegation policy.
 * Inputs: adminUserId (string).
 * Outputs: ClaraEaOwnAccountPolicy with FASP-AI v1.0 invariants enforced.
 * Edge cases: Returns safe disabled default if DB setting does not exist or is unreachable.
 */
export async function getOwnAccountPolicy(
	adminUserId: string,
): Promise<ClaraEaOwnAccountPolicy> {
	const fallback = defaultPolicy(adminUserId);
	try {
		const [primaryRow] = await db
			.select()
			.from(adminSettings)
			.where(eq(adminSettings.key, policyKey(adminUserId)))
			.limit(1);

		const row =
			primaryRow ??
			(
				await db
					.select()
					.from(adminSettings)
					.where(eq(adminSettings.key, legacyPolicyKey(adminUserId)))
					.limit(1)
			)[0];

		if (!row || !row.value || typeof row.value !== "object") {
			return fallback;
		}
		const val = row.value as Record<string, unknown>;
		return {
			enabled: Boolean(val.enabled),
			allowDematOrderDrafts: Boolean(val.allowDematOrderDrafts),
			allowBankTransferDrafts: Boolean(val.allowBankTransferDrafts),
			allowAutoMonitoringAlerts:
				val.allowAutoMonitoringAlerts === undefined
					? true
					: Boolean(val.allowAutoMonitoringAlerts),
			maxSingleDraftAmountInr: Math.min(
				MAX_ALLOWED_CAP_INR,
				Math.max(1000, Number(val.maxSingleDraftAmountInr ?? 100_000)),
			),
			requireTwoStepConfirmation: true,
			autonomousExecutionAllowed: false,
			updatedAt: row.updatedAt
				? new Date(row.updatedAt).toISOString()
				: fallback.updatedAt,
			updatedBy: row.updatedBy || adminUserId,
			engine_version: ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	} catch {
		return fallback;
	}
}

/**
 * Purpose: Updates the signed-in Admin's Clara-EA Own-Account delegation policy.
 * Inputs: adminUserId, partial policy updates.
 * Outputs: Saved ClaraEaOwnAccountPolicy.
 * Edge cases: Always forces requireTwoStepConfirmation=true & autonomousExecutionAllowed=false.
 */
export async function updateOwnAccountPolicy(
	adminUserId: string,
	patch: Partial<{
		enabled: boolean;
		allowDematOrderDrafts: boolean;
		allowBankTransferDrafts: boolean;
		allowAutoMonitoringAlerts: boolean;
		maxSingleDraftAmountInr: number;
	}>,
): Promise<ClaraEaOwnAccountPolicy> {
	const startMs = Date.now();
	const current = await getOwnAccountPolicy(adminUserId);
	const now = new Date();

	const next: ClaraEaOwnAccountPolicy = {
		enabled:
			typeof patch.enabled === "boolean" ? patch.enabled : current.enabled,
		allowDematOrderDrafts:
			typeof patch.allowDematOrderDrafts === "boolean"
				? patch.allowDematOrderDrafts
				: current.allowDematOrderDrafts,
		allowBankTransferDrafts:
			typeof patch.allowBankTransferDrafts === "boolean"
				? patch.allowBankTransferDrafts
				: current.allowBankTransferDrafts,
		allowAutoMonitoringAlerts:
			typeof patch.allowAutoMonitoringAlerts === "boolean"
				? patch.allowAutoMonitoringAlerts
				: current.allowAutoMonitoringAlerts,
		maxSingleDraftAmountInr:
			typeof patch.maxSingleDraftAmountInr === "number"
				? Math.min(
						MAX_ALLOWED_CAP_INR,
						Math.max(1000, Math.round(patch.maxSingleDraftAmountInr)),
					)
				: current.maxSingleDraftAmountInr,
		requireTwoStepConfirmation: true,
		autonomousExecutionAllowed: false,
		updatedAt: now.toISOString(),
		updatedBy: adminUserId,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: now.toISOString(),
	};

	const key = policyKey(adminUserId);
	const [existing] = await db
		.select({ id: adminSettings.id })
		.from(adminSettings)
		.where(eq(adminSettings.key, key))
		.limit(1);

	if (existing) {
		await db
			.update(adminSettings)
			.set({
				value: next,
				updatedBy: adminUserId,
				updatedAt: now,
			})
			.where(eq(adminSettings.id, existing.id));
	} else {
		await db.insert(adminSettings).values({
			key,
			value: next,
			description: `Clara-EA own-account management policy for admin ${adminUserId}`,
			updatedBy: adminUserId,
			updatedAt: now,
		});
	}

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "clara_ea",
		agentAction: "own_account_policy_updated",
		entityId: key,
		entityType: "admin_settings",
		inputContext: patch,
		outputSummary: `Admin updated Clara-EA own-account policy: enabled=${next.enabled}, dematDrafts=${next.allowDematOrderDrafts}, bankDrafts=${next.allowBankTransferDrafts}, cap=INR ${next.maxSingleDraftAmountInr}`,
		approvalStatus: "approved",
		approvingAdmin: adminUserId,
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	logCopilotEvent(
		"CLARA_EA_OWN_ACCOUNT_POLICY_UPDATED",
		adminUserId,
		Date.now() - startMs,
		"success",
		{
			enabled: next.enabled,
			allowDematOrderDrafts: next.allowDematOrderDrafts,
			allowBankTransferDrafts: next.allowBankTransferDrafts,
			maxSingleDraftAmountInr: next.maxSingleDraftAmountInr,
		},
	);

	return next;
}

/**
 * Purpose: Stages an own-account Demat or Bank action draft for the signed-in Admin.
 * Inputs: adminUserId, OwnAccountActionInput.
 * Outputs: Created draft + FASP-AI v1.0 explainability metadata.
 * Edge cases: Enforces Admin's own-account policy toggles and INR cap before creating draft.
 */
export async function createOwnAccountActionDraft(
	adminUserId: string,
	input: OwnAccountActionInput,
): Promise<{
	action: OwnAccountActionRecord;
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	engine_version: string;
	calculation_timestamp: string;
	disclaimer: string;
}> {
	const startMs = Date.now();
	const policy = await getOwnAccountPolicy(adminUserId);

	if (!policy.enabled) {
		throw new Error(
			"Clara-EA Own-Account Management is currently disabled. Enable it in the Own-Account Permissions panel first.",
		);
	}
	if (isDematAction(input.actionType) && !policy.allowDematOrderDrafts) {
		throw new Error(
			"Demat order/rebalance drafting is disabled in your Clara-EA Own-Account Policy.",
		);
	}
	if (isBankAction(input.actionType) && !policy.allowBankTransferDrafts) {
		throw new Error(
			"Bank transfer/bill-payment drafting is disabled in your Clara-EA Own-Account Policy.",
		);
	}
	if (
		input.actionType !== "aa_consent_refresh" &&
		input.amountInr > policy.maxSingleDraftAmountInr
	) {
		throw new Error(
			`Draft amount ₹${input.amountInr.toLocaleString("en-IN")} exceeds your configured single-draft cap of ₹${policy.maxSingleDraftAmountInr.toLocaleString("en-IN")}.`,
		);
	}

	const checklist = buildOwnAccountChecklist(input);
	const serialized = JSON.stringify({
		actionType: input.actionType,
		instrumentOrPayee: input.instrumentOrPayee,
		amountInr: input.amountInr,
		quantity: input.quantity ?? null,
		accountLabel: input.accountLabel || null,
		rationale: input.rationale || null,
		checklist,
	});

	const [row] = await db
		.insert(aiAdminTasks)
		.values({
			title: input.title.trim(),
			description: serialized,
			source: OWN_ACCOUNT_SOURCE,
			priority: input.priority || "high",
			status: "draft",
			assignedToRole: "admin",
			assignedToUserId: adminUserId,
			confidenceScore: 0.94,
			modelVersion: MODEL_VERSION,
			approvalStatus: "draft",
		})
		.returning();

	const action = parseTaskToOwnAccountAction(row);
	const nowIso = new Date().toISOString();

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "clara_ea",
		agentAction: "own_account_draft_created",
		entityId: action.id,
		entityType: "ai_admin_tasks",
		inputContext: {
			actionType: input.actionType,
			instrumentOrPayee: input.instrumentOrPayee,
			amountInr: input.amountInr,
		},
		outputSummary: `Clara-EA staged own-account ${input.actionType} draft: "${input.title}" (INR ${input.amountInr})`,
		confidenceScore: 0.94,
		modelVersion: MODEL_VERSION,
		approvalStatus: "draft",
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	logCopilotEvent(
		"CLARA_EA_OWN_ACCOUNT_DRAFT_CREATED",
		adminUserId,
		Date.now() - startMs,
		"success",
		{ actionId: action.id, actionType: input.actionType },
	);

	return {
		action,
		recommendation:
			"Review the checklist and complete 2-step Admin confirmation before broker/bank OTP/eDIS execution.",
		confidence_score: 0.94,
		factors_considered: [
			`Action type: ${input.actionType}`,
			`Draft amount: INR ${input.amountInr}`,
			`Policy cap: INR ${policy.maxSingleDraftAmountInr}`,
			"Strict 2-step confirmation enforced (FASP-AI v1.0)",
		],
		model_version: MODEL_VERSION,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: nowIso,
		disclaimer:
			"FASP-AI v1.0 & SEBI/RBI Risk Disclosure: Clara-EA is a Decision Support System and never autonomously executes trades or bank transfers. Market investments are subject to market risks; final execution requires your explicit 2-step approval and broker/bank OTP/eDIS.",
	};
}

/**
 * Purpose: Lists paginated Clara-EA own-account action drafts owned by the signed-in Admin.
 * Inputs: adminUserId, pagination & optional status filter.
 * Outputs: Paginated list with engine_version and calculation_timestamp.
 * Edge cases: Strictly filtered by assignedToUserId === adminUserId.
 */
export async function listOwnAccountActions(
	adminUserId: string,
	params: { page?: number; limit?: number; status?: string },
): Promise<{
	items: OwnAccountActionRecord[];
	total: number;
	page: number;
	limit: number;
	engine_version: string;
	calculation_timestamp: string;
}> {
	const page = Math.max(1, params.page ?? 1);
	const limit = Math.min(100, Math.max(1, params.limit ?? 20));
	const offset = (page - 1) * limit;

	const conditions = [
		inArray(aiAdminTasks.source, OWN_ACCOUNT_SOURCES),
		eq(aiAdminTasks.assignedToUserId, adminUserId),
	];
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
		items: rows.map(parseTaskToOwnAccountAction),
		total: Number(count),
		page,
		limit,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Purpose: 2-step Admin confirmation or cancellation for an own-account action draft.
 * Inputs: adminUserId, actionId, decision ('approve' | 'reject'), optional confirmationToken & notes.
 * Outputs: Confirmation challenge (Step 1) or updated OwnAccountActionRecord (Step 2 / reject).
 * Edge cases: Enforces strict ownership (assignedToUserId === adminUserId) and 5-minute token TTL.
 */
export async function confirmOwnAccountAction(
	adminUserId: string,
	actionId: string,
	decision: "approve" | "reject",
	options?: { confirmationToken?: string; notes?: string },
): Promise<{
	confirmationRequired?: boolean;
	confirmationToken?: string;
	message: string;
	action?: OwnAccountActionRecord;
	handoffNote?: string;
}> {
	const startMs = Date.now();
	const [existing] = await db
		.select()
		.from(aiAdminTasks)
		.where(
			and(
				eq(aiAdminTasks.id, actionId),
				inArray(aiAdminTasks.source, OWN_ACCOUNT_SOURCES),
				eq(aiAdminTasks.assignedToUserId, adminUserId),
			),
		)
		.limit(1);

	if (!existing) {
		throw new Error("Own-account action draft not found for your Admin profile");
	}

	if (decision === "approve") {
		if (!options?.confirmationToken) {
			const token = `ea_own_${randomUUID()}`;
			pendingConfirmations.set(token, {
				adminUserId,
				actionId,
				expiresAt: Date.now() + 5 * 60 * 1000,
			});
			return {
				confirmationRequired: true,
				confirmationToken: token,
				message:
					"Step 1 complete: Re-submit with confirmationToken within 5 minutes to approve this own-account draft.",
			};
		}

		const pending = pendingConfirmations.get(options.confirmationToken);
		if (
			!pending ||
			pending.adminUserId !== adminUserId ||
			pending.actionId !== actionId ||
			Date.now() > pending.expiresAt
		) {
			pendingConfirmations.delete(options.confirmationToken);
			throw new Error(
				"Invalid or expired 2-step confirmation token. Please restart confirmation.",
			);
		}
		pendingConfirmations.delete(options.confirmationToken);
	}

	const now = new Date();
	const nextStatus = decision === "approve" ? "approved" : "closed";
	const nextApproval = decision === "approve" ? "approved" : "rejected";

	const [updated] = await db
		.update(aiAdminTasks)
		.set({
			status: nextStatus,
			approvalStatus: nextApproval,
			approvedBy: adminUserId,
			approvedAt: now,
			updatedAt: now,
		})
		.where(eq(aiAdminTasks.id, actionId))
		.returning();

	const parsed = parseTaskToOwnAccountAction(updated);

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "clara_ea",
		agentAction: `own_account_${decision}`,
		entityId: actionId,
		entityType: "ai_admin_tasks",
		outputSummary: `Admin ${decision}d own-account draft "${existing.title}"${options?.notes ? ` (${options.notes})` : ""}`,
		approvalStatus: nextApproval,
		approvingAdmin: adminUserId,
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	return {
		message:
			decision === "approve"
				? "Own-account draft approved via 2-step confirmation. Proceed to broker/bank OTP/eDIS to finalize."
				: "Own-account draft cancelled.",
		action: parsed,
		handoffNote:
			decision === "approve"
				? "FASP-AI v1.0 Handoff: Complete final execution in your broker/bank portal with your own 2FA/OTP/eDIS."
				: undefined,
	};
}
