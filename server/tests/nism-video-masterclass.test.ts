import { describe, it, expect } from "vitest";
import { nismCurriculumService } from "../services/nism-curriculum-service";
import { nismLmsService } from "../services/nism-lms-service";

describe("NISM Series V-D Video Masterclasses & Telemetry", () => {
	it("returns full 22-chapter curriculum with Preamble & 172 subchapters for NISM Series V-D (Sept 2026)", () => {
		const curriculum = nismCurriculumService.getCurriculum("nism-vd");
		expect(curriculum).not.toBeNull();
		expect(curriculum?.courseId).toBe("nism-vd");
		expect(curriculum?.totalChapters).toBe(22);
		expect(curriculum?.preamble).toBeDefined();
		expect(curriculum?.preamble?.subchapters?.length).toBe(3);
		expect(curriculum?.masterclassSeries).toBeDefined();
		expect(curriculum?.masterclassSeries?.totalVideos).toBe(22);
		expect(curriculum?.masterclassSeries?.totalSubchapterVideos).toBe(175);
		expect(curriculum?.masterclassSeries?.syllabusEffectiveDate).toContain("September 2026");

		const allChapters = curriculum!.modules.flatMap((m) => m.chapters);
		expect(allChapters.length).toBe(22);

		let totalSubchapters = 0;
		for (const ch of allChapters) {
			expect(ch.video).toBeDefined();
			expect(ch.video?.videoUrl).toMatch(/^https:\/\/www\.youtube\.com\/embed\/[a-zA-Z0-9_-]{11}$/);
			expect(ch.video?.videoUrl).not.toMatch(/\.mp4$/);
			expect(ch.video?.youtubeVideoId).toMatch(/^[a-zA-Z0-9_-]{11}$/);
			expect(ch.video?.title).toBeTruthy();
			expect(ch.video?.durationMinutes).toBeGreaterThan(0);
			expect(ch.video?.keyTimestamps.length).toBeGreaterThan(0);
			expect(ch.video?.isInstitutionalAccredited).toBe(true);
			expect(ch.subchapters?.length).toBeGreaterThan(0);
			for (const sub of ch.subchapters || []) {
				expect(sub.videoUrl).toMatch(/^https:\/\/www\.youtube\.com\/embed\/[a-zA-Z0-9_-]{11}$/);
				expect(sub.youtubeVideoId).toMatch(/^[a-zA-Z0-9_-]{11}$/);
			}
			totalSubchapters += ch.subchapters?.length || 0;
		}
		expect(totalSubchapters).toBe(172);

		const ch22 = allChapters.find((c) => c.chapterNumber === 22);
		expect(ch22).toBeDefined();
		expect(ch22?.title).toContain("Interest Rate Derivatives");
		expect(ch22?.subchapters?.length).toBe(7);
	});

	it("records IEEE xAPI video telemetry events (initialized, played, paused, completed)", async () => {
		const res = await nismLmsService.recordVideoTelemetry({
			agentId: "agent-test-institutional",
			courseId: "nism-vd",
			chapterNumber: 22,
			verb: "played",
			currentTimeSec: 420,
			durationSec: 2700,
			playbackSpeed: 1.25,
		});

		expect(res.success).toBe(true);
	});

	it("updates progress upon completing video masterclass", async () => {
		const res = await nismLmsService.recordVideoTelemetry({
			agentId: "agent-test-institutional",
			courseId: "nism-vd",
			chapterNumber: 22,
			verb: "completed",
			currentTimeSec: 2700,
			durationSec: 2700,
		});

		expect(res.success).toBe(true);
		expect(res.progressUpdated).toBe(true);
	});

	it("returns full 12-chapter curriculum with official NISM study material videos for NISM Series V-A", () => {
		const curriculum = nismCurriculumService.getCurriculum("nism-va");
		expect(curriculum).not.toBeNull();
		expect(curriculum?.courseId).toBe("nism-va");
		expect(curriculum?.totalChapters).toBe(12);
		expect(curriculum?.masterclassSeries).toBeDefined();
		expect(curriculum?.masterclassSeries?.totalVideos).toBe(12);
		expect(curriculum?.masterclassSeries?.officialStudyMaterialUrl).toBe("https://www.nism.ac.in/buy-study-material-3/");

		const allChapters = curriculum!.modules.flatMap((m) => m.chapters);
		expect(allChapters.length).toBe(12);

		for (const ch of allChapters) {
			expect(ch.video).toBeDefined();
			expect(ch.video?.videoUrl).toBeTruthy();
			expect(ch.video?.title).toContain("Official NISM Study Material");
			expect(ch.video?.durationMinutes).toBeGreaterThan(0);
			expect(ch.video?.keyTimestamps.length).toBeGreaterThan(0);
			expect(ch.video?.isInstitutionalAccredited).toBe(true);
		}
	});

	it("returns full 10-chapter curriculum with official NISM study material videos for NISM Series VIII", () => {
		const curriculum = nismCurriculumService.getCurriculum("nism-viii");
		expect(curriculum).not.toBeNull();
		expect(curriculum?.courseId).toBe("nism-viii");
		expect(curriculum?.totalChapters).toBe(10);
		expect(curriculum?.masterclassSeries).toBeDefined();
		expect(curriculum?.masterclassSeries?.totalVideos).toBe(10);

		const allChapters = curriculum!.modules.flatMap((m) => m.chapters);
		expect(allChapters.length).toBe(10);

		for (const ch of allChapters) {
			expect(ch.video).toBeDefined();
			expect(ch.video?.videoUrl).toBeTruthy();
			expect(ch.video?.title).toContain("Official NISM Study Material");
			expect(ch.video?.durationMinutes).toBeGreaterThan(0);
			expect(ch.video?.keyTimestamps.length).toBeGreaterThan(0);
			expect(ch.video?.isInstitutionalAccredited).toBe(true);
		}
	});

	it("returns full 10-chapter curriculum with video metadata for NISM Series IV", () => {
		const curriculum = nismCurriculumService.getCurriculum("nism-iv");
		expect(curriculum).not.toBeNull();
		expect(curriculum?.courseId).toBe("nism-iv");
		expect(curriculum?.totalChapters).toBe(10);
		expect(curriculum?.masterclassSeries).toBeDefined();

		const allChapters = curriculum!.modules.flatMap((m) => m.chapters);
		expect(allChapters.length).toBe(10);
		for (const ch of allChapters) {
			expect(ch.video).toBeDefined();
			expect(ch.video?.videoUrl).toBeTruthy();
			expect(ch.video?.title).toContain("Official NISM Study Material");
			expect(ch.video?.durationMinutes).toBeGreaterThan(0);
			expect(ch.video?.isInstitutionalAccredited).toBe(true);
		}
	});
});
