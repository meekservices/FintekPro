import crypto from "crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
	caWormAuditEvents,
	caSecurityPolicies,
	caIndividualClients,
	caWorkingPapers,
	partners,
	type CaWormAuditEvent,
	type CaWormAuditEventType,
	type CaSecurityPolicy,
} from "@shared/schema";
import {
	auditPiiAndEncryptionPosture,
	verifyHashChainIntegrity,
	CA_ASSURANCE_ENGINE_VERSION,
	type HashChainVerificationResult,
	type PiiEncryptionPostureReport,
} from "@shared/ca-assurance-engine";

export interface AppendWormAuditInput {
	actorUserId?: string;
	eventType: CaWormAuditEventType;
	entityType: string;
	entityId: string;
	inputContext?: Record<string, unknown>;
	outputSummary: string;
	confidenceScore?: number | null;
	factorsConsidered?: string[];
	modelVersion: string;
	mandatoryDisclaimer?: string;
	source?: string;
}

export interface SecurityPolicyPatch {
	mfaEnforcedForTeam?: boolean;
	allowedIpCidrs?: string[];
	sessionTimeoutMinutes?: number;
	requirePanMaskingInExports?: boolean;
	requireHumanApprovalForAiDrafts?: boolean;
	dpdpDataRetentionYears?: number;
}

export interface EnterpriseCompliancePack {
	packVersion: string;
	generatedAt: string;
	partnerId: string;
	posture: PiiEncryptionPostureReport;
	piiInventory: {
		totalIndividualClients: number;
		encryptedPanClients: number;
		dpdpConsentedClients: number;
		legacyPlaintextPanCount: number;
		partnerLegacyPanMasked: string | null;
		totalWorkpapers: number;
		wormLockedWorkpapers: number;
	};
	policy: Omit<CaSecurityPolicy, "id" | "createdAt" | "updatedAt"> & {
		id: string | null;
		updatedAt: string | null;
	};
	chainVerification: HashChainVerificationResult;
	packIntegrityHash: string;
}

const DEFAULT_POLICY = {
	mfaEnforcedForTeam: true,
	allowedIpCidrs: [] as string[],
	sessionTimeoutMinutes: 30,
	requirePanMaskingInExports: true,
	requireHumanApprovalForAiDrafts: true,
	dpdpDataRetentionYears: 8,
};

const AI_EVENT_TYPES = new Set<string>([
	"AI_ADVICE_GENERATED",
	"NOTICE_REBUTTAL_DRAFTED",
	"CIT_APPEAL_DRAFTED",
	"MULTI_REGIME_NOTICE_DRAFTED",
]);

/**
 * Masks a PAN identifier for safe logging and audit storage.
 *
 * Purpose: Guarantees plaintext PANs never appear in WORM logs or compliance packs.
 * Inputs: Optional raw PAN string.
 * Outputs: Masked format (e.g. `ABCDE****F`) or `null`.
 * Edge cases: Strings shorter than 6 characters return `****`.
 */
