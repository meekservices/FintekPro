/**
 * CA Firm Governance, Quality Control (ISQM 1 / SQC 1), UDIN Register,
 * Working Papers Vault & WIP Billing Service
 *
 * Strictly layered service using Drizzle ORM only, deterministic SHA-256 seals,
 * masked PANs in logs/storage, and full tenant scoping by `caPartnerId`.
 */

import crypto from "crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import {
	caFirmMembers,
	caEngagementSignoffs,
	caUdinRegister,
	caQualityComplianceRecords,
	caWorkingPapers,
	caEngagementTimeEntries,
	type FirmSeatRole,
	type FirmDepartment,
	type SignoffEngagementType,
	type UdinDocumentCategory,
	type QualityRecordType,
	type WorkingPaperFolder,
	type TimeWorkCategory,
} from "@shared/schema";
import {
	CA_GOVERNANCE_ENGINE_VERSION,
	FIRM_SEAT_CAPABILITIES,
	validateSignoffTransition,
	evaluateUdinSla,
	scoreClientAcceptanceRisk,
	computeWormRetentionDate,
	computeEngagementWipSummary,
	computePeerReviewReadiness,
} from "@shared/ca-governance-engine";
import { logger } from "../logger";
import { maskPan } from "./ca-individual-client-service";

function sha256Hex(payload: unknown): string {
	const raw =
		typeof payload === "string" ? payload : JSON.stringify(payload);
	return crypto.createHash("sha256").update(raw).digest("hex");
}

export class CAGovernanceError extends Error {
	readonly statusCode: number;
	readonly errorCode: string;
	readonly retryable: boolean;

	constructor(
		statusCode: number,
		errorCode: string,
		message: string,
		retryable = false,
	) {
		super(message);
		this.name = "CAGovernanceError";
		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.retryable = retryable;
	}
}

export class CAFirmGovernanceService {
	// ─── 1. Firm Team Members & Multi-Seat RBAC ───────────────────────────────

	async listFirmMembers(caPartnerId: string) {
		return db
			.select()
			.from(caFirmMembers)
			.where(eq(caFirmMembers.caPartnerId, caPartnerId))
			.orderBy(desc(caFirmMembers.createdAt));
	}

	async addFirmMember(
		caPartnerId: string,
		input: {
			fullName: string;
			email: string;
			icaiMembershipNumber?: string;
			seatRole: FirmSeatRole;
			department?: FirmDepartment;
			hourlyBillingRateInr?: number;
			weeklyCapacityHours?: number;
		},
	) {
		const caps = FIRM_SEAT_CAPABILITIES[input.seatRole];
		const emailClean = input.email.trim().toLowerCase();

		const [existing] = await db
			.select({ id: caFirmMembers.id })
			.from(caFirmMembers)
			.where(
				and(
					eq(caFirmMembers.caPartnerId, caPartnerId),
					eq(caFirmMembers.email, emailClean),
				),
			)
			.limit(1);

		if (existing) {
			throw new CAGovernanceError(
				409,
				"MEMBER_EXISTS",
				"A firm member with this email already exists.",
			);
		}

		const [created] = await db
			.insert(caFirmMembers)
			.values({
				caPartnerId,
				fullName: input.fullName.trim(),
				email: emailClean,
				icaiMembershipNumber: input.icaiMembershipNumber?.trim() || null,
				seatRole: input.seatRole,
				department: input.department || "DIRECT_TAX",
				hourlyBillingRateInr: input.hourlyBillingRateInr ?? 2500,
				weeklyCapacityHours: input.weeklyCapacityHours ?? 40,
				canApproveFilings: caps.canPartnerApprove,
				canSignCertificates: caps.canIssueUdin,
				status: "ACTIVE",
				source: "api",
			})
			.returning();

		logger.info("CA_FIRM_MEMBER_ADDED", {
			event: "CA_FIRM_MEMBER_ADDED",
			user_id: caPartnerId,
			seat_role: input.seatRole,
			status: "success",
		});

		return created;
	}

