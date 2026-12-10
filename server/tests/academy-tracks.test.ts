import { describe, it, expect } from "vitest";
import {
	ACADEMY_TRACKS,
	academyTracksService,
	GLOBAL_ACADEMY_TRADEMARK_NOTICE,
} from "../services/academy-tracks-service";
import {
	ACADEMY_CALCULATOR_VERSION,
	calculateBondDuration,
	calculateParametricVar,
	calculatePortfolioRatios,
	calculateTvm,
} from "../core/academy-financial-calculator";
import { ACADEMY_GLOBAL_QUESTION_BANK } from "../data/academy-global-question-bank";
import { IRDAI_IC38_BQP_QUESTION_BANK } from "../data/irdai-ic38-bqp-question-bank";
import {
	getCourseNegativeMarking,
	getCourseQuestionPool,
} from "../services/nism-mock-engine-service";
import {
	DEFAULT_NISM_COUPONS,
	DEFAULT_NISM_PASS_PLANS,
} from "../services/nism-monetization-service";
import { nismCheatSheetService } from "../services/nism-cheatsheet-service";

describe("FintekPro Academy Multi-Track Portal (Stage 1 + Stage 2: CFP® & FRM® Live)", () => {
	it("exposes all 5 certification tracks with topic weights summing strictly to 100%", () => {
		expect(ACADEMY_TRACKS.length).toBe(5);
		const slugs = ACADEMY_TRACKS.map((t) => t.slug);
		expect(slugs).toEqual(["nism", "irdai", "cfp", "frm", "cfa"]);

		for (const track of ACADEMY_TRACKS) {
			const weightSum = track.syllabusModules.reduce((acc, m) => acc + m.weightPct, 0);
			expect(weightSum).toBe(100);
			expect(track.trademarkDisclaimer.length).toBeGreaterThan(20);
		}

		// Stage 2: CFP® India & FRM® Part 1 are now LIVE; CFA® L1 remains waitlist with preview
		const statusMap = Object.fromEntries(ACADEMY_TRACKS.map((t) => [t.slug, t.status]));
		expect(statusMap).toEqual({
			nism: "live",
			irdai: "live",
			cfp: "live",
			frm: "live",
			cfa: "waitlist",
		});
	});

	it("includes mandatory CFA Institute, GARP (FRM) and FPSB (CFP) nominative trademark attributions", () => {
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("CFA Institute");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Global Association of Risk Professionals");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Financial Planning Standards Board");
	});

	it("returns paginated track catalog and resolves CFP/FRM/CFA detail blueprints with original LOS questions & cheat sheets", async () => {
		const catalog = await academyTracksService.listTracks({ page: 1, limit: 10 });
		expect(catalog.total).toBe(5);
		expect(catalog.items.length).toBe(5);

		const cfp = await academyTracksService.getTrackBySlug("cfp");
		expect(cfp).not.toBeNull();
		expect(cfp?.status).toBe("live");
		expect(cfp?.sampleQuestions.length).toBe(6);
		expect(cfp?.totalMcqsAvailable).toBeGreaterThanOrEqual(40);
		expect(cfp?.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(4);

		const frm = await academyTracksService.getTrackBySlug("frm");
		expect(frm).not.toBeNull();
		expect(frm?.status).toBe("live");
		expect(frm?.syllabusModules.length).toBe(4);
		expect(frm?.sampleQuestions.length).toBe(6);
		expect(frm?.totalMcqsAvailable).toBeGreaterThanOrEqual(150);

		const cfa = await academyTracksService.getTrackBySlug("cfa");
		expect(cfa).not.toBeNull();
		expect(cfa?.status).toBe("waitlist");
		expect(cfa?.syllabusModules.length).toBe(10);
		expect(cfa?.sampleQuestions.length).toBe(6);
	});

	it("provides zero-negative-marking pools, global Pro passes, EARLYBIRD25 coupon & watermarked cheat sheets", () => {
		expect(ACADEMY_GLOBAL_QUESTION_BANK.length).toBe(58);
		expect(getCourseNegativeMarking("cfp-india")).toBe(0);
		expect(getCourseNegativeMarking("frm-part1")).toBe(0);
		expect(getCourseNegativeMarking("cfa-l1")).toBe(0);

		expect(getCourseQuestionPool("cfp-india").length).toBeGreaterThanOrEqual(40);
		expect(getCourseQuestionPool("frm-part1").length).toBeGreaterThanOrEqual(150);
		expect(getCourseQuestionPool("cfa-l1").length).toBe(10);

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		expect(planCodes).toContain("cfp_india_180d");
		expect(planCodes).toContain("frm_p1_180d");
		expect(planCodes).toContain("academy_global_annual");

		const ebCoupon = DEFAULT_NISM_COUPONS.find((c) => c.code === "EARLYBIRD25");
		expect(ebCoupon?.discountValue).toBe(25);
		expect(ebCoupon?.applicablePlanCodes).toContain("cfp_india_180d");
		expect(ebCoupon?.applicablePlanCodes).toContain("frm_p1_180d");

		const frmSheet = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: "frm-part1",
			candidateName: "Test Quant",
			candidateEmail: "quant@fintekpro.com",
		});
		expect(frmSheet.seriesCode).toBe("FRM® PART 1");
		expect(frmSheet.watermarkText).toContain("qu***@fintekpro.com");
		expect(frmSheet.formulas.length).toBeGreaterThanOrEqual(5);
	});

	it("computes deterministic TVM, Bond Duration/Convexity, Parametric VaR/ES & CAPM with GCR v1.0 explainability", () => {
		const tvm = calculateTvm({
			solveFor: "fv",
			ratePctPerPeriod: 1,
			periods: 180,
			pv: 0,
			pmt: 25000,
			annuityDue: true,
		});
		expect(tvm.engine_version).toBe(ACADEMY_CALCULATOR_VERSION);
		expect(tvm.result.value).toBeGreaterThan(12500000);
		expect(tvm.intermediate_steps.length).toBeGreaterThanOrEqual(2);

		const bond = calculateBondDuration({
			faceValue: 1000,
			couponRatePct: 7.5,
			ytmPct: 7.0,
			yearsToMaturity: 10,
			frequency: 2,
			yieldShockBps: 100,
		});
		expect(bond.result.cleanPrice).toBeGreaterThan(1000);
		expect(bond.result.modifiedDurationYears).toBeLessThan(bond.result.macaulayDurationYears);
		expect(bond.result.estimatedPriceChangePct).toBeLessThan(0);

		const risk = calculateParametricVar({
			portfolioValue: 10_000_000,
			annualVolatilityPct: 19.0494, // ~1.20% daily vol (19.0494 / sqrt(252))
			confidenceLevel: 99,
			horizonDays: 10,
			tradingDaysPerYear: 252,
		});
		expect(risk.result.varAmount).toBeGreaterThan(870_000);
		expect(risk.result.varAmount).toBeLessThan(895_000);
		expect(risk.result.expectedShortfallAmount).toBeGreaterThan(risk.result.varAmount);

		const capm = calculatePortfolioRatios({
			portfolioReturnPct: 15.6,
			riskFreeRatePct: 7.0,
			marketReturnPct: 13.5,
			portfolioStdDevPct: 14.0,
			portfolioBeta: 1.2,
		});
		expect(capm.result.capmExpectedReturnPct).toBeCloseTo(14.8, 3);
		expect(capm.result.jensensAlphaPct).toBeCloseTo(0.8, 3);
		expect(capm.result.sharpeRatio).toBeCloseTo(0.6143, 3);
	});

	it("exposes all 5 IRDAI licensing courses (POSP, IC-38 Life/Health/General, BQP) with IRDAI 2024 banks, Pro passes & cheat sheets", async () => {
		expect(IRDAI_IC38_BQP_QUESTION_BANK.length).toBe(48);

		const irdai = await academyTracksService.getTrackBySlug("irdai");
		expect(irdai).not.toBeNull();
		expect(irdai?.subCourses?.length).toBe(5);
		expect(irdai?.subCourses?.map((c) => c.courseId)).toEqual([
			"irdai-posp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
			"irdai-bqp",
		]);

		for (const cid of [
			"irdai-posp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
			"irdai-bqp",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBeGreaterThanOrEqual(40);
			const sheet = nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: cid,
				candidateName: "Insurance Advisor",
				candidateEmail: "advisor@fintekpro.com",
			});
			expect(sheet.formulas.length).toBeGreaterThanOrEqual(2);
			expect(sheet.statutoryLimits.length).toBeGreaterThanOrEqual(5);
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		expect(planCodes).toContain("irdai_ic38_60d");
		expect(planCodes).toContain("irdai_bundle_all");
		expect(planCodes).toContain("irdai_bqp_90d");
	});
});
