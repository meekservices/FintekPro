/**
 * FintekPro Academy — Continuing Education (CE / CPE / CPD) Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Layered architecture: /api -> /services -> /core -> /data
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Idempotent ledger writes via (userId, idempotencyKey)
 * - Auto-hydrates linked agent ARN/EUIN metadata from `agents` table safely
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
	academyCeCreditsLedger,
	academyProfessionalCredentials,
	agents,
	type AcademyCeCreditLedgerRow,
	type AcademyProfessionalCredentialRow,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import {
	ACADEMY_CE_ENGINE_VERSION,
	CE_REGULATORY_FRAMEWORKS,
	evaluateCeCycleProgress,
	evaluateCredentialRenewalStatus,
	formatCeTranscriptCsv,
	type CeBodyCode,
	type CeCreditCategory,
	type CeCycleProgressResult,
	type CredentialRenewalEvaluation,
	type CredentialType,
} from "../core/academy-ce-engine";

let ceTablesBootstrapped = false;

async function ensureCeTables(): Promise<void> {
	if (ceTablesBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_professional_credentials (
			id SERIAL PRIMARY KEY,
			user_id VARCHAR(128) NOT NULL,
			credential_type VARCHAR(32) NOT NULL,
			credential_number VARCHAR(96) NOT NULL,
			series_or_subtype VARCHAR(96),
			issuing_body VARCHAR(120) NOT NULL,
			issued_date VARCHAR(16),
			expiry_date VARCHAR(16),
			annual_ce_target_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
			ethics_target_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
			verification_status VARCHAR(24) NOT NULL DEFAULT 'self_declared',
			digilocker_uri VARCHAR(255),
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_prof_cred_user_type_num
		ON academy_professional_credentials (user_id, credential_type, credential_number)
	`);
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_ce_credits_ledger (
			id SERIAL PRIMARY KEY,
			user_id VARCHAR(128) NOT NULL,
			idempotency_key VARCHAR(128) NOT NULL,
			body_code VARCHAR(32) NOT NULL,
			cycle_year INTEGER NOT NULL,
			course_id VARCHAR(64),
			module_title VARCHAR(240) NOT NULL,
			circular_reference VARCHAR(160),
			ce_hours NUMERIC(5, 2) NOT NULL,
			category VARCHAR(32) NOT NULL DEFAULT 'technical',
			seat_time_minutes INTEGER NOT NULL DEFAULT 0,
			verification_source VARCHAR(32) NOT NULL DEFAULT 'fintekpro_ce',
			certificate_id VARCHAR(512),
			earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			expires_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_ce_user_idem
		ON academy_ce_credits_ledger (user_id, idempotency_key)
	`);
	ceTablesBootstrapped = true;
}

export interface UpsertCredentialInput {
	credentialType: CredentialType;
	credentialNumber: string;
	seriesOrSubtype?: string;
	issuingBody: string;
	issuedDate?: string;
	expiryDate?: string;
	annualCeTargetHours?: number;
	ethicsTargetHours?: number;
	verificationStatus?: "digilocker_verified" | "amfi_verified" | "admin_verified" | "self_declared";
	digilockerUri?: string;
}

export interface LogCeCreditInput {
	idempotencyKey: string;
	bodyCode: CeBodyCode;
	cycleYear?: number;
	courseId?: string;
	moduleTitle: string;
	circularReference?: string;
	ceHours: number;
	category: CeCreditCategory;
	seatTimeMinutes?: number;
	verificationSource?: "fintekpro_ce" | "nism_xapi" | "digilocker" | "external_self_declared";
	certificateId?: string;
	earnedAt?: string;
}

export interface HydratedCredentialView {
	id: number | null;
	credentialType: string;
	credentialNumber: string;
	seriesOrSubtype: string | null;
	issuingBody: string;
	issuedDate: string | null;
	expiryDate: string | null;
	verificationStatus: string;
	autoHydratedFromAgent: boolean;
	renewal: CredentialRenewalEvaluation;
}

class AcademyCeService {
	/**
	 * Return all supported regulatory Continuing Education frameworks.
	 *
	 * Purpose: Expose deterministic CE/CPE/CPD rulebooks publicly for UI and advisor planning.
	 * Inputs: None.
	 * Outputs: Array of CeRegulatoryFramework objects + engine metadata.
	 * Edge cases: Static pure read, never fails.
	 */
	getFrameworks() {
		return {
			items: Object.values(CE_REGULATORY_FRAMEWORKS),
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	/**
	 * Fetch a user's unified Continuing Education dashboard & Renewal Radar.
	 *
	 * Purpose: Surface expiring licenses (NISM, ARN/EUIN, IRDAI, RIA, CA, CFP, CFA) alongside CE credit totals.
	 * Inputs: userId, optional cycleYear (defaults to current UTC year), optional userEmail for agent lookup.
	 * Outputs: Structured dashboard payload with renewalRadar, frameworkProgress, credentials & recentCredits.
	 * Edge cases: Gracefully falls back to empty state if DB tables are not reachable.
	 */
	async getCeDashboard(userId: string, cycleYear?: number, userEmail?: string) {
		const start = Date.now();
		const nowIso = new Date().toISOString();
		const activeYear = cycleYear && cycleYear >= 2020 && cycleYear <= 2040
			? cycleYear
			: new Date().getUTCFullYear();

		let credRows: AcademyProfessionalCredentialRow[] = [];
		let creditRows: AcademyCeCreditLedgerRow[] = [];
		const autoHydrated: HydratedCredentialView[] = [];

		try {
			await ensureCeTables();
			[credRows, creditRows] = await Promise.all([
				db
					.select()
					.from(academyProfessionalCredentials)
					.where(eq(academyProfessionalCredentials.userId, userId))
					.orderBy(desc(academyProfessionalCredentials.updatedAt)),
				db
					.select()
					.from(academyCeCreditsLedger)
					.where(
						and(
							eq(academyCeCreditsLedger.userId, userId),
							eq(academyCeCreditsLedger.cycleYear, activeYear),
						),
					)
					.orderBy(desc(academyCeCreditsLedger.earnedAt)),
			]);

			// Auto-hydrate linked agent ARN/EUIN expiry if present
			if (userEmail) {
				try {
					const [agentRow] = await db
						.select({
							arnCode: agents.arnCode,
							euinNumber: agents.euinNumber,
						})
						.from(agents)
						.where(eq(agents.email, userEmail.trim().toLowerCase()))
						.limit(1);

					if (agentRow?.arnCode) {
						const exists = credRows.some(
							(c) =>
								c.credentialType === "AMFI_ARN" &&
								c.credentialNumber.toUpperCase() === agentRow.arnCode?.toUpperCase(),
						);
						if (!exists) {
							autoHydrated.push({
								id: null,
								credentialType: "AMFI_ARN",
								credentialNumber: agentRow.arnCode,
								seriesOrSubtype: "AMFI Registered Mutual Fund Distributor",
								issuingBody: "AMFI (Auto-Synced from Partner Profile)",
								issuedDate: null,
								expiryDate: null,
								verificationStatus: "self_declared",
								autoHydratedFromAgent: true,
								renewal: evaluateCredentialRenewalStatus(
									{ credentialType: "AMFI_ARN", expiryDate: null },
									nowIso,
								),
							});
						}
					}
					if (agentRow?.euinNumber) {
						const exists = credRows.some(
							(c) =>
								c.credentialType === "EUIN" &&
								c.credentialNumber.toUpperCase() === agentRow.euinNumber?.toUpperCase(),
						);
						if (!exists) {
							autoHydrated.push({
								id: null,
								credentialType: "EUIN",
								credentialNumber: agentRow.euinNumber,
								seriesOrSubtype: "Employee Unique Identification Number",
								issuingBody: "AMFI (Auto-Synced from Partner Profile)",
								issuedDate: null,
								expiryDate: null,
								verificationStatus: "self_declared",
								autoHydratedFromAgent: true,
								renewal: evaluateCredentialRenewalStatus(
									{ credentialType: "EUIN", expiryDate: null },
									nowIso,
								),
							});
						}
					}
				} catch {
					// Agent lookup is strictly additive; ignore cleanly
				}
			}
		} catch (err) {
			logger.warn("ACADEMY_CE_DASHBOARD_DEGRADED", {
				event: "ACADEMY_CE_DASHBOARD_DEGRADED",
				user_id: userId,
				error: err instanceof Error ? err.message : "DB unavailable",
				latency_ms: Date.now() - start,
				status: "degraded",
			});
		}

		const credentials: HydratedCredentialView[] = [
			...autoHydrated,
			...credRows.map((c) => ({
				id: c.id,
				credentialType: c.credentialType,
				credentialNumber: c.credentialNumber,
				seriesOrSubtype: c.seriesOrSubtype,
				issuingBody: c.issuingBody,
				issuedDate: c.issuedDate,
				expiryDate: c.expiryDate,
				verificationStatus: c.verificationStatus,
				autoHydratedFromAgent: false,
				renewal: evaluateCredentialRenewalStatus(
					{
						credentialType: c.credentialType,
						seriesOrSubtype: c.seriesOrSubtype,
						expiryDate: c.expiryDate,
					},
					nowIso,
				),
			})),
		];

		const calcEntries = creditRows.map((r) => ({
			bodyCode: r.bodyCode,
			cycleYear: r.cycleYear,
			ceHours: Number(r.ceHours),
			category: r.category,
			verificationSource: r.verificationSource,
		}));

		const allBodyCodes = Object.keys(CE_REGULATORY_FRAMEWORKS) as CeBodyCode[];
		const frameworkProgress: CeCycleProgressResult[] = allBodyCodes.map((code) =>
			evaluateCeCycleProgress(code, calcEntries, activeYear, nowIso),
		);

		const expiringSoonCount = credentials.filter((c) =>
			["expired", "critical_30d", "warning_90d"].includes(c.renewal.status),
		).length;
		const totalCeHoursEarned = Math.round(
			calcEntries.reduce((acc, e) => acc + (Number.isFinite(e.ceHours) ? e.ceHours : 0), 0) * 100,
		) / 100;
		const ethicsHoursEarned = Math.round(
			calcEntries
				.filter((e) => e.category.toLowerCase() === "ethics")
				.reduce((acc, e) => acc + (Number.isFinite(e.ceHours) ? e.ceHours : 0), 0) * 100,
		) / 100;

		const recommendedSlugs = new Set<string>(["ce-regulatory-circulars-2026", "ce-pmla-aml-cscrf"]);
		for (const c of credentials) {
			if (c.renewal.inCpeWindow || c.renewal.status === "expired") {
				for (const s of c.renewal.recommendedTrackSlugs) recommendedSlugs.add(s);
			}
		}

		logger.info("ACADEMY_CE_DASHBOARD_READ", {
			event: "ACADEMY_CE_DASHBOARD_READ",
			user_id: userId,
			cycle_year: activeYear,
			credentials_count: credentials.length,
			credits_count: creditRows.length,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			cycleYear: activeYear,
			summary: {
				totalCredentials: credentials.length,
				expiringSoonCount,
				totalCeHoursEarned,
				ethicsHoursEarned,
				compliantBodiesCount: frameworkProgress.filter((f) => f.complianceStatus === "compliant").length,
			},
			renewalRadar: credentials
				.filter((c) => c.renewal.daysRemaining !== null)
				.sort((a, b) => (a.renewal.daysRemaining ?? 99999) - (b.renewal.daysRemaining ?? 99999)),
			credentials,
			frameworkProgress,
			recentCredits: creditRows.map((r) => ({
				id: r.id,
				bodyCode: r.bodyCode,
				cycleYear: r.cycleYear,
				courseId: r.courseId,
				moduleTitle: r.moduleTitle,
				circularReference: r.circularReference,
				ceHours: Number(r.ceHours),
				category: r.category,
				seatTimeMinutes: r.seatTimeMinutes,
				verificationSource: r.verificationSource,
				certificateId: r.certificateId,
				earnedAt: r.earnedAt.toISOString(),
			})),
			recommendedCeTracks: Array.from(recommendedSlugs),
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		};
	}

	/**
	 * Idempotently add or update a professional credential in the user's Renewal Radar wallet.
	 *
	 * Purpose: Track expiry dates and CE targets across NISM, ARN, IRDAI, RIA, CA, CFP & CFA.
	 * Inputs: userId, UpsertCredentialInput.
	 * Outputs: Saved credential row + renewal evaluation.
	 * Edge cases: Re-submitting same (userId, credentialType, credentialNumber) updates expiry/metadata.
	 */
	async upsertCredential(userId: string, input: UpsertCredentialInput) {
		const start = Date.now();
		await ensureCeTables();
		const cleanNum = input.credentialNumber.trim().toUpperCase();
		const now = new Date();

		const [saved] = await db
			.insert(academyProfessionalCredentials)
			.values({
				userId,
				credentialType: input.credentialType,
				credentialNumber: cleanNum,
				seriesOrSubtype: input.seriesOrSubtype?.trim() || null,
				issuingBody: input.issuingBody.trim(),
				issuedDate: input.issuedDate?.slice(0, 10) || null,
				expiryDate: input.expiryDate?.slice(0, 10) || null,
				annualCeTargetHours: Number(input.annualCeTargetHours ?? 0).toFixed(2),
				ethicsTargetHours: Number(input.ethicsTargetHours ?? 0).toFixed(2),
				verificationStatus: input.verificationStatus ?? "self_declared",
				digilockerUri: input.digilockerUri?.trim() || null,
				updatedAt: now,
				source: "api",
			})
			.onConflictDoUpdate({
				target: [
					academyProfessionalCredentials.userId,
					academyProfessionalCredentials.credentialType,
					academyProfessionalCredentials.credentialNumber,
				],
				set: {
					seriesOrSubtype: input.seriesOrSubtype?.trim() || null,
					issuingBody: input.issuingBody.trim(),
					issuedDate: input.issuedDate?.slice(0, 10) || null,
					expiryDate: input.expiryDate?.slice(0, 10) || null,
					annualCeTargetHours: Number(input.annualCeTargetHours ?? 0).toFixed(2),
					ethicsTargetHours: Number(input.ethicsTargetHours ?? 0).toFixed(2),
					updatedAt: now,
					source: "api",
				},
			})
			.returning();

		logger.info("ACADEMY_CREDENTIAL_UPSERTED", {
			event: "ACADEMY_CREDENTIAL_UPSERTED",
			user_id: userId,
			credential_type: input.credentialType,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			...saved,
			renewal: evaluateCredentialRenewalStatus({
				credentialType: saved.credentialType,
				seriesOrSubtype: saved.seriesOrSubtype,
				expiryDate: saved.expiryDate,
			}),
		};
	}

	/**
	 * Delete a credential owned strictly by the authenticated user.
	 *
	 * Purpose: Let professionals prune superseded or retired licenses.
	 * Inputs: userId, credentialId.
	 * Outputs: Boolean deleted flag.
	 * Edge cases: Scoped by userId to prevent IDOR deletion.
	 */
	async deleteCredential(userId: string, credentialId: number): Promise<boolean> {
		await ensureCeTables();
		const deleted = await db
			.delete(academyProfessionalCredentials)
			.where(
				and(
					eq(academyProfessionalCredentials.id, credentialId),
					eq(academyProfessionalCredentials.userId, userId),
				),
			)
			.returning({ id: academyProfessionalCredentials.id });
		return deleted.length > 0;
	}

	/**
	 * Idempotently record earned CE/CPE/CPD credits into the immutable ledger.
	 *
	 * Purpose: Log internal FintekPro CE completions, NISM xAPI syncs, or self-declared external webinars.
	 * Inputs: userId, LogCeCreditInput (must include unique idempotencyKey).
	 * Outputs: Persisted entry + idempotentReplay flag.
	 * Edge cases: Replays return existing row without double-counting credits.
	 */
	async logCeCredit(userId: string, input: LogCeCreditInput) {
		const start = Date.now();
		await ensureCeTables();
		const [existing] = await db
			.select()
			.from(academyCeCreditsLedger)
			.where(
				and(
					eq(academyCeCreditsLedger.userId, userId),
					eq(academyCeCreditsLedger.idempotencyKey, input.idempotencyKey),
				),
			)
			.limit(1);

		if (existing) {
			return {
				entry: {
					...existing,
					ceHours: Number(existing.ceHours),
				},
				idempotentReplay: true,
			};
		}

		const earnedDate = input.earnedAt ? new Date(input.earnedAt) : new Date();
		const cycleYear = input.cycleYear ?? earnedDate.getUTCFullYear();
		const safeHours = Math.max(0.25, Math.min(100, Math.round(input.ceHours * 100) / 100));

		const [inserted] = await db
			.insert(academyCeCreditsLedger)
			.values({
				userId,
				idempotencyKey: input.idempotencyKey,
				bodyCode: input.bodyCode,
				cycleYear,
				courseId: input.courseId?.trim() || null,
				moduleTitle: input.moduleTitle.trim(),
				circularReference: input.circularReference?.trim() || null,
				ceHours: safeHours.toFixed(2),
				category: input.category,
				seatTimeMinutes: Math.max(0, Math.floor(input.seatTimeMinutes ?? 0)),
				verificationSource: input.verificationSource ?? "fintekpro_ce",
				certificateId: input.certificateId ?? null,
				earnedAt: earnedDate,
				source: "api",
			})
			.returning();

		logger.info("ACADEMY_CE_CREDIT_LOGGED", {
			event: "ACADEMY_CE_CREDIT_LOGGED",
			user_id: userId,
			body_code: input.bodyCode,
			ce_hours: safeHours,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			entry: {
				...inserted,
				ceHours: Number(inserted.ceHours),
			},
			idempotentReplay: false,
		};
	}

	/**
	 * Generate a deterministic Annual Continuing Education Transcript (JSON + CSV) with SHA-256 hash.
	 *
	 * Purpose: Provide audit-ready evidence for ICAI, FPSB, CFA Institute & SEBI/AMFI inspections.
	 * Inputs: userId, cycleYear.
	 * Outputs: Full transcript payload including csv string, transcriptHash & regulatory disclaimer.
	 * Edge cases: Returns empty CSV header gracefully if no credits exist for the year.
	 */
	async generateCeTranscript(userId: string, cycleYear: number) {
		await ensureCeTables();
		const rows = await db
			.select()
			.from(academyCeCreditsLedger)
			.where(
				and(
					eq(academyCeCreditsLedger.userId, userId),
					eq(academyCeCreditsLedger.cycleYear, cycleYear),
				),
			)
			.orderBy(desc(academyCeCreditsLedger.earnedAt));

		const csvRows = rows.map((r) => ({
			earnedAt: r.earnedAt.toISOString(),
			bodyCode: r.bodyCode,
			cycleYear: r.cycleYear,
			moduleTitle: r.moduleTitle,
			category: r.category,
			ceHours: Number(r.ceHours),
			seatTimeMinutes: r.seatTimeMinutes,
			circularReference: r.circularReference,
			verificationSource: r.verificationSource,
			certificateId: r.certificateId,
		}));

		const csv = formatCeTranscriptCsv(csvRows);
		const transcriptHash = crypto
			.createHash("sha256")
			.update(`${userId}|${cycleYear}|${csv}`)
			.digest("hex");

		return {
			cycleYear,
			totalEntries: csvRows.length,
			totalHours: Math.round(csvRows.reduce((s, r) => s + r.ceHours, 0) * 100) / 100,
			transcriptHash,
			disclaimer:
				"This transcript distinguishes FintekPro Academy Structured/Unstructured CE hours, NISM xAPI syncs, and self-declared external credits. Statutory renewal remains subject to the respective certifying body's rules.",
			csv,
			entries: csvRows,
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const academyCeService = new AcademyCeService();
