/**
 * FintekPro Academy — Reusable Anti-Skipping Verified CE Seat-Time Service
 *
 * Generalized from the IRDAI POSP 15-hour timer to support any Continuing Education module.
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Deterministic anti-skipping validation via server/core/academy-ce-engine.ts
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import { and, eq, sql } from "drizzle-orm";
import { academyCeSeatTimeSessions } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import {
	ACADEMY_CE_ENGINE_VERSION,
	evaluateSeatTimeHeartbeat,
} from "../core/academy-ce-engine";
import { ACADEMY_TRACKS } from "./academy-tracks-service";

let seatTimeTableBootstrapped = false;

async function ensureSeatTimeTable(): Promise<void> {
	if (seatTimeTableBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_ce_seat_time_sessions (
			id SERIAL PRIMARY KEY,
			user_id VARCHAR(128) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			required_minutes INTEGER NOT NULL DEFAULT 30,
			verified_minutes INTEGER NOT NULL DEFAULT 0,
			heartbeat_count INTEGER NOT NULL DEFAULT 0,
			attention_checks_passed INTEGER NOT NULL DEFAULT 0,
			tab_hidden_count INTEGER NOT NULL DEFAULT 0,
			last_heartbeat_at TIMESTAMPTZ,
			completed_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_ce_seattime_user_course
		ON academy_ce_seat_time_sessions (user_id, course_id)
	`);
	seatTimeTableBootstrapped = true;
}

/**
 * Resolves required verified seat-time minutes for an Academy CE track.
 *
 * Purpose: Enforce proportional active study time (15 verified minutes per CE hour, min 15m).
 * Inputs: trackSlug string.
 * Outputs: Integer requiredMinutes.
 * Edge cases: Unknown tracks default cleanly to 30 minutes.
 */
export function resolveRequiredMinutes(trackSlug: string): number {
	const track = ACADEMY_TRACKS.find((t) => t.slug === trackSlug.trim().toLowerCase());
	if (track && typeof track.ceHours === "number" && track.ceHours > 0) {
		return Math.max(15, Math.round(track.ceHours * 15));
	}
	return 30;
}

export interface SeatTimeStatusPayload {
	trackSlug: string;
	courseId: string;
	requiredMinutes: number;
	verifiedMinutes: number;
	seatTimePct: number;
	heartbeatCount: number;
	attentionChecksPassed: number;
	tabHiddenCount: number;
	isCompleted: boolean;
	lastHeartbeatAt: string | null;
	completedAt: string | null;
	engine_version: string;
}

class AcademyCeSeatTimeService {
	/**
	 * Fetch a learner's verified seat-time status for a specific CE course.
	 *
	 * Purpose: Hydrate the Verified CE Seat-Time Tracker UI and stamp CE ledger entries.
	 * Inputs: userId, trackSlug, courseId.
	 * Outputs: SeatTimeStatusPayload.
	 * Edge cases: Gracefully returns zeroed status if no session exists or DB is offline.
	 */
	async getSeatTimeStatus(
		userId: string,
		trackSlug: string,
		courseId: string,
	): Promise<SeatTimeStatusPayload> {
		const normCourse = courseId.trim().toLowerCase();
		const normTrack = trackSlug.trim().toLowerCase();
		const requiredMinutes = resolveRequiredMinutes(normTrack);

		try {
			await ensureSeatTimeTable();
			const [row] = await db
				.select()
				.from(academyCeSeatTimeSessions)
				.where(
					and(
						eq(academyCeSeatTimeSessions.userId, userId),
						eq(academyCeSeatTimeSessions.courseId, normCourse),
					),
				)
				.limit(1);

			if (!row) {
				return {
					trackSlug: normTrack,
					courseId: normCourse,
					requiredMinutes,
					verifiedMinutes: 0,
					seatTimePct: 0,
					heartbeatCount: 0,
					attentionChecksPassed: 0,
					tabHiddenCount: 0,
					isCompleted: false,
					lastHeartbeatAt: null,
					completedAt: null,
					engine_version: ACADEMY_CE_ENGINE_VERSION,
				};
			}

			const reqMin = Math.max(1, row.requiredMinutes);
			return {
				trackSlug: row.trackSlug,
				courseId: row.courseId,
				requiredMinutes: reqMin,
				verifiedMinutes: row.verifiedMinutes,
				seatTimePct: Math.min(100, Math.round((row.verifiedMinutes / reqMin) * 100)),
				heartbeatCount: row.heartbeatCount,
				attentionChecksPassed: row.attentionChecksPassed,
				tabHiddenCount: row.tabHiddenCount,
				isCompleted: Boolean(row.completedAt) || row.verifiedMinutes >= reqMin,
				lastHeartbeatAt: row.lastHeartbeatAt ? row.lastHeartbeatAt.toISOString() : null,
				completedAt: row.completedAt ? row.completedAt.toISOString() : null,
				engine_version: ACADEMY_CE_ENGINE_VERSION,
			};
		} catch {
			return {
				trackSlug: normTrack,
				courseId: normCourse,
				requiredMinutes,
				verifiedMinutes: 0,
				seatTimePct: 0,
				heartbeatCount: 0,
				attentionChecksPassed: 0,
				tabHiddenCount: 0,
				isCompleted: false,
				lastHeartbeatAt: null,
				completedAt: null,
				engine_version: ACADEMY_CE_ENGINE_VERSION,
			};
		}
	}

