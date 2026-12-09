import { describe, it, expect } from "vitest";
import {
	ACADEMY_TRACKS,
	academyTracksService,
	GLOBAL_ACADEMY_TRADEMARK_NOTICE,
} from "../services/academy-tracks-service";

describe("FintekPro Academy Multi-Track Portal (NISM, IRDAI, CFP, FRM, CFA)", () => {
	it("exposes all 5 certification tracks with topic weights summing strictly to 100%", () => {
		expect(ACADEMY_TRACKS.length).toBe(5);
		const slugs = ACADEMY_TRACKS.map((t) => t.slug);
		expect(slugs).toEqual(["nism", "irdai", "cfp", "frm", "cfa"]);

		for (const track of ACADEMY_TRACKS) {
			const weightSum = track.syllabusModules.reduce((acc, m) => acc + m.weightPct, 0);
			expect(weightSum).toBe(100);
			expect(track.trademarkDisclaimer.length).toBeGreaterThan(20);
		}
	});

	it("includes mandatory CFA Institute, GARP (FRM) and FPSB (CFP) nominative trademark attributions", () => {
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("CFA Institute");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Global Association of Risk Professionals");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Financial Planning Standards Board");
	});

	it("returns paginated track catalog and resolves FRM/CFA detail blueprints with live starter courses", async () => {
		const catalog = await academyTracksService.listTracks({ page: 1, limit: 10 });
		expect(catalog.total).toBe(5);
		expect(catalog.items.length).toBe(5);

		const frm = await academyTracksService.getTrackBySlug("frm");
		expect(frm).not.toBeNull();
		expect(frm?.syllabusModules.length).toBe(4);
		expect(frm?.starterCourses.length).toBeGreaterThanOrEqual(1);

		const cfa = await academyTracksService.getTrackBySlug("cfa");
		expect(cfa).not.toBeNull();
		expect(cfa?.syllabusModules.length).toBe(10);
		expect(cfa?.starterCourses.length).toBeGreaterThanOrEqual(2);
	});
});