export function maskPanForAudit(pan?: string | null): string | null {
	if (!pan || typeof pan !== "string") return null;
	const clean = pan.trim().toUpperCase();
	if (clean.length === 0) return null;
	if (clean.length < 6) return "****";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-3)}`;
}

/**
 * Deterministically stringifies an object with recursively sorted keys for hashing.
 */
function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
	}
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record).sort();
	return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
}

/**
 * Computes the SHA-256 hash for a WORM audit event over immutable canonical fields.
 *
 * Note: Human review metadata (`humanReviewed`, `reviewedBy`, `reviewedAt`) is
 * intentionally excluded so recording CA sign-off never breaks chain integrity.
 */
export function computeWormEventHash(
	prevEventHash: string,
	payload: {
		caPartnerId: string;
		eventType: string;
		entityType: string;
		entityId: string;
		inputContext: Record<string, unknown>;
		outputSummary: string;
		confidenceScore: string | null;
		modelVersion: string;
	},
): string {
	const material = `${prevEventHash}|${canonicalJson(payload)}`;
	return crypto.createHash("sha256").update(material, "utf8").digest("hex");
}

function normalizeConfidenceString(score?: number | null): string | null {
	if (score === null || score === undefined || !Number.isFinite(score)) {
		return null;
	}
	return score.toFixed(2);
}

/**
 * Enterprise Assurance, Tamper-Evident WORM Audit Trail & Security Policy Service.
 */
export class CAAssuranceService {
	/**
	 * Appends a tamper-evident hash-chained audit event for a CA partner.
	 *
	 * Purpose: Persists immutable AI advisory and governance records for legal defense.
	 * Inputs: Partner ID and event metadata (with PII pre-masked).
	 * Outputs: Newly persisted `CaWormAuditEvent` row.
	 * Edge cases: First event for a partner uses `prevEventHash = "GENESIS"`.
	 */
	async appendWormAuditEvent(
		caPartnerId: string,
		input: AppendWormAuditInput,
	): Promise<CaWormAuditEvent> {
		const startMs = Date.now();
		const [latest] = await db
			.select({ eventHash: caWormAuditEvents.eventHash })
			.from(caWormAuditEvents)
			.where(eq(caWormAuditEvents.caPartnerId, caPartnerId))
			.orderBy(desc(caWormAuditEvents.createdAt), desc(caWormAuditEvents.id))
			.limit(1);

		const prevEventHash = latest?.eventHash || "GENESIS";
		const confidenceScore = normalizeConfidenceString(input.confidenceScore);
		const safeInputContext = input.inputContext || {};

		const eventHash = computeWormEventHash(prevEventHash, {
			caPartnerId,
			eventType: input.eventType,
			entityType: input.entityType,
			entityId: input.entityId,
			inputContext: safeInputContext,
			outputSummary: input.outputSummary,
			confidenceScore,
			modelVersion: input.modelVersion,
		});

		const [inserted] = await db
			.insert(caWormAuditEvents)
			.values({
				caPartnerId,
				actorUserId: input.actorUserId || null,
				eventType: input.eventType,
				entityType: input.entityType,
				entityId: input.entityId,
				inputContext: safeInputContext,
				outputSummary: input.outputSummary,
				confidenceScore,
				factorsConsidered: input.factorsConsidered || [],
				modelVersion: input.modelVersion,
				mandatoryDisclaimer: input.mandatoryDisclaimer || null,
				prevEventHash,
				eventHash,
				source: input.source || "api",
			})
			.returning();

		logger.info(
			JSON.stringify({
				event: input.eventType,
				user_id: input.actorUserId || "system",
				partner_id: caPartnerId,
				latency_ms: Date.now() - startMs,
				status: "ok",
				model_version: input.modelVersion,
			}),
		);

		return inserted;
	}

	/**
	 * Verifies every link in a partner's WORM audit hash chain oldest → newest.
	 *
	 * Purpose: Proves zero historical alteration or deletion across audit events.
	 * Inputs: Partner ID.
	 * Outputs: `HashChainVerificationResult` and raw ascending events count.
	 * Edge cases: Returns valid with `checkedCount: 0` when no events exist yet.
	 */
	async verifyPartnerAuditChain(caPartnerId: string): Promise<{
		verification: HashChainVerificationResult;
		events: CaWormAuditEvent[];
	}> {
		const events = await db
			.select()
			.from(caWormAuditEvents)
			.where(eq(caWormAuditEvents.caPartnerId, caPartnerId))
			.orderBy(asc(caWormAuditEvents.createdAt), asc(caWormAuditEvents.id));

		const links = events.map((ev) => ({
			id: ev.id,
			prevEventHash: ev.prevEventHash,
			eventHash: ev.eventHash,
			expectedHash: computeWormEventHash(ev.prevEventHash, {
				caPartnerId: ev.caPartnerId,
				eventType: ev.eventType,
				entityType: ev.entityType,
				entityId: ev.entityId,
				inputContext: (ev.inputContext || {}) as Record<string, unknown>,
				outputSummary: ev.outputSummary,
				confidenceScore:
					ev.confidenceScore !== null && ev.confidenceScore !== undefined
						? Number(ev.confidenceScore).toFixed(2)
						: null,
				modelVersion: ev.modelVersion,
			}),
		}));

		return {
			verification: verifyHashChainIntegrity(links),
			events,
		};
	}

	/**
	 * Lists recent WORM audit events along with full chain integrity verification.
	 *
	 * Purpose: Powers the Enterprise Assurance audit trail UI.
	 * Inputs: Partner ID and max number of recent events (capped 1-200).
	 * Outputs: Events newest-first plus full-chain verification status.
	 * Edge cases: Safely returns empty list with valid chain for new firms.
	 */
	async listWormAuditEvents(
		caPartnerId: string,
		limit = 50,
	): Promise<{
		events: CaWormAuditEvent[];
		chainVerification: HashChainVerificationResult;
	}> {
		const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
		const { verification, events } =
			await this.verifyPartnerAuditChain(caPartnerId);
		const recent = [...events].reverse().slice(0, safeLimit);
		return {
			events: recent,
			chainVerification: verification,
		};
	}

	/**
	 * Records practicing CA human review / sign-off on a WORM audit event.
	 *
	 * Purpose: Satisfies FASP-AI v1.0 human-in-the-loop requirement without breaking hash chain.
	 * Inputs: Partner ID, event ID, and reviewer name.
	 * Outputs: Updated event or `null` if not found for this partner.
	 * Edge cases: Scoped by `caPartnerId` to prevent cross-tenant modification.
	 */
	async markAdvisoryReviewed(
		caPartnerId: string,
		eventId: string,
		reviewerName: string,
		actorUserId?: string,
	): Promise<CaWormAuditEvent | null> {
		const [updated] = await db
			.update(caWormAuditEvents)
			.set({
				humanReviewed: true,
				reviewedBy: reviewerName.trim().slice(0, 150) || "Practicing CA",
				reviewedAt: new Date(),
			})
			.where(
				and(
					eq(caWormAuditEvents.id, eventId),
					eq(caWormAuditEvents.caPartnerId, caPartnerId),
				),
			)
			.returning();

		if (updated) {
			logger.info(
				JSON.stringify({
					event: "CA_WORM_EVENT_REVIEWED",
					user_id: actorUserId || "system",
					partner_id: caPartnerId,
					entity_id: eventId,
					latency_ms: 0,
					status: "ok",
				}),
			);
		}
		return updated || null;
	}

	/**
	 * Fetches a partner's security policy or institutional defaults.
	 */
	async getSecurityPolicy(partnerId: string): Promise<
		Omit<CaSecurityPolicy, "id" | "createdAt" | "updatedAt"> & {
			id: string | null;
			updatedAt: string | null;
		}
	> {
		const [row] = await db
			.select()
			.from(caSecurityPolicies)
			.where(eq(caSecurityPolicies.partnerId, partnerId))
			.limit(1);

		if (!row) {
			return {
				id: null,
				partnerId,
				...DEFAULT_POLICY,
				soc2LastAssessedAt: null,
				iso27001LastAssessedAt: null,
				source: "default",
				updatedAt: null,
			};
		}

		return {
			id: row.id,
			partnerId: row.partnerId,
			mfaEnforcedForTeam: row.mfaEnforcedForTeam,
			allowedIpCidrs: Array.isArray(row.allowedIpCidrs)
				? row.allowedIpCidrs
				: [],
			sessionTimeoutMinutes: row.sessionTimeoutMinutes,
			requirePanMaskingInExports: row.requirePanMaskingInExports,
			requireHumanApprovalForAiDrafts: row.requireHumanApprovalForAiDrafts,
			dpdpDataRetentionYears: row.dpdpDataRetentionYears,
			soc2LastAssessedAt: row.soc2LastAssessedAt,
			iso27001LastAssessedAt: row.iso27001LastAssessedAt,
			source: row.source,
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	/**
	 * Creates or updates a partner's institutional security policy and logs a WORM event.
	 */
	async upsertSecurityPolicy(
		partnerId: string,
		patch: SecurityPolicyPatch,
		actorUserId?: string,
	): Promise<
		Omit<CaSecurityPolicy, "id" | "createdAt" | "updatedAt"> & {
			id: string | null;
			updatedAt: string | null;
		}
	> {
		const current = await this.getSecurityPolicy(partnerId);
		const now = new Date();
		const values = {
			partnerId,
			mfaEnforcedForTeam:
				patch.mfaEnforcedForTeam ?? current.mfaEnforcedForTeam,
			allowedIpCidrs: patch.allowedIpCidrs ?? current.allowedIpCidrs,
			sessionTimeoutMinutes:
				patch.sessionTimeoutMinutes ?? current.sessionTimeoutMinutes,
			requirePanMaskingInExports:
				patch.requirePanMaskingInExports ?? current.requirePanMaskingInExports,
			requireHumanApprovalForAiDrafts:
				patch.requireHumanApprovalForAiDrafts ??
				current.requireHumanApprovalForAiDrafts,
			dpdpDataRetentionYears:
				patch.dpdpDataRetentionYears ?? current.dpdpDataRetentionYears,
			soc2LastAssessedAt: now,
			iso27001LastAssessedAt: now,
			source: "api",
			updatedAt: now,
		};

		const [saved] = await db
			.insert(caSecurityPolicies)
			.values(values)
			.onConflictDoUpdate({
				target: caSecurityPolicies.partnerId,
				set: {
					mfaEnforcedForTeam: values.mfaEnforcedForTeam,
					allowedIpCidrs: values.allowedIpCidrs,
					sessionTimeoutMinutes: values.sessionTimeoutMinutes,
					requirePanMaskingInExports: values.requirePanMaskingInExports,
					requireHumanApprovalForAiDrafts:
						values.requireHumanApprovalForAiDrafts,
					dpdpDataRetentionYears: values.dpdpDataRetentionYears,
					soc2LastAssessedAt: now,
					iso27001LastAssessedAt: now,
					source: "api",
					updatedAt: now,
				},
			})
			.returning();

		try {
			await this.appendWormAuditEvent(partnerId, {
				actorUserId,
				eventType: "SECURITY_POLICY_UPDATED",
				entityType: "SECURITY_POLICY",
				entityId: saved.id,
				inputContext: {
					mfaEnforcedForTeam: values.mfaEnforcedForTeam,
					ipAllowlistCount: values.allowedIpCidrs.length,
					sessionTimeoutMinutes: values.sessionTimeoutMinutes,
					requirePanMaskingInExports: values.requirePanMaskingInExports,
					requireHumanApprovalForAiDrafts:
						values.requireHumanApprovalForAiDrafts,
					dpdpDataRetentionYears: values.dpdpDataRetentionYears,
				},
				outputSummary: `Updated security policy (MFA=${values.mfaEnforcedForTeam}, timeout=${values.sessionTimeoutMinutes}m, IP rules=${values.allowedIpCidrs.length}, retention=${values.dpdpDataRetentionYears}y).`,
				modelVersion: CA_ASSURANCE_ENGINE_VERSION,
			});
		} catch (auditErr) {
			logger.warn("Non-fatal: failed to record SECURITY_POLICY_UPDATED WORM event", {
				error: auditErr instanceof Error ? auditErr.message : String(auditErr),
			});
		}

		return {
			id: saved.id,
			partnerId: saved.partnerId,
			mfaEnforcedForTeam: saved.mfaEnforcedForTeam,
			allowedIpCidrs: saved.allowedIpCidrs,
			sessionTimeoutMinutes: saved.sessionTimeoutMinutes,
			requirePanMaskingInExports: saved.requirePanMaskingInExports,
			requireHumanApprovalForAiDrafts: saved.requireHumanApprovalForAiDrafts,
			dpdpDataRetentionYears: saved.dpdpDataRetentionYears,
			soc2LastAssessedAt: saved.soc2LastAssessedAt,
			iso27001LastAssessedAt: saved.iso27001LastAssessedAt,
			source: saved.source,
			updatedAt: saved.updatedAt.toISOString(),
		};
	}

	/**
	 * Generates a downloadable SOC 2 Type II / ISO 27001 / DPDP Act 2023 Compliance Pack
	 * with a real database PII encryption audit and SHA-256 pack integrity seal.
	 */
	async generateEnterpriseCompliancePack(
		partnerId: string,
		actorUserId?: string,
	): Promise<EnterpriseCompliancePack> {
		const startMs = Date.now();
		const [clients, papers, partnerRows, policy, chain] = await Promise.all([
			db
				.select({
					encryptedPan: caIndividualClients.encryptedPan,
					consentStatus: caIndividualClients.consentStatus,
				})
				.from(caIndividualClients)
				.where(eq(caIndividualClients.caPartnerId, partnerId)),
			db
				.select({ wormLocked: caWorkingPapers.wormLocked })
				.from(caWorkingPapers)
				.where(eq(caWorkingPapers.caPartnerId, partnerId)),
			db
				.select({ panNumber: partners.panNumber })
				.from(partners)
				.where(eq(partners.id, partnerId))
				.limit(1),
			this.getSecurityPolicy(partnerId),
			this.verifyPartnerAuditChain(partnerId),
		]);

		const totalIndividualClients = clients.length;
		const encryptedPanClients = clients.filter(
			(c) => Boolean(c.encryptedPan && c.encryptedPan.trim().length > 0),
		).length;
		const dpdpConsentedClients = clients.filter(
			(c) =>
				c.consentStatus === "CONSENTED" ||
				c.consentStatus === "WALK_IN_ACTIVE",
		).length;

		const rawPartnerPan = partnerRows[0]?.panNumber;
		const legacyPlaintextPanCount =
			rawPartnerPan && rawPartnerPan.trim().length > 0 ? 1 : 0;

		const totalWorkpapers = papers.length;
		const wormLockedWorkpapers = papers.filter((p) => p.wormLocked).length;

		const unreviewedAiDraftCount = chain.events.filter(
			(ev) => AI_EVENT_TYPES.has(ev.eventType) && !ev.humanReviewed,
		).length;

		const posture = auditPiiAndEncryptionPosture({
			totalIndividualClients,
			encryptedPanClients,
			dpdpConsentedClients,
			legacyPlaintextPanCount,
			mfaEnforced: policy.mfaEnforcedForTeam,
			ipAllowlistCount: policy.allowedIpCidrs.length,
			sessionTimeoutMinutes: policy.sessionTimeoutMinutes,
			requirePanMaskingInExports: policy.requirePanMaskingInExports,
			requireHumanApprovalForAiDrafts: policy.requireHumanApprovalForAiDrafts,
			dpdpDataRetentionYears: policy.dpdpDataRetentionYears,
			wormAuditCount: chain.events.length,
			wormChainValid: chain.verification.valid,
			unreviewedAiDraftCount,
			totalWorkpapers,
			wormLockedWorkpapers,
		});

		const generatedAt = new Date().toISOString();
		const packBody = {
			packVersion: "FINTEKPRO_ENTERPRISE_ASSURANCE_V1.0",
			generatedAt,
			partnerId,
			posture,
			piiInventory: {
				totalIndividualClients,
				encryptedPanClients,
				dpdpConsentedClients,
				legacyPlaintextPanCount,
				partnerLegacyPanMasked: maskPanForAudit(rawPartnerPan),
				totalWorkpapers,
				wormLockedWorkpapers,
			},
			policy,
			chainVerification: chain.verification,
		};

		const packIntegrityHash = crypto
			.createHash("sha256")
			.update(canonicalJson(packBody), "utf8")
			.digest("hex");

		logger.info(
			JSON.stringify({
				event: "CA_COMPLIANCE_PACK_GENERATED",
				user_id: actorUserId || "system",
				partner_id: partnerId,
				latency_ms: Date.now() - startMs,
				status: "ok",
				overall_score: posture.overallScore,
			}),
		);

		return {
			...packBody,
			packIntegrityHash,
		};
	}
}

export const caAssuranceService = new CAAssuranceService();