	/**
	 * Record an anti-skipping verified CE seat-time heartbeat for an authenticated learner.
	 *
	 * Purpose: Enforce tab visibility and >=45s interval before crediting +1 verified study minute.
	 * Inputs: userId, params ({ trackSlug, courseId, tabVisible, attentionChallengePassed }).
	 * Outputs: Persisted status + deterministic evaluation metadata.
	 * Edge cases: Hidden tabs increment tabHiddenCount without crediting minutes; rapid replays return retryAfterSec.
	 */
	async recordVerifiedHeartbeat(
		userId: string,
		params: {
			trackSlug: string;
			courseId: string;
			tabVisible: boolean;
			attentionChallengePassed?: boolean;
		},
	) {
		const start = Date.now();
		await ensureSeatTimeTable();
		const normTrack = params.trackSlug.trim().toLowerCase();
		const normCourse = params.courseId.trim().toLowerCase();
		const requiredMinutes = resolveRequiredMinutes(normTrack);
		const now = new Date();
		const nowIso = now.toISOString();

		const [existing] = await db
			.select()
			.from(academyCeSeatTimeSessions)
			.where(
				and(
					eq(academyCeSeatTimeSessions.userId, userId),
					eq(academyCeSeatTimeSessions.courseId, normCourse),
				),
			)
			.limit(1);

		const evaluation = evaluateSeatTimeHeartbeat({
			previousVerifiedMinutes: existing?.verifiedMinutes ?? 0,
			requiredMinutes: existing?.requiredMinutes ?? requiredMinutes,
			lastHeartbeatAtIso: existing?.lastHeartbeatAt?.toISOString() ?? null,
			currentTimestampIso: nowIso,
			tabVisible: params.tabVisible,
			attentionChallengePassed: params.attentionChallengePassed,
		});

		const nextHeartbeatCount = (existing?.heartbeatCount ?? 0) + 1;
		const nextAttentionPassed =
			(existing?.attentionChecksPassed ?? 0) + (params.attentionChallengePassed ? 1 : 0);
		const nextTabHiddenCount = (existing?.tabHiddenCount ?? 0) + (params.tabVisible ? 0 : 1);
		const nextCompletedAt =
			existing?.completedAt ?? (evaluation.isCompleted ? now : null);
		const nextLastHeartbeatAt = evaluation.accepted
			? now
			: existing?.lastHeartbeatAt ?? null;

		await db
			.insert(academyCeSeatTimeSessions)
			.values({
				userId,
				trackSlug: normTrack,
				courseId: normCourse,
				requiredMinutes,
				verifiedMinutes: evaluation.newVerifiedMinutes,
				heartbeatCount: nextHeartbeatCount,
				attentionChecksPassed: nextAttentionPassed,
				tabHiddenCount: nextTabHiddenCount,
				lastHeartbeatAt: nextLastHeartbeatAt,
				completedAt: nextCompletedAt,
				updatedAt: now,
				source: "api",
			})
			.onConflictDoUpdate({
				target: [academyCeSeatTimeSessions.userId, academyCeSeatTimeSessions.courseId],
				set: {
					verifiedMinutes: evaluation.newVerifiedMinutes,
					heartbeatCount: nextHeartbeatCount,
					attentionChecksPassed: nextAttentionPassed,
					tabHiddenCount: nextTabHiddenCount,
					lastHeartbeatAt: nextLastHeartbeatAt,
					completedAt: nextCompletedAt,
					updatedAt: now,
					source: "api",
				},
			});

		logger.info("ACADEMY_CE_HEARTBEAT", {
			event: "ACADEMY_CE_HEARTBEAT",
			user_id: userId,
			course_id: normCourse,
			accepted: evaluation.accepted,
			reason: evaluation.reason,
			verified_minutes: evaluation.newVerifiedMinutes,
			latency_ms: Date.now() - start,
			status: evaluation.accepted ? "ok" : "rejected",
		});

		return {
			accepted: evaluation.accepted,
			reason: evaluation.reason,
			retryAfterSec: evaluation.retryAfterSec,
			status: {
				trackSlug: normTrack,
				courseId: normCourse,
				requiredMinutes: evaluation.requiredMinutes,
				verifiedMinutes: evaluation.newVerifiedMinutes,
				seatTimePct: evaluation.seatTimePct,
				heartbeatCount: nextHeartbeatCount,
				attentionChecksPassed: nextAttentionPassed,
				tabHiddenCount: nextTabHiddenCount,
				isCompleted: evaluation.isCompleted,
				lastHeartbeatAt: nextLastHeartbeatAt ? nextLastHeartbeatAt.toISOString() : null,
				completedAt: nextCompletedAt ? nextCompletedAt.toISOString() : null,
				engine_version: ACADEMY_CE_ENGINE_VERSION,
			},
			evaluation,
		};
	}
}

export const academyCeSeatTimeService = new AcademyCeSeatTimeService();
