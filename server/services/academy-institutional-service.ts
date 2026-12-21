/**
 * FintekPro Academy — Institutional Standards & Enterprise Governance Service
 *
 * Manages:
 *   1. ADL xAPI 1.0.3 (Tin Can) LRS statement emission & enterprise export
 *   2. Exam Integrity Telemetry persistence & deterministic evaluation
 *   3. Learner MCQ / Outdated Circular Challenge moderation queue
 *   4. B2B CSV Bulk Seat Roster onboarding
 *   5. Team Topic-Weakness Competency Heatmap (aggregated from nism_question_attempts)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Drizzle ORM only for all data operations (lazy CREATE TABLE IF NOT EXISTS bootstrap)
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
	academyExamIntegrityLogs,
	academyQuestionChallenges,
	academyXapiStatements,
	nismB2bOrgs,
	nismB2bSeatAssignments,
	nismQuestionAttempts,
	type AcademyQuestionChallengeRow,
	type NismB2bOrgRow,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import {
	ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
	buildXapiStatement,
	evaluateExamIntegrity,
	parseB2bSeatRosterCsv,
	type ExamIntegrityEvaluation,
	type ExamIntegrityInput,
	type XapiStatementInput,
} from "../core/academy-institutional-engine";

let institutionalTablesBootstrapped = false;

async function ensureInstitutionalTables(): Promise<void> {
	if (institutionalTablesBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_xapi_statements (
			id SERIAL PRIMARY KEY,
			statement_id VARCHAR(64) NOT NULL UNIQUE,
			user_id VARCHAR(128) NOT NULL,
			org_id INTEGER,
			actor_email VARCHAR(160),
			verb_id VARCHAR(128) NOT NULL,
			verb_display VARCHAR(32) NOT NULL,
			object_id VARCHAR(255) NOT NULL,
			object_name VARCHAR(240) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			score_scaled NUMERIC(5, 4),
			success BOOLEAN,
			completion BOOLEAN,
			duration_iso VARCHAR(32),
			statement_json JSONB NOT NULL,
			occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_exam_integrity_logs (
			id SERIAL PRIMARY KEY,
			session_id VARCHAR(96) NOT NULL UNIQUE,
			user_id VARCHAR(128) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			shuffle_seed VARCHAR(64) NOT NULL,
			tab_switch_count INTEGER NOT NULL DEFAULT 0,
			window_blur_count INTEGER NOT NULL DEFAULT 0,
			copy_attempt_count INTEGER NOT NULL DEFAULT 0,
			fullscreen_exits INTEGER NOT NULL DEFAULT 0,
			total_duration_sec INTEGER NOT NULL DEFAULT 0,
			avg_item_latency_sec NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
			integrity_score INTEGER NOT NULL DEFAULT 100,
			integrity_band VARCHAR(24) NOT NULL DEFAULT 'verified_clean',
			attestation_accepted BOOLEAN NOT NULL DEFAULT FALSE,
			client_fingerprint_hash VARCHAR(64),
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_question_challenges (
			id SERIAL PRIMARY KEY,
			user_id VARCHAR(128) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			question_id VARCHAR(96) NOT NULL,
			challenge_type VARCHAR(32) NOT NULL,
			circular_reference VARCHAR(160),
			rationale TEXT NOT NULL,
			status VARCHAR(24) NOT NULL DEFAULT 'open',
			reviewer_user_id VARCHAR(128),
			resolution_note TEXT,
			resolved_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	institutionalTablesBootstrapped = true;
}

class AcademyInstitutionalService {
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
	 * Builds and idempotently persists an ADL xAPI 1.0.3 statement.
	 *
	 * Purpose: Feed built-in LRS and enterprise exports (Workday, SuccessFactors, Cornerstone, Moodle).
	 * Inputs: userId, optional orgId, and XapiStatementInput.
	 * Outputs: Built xAPI statement JSON object.
	 * Edge cases: Gracefully logs warning and still returns statement if DB write fails.
	 */
	async recordXapiEvent(
		params: XapiStatementInput & { userId: string; orgId?: number | null },
	): Promise<Record<string, unknown>> {
		const start = Date.now();
		const statement = buildXapiStatement(params);
		const statementId = String(statement.id);
		const verbObj = statement.verb as { id: string; display: Record<string, string> };
		const resultObj = (statement.result || {}) as {
			score?: { scaled?: number };
			success?: boolean;
			completion?: boolean;
			duration?: string;
		};
		try {
			await ensureInstitutionalTables();
			await db
				.insert(academyXapiStatements)
				.values({
					statementId,
					userId: params.userId,
					orgId: params.orgId ?? null,
					actorEmail: params.actorEmail.trim().toLowerCase(),
					verbId: verbObj.id,
					verbDisplay: verbObj.display["en-US"] || params.verb,
					objectId: params.objectId,
					objectName: params.objectName.slice(0, 240),
					trackSlug: params.trackSlug,
					courseId: params.courseId,
					scoreScaled:
						typeof resultObj.score?.scaled === "number"
							? resultObj.score.scaled.toFixed(4)
							: null,
					success: typeof resultObj.success === "boolean" ? resultObj.success : null,
					completion: typeof resultObj.completion === "boolean" ? resultObj.completion : null,
					durationIso: resultObj.duration ?? null,
					statementJson: statement,
					occurredAt: new Date(String(statement.timestamp)),
					source: "api",
				})
				.onConflictDoNothing({ target: academyXapiStatements.statementId });

			logger.info("ACADEMY_XAPI_RECORDED", {
				event: "ACADEMY_XAPI_RECORDED",
				user_id: params.userId,
				verb: params.verb,
				course_id: params.courseId,
				latency_ms: Date.now() - start,
				status: "ok",
			});
		} catch (err) {
			logger.warn("ACADEMY_XAPI_STORE_DEGRADED", {
				event: "ACADEMY_XAPI_STORE_DEGRADED",
				user_id: params.userId,
				error: err instanceof Error ? err.message : "DB write skipped",
				status: "degraded",
			});
		}
		return statement;
	}

	/**
	 * Lists persisted xAPI 1.0.3 statements for the signed-in user or an authorized B2B cohort.
	 *
	 * Purpose: Support LMS export downloads and institutional compliance inspection.
	 * Inputs: userId, optional orgCode, isGlobalAdmin, optional limit (default 100, max 500).
	 * Outputs: { statements, total, engine_version }.
	 * Edge cases: Throws ORG_NOT_FOUND if caller lacks access to orgCode.
	 */
	async listXapiStatements(params: {
		userId: string;
		orgCode?: string;
		isGlobalAdmin: boolean;
		limit?: number;
	}): Promise<{
		statements: Array<Record<string, unknown>>;
		total: number;
		engine_version: string;
	}> {
		const safeLimit = Math.max(1, Math.min(500, Math.trunc(params.limit ?? 100)));
		await ensureInstitutionalTables();

		if (params.orgCode) {
			const org = await this.resolveAuthorizedOrg(
				params.orgCode,
				params.userId,
				params.isGlobalAdmin,
			);
			const seats = await db
				.select({ assigneeUserId: nismB2bSeatAssignments.assigneeUserId })
				.from(nismB2bSeatAssignments)
				.where(eq(nismB2bSeatAssignments.orgId, org.id));
			const seatUserIds = Array.from(
				new Set(seats.map((s) => s.assigneeUserId).filter((id): id is string => Boolean(id))),
			);
			if (seatUserIds.length === 0) {
				return {
					statements: [],
					total: 0,
					engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
				};
			}
			const rows = await db
				.select({ statementJson: academyXapiStatements.statementJson })
				.from(academyXapiStatements)
				.where(inArray(academyXapiStatements.userId, seatUserIds))
				.orderBy(desc(academyXapiStatements.occurredAt))
				.limit(safeLimit);
			return {
				statements: rows.map((r) => r.statementJson),
				total: rows.length,
				engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
			};
		}

		const rows = await db
			.select({ statementJson: academyXapiStatements.statementJson })
			.from(academyXapiStatements)
			.where(
				params.isGlobalAdmin
					? undefined
					: eq(academyXapiStatements.userId, params.userId),
			)
			.orderBy(desc(academyXapiStatements.occurredAt))
			.limit(safeLimit);

		return {
			statements: rows.map((r) => r.statementJson),
			total: rows.length,
			engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
		};
	}

	/**
	 * Evaluates and persists Exam Integrity Telemetry for an assessment session.
	 *
	 * Purpose: Attach deterministic integrity attestation band to CE & B2B exam records.
	 * Inputs: userId, sessionId, trackSlug, courseId, shuffleSeed, telemetry metrics.
	 * Outputs: ExamIntegrityEvaluation + persisted sessionId.
	 * Edge cases: Idempotent upsert by sessionId.
	 */
	async recordExamIntegrity(
		params: ExamIntegrityInput & {
			userId: string;
			sessionId: string;
			trackSlug: string;
			courseId: string;
			shuffleSeed?: string;
			clientFingerprintHash?: string;
		},
	): Promise<{ sessionId: string; evaluation: ExamIntegrityEvaluation }> {
		const start = Date.now();
		await ensureInstitutionalTables();
		const evaluation = evaluateExamIntegrity(params);
		const shuffleSeed =
			params.shuffleSeed?.trim() ||
			crypto.createHash("sha256").update(params.sessionId).digest("hex").slice(0, 16);

		await db
			.insert(academyExamIntegrityLogs)
			.values({
				sessionId: params.sessionId.trim(),
				userId: params.userId,
				trackSlug: params.trackSlug.trim().toLowerCase(),
				courseId: params.courseId.trim().toLowerCase(),
				shuffleSeed,
				tabSwitchCount: evaluation.inputs.tabSwitchCount,
				windowBlurCount: evaluation.inputs.windowBlurCount,
				copyAttemptCount: evaluation.inputs.copyAttemptCount,
				fullscreenExits: evaluation.inputs.fullscreenExits,
				totalDurationSec: evaluation.inputs.totalDurationSec,
				avgItemLatencySec: evaluation.avgItemLatencySec.toFixed(2),
				integrityScore: evaluation.integrityScore,
				integrityBand: evaluation.integrityBand,
				attestationAccepted: evaluation.inputs.attestationAccepted,
				clientFingerprintHash: params.clientFingerprintHash?.slice(0, 64) ?? null,
				updatedAt: new Date(),
				source: "api",
			})
			.onConflictDoUpdate({
				target: academyExamIntegrityLogs.sessionId,
				set: {
					tabSwitchCount: evaluation.inputs.tabSwitchCount,
					windowBlurCount: evaluation.inputs.windowBlurCount,
					copyAttemptCount: evaluation.inputs.copyAttemptCount,
					fullscreenExits: evaluation.inputs.fullscreenExits,
					totalDurationSec: evaluation.inputs.totalDurationSec,
					avgItemLatencySec: evaluation.avgItemLatencySec.toFixed(2),
					integrityScore: evaluation.integrityScore,
					integrityBand: evaluation.integrityBand,
					attestationAccepted: evaluation.inputs.attestationAccepted,
					updatedAt: new Date(),
				},
			});

		logger.info("ACADEMY_INTEGRITY_RECORDED", {
			event: "ACADEMY_INTEGRITY_RECORDED",
			user_id: params.userId,
			integrity_score: evaluation.integrityScore,
			integrity_band: evaluation.integrityBand,
			latency_ms: Date.now() - start,
			status: "ok",
		});
		return { sessionId: params.sessionId.trim(), evaluation };
	}

	/**
	 * Submits a learner MCQ or outdated-circular challenge to the SME moderation queue.
	 *
	 * Purpose: Institutional continuous QA loop when SEBI/IRDAI/ICAI/Finance Act rules update.
	 * Inputs: userId, trackSlug, courseId, questionId, challengeType, optional circularReference, rationale.
	 * Outputs: Persisted AcademyQuestionChallengeRow.
	 * Edge cases: Truncates fields safely to column lengths.
	 */
	async submitQuestionChallenge(params: {
		userId: string;
		trackSlug: string;
		courseId: string;
		questionId: string;
		challengeType: "outdated_circular" | "ambiguous_stem" | "wrong_answer_key" | "typo";
		circularReference?: string;
		rationale: string;
	}): Promise<AcademyQuestionChallengeRow> {
		const start = Date.now();
		await ensureInstitutionalTables();
		const [created] = await db
			.insert(academyQuestionChallenges)
			.values({
				userId: params.userId,
				trackSlug: params.trackSlug.trim().toLowerCase().slice(0, 64),
				courseId: params.courseId.trim().toLowerCase().slice(0, 64),
				questionId: params.questionId.trim().slice(0, 96),
				challengeType: params.challengeType,
				circularReference: params.circularReference?.trim().slice(0, 160) || null,
				rationale: params.rationale.trim().slice(0, 2000),
				status: "open",
				source: "api",
			})
			.returning();

		logger.info("ACADEMY_QUESTION_CHALLENGED", {
			event: "ACADEMY_QUESTION_CHALLENGED",
			user_id: params.userId,
			track_slug: params.trackSlug,
			question_id: params.questionId,
			challenge_type: params.challengeType,
			latency_ms: Date.now() - start,
			status: "ok",
		});
		return created;
	}

	/**
	 * Lists MCQ/circular challenges (all for global compliance admins, own submissions for learners).
	 *
	 * Purpose: Power SME moderation dashboard and learner challenge status checks.
	 * Inputs: userId, isGlobalAdmin, optional status filter, optional limit.
	 * Outputs: { items, total }.
	 * Edge cases: Caps limit at 200.
	 */
	async listQuestionChallenges(params: {
		userId: string;
		isGlobalAdmin: boolean;
		status?: string;
		limit?: number;
	}): Promise<{ items: AcademyQuestionChallengeRow[]; total: number }> {
		await ensureInstitutionalTables();
		const safeLimit = Math.max(1, Math.min(200, Math.trunc(params.limit ?? 50)));
		const conditions = [];
		if (!params.isGlobalAdmin) {
			conditions.push(eq(academyQuestionChallenges.userId, params.userId));
		}
		if (params.status) {
			conditions.push(eq(academyQuestionChallenges.status, params.status));
		}
		const items = await db
			.select()
			.from(academyQuestionChallenges)
			.where(conditions.length > 0 ? and(...conditions) : undefined)
			.orderBy(desc(academyQuestionChallenges.createdAt))
			.limit(safeLimit);

		return { items, total: items.length };
	}

	/**
	 * Resolves or updates a queued question challenge (admin/compliance reviewer only).
	 *
	 * Purpose: Close moderation loop with reviewer attribution and audit timestamp.
	 * Inputs: challenge id, reviewerUserId, status, resolutionNote.
	 * Outputs: Updated row or null if not found.
	 * Edge cases: Sets resolvedAt only when moving to accepted or rejected.
	 */
	async resolveQuestionChallenge(
		id: number,
		reviewerUserId: string,
		status: "under_review" | "accepted" | "rejected",
		resolutionNote: string,
	): Promise<AcademyQuestionChallengeRow | null> {
		await ensureInstitutionalTables();
		const isFinal = status === "accepted" || status === "rejected";
		const [updated] = await db
			.update(academyQuestionChallenges)
			.set({
				status,
				reviewerUserId,
				resolutionNote: resolutionNote.trim().slice(0, 2000),
				resolvedAt: isFinal ? new Date() : null,
				updatedAt: new Date(),
				source: "api",
			})
			.where(eq(academyQuestionChallenges.id, id))
			.returning();
		return updated ?? null;
	}

	/**
	 * Bulk-onboards learners into a B2B cohort from a CSV roster string.
	 *
	 * Purpose: Enterprise bulk seat provisioning without manual one-by-one invites.
	 * Inputs: orgCode, adminUserId, csvText, isGlobalAdmin.
	 * Outputs: Summary with importedCount, skippedDuplicates, shortfallSeats & rejectedRows.
	 * Edge cases: Respects seatsPurchased cap and skips emails already assigned in the cohort.
	 */
	async bulkImportB2bRoster(
		orgCode: string,
		adminUserId: string,
		csvText: string,
		isGlobalAdmin: boolean,
	): Promise<{
		orgCode: string;
		importedCount: number;
		skippedDuplicates: number;
		shortfallSeats: number;
		seatsPurchased: number;
		seatsAssigned: number;
		rejectedRows: Array<{ line: number; raw: string; reason: string }>;
		engine_version: string;
	}> {
		const start = Date.now();
		const org = await this.resolveAuthorizedOrg(orgCode, adminUserId, isGlobalAdmin);
		const parsed = parseB2bSeatRosterCsv(csvText);

		const existingSeats = await db
			.select({ assigneeEmail: nismB2bSeatAssignments.assigneeEmail })
			.from(nismB2bSeatAssignments)
			.where(eq(nismB2bSeatAssignments.orgId, org.id));

		const existingEmails = new Set(existingSeats.map((s) => s.assigneeEmail.trim().toLowerCase()));
		const remainingSeats = Math.max(0, org.seatsPurchased - existingSeats.length);

		let importedCount = 0;
		let skippedDuplicates = parsed.duplicateCount;
		let shortfallSeats = 0;

		for (const row of parsed.validRows) {
			if (existingEmails.has(row.email)) {
				skippedDuplicates++;
				continue;
			}
			if (importedCount >= remainingSeats) {
				shortfallSeats++;
				continue;
			}
			const seatCode = `SEAT-${org.orgCode}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
			await db.insert(nismB2bSeatAssignments).values({
				orgId: org.id,
				seatCode,
				assigneeEmail: row.email,
				assigneeName: row.fullName,
				courseId: "*",
				status: "invited",
				source: "api",
			});
			existingEmails.add(row.email);
			importedCount++;
		}

		const totalAssigned = existingSeats.length + importedCount;
		if (importedCount > 0) {
			await db
				.update(nismB2bOrgs)
				.set({ seatsAssigned: totalAssigned, updatedAt: new Date() })
				.where(eq(nismB2bOrgs.id, org.id));
		}

		logger.info("ACADEMY_B2B_BULK_ROSTER_IMPORTED", {
			event: "ACADEMY_B2B_BULK_ROSTER_IMPORTED",
			user_id: adminUserId,
			org_code: org.orgCode,
			imported: importedCount,
			shortfall: shortfallSeats,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			orgCode: org.orgCode,
			importedCount,
			skippedDuplicates,
			shortfallSeats,
			seatsPurchased: org.seatsPurchased,
			seatsAssigned: totalAssigned,
			rejectedRows: parsed.rejectedRows,
			engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
		};
	}

	/**
	 * Aggregates a Team Topic-Weakness Competency Heatmap for a B2B advisory desk.
	 *
	 * Purpose: Show compliance officers exact regulatory chapters where team accuracy lags.
	 * Inputs: orgCode, adminUserId, isGlobalAdmin.
	 * Outputs: Topic/chapter accuracy rows sorted weakest-first + overall desk accuracy.
	 * Edge cases: Gracefully returns empty heatmap if no seats are activated or no attempts recorded.
	 */
	async getFirmCompetencyHeatmap(
		orgCode: string,
		adminUserId: string,
		isGlobalAdmin: boolean,
	): Promise<{
		orgCode: string;
		orgName: string;
		activeLearnersCount: number;
		totalAttempts: number;
		overallAccuracyPct: number;
		topics: Array<{
			courseId: string;
			chapter: number;
			chapterTitle: string;
			attempts: number;
			correct: number;
			accuracyPct: number;
			status: "needs_focus" | "moderate" | "strong";
		}>;
		engine_version: string;
		calculation_timestamp: string;
	}> {
		const org = await this.resolveAuthorizedOrg(orgCode, adminUserId, isGlobalAdmin);
		const seats = await db
			.select({ assigneeUserId: nismB2bSeatAssignments.assigneeUserId })
			.from(nismB2bSeatAssignments)
			.where(eq(nismB2bSeatAssignments.orgId, org.id));

		const activeUserIds = Array.from(
			new Set(seats.map((s) => s.assigneeUserId).filter((id): id is string => Boolean(id))),
		);

		const nowIso = new Date().toISOString();
		if (activeUserIds.length === 0) {
			return {
				orgCode: org.orgCode,
				orgName: org.orgName,
				activeLearnersCount: 0,
				totalAttempts: 0,
				overallAccuracyPct: 0,
				topics: [],
				engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		const attempts = await db
			.select({
				courseId: nismQuestionAttempts.courseId,
				chapter: nismQuestionAttempts.chapter,
				chapterTitle: nismQuestionAttempts.chapterTitle,
				isCorrect: nismQuestionAttempts.isCorrect,
			})
			.from(nismQuestionAttempts)
			.where(inArray(nismQuestionAttempts.userId, activeUserIds));

		const buckets = new Map<
			string,
			{ courseId: string; chapter: number; chapterTitle: string; attempts: number; correct: number }
		>();
		let totalCorrect = 0;

		for (const row of attempts) {
			if (row.isCorrect) totalCorrect++;
			const key = `${row.courseId}::${row.chapter}`;
			const existing = buckets.get(key) ?? {
				courseId: row.courseId,
				chapter: row.chapter,
				chapterTitle: row.chapterTitle || `Module ${row.chapter}`,
				attempts: 0,
				correct: 0,
			};
			existing.attempts++;
			if (row.isCorrect) existing.correct++;
			buckets.set(key, existing);
		}

		const topics = Array.from(buckets.values())
			.map((b) => {
				const accuracyPct = Math.round((b.correct / b.attempts) * 100);
				const status: "needs_focus" | "moderate" | "strong" =
					accuracyPct >= 75 ? "strong" : accuracyPct >= 55 ? "moderate" : "needs_focus";
				return { ...b, accuracyPct, status };
			})
			.sort((a, b) => a.accuracyPct - b.accuracyPct || b.attempts - a.attempts);

		return {
			orgCode: org.orgCode,
			orgName: org.orgName,
			activeLearnersCount: activeUserIds.length,
			totalAttempts: attempts.length,
			overallAccuracyPct: attempts.length > 0 ? Math.round((totalCorrect / attempts.length) * 100) : 0,
			topics,
			engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		};
	}
}

export const academyInstitutionalService = new AcademyInstitutionalService();