	async updateFirmMember(
		caPartnerId: string,
		memberId: string,
		patch: {
			seatRole?: FirmSeatRole;
			department?: FirmDepartment;
			hourlyBillingRateInr?: number;
			weeklyCapacityHours?: number;
			status?: "ACTIVE" | "INVITED" | "SUSPENDED";
		},
	) {
		const updateFields: Record<string, unknown> = {
			...patch,
			updatedAt: new Date(),
		};
		if (patch.seatRole) {
			const caps = FIRM_SEAT_CAPABILITIES[patch.seatRole];
			updateFields.canApproveFilings = caps.canPartnerApprove;
			updateFields.canSignCertificates = caps.canIssueUdin;
		}

		const [updated] = await db
			.update(caFirmMembers)
			.set(updateFields)
			.where(
				and(
					eq(caFirmMembers.id, memberId),
					eq(caFirmMembers.caPartnerId, caPartnerId),
				),
			)
			.returning();

		if (!updated) {
			throw new CAGovernanceError(404, "MEMBER_NOT_FOUND", "Firm member not found.");
		}
		return updated;
	}

	// ─── 2. Maker-Checker & EQCR Sign-Off Workflow ────────────────────────────

	async listSignoffs(caPartnerId: string) {
		return db
			.select()
			.from(caEngagementSignoffs)
			.where(eq(caEngagementSignoffs.caPartnerId, caPartnerId))
			.orderBy(desc(caEngagementSignoffs.updatedAt));
	}

	async createSignoff(
		caPartnerId: string,
		input: {
			clientName: string;
			engagementType: SignoffEngagementType;
			assessmentOrFy: string;
			caseId?: string;
			entityId?: string;
			eqcrRequired?: boolean;
			checklistSnapshot?: Array<{ item: string; checked: boolean }>;
			idempotencyKey?: string;
		},
	) {
		if (input.idempotencyKey) {
			const [existing] = await db
				.select()
				.from(caEngagementSignoffs)
				.where(eq(caEngagementSignoffs.idempotencyKey, input.idempotencyKey))
				.limit(1);
			if (existing) return existing;
		}

		const [created] = await db
			.insert(caEngagementSignoffs)
			.values({
				caPartnerId,
				caseId: input.caseId || null,
				entityId: input.entityId || null,
				clientName: input.clientName.trim(),
				engagementType: input.engagementType,
				assessmentOrFy: input.assessmentOrFy.trim(),
				eqcrRequired: Boolean(input.eqcrRequired),
				checklistSnapshot: input.checklistSnapshot || [],
				status: "DRAFT",
				idempotencyKey: input.idempotencyKey || null,
				source: "api",
			})
			.returning();

		return created;
	}

