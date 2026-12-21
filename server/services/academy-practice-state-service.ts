/**
 * FintekPro Academy — Cross-Device Practice With Me Persistence Service
 *
 * Syncs Mistake Notebook and Flip Flashcard mastery across mobile & desktop for signed-in learners.
 * Complies with FintekPro GCR v1.0 (Drizzle ORM only, structured logging, zero PII logged).
 */

import { and, eq, sql } from "drizzle-orm";
import { academyLearnerPracticeState } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";

export interface PracticeStatePayload {
	trackSlug: string;
	mistakes: Record<string, unknown>;
	masteredCards: Record<string, boolean>;
	readinessPct: number;
	completedVideos?: Record<string, number[]>;
	updatedAt: string | null;
}

let tableBootstrapped = false;

/**
 * Ensures the academy_learner_practice_state table exists idempotently on first access.
 *
 * Purpose: Prevent cold-start errors prior to migration execution.
 * Inputs: None.
 * Outputs: Promise<void>.
 * Edge cases: No-op once bootstrapped in-process.
 */
async function ensurePracticeStateTable(): Promise<void> {
	if (tableBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_learner_practice_state (
			id SERIAL PRIMARY KEY,
			user_id VARCHAR(128) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			mistakes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
			mastered_cards_json JSONB NOT NULL DEFAULT '{}'::jsonb,
			readiness_pct INTEGER NOT NULL DEFAULT 0,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_practice_user_track
		ON academy_learner_practice_state (user_id, track_slug)
	`);
	tableBootstrapped = true;
}

class AcademyPracticeStateService {
	/**
	 * Fetches a signed-in learner's persisted Mistake Notebook & Flashcards state for a track.
	 *
	 * Purpose: Hydrate cross-device Practice With Me progress on track load.
	 * Inputs: userId string, trackSlug string.
	 * Outputs: PracticeStatePayload.
	 * Edge cases: Returns empty maps when no prior row exists.
	 */
	async getState(userId: string, trackSlug: string): Promise<PracticeStatePayload> {
		const start = Date.now();
		await ensurePracticeStateTable();
		const [row] = await db
			.select()
			.from(academyLearnerPracticeState)
			.where(
				and(
					eq(academyLearnerPracticeState.userId, userId),
					eq(academyLearnerPracticeState.trackSlug, trackSlug),
				),
			)
			.limit(1);

		logger.info("ACADEMY_PRACTICE_STATE_READ", {
			event: "ACADEMY_PRACTICE_STATE_READ",
			user_id: userId,
			track_slug: trackSlug,
			found: Boolean(row),
			latency_ms: Date.now() - start,
			status: "ok",
		});

		const rawMistakes = (row?.mistakesJson as Record<string, unknown>) || {};
		const completedVideos =
			rawMistakes.__completedVideos && typeof rawMistakes.__completedVideos === "object"
				? (rawMistakes.__completedVideos as Record<string, number[]>)
				: undefined;
		const cleanMistakes = { ...rawMistakes };
		delete cleanMistakes.__completedVideos;

		return {
			trackSlug,
			mistakes: cleanMistakes,
			masteredCards: (row?.masteredCardsJson as Record<string, boolean>) || {},
			readinessPct: row?.readinessPct ?? 0,
			completedVideos,
			updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
		};
	}

	/**
	 * Upserts a signed-in learner's Mistake Notebook, Flashcards & Video Chapter state idempotently.
	 *
	 * Purpose: Persist active-recall mastery, wrong-question logs & video progress across sessions and devices.
	 * Inputs: userId, trackSlug, mistakes map, masteredCards map, readinessPct (0-100), optional completedVideos map.
	 * Outputs: PracticeStatePayload.
	 * Edge cases: Clamps readinessPct cleanly to [0, 100].
	 */
	async upsertState(
		userId: string,
		trackSlug: string,
		mistakes: Record<string, unknown>,
		masteredCards: Record<string, boolean>,
		readinessPct: number,
		completedVideos?: Record<string, number[]>,
	): Promise<PracticeStatePayload> {
		const start = Date.now();
		await ensurePracticeStateTable();
		const safeReadiness = Math.min(100, Math.max(0, Math.round(readinessPct || 0)));
		const now = new Date();
		const storedMistakes =
			completedVideos !== undefined
				? { ...mistakes, __completedVideos: completedVideos }
				: mistakes;

		await db
			.insert(academyLearnerPracticeState)
			.values({
				userId,
				trackSlug,
				mistakesJson: storedMistakes,
				masteredCardsJson: masteredCards,
				readinessPct: safeReadiness,
				updatedAt: now,
				source: "api",
			})
			.onConflictDoUpdate({
				target: [academyLearnerPracticeState.userId, academyLearnerPracticeState.trackSlug],
				set: {
					mistakesJson: storedMistakes,
					masteredCardsJson: masteredCards,
					readinessPct: safeReadiness,
					updatedAt: now,
					source: "api",
				},
			});

		logger.info("ACADEMY_PRACTICE_STATE_SAVED", {
			event: "ACADEMY_PRACTICE_STATE_SAVED",
			user_id: userId,
			track_slug: trackSlug,
			readiness_pct: safeReadiness,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			trackSlug,
			mistakes,
			masteredCards,
			readinessPct: safeReadiness,
			completedVideos,
			updatedAt: now.toISOString(),
		};
	}
}

export const academyPracticeStateService = new AcademyPracticeStateService();
