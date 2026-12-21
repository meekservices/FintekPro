import { describe, it, expect } from "vitest";
import {
	ACADEMY_TRACKS,
	academyTracksService,
	GLOBAL_ACADEMY_TRADEMARK_NOTICE,
} from "../services/academy-tracks-service";
import {
	ACADEMY_CALCULATOR_VERSION,
	calculateBondDuration,
	calculateCreditUnderwriting,
	calculateDcfWacc,
	calculateOptionGreeks,
	calculateParametricVar,
	calculatePortfolioRatios,
	calculateTvm,
} from "../core/academy-financial-calculator";
import { ACADEMY_GLOBAL_QUESTION_BANK } from "../data/academy-global-question-bank";
import { ACADEMY_WAVES12_QUESTION_BANK } from "../data/academy-waves12-question-bank";
import { ACADEMY_WAVES34_QUESTION_BANK } from "../data/academy-waves34-question-bank";
import { ACADEMY_WAVE5_QUESTION_BANK } from "../data/academy-wave5-question-bank";
import { ACADEMY_WAVE6_QUESTION_BANK } from "../data/academy-wave6-question-bank";
import { ACADEMY_WAVE7_QUESTION_BANK } from "../data/academy-wave7-question-bank";
import { ACADEMY_WAVE8_QUESTION_BANK } from "../data/academy-wave8-question-bank";
import { ACADEMY_WAVE9_QUESTION_BANK } from "../data/academy-wave9-question-bank";
import { ACADEMY_WAVE10_QUESTION_BANK } from "../data/academy-wave10-question-bank";
import { ACADEMY_WAVE12_QUESTION_BANK } from "../data/academy-wave12-question-bank";
import { ACADEMY_WAVE13_QUESTION_BANK } from "../data/academy-wave13-question-bank";
import { ACADEMY_WAVE14_ICSI_QUESTION_BANK } from "../data/academy-wave14-icsi-question-bank";
import { ACADEMY_WAVE15_ICMAI_QUESTION_BANK } from "../data/academy-wave15-icmai-question-bank";
import { IIBF_PAPERS_QUESTION_BANK } from "../data/iibf-papers-question-bank";
import { academyCertificateService } from "../services/academy-certificate-service";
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