	async advanceSignoffStage(
		caPartnerId: string,
		signoffId: string,
		input: {
			targetAction:
				| "PREPARE"
				| "REVIEW"
				| "COMPLETE_EQCR"
				| "PARTNER_APPROVE"
				| "REJECT";
			actorId: string;
			actorName: string;
			actorRole: FirmSeatRole;
			rejectionReason?: string;
			allowSoloOverride?: boolean;
		},
	) {
		const [row] = await db
			.select()
			.from(caEngagementSignoffs)
			.where(
				and(
					eq(caEngagementSignoffs.id, signoffId),
					eq(caEngagementSignoffs.caPartnerId, caPartnerId),
				),
			)
			.limit(1);

		if (!row) {
			throw new CAGovernanceError(404, "SIGNOFF_NOT_FOUND", "Engagement sign-off not found.");
		}

		const transition = validateSignoffTransition({
			currentStatus: row.status,
			targetAction: input.targetAction,
			actorId: input.actorId,
			actorRole: input.actorRole,
			preparerMemberId: row.preparerMemberId,
			reviewerMemberId: row.reviewerMemberId,
			eqcrRequired: row.eqcrRequired,
			eqcrCompletedAt: row.eqcrCompletedAt,
			allowSoloOverride: input.allowSoloOverride,
		});

		if (!transition.allowed) {
			throw new CAGovernanceError(
				403,
				"SIGNOFF_TRANSITION_BLOCKED",
				transition.error || "Sign-off transition rejected by governance rules.",
			);
		}

		const now = new Date();
		const patch: Record<string, unknown> = {
			status: transition.nextStatus,
			updatedAt: now,
		};

		if (input.targetAction === "PREPARE") {
			patch.preparerMemberId = input.actorId;
			patch.preparerName = input.actorName;
			patch.preparedAt = now;
		} else if (input.targetAction === "REVIEW") {
			patch.reviewerMemberId = input.actorId;
			patch.reviewerName = input.actorName;
			patch.reviewedAt = now;
		} else if (input.targetAction === "COMPLETE_EQCR") {
			patch.eqcrReviewerMemberId = input.actorId;
			patch.eqcrReviewerName = input.actorName;
			patch.eqcrCompletedAt = now;
		} else if (input.targetAction === "PARTNER_APPROVE") {
			patch.partnerMemberId = input.actorId;
			patch.partnerName = input.actorName;
			patch.partnerApprovedAt = now;
			patch.signoffHash = sha256Hex({
				id: row.id,
				caPartnerId,
				clientName: row.clientName,
				engagementType: row.engagementType,
				assessmentOrFy: row.assessmentOrFy,
				preparerMemberId: row.preparerMemberId,
				reviewerMemberId: row.reviewerMemberId,
				eqcrReviewerMemberId: row.eqcrReviewerMemberId,
				partnerMemberId: input.actorId,
				approvedAt: now.toISOString(),
			});
		} else if (input.targetAction === "REJECT") {
			patch.rejectionReason = input.rejectionReason || "Returned for rework";
		}

		const [updated] = await db
			.update(caEngagementSignoffs)
			.set(patch)
			.where(
				and(
					eq(caEngagementSignoffs.id, signoffId),
					eq(caEngagementSignoffs.caPartnerId, caPartnerId),
				),
			)
			.returning();

		logger.info("CA_SIGNOFF_ADVANCED", {
			event: "CA_SIGNOFF_ADVANCED",
			user_id: caPartnerId,
			signoff_id: signoffId,
			action: input.targetAction,
			next_status: transition.nextStatus,
			status: "success",
		});

		return updated;
	}

	// ─── 3. Centralized ICAI UDIN Register ────────────────────────────────────

	async listUdinEntries(caPartnerId: string) {
		const rows = await db
			.select()
			.from(caUdinRegister)
			.where(eq(caUdinRegister.caPartnerId, caPartnerId))
			.orderBy(desc(caUdinRegister.createdAt));

		return rows.map((r) => {
			const sla = evaluateUdinSla({
				udin: r.udin,
				documentDate: r.documentDate,
				udinGeneratedDate: r.udinGeneratedDate,
			});
			return {
				...r,
				generationLagDays: sla.generationLagDays,
				daysLeftToRevoke: sla.daysLeftToRevoke,
				canRevoke: r.verificationStatus !== "REVOKED" && sla.canRevoke,
			};
		});
	}

