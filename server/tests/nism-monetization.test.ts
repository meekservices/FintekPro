import { describe, it, expect } from "vitest";
import {
	calculateNismOrderPricing,
	calculateNismMockScore,
	NISM_PRICING_ENGINE_VERSION,
} from "../core/nism-pricing-engine";
import {
	nismMonetizationService,
	DEFAULT_NISM_PASS_PLANS,
	isSuperadminRole,
	canManageAcademyGrants,
	resolveComplimentaryAccessPolicy,
	matchesCoursePattern,
	TOP_PARTNER_AUM_THRESHOLD_INR,
} from "../services/nism-monetization-service";
import {
	getCourseNegativeMarking,
	getCourseQuestionPool,
	nismMockEngineService,
} from "../services/nism-mock-engine-service";
import { nismCheatSheetService } from "../services/nism-cheatsheet-service";
import {
	evaluatePartnerFeebackEligibility,
	PARTNER_FEEBACK_AUM_THRESHOLD_INR,
} from "../services/nism-b2b-feeback-service";

describe("NISM Pricing Engine (Deterministic GCR v1.0)", () => {
	const ts = "2026-12-09T17:00:00.000Z";

	it("computes deterministic 18% GST for Core Single-Exam Pass (₹399)", () => {
		const out = calculateNismOrderPricing({
			plan: { code: "nism_core_60d", name: "Core Pass", basePriceInr: 399, gstRatePct: 18 },
			calculationTimestamp: ts,
		});
		expect(out.subtotalInr).toBe(399);
		expect(out.discountInr).toBe(0);
		expect(out.taxableInr).toBe(399);
		expect(out.gstInr).toBe(71.82);
		expect(out.totalInr).toBe(470.82);
		expect(out.engine_version).toBe(NISM_PRICING_ENGINE_VERSION);
		expect(out.calculation_timestamp).toBe(ts);
		expect(out.explainability.steps.length).toBeGreaterThanOrEqual(4);
	});

	it("applies percentage coupon (LAUNCH20) deterministically before GST", () => {
		const out = calculateNismOrderPricing({
			plan: { code: "nism_spec_60d", name: "Specialist Pass", basePriceInr: 599, gstRatePct: 18 },
			coupon: { code: "LAUNCH20", discountType: "percent", discountValue: 20 },
			calculationTimestamp: ts,
		});
		expect(out.subtotalInr).toBe(599);
		expect(out.discountInr).toBe(119.8);
		expect(out.taxableInr).toBe(479.2);
		expect(out.gstInr).toBe(86.26);
		expect(out.totalInr).toBe(565.46);
	});

	it("caps flat coupon discount cleanly at subtotal so total never goes negative", () => {
		const out = calculateNismOrderPricing({
			plan: { code: "nism_core_60d", name: "Core Pass", basePriceInr: 399, gstRatePct: 18 },
			coupon: { code: "MEGA500", discountType: "flat", discountValue: 500 },
			calculationTimestamp: ts,
		});
		expect(out.discountInr).toBe(399);
		expect(out.taxableInr).toBe(0);
		expect(out.gstInr).toBe(0);
		expect(out.totalInr).toBe(0);
	});

	it("computes deterministic CBT negative-marked scores for Series VIII (-0.25) and V-D (-0.10)", () => {
		const viii = calculateNismMockScore({
			correctCount: 70,
			wrongCount: 20,
			skippedCount: 10,
			totalQuestions: 100,
			negativeMarkingPerWrong: 0.25,
			passingPct: 60,
			calculationTimestamp: ts,
		});
		expect(viii.penaltyMarks).toBe(5);
		expect(viii.netMarks).toBe(65);
		expect(viii.percentage).toBe(65);
		expect(viii.passed).toBe(true);

		const vd = calculateNismMockScore({
			correctCount: 60,
			wrongCount: 10,
			skippedCount: 30,
			totalQuestions: 100,
			negativeMarkingPerWrong: 0.1,
			passingPct: 60,
			calculationTimestamp: ts,
		});
		expect(vd.penaltyMarks).toBe(1);
		expect(vd.netMarks).toBe(59);
		expect(vd.passed).toBe(false);
	});
});

