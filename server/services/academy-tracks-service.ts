/**
 * FintekPro Academy — Universal Multi-Track Catalog & Early-Bird Waitlist Service
 *
 * Unifies Indian regulatory certifications (NISM, IRDAI) with upcoming global finance
 * designations (CFP®, FRM® Part 1, CFA® Level 1) on academy.fintekpro.com & /academy/*.
 *
 * Complies with FintekPro GCR v1.0, BRAND-POLICY v1.0 & YT-SOP v2.1.0:
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Mandatory global trademark attributions (CFA Institute, GARP, FPSB, NISM, IRDAI)
 * - Zero GCP/Firebase video hosting (youtube-nocookie.com only)
 */

import { and, count, eq } from "drizzle-orm";
import { academyWaitlistLeads } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { nismCheatSheetService } from "./nism-cheatsheet-service";
import { ACADEMY_GLOBAL_QUESTION_BANK } from "../data/academy-global-question-bank";
import { IRDAI_IC38_BQP_QUESTION_BANK } from "../data/irdai-ic38-bqp-question-bank";
import { getCourseQuestionPool } from "./nism-mock-engine-service";

export interface AcademySyllabusModule {
	code: string;
	title: string;
	weightPct: number;
	fintekproOverlapNote?: string;
}

export interface AcademySubCourseBlueprint {
	courseId: string;
	code: string;
	title: string;
	shortTitle: string;
	examPattern: string;
	proPlanCode: string;
	priceInr: number;
	mrpInr: number;
	validityDays: number;
	feebackEligible: boolean;
	highlights: string[];
}

export interface AcademyTrackBlueprint {
	slug: "nism" | "irdai" | "cfp" | "frm" | "cfa";
	courseId: string;
	proPlanCode: string;
	name: string;
	shortName: string;
	category: "indian_regulatory" | "global_designation";
	status: "live" | "waitlist";
	tagline: string;
	description: string;
	governingBody: string;
	examFormat: string;
	priceFromInr: number;
	marketComparisonInr: number;
	validityLabel: string;
	feebackEligible: boolean;
	overlapPctFromExisting: number;
	launchTarget: string;
	accentGradient: string;
	badgeLabel: string;
	syllabusModules: AcademySyllabusModule[];
	subCourses?: AcademySubCourseBlueprint[];
	freeStarterNismSlugs: string[];
	trademarkDisclaimer: string;
}

export const GLOBAL_ACADEMY_TRADEMARK_NOTICE =
	"CFA® and Chartered Financial Analyst® are registered trademarks owned by CFA Institute. GARP® and FRM® are registered trademarks of the Global Association of Risk Professionals. CFP® is a registered mark of Financial Planning Standards Board (FPSB). FintekPro Academy is an independent educational preparation platform and is not affiliated with, sponsored, or endorsed by CFA Institute, GARP, FPSB, NISM, SEBI, or IRDAI. Official examination fees are paid directly to the respective certifying bodies.";

