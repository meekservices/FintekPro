/**
 * FintekPro Academy — B2B Firm Compliance Officer CE Governance Service
 *
 * Powers Principal Officers / Compliance Officers at RIA firms, MFD houses, broking desks & CA firms:
 * - Manage annual B2B cohorts & assign mandatory CE modules with due dates
 * - Real-time Team Compliance & License Expiry Matrix
 * - SHA-256 sealed RFC-4180 CSV Inspection Audit Pack export
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
	academyB2bCeAssignments,
	academyCeCreditsLedger,
	academyProfessionalCredentials,
	nismB2bOrgs,
	nismB2bSeatAssignments,
	type AcademyB2bCeAssignmentRow,
	type NismB2bOrgRow,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import {
	ACADEMY_CE_ENGINE_VERSION,
	evaluateCredentialRenewalStatus,
	formatFirmComplianceAuditCsv,
	type CeBodyCode,
	type FirmComplianceAuditCsvRow,
} from "../core/academy-ce-engine";

let govTableBootstrapped = false;

async function ensureGovernanceTable(): Promise<void> {
	if (govTableBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_b2b_ce_assignments (
			id SERIAL PRIMARY KEY,
			org_id INTEGER NOT NULL,
			assigned_by_user_id VARCHAR(128) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			title VARCHAR(200) NOT NULL,
			body_code VARCHAR(32) NOT NULL DEFAULT 'SEBI_PMLA',
			required_ce_hours NUMERIC(5, 2) NOT NULL DEFAULT 2.00,
			due_date VARCHAR(16) NOT NULL,
			is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
			is_active BOOLEAN NOT NULL DEFAULT TRUE,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_b2b_assign_org_course_due
		ON academy_b2b_ce_assignments (org_id, course_id, due_date)
	`);
	govTableBootstrapped = true;
}

export interface CreateMandatoryAssignmentInput {
	trackSlug: string;
	courseId: string;
	title: string;
	bodyCode?: CeBodyCode;
	requiredCeHours?: number;
	dueDate: string;
	isMandatory?: boolean;
}

class AcademyCeGovernanceService {
	/**
	 * List active B2B organization cohorts managed by the authenticated user (or all for global admins).
	 *
	 * Purpose: Populate the Compliance Officer cohort switcher in the CE Governance panel.
	 * Inputs: userId, isGlobalAdmin boolean.
	 * Outputs: Array of NismB2bOrgRow summary objects.
	 * Edge cases: Gracefully returns [] if DB unavailable.
	 */
	async listManagedOrgs(userId: string, isGlobalAdmin: boolean): Promise<NismB2bOrgRow[]> {
		try {
			if (isGlobalAdmin) {
				return await db
					.select()
					.from(nismB2bOrgs)
					.where(eq(nismB2bOrgs.isActive, true))
					.orderBy(desc(nismB2bOrgs.createdAt));
			}
			return await db
				.select()
				.from(nismB2bOrgs)
				.where(and(eq(nismB2bOrgs.adminUserId, userId), eq(nismB2bOrgs.isActive, true)))
				.orderBy(desc(nismB2bOrgs.createdAt));
		} catch {
			return [];
		}
	}

	private async resolveAuthorizedOrg(
		orgCode: string,
		adminUserId: string,
		isGlobalAdmin: boolean,
	): Promise<NismB2bOrgRow> {
		const normCode = orgCode.trim().toUpperCase();
		const whereClause = isGlobalAdmin
			? eq(nismB2bOrgs.orgCode, normCode)
			: and(eq(nismB2bOrgs.orgCode, normCode), eq(nismB2bOrgs.adminUserId, adminUserId));
		const [org] = await db.select().from(nismB2bOrgs).where(whereClause).limit(1);
		if (!org) {
			throw new Error("ORG_NOT_FOUND: B2B organization cohort not found or unauthorized.");
		}
		return org;
	}

	/**
	 * Assign a mandatory or optional CE module with due date to a B2B organization cohort.
	 *
	 * Purpose: Enforce annual PMLA/AML, CSCRF, Ethics & Circulars training across firm staff.
	 * Inputs: orgCode, adminUserId, CreateMandatoryAssignmentInput, isGlobalAdmin.
	 * Outputs: Persisted AcademyB2bCeAssignmentRow.
	 * Edge cases: Idempotent upsert on (orgId, courseId, dueDate).
	 */
	async createMandatoryAssignment(
		orgCode: string,
		adminUserId: string,
		input: CreateMandatoryAssignmentInput,
		isGlobalAdmin: boolean,
	): Promise<AcademyB2bCeAssignmentRow> {
		const start = Date.now();
		await ensureGovernanceTable();
		const org = await this.resolveAuthorizedOrg(orgCode, adminUserId, isGlobalAdmin);
		const now = new Date();
		const dueDate = input.dueDate.slice(0, 10);
		const reqHours = Math.max(0.5, Math.min(100, Number(input.requiredCeHours ?? 2)));

		const [saved] = await db
			.insert(academyB2bCeAssignments)
			.values({
				orgId: org.id,
				assignedByUserId: adminUserId,
				trackSlug: input.trackSlug.trim().toLowerCase(),
				courseId: input.courseId.trim().toLowerCase(),
				title: input.title.trim(),
				bodyCode: input.bodyCode ?? "SEBI_PMLA",
				requiredCeHours: reqHours.toFixed(2),
				dueDate,
				isMandatory: input.isMandatory ?? true,
				isActive: true,
				updatedAt: now,
				source: "api",
			})
			.onConflictDoUpdate({
				target: [
					academyB2bCeAssignments.orgId,
					academyB2bCeAssignments.courseId,
					academyB2bCeAssignments.dueDate,
				],
				set: {
					title: input.title.trim(),
					bodyCode: input.bodyCode ?? "SEBI_PMLA",
					requiredCeHours: reqHours.toFixed(2),
					isMandatory: input.isMandatory ?? true,
					isActive: true,
					updatedAt: now,
					source: "api",
				},
			})
			.returning();

		logger.info("ACADEMY_B2B_CE_ASSIGNED", {
			event: "ACADEMY_B2B_CE_ASSIGNED",
			user_id: adminUserId,
			org_code: org.orgCode,
			course_id: saved.courseId,
			due_date: dueDate,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return saved;
	}

	/**
	 * Build the Firm Compliance Officer Matrix combining seats, CE ledger hours,
	 * mandatory assignment completions & expiring credentials across all team members.
	 *
	 * Purpose: Single audit-ready view for Principal Officers & HR Compliance teams.
	 * Inputs: orgCode, adminUserId, optional cycleYear, isGlobalAdmin.
	 * Outputs: Summary KPIs, assignments list, and per-learner compliance rows.
	 * Edge cases: Handles cohorts with zero activated seats or zero assignments cleanly.
	 */
	async getFirmComplianceMatrix(
		orgCode: string,
		adminUserId: string,
		cycleYear?: number,
		isGlobalAdmin = false,
	) {
		const start = Date.now();
		await ensureGovernanceTable();
		const org = await this.resolveAuthorizedOrg(orgCode, adminUserId, isGlobalAdmin);
		const nowIso = new Date().toISOString();
		const todayStr = nowIso.slice(0, 10);
		const activeYear =
			cycleYear && cycleYear >= 2020 && cycleYear <= 2040
				? cycleYear
				: new Date().getUTCFullYear();

		const [seats, assignments] = await Promise.all([
			db
				.select()
				.from(nismB2bSeatAssignments)
				.where(eq(nismB2bSeatAssignments.orgId, org.id))
				.orderBy(desc(nismB2bSeatAssignments.createdAt)),
			db
				.select()
				.from(academyB2bCeAssignments)
				.where(
					and(
						eq(academyB2bCeAssignments.orgId, org.id),
						eq(academyB2bCeAssignments.isActive, true),
					),
				)
				.orderBy(academyB2bCeAssignments.dueDate),
		]);

		const activeUserIds = Array.from(
			new Set(
				seats
					.map((s) => s.assigneeUserId)
					.filter((id): id is string => typeof id === "string" && id.length > 0),
			),
		);

		let creditsByUser = new Map<
			string,
			Array<{ courseId: string | null; ceHours: number; category: string }>
		>();
		let credsByUser = new Map<
			string,
			Array<{ credentialType: string; expiryDate: string | null }>
		>();

		if (activeUserIds.length > 0) {
			const [creditRows, credRows] = await Promise.all([
				db
					.select()
					.from(academyCeCreditsLedger)
					.where(
						and(
							inArray(academyCeCreditsLedger.userId, activeUserIds),
							eq(academyCeCreditsLedger.cycleYear, activeYear),
						),
					),
				db
					.select()
					.from(academyProfessionalCredentials)
					.where(inArray(academyProfessionalCredentials.userId, activeUserIds)),
			]);

			for (const r of creditRows) {
				const list = creditsByUser.get(r.userId) ?? [];
				list.push({
					courseId: r.courseId?.toLowerCase() ?? null,
					ceHours: Number(r.ceHours),
					category: r.category,
				});
				creditsByUser.set(r.userId, list);
			}
			for (const c of credRows) {
				const list = credsByUser.get(c.userId) ?? [];
				list.push({
					credentialType: c.credentialType,
					expiryDate: c.expiryDate,
				});
				credsByUser.set(c.userId, list);
			}
		}

		const mandatoryAssignments = assignments.filter((a) => a.isMandatory);

		const learners = seats.map((seat) => {
			const uid = seat.assigneeUserId;
			const userCredits = uid ? creditsByUser.get(uid) ?? [] : [];
			const userCreds = uid ? credsByUser.get(uid) ?? [] : [];

			const ceHoursEarned =
				Math.round(userCredits.reduce((acc, x) => acc + x.ceHours, 0) * 100) / 100;
			const ethicsHoursEarned =
				Math.round(
					userCredits
						.filter((x) => x.category.toLowerCase() === "ethics")
						.reduce((acc, x) => acc + x.ceHours, 0) * 100,
				) / 100;

			const completedCourseIds = new Set(
				userCredits.map((x) => x.courseId).filter((v): v is string => Boolean(v)),
			);

			let mandatoryCompleted = 0;
			let mandatoryOverdue = 0;
			for (const m of mandatoryAssignments) {
				if (completedCourseIds.has(m.courseId.toLowerCase())) {
					mandatoryCompleted += 1;
				} else if (m.dueDate < todayStr) {
					mandatoryOverdue += 1;
				}
			}

			let expiringCredentialsCount = 0;
			let earliestExpiryDate: string | null = null;
			for (const c of userCreds) {
				const evalRes = evaluateCredentialRenewalStatus(
					{ credentialType: c.credentialType, expiryDate: c.expiryDate },
					nowIso,
				);
				if (["expired", "critical_30d", "warning_90d"].includes(evalRes.status)) {
					expiringCredentialsCount += 1;
				}
				if (c.expiryDate && (!earliestExpiryDate || c.expiryDate < earliestExpiryDate)) {
					earliestExpiryDate = c.expiryDate;
				}
			}

			let complianceStatus: "not_activated" | "overdue" | "compliant" | "in_progress";
			if (seat.status !== "active" || !uid) {
				complianceStatus = "not_activated";
			} else if (mandatoryOverdue > 0) {
				complianceStatus = "overdue";
			} else if (
				mandatoryAssignments.length > 0 &&
				mandatoryCompleted === mandatoryAssignments.length
			) {
				complianceStatus = "compliant";
			} else if (mandatoryAssignments.length === 0 && ceHoursEarned > 0) {
				complianceStatus = "compliant";
			} else {
				complianceStatus = "in_progress";
			}

			return {
				seatCode: seat.seatCode,
				learnerName: seat.assigneeName || "Unnamed Learner",
				learnerEmail: seat.assigneeEmail,
				seatStatus: seat.status,
				ceHoursEarned,
				ethicsHoursEarned,
				mandatoryAssigned: mandatoryAssignments.length,
				mandatoryCompleted,
				mandatoryOverdue,
				expiringCredentialsCount,
				earliestExpiryDate,
				complianceStatus,
			};
		});

		const seatsActivated = seats.filter((s) => s.status === "active").length;
		const compliantCount = learners.filter((l) => l.complianceStatus === "compliant").length;
		const overdueCount = learners.filter((l) => l.complianceStatus === "overdue").length;
		const expiringWithin90dCount = learners.reduce(
			(acc, l) => acc + l.expiringCredentialsCount,
			0,
		);
		const firmComplianceRatePct =
			seatsActivated > 0 ? Math.round((compliantCount / seatsActivated) * 100) : 0;

		logger.info("ACADEMY_B2B_COMPLIANCE_MATRIX", {
			event: "ACADEMY_B2B_COMPLIANCE_MATRIX",
			user_id: adminUserId,
			org_code: org.orgCode,
			cycle_year: activeYear,
			seats_activated: seatsActivated,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			orgCode: org.orgCode,
			orgName: org.orgName,
			cycleYear: activeYear,
			summary: {
				totalSeats: org.seatsPurchased,
				seatsAssigned: org.seatsAssigned,
				seatsActivated,
				compliantCount,
				overdueCount,
				expiringWithin90dCount,
				firmComplianceRatePct,
			},
			assignments: assignments.map((a) => ({
				id: a.id,
				trackSlug: a.trackSlug,
				courseId: a.courseId,
				title: a.title,
				bodyCode: a.bodyCode,
				requiredCeHours: Number(a.requiredCeHours),
				dueDate: a.dueDate,
				isMandatory: a.isMandatory,
			})),
			learners,
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		};
	}

	/**
	 * Export a SHA-256 sealed RFC-4180 CSV inspection pack for SEBI / AMFI / IRDAI audits.
	 *
	 * Purpose: Provide Principal Officers with tamper-evident team CE compliance evidence.
	 * Inputs: orgCode, adminUserId, optional cycleYear, isGlobalAdmin.
	 * Outputs: Audit pack payload including csv, auditSeal (SHA-256), summary & disclaimer.
	 * Edge cases: Formula-injection safe via formatFirmComplianceAuditCsv.
	 */
	async exportFirmAuditPack(
		orgCode: string,
		adminUserId: string,
		cycleYear?: number,
		isGlobalAdmin = false,
	) {
		const matrix = await this.getFirmComplianceMatrix(
			orgCode,
			adminUserId,
			cycleYear,
			isGlobalAdmin,
		);
		const csvRows: FirmComplianceAuditCsvRow[] = matrix.learners.map((l) => ({
			orgCode: matrix.orgCode,
			cycleYear: matrix.cycleYear,
			seatCode: l.seatCode,
			learnerName: l.learnerName,
			learnerEmail: l.learnerEmail,
			seatStatus: l.seatStatus,
			ceHoursEarned: l.ceHoursEarned,
			ethicsHoursEarned: l.ethicsHoursEarned,
			mandatoryCompleted: l.mandatoryCompleted,
			mandatoryAssigned: l.mandatoryAssigned,
			mandatoryOverdue: l.mandatoryOverdue,
			expiringCredentialsCount: l.expiringCredentialsCount,
			earliestExpiryDate: l.earliestExpiryDate,
			complianceStatus: l.complianceStatus,
		}));

		const csv = formatFirmComplianceAuditCsv(csvRows);
		const generatedAt = new Date().toISOString();
		const auditSeal = crypto
			.createHash("sha256")
			.update(`${matrix.orgCode}|${matrix.cycleYear}|${generatedAt}|${csv}`)
			.digest("hex");

		return {
			orgCode: matrix.orgCode,
			orgName: matrix.orgName,
			cycleYear: matrix.cycleYear,
			generatedAt,
			auditSeal,
			summary: matrix.summary,
			csv,
			disclaimer:
				"FintekPro Academy B2B Compliance Evidence Pack. Reflects internal training completions, verified seat-time records, and registered license expiry metadata for internal Principal Officer review and regulatory audit support.",
			engine_version: ACADEMY_CE_ENGINE_VERSION,
		};
	}
}

export const academyCeGovernanceService = new AcademyCeGovernanceService();
