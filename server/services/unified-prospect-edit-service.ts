import { eq } from "drizzle-orm";
import {
	agentLeads,
	crmActivityLog,
	prospectClients,
	prospectLeads,
} from "@shared/schema";
import { maskPhoneForLog } from "../core/marketing-guardrails";
import { db } from "../db";
import { logger } from "../logger";
import {
	normalizeEmailAddress,
	normalizeIndianMobile,
} from "./director-contact-logic";
import { fetchBusinessDecisionMakerContacts } from "./explorium-service";
import { enrichProspectContacts } from "./prospect-contact-enricher";

export const UNIFIED_PROSPECT_EDIT_VERSION = "unified-prospect-edit-v1.0.0";

export type ProspectOriginTable =
	| "agent_lead"
	| "prospect_client"
	| "prospect_lead";

export interface ProspectEditPatch {
	name?: string | null;
	companyName?: string | null;
	contactName?: string | null;
	contactDesignation?: string | null;
	email?: string | null;
	phone?: string | null;
	mobile?: string | null;
	pan?: string | null;
	cin?: string | null;
	city?: string | null;
	state?: string | null;
	industrySegment?: string | null;
	stage?: string | null;
	status?: string | null;
	source?: string | null;
	potentialValue?: string | number | null;
	investableSurplus?: string | number | null;
	score?: number | string | null;
	leadQuality?: string | null;
	notes?: string | null;
	tags?: string[] | string | null;
	clientType?: string | null;
	indicativeRiskProfile?: string | null;
	investmentHorizon?: string | null;
	investmentGoals?: string | null;
	nextFollowUpAt?: string | null;
	lastContactAt?: string | null;
}

export class ProspectServiceError extends Error {
	public readonly statusCode: number;
	public readonly error_code: string;
	public readonly retryable = false;

	constructor(statusCode: number, error_code: string, message: string) {
		super(message);
		this.name = "ProspectServiceError";
		this.statusCode = statusCode;
		this.error_code = error_code;
	}
}

export interface ParsedProspectId {
	cleanId: string;
	hint: ProspectOriginTable | null;
	rawId: string;
}

/**
 * Purpose: Parse a possibly-prefixed prospect/lead ID (`prospect_<uuid>`, `b2b_<uuid>`, or raw UUID).
 * Inputs: rawId - route parameter string.
 * Outputs: { cleanId, hint, rawId }.
 * Edge cases: Preserves rawId verbatim so API responses match caller key expectations.
 */
export function parseProspectRouteId(rawId: string): ParsedProspectId {
	const trimmed = (rawId || "").trim();
	if (trimmed.startsWith("prospect_")) {
		return {
			cleanId: trimmed.slice("prospect_".length),
			hint: "prospect_client",
			rawId: trimmed,
		};
	}
	if (trimmed.startsWith("b2b_")) {
		return {
			cleanId: trimmed.slice("b2b_".length),
			hint: "prospect_lead",
			rawId: trimmed,
		};
	}
	return { cleanId: trimmed, hint: null, rawId: trimmed };
}

/**
 * Purpose: Split a display label formatted as "Contact Name (Company Name)" into structured parts.
 * Inputs: rawName - string possibly containing parenthetical company name.
 * Outputs: { contactName, companyName } or null when pattern does not match.
 * Edge cases: Trims outer whitespace cleanly.
 */
export function parseCombinedContactCompany(
	rawName: string,
): { contactName: string; companyName: string } | null {
	const match = rawName.trim().match(/^(.+?)\s*\(([^()]+)\)$/);
	if (!match) return null;
	const contactName = match[1].trim();
	const companyName = match[2].trim();
	if (!contactName || !companyName) return null;
	return { contactName, companyName };
}

/**
 * Purpose: Validate and normalize an edited email string.
 * Inputs: raw - incoming email value (string | null | undefined).
 * Outputs: Normalized lowercase email string, null if cleared (""), or undefined if omitted.
 * Edge cases: Throws ProspectServiceError(400) for malformed addresses.
 */
