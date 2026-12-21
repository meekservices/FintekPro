import { describe, it, expect } from "vitest";
import {
	CLARA_EA_CONFIDENCE_THRESHOLD,
	rankBriefingRecommendations,
	summariseBusinessHealth,
	type BriefingCandidate,
} from "../core/clara-ea-briefing";

const base = (over: Partial<BriefingCandidate>): BriefingCandidate => ({
	id: "x",
	domain: "operations",
	title: "t",
	whyItMatters: "w",
	suggestedStep: "s",
	urgency: "medium",
	confidenceScore: 0.9,
	factorsConsidered: [],
	reviewRoute: "/admin/coo-desk",
	...over,
});

describe("CLARA EA Today — recommendation ranking", () => {
	it("ranks by urgency × confidence", () => {
		const ranked = rankBriefingRecommendations([
			base({ id: "a", urgency: "medium", confidenceScore: 0.9 }), // 1.8
			base({ id: "b", urgency: "high", confidenceScore: 0.8 }), // 2.4
			base({ id: "c", urgency: "low", confidenceScore: 1 }), // 1.0
		]);
		expect(ranked.map((r) => r.id)).toEqual(["b", "a", "c"]);
		expect(ranked[0].rank).toBe(1);
		expect(ranked[0].priorityScore).toBe(2.4);
	});

	it("downgrades low-confidence items and flags them for human verification", () => {
		const [r] = rankBriefingRecommendations([base({ id: "a", urgency: "high", confidenceScore: CLARA_EA_CONFIDENCE_THRESHOLD - 0.1 })]);
		expect(r.effectiveUrgency).toBe("medium");
		expect(r.requiresHumanVerification).toBe(true);
	});

	it("limits to top N, de-duplicates ids and is deterministic", () => {
		const input = Array.from({ length: 8 }, (_, i) => base({ id: `d${i % 6}`, confidenceScore: 0.7 + i * 0.01 }));
		const a = rankBriefingRecommendations(input, 5);
		const b = rankBriefingRecommendations([...input], 5);
		expect(a).toHaveLength(5);
		expect(new Set(a.map((r) => r.id)).size).toBe(5);
		expect(a).toEqual(b);
	});

	it("breaks ties by older createdAt, then id", () => {
		const ranked = rankBriefingRecommendations([
			base({ id: "z", createdAt: "2026-12-19T10:00:00Z" }),
			base({ id: "y", createdAt: "2026-12-18T10:00:00Z" }),
			base({ id: "a", createdAt: "2026-12-19T10:00:00Z" }),
		]);
		expect(ranked.map((r) => r.id)).toEqual(["y", "a", "z"]);
	});

	it("treats non-finite confidence as zero", () => {
		const [r] = rankBriefingRecommendations([base({ id: "n", confidenceScore: Number.NaN })]);
		expect(r.confidenceScore).toBe(0);
		expect(r.requiresHumanVerification).toBe(true);
	});

	it("summarises business health as worst-of", () => {
		expect(summariseBusinessHealth([])).toBe("optimal");
		expect(summariseBusinessHealth(["optimal", "degraded"])).toBe("degraded");
		expect(summariseBusinessHealth(["degraded", "alert", "optimal"])).toBe("alert");
	});
});
