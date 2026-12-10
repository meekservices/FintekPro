/**
 * FintekPro Academy Pro Mock Engine Service
 * (Practice Mode, Timed CBT Mode, Wrong-Questions-Only Drill & Chapter Weakness Heatmap)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Layered architecture: /api -> /services -> /core -> /data
 * - Drizzle ORM only for all DB persistence
 * - Deterministic scoring via server/core/nism-pricing-engine.ts
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { nismQuestionAttempts } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { DEFAULT_COURSES, type NismPracticeQuestion } from "./nism-lms-service";
import { NISM_PRACTICE_BANK } from "./nism-question-bank";
import { NISM_2026_EXPANDED_BANK } from "../data/nism-2026-expanded-bank";
import { ACADEMY_GLOBAL_QUESTION_BANK } from "../data/academy-global-question-bank";
import { IRDAI_IC38_BQP_QUESTION_BANK } from "../data/irdai-ic38-bqp-question-bank";
import { POSP_QUESTION_BANK } from "./irdai-posp-training-service";
import {
	nismMonetizationService,
	type RoleContextUser,
} from "./nism-monetization-service";
import { calculateNismMockScore } from "../core/nism-pricing-engine";

export type NismMockMode = "demo" | "practice" | "exam" | "wrong_only";

export interface SanitizedMockQuestion {
	id: string;
	courseId: string;
	question: string;
	options: string[];
	topic: string;
	chapter: number;
	chapterTitle?: string;
	/** Included immediately in practice mode only; hidden in timed exam/demo until submit */
	correctIndex?: number;
	explanation?: string;
}

export interface GeneratedMockPaper {
	sessionId: string;
	courseId: string;
	mode: NismMockMode;
	tier: "free" | "pro";
	requiresUpgrade: boolean;
	upgradeMessage?: string;
	durationMinutes: number;
	negativeMarkingPerWrong: number;
	passingPercentage: number;
	totalBankQuestions: number;
	questions: SanitizedMockQuestion[];
	availableChapters: Array<{ chapter: number; title: string; count: number }>;
}

export interface SubmittedAnswerItem {
	questionId: string;
	selectedIndex: number;
	timeSpentSec?: number;
}

export interface ChapterHeatmapEntry {
	chapter: number;
	chapterTitle: string;
	attempts: number;
	correct: number;
	wrong: number;
	accuracyPct: number;
	avgTimeSec: number;
	status: "strong" | "moderate" | "needs_focus";
}