	async registerUdin(
		caPartnerId: string,
		input: {
			udin: string;
			icaiMembershipNumber: string;
			documentCategory: UdinDocumentCategory;
			documentDescription: string;
			clientName: string;
			clientPan?: string;
			caseId?: string;
			entityId?: string;
			financialYear: string;
			documentDate: string;
			udinGeneratedDate: string;
			idempotencyKey?: string;
		},
	) {
		const sla = evaluateUdinSla({
			udin: input.udin,
			expectedMembership: input.icaiMembershipNumber,
			documentDate: input.documentDate,
			udinGeneratedDate: input.udinGeneratedDate,
		});

		if (!sla.isValid) {
			throw new CAGovernanceError(
				400,
				"INVALID_UDIN",
				sla.error || "Invalid ICAI UDIN format.",
			);
		}

		const [dup] = await db
			.select({ id: caUdinRegister.id })
			.from(caUdinRegister)
			.where(eq(caUdinRegister.udin, sla.udin))
			.limit(1);

		if (dup) {
			throw new CAGovernanceError(
				409,
				"DUPLICATE_UDIN",
				`UDIN ${sla.udin} is already registered.`,
			);
		}

		const [created] = await db
			.insert(caUdinRegister)
			.values({
				caPartnerId,
				udin: sla.udin,
				icaiMembershipNumber: input.icaiMembershipNumber.trim().padStart(6, "0"),
				documentCategory: input.documentCategory,
				documentDescription: input.documentDescription.trim(),
				clientName: input.clientName.trim(),
				maskedClientPan: input.clientPan ? maskPan(input.clientPan) : null,
				caseId: input.caseId || null,
				entityId: input.entityId || null,
				financialYear: input.financialYear.trim(),
				documentDate: input.documentDate,
				udinGeneratedDate: input.udinGeneratedDate,
				revocationDeadlineDate: sla.revocationDeadlineDate,
				lateGenerationFlag: sla.lateGenerationFlag,
				verificationStatus: "FORMAT_VALID",
				idempotencyKey: input.idempotencyKey || null,
				source: "api",
			})
			.returning();

		logger.info("CA_UDIN_REGISTERED", {
			event: "CA_UDIN_REGISTERED",
			user_id: caPartnerId,
			late_flag: sla.lateGenerationFlag,
			status: "success",
		});

		return {
			...created,
			generationLagDays: sla.generationLagDays,
			daysLeftToRevoke: sla.daysLeftToRevoke,
			canRevoke: sla.canRevoke,
		};
	}

	async revokeUdin(caPartnerId: string, udinId: string, reason: string) {
		const [row] = await db
			.select()
			.from(caUdinRegister)
			.where(
				and(
					eq(caUdinRegister.id, udinId),
					eq(caUdinRegister.caPartnerId, caPartnerId),
				),
			)
			.limit(1);

		if (!row) {
			throw new CAGovernanceError(404, "UDIN_NOT_FOUND", "UDIN entry not found.");
		}
		if (row.verificationStatus === "REVOKED") {
			throw new CAGovernanceError(409, "UDIN_ALREADY_REVOKED", "UDIN is already revoked.");
		}

		const sla = evaluateUdinSla({
			udin: row.udin,
			documentDate: row.documentDate,
			udinGeneratedDate: row.udinGeneratedDate,
		});
		if (!sla.canRevoke) {
			throw new CAGovernanceError(
				400,
				"UDIN_REVOCATION_EXPIRED",
				`ICAI 60-day revocation window expired on ${row.revocationDeadlineDate}.`,
			);
		}

		const [updated] = await db
			.update(caUdinRegister)
			.set({
				verificationStatus: "REVOKED",
				revokedAt: new Date(),
				revocationReason: reason.trim() || "Revoked by CA partner",
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caUdinRegister.id, udinId),
					eq(caUdinRegister.caPartnerId, caPartnerId),
				),
			)
			.returning();