export function validateEditEmail(
	raw: string | null | undefined,
): string | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null || String(raw).trim() === "") return null;
	const normalized = normalizeEmailAddress(String(raw));
	if (!normalized) {
		throw new ProspectServiceError(
			400,
			"INVALID_EMAIL",
			"Please enter a valid email address",
		);
	}
	return normalized;
}

/**
 * Purpose: Validate and normalize an edited phone/mobile number.
 * Inputs: raw - incoming phone value (string | null | undefined).
 * Outputs: Normalized +91XXXXXXXXXX or trimmed digits string, null if cleared, or undefined if omitted.
 * Edge cases: Rejects masked +XXXX strings and inputs with fewer than 10 digits.
 */
export function validateEditPhone(
	raw: string | null | undefined,
): string | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null || String(raw).trim() === "") return null;
	const trimmed = String(raw).trim();
	if (trimmed.startsWith("+XXXX") || /[xX*]{4}/.test(trimmed)) {
		throw new ProspectServiceError(
			400,
			"INVALID_PHONE",
			"Masked placeholder phone numbers cannot be saved — enter a real 10-digit mobile number",
		);
	}
	const indian = normalizeIndianMobile(trimmed);
	if (indian) return indian;
	const digits = trimmed.replace(/\D/g, "");
	if (digits.length < 10 || digits.length > 15) {
		throw new ProspectServiceError(
			400,
			"INVALID_PHONE",
			"Please enter a valid mobile number (at least 10 digits)",
		);
	}
	return trimmed;
}

/**
 * Purpose: Validate and normalize an Indian PAN number.
 * Inputs: raw - incoming PAN string (nullable/optional).
 * Outputs: Uppercase 10-char PAN, null if cleared, or undefined if omitted.
 * Edge cases: Throws ProspectServiceError(400) for malformed PANs.
 */
export function validateEditPan(
	raw: string | null | undefined,
): string | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null || String(raw).trim() === "") return null;
	const upper = String(raw).trim().toUpperCase();
	if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(upper)) {
		throw new ProspectServiceError(
			400,
			"INVALID_PAN",
			"PAN must follow the format ABCDE1234F",
		);
	}
	return upper;
}

const VALID_PIPELINE_STAGES = new Set([
	"new",
	"contacted",
	"proposal_sent",
	"negotiating",
	"converted",
	"lost",
]);

function mapStageToProspectClientState(stage: string): string {
	switch (stage) {
		case "new":
			return "prospect";
		case "contacted":
			return "invited";
		case "proposal_sent":
		case "negotiating":
			return "onboarding";
		case "converted":
			return "converted";
		case "lost":
			return "inactive";
		default:
			return stage;
	}
}

function mapStageToB2bStatus(stage: string): string {
	switch (stage) {
		case "new":
			return "new";
		case "contacted":
			return "contacted";
		case "proposal_sent":
		case "negotiating":
			return "qualified";
		case "converted":
			return "converted";
		case "lost":
			return "rejected";
		default:
			return stage;
	}
}

function maskEmailForLog(email?: string | null): string {
	if (!email || !email.includes("@")) return "missing";
	const [local, domain] = email.split("@");
	return `${local.slice(0, 2)}***@${domain}`;
}

interface ResolvedTarget {
	origin: ProspectOriginTable;
	cleanId: string;
	rawId: string;
	ownerId: string | null;
}

/**
 * Purpose: Resolve a prospect/lead row across agent_leads, prospect_clients, and prospect_leads.
 * Inputs: rawId - route parameter (with optional prefix), userId, isAdmin.
 * Outputs: ResolvedTarget with ownership verified.
 * Edge cases: Throws 404 when not found or 403 when non-admin accesses another partner's record.
 */