describe("NISM Monetization Catalog, Coupons & Mock Gating", () => {
	it("returns all 7 default pass plans with deterministic GST previews", async () => {
		const res = await nismMonetizationService.listPlans({ page: 1, limit: 20 });
		expect(res.total).toBeGreaterThanOrEqual(DEFAULT_NISM_PASS_PLANS.length);
		expect(res.items.length).toBeGreaterThanOrEqual(7);
		const vdSpec = res.items.find((p) => p.code === "nism_spec_60d");
		expect(vdSpec).toBeDefined();
		expect(vdSpec?.courseIds).toContain("nism-vd");
		expect(vdSpec?.pricingPreview.totalInr).toBe(706.82);
	});

	it("enforces partner-only restriction on PARTNER50 and plan restrictions on BUY2GET1", async () => {
		const nonPartner = await nismMonetizationService.validateCoupon({
			couponCode: "PARTNER50",
			planCode: "nism_spec_60d",
			isActivePartner: false,
		});
		expect(nonPartner.valid).toBe(false);

		const partner = await nismMonetizationService.validateCoupon({
			couponCode: "PARTNER50",
			planCode: "nism_spec_60d",
			isActivePartner: true,
		});
		expect(partner.valid).toBe(true);
		expect(partner.pricing?.discountInr).toBe(299.5);

		const buy2Invalid = await nismMonetizationService.validateCoupon({
			couponCode: "BUY2GET1",
			planCode: "nism_core_60d",
			isActivePartner: false,
		});
		expect(buy2Invalid.valid).toBe(false);

		const buy2Valid = await nismMonetizationService.validateCoupon({
			couponCode: "BUY2GET1",
			planCode: "nism_bundle_ria",
			isActivePartner: false,
		});
		expect(buy2Valid.valid).toBe(true);
		expect(buy2Valid.pricing?.discountInr).toBe(250);
	});

	it("composes Series XIII question bank from VIII + IV + I at zero cost and assigns authentic negative marks", () => {
		expect(getCourseNegativeMarking("nism-va")).toBe(0);
		expect(getCourseNegativeMarking("nism-vd")).toBe(0.1);
		expect(getCourseNegativeMarking("nism-viii")).toBe(0.25);

		const xiiiPool = getCourseQuestionPool("nism-xiii");
		expect(xiiiPool.length).toBeGreaterThanOrEqual(250);
	});

	it("gates wrong_only and chapters > 2 for free users while allowing free demo & practice", async () => {
		const testUser = "free-candidate-unit-test";
		const wrongOnly = await nismMockEngineService.generateMockPaper({
			userId: testUser,
			courseId: "nism-vd",
			mode: "wrong_only",
		});
		expect(wrongOnly.requiresUpgrade).toBe(true);
		expect(wrongOnly.questions.length).toBe(0);

		const lockedChapter = await nismMockEngineService.generateMockPaper({
			userId: testUser,
			courseId: "nism-vd",
			mode: "practice",
			chapter: 5,
		});
		expect(lockedChapter.requiresUpgrade).toBe(true);

		const freeDemo = await nismMockEngineService.generateMockPaper({
			userId: testUser,
			courseId: "nism-vd",
			mode: "demo",
		});
		expect(freeDemo.requiresUpgrade).toBe(false);
		expect(freeDemo.questions.length).toBe(25);
		expect(freeDemo.questions[0].correctIndex).toBeUndefined();

		const freePractice = await nismMockEngineService.generateMockPaper({
			userId: testUser,
			courseId: "nism-vd",
			mode: "practice",
			chapter: 1,
		});
		expect(freePractice.requiresUpgrade).toBe(false);
		expect(freePractice.questions.length).toBeGreaterThan(0);
		expect(freePractice.questions[0].explanation).toBeTruthy();
	});

	it("merges 2026 expanded MCQ banks across AIF, PMS, Currency, IA L1/L2, RA & V-D", () => {
		expect(getCourseQuestionPool("nism-xixa").length).toBeGreaterThanOrEqual(35);
		expect(getCourseQuestionPool("nism-xixb").length).toBeGreaterThanOrEqual(35);
		expect(getCourseQuestionPool("nism-xxia").length).toBeGreaterThanOrEqual(75);
		expect(getCourseQuestionPool("nism-i").length).toBeGreaterThanOrEqual(30);
		expect(getCourseQuestionPool("nism-xb").length).toBeGreaterThanOrEqual(45);
		expect(getCourseQuestionPool("nism-xiii").length).toBeGreaterThanOrEqual(290);
	});

	it("generates masked watermarked 1-page cheat sheets and public SEO landing payloads", () => {
		const sheet = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: "nism-xxia",
			candidateName: "Ananya Sharma",
			candidateEmail: "ananya.sharma@example.com",
		});
		expect(sheet.seriesCode).toBe("NISM-SERIES-XXI-A");
		expect(sheet.formulas.length).toBeGreaterThanOrEqual(3);
		expect(sheet.watermarkText).toContain("an***@example.com");
		expect(sheet.watermarkText).not.toContain("ananya.sharma@example.com");

		const publicCourses = nismCheatSheetService.listPublicLandingCourses();
		expect(publicCourses.length).toBeGreaterThanOrEqual(8);

		const vdLanding = nismCheatSheetService.getPublicLandingBySlug("series-vd-sif");
		expect(vdLanding).not.toBeNull();
		expect(vdLanding?.sampleQuestions.length).toBe(5);
		expect(vdLanding?.totalMcqsAvailable).toBeGreaterThanOrEqual(300);
	});

	it("deterministically evaluates 100% Partner Fee-Back ₹5L AUM & DigiLocker milestone", () => {
		const pending = evaluatePartnerFeebackEligibility({
			baseFeePaidInr: 599,
			verifiedAumInr: 200000,
			digilockerVerified: true,
		});
		expect(pending.status).toBe("pending_aum");
		expect(pending.aumShortfallInr).toBe(PARTNER_FEEBACK_AUM_THRESHOLD_INR - 200000);

		const unverified = evaluatePartnerFeebackEligibility({
			baseFeePaidInr: 599,
			verifiedAumInr: 650000,
			digilockerVerified: false,
		});
		expect(unverified.status).toBe("pending_aum");

		const approved = evaluatePartnerFeebackEligibility({
			baseFeePaidInr: 599,
			verifiedAumInr: 500000,
			digilockerVerified: true,
		});
		expect(approved.status).toBe("approved");
		expect(approved.creditAmountInr).toBe(599);
		expect(approved.aumShortfallInr).toBe(0);
	});

	it("grants complimentary free Pro All-Access across all Academy courses & mock modes for superadmin users", async () => {
		expect(isSuperadminRole({ role: "superadmin" })).toBe(true);
		expect(isSuperadminRole({ roles: ["partner", "SUPERADMIN"] })).toBe(true);
		expect(isSuperadminRole({ role: "super_admin" })).toBe(true);
		expect(isSuperadminRole({ role: "admin", roles: ["partner"] })).toBe(false);
		expect(isSuperadminRole(undefined)).toBe(false);

		const superAccess = await nismMonetizationService.checkCourseAccess(
			"superadmin-test-user",
			"frm-part1",
			{ isSuperadmin: true },
		);
		expect(superAccess.hasProAccess).toBe(true);
		expect(superAccess.tier).toBe("pro");
		expect(superAccess.isSuperadminComplimentary).toBe(true);
		expect(superAccess.planCode).toBe("superadmin_complimentary");
		expect(superAccess.unlockedFeatures.fullTimedCbtMocks).toBe(true);
		expect(superAccess.unlockedFeatures.wrongOnlyDrill).toBe(true);
		expect(superAccess.unlockedFeatures.chapterWeaknessHeatmap).toBe(true);
		expect(superAccess.unlockedFeatures.formulaCheatSheet).toBe(true);

		const superChapter5 = await nismMockEngineService.generateMockPaper({
			userId: "superadmin-test-user",
			courseId: "nism-vd",
			mode: "practice",
			chapter: 5,
			isSuperadmin: true,
		});
		expect(superChapter5.requiresUpgrade).toBe(false);
		expect(superChapter5.tier).toBe("pro");

		const superWrongOnly = await nismMockEngineService.generateMockPaper({
			userId: "superadmin-test-user",
			courseId: "frm-part1",
			mode: "wrong_only",
			isSuperadmin: true,
		});
		expect(superWrongOnly.requiresUpgrade).toBe(false);
		expect(superWrongOnly.tier).toBe("pro");
	});

	it("resolves all 4 complimentary access tiers cleanly (Internal Staff, CA/Legal Partner, Top Partner ₹25L+ AUM & Admin Grant RBAC)", async () => {
		// 1. Internal Staff (admin, compliance_officer, master_agent) -> Full All-Access "*"
		const adminPolicy = resolveComplimentaryAccessPolicy({ role: "admin" });
		expect(adminPolicy.eligible).toBe(true);
		expect(adminPolicy.tier).toBe("internal_staff");
		expect(adminPolicy.grantsAllAccess).toBe(true);
		expect(canManageAcademyGrants({ role: "admin" })).toBe(true);
		expect(canManageAcademyGrants({ role: "compliance_officer" })).toBe(false);

		const complianceAccess = await nismMonetizationService.checkCourseAccess(
			"compliance-user-1",
			"cfp-india",
			{ user: { role: "compliance_officer" } },
		);
		expect(complianceAccess.hasProAccess).toBe(true);
		expect(complianceAccess.complimentaryTier).toBe("internal_staff");

		// 2. CA / CS / Advocate -> Free Wealth & Advisory NISM (X-A, X-B, XXI, XIX, V-D), FRM remains paid
		const caPolicy = resolveComplimentaryAccessPolicy({ role: "ca" });
		expect(caPolicy.eligible).toBe(true);
		expect(caPolicy.tier).toBe("ca_partner");
		expect(matchesCoursePattern("nism-xa", caPolicy.coursePatterns)).toBe(true);
		expect(matchesCoursePattern("nism-xixa", caPolicy.coursePatterns)).toBe(true);
		expect(matchesCoursePattern("frm-part1", caPolicy.coursePatterns)).toBe(false);

		const caPmsAccess = await nismMonetizationService.checkCourseAccess(
			"ca-partner-1",
			"nism-xxia",
			{ user: { role: "ca" } },
		);
		expect(caPmsAccess.hasProAccess).toBe(true);
		expect(caPmsAccess.complimentaryTier).toBe("ca_partner");

		const caFrmAccess = await nismMonetizationService.checkCourseAccess(
			"ca-partner-1",
			"frm-part1",
			{ user: { role: "ca" } },
		);
		expect(caFrmAccess.hasProAccess).toBe(false);

		// 3. Top-Producing Partner (≥ ₹25L AUM) -> Free NISM + IRDAI, CFP/FRM remains paid
		const lowAumPartner = resolveComplimentaryAccessPolicy(
			{ role: "partner", verifiedAumInr: TOP_PARTNER_AUM_THRESHOLD_INR - 1 },
		);
		expect(lowAumPartner.eligible).toBe(false);

		const topPartner = resolveComplimentaryAccessPolicy(
			{ role: "partner", verifiedAumInr: TOP_PARTNER_AUM_THRESHOLD_INR },
		);
		expect(topPartner.eligible).toBe(true);
		expect(topPartner.tier).toBe("top_partner_aum");
		expect(matchesCoursePattern("nism-vd", topPartner.coursePatterns)).toBe(true);
		expect(matchesCoursePattern("irdai-ic38-life", topPartner.coursePatterns)).toBe(true);
		expect(matchesCoursePattern("frm-part1", topPartner.coursePatterns)).toBe(false);

		const topPartnerIrdai = await nismMonetizationService.checkCourseAccess(
			"top-partner-1",
			"irdai-bqp",
			{ user: { role: "partner", verifiedAumInr: 3_000_000 } },
		);
		expect(topPartnerIrdai.hasProAccess).toBe(true);
		expect(topPartnerIrdai.complimentaryTier).toBe("top_partner_aum");
	});
});