export interface CourseWeaknessHeatmap {
	courseId: string;
	totalAttempts: number;
	uniqueQuestionsAttempted: number;
	unresolvedWrongCount: number;
	overallAccuracyPct: number;
	readinessBand: "Exam-Ready" | "Building Momentum" | "Needs Revision";
	chapters: ChapterHeatmapEntry[];
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Resolve course-specific negative marking per wrong MCQ according to official NISM rules.
 *
 * Purpose: Authentic NISM CBT negative-marking simulation per certification series.
 * Inputs: courseId string.
 * Outputs: Penalty marks deducted per wrong answer (0, 0.10, or 0.25).
 * Edge cases: Unknown course IDs default conservatively to 0.25.
 */
export function getCourseNegativeMarking(courseId: string): number {
	const id = courseId.trim().toLowerCase();
	const course = DEFAULT_COURSES.find((c) => c.id.toLowerCase() === id);
	if (typeof course?.negativeMarking === "number") {
		return course.negativeMarking;
	}
	if (
		id === "nism-va" ||
		id === "nism-vb" ||
		id === "nism-cpe-mf" ||
		id === "cfp-india" ||
		id === "frm-part1" ||
		id === "cfa-l1" ||
		id.startsWith("irdai-")
	) {
		return 0;
	}
	if (id === "nism-vd" || id === "nism-xxia" || id === "nism-xxib") return 0.1;
	return 0.25;
}

/**
 * Retrieve the full question pool for a course, including zero-cost cross-series composition
 * (e.g., Series XIII Common Derivatives inherits VIII + IV + I, Series XXI-B inherits XXI-A).
 *
 * Purpose: Maximize question coverage without duplicating static JSON records.
 * Inputs: courseId string.
 * Outputs: Deduplicated array of NismPracticeQuestion.
 * Edge cases: Returns empty array if course has no mapped questions yet.
 */
function mapPospToPracticeQuestions(
	filterCategories?: string[],
): NismPracticeQuestion[] {
	const catChapterMap: Record<string, number> = {
		General: 1,
		Motor: 2,
		Health: 3,
		Life: 4,
		"Regulations & Conduct": 5,
	};
	return POSP_QUESTION_BANK.filter(
		(q) => !filterCategories || filterCategories.includes(q.category),
	).map((q) => ({
		id: `posp-${q.id}`,
		courseId: "irdai-posp",
		chapter: catChapterMap[q.category] ?? 1,
		chapterTitle: `IRDAI ${q.category}`,
		topic: q.category,
		question: q.question,
		options: q.options,
		correctIndex: q.correctIndex,
		explanation: q.explanation,
	}));
}

export function getCourseQuestionPool(courseId: string): NismPracticeQuestion[] {
	const id = courseId.trim().toLowerCase();
	const combinedBank = [
		...IRDAI_IC38_BQP_QUESTION_BANK,
		...ACADEMY_GLOBAL_QUESTION_BANK,
		...NISM_2026_EXPANDED_BANK,
		...NISM_PRACTICE_BANK,
	];
	const direct = combinedBank.filter(
		(q) => q.courseId.toLowerCase() === id,
	);

	let inherited: NismPracticeQuestion[] = [];
	if (id === "nism-xiii") {
		inherited = combinedBank.filter((q) =>
			["nism-viii", "nism-iv", "nism-i"].includes(q.courseId.toLowerCase()),
		);
	} else if (id === "nism-xxib") {
		inherited = combinedBank.filter(
			(q) => q.courseId.toLowerCase() === "nism-xxia",
		);
	} else if (id === "nism-xixb" || id === "nism-xixc") {
		inherited = combinedBank.filter(
			(q) => q.courseId.toLowerCase() === "nism-xixa",
		);
	} else if (id === "cfp-india") {
		inherited = combinedBank.filter((q) =>
			["nism-xa", "nism-xb"].includes(q.courseId.toLowerCase()),
		);
	} else if (id === "frm-part1") {
		inherited = combinedBank.filter((q) =>
			["nism-viii", "nism-iv", "nism-i"].includes(q.courseId.toLowerCase()),
		);
	} else if (id === "irdai-posp") {
		inherited = mapPospToPracticeQuestions();
	} else if (id === "irdai-ic38-life") {
		inherited = mapPospToPracticeQuestions(["Life", "General", "Regulations & Conduct"]);
	} else if (id === "irdai-ic38-health") {
		inherited = mapPospToPracticeQuestions(["Health", "General", "Regulations & Conduct"]);
	} else if (id === "irdai-ic38-general") {
		inherited = mapPospToPracticeQuestions(["Motor", "General", "Regulations & Conduct"]);
	} else if (id === "irdai-bqp") {
		inherited = [
			...IRDAI_IC38_BQP_QUESTION_BANK.filter((q) => q.courseId !== "irdai-bqp"),
			...mapPospToPracticeQuestions(["General", "Regulations & Conduct"]),
		];
	}

	const seen = new Set<string>();
	const combined: NismPracticeQuestion[] = [];
	for (const q of [...direct, ...inherited]) {
		if (!seen.has(q.id)) {
			seen.add(q.id);
			combined.push(q);
		}
	}
	return combined;
}

class NismMockEngineService {
	/**
	 * Generate a freemium-or-Pro mock paper in demo, practice, exam, or wrong_only mode.
	 *
	 * Purpose: Serve authentic NISM tests while enforcing entitlement gating cleanly.
	 * Inputs: userId, courseId, mode, optional chapter filter, optional questionCount.
	 * Outputs: GeneratedMockPaper with questions (or requiresUpgrade paywall signal).
	 * Edge cases:
	 * - Free users requesting wrong_only, exam beyond demo, or chapter > 2 receive requiresUpgrade=true.
	 * - Deterministic ordering by question id/chapter (no unpredictable duplicates).
	 */
	async generateMockPaper(params: {
		userId: string;
		courseId: string;
		mode: NismMockMode;
		chapter?: number;
		questionCount?: number;
		isSuperadmin?: boolean;
		user?: RoleContextUser;
	}): Promise<GeneratedMockPaper> {
		const start = Date.now();
		const courseId = params.courseId.trim().toLowerCase();
		const access = await nismMonetizationService.checkCourseAccess(
			params.userId,
			courseId,
			{ isSuperadmin: params.isSuperadmin, user: params.user },
		);
		const pool = getCourseQuestionPool(courseId);
		const courseMeta = DEFAULT_COURSES.find(
			(c) => c.id.toLowerCase() === courseId,
		);
		const negativeMarkingPerWrong = getCourseNegativeMarking(courseId);
		const passingPercentage =
			courseId === "irdai-posp" || courseId.startsWith("irdai-ic38-")
				? 35
				: (courseMeta?.passingPercentage ?? 60);

		// Build chapter index
		const chapterMap = new Map<number, { title: string; count: number }>();
		for (const q of pool) {
			const ch = q.chapter ?? 1;
			const cur = chapterMap.get(ch);
			if (cur) {
				cur.count += 1;
			} else {
				chapterMap.set(ch, {
					title: q.chapterTitle || q.topic || `Chapter ${ch}`,
					count: 1,
				});
			}
		}
		const availableChapters = Array.from(chapterMap.entries())
			.sort((a, b) => a[0] - b[0])
			.map(([chapter, info]) => ({ chapter, title: info.title, count: info.count }));

		// Pro gating checks
		if (!access.hasProAccess && params.mode === "wrong_only") {
			return {
				sessionId: "",
				courseId,
				mode: params.mode,
				tier: "free",
				requiresUpgrade: true,
				upgradeMessage:
					"Wrong-Questions-Only Re-attempt is a Pro Pass feature. Upgrade to target your exact weak areas.",
				durationMinutes: 30,
				negativeMarkingPerWrong,
				passingPercentage,
				totalBankQuestions: pool.length,
				questions: [],
				availableChapters,
			};
		}

		if (
			!access.hasProAccess &&
			params.mode === "practice" &&
			typeof params.chapter === "number" &&
			params.chapter > access.freePracticeChapterLimit
		) {
			return {
				sessionId: "",
				courseId,
				mode: params.mode,
				tier: "free",
				requiresUpgrade: true,
				upgradeMessage: `Free Practice Mode unlocks Chapters 1–${access.freePracticeChapterLimit}. Upgrade to Pro Pass to unlock all chapters and full mock tests.`,
				durationMinutes: 30,
				negativeMarkingPerWrong,
				passingPercentage,
				totalBankQuestions: pool.length,
				questions: [],
				availableChapters,
			};
		}

		let selected: NismPracticeQuestion[] = pool;

		if (params.mode === "wrong_only") {
			const wrongIds = await this.getUnresolvedWrongQuestionIds(
				params.userId,
				courseId,
			);
			const wrongSet = new Set(wrongIds);
			selected = pool.filter((q) => wrongSet.has(q.id));
		} else if (typeof params.chapter === "number") {
			selected = pool.filter((q) => (q.chapter ?? 1) === params.chapter);
		} else if (!access.hasProAccess && params.mode === "practice") {
			selected = pool.filter(
				(q) => (q.chapter ?? 1) <= access.freePracticeChapterLimit,
			);
			if (selected.length === 0) selected = pool.slice(0, 25);
		}

		// Determine question limit by mode & tier
		const requestedLimit = params.questionCount ?? (params.mode === "demo" ? 25 : 50);
		const cappedLimit = access.hasProAccess
			? Math.min(150, Math.max(5, requestedLimit))
			: Math.min(25, Math.max(5, requestedLimit));

		const finalQuestions = selected.slice(0, cappedLimit);
		const revealAnswers = params.mode === "practice";
		const sanitized: SanitizedMockQuestion[] = finalQuestions.map((q) => ({
			id: q.id,
			courseId: q.courseId,
			question: q.question,
			options: q.options,
			topic: q.topic,
			chapter: q.chapter ?? 1,
			chapterTitle: q.chapterTitle,
			...(revealAnswers
				? { correctIndex: q.correctIndex, explanation: q.explanation }
				: {}),
		}));

		const sessionId = `MS-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
		const minsPerQuestion =
			courseId === "frm-part1"
				? 2.4
				: courseId === "cfp-india"
					? 1.8
					: courseId === "cfa-l1"
						? 1.5
						: params.mode === "exam"
							? 1.2
							: 1.0;
		const durationMinutes =
			params.mode === "exam"
				? Math.max(30, Math.round(finalQuestions.length * minsPerQuestion))
				: Math.max(20, Math.round(finalQuestions.length * 1.0));

		logger.info("NISM_MOCK_GENERATED", {
			event: "NISM_MOCK_GENERATED",
			user_id: params.userId,
			latency_ms: Date.now() - start,
			status: "ok",
			course_id: courseId,
			mode: params.mode,
			tier: access.tier,
			count: sanitized.length,
		});

		return {
			sessionId,
			courseId,
			mode: params.mode,
			tier: access.tier,
			requiresUpgrade: false,
			durationMinutes,
			negativeMarkingPerWrong,
			passingPercentage,
			totalBankQuestions: pool.length,
			questions: sanitized,
			availableChapters,
		};
	}

	/**
	 * Score a completed mock session deterministically and record per-question attempts via Drizzle.
	 *
	 * Purpose: Provide instant CBT scorecards with explanations and feed Wrong-Only + Heatmap analytics.
	 * Inputs: userId, courseId, sessionId, mode, submitted answers array.
	 * Outputs: Deterministic scorecard + per-question review rationales.
	 * Edge cases: Unknown questionIds are ignored safely; DB write failures degrade gracefully without losing user's scorecard.
	 */
	async submitMockSession(params: {
		userId: string;
		courseId: string;
		sessionId: string;
		mode: NismMockMode;
		answers: SubmittedAnswerItem[];
		totalQuestionsInSession?: number;
	}): Promise<{
		sessionId: string;
		courseId: string;
		mode: NismMockMode;
		score: ReturnType<typeof calculateNismMockScore>;
		review: Array<{
			questionId: string;
			chapter: number;
			selectedIndex: number;
			correctIndex: number;
			isCorrect: boolean;
			explanation: string;
		}>;
	}> {
		const start = Date.now();
		const courseId = params.courseId.trim().toLowerCase();
		const pool = getCourseQuestionPool(courseId);
		const byId = new Map(pool.map((q) => [q.id, q]));
		const courseMeta = DEFAULT_COURSES.find(
			(c) => c.id.toLowerCase() === courseId,
		);

		let correctCount = 0;
		let wrongCount = 0;
		const review: Array<{
			questionId: string;
			chapter: number;
			selectedIndex: number;
			correctIndex: number;
			isCorrect: boolean;
			explanation: string;
		}> = [];

		const rowsToInsert: Array<{
			userId: string;
			courseId: string;
			questionId: string;
			chapter: number;
			chapterTitle: string | null;
			mode: string;
			selectedIndex: number;
			isCorrect: boolean;
			timeSpentSec: number;
			sessionId: string;
			source: "api";
		}> = [];

		for (const ans of params.answers) {
			const q = byId.get(ans.questionId);
			if (!q) continue;
			const isCorrect = ans.selectedIndex === q.correctIndex;
			if (isCorrect) correctCount += 1;
			else wrongCount += 1;

			review.push({
				questionId: q.id,
				chapter: q.chapter ?? 1,
				selectedIndex: ans.selectedIndex,
				correctIndex: q.correctIndex,
				isCorrect,
				explanation: q.explanation,
			});

			rowsToInsert.push({
				userId: params.userId,
				courseId,
				questionId: q.id,
				chapter: q.chapter ?? 1,
				chapterTitle: q.chapterTitle || q.topic || null,
				mode: params.mode,
				selectedIndex: ans.selectedIndex,
				isCorrect,
				timeSpentSec: Math.max(0, Math.floor(ans.timeSpentSec ?? 0)),
				sessionId: params.sessionId,
				source: "api",
			});
		}

		const totalQuestions = Math.max(
			review.length,
			params.totalQuestionsInSession ?? review.length,
		);
		const skippedCount = Math.max(0, totalQuestions - review.length);
		const negativeMarkingPerWrong =
			params.mode === "practice" ? 0 : getCourseNegativeMarking(courseId);

		const score = calculateNismMockScore({
			correctCount,
			wrongCount,
			skippedCount,
			totalQuestions,
			negativeMarkingPerWrong,
			passingPct: courseMeta?.passingPercentage ?? 60,
		});

		if (rowsToInsert.length > 0) {
			try {
				await db.insert(nismQuestionAttempts).values(rowsToInsert);
			} catch (err) {
				logger.warn("NISM_ATTEMPT_LOG_FALLBACK", {
					event: "NISM_ATTEMPT_LOG_FALLBACK",
					user_id: params.userId,
					latency_ms: Date.now() - start,
					status: "degraded",
					reason: err instanceof Error ? err.message : String(err),
				});
			}
		}

		logger.info("NISM_MOCK_SUBMITTED", {
			event: "NISM_MOCK_SUBMITTED",
			user_id: params.userId,
			latency_ms: Date.now() - start,
			status: "ok",
			course_id: courseId,
			mode: params.mode,
			percentage: score.percentage,
			passed: score.passed,
		});

		return {
			sessionId: params.sessionId,
			courseId,
			mode: params.mode,
			score,
			review,
		};
	}

	/**
	 * Identify all question IDs the user answered wrongly and has NOT yet mastered on a later attempt.
	 *
	 * Purpose: Power the Pro Wrong-Questions-Only Re-attempt drill.
	 * Inputs: userId, courseId.
	 * Outputs: Array of unresolved wrong questionIds.
	 * Edge cases: Returns empty array cleanly if user has no unresolved wrong questions or DB unavailable.
	 */
	async getUnresolvedWrongQuestionIds(
		userId: string,
		courseId: string,
	): Promise<string[]> {
		try {
			const attempts = await db
				.select()
				.from(nismQuestionAttempts)
				.where(
					and(
						eq(nismQuestionAttempts.userId, userId),
						eq(nismQuestionAttempts.courseId, courseId.toLowerCase()),
					),
				)
				.orderBy(desc(nismQuestionAttempts.createdAt));

			// Latest attempt per questionId determines mastery
			const latestByQuestion = new Map<string, boolean>();
			for (const row of attempts) {
				if (!latestByQuestion.has(row.questionId)) {
					latestByQuestion.set(row.questionId, row.isCorrect);
				}
			}

			const unresolved: string[] = [];
			for (const [qId, isCorrect] of latestByQuestion.entries()) {
				if (!isCorrect) unresolved.push(qId);
			}
			return unresolved;
		} catch {
			return [];
		}
	}

	/**
	 * Build a deterministic Chapter Weakness Heatmap for a candidate and NISM course.
	 *
	 * Purpose: Pinpoint weak chapters so candidates focus study time before booking the paid NISM CBT exam.
	 * Inputs: userId, courseId.
	 * Outputs: CourseWeaknessHeatmap with chapter accuracy, avg speed, and readiness band.
	 * Edge cases: Returns zero-state heatmap safely if no attempts exist yet.
	 */
	async getChapterWeaknessHeatmap(
		userId: string,
		courseId: string,
	): Promise<CourseWeaknessHeatmap> {
		const normalized = courseId.trim().toLowerCase();
		let attempts: Array<typeof nismQuestionAttempts.$inferSelect> = [];
		try {
			attempts = await db
				.select()
				.from(nismQuestionAttempts)
				.where(
					and(
						eq(nismQuestionAttempts.userId, userId),
						eq(nismQuestionAttempts.courseId, normalized),
					),
				)
				.orderBy(desc(nismQuestionAttempts.createdAt));
		} catch {
			attempts = [];
		}

		const byChapter = new Map<
			number,
			{ title: string; attempts: number; correct: number; wrong: number; totalSec: number }
		>();
		const latestByQuestion = new Map<string, boolean>();

		for (const a of attempts) {
			if (!latestByQuestion.has(a.questionId)) {
				latestByQuestion.set(a.questionId, a.isCorrect);
			}
			const cur = byChapter.get(a.chapter) ?? {
				title: a.chapterTitle || `Chapter ${a.chapter}`,
				attempts: 0,
				correct: 0,
				wrong: 0,
				totalSec: 0,
			};
			cur.attempts += 1;
			if (a.isCorrect) cur.correct += 1;
			else cur.wrong += 1;
			cur.totalSec += a.timeSpentSec || 0;
			byChapter.set(a.chapter, cur);
		}

		const chapters: ChapterHeatmapEntry[] = Array.from(byChapter.entries())
			.sort((a, b) => a[0] - b[0])
			.map(([chapter, stat]) => {
				const accuracyPct =
					stat.attempts > 0
						? Math.round((stat.correct / stat.attempts) * 10000) / 100
						: 0;
				const avgTimeSec =
					stat.attempts > 0 ? Math.round(stat.totalSec / stat.attempts) : 0;
				const status: ChapterHeatmapEntry["status"] =
					accuracyPct >= 75
						? "strong"
						: accuracyPct >= 55
							? "moderate"
							: "needs_focus";
				return {
					chapter,
					chapterTitle: stat.title,
					attempts: stat.attempts,
					correct: stat.correct,
					wrong: stat.wrong,
					accuracyPct,
					avgTimeSec,
					status,
				};
			});

		const totalAttempts = attempts.length;
		const totalCorrect = attempts.filter((a) => a.isCorrect).length;
		const overallAccuracyPct =
			totalAttempts > 0
				? Math.round((totalCorrect / totalAttempts) * 10000) / 100
				: 0;
		const unresolvedWrongCount = Array.from(latestByQuestion.values()).filter(
			(ok) => !ok,
		).length;

		const readinessBand: CourseWeaknessHeatmap["readinessBand"] =
			overallAccuracyPct >= 75 && totalAttempts >= 25
				? "Exam-Ready"
				: overallAccuracyPct >= 55
					? "Building Momentum"
					: "Needs Revision";

		return {
			courseId: normalized,
			totalAttempts,
			uniqueQuestionsAttempted: latestByQuestion.size,
			unresolvedWrongCount,
			overallAccuracyPct,
			readinessBand,
			chapters,
			engine_version: "nism-pricing-v1.0.0",
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const nismMockEngineService = new NismMockEngineService();