async function resolveProspectTarget(
	rawId: string,
	userId: string,
	isAdmin: boolean,
): Promise<ResolvedTarget> {
	const parsed = parseProspectRouteId(rawId);

	const tryAgentLead = async (): Promise<ResolvedTarget | null> => {
		const [row] = await db
			.select({ id: agentLeads.id, agentId: agentLeads.agentId })
			.from(agentLeads)
			.where(eq(agentLeads.id, parsed.cleanId))
			.limit(1);
		return row
			? {
					origin: "agent_lead",
					cleanId: row.id,
					rawId: parsed.rawId,
					ownerId: row.agentId ?? null,
				}
			: null;
	};

	const tryProspectClient = async (): Promise<ResolvedTarget | null> => {
		const [row] = await db
			.select({ id: prospectClients.id, agentId: prospectClients.agentId })
			.from(prospectClients)
			.where(eq(prospectClients.id, parsed.cleanId))
			.limit(1);
		return row
			? {
					origin: "prospect_client",
					cleanId: row.id,
					rawId: parsed.rawId,
					ownerId: row.agentId ?? null,
				}
			: null;
	};

	const tryProspectLead = async (): Promise<ResolvedTarget | null> => {
		const [row] = await db
			.select({ id: prospectLeads.id, assignedTo: prospectLeads.assignedTo })
			.from(prospectLeads)
			.where(eq(prospectLeads.id, parsed.cleanId))
			.limit(1);
		return row
			? {
					origin: "prospect_lead",
					cleanId: row.id,
					rawId: parsed.rawId,
					ownerId: row.assignedTo ?? null,
				}
			: null;
	};

	const order =
		parsed.hint === "prospect_client"
			? [tryProspectClient, tryAgentLead, tryProspectLead]
			: parsed.hint === "prospect_lead"
				? [tryProspectLead, tryProspectClient, tryAgentLead]
				: [tryAgentLead, tryProspectClient, tryProspectLead];

	let target: ResolvedTarget | null = null;
	for (const fn of order) {
		target = await fn();
		if (target) break;
	}

	if (!target) {
		throw new ProspectServiceError(404, "PROSPECT_NOT_FOUND", "Lead or prospect not found");
	}

	if (!isAdmin && target.ownerId !== userId) {
		throw new ProspectServiceError(
			403,
			"PROSPECT_FORBIDDEN",
			"You do not have permission to modify this lead or prospect",
		);
	}

	return target;
}