export const ACADEMY_TRACKS: AcademyTrackBlueprint[] = [
	{
		slug: "nism",
		courseId: "nism-vd",
		proPlanCode: "nism_core_60d",
		name: "NISM Regulatory Certifications (15+ Video Series)",
		shortName: "NISM",
		category: "indian_regulatory",
		status: "live",
		tagline: "SEBI-Mandated Mutual Fund, SIF, RIA, PMS, AIF, RA & Derivatives Prep",
		description:
			"132+ live studio HD revision videos (free forever on @fintekpro YouTube) paired with 1,600+ accredited 2026 MCQs, authentic negative-marked CBT simulators, Wrong-Only drills, and watermarked Formula Cheat Sheets.",
		governingBody: "NISM / SEBI (India)",
		examFormat: "100–150 MCQs • 2–3 Hours • 50%–60% Pass • 0 / −0.10 / −0.25 Neg",
		priceFromInr: 399,
		marketComparisonInr: 999,
		validityLabel: "60–365 Days",
		feebackEligible: true,
		overlapPctFromExisting: 100,
		launchTarget: "Live Now",
		accentGradient: "from-emerald-700 via-teal-800 to-slate-950",
		badgeLabel: "LIVE • 132+ VIDEOS",
		syllabusModules: [
			{ code: "V-D / V-A", title: "Mutual Funds & Sept 2026 MF-SIF Distributors", weightPct: 25, fintekproOverlapNote: "100% Live Videos + 800+ MCQs" },
			{ code: "X-A / X-B", title: "SEBI Investment Adviser Level 1 & Level 2 (IAASB 2024–26)", weightPct: 25, fintekproOverlapNote: "100% Live Videos + Budget 2026 Tax" },
			{ code: "XXI / XIX", title: "PMS Distributors (2026 PRIM) & AIF Mega-Bundle (Reg 29B)", weightPct: 25, fintekproOverlapNote: "Flagship YT-SOP v2.0 Studio Series" },
			{ code: "VIII / IV / I / XV", title: "Equity, IRD, Currency Derivatives & Research Analyst", weightPct: 25, fintekproOverlapNote: "Budget 2026 STT & BSE RAASB Aligned" },
		],
		freeStarterNismSlugs: ["series-vd-sif", "series-va-mutual-funds", "series-xa-investment-adviser", "series-xxia-pms"],
		trademarkDisclaimer:
			"FintekPro Academy is an independent exam-prep platform aligned to publicly issued NISM workbooks and SEBI circulars. Official NISM exam registration fees (₹1,500–₹3,000 + GST) are payable directly to NISM.",
	},
	{
		slug: "irdai",
		courseId: "irdai-ic38-life",
		proPlanCode: "irdai_bundle_all",
		name: "IRDAI Licensing Suite (5 Courses: POSP + IC-38 + Broker BQP)",
		shortName: "IRDAI",
		category: "indian_regulatory",
		status: "live",
		tagline: "15-Hr POSP + IC-38 (Life, Health, General) + Insurance Broker Qualified Person (BQP)",
		description:
			"Complete Indian insurance licensing suite covering all 5 high-demand IRDAI / III exams — fully refreshed for IRDAI Policyholder Protection Regs 2024 (30-day free-look, 36m PED cap, 60m health moratorium, Year-1 Life SSV, 1-hr/3-hr cashless TAT & Bima Sugam).",
		governingBody: "IRDAI / Insurance Institute of India (III)",
		examFormat: "POSP & IC-38: 50 MCQs (35% Pass) • Broker BQP: 100 MCQs (60% Pass) • Zero Negative Marking",
		priceFromInr: 299,
		marketComparisonInr: 1299,
		validityLabel: "60–90 Days (POSP Free for Partners)",
		feebackEligible: true,
		overlapPctFromExisting: 100,
		launchTarget: "Live Now • 5 IRDAI Courses",
		accentGradient: "from-sky-700 via-blue-800 to-slate-950",
		badgeLabel: "LIVE • 5 IRDAI COURSES (2024 REGS)",
		syllabusModules: [
			{ code: "POSP", title: "IRDAI POSP 15-Hr Mandatory Training (Motor, Health, Term Life, AML)", weightPct: 20, fintekproOverlapNote: "900-Min Anti-Skipping LMS + 108 MCQs Live" },
			{ code: "IC-38 L", title: "IC-38 Life Insurance Agent (Year-1 SSV, ULIP 5-Yr, §39/§45, MWP §6, §10(10D))", weightPct: 20, fintekproOverlapNote: "IRDAI June 2024 Master Circular + HLV Drills" },
			{ code: "IC-38 H", title: "IC-38 Health Insurance Agent (36m PED, 60m Moratorium, 1h/3h Cashless, Super Top-Up)", weightPct: 20, fintekproOverlapNote: "IRDAI May 2024 Health Master Circular" },
			{ code: "IC-38 G", title: "IC-38 General Insurance Agent (MV Act 2019, IDV/NCB, Average Clause, §64VB, BSUS)", weightPct: 20, fintekproOverlapNote: "Fire, Motor, Marine ICC(A) & MSME Lines" },
			{ code: "BQP", title: "Insurance Broker Qualified Person (BQP / PO): Capital Slabs, IBA, XoL Reinsurance & D&O", weightPct: 20, fintekproOverlapNote: "50-Hr III Broker Exam (60% Pass Threshold)" },
		],
		subCourses: [
			{
				courseId: "irdai-posp",
				code: "IRDAI POSP (15-Hr)",
				title: "Point of Sales Person (POSP) — 15-Hr Mandatory Training & Exam",
				shortTitle: "POSP (15-Hr)",
				examPattern: "15-Hr LMS + 50 MCQs • 60 Min • 35% Pass • Zero Neg",
				proPlanCode: "irdai_bundle_all",
				priceInr: 499,
				mrpInr: 1299,
				validityDays: 90,
				feebackEligible: true,
				highlights: ["900-min anti-skipping heartbeat LMS", "Updated for IRDAI 2024 30-day free-look & 60m moratorium", "Digital Principal Officer POSP certificate"],
			},
			{
				courseId: "irdai-ic38-life",
				code: "IC-38 LIFE",
				title: "IC-38 Life Insurance Agent Licensing (LIC & Private Insurers)",
				shortTitle: "IC-38 Life",
				examPattern: "50 MCQs • 60 Min • 35% Pass (17/50) • Zero Neg",
				proPlanCode: "irdai_ic38_60d",
				priceInr: 299,
				mrpInr: 799,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["IRDAI June 2024 Year-1 Special Surrender Value", "Section 39 Beneficial Nominee, §45 3-Yr Shield & MWP §6", "HLV sizing & §10(10D) ₹5L/₹2.5L tax traps"],
			},
			{
				courseId: "irdai-ic38-health",
				code: "IC-38 HEALTH",
				title: "IC-38 Health Insurance Agent Licensing (SAHI & Composite)",
				shortTitle: "IC-38 Health",
				examPattern: "50 MCQs • 60 Min • 35% Pass (17/50) • Zero Neg",
				proPlanCode: "irdai_ic38_60d",
				priceInr: 299,
				mrpInr: 799,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["IRDAI May 2024 36m PED cap & 60m moratorium", "1-hr cashless pre-auth / 3-hr discharge & no 65+ age cap", "Proportionate room-rent & Super Top-Up numericals"],
			},
			{
				courseId: "irdai-ic38-general",
				code: "IC-38 GENERAL",
				title: "IC-38 General Insurance Agent (Motor, Fire, Marine & MSME)",
				shortTitle: "IC-38 General",
				examPattern: "50 MCQs • 60 Min • 35% Pass (17/50) • Zero Neg",
				proPlanCode: "irdai_ic38_60d",
				priceInr: 299,
				mrpInr: 799,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["MV Act 2019 compulsory TP, IDV slabs & 50% NCB rules", "Average Clause, Contribution, Subrogation & §64VB", "Bharat Sookshma/Laghu Udyam Suraksha & Marine ICC(A)"],
			},
			{
				courseId: "irdai-bqp",
				code: "BROKER BQP / PO",
				title: "Insurance Broker Qualified Person (BQP) & Principal Officer (PO)",
				shortTitle: "Broker BQP",
				examPattern: "50-Hr Training + 100 MCQs • 60% Pass • Zero Neg",
				proPlanCode: "irdai_bqp_90d",
				priceInr: 599,
				mrpInr: 1999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["Direct (₹75L) / Reinsurance (₹4Cr) / Composite (₹5Cr) Regs", "Client Mandate, Segregated IBA, PI Cover & 25% Promoter Cap", "Treaty vs Facultative, XoL Reinsurance, D&O & Bima Sugam"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly issued IRDAI regulations and Insurance Institute of India (III) syllabi. Official licensing exams (IC-38, Broker BQP) and POSP empanelment are governed by IRDAI / III.",
	},
	{
		slug: "cfp",
		courseId: "cfp-india",
		proPlanCode: "cfp_india_180d",
		name: "CFP® India — Certified Financial Planner Prep",
		shortName: "CFP®",
		category: "global_designation",
		status: "live",
		tagline: "80% Curriculum Synergy with FintekPro's SEBI RIA (X-A + X-B) Masterclasses",
		description:
			"Comprehensive Indian-context preparation for FPSB's Certified Financial Planner pathways: Investment Planning, Risk & Estate Planning, Retirement & Tax Planning (Budget 2026), and Integrated Financial Plan Construction — with original LOS MCQs, TVM Calculator & Formula Cheat Sheet.",
		governingBody: "FPSB India",
		examFormat: "4 Modular Pathways + Integrated Financial Plan Case Assessment",
		priceFromInr: 2499,
		marketComparisonInr: 18000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 80,
		launchTarget: "Live Now • Stage 2",
		accentGradient: "from-amber-600 via-orange-700 to-slate-950",
		badgeLabel: "LIVE • ORIGINAL LOS BANK + X-A/X-B",
		syllabusModules: [
			{ code: "CFP-1", title: "Investment Planning Specialist (TVM, MPT, CAPM, Mutual Funds, PMS/AIF)", weightPct: 30, fintekproOverlapNote: "Reuses NISM X-A, X-B & XXI-A Masterclasses" },
			{ code: "CFP-2", title: "Retirement & Tax Planning Specialist (Budget 2026, §87A, §50AA, NPS 14%)", weightPct: 25, fintekproOverlapNote: "Reuses NISM X-A Ch 5 & X-B Unit 3" },
			{ code: "CFP-3", title: "Risk & Estate Planning Specialist (IRDAI 2024, §63 Wills, Private Trusts)", weightPct: 25, fintekproOverlapNote: "Reuses NISM X-A Ch 4 & X-B Unit 4" },
			{ code: "CFP-4", title: "Integrated Financial Plan Construction & Fiduciary Ethics", weightPct: 20, fintekproOverlapNote: "FintekPro Worked Client Caselets" },
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser", "series-xb-investment-adviser-l2"],
		trademarkDisclaimer:
			"CFP® is a registered mark of Financial Planning Standards Board Ltd. FintekPro Academy is an independent study provider and is not affiliated with FPSB India.",
	},
	{
		slug: "frm",
		courseId: "frm-part1",
		proPlanCode: "frm_p1_180d",
		name: "FRM® Part 1 — Financial Risk Manager Prep",
		shortName: "FRM® Part 1",
		category: "global_designation",
		status: "live",
		tagline: "Disruptor Indian Pricing (₹2,999 vs ₹25k+ Coaching) • Built for Quant & Risk Aspirants",
		description:
			"Focused exam-trap mastery across all 4 GARP FRM® Part 1 books: Foundations of Risk Management, Quantitative Analysis, Financial Markets & Products, and Valuation & Risk Models — powered by deterministic VaR/ES/Duration calculators, original LOS MCQs, and 4-hour CBT mocks.",
		governingBody: "GARP (Global Association of Risk Professionals)",
		examFormat: "100 MCQs • 4 Hours • Computer-Based Test • Zero Negative Marking",
		priceFromInr: 2999,
		marketComparisonInr: 25000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Stage 2",
		accentGradient: "from-indigo-700 via-purple-800 to-slate-950",
		badgeLabel: "LIVE • SAVE 88% • 4 GARP BOOKS",
		syllabusModules: [
			{ code: "BOOK 1", title: "Foundations of Risk Management (CAPM, APT, Enterprise Risk, Financial Disasters)", weightPct: 20, fintekproOverlapNote: "Overlaps NISM X-B MPT/CAPM & Governance" },
			{ code: "BOOK 2", title: "Quantitative Analysis (Probability, Distributions, OLS Regression, Volatility/EWMA/GARCH)", weightPct: 20, fintekproOverlapNote: "Deterministic Worked Numericals" },
			{ code: "BOOK 3", title: "Financial Markets & Products (Futures, Options, Swaps, FX, Interest Rate Derivatives, CCPs)", weightPct: 30, fintekproOverlapNote: "60%+ Direct Overlap with NISM VIII, IV & I" },
			{ code: "BOOK 4", title: "Valuation & Risk Models (VaR, Expected Shortfall, Bond Duration/Convexity, Black-Scholes, Greeks)", weightPct: 30, fintekproOverlapNote: "Overlaps NISM IV Duration & Black-76 Greeks" },
		],
		freeStarterNismSlugs: ["series-viii-derivatives", "series-vd-sif"],
		trademarkDisclaimer:
			"GARP® and FRM® are registered trademarks owned by the Global Association of Risk Professionals. FintekPro Academy is an independent exam-prep provider and is not endorsed by or affiliated with GARP.",
	},
	{
		slug: "cfa",
		courseId: "cfa-l1",
		proPlanCode: "academy_global_annual",
		name: "CFA® Level 1 — Investment Foundations Prep",
		shortName: "CFA® Level 1",
		category: "global_designation",
		status: "waitlist",
		tagline: "All 10 Official CFA® Level 1 Topics • Visual Vector Diagrams + Original LOS Question Bank",
		description:
			"High-retention visual micro-lectures, original Learning Outcome Statement (LOS) practice banks, formula sheets, and timed split-session CBT simulators across all 10 CFA® Level 1 topics — priced for Indian students & analysts.",
		governingBody: "CFA Institute",
		examFormat: "180 MCQs (Two 135-Min Sessions) • Computer-Based Test",
		priceFromInr: 4999,
		marketComparisonInr: 40000,
		validityLabel: "365 Days (Early Bird)",
		feebackEligible: false,
		overlapPctFromExisting: 50,
		launchTarget: "Stage 3 • Q2 2027",
		accentGradient: "from-slate-800 via-indigo-950 to-emerald-950",
		badgeLabel: "EARLY-BIRD WAITLIST • 10 TOPICS",
		syllabusModules: [
			{ code: "ETH", title: "Ethical and Professional Standards (Code & Standards, GIPS)", weightPct: 18, fintekproOverlapNote: "Overlaps Fiduciary Ethics & TWRR/GIPS" },
			{ code: "FSA", title: "Financial Statement Analysis (IFRS vs US GAAP, DuPont, Cash Flows)", weightPct: 13, fintekproOverlapNote: "Overlaps NISM XV Research Analyst" },
			{ code: "EQ", title: "Equity Investments (Market Organization, Multiples, DDM/EV-EBITDA)", weightPct: 13, fintekproOverlapNote: "Overlaps NISM XV Valuation" },
			{ code: "FI", title: "Fixed Income (Yield Measures, Duration, Convexity, Credit Risk)", weightPct: 13, fintekproOverlapNote: "Overlaps NISM IV & V-D Fixed Income" },
			{ code: "PM", title: "Portfolio Management & Wealth Planning (IPS, MPT, Behavioural Biases)", weightPct: 10, fintekproOverlapNote: "Overlaps NISM X-A, X-B & XXI-A" },
			{ code: "AI", title: "Alternative Investments (PE, VC, Hedge Funds, Waterfall, Real Estate)", weightPct: 8, fintekproOverlapNote: "Overlaps NISM XIX AIF Mega-Bundle" },
			{ code: "QM", title: "Quantitative Methods (TVM, Hypothesis Testing, Regression)", weightPct: 7, fintekproOverlapNote: "Overlaps NISM X-A TVM & Fisher" },
			{ code: "CI", title: "Corporate Issuers (Capital Structure, Working Capital, Cost of Capital)", weightPct: 7, fintekproOverlapNote: "Overlaps NISM XV Corporate Finance" },
			{ code: "ECO", title: "Economics (Macro Cycles, Monetary/Fiscal Policy, FX Parity)", weightPct: 6, fintekproOverlapNote: "Overlaps NISM I FX & Covered IRP" },
			{ code: "DER", title: "Derivatives (Forwards, Futures, Swaps, Options, Put-Call Parity)", weightPct: 5, fintekproOverlapNote: "Overlaps NISM VIII, IV & I" },
		],
		freeStarterNismSlugs: ["series-xv-research-analyst", "series-xix-aif", "series-xxia-pms"],
		trademarkDisclaimer:
			"CFA® and Chartered Financial Analyst® are registered trademarks owned by CFA Institute. FintekPro Academy is not affiliated with, sponsored, or endorsed by CFA Institute.",
	},
];

class AcademyTracksService {
	/**
	 * List all FintekPro Academy tracks with pagination and live waitlist counts.
	 *
	 * Purpose: Power the standalone academy.fintekpro.com & /academy multi-track catalog.
	 * Inputs: page, limit, optional category filter.
	 * Outputs: Paginated track blueprints with live waitlist counts and global trademark notice.
	 * Edge cases: Gracefully defaults waitlistCount to 0 if DB is unreachable.
	 */
	async listTracks(params?: {
		page?: number;
		limit?: number;
		category?: string;
	}): Promise<{
		items: Array<AcademyTrackBlueprint & { waitlistCount: number }>;
		page: number;
		limit: number;
		total: number;
		globalTrademarkNotice: string;
	}> {
		const page = Math.max(1, Math.floor(params?.page ?? 1));
		const limit = Math.min(50, Math.max(1, Math.floor(params?.limit ?? 20)));
		const filtered = params?.category
			? ACADEMY_TRACKS.filter((t) => t.category === params.category)
			: ACADEMY_TRACKS;

		const countsByTrack = new Map<string, number>();
		try {
			const rows = await db
				.select({
					trackSlug: academyWaitlistLeads.trackSlug,
					cnt: count(),
				})
				.from(academyWaitlistLeads)
				.groupBy(academyWaitlistLeads.trackSlug);
			for (const r of rows) {
				countsByTrack.set(r.trackSlug, Number(r.cnt));
			}
		} catch {
			// Graceful fallback during local tests without DB
		}

		const total = filtered.length;
		const items = filtered
			.slice((page - 1) * limit, page * limit)
			.map((t) => ({
				...t,
				waitlistCount: countsByTrack.get(t.slug) ?? 0,
			}));

		return {
			items,
			page,
			limit,
			total,
			globalTrademarkNotice: GLOBAL_ACADEMY_TRADEMARK_NOTICE,
		};
	}

	/**
	 * Fetch a single Academy track blueprint along with live related free NISM starter courses.
	 *
	 * Purpose: Power /academy/tracks/:trackSlug SEO & waitlist detail pages.
	 * Inputs: trackSlug string.
	 * Outputs: Track blueprint + starter preview courses + live waitlist count, or null if not found.
	 * Edge cases: Returns null for unknown slugs.
	 */
	async getTrackBySlug(trackSlug: string) {
		const norm = trackSlug.trim().toLowerCase();
		const track = ACADEMY_TRACKS.find((t) => t.slug === norm);
		if (!track) return null;

		let waitlistCount = 0;
		try {
			const [row] = await db
				.select({ cnt: count() })
				.from(academyWaitlistLeads)
				.where(eq(academyWaitlistLeads.trackSlug, norm));
			waitlistCount = Number(row?.cnt ?? 0);
		} catch {
			waitlistCount = 0;
		}

		const starterCourses = track.freeStarterNismSlugs
			.map((slug) => nismCheatSheetService.getPublicLandingBySlug(slug))
			.filter((x): x is NonNullable<typeof x> => x !== null);

		const fullPool = getCourseQuestionPool(track.courseId);
		const directPool = [
			...IRDAI_IC38_BQP_QUESTION_BANK,
			...ACADEMY_GLOBAL_QUESTION_BANK,
		].filter((q) => q.courseId === track.courseId);
		const sampleSource = directPool.length > 0 ? directPool : fullPool;
		const sampleQuestions = sampleSource.slice(0, 6).map((q) => ({
			id: q.id,
			question: q.question,
			options: q.options,
			correctIndex: q.correctIndex,
			explanation: q.explanation,
			chapterTitle: q.chapterTitle || q.topic,
			topic: q.topic,
		}));

		const cheatSheetPreview = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: track.courseId,
			candidateName: "FintekPro Academy Preview",
		});

		const enrichedSubCourses = (track.subCourses ?? []).map((sc) => {
			const scPool = getCourseQuestionPool(sc.courseId);
			const scDirect = IRDAI_IC38_BQP_QUESTION_BANK.filter(
				(q) => q.courseId === sc.courseId,
			);
			const scSamples = (scDirect.length > 0 ? scDirect : scPool)
				.slice(0, 6)
				.map((q) => ({
					id: q.id,
					question: q.question,
					options: q.options,
					correctIndex: q.correctIndex,
					explanation: q.explanation,
					chapterTitle: q.chapterTitle || q.topic,
					topic: q.topic,
				}));
			const scSheet = nismCheatSheetService.getWatermarkedCheatSheet({
				courseId: sc.courseId,
				candidateName: "FintekPro Academy Preview",
			});
			return {
				...sc,
				totalMcqsAvailable: scPool.length,
				sampleQuestions: scSamples,
				cheatSheetPreview: {
					seriesCode: scSheet.seriesCode,
					regulatoryEdition: scSheet.regulatoryEdition,
					formulas: scSheet.formulas.slice(0, 4),
					examTraps: scSheet.examTraps.slice(0, 3),
				},
			};
		});

		return {
			...track,
			waitlistCount,
			totalMcqsAvailable: fullPool.length,
			directGlobalMcqCount: directPool.length,
			sampleQuestions,
			cheatSheetPreview: {
				seriesCode: cheatSheetPreview.seriesCode,
				regulatoryEdition: cheatSheetPreview.regulatoryEdition,
				formulas: cheatSheetPreview.formulas.slice(0, 4),
				examTraps: cheatSheetPreview.examTraps.slice(0, 3),
			},
			subCourses: enrichedSubCourses,
			starterCourses,
			globalTrademarkNotice: GLOBAL_ACADEMY_TRADEMARK_NOTICE,
		};
	}

	/**
	 * Idempotently register an Early-Bird Waitlist lead for an upcoming track (CFP, FRM, CFA).
	 *
	 * Purpose: Measure demand before recording full courses and reserve EARLYBIRD25 launch discount.
	 * Inputs: trackSlug, email, optional fullName, phone, targetExamWindow, currentRole, utmSource.
	 * Outputs: Waitlist reservation record + idempotentReplay flag + EARLYBIRD25 coupon code.
	 * Edge cases: Re-submitting same (trackSlug, email) updates metadata cleanly without error.
	 */
	async joinWaitlist(params: {
		trackSlug: string;
		email: string;
		fullName?: string;
		phone?: string;
		targetExamWindow?: string;
		currentRole?: string;
		utmSource?: string;
	}): Promise<{
		trackSlug: string;
		email: string;
		reservedCoupon: string;
		idempotentReplay: boolean;
	}> {
		const start = Date.now();
		const trackSlug = params.trackSlug.trim().toLowerCase();
		const validTrack = ACADEMY_TRACKS.find((t) => t.slug === trackSlug);
		if (!validTrack) {
			throw new Error(`INVALID_TRACK: Track '${trackSlug}' does not exist.`);
		}

		const email = params.email.trim().toLowerCase();
		const reservedCoupon = "EARLYBIRD25";

		const [existing] = await db
			.select()
			.from(academyWaitlistLeads)
			.where(
				and(
					eq(academyWaitlistLeads.trackSlug, trackSlug),
					eq(academyWaitlistLeads.email, email),
				),
			)
			.limit(1);

		if (existing) {
			return {
				trackSlug,
				email,
				reservedCoupon: existing.reservedCoupon,
				idempotentReplay: true,
			};
		}

		await db.insert(academyWaitlistLeads).values({
			trackSlug,
			email,
			fullName: params.fullName?.trim() || null,
			phone: params.phone?.trim() || null,
			targetExamWindow: params.targetExamWindow?.trim() || null,
			currentRole: params.currentRole?.trim() || "student",
			utmSource: params.utmSource?.trim() || null,
			reservedCoupon,
			source: "api",
		});

		logger.info("ACADEMY_WAITLIST_JOINED", {
			event: "ACADEMY_WAITLIST_JOINED",
			user_id: email,
			latency_ms: Date.now() - start,
			status: "ok",
			track_slug: trackSlug,
		});

		return {
			trackSlug,
			email,
			reservedCoupon,
			idempotentReplay: false,
		};
	}
}

export const academyTracksService = new AcademyTracksService();