		return updated;
	}

	// ─── 4. ISQM 1 / SQC 1 / SA 210 Quality Compliance Records ────────────────

	async listQualityRecords(caPartnerId: string, recordType?: QualityRecordType) {
		const cond = recordType
			? and(
					eq(caQualityComplianceRecords.caPartnerId, caPartnerId),
					eq(caQualityComplianceRecords.recordType, recordType),
				)
			: eq(caQualityComplianceRecords.caPartnerId, caPartnerId);

		return db
			.select()
			.from(caQualityComplianceRecords)
			.where(cond)
			.orderBy(desc(caQualityComplianceRecords.createdAt));
	}

	async createQualityRecord(
		caPartnerId: string,
		input: {
			recordType: QualityRecordType;
			clientName: string;
			clientPan?: string;
			caseId?: string;
			entityId?: string;
			financialYear: string;
			independenceConfirmed?: boolean;
			conflictDisclosure?: string;
			engagementScope?: string;
			feeAgreedInr?: number;
			checklistItems?: Array<{ label: string; completed: boolean }>;
			riskInputs?: {
				isListedEntity: boolean;
				hasCrossBorderFema: boolean;
				hasPriorTaxLitigation: boolean;
				isHighRiskSector: boolean;
				feeDependencePercent: number;
				kycAndPanVerified: boolean;
			};
			idempotencyKey?: string;
		},
	) {
		const risk = input.riskInputs
			? scoreClientAcceptanceRisk(input.riskInputs)
			: null;

		const documentHash = sha256Hex({
			caPartnerId,
			recordType: input.recordType,
			clientName: input.clientName.trim(),
			financialYear: input.financialYear.trim(),
			engagementScope: input.engagementScope || "",
			riskScore: risk?.riskScore ?? 20,
		});

		const [created] = await db
			.insert(caQualityComplianceRecords)
			.values({
				caPartnerId,
				recordType: input.recordType,
				clientName: input.clientName.trim(),
				maskedClientPan: input.clientPan ? maskPan(input.clientPan) : null,
				caseId: input.caseId || null,
				entityId: input.entityId || null,
				financialYear: input.financialYear.trim(),
				riskScore: risk?.riskScore ?? 20,
				riskRating: risk?.riskRating ?? "LOW",
				eqcrTriggered: risk?.eqcrTriggered ?? false,
				independenceConfirmed: Boolean(input.independenceConfirmed),
				conflictDisclosure: input.conflictDisclosure || null,
				engagementScope: input.engagementScope || null,
				feeAgreedInr: String(input.feeAgreedInr ?? 0),
				checklistItems:
					input.checklistItems ||
					(risk
						? risk.mandatorySafeguards.map((label) => ({
								label,
								completed: false,
							}))
						: []),
				status:
					input.recordType === "INDEPENDENCE_DECLARATION" &&
					input.independenceConfirmed
						? "EXECUTED"
						: "DRAFT",
				signedByPartnerAt:
					input.recordType === "INDEPENDENCE_DECLARATION" &&
					input.independenceConfirmed
						? new Date()
						: null,
				documentHash,
				idempotencyKey: input.idempotencyKey || null,
				source: "api",
			})
			.returning();

		return { record: created, riskAssessment: risk };
	}

	async markQualityRecordExecuted(
		caPartnerId: string,
		recordId: string,
		opts: { signedByClient?: boolean; signedByPartner?: boolean },
	) {
		const now = new Date();
		const [row] = await db
			.select()
			.from(caQualityComplianceRecords)
			.where(
				and(
					eq(caQualityComplianceRecords.id, recordId),
					eq(caQualityComplianceRecords.caPartnerId, caPartnerId),
				),
			)
			.limit(1);

		if (!row) {
			throw new CAGovernanceError(
				404,
				"QUALITY_RECORD_NOT_FOUND",
				"Quality compliance record not found.",
			);
		}

		const [updated] = await db
			.update(caQualityComplianceRecords)
			.set({
				status: "EXECUTED",
				signedByClientAt: opts.signedByClient
					? now
					: row.signedByClientAt || now,
				signedByPartnerAt: opts.signedByPartner
					? now
					: row.signedByPartnerAt || now,
				independenceConfirmed:
					row.recordType === "INDEPENDENCE_DECLARATION"
						? true
						: row.independenceConfirmed,
				updatedAt: now,
			})
			.where(
				and(
					eq(caQualityComplianceRecords.id, recordId),
					eq(caQualityComplianceRecords.caPartnerId, caPartnerId),
				),
			)
			.returning();

		return updated;
	}

	// ─── 5. Indexed Working Papers Vault (8-Year WORM Retention) ──────────────

	async listWorkingPapers(
		caPartnerId: string,
		filters?: { caseId?: string; folderSection?: WorkingPaperFolder },
	) {
		const conds = [eq(caWorkingPapers.caPartnerId, caPartnerId)];
		if (filters?.caseId) conds.push(eq(caWorkingPapers.caseId, filters.caseId));
		if (filters?.folderSection)
			conds.push(eq(caWorkingPapers.folderSection, filters.folderSection));

		return db
			.select()
			.from(caWorkingPapers)
			.where(and(...conds))
			.orderBy(desc(caWorkingPapers.createdAt));
	}

	async addWorkingPaper(
		caPartnerId: string,
		input: {
			clientName: string;
			financialYear: string;
			folderSection: WorkingPaperFolder;
			indexCode: string;
			title: string;
			fileName: string;
			mimeType?: string;
			fileSizeBytes?: number;
			storagePath?: string;
			sha256Checksum?: string;
			uploadedBy: string;
			caseId?: string;
			entityId?: string;
			notes?: string;
		},
	) {
		const retentionUntil = computeWormRetentionDate(input.financialYear);
		const checksum =
			input.sha256Checksum && /^[a-fA-F0-9]{64}$/.test(input.sha256Checksum)
				? input.sha256Checksum.toLowerCase()
				: sha256Hex({
						caPartnerId,
						clientName: input.clientName,
						financialYear: input.financialYear,
						folderSection: input.folderSection,
						indexCode: input.indexCode,
						fileName: input.fileName,
						fileSizeBytes: input.fileSizeBytes ?? 0,
					});

		const [created] = await db
			.insert(caWorkingPapers)
			.values({
				caPartnerId,
				caseId: input.caseId || null,
				entityId: input.entityId || null,
				clientName: input.clientName.trim(),
				financialYear: input.financialYear.trim(),
				folderSection: input.folderSection,
				indexCode: input.indexCode.trim().toUpperCase(),
				title: input.title.trim(),
				fileName: input.fileName.trim(),
				mimeType: input.mimeType || "application/pdf",
				fileSizeBytes: input.fileSizeBytes ?? 0,
				storagePath: input.storagePath || null,
				sha256Checksum: checksum,
				uploadedBy: input.uploadedBy.trim(),
				retentionUntil,
				notes: input.notes || null,
				source: "api",
			})
			.returning();

		return created;
	}

	async lockWorkingPaperWorm(caPartnerId: string, wpId: string) {
		const [row] = await db
			.select()
			.from(caWorkingPapers)
			.where(
				and(
					eq(caWorkingPapers.id, wpId),
					eq(caWorkingPapers.caPartnerId, caPartnerId),
				),
			)
			.limit(1);

		if (!row) {
			throw new CAGovernanceError(
				404,
				"WORKPAPER_NOT_FOUND",
				"Working paper not found.",
			);
		}
		if (row.wormLocked) return row;

		const [updated] = await db
			.update(caWorkingPapers)
			.set({
				wormLocked: true,
				wormLockedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caWorkingPapers.id, wpId),
					eq(caWorkingPapers.caPartnerId, caPartnerId),
				),
			)
			.returning();

		logger.info("CA_WORKPAPER_WORM_LOCKED", {
			event: "CA_WORKPAPER_WORM_LOCKED",
			user_id: caPartnerId,
			workpaper_id: wpId,
			retention_until: updated.retentionUntil,
			status: "success",
		});

		return updated;
	}

	// ─── 6. Time, WIP & Engagement Billing (SAC 998221) ───────────────────────

	async listTimeEntries(caPartnerId: string) {
		return db
			.select()
			.from(caEngagementTimeEntries)
			.where(eq(caEngagementTimeEntries.caPartnerId, caPartnerId))
			.orderBy(desc(caEngagementTimeEntries.workDate));
	}

	async logTimeEntry(
		caPartnerId: string,
		input: {
			memberId?: string;
			memberName: string;
			clientName: string;
			caseId?: string;
			entityId?: string;
			workCategory: TimeWorkCategory;
			workDate: string;
			durationMinutes: number;
			billable: boolean;
			hourlyRateInr: number;
			notes?: string;
		},
	) {
		const billableAmount = input.billable
			? Math.round((input.durationMinutes / 60) * input.hourlyRateInr)
			: 0;

		const [created] = await db
			.insert(caEngagementTimeEntries)
			.values({
				caPartnerId,
				memberId: input.memberId || null,
				memberName: input.memberName.trim(),
				caseId: input.caseId || null,
				entityId: input.entityId || null,
				clientName: input.clientName.trim(),
				workCategory: input.workCategory,
				workDate: input.workDate,
				durationMinutes: input.durationMinutes,
				billable: input.billable,
				hourlyRateInr: input.hourlyRateInr.toFixed(2),
				billableAmountInr: billableAmount.toFixed(2),
				billedStatus: input.billable ? "WIP" : "WRITTEN_OFF",
				sacCode: "998221",
				notes: input.notes || null,
				source: "api",
			})
			.returning();

		return created;
	}

	async markEntriesBilled(
		caPartnerId: string,
		entryIds: string[],
		invoiceNumber: string,
	) {
		if (!entryIds.length) {
			throw new CAGovernanceError(
				400,
				"EMPTY_ENTRY_LIST",
				"Select at least one WIP time entry to bill.",
			);
		}
		const updated = await db
			.update(caEngagementTimeEntries)
			.set({
				billedStatus: "BILLED",
				invoiceNumber: invoiceNumber.trim(),
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caEngagementTimeEntries.caPartnerId, caPartnerId),
					inArray(caEngagementTimeEntries.id, entryIds),
				),
			)
			.returning();

		return updated;
	}

	// ─── 7. 1-Click ICAI Peer Review & ISQM 1 Evidence Pack ───────────────────

	async generatePeerReviewAuditPack(caPartnerId: string) {
		const [members, signoffs, udins, qualityRecords, workpapers, timeEntries] =
			await Promise.all([
				this.listFirmMembers(caPartnerId),
				this.listSignoffs(caPartnerId),
				this.listUdinEntries(caPartnerId),
				this.listQualityRecords(caPartnerId),
				this.listWorkingPapers(caPartnerId),
				this.listTimeEntries(caPartnerId),
			]);

		const executedLetters = qualityRecords.filter(
			(r) =>
				r.recordType === "ENGAGEMENT_LETTER_SA210" && r.status === "EXECUTED",
		).length;
		const confirmedIndep = qualityRecords.filter(
			(r) =>
				r.recordType === "INDEPENDENCE_DECLARATION" && r.independenceConfirmed,
		).length;
		const partnerApproved = signoffs.filter(
			(s) => s.status === "PARTNER_APPROVED",
		).length;
		const validUdins = udins.filter(
			(u) => u.verificationStatus !== "REVOKED",
		).length;
		const lateUdins = udins.filter(
			(u) => u.verificationStatus !== "REVOKED" && u.lateGenerationFlag,
		).length;
		const wormLocked = workpapers.filter((w) => w.wormLocked).length;

		const totalEngagements = Math.max(
			signoffs.length,
			qualityRecords.filter((r) => r.recordType === "ENGAGEMENT_LETTER_SA210")
				.length,
		);

		const readiness = computePeerReviewReadiness({
			totalEngagements,
			executedEngagementLetters: executedLetters,
			confirmedIndependenceDecls: confirmedIndep,
			partnerApprovedSignoffs: partnerApproved,
			validUdins,
			lateUdins,
			wormLockedWorkpapers: wormLocked,
			totalWorkpapers: workpapers.length,
		});

		const wipSummary = computeEngagementWipSummary(timeEntries);

		const payload = {
			engine_version: CA_GOVERNANCE_ENGINE_VERSION,
			generatedAt: new Date().toISOString(),
			caPartnerId,
			readiness,
			wipSummary,
			counts: {
				members: members.length,
				signoffs: signoffs.length,
				udins: udins.length,
				qualityRecords: qualityRecords.length,
				workpapers: workpapers.length,
				timeEntries: timeEntries.length,
			},
			evidence: {
				members,
				signoffs,
				udins,
				qualityRecords,
				workpapers,
			},
		};

		const packIntegrityHash = sha256Hex({
			caPartnerId,
			score: readiness.score,
			counts: payload.counts,
			udinList: udins.map((u) => u.udin),
			workpaperHashes: workpapers.map((w) => w.sha256Checksum),
			signoffHashes: signoffs.map((s) => s.signoffHash || s.id),
		});

		return { ...payload, packIntegrityHash };
	}
}

export const caFirmGovernanceService = new CAFirmGovernanceService();