class UnifiedProspectEditService {
	/**
	 * Purpose: Edit any partner lead or prospect across agent_leads, prospect_clients, and prospect_leads.
	 * Inputs: { userId, isAdmin, id, patch }.
	 * Outputs: Unified normalized prospect/lead DTO.
	 * Edge cases: Validates email/phone/PAN/name, preserves company name on B2B combined edits,
	 *             records non-PII crm_activity_log audit entry.
	 */
	async updateProspect(params: {
		userId: string;
		isAdmin: boolean;
		id: string;
		patch: ProspectEditPatch;
	}) {
		const t0 = Date.now();
		const { userId, isAdmin, id, patch } = params;
		const target = await resolveProspectTarget(id, userId, isAdmin);
		const now = new Date();

		const validatedEmail = validateEditEmail(patch.email);
		const validatedPhone = validateEditPhone(
			patch.phone !== undefined ? patch.phone : patch.mobile,
		);
		const validatedPan = validateEditPan(patch.pan);

		if (patch.name !== undefined && (!patch.name || !String(patch.name).trim())) {
			throw new ProspectServiceError(400, "INVALID_NAME", "Name cannot be empty");
		}
		if (patch.stage !== undefined && patch.stage !== null && !VALID_PIPELINE_STAGES.has(patch.stage)) {
			throw new ProspectServiceError(
				400,
				"INVALID_STAGE",
				`Invalid stage. Must be one of: ${Array.from(VALID_PIPELINE_STAGES).join(", ")}`,
			);
		}

		let resultDto: Record<string, unknown>;

		if (target.origin === "agent_lead") {
			const updateData: Partial<typeof agentLeads.$inferInsert> = {
				updatedAt: now,
			};
			if (patch.name !== undefined && patch.name !== null) {
				updateData.name = String(patch.name).trim();
			}
			if (validatedEmail !== undefined) updateData.email = validatedEmail;
			if (validatedPhone !== undefined) updateData.phone = validatedPhone;
			if (patch.stage) updateData.stage = patch.stage;
			if (patch.source !== undefined) {
				updateData.source = patch.source ? String(patch.source).trim() : "manual";
			}
			if (patch.potentialValue !== undefined) {
				updateData.potentialValue =
					String(patch.potentialValue ?? "").replace(/[^\d.]/g, "") || "0";
			}
			if (patch.score !== undefined && patch.score !== null) {
				updateData.score = Math.min(100, Math.max(0, Number(patch.score) || 50));
			}
			if (patch.notes !== undefined) {
				updateData.notes = patch.notes ? String(patch.notes).trim() : null;
			}
			if (patch.tags !== undefined) {
				updateData.tags = Array.isArray(patch.tags)
					? patch.tags
					: typeof patch.tags === "string" && patch.tags.trim().length > 0
						? patch.tags.split(",").map((t) => t.trim())
						: [];
			}
			if (patch.nextFollowUpAt !== undefined) {
				updateData.nextFollowUpAt = patch.nextFollowUpAt
					? new Date(patch.nextFollowUpAt)
					: null;
			}
			if (patch.lastContactAt !== undefined) {
				updateData.lastContactAt = patch.lastContactAt
					? new Date(patch.lastContactAt)
					: null;
			}

			const [updated] = await db
				.update(agentLeads)
				.set(updateData)
				.where(eq(agentLeads.id, target.cleanId))
				.returning();

			resultDto = {
				id: target.rawId,
				origin: "agent_lead",
				name: updated.name,
				companyName: updated.name,
				email: updated.email || "",
				primaryEmail: updated.email || "",
				phone: updated.phone || "",
				mobile: updated.phone || "",
				primaryMobile: updated.phone || "",
				stage: updated.stage,
				status: updated.stage,
				source: updated.source || "manual",
				potentialValue: Number(updated.potentialValue) || 0,
				score: updated.score || 50,
				notes: updated.notes || "",
				interest: updated.notes || "",
				lastContact: updated.lastContactAt?.toISOString(),
				nextFollowUp: updated.nextFollowUpAt?.toISOString(),
				createdAt: updated.createdAt?.toISOString(),
				tags: updated.tags || [],
			};
		} else if (target.origin === "prospect_client") {
			const updateData: Partial<typeof prospectClients.$inferInsert> = {
				updatedAt: now,
			};
			if (patch.name !== undefined && patch.name !== null) {
				updateData.name = String(patch.name).trim();
			}
			if (validatedEmail !== undefined) updateData.email = validatedEmail;
			if (validatedPhone !== undefined) updateData.mobile = validatedPhone;
			if (validatedPan !== undefined) updateData.pan = validatedPan;
			if (patch.clientType !== undefined && patch.clientType !== null) {
				updateData.clientType = String(patch.clientType).trim();
			}
			if (patch.indicativeRiskProfile !== undefined) {
				updateData.indicativeRiskProfile = patch.indicativeRiskProfile || null;
			}
			if (patch.investmentHorizon !== undefined) {
				updateData.investmentHorizon = patch.investmentHorizon || null;
			}
			if (patch.investmentGoals !== undefined) {
				updateData.investmentGoals = patch.investmentGoals || null;
			} else if (patch.notes !== undefined) {
				updateData.investmentGoals = patch.notes ? String(patch.notes).trim() : null;
			}
			if (patch.stage) {
				updateData.state = mapStageToProspectClientState(patch.stage);
			} else if (patch.status) {
				updateData.state = String(patch.status).trim();
			}

			const [updated] = await db
				.update(prospectClients)
				.set(updateData)
				.where(eq(prospectClients.id, target.cleanId))
				.returning();

			const mappedStage =
				updated.state === "converted" || updated.state === "onboarded"
					? "converted"
					: updated.state === "invited" || updated.state === "onboarding"
						? "contacted"
						: updated.state === "inactive"
							? "lost"
							: "new";

			resultDto = {
				id: target.rawId,
				prospectClientId: updated.id,
				origin: "prospect_client",
				name: updated.name,
				companyName: updated.name,
				email: updated.email || "",
				primaryEmail: updated.email || "",
				phone: updated.mobile || "",
				mobile: updated.mobile || "",
				primaryMobile: updated.mobile || "",
				pan: updated.pan || "",
				stage: mappedStage,
				status: updated.state,
				source: "prospect_wizard",
				potentialValue: Number(patch.potentialValue ?? 2500000) || 2500000,
				score: Number(patch.score ?? 85) || 85,
				notes: updated.investmentGoals || "",
				tags: Array.isArray(patch.tags)
					? patch.tags
					: [
							"HNI Prospect",
							updated.indicativeRiskProfile || "Moderate",
							"Wizard",
						],
				createdAt: updated.createdAt?.toISOString(),
			};
		} else {
			const [existing] = await db
				.select({
					companyName: prospectLeads.companyName,
					primaryContactName: prospectLeads.primaryContactName,
				})
				.from(prospectLeads)
				.where(eq(prospectLeads.id, target.cleanId))
				.limit(1);

			const updateData: Partial<typeof prospectLeads.$inferInsert> = {
				updatedAt: now,
			};

			if (patch.companyName !== undefined && patch.companyName?.trim()) {
				updateData.companyName = patch.companyName.trim();
			}
			if (patch.contactName !== undefined) {
				updateData.primaryContactName = patch.contactName
					? patch.contactName.trim()
					: null;
			}
			if (
				patch.companyName === undefined &&
				patch.contactName === undefined &&
				patch.name !== undefined &&
				patch.name !== null
			) {
				const combined = parseCombinedContactCompany(patch.name);
				if (combined) {
					updateData.primaryContactName = combined.contactName;
					updateData.companyName = combined.companyName;
				} else if (existing?.primaryContactName) {
					updateData.primaryContactName = patch.name.trim();
				} else {
					updateData.companyName = patch.name.trim();
				}
			}

			if (patch.contactDesignation !== undefined) {
				updateData.primaryContactDesignation = patch.contactDesignation
					? patch.contactDesignation.trim()
					: null;
			}
			if (validatedEmail !== undefined) updateData.primaryEmail = validatedEmail;
			if (validatedPhone !== undefined) updateData.primaryMobile = validatedPhone;
			if (patch.cin !== undefined) {
				updateData.cin = patch.cin ? patch.cin.trim().toUpperCase() : null;
			}
			if (patch.city !== undefined) {
				updateData.city = patch.city ? patch.city.trim() : null;
			}
			if (patch.state !== undefined) {
				updateData.state = patch.state ? patch.state.trim() : null;
			}
			if (patch.industrySegment !== undefined) {
				updateData.industrySegment = patch.industrySegment
					? patch.industrySegment.trim()
					: null;
			}
			if (patch.stage) {
				updateData.status = mapStageToB2bStatus(patch.stage);
			} else if (patch.status) {
				updateData.status = String(patch.status).trim();
			}
			if (patch.investableSurplus !== undefined) {
				updateData.investableSurplus =
					String(patch.investableSurplus ?? "").replace(/[^\d.]/g, "") || null;
			} else if (patch.potentialValue !== undefined) {
				updateData.investableSurplus =
					String(patch.potentialValue ?? "").replace(/[^\d.]/g, "") || null;
			}
			if (patch.score !== undefined && patch.score !== null) {
				updateData.leadScore = Math.min(
					100,
					Math.max(0, Number(patch.score) || 50),
				);
			}
			if (patch.leadQuality !== undefined) {
				updateData.leadQuality = patch.leadQuality
					? String(patch.leadQuality).trim().toLowerCase()
					: null;
			}
			if (patch.notes !== undefined) {
				updateData.notes = patch.notes ? String(patch.notes).trim() : null;
			}
			if (patch.nextFollowUpAt !== undefined) {
				updateData.nextFollowUpAt = patch.nextFollowUpAt
					? new Date(patch.nextFollowUpAt)
					: null;
			}
			if (patch.lastContactAt !== undefined) {
				updateData.lastContactedAt = patch.lastContactAt
					? new Date(patch.lastContactAt)
					: null;
			}

			const [updated] = await db
				.update(prospectLeads)
				.set(updateData)
				.where(eq(prospectLeads.id, target.cleanId))
				.returning();

			const displayName = updated.primaryContactName
				? `${updated.primaryContactName} (${updated.companyName})`
				: updated.companyName;

			resultDto = {
				id: target.rawId,
				b2bLeadId: updated.id,
				origin: "prospect_lead",
				name: displayName,
				companyName: updated.companyName,
				primaryContactName: updated.primaryContactName,
				primaryContactDesignation: updated.primaryContactDesignation,
				email: updated.primaryEmail || "",
				primaryEmail: updated.primaryEmail || "",
				phone: updated.primaryMobile || "",
				mobile: updated.primaryMobile || "",
				primaryMobile: updated.primaryMobile || "",
				cin: updated.cin,
				city: updated.city,
				state: updated.state,
				industrySegment: updated.industrySegment,
				stage:
					updated.status === "converted"
						? "converted"
						: updated.status === "contacted" || updated.status === "qualified"
							? "contacted"
							: updated.status === "rejected"
								? "lost"
								: "new",
				status: updated.status,
				source: updated.source || "credhive_mca",
				potentialValue: Number(updated.investableSurplus) || 0,
				investableSurplus: Number(updated.investableSurplus) || 0,
				score: updated.leadScore || 70,
				leadQuality: updated.leadQuality,
				notes: updated.notes || "",
				tags: Array.isArray(patch.tags)
					? patch.tags
					: [
							"Corporate Director",
							updated.companyName,
							updated.leadQuality || "warm",
						].filter((t): t is string => Boolean(t)),
				createdAt: updated.createdAt?.toISOString(),
			};
		}

		// Audit entry without raw PII
		void db
			.insert(crmActivityLog)
			.values({
				agentId: userId,
				activityType: "note",
				action: "prospect_updated",
				entityId: target.cleanId,
				entityType: target.origin,
				summary: `Updated ${target.origin} contact/profile details`,
				metadata: {
					hasEmail: Boolean(resultDto.email),
					hasPhone: Boolean(resultDto.phone),
					maskedEmail: maskEmailForLog(String(resultDto.email || "")),
					maskedPhone: maskPhoneForLog(String(resultDto.phone || "")),
					source: "api",
				},
			})
			.catch(() => {});

		logger.info("[UnifiedProspectEdit] Prospect updated", {
			event: "PROSPECT_UPDATED",
			user_id: userId,
			origin: target.origin,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return resultDto;
	}

	/**
	 * Purpose: Update pipeline stage for any lead/prospect table.
	 * Inputs: userId, isAdmin, id, stage.
	 * Outputs: Updated DTO.
	 * Edge cases: Maps pipeline stage enums cleanly per target table.
	 */
	async updateProspectStage(
		userId: string,
		isAdmin: boolean,
		id: string,
		stage: string,
	) {
		return this.updateProspect({
			userId,
			isAdmin,
			id,
			patch: { stage, lastContactAt: new Date().toISOString() },
		});
	}

	/**
	 * Purpose: Delete hand-picked agent_leads or safely soft-archive prospect_clients/prospect_leads.
	 * Inputs: userId, isAdmin, id.
	 * Outputs: { origin, action: "deleted" | "archived", id }.
	 * Edge cases: Never hard-deletes prospect_clients or prospect_leads to protect FK audit history.
	 */
	async deleteOrArchiveProspect(
		userId: string,
		isAdmin: boolean,
		id: string,
	): Promise<{ origin: ProspectOriginTable; action: "deleted" | "archived"; id: string }> {
		const target = await resolveProspectTarget(id, userId, isAdmin);
		const now = new Date();

		if (target.origin === "agent_lead") {
			await db.delete(agentLeads).where(eq(agentLeads.id, target.cleanId));
			return { origin: target.origin, action: "deleted", id: target.rawId };
		}
		if (target.origin === "prospect_client") {
			await db
				.update(prospectClients)
				.set({ state: "inactive", updatedAt: now })
				.where(eq(prospectClients.id, target.cleanId));
			return { origin: target.origin, action: "archived", id: target.rawId };
		}
		await db
			.update(prospectLeads)
			.set({ status: "rejected", updatedAt: now })
			.where(eq(prospectLeads.id, target.cleanId));
		return { origin: target.origin, action: "archived", id: target.rawId };
	}

	/**
	 * Purpose: Run single-record contact enrichment (email & mobile) for any prospect/lead type.
	 * Inputs: userId, isAdmin, id.
	 * Outputs: Enrichment result including updated email, phone, contactName, enriched boolean, engine_version.
	 * Edge cases: Never overwrites valid existing contacts; safely handles unconfigured external vendors.
	 */
	async enrichSingleProspect(userId: string, isAdmin: boolean, id: string) {
		const t0 = Date.now();
		const target = await resolveProspectTarget(id, userId, isAdmin);

		if (target.origin === "prospect_lead") {
			const result = await enrichProspectContacts(target.cleanId);
			return {
				origin: target.origin,
				id: target.rawId,
				enriched: result.enriched,
				email: result.primaryEmail,
				phone: result.primaryMobile,
				contactName: result.primaryContactName,
				cin: result.cin,
				enrichmentStatus: result.enrichmentStatus,
				emailsPopulated: result.emailsPopulated,
				mobilesPopulated: result.mobilesPopulated,
				engine_version: result.engine_version,
				calculation_timestamp: result.calculation_timestamp,
			};
		}

		// For agent_leads & prospect_clients, attempt Explorium decision-maker lookup using name
		const isClient = target.origin === "prospect_client";
		const [record] = isClient
			? await db
					.select({
						name: prospectClients.name,
						email: prospectClients.email,
						phone: prospectClients.mobile,
					})
					.from(prospectClients)
					.where(eq(prospectClients.id, target.cleanId))
					.limit(1)
			: await db
					.select({
						name: agentLeads.name,
						email: agentLeads.email,
						phone: agentLeads.phone,
					})
					.from(agentLeads)
					.where(eq(agentLeads.id, target.cleanId))
					.limit(1);

		if (!record) {
			throw new ProspectServiceError(404, "PROSPECT_NOT_FOUND", "Prospect not found");
		}

		const existingEmail = normalizeEmailAddress(record.email);
		const existingPhone =
			record.phone && !record.phone.startsWith("+XXXX")
				? normalizeIndianMobile(record.phone) ||
					(record.phone.replace(/\D/g, "").length >= 10 ? record.phone : null)
				: null;

		let foundEmail = existingEmail;
		let foundPhone = existingPhone;
		let emailsPopulated = false;
		let mobilesPopulated = false;

		if (!existingEmail || !existingPhone) {
			const contacts = await fetchBusinessDecisionMakerContacts({
				companyName: record.name,
			});
			const newEmail = contacts
				.map((c) => normalizeEmailAddress(c.email))
				.find((e): e is string => Boolean(e));
			const newPhone = contacts
				.map((c) => (c.mobile ? normalizeIndianMobile(c.mobile) : null))
				.find((m): m is string => Boolean(m));

			if (!existingEmail && newEmail) {
				foundEmail = newEmail;
				emailsPopulated = true;
			}
			if (!existingPhone && newPhone) {
				foundPhone = newPhone;
				mobilesPopulated = true;
			}

			if (emailsPopulated || mobilesPopulated) {
				if (isClient) {
					await db
						.update(prospectClients)
						.set({
							email: foundEmail,
							mobile: foundPhone,
							updatedAt: new Date(),
						})
						.where(eq(prospectClients.id, target.cleanId));
				} else {
					await db
						.update(agentLeads)
						.set({
							email: foundEmail,
							phone: foundPhone,
							updatedAt: new Date(),
						})
						.where(eq(agentLeads.id, target.cleanId));
				}
			}
		}

		logger.info("[UnifiedProspectEdit] Single prospect enrichment finished", {
			event: "PROSPECT_SINGLE_ENRICH_COMPLETE",
			user_id: userId,
			origin: target.origin,
			emailsPopulated,
			mobilesPopulated,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return {
			origin: target.origin,
			id: target.rawId,
			enriched: emailsPopulated || mobilesPopulated,
			email: foundEmail,
			phone: foundPhone,
			contactName: record.name,
			cin: null,
			enrichmentStatus:
				foundEmail && foundPhone
					? "success"
					: foundEmail || foundPhone
						? "partial"
						: "no_contacts",
			emailsPopulated,
			mobilesPopulated,
			engine_version: UNIFIED_PROSPECT_EDIT_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const unifiedProspectEditService = new UnifiedProspectEditService();
