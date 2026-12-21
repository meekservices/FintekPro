/**
 * @file server/core/clara-ea-briefing.ts
 * @description Pure, deterministic ranking logic for the CLARA EA "Today" business briefing.
 *
 * CLARA EA is a Decision Support System (FASP-AI v1.0): it ranks and explains recommended next steps
 * for the Admin; it never executes them. Recommendations below the confidence threshold are
 * downgraded and flagged for human verification.
 *
 * Same input → same output (no randomness, no I/O).
 */

export const CLARA_EA_BRIEFING_ENGINE_VERSION = "clara-ea-today@1.0.0";
export const CLARA_EA_MODEL_VERSION = "Clara-EA Core v3.0";
/** Below this confidence a recommendation is downgraded and marked "verify with a human". */
export const CLARA_EA_CONFIDENCE_THRESHOLD = 0.6;

export type BriefingUrgency = "high" | "medium" | "low";
export type BriefingDomain =
	| "operations"
	| "finance"
	| "business"
	| "compliance"
	| "technology"
	| "investments"
	| "executive"
	| "own_account";

export interface BriefingCandidate {
	id: string;
	domain: BriefingDomain;
	/** Executive desk that owns the recommendation (coo, cfo, …) when applicable. */
	deskRole?: string;
	title: string;
	whyItMatters: string;
	suggestedStep: string;
	urgency: BriefingUrgency;
	confidenceScore: number;
	impact?: string;
	factorsConsidered: string[];
	/** Admin route where the Admin reviews/acts (never auto-executed). */
	reviewRoute: string;
	createdAt?: string;
}

export interface RankedRecommendation extends BriefingCandidate {
	rank: number;
	priorityScore: number;
	/** Effective urgency after confidence downgrade. */
	effectiveUrgency: BriefingUrgency;
	requiresHumanVerification: boolean;
}

const URGENCY_WEIGHT: Record<BriefingUrgency, number> = { high: 3, medium: 2, low: 1 };
const DOWNGRADE: Record<BriefingUrgency, BriefingUrgency> = { high: "medium", medium: "low", low: "low" };

/**
 * Purpose: Ranks candidate recommendations for the Admin's "Today" briefing.
 * Inputs: candidates, limit (default 5).
 * Outputs: Top-N RankedRecommendation[] (rank starts at 1).
 * Formula: priorityScore = urgencyWeight(effectiveUrgency) × clamp(confidence, 0, 1);
 *          effectiveUrgency = urgency, downgraded one level when confidence < threshold.
 * Ordering: priorityScore desc → urgency desc → createdAt asc (older first) → id asc (deterministic).
 * Edge cases: Duplicate ids are de-duplicated (first wins); non-finite confidence → 0.
 */
export function rankBriefingRecommendations(
	candidates: BriefingCandidate[],
	limit = 5,
): RankedRecommendation[] {
	const seen = new Set<string>();
	const scored = candidates
		.filter((c) => {
			if (seen.has(c.id)) return false;
			seen.add(c.id);
			return true;
		})
		.map((c) => {
			const confidence = Number.isFinite(c.confidenceScore)
				? Math.min(1, Math.max(0, c.confidenceScore))
				: 0;
			const lowConfidence = confidence < CLARA_EA_CONFIDENCE_THRESHOLD;
			const effectiveUrgency = lowConfidence ? DOWNGRADE[c.urgency] : c.urgency;
			return {
				...c,
				confidenceScore: confidence,
				effectiveUrgency,
				requiresHumanVerification: lowConfidence,
				priorityScore: Number((URGENCY_WEIGHT[effectiveUrgency] * confidence).toFixed(4)),
			};
		});

	scored.sort((a, b) => {
		if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
		const u = URGENCY_WEIGHT[b.effectiveUrgency] - URGENCY_WEIGHT[a.effectiveUrgency];
		if (u !== 0) return u;
		const ca = a.createdAt ?? "";
		const cb = b.createdAt ?? "";
		if (ca !== cb) return ca < cb ? -1 : 1;
		return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
	});

	return scored.slice(0, Math.max(0, limit)).map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Purpose: Overall business health from per-desk health signals.
 * Inputs: list of "optimal" | "degraded" | "alert".
 * Outputs: worst-of health ("alert" > "degraded" > "optimal"); "optimal" when empty.
 */
export function summariseBusinessHealth(
	healths: Array<"optimal" | "degraded" | "alert">,
): "optimal" | "degraded" | "alert" {
	if (healths.includes("alert")) return "alert";
	if (healths.includes("degraded")) return "degraded";
	return "optimal";
}