describe("FintekPro Academy Multi-Track Portal (Full 15-Wave Expansion — 75 Tracks)", () => {
	it("exposes all 75 certification, continuing education, practitioner, student, school & engineering tracks with topic weights summing strictly to 100%", () => {
		expect(ACADEMY_TRACKS.length).toBe(75);
		const slugs = ACADEMY_TRACKS.map((t) => t.slug);
		expect(slugs).toEqual([
			"nism",
			"irdai",
			"cfp",
			"frm",
			"cfa",
			"pfrda",
			"iibf",
			"ibbi",
			"caia",
			"wealth",
			"cmt",
			"ncfm",
			"practitioner",
			"campus",
			"iii-fellowship",
			"regulatory-officers",
			"bfsi-compliance",
			"global-accounting",
			"quant-algo",
			"retail-investor",
			"rera-infra",
			"governance-forensic",
			"trade-treasury",
			"climate-carbon",
			"cross-border-gcc",
			"vc-ma-deals",
			"ai-finance-tools",
			"commodities-agri",
			"internal-audit-erm",
			"securitization-credit",
			"step-family-office",
			"singapore-apac-wealth",
			"vda-rwa-compliance",
			"advisor-growth-behavior",
			"microfinance-sfb",
			"municipal-public-finance",
			"gift-leasing",
			"distressed-arc",
			"islamic-finance",
			"sector-valuation-labs",
			"global-mobility-tax",
			"campus-placements",
			"banking-govt-exams",
			"ca-cs-cma-bridge",
			"finance-analytics-tools",
			"fintech-payments-pm",
			"student-money-ipo",
			"cbse-icse-commerce",
			"cuet-ug-commerce",
			"btech-quant-strats",
			"btech-fintech-ml",
			"ce-nism-cpe-renewal",
			"ce-regulatory-circulars-2026",
			"ce-pmla-aml-cscrf",
			"ce-fiduciary-ethics-practice",
			"ce-us-equities-schedule-fa",
			"ce-unlisted-preipo-esop",
			"ce-fixed-income-obpp-desk",
			"ce-las-lamf-credit-desk",
			"reits-invits-smreits",
			"gift-ifsc-fme-fema",
			"ce-new-income-tax-act",
			"ce-portfolio-tax-harvesting",
			"ce-insurance-claims-ombudsman",
			"nism-fund-compliance-aif",
			"icai-indas-bank-audit",
			"ibbi-rv-land-plant",
			"cipm-gips-performance",
			"basel-icaap-ecl-risk",
			"uae-corp-tax-adit",
			"cisa-free-ai-governance",
			"wealthtech-rta-ops",
			"ce-icsi-lodr-rpt-pit",
			"ce-icsi-secretarial-mca-v3",
			"ce-icmai-cost-audit-gst",
		]);

		for (const track of ACADEMY_TRACKS) {
			const weightSum = track.syllabusModules.reduce((acc, m) => acc + m.weightPct, 0);
			expect(weightSum).toBe(100);
			expect(track.trademarkDisclaimer.length).toBeGreaterThan(20);
		}

		const statusMap = Object.fromEntries(ACADEMY_TRACKS.map((t) => [t.slug, t.status]));
		expect(statusMap.nism).toBe("live");
		expect(statusMap.irdai).toBe("live");
		expect(statusMap.pfrda).toBe("live");
		expect(statusMap.iibf).toBe("live");
		expect(statusMap.ibbi).toBe("live");
		expect(statusMap.cfp).toBe("live");
		expect(statusMap.frm).toBe("live");
		expect(statusMap.caia).toBe("live");
		expect(statusMap.wealth).toBe("live");
		expect(statusMap.cmt).toBe("live");
		expect(statusMap.ncfm).toBe("live");
		expect(statusMap.practitioner).toBe("live");
		expect(statusMap.campus).toBe("live");
		expect(statusMap.cfa).toBe("waitlist");
	});

	it("includes mandatory global and Indian statutory trademark attributions", () => {
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("CFA Institute");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Global Association of Risk Professionals");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("Financial Planning Standards Board");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("CAIA Association");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("CMT Association");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("IIBF");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("IBBI");
		expect(GLOBAL_ACADEMY_TRADEMARK_NOTICE).toContain("PFRDA");
	});

	it("returns paginated track catalog and resolves CFP/FRM/CFA detail blueprints with original LOS questions & cheat sheets", async () => {
		const catalog = await academyTracksService.listTracks({ page: 1 });
		expect(catalog.total).toBe(75);
		expect(catalog.items.length).toBe(75);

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

	it("exposes all 7 IRDAI licensing courses (POSP, IC-38 Life/Health/General, IMF/FSE, Corp Agent SP, BQP) with IRDAI 2024 banks, Pro passes & cheat sheets", async () => {
		expect(IRDAI_IC38_BQP_QUESTION_BANK.length).toBe(48);

		const irdai = await academyTracksService.getTrackBySlug("irdai");
		expect(irdai).not.toBeNull();
		expect(irdai?.subCourses?.length).toBe(7);
		expect(irdai?.subCourses?.map((c) => c.courseId)).toEqual([
			"irdai-posp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
			"irdai-imf-fse",
			"irdai-corporate-agent",
			"irdai-bqp",
		]);

		for (const cid of [
			"irdai-posp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
			"irdai-imf-fse",
			"irdai-corporate-agent",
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
			expect(sheet.statutoryLimits.length).toBeGreaterThanOrEqual(2);
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		expect(planCodes).toContain("irdai_ic38_60d");
		expect(planCodes).toContain("irdai_bundle_all");
		expect(planCodes).toContain("irdai_bqp_90d");
	});

	it("validates Waves 1–4 expansion tracks, sub-courses, original MCQ pools, cheat sheets & pricing plans", async () => {
		expect(ACADEMY_WAVES12_QUESTION_BANK.length).toBeGreaterThanOrEqual(95);
		expect(ACADEMY_WAVES34_QUESTION_BANK.length).toBeGreaterThanOrEqual(90);

		for (const slug of ["pfrda", "iibf", "ibbi", "caia", "wealth", "cmt", "ncfm", "practitioner", "campus"]) {
			const detail = await academyTracksService.getTrackBySlug(slug);
			expect(detail, `Track ${slug} should resolve`).not.toBeNull();
			expect(detail!.sampleQuestions.length).toBeGreaterThanOrEqual(6);
			expect(detail!.totalMcqsAvailable).toBeGreaterThanOrEqual(6);
			expect(detail!.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(2);
		}

		// Negative marking accuracy
		expect(getCourseNegativeMarking("iibf-jaiib")).toBe(0);
		expect(getCourseNegativeMarking("pfrda-pop-sp")).toBe(0);
		expect(getCourseNegativeMarking("caia-l1")).toBe(0);
		expect(getCourseNegativeMarking("frm-part2")).toBe(0);
		expect(getCourseNegativeMarking("prac-ria-compliance")).toBe(0);
		expect(getCourseNegativeMarking("ibbi-rv-sfa")).toBe(0.25);
		expect(getCourseNegativeMarking("ncfm-derivatives")).toBe(0.25);
		expect(getCourseNegativeMarking("nism-xx")).toBe(0.25);

		// New pricing plans seeded
		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"pfrda_pop_60d",
			"iibf_jaiib_180d",
			"iibf_caiib_180d",
			"iibf_bundle_all",
			"ibbi_valuer_180d",
			"caia_l1_180d",
			"frm_p2_180d",
			"frm_combo_365d",
			"cwm_india_180d",
			"cmt_l1_180d",
			"ncfm_bundle_90d",
			"prac_all_access_365d",
			"campus_b2b_50seats",
			"academy_all_access_annual",
		]) {
			expect(planCodes).toContain(code);
		}
	});

	it("computes deterministic Credit Underwriting, WACC/DCF & Black-Scholes Option Greeks with GCR v1.0 explainability", () => {
		const credit = calculateCreditUnderwriting({
			loanAmount: 5_000_000,
			annualInterestRatePct: 8.75,
			tenureMonths: 240,
			monthlyNetIncome: 120_000,
			existingMonthlyObligations: 15_000,
			annualNetOperatingIncome: 1_200_000,
			maxFoirPct: 50,
		});
		expect(credit.engine_version).toBe(ACADEMY_CALCULATOR_VERSION);
		expect(credit.result.monthlyEmi).toBeGreaterThan(44_000);
		expect(credit.result.monthlyEmi).toBeLessThan(45_000);
		expect(credit.result.foirPct).toBeCloseTo(49.32, 1);
		expect(credit.result.dscr).toBeGreaterThan(1.6);

		const dcf = calculateDcfWacc({
			riskFreeRatePct: 7.0,
			beta: 1.1,
			equityRiskPremiumPct: 6.0,
			preTaxCostOfDebtPct: 9.0,
			taxRatePct: 25,
			equityWeightPct: 70,
			nextYearFcf: 100,
			explicitGrowthPct: 12,
			explicitYears: 5,
			terminalGrowthPct: 5,
			netDebt: 200,
			sharesOutstanding: 10,
		});
		expect(dcf.result.costOfEquityPct).toBeCloseTo(13.6, 2);
		expect(dcf.result.afterTaxCostOfDebtPct).toBeCloseTo(6.75, 2);
		expect(dcf.result.waccPct).toBeCloseTo(11.545, 2);
		expect(dcf.result.enterpriseValue).toBeGreaterThan(1500);
		expect(dcf.result.intrinsicValuePerShare).toBeGreaterThan(130);

		const callOpt = calculateOptionGreeks({
			spotPrice: 24_000,
			strikePrice: 24_000,
			timeToExpiryYears: 0.25,
			riskFreeRatePct: 6.5,
			volatilityPct: 16,
			optionType: "call",
		});
		expect(callOpt.result.delta).toBeGreaterThan(0.5);
		expect(callOpt.result.delta).toBeLessThan(0.65);
		expect(callOpt.result.optionPrice).toBeGreaterThan(900);
		expect(callOpt.result.thetaPerDay).toBeLessThan(0);
		expect(callOpt.result.vegaPer1PctVol).toBeGreaterThan(0);
	});

	it("validates Wave 5 tracks (SEBI/RBI Officers, III Fellowship, US CMA/CPA/ACCA, CAMS/CSCRF/DPDP, Algo/Actuarial/FinTech, Retail Investor & CAIA/CMT L2)", async () => {
		expect(ACADEMY_WAVE5_QUESTION_BANK.length).toBe(132);

		for (const slug of [
			"iii-fellowship",
			"regulatory-officers",
			"bfsi-compliance",
			"global-accounting",
			"quant-algo",
			"retail-investor",
		]) {
			const detail = await academyTracksService.getTrackBySlug(slug);
			expect(detail, `Wave 5 track ${slug} should resolve`).not.toBeNull();
			expect(detail!.sampleQuestions.length).toBeGreaterThanOrEqual(6);
			expect(detail!.subCourses?.length).toBeGreaterThanOrEqual(3);
			expect(detail!.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(2);
		}

		// Negative marking & ladder upgrades
		expect(getCourseNegativeMarking("sebi-grade-a")).toBe(0.25);
		expect(getCourseNegativeMarking("rbi-grade-b")).toBe(0.25);
		expect(getCourseNegativeMarking("us-cma")).toBe(0);
		expect(getCourseNegativeMarking("cams-aml")).toBe(0);
		expect(getCourseNegativeMarking("iii-fellowship")).toBe(0);
		expect(getCourseNegativeMarking("algo-sebi-2026")).toBe(0);
		expect(getCourseNegativeMarking("caia-l2")).toBe(0);
		expect(getCourseNegativeMarking("cmt-l2")).toBe(0);

		const caia = await academyTracksService.getTrackBySlug("caia");
		expect(caia?.subCourses?.map((s) => s.courseId)).toEqual(["caia-l1", "caia-l2"]);
		const cmt = await academyTracksService.getTrackBySlug("cmt");
		expect(cmt?.subCourses?.map((s) => s.courseId)).toEqual(["cmt-l1", "cmt-l2"]);

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"iii_fellowship_180d",
			"reg_officers_180d",
			"bfsi_compliance_180d",
			"global_accounting_365d",
			"quant_algo_180d",
			"retail_investor_90d",
			"caia_combo_365d",
			"cmt_combo_365d",
		]) {
			expect(planCodes).toContain(code);
		}
	});

	it("validates Wave 6 tracks (RERA/Infra, IICA ID/CFE/FAFD, CDCS/EXIM/CTP, GARP SCR/CCTS, CISI/US EA/FINRA, VC/M&A & GenAI/BI)", async () => {
		expect(ACADEMY_WAVE6_QUESTION_BANK.length).toBe(102);

		for (const slug of [
			"rera-infra",
			"governance-forensic",
			"trade-treasury",
			"climate-carbon",
			"cross-border-gcc",
			"vc-ma-deals",
			"ai-finance-tools",
		]) {
			const detail = await academyTracksService.getTrackBySlug(slug);
			expect(detail, `Wave 6 track ${slug} should resolve`).not.toBeNull();
			expect(detail!.sampleQuestions.length).toBeGreaterThanOrEqual(6);
			expect(detail!.subCourses?.length).toBeGreaterThanOrEqual(2);
			expect(detail!.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(2);
		}

		for (const cid of [
			"iica-independent-director",
			"cfe-fraud-examiner",
			"cdcs-trade-finance",
			"rera-agent-cert",
			"garp-scr",
			"cisi-uk-uae",
			"us-ea-irs",
			"finra-sie-65",
			"startup-vc-captable",
			"genai-python-finance",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBeGreaterThanOrEqual(6);
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"rera_infra_180d",
			"governance_forensic_180d",
			"trade_treasury_180d",
			"climate_carbon_180d",
			"cross_border_gcc_365d",
			"vc_ma_deals_180d",
			"ai_finance_tools_180d",
		]) {
			expect(planCodes).toContain(code);
		}
	});

	it("validates Wave 7 tracks (Commodities/Agri, CIA®/Ops Resilience, Securitization/Credit Rating, STEP®/Family Office, Singapore MAS/VCC, VDA/RWA & Behavioral/Scale ₹100Cr+)", async () => {
		expect(ACADEMY_WAVE7_QUESTION_BANK.length).toBe(72);

		for (const slug of [
			"commodities-agri",
			"internal-audit-erm",
			"securitization-credit",
			"step-family-office",
			"singapore-apac-wealth",
			"vda-rwa-compliance",
			"advisor-growth-behavior",
		]) {
			const detail = await academyTracksService.getTrackBySlug(slug);
			expect(detail, `Wave 7 track ${slug} should resolve`).not.toBeNull();
			expect(detail!.sampleQuestions.length).toBeGreaterThanOrEqual(6);
			expect(detail!.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(2);
		}

		for (const cid of [
			"cia-internal-auditor",
			"bfsi-ops-resilience",
			"step-trust-estate",
			"securitization-colending",
			"credit-rating-analysis",
			"sg-mas-cmfas",
			"commodity-hedging",
			"agri-enwr-finance",
			"vda-rwa-india",
			"behavioral-finance-india",
			"scale-wealth-practice",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBeGreaterThanOrEqual(6);
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"commodities_agri_180d",
			"internal_audit_erm_180d",
			"securitization_credit_180d",
			"step_family_office_365d",
			"singapore_apac_365d",
			"vda_rwa_180d",
			"advisor_growth_180d",
		]) {
			expect(planCodes).toContain(code);
		}
	});

	it("validates Wave 8 tracks (Islamic Finance, GIFT Leasing, ARCs/Distressed, RBI MFI/SFB, Muni Bonds/VGF, Sector Valuation Labs & Expat Mobility)", async () => {
		expect(ACADEMY_WAVE8_QUESTION_BANK.length).toBe(48);

		for (const slug of [
			"microfinance-sfb",
			"municipal-public-finance",
			"gift-leasing",
			"distressed-arc",
			"islamic-finance",
			"sector-valuation-labs",
			"global-mobility-tax",
		]) {
			const detail = await academyTracksService.getTrackBySlug(slug);
			expect(detail, `Wave 8 track ${slug} should resolve`).not.toBeNull();
			expect(detail!.sampleQuestions.length).toBeGreaterThanOrEqual(6);
			expect(detail!.cheatSheetPreview?.formulas.length).toBeGreaterThanOrEqual(2);
		}

		for (const cid of [
			"islamic-finance-ifq",
			"gift-aviation-shipping",
			"arc-distressed-debt",
			"rbi-mfi-sfb",
			"muni-bonds-vgf",
			"saas-fintech-val",
			"pharma-hospital-val",
			"expat-mobility-comp",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBeGreaterThanOrEqual(6);
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"microfinance_sfb_180d",
			"muni_public_fin_180d",
			"gift_leasing_180d",
			"distressed_arc_180d",
			"islamic_finance_180d",
			"sector_valuation_180d",
			"global_mobility_180d",
		]) {
			expect(planCodes).toContain(code);
		}
	});

	it("validates paper-by-paper IIBF JAIIB (4 papers) & CAIIB (4 compulsory + 5 electives), programmatic SEO/sitemap & HMAC verifiable certificates", async () => {
		expect(IIBF_PAPERS_QUESTION_BANK.length).toBe(39);

		const iibf = await academyTracksService.getTrackBySlug("iibf");
		expect(iibf).not.toBeNull();
		const subIds = iibf!.subCourses!.map((s) => s.courseId);
		for (const cid of [
			"iibf-jaiib-ieifs",
			"iibf-jaiib-ppb",
			"iibf-jaiib-afm",
			"iibf-jaiib-rbwm",
			"iibf-caiib-abm",
			"iibf-caiib-bfm",
			"iibf-caiib-abfm",
			"iibf-caiib-brbl",
			"iibf-caiib-risk",
			"iibf-caiib-itdb",
			"iibf-caiib-rural",
			"iibf-caiib-cb",
			"iibf-caiib-hrm",
		]) {
			expect(subIds).toContain(cid);
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBeGreaterThanOrEqual(11);
		}

		const afmSheet = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: "iibf-jaiib-afm",
			candidateName: "Bank Officer",
			candidateEmail: "officer@sbi.co.in",
		});
		expect(afmSheet.seriesCode).toBe("JAIIB P3: AFM");

		const bfmSheet = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: "iibf-caiib-bfm",
			candidateName: "Treasury Officer",
		});
		expect(bfmSheet.seriesCode).toBe("CAIIB P2: BFM");

		// Programmatic SEO & Sitemap XML
		const seo = academyTracksService.getTrackSeoMetadata("iibf");
		expect(seo).not.toBeNull();
		expect(seo!.canonicalUrl).toBe("https://academy.fintekpro.com/tracks/iibf");
		expect(seo!.jsonLd.length).toBe(2);

		const xml = academyTracksService.generateSitemapXml();
		expect(xml).toContain("<urlset");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/iibf");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/islamic-finance");

		// HMAC-signed Verifiable Digital Certificate + LinkedIn Share + Tamper Detection
		const issued = academyCertificateService.issueCertificate({
			candidateName: "Aarav Sharma",
			trackSlug: "iibf",
			courseId: "iibf-caiib-bfm",
			scorePct: 88,
			issuedAt: "2026-12-10",
		});
		expect(issued.valid).toBe(true);
		expect(issued.gradeBand).toBe("Distinction");
		expect(issued.linkedinAddUrl).toContain("https://www.linkedin.com/profile/add?");
		expect(issued.linkedinAddUrl).toContain("organizationName=FintekPro+Academy");

		const verified = academyCertificateService.verifyCertificate(issued.certId);
		expect(verified).not.toBeNull();
		expect(verified!.candidateName).toBe("Aarav Sharma");
		expect(verified!.scorePct).toBe(88);

		// Tampered certificate MUST be rejected
		const tampered = `${issued.certId.slice(0, -1)}X`;
		expect(academyCertificateService.verifyCertificate(tampered)).toBeNull();
	});

	it("validates Wave 9 Student Growth & Placement Pack (6 tracks, 12 courses, 72 MCQs, student plans & cheat sheets)", async () => {
		expect(ACADEMY_WAVE9_QUESTION_BANK.length).toBe(72);

		const studentCatalog = await academyTracksService.listTracks({
			page: 1,
			limit: 20,
			category: "student_careers",
		});
		expect(studentCatalog.total).toBe(10);

		for (const cid of [
			"student-ib-valuation-prep",
			"student-big4-fdd-audit",
			"student-equity-pitch-lab",
			"student-ca-inter-fm-tax",
			"student-cs-cma-corp-law",
			"student-excel-sql-finance",
			"student-python-market-data",
			"student-upi-aa-fintech",
			"student-first-salary-tax",
			"student-ipo-drhp-101",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		// Govt banking exams enforce authentic -0.25 negative marking
		for (const cid of ["govt-sbi-ibps-po", "govt-nabard-lic-aao"]) {
			expect(getCourseNegativeMarking(cid)).toBe(0.25);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		// Dedicated + canonical sibling cheat sheets
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "student-big4-fdd-audit",
				candidateName: "Ananya Verma",
			}).seriesCode,
		).toBe("IB & VALUATION");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "student-ipo-drhp-101",
				candidateName: "Rohan Mehta",
			}).seriesCode,
		).toBe("MONEY & IPO 101");

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"campus_placements_180d",
			"banking_govt_exams_180d",
			"ca_cs_cma_bridge_180d",
			"finance_analytics_tools_180d",
			"fintech_payments_pm_180d",
			"student_money_ipo_180d",
		]) {
			expect(planCodes).toContain(code);
		}

		const xml = academyTracksService.generateSitemapXml();
		expect(xml).toContain("https://academy.fintekpro.com/tracks/campus-placements");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/student-money-ipo");
	});

	it("validates Wave 10 CBSE/ICSE Commerce, CUET-UG (-0.20 neg) & B.Tech Quant/FinTech Pack (4 tracks, 8 courses, 48 MCQs)", async () => {
		expect(ACADEMY_WAVE10_QUESTION_BANK.length).toBe(48);

		for (const cid of [
			"school-cbse-accountancy-eco",
			"school-cbse-applied-math-fmm",
			"btech-quant-probability",
			"btech-stochastic-lin-alg",
			"btech-fintech-systems",
			"btech-ml-credit-rag",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		// Authentic NTA CUET-UG +5/-1 (-0.20) negative marking
		for (const cid of ["cuet-ug-accountancy-bst", "cuet-ug-economics"]) {
			expect(getCourseNegativeMarking(cid)).toBe(0.2);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "school-cbse-applied-math-fmm",
				candidateName: "Diya Nair",
			}).seriesCode,
		).toBe("CBSE / ICSE 11–12");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "cuet-ug-economics",
				candidateName: "Kabir Malhotra",
			}).seriesCode,
		).toBe("CUET-UG COMMERCE");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "btech-stochastic-lin-alg",
				candidateName: "Siddharth Rao",
			}).seriesCode,
		).toBe("B.TECH QUANT");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "btech-ml-credit-rag",
				candidateName: "Meera Iyer",
			}).seriesCode,
		).toBe("FINTECH & ML ENG");

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"cbse_icse_commerce_180d",
			"cuet_ug_commerce_180d",
			"btech_quant_strats_180d",
			"btech_fintech_ml_180d",
		]) {
			expect(planCodes).toContain(code);
		}

		const xml = academyTracksService.generateSitemapXml();
		expect(xml).toContain("https://academy.fintekpro.com/tracks/cbse-icse-commerce");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/cuet-ug-commerce");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/btech-quant-strats");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/btech-fintech-ml");
	});

	it("validates Wave 11 Continuing Education (CE/CPE) tracks, 24 MCQs, NISM CPE refreshers, cheat sheets & annual CE plans", async () => {
		const ceCatalog = await academyTracksService.listTracks({
			page: 1,
			limit: 20,
			category: "continuing_education",
		});
		expect(ceCatalog.total).toBe(14);

		for (const cid of [
			"ce-nism-cpe-multi",
			"ce-regulatory-circulars-2026",
			"ce-pmla-aml-cscrf",
			"ce-fiduciary-ethics-practice",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		for (const cpeId of ["nism-cpe-ia", "nism-cpe-ra", "nism-cpe-ed", "nism-cpe-pms", "nism-cpe-aif"]) {
			expect(getCourseNegativeMarking(cpeId)).toBe(0);
			expect(getCourseQuestionPool(cpeId).length).toBeGreaterThanOrEqual(6);
			expect(
				nismCheatSheetService.getWatermarkedCheatSheet({
					courseId: cpeId,
					candidateName: "RIA Renewal",
				}).seriesCode,
			).toBe("NISM CPE RENEWAL");
		}

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		expect(planCodes).toContain("academy_ce_annual_pro");
		expect(planCodes).toContain("academy_ce_b2b_25");

		const xml = academyTracksService.generateSitemapXml();
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-nism-cpe-renewal");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-regulatory-circulars-2026");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-pmla-aml-cscrf");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-fiduciary-ethics-practice");
	});

	it("validates Wave 12 Product-Aligned CE & Institutional Pack (6 tracks, 7 courses, 42 MCQs, cheat sheets & plans)", async () => {
		expect(ACADEMY_WAVE12_QUESTION_BANK.length).toBe(42);

		for (const cid of [
			"ce-us-equities-schedule-fa",
			"ce-unlisted-preipo-esop",
			"ce-fixed-income-obpp-desk",
			"ce-las-lamf-credit-desk",
			"reits-invits-smreits",
			"gift-ifsc-fme-fema",
			"fema-fdi-odi-structuring",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-us-equities-schedule-fa",
				candidateName: "CA Mehta",
			}).seriesCode,
		).toBe("US EQ & SCHED FA");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-unlisted-preipo-esop",
				candidateName: "HNI Desk",
			}).seriesCode,
		).toBe("UNLISTED & ESOP");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-fixed-income-obpp-desk",
				candidateName: "Bond Desk",
			}).seriesCode,
		).toBe("OBPP BONDS CE");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-las-lamf-credit-desk",
				candidateName: "Credit RM",
			}).seriesCode,
		).toBe("LAS / LAMF CE");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "reits-invits-smreits",
				candidateName: "Yield Desk",
			}).seriesCode,
		).toBe("REITs & SM-REITs");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "fema-fdi-odi-structuring",
				candidateName: "GIFT Counsel",
			}).seriesCode,
		).toBe("GIFT FME & FEMA");

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		expect(planCodes).toContain("reits_smreits_180d");
		expect(planCodes).toContain("gift_ifsc_fme_180d");
		expect(planCodes).toContain("academy_ce_annual_pro");

		const xml = academyTracksService.generateSitemapXml();
		for (const slug of [
			"ce-us-equities-schedule-fa",
			"ce-unlisted-preipo-esop",
			"ce-fixed-income-obpp-desk",
			"ce-las-lamf-credit-desk",
			"reits-invits-smreits",
			"gift-ifsc-fme-fema",
		]) {
			expect(xml).toContain(`https://academy.fintekpro.com/tracks/${slug}`);
		}
	});

	it("validates Wave 13 Complete CE, Statutory, Global & WealthTech Pack (11 tracks, 12 courses, 72 MCQs, NISM III-C/XIX-D/E & plans)", async () => {
		expect(ACADEMY_WAVE13_QUESTION_BANK.length).toBe(72);

		// Non-NISM & CE courses enforce 0 negative marking
		for (const cid of [
			"ce-new-income-tax-act",
			"ce-portfolio-tax-harvesting",
			"ce-insurance-claims-ombudsman",
			"icai-indas-bank-audit",
			"ibbi-rv-land-plant",
			"cipm-gips-performance",
			"basel-icaap-ecl-risk",
			"uae-corp-tax-adit",
			"cisa-free-ai-governance",
			"wealthtech-rta-ops",
		]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		// Authentic -0.25 NISM negative marking on Series III-C, XIX-D & XIX-E
		for (const nismId of ["nism-iiic", "nism-xixd", "nism-xixe"]) {
			expect(getCourseNegativeMarking(nismId)).toBe(0.25);
			expect(getCourseQuestionPool(nismId).length).toBeGreaterThanOrEqual(6);
		}

		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "cipm-gips-performance",
				candidateName: "PMS Quant",
			}).seriesCode,
		).toBe("CIPM® & GIPS®");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "nism-xixe",
				candidateName: "AIF Manager",
			}).seriesCode,
		).toBe("NISM III-C / XIX");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "uae-corp-tax-adit",
				candidateName: "GCC CA",
			}).seriesCode,
		).toBe("UAE TAX & ADIT®");

		const planCodes = DEFAULT_NISM_PASS_PLANS.map((p) => p.code);
		for (const code of [
			"nism_fund_compliance_180d",
			"icai_indas_audit_180d",
			"ibbi_rv_land_plant_180d",
			"cipm_gips_180d",
			"basel_icaap_180d",
			"uae_tax_adit_180d",
			"cisa_free_ai_180d",
			"wealthtech_rta_ops_180d",
		]) {
			expect(planCodes).toContain(code);
		}

		const xml = academyTracksService.generateSitemapXml();
		for (const slug of [
			"ce-new-income-tax-act",
			"ce-portfolio-tax-harvesting",
			"ce-insurance-claims-ombudsman",
			"nism-fund-compliance-aif",
			"icai-indas-bank-audit",
			"ibbi-rv-land-plant",
			"cipm-gips-performance",
			"basel-icaap-ecl-risk",
			"uae-corp-tax-adit",
			"cisa-free-ai-governance",
			"wealthtech-rta-ops",
		]) {
			expect(xml).toContain(`https://academy.fintekpro.com/tracks/${slug}`);
		}
	});

	it("validates Wave 14 ICSI Company Secretary (CS) CPE tracks, 12 MCQs, cheat sheets & sitemap entries", async () => {
		expect(ACADEMY_WAVE14_ICSI_QUESTION_BANK.length).toBe(12);

		for (const cid of ["ce-icsi-lodr-rpt-pit", "ce-icsi-secretarial-mca-v3"]) {
			expect(getCourseNegativeMarking(cid)).toBe(0);
			expect(getCourseQuestionPool(cid).length).toBe(6);
		}

		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-icsi-lodr-rpt-pit",
				candidateName: "PCS Verma",
			}).seriesCode,
		).toBe("ICSI LODR / PIT");
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-icsi-secretarial-mca-v3",
				candidateName: "ACS Joshi",
			}).seriesCode,
		).toBe("ICSI MR-3 / MCA");

		const annual = DEFAULT_NISM_PASS_PLANS.find((p) => p.code === "academy_ce_annual_pro");
		expect(annual?.courseIds).toContain("ce-icsi-lodr-rpt-pit");
		expect(annual?.courseIds).toContain("ce-icsi-secretarial-mca-v3");

		const xml = academyTracksService.generateSitemapXml();
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-icsi-lodr-rpt-pit");
		expect(xml).toContain("https://academy.fintekpro.com/tracks/ce-icsi-secretarial-mca-v3");
	});

	it("validates Wave 15 ICMAI CMA India CEP track, 6 MCQs, cheat sheet & statutory CA+CS+CMA trilogy completion", async () => {
		expect(ACADEMY_WAVE15_ICMAI_QUESTION_BANK.length).toBe(6);
		expect(getCourseNegativeMarking("ce-icmai-cost-audit-gst")).toBe(0);
		expect(getCourseQuestionPool("ce-icmai-cost-audit-gst").length).toBe(6);
		expect(
			nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: "ce-icmai-cost-audit-gst",
				candidateName: "CMA Deshmukh",
			}).seriesCode,
		).toBe("ICMAI COST & GST");
		const annual = DEFAULT_NISM_PASS_PLANS.find((p) => p.code === "academy_ce_annual_pro");
		expect(annual?.courseIds).toContain("ce-icmai-cost-audit-gst");
		expect(academyTracksService.generateSitemapXml()).toContain(
			"https://academy.fintekpro.com/tracks/ce-icmai-cost-audit-gst",
		);
	});
});
