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

import { and, asc, count, eq } from "drizzle-orm";
import { academyWaitlistLeads, academyYoutubeVideos } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { nismCheatSheetService, PUBLIC_SEO_COURSE_SLUGS } from "./nism-cheatsheet-service";
import { ACADEMY_GLOBAL_QUESTION_BANK } from "../data/academy-global-question-bank";
import { ACADEMY_WAVES12_QUESTION_BANK } from "../data/academy-waves12-question-bank";
import { ACADEMY_WAVES34_QUESTION_BANK } from "../data/academy-waves34-question-bank";
import { ACADEMY_WAVE5_QUESTION_BANK } from "../data/academy-wave5-question-bank";
import { ACADEMY_WAVE6_QUESTION_BANK } from "../data/academy-wave6-question-bank";
import { ACADEMY_WAVE7_QUESTION_BANK } from "../data/academy-wave7-question-bank";
import { ACADEMY_WAVE8_QUESTION_BANK } from "../data/academy-wave8-question-bank";
import { ACADEMY_WAVE9_QUESTION_BANK } from "../data/academy-wave9-question-bank";
import { ACADEMY_WAVE10_QUESTION_BANK } from "../data/academy-wave10-question-bank";
import { IIBF_PAPERS_QUESTION_BANK } from "../data/iibf-papers-question-bank";
import { IRDAI_IC38_BQP_QUESTION_BANK } from "../data/irdai-ic38-bqp-question-bank";
import cfpYoutubeIds from "./cfp-youtube-ids.json";
import irdaiYoutubeIds from "./irdai-youtube-ids.json";
import { getCourseQuestionPool } from "./nism-mock-engine-service";

export interface AcademyVideoLesson {
	id: string;
	courseId: string;
	badge: string;
	title: string;
	durationLabel: string;
	youtubeId: string;
	shortYoutubeId?: string;
}

const IRDAI_VIDEO_CATALOG: Array<Omit<AcademyVideoLesson, "youtubeId" | "shortYoutubeId">> = [
	{
		id: "irdai-01-posp",
		courseId: "irdai-posp",
		badge: "POSP 15-HR",
		title: "IRDAI POSP 15-Hr Exam 2024: 30-Day Free-Look, §41 & §45 Rules",
		durationLabel: "1:50",
	},
	{
		id: "irdai-02-ic38-life",
		courseId: "irdai-ic38-life",
		badge: "IC-38 LIFE",
		title: "IC-38 Life Insurance 2024: Year-1 SSV, ULIP 5-Yr & §10(10D)",
		durationLabel: "1:59",
	},
	{
		id: "irdai-03-ic38-health",
		courseId: "irdai-ic38-health",
		badge: "IC-38 HEALTH",
		title: "IC-38 Health Insurance 2024: 36m PED, 60m Moratorium & 1h/3h TAT",
		durationLabel: "1:48",
	},
	{
		id: "irdai-04-ic38-general",
		courseId: "irdai-ic38-general",
		badge: "IC-38 GENERAL",
		title: "IC-38 General Insurance: Motor IDV, NCB, Average Clause & §64VB",
		durationLabel: "1:51",
	},
	{
		id: "irdai-05-bqp-part1",
		courseId: "irdai-bqp",
		badge: "BROKER BQP 1",
		title: "IRDAI Broker BQP Part 1: ₹75L/₹4Cr/₹5Cr Capital, PI & IBA Trust",
		durationLabel: "1:39",
	},
	{
		id: "irdai-06-bqp-part2",
		courseId: "irdai-bqp",
		badge: "BROKER BQP 2",
		title: "IRDAI Broker BQP Part 2: Reinsurance Treaties, D&O & Bima Sugam",
		durationLabel: "1:51",
	},
];

const CFP_VIDEO_CATALOG: Array<Omit<AcademyVideoLesson, "youtubeId" | "shortYoutubeId">> = [
	{
		id: "cfp-01-tvm-calculator",
		courseId: "cfp-india",
		badge: "CFP TVM",
		title: "CFP India TVM Mastery: Fisher Real Rate, Annuity Due, NPV & XIRR",
		durationLabel: "1:46",
	},
	{
		id: "cfp-02-investment-planning",
		courseId: "cfp-india",
		badge: "PATHWAY 1",
		title: "CFP India Investment Planning: MPT, CAPM, Sharpe, Alpha & Duration",
		durationLabel: "1:55",
	},
	{
		id: "cfp-03-retirement-planning",
		courseId: "cfp-india",
		badge: "PATHWAY 2",
		title: "CFP India Retirement Planning: Corpus Math, 14% NPS §80CCD(2) & SWP",
		durationLabel: "1:54",
	},
	{
		id: "cfp-04-tax-planning",
		courseId: "cfp-india",
		badge: "TAX 2025-26",
		title: "CFP India Tax Planning 2026: §87A ₹12L Trap, 12.5% LTCG, §50AA & SGB",
		durationLabel: "1:56",
	},
	{
		id: "cfp-05-risk-estate",
		courseId: "cfp-india",
		badge: "PATHWAY 3",
		title: "CFP India Risk & Estate Planning: HLV, MWP §6, Nominee vs Heir & Trusts",
		durationLabel: "1:55",
	},
	{
		id: "cfp-06-capstone-ethics",
		courseId: "cfp-india",
		badge: "CAPSTONE",
		title: "CFP India Capstone & FPSB Ethics: 6-Step Process, Ratios & Fiduciary Duty",
		durationLabel: "1:52",
	},
];

/**
 * Resolves live YouTube video lessons for a given track slug (zero GCP video hosting).
 *
 * Purpose: Stream published youtube-nocookie.com lessons inside academy.fintekpro.com track pages.
 * Inputs: trackSlug string.
 * Outputs: Array of AcademyVideoLesson items with live YouTube IDs + optional playlist URL.
 * Edge cases: Returns empty array cleanly before videos are published.
 */
async function resolveTrackVideos(trackSlug: string): Promise<{
	videoLessons: AcademyVideoLesson[];
	youtubePlaylistUrl?: string;
}> {
	const catalogAndStore: Record<
		string,
		{
			catalog: Array<Omit<AcademyVideoLesson, "youtubeId" | "shortYoutubeId">>;
			store: { _playlistId?: string; videos?: Record<string, string>; shorts?: Record<string, string> };
		}
	> = {
		irdai: {
			catalog: IRDAI_VIDEO_CATALOG,
			store: irdaiYoutubeIds as { _playlistId?: string; videos?: Record<string, string>; shorts?: Record<string, string> },
		},
		cfp: {
			catalog: CFP_VIDEO_CATALOG,
			store: cfpYoutubeIds as { _playlistId?: string; videos?: Record<string, string>; shorts?: Record<string, string> },
		},
	};
	const entry = catalogAndStore[trackSlug];
	const videosMap: Record<string, string> = { ...(entry?.store.videos ?? {}) };
	const shortsMap: Record<string, string> = { ...(entry?.store.shorts ?? {}) };
	let playlistId = entry?.store._playlistId || "";

	// Merge live DB-published YouTube IDs (populated unattended by Cloud Run Job fintekpro-youtube-publisher)
	const dbExtraLessons: AcademyVideoLesson[] = [];
	try {
		const dbRows = await db
			.select()
			.from(academyYoutubeVideos)
			.where(
				and(
					eq(academyYoutubeVideos.trackSlug, trackSlug),
					eq(academyYoutubeVideos.status, "published"),
				),
			)
			.orderBy(asc(academyYoutubeVideos.sortOrder));

		const nowMs = Date.now();
		const knownIds = new Set((entry?.catalog ?? []).map((c) => c.id));
		for (const row of dbRows) {
			if (!row.youtubeVideoId) continue;
			if (row.scheduledPublishAt && row.scheduledPublishAt.getTime() > nowMs) {
				// Keep scheduled-private videos hidden on academy.fintekpro.com until YouTube goes Public
				continue;
			}
			if (!playlistId && row.playlistId) playlistId = row.playlistId;
			if (row.kind === "short") {
				shortsMap[row.videoKey] = row.youtubeVideoId;
			} else if (knownIds.has(row.videoKey)) {
				videosMap[row.videoKey] = row.youtubeVideoId;
			} else {
				dbExtraLessons.push({
					id: row.videoKey,
					courseId: row.courseId,
					badge: row.badge,
					title: row.title,
					durationLabel: row.durationLabel,
					youtubeId: row.youtubeVideoId,
				});
			}
		}
	} catch {
		// Graceful fallback to static JSON manifest if table not yet bootstrapped
	}

	const lessons: AcademyVideoLesson[] = [];
	for (const item of entry?.catalog ?? []) {
		const ytId = videosMap[item.id];
		if (ytId && ytId.trim().length > 0) {
			lessons.push({
				...item,
				youtubeId: ytId.trim(),
				shortYoutubeId: shortsMap[item.id]?.trim() || undefined,
			});
		}
	}
	for (const extra of dbExtraLessons) {
		lessons.push(extra);
	}
	return {
		videoLessons: lessons,
		youtubePlaylistUrl: playlistId
			? `https://www.youtube.com/playlist?list=${playlistId}`
			: undefined,
	};
}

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

export type AcademyTrackSlug =
	| "nism"
	| "irdai"
	| "pfrda"
	| "iii-fellowship"
	| "rera-infra"
	| "commodities-agri"
	| "microfinance-sfb"
	| "municipal-public-finance"
	| "iibf"
	| "ibbi"
	| "regulatory-officers"
	| "bfsi-compliance"
	| "governance-forensic"
	| "trade-treasury"
	| "internal-audit-erm"
	| "securitization-credit"
	| "gift-leasing"
	| "distressed-arc"
	| "cfp"
	| "frm"
	| "cfa"
	| "caia"
	| "wealth"
	| "cmt"
	| "ncfm"
	| "global-accounting"
	| "climate-carbon"
	| "cross-border-gcc"
	| "step-family-office"
	| "singapore-apac-wealth"
	| "islamic-finance"
	| "practitioner"
	| "quant-algo"
	| "retail-investor"
	| "vc-ma-deals"
	| "ai-finance-tools"
	| "vda-rwa-compliance"
	| "advisor-growth-behavior"
	| "sector-valuation-labs"
	| "global-mobility-tax"
	| "campus"
	| "campus-placements"
	| "banking-govt-exams"
	| "ca-cs-cma-bridge"
	| "finance-analytics-tools"
	| "fintech-payments-pm"
	| "student-money-ipo"
	| "cbse-icse-commerce"
	| "cuet-ug-commerce"
	| "btech-quant-strats"
	| "btech-fintech-ml";

export type AcademyTrackCategory =
	| "indian_regulatory"
	| "banking_valuation"
	| "global_designation"
	| "practitioner_bootcamp"
	| "student_careers";

export interface AcademyTrackBlueprint {
	slug: AcademyTrackSlug;
	courseId: string;
	proPlanCode: string;
	name: string;
	shortName: string;
	category: AcademyTrackCategory;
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
	"CFA® and Chartered Financial Analyst® are registered trademarks owned by CFA Institute. GARP®, FRM®, and SCR® are registered trademarks of the Global Association of Risk Professionals. CFP® is a registered mark of Financial Planning Standards Board (FPSB). CAIA® is a registered mark of the CAIA Association. CMT® is a registered mark of the CMT Association. CWM® is a registered mark of AAFM. CMA® (IMA), CPA® (AICPA), ACCA®, CAMS® (ACAMS), CFE® (ACFE), CIA® (IIA), STEP®, CDCS® (LIBF/ICC), and CTP® (AFP) are registered marks of their respective global bodies. FintekPro Academy is an independent educational preparation platform and is not affiliated with, sponsored, or endorsed by CFA Institute, GARP, FPSB, CAIA Association, CMT Association, AAFM, IMA, AICPA, ACCA, ACAMS, ACFE, IIA, STEP, LIBF, AFP, CISI, FINRA, IRS, MAS, NISM, SEBI, RBI, IRDAI, III, IIBF, IBBI, IICA, RERA, PFRDA, IFSCA, NABARD, WDRA, IAI, or NSE Academy (NCFM). Official examination fees are paid directly to the respective certifying bodies.";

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
		name: "IRDAI Licensing Suite (7 Courses: POSP + IC-38 + IMF + Corporate Agent + BQP)",
		shortName: "IRDAI",
		category: "indian_regulatory",
		status: "live",
		tagline: "15-Hr POSP + IC-38 (Life, Health, General) + IMF (FSE) + Corporate Agent (SP) + Broker BQP",
		description:
			"Complete Indian insurance licensing suite covering all 7 high-demand IRDAI / III exams — fully refreshed for IRDAI Policyholder Protection Regs 2024 (30-day free-look, 36m PED cap, 60m health moratorium, Year-1 Life SSV, 1-hr/3-hr cashless TAT & Bima Sugam).",
		governingBody: "IRDAI / Insurance Institute of India (III)",
		examFormat: "POSP / IC-38 / IMF / SP: 50 MCQs (35% Pass) • Broker BQP: 100 MCQs (60% Pass) • Zero Negative Marking",
		priceFromInr: 299,
		marketComparisonInr: 1299,
		validityLabel: "60–90 Days (POSP Free for Partners)",
		feebackEligible: true,
		overlapPctFromExisting: 100,
		launchTarget: "Live Now • 7 IRDAI Courses",
		accentGradient: "from-sky-700 via-blue-800 to-slate-950",
		badgeLabel: "LIVE • 7 IRDAI COURSES (2024 REGS)",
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
				courseId: "irdai-imf-fse",
				code: "IMF / FSE",
				title: "Insurance Marketing Firm (IMF) — FSE & ISP Licensing",
				shortTitle: "IMF / FSE",
				examPattern: "50 MCQs • 60 Min • 35% Pass • Zero Neg",
				proPlanCode: "irdai_bundle_all",
				priceInr: 399,
				mrpInr: 999,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["Up to 6 Life + 6 General + 6 Health insurer tie-ups", "₹5L aspirational / ₹10L net-worth & 3-yr CoR norms", "ISP vs FSE multi-product distribution compliance"],
			},
			{
				courseId: "irdai-corporate-agent",
				code: "CORP AGENT / SP",
				title: "Corporate Agent & Specified Person (SP) Bancassurance Licensing",
				shortTitle: "Corp Agent SP",
				examPattern: "50 MCQs • 60 Min • 35% Pass • Zero Neg",
				proPlanCode: "irdai_bundle_all",
				priceInr: 399,
				mrpInr: 999,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["Up to 9 Life + 9 General + 9 Health insurer tie-ups", "₹50L net-worth & anti-bundling / forced-selling rules", "IRDAI 2024 60m health moratorium & 30d free-look"],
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
		name: "FRM® Part 1 & Part 2 — Financial Risk Manager Prep",
		shortName: "FRM® P1 & P2",
		category: "global_designation",
		status: "live",
		tagline: "Disruptor Indian Pricing (₹2,999 vs ₹25k+ Coaching) • Complete GARP Part 1 & Part 2 Suite",
		description:
			"Focused exam-trap mastery across GARP FRM® Part 1 (Foundations, Quant, Markets, Valuation) and Part 2 (Market, Credit, Operational, Liquidity/Basel III & FRTB) — powered by deterministic VaR/ES/Duration/Black-Scholes calculators and CBT mocks.",
		governingBody: "GARP (Global Association of Risk Professionals)",
		examFormat: "Part 1: 100 MCQs (4 Hrs) • Part 2: 80 MCQs (4 Hrs) • Zero Negative Marking",
		priceFromInr: 2999,
		marketComparisonInr: 25000,
		validityLabel: "180–365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Part 1 & Part 2",
		accentGradient: "from-indigo-700 via-purple-800 to-slate-950",
		badgeLabel: "LIVE • SAVE 88% • P1 & P2",
		syllabusModules: [
			{ code: "BOOK 1", title: "Foundations of Risk Management (CAPM, APT, Enterprise Risk, Financial Disasters)", weightPct: 20, fintekproOverlapNote: "Overlaps NISM X-B MPT/CAPM & Governance" },
			{ code: "BOOK 2", title: "Quantitative Analysis (Probability, Distributions, OLS Regression, Volatility/EWMA/GARCH)", weightPct: 20, fintekproOverlapNote: "Deterministic Worked Numericals" },
			{ code: "BOOK 3", title: "Financial Markets & Products (Futures, Options, Swaps, FX, Interest Rate Derivatives, CCPs)", weightPct: 30, fintekproOverlapNote: "60%+ Direct Overlap with NISM VIII, IV & I" },
			{ code: "BOOK 4", title: "Valuation, Basel III, FRTB & Credit/OpRisk Models (VaR, ES, CVA, SMA, LCR)", weightPct: 30, fintekproOverlapNote: "Part 1 & Part 2 Risk Engine Calculators" },
		],
		subCourses: [
			{
				courseId: "frm-part1",
				code: "FRM® PART 1",
				title: "FRM® Part 1 — Foundations, Quant, Financial Markets & Valuation Models",
				shortTitle: "FRM® Part 1",
				examPattern: "100 MCQs • 4 Hours • CBT • Zero Neg",
				proPlanCode: "frm_p1_180d",
				priceInr: 2999,
				mrpInr: 25000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["All 4 GARP Part 1 Books", "Deterministic VaR/ES, Duration & Black-Scholes Calculators", "150+ Combined Derivatives & Risk MCQs"],
			},
			{
				courseId: "frm-part2",
				code: "FRM® PART 2",
				title: "FRM® Part 2 — Market, Credit, Operational, Liquidity & Basel III / FRTB",
				shortTitle: "FRM® Part 2",
				examPattern: "80 MCQs • 4 Hours • CBT • Zero Neg",
				proPlanCode: "frm_p2_180d",
				priceInr: 3499,
				mrpInr: 30000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Basel Traffic-Light Backtesting & FRTB 97.5% ES", "CVA, Wrong-Way Risk, Merton Default & SMA OpRisk", "LCR/NSFR Liquidity & Component VaR Drills"],
			},
		],
		freeStarterNismSlugs: ["series-viii-derivatives", "series-vd-sif"],
		trademarkDisclaimer:
			"GARP® and FRM® are registered trademarks owned by the Global Association of Risk Professionals. FintekPro Academy is an independent exam-prep provider and is not endorsed by or affiliated with GARP.",
	},
	{
		slug: "cfa",
		courseId: "cfa-l1",
		proPlanCode: "academy_global_annual",
		name: "CFA® Complete Ladder (Level 1, Level 2, Level 3 & ESG Investing)",
		shortName: "CFA® L1–L3",
		category: "global_designation",
		status: "waitlist",
		tagline: "All 3 CFA® Charter Levels + CFA® Certificate in ESG Investing (SEBI BRSR Core Aligned)",
		description:
			"High-retention visual micro-lectures, original Learning Outcome Statement (LOS) practice banks, formula sheets, and timed split-session CBT simulators across CFA® Level 1, Level 2 (Valuation Vignettes), Level 3 (Portfolio Pathways), and ESG Investing.",
		governingBody: "CFA Institute",
		examFormat: "L1: 180 MCQs • L2: 88 Vignettes • L3: Item Sets + Essays • ESG: 100 MCQs",
		priceFromInr: 4999,
		marketComparisonInr: 40000,
		validityLabel: "365 Days (Early Bird)",
		feebackEligible: false,
		overlapPctFromExisting: 50,
		launchTarget: "Stage 3 • Q2 2027",
		accentGradient: "from-slate-800 via-indigo-950 to-emerald-950",
		badgeLabel: "EARLY-BIRD WAITLIST • L1–L3 + ESG",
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
		subCourses: [
			{
				courseId: "cfa-l1",
				code: "CFA® LEVEL 1",
				title: "CFA® Level 1 — Investment Foundations & 10 Official Topics",
				shortTitle: "CFA® Level 1",
				examPattern: "180 MCQs • Two 135-Min Sessions • CBT",
				proPlanCode: "academy_global_annual",
				priceInr: 4999,
				mrpInr: 40000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["All 10 Level 1 Topics", "Deterministic TVM, Duration, WACC & Greeks Calculators", "Early-Bird 25% Discount (EARLYBIRD25)"],
			},
			{
				courseId: "cfa-l2",
				code: "CFA® LEVEL 2",
				title: "CFA® Level 2 — Asset Valuation & Item-Set Vignettes",
				shortTitle: "CFA® Level 2",
				examPattern: "88 Vignette MCQs • Two 132-Min Sessions • CBT",
				proPlanCode: "academy_global_annual",
				priceInr: 5999,
				mrpInr: 45000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Residual Income, FCFF/FCFE, OAS & Multinational FSA", "FRAs, Swaps, Time-Series & Active Risk", "WACC/DCF & Bond Valuation Calculators"],
			},
			{
				courseId: "cfa-l3",
				code: "CFA® LEVEL 3",
				title: "CFA® Level 3 — Portfolio Management, Private Wealth & GIPS®",
				shortTitle: "CFA® Level 3",
				examPattern: "Item Sets + Constructed Response • Two 132-Min Sessions",
				proPlanCode: "academy_global_annual",
				priceInr: 6499,
				mrpInr: 50000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["LDI Immunization & Brinson Attribution", "Concentrated Stock Collars & FX Minimum-Variance Hedging", "Perold Implementation Shortfall & GIPS® Standards"],
			},
			{
				courseId: "cfa-esg",
				code: "CFA® ESG",
				title: "CFA® Certificate in ESG Investing (+ SEBI BRSR Core)",
				shortTitle: "CFA® ESG",
				examPattern: "100 MCQs • 140 Min • CBT • Zero Neg",
				proPlanCode: "academy_global_annual",
				priceInr: 2499,
				mrpInr: 18000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["GHG Protocol Scope 1/2/3 & Double Materiality", "Indian SEBI BRSR Core 9 KPIs & Assurance", "Green Bonds vs Sustainability-Linked Bonds (SLBs)"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst", "series-xix-aif", "series-xxia-pms"],
		trademarkDisclaimer:
			"CFA® and Chartered Financial Analyst® are registered trademarks owned by CFA Institute. FintekPro Academy is not affiliated with, sponsored, or endorsed by CFA Institute.",
	},
	{
		slug: "pfrda",
		courseId: "pfrda-pop-sp",
		proPlanCode: "pfrda_pop_60d",
		name: "PFRDA / NPS Point of Presence (PoP-SP) & Retirement Suite",
		shortName: "PFRDA / NPS",
		category: "indian_regulatory",
		status: "live",
		tagline: "NPS Tier I/II, NPS Vatsalya, Budget 2026 14% §80CCD(2) & NISM XVII Retirement Prep",
		description:
			"Complete Indian pension & retirement distribution licensing suite covering PFRDA Point of Presence (PoP-SP) onboarding, PRAN/CRA workflows, SLW exit rules, NPS Vatsalya, and cross-linked NISM Series XVII Retirement Adviser prep.",
		governingBody: "PFRDA / NISM (India)",
		examFormat: "50–100 MCQs • 60–120 Min • 50%–60% Pass • Zero Neg (PoP-SP)",
		priceFromInr: 399,
		marketComparisonInr: 1199,
		validityLabel: "60 Days Pro Pass",
		feebackEligible: true,
		overlapPctFromExisting: 85,
		launchTarget: "Live Now • Wave 2",
		accentGradient: "from-teal-700 via-cyan-800 to-slate-950",
		badgeLabel: "LIVE • NPS 2026 & VATSALYA",
		syllabusModules: [
			{ code: "NPS-1", title: "NPS Architecture (PFRDA, CRA, PFM, Trustee Bank, PoP-SP)", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XVII & X-A" },
			{ code: "NPS-2", title: "Taxation & Budget 2026 (§80CCD(1B), 14% §80CCD(2), §10(12A))", weightPct: 25, fintekproOverlapNote: "Budget 2026 New vs Old Regime" },
			{ code: "NPS-3", title: "Asset Classes (E 75% Cap, C, G, A), Auto vs Active Choice & Vatsalya", weightPct: 25, fintekproOverlapNote: "Full Lifecycle Allocation" },
			{ code: "NPS-4", title: "Exit Rules, SLW, Partial Withdrawals (25% Cap) & Annuity", weightPct: 25, fintekproOverlapNote: "100% Partner Fee-Back Eligible" },
		],
		subCourses: [
			{
				courseId: "pfrda-pop-sp",
				code: "PFRDA PoP-SP",
				title: "PFRDA Point of Presence (PoP-SP) & NPS Distribution Certification",
				shortTitle: "PFRDA PoP-SP",
				examPattern: "50 MCQs • 60 Min • 50% Pass • Zero Neg",
				proPlanCode: "pfrda_pop_60d",
				priceInr: 399,
				mrpInr: 1199,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["Budget 2026 14% employer §80CCD(2) New Regime rule", "NPS Vatsalya minor onboarding & SLW exit rules", "100% Partner Fee-Back eligible"],
			},
			{
				courseId: "nism-xvii",
				code: "NISM XVII",
				title: "NISM Series XVII: Retirement Adviser Certification",
				shortTitle: "NISM XVII",
				examPattern: "100 MCQs • 120 Min • 60% Pass • −0.25 Neg",
				proPlanCode: "pfrda_pop_60d",
				priceInr: 399,
				mrpInr: 999,
				validityDays: 60,
				feebackEligible: true,
				highlights: ["Retirement corpus sizing & TVM annuity math", "EPF, PPF, Gratuity & NPS integrated planning", "Watermarked Retirement Formula Cheat Sheet"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser", "series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly issued PFRDA and NISM guidelines. FintekPro Academy is not affiliated with PFRDA or NISM.",
	},
	{
		slug: "iibf",
		courseId: "iibf-jaiib",
		proPlanCode: "iibf_bundle_all",
		name: "IIBF Banking & Treasury Suite (JAIIB, CAIIB, CCP, CTP & DRA)",
		shortName: "IIBF Banking",
		category: "banking_valuation",
		status: "live",
		tagline: "5 High-Demand Indian Banking Certifications — RBI Basel III, IRAC, Credit Appraisal & Treasury",
		description:
			"Built for Indian commercial bank officers, credit managers, treasury dealers, and recovery professionals — covering JAIIB (4 papers), CAIIB (ABM/BFM/ABFM/BRBL), Certified Credit Professional (CCP), Certified Treasury Professional (CTP), and DRA with deterministic EMI/FOIR/DSCR & Bond Duration calculators.",
		governingBody: "IIBF (Indian Institute of Banking & Finance)",
		examFormat: "100 MCQs per Paper • 2 Hours • 50% Pass • Zero Negative Marking",
		priceFromInr: 399,
		marketComparisonInr: 4999,
		validityLabel: "60–180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • 5 IIBF Courses",
		accentGradient: "from-blue-800 via-indigo-900 to-slate-950",
		badgeLabel: "LIVE • 5 IIBF BANKING COURSES",
		syllabusModules: [
			{ code: "JAIIB", title: "IE&IFS, PPB, AFM & RBWM (RBI Tools, PSL 40%, DICGC ₹5L, FOIR/DSCR)", weightPct: 25, fintekproOverlapNote: "Includes Credit Underwriting Calculator" },
			{ code: "CAIIB", title: "ABM, BFM, ABFM & BRBL (Basel III 11.5%, IRAC D1/D2/D3, SARFAESI, ALM)", weightPct: 25, fintekproOverlapNote: "Overlaps NISM IV Duration & FRM Risk" },
			{ code: "CCP", title: "Working Capital (Nayak 20%, Tandon MPBF), SMA-0/1/2, Drawing Power & UCP 600", weightPct: 20, fintekproOverlapNote: "Overlaps Credit DSA Underwriting" },
			{ code: "CTP", title: "RBI LAF (SDF/MSF), T-Bill Yields, 2024 AFS Norms, Forex CIRP & OIS/PV01", weightPct: 20, fintekproOverlapNote: "Overlaps NISM I FX & NISM IV IRD" },
			{ code: "DRA", title: "RBI Fair Practices (8 AM–7 PM), Anti-Harassment, Lok Adalat & Repossession", weightPct: 10, fintekproOverlapNote: "B2B Bank/NBFC Agency Seat Packs" },
		],
		subCourses: [
			{
				courseId: "iibf-jaiib",
				code: "JAIIB ALL",
				title: "IIBF JAIIB — All 4 Revised Papers (IE&IFS, PPB, AFM, RBWM)",
				shortTitle: "JAIIB (All 4)",
				examPattern: "4 Papers × 100 MCQs • 50% Pass • Zero Neg",
				proPlanCode: "iibf_jaiib_180d",
				priceInr: 999,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["All 4 Revised IIBF Papers", "Deterministic EMI, FOIR, DSCR & Bond Yield Calculators", "RBI 2026 PSL, CRR/SLR & DICGC Cheat Sheet"],
			},
			{
				courseId: "iibf-jaiib-ieifs",
				code: "JAIIB P1: IE&IFS",
				title: "JAIIB Paper 1 — Indian Economy & Indian Financial System (IE&IFS)",
				shortTitle: "JAIIB IE&IFS",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_jaiib_180d",
				priceInr: 999,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["GDP vs GVA, M1/M3 Broad Money & RBI Monetary Policy", "Call/Notice/Term Money & Financial Architecture", "Included in JAIIB 4-Paper Pass"],
			},
			{
				courseId: "iibf-jaiib-ppb",
				code: "JAIIB P2: PPB",
				title: "JAIIB Paper 2 — Principles & Practices of Banking (PPB)",
				shortTitle: "JAIIB PPB",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_jaiib_180d",
				priceInr: 999,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Garnishee vs IT Attachment Orders & Banker's General Lien", "RBI 2/8/10-Yr Re-KYC & NI Act §138 Rules", "Included in JAIIB 4-Paper Pass"],
			},
			{
				courseId: "iibf-jaiib-afm",
				code: "JAIIB P3: AFM",
				title: "JAIIB Paper 3 — Accounting & Financial Management (AFM Numericals)",
				shortTitle: "JAIIB AFM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_jaiib_180d",
				priceInr: 999,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["WDV/SLM Depreciation, BRS & Quick Ratio Worked Numericals", "Bond YTM, Capital Budgeting & Financial Statements", "Dedicated AFM Numerical Cheat Sheet"],
			},
			{
				courseId: "iibf-jaiib-rbwm",
				code: "JAIIB P4: RBWM",
				title: "JAIIB Paper 4 — Retail Banking & Wealth Management (RBWM)",
				shortTitle: "JAIIB RBWM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_jaiib_180d",
				priceInr: 999,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Quarterly EBLR Reset, FOIR/EMI Math & Reverse Mortgage §10(43)", "RBI Integrated Ombudsman (₹20L + ₹1L) & Wealth Products", "Included in JAIIB 4-Paper Pass"],
			},
			{
				courseId: "iibf-caiib",
				code: "CAIIB ALL",
				title: "IIBF CAIIB — All 4 Compulsory + 5 Elective Papers",
				shortTitle: "CAIIB (All)",
				examPattern: "4 Compulsory + 1 Elective • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RBI Basel III 11.5% CRAR+CCB & IRAC Provisioning", "ALM Duration Gap, Forex Cross-Rates & DCL", "All 4 Compulsory + 5 Electives Unlocked"],
			},
			{
				courseId: "iibf-caiib-abm",
				code: "CAIIB P1: ABM",
				title: "CAIIB Paper 1 — Advanced Bank Management (ABM)",
				shortTitle: "CAIIB ABM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Sampling 95% CI, Standard Error & R² Correlation Numericals", "Fund vs Non-Fund Credit (CCF) & HRM Foundations", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-caiib-bfm",
				code: "CAIIB P2: BFM",
				title: "CAIIB Paper 2 — Bank Financial Management (BFM Numericals)",
				shortTitle: "CAIIB BFM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["TT Buying/Selling Forex Arithmetic & Cross-Rates", "Basel III CET1/CRAR RWA & ALM NII Gap Numericals", "Dedicated BFM Formula Cheat Sheet"],
			},
			{
				courseId: "iibf-caiib-abfm",
				code: "CAIIB P3: ABFM",
				title: "CAIIB Paper 3 — Advanced Business & Financial Management (ABFM)",
				shortTitle: "CAIIB ABFM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Profitability Index, NPV/IRR & EBIT–EPS Indifference Point", "Mezzanine Finance, Valuation & Hybrid Instruments", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-caiib-brbl",
				code: "CAIIB P4: BRBL",
				title: "CAIIB Paper 4 — Banking Regulations & Business Laws (BRBL)",
				shortTitle: "CAIIB BRBL",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["BR Act §17 Reserves, Limitation Act (3-Yr DPN / 12-Yr Mortgage)", "Mandatory CERSAI §26D & SARFAESI §13(2) Enforcement", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-caiib-risk",
				code: "CAIIB ELEC: RISK",
				title: "CAIIB Elective — Risk Management (IRB, EL, ICAAP & RAROC)",
				shortTitle: "CAIIB Risk",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Expected Loss (PD × LGD × EAD) & Basel III Pillar 2 ICAAP", "RAROC vs Hurdle Rate & VaR/ES Calculators", "Most Popular CAIIB Elective"],
			},
			{
				courseId: "iibf-caiib-itdb",
				code: "CAIIB ELEC: IT&DB",
				title: "CAIIB Elective — Information Technology & Digital Banking",
				shortTitle: "CAIIB IT & DB",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RTGS/NEFT/IMPS/UPI Rails & PKI Digital Signatures", "RBI 3-Day Zero-Liability Unauthorized Fraud Rules", "High-Scoring CAIIB Elective"],
			},
			{
				courseId: "iibf-caiib-rural",
				code: "CAIIB ELEC: RURAL",
				title: "CAIIB Elective — Rural Banking (RRBs, SMF 10% & SHG Panchasutra)",
				shortTitle: "CAIIB Rural",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RRB 50:35:15 Shareholding & 10% Small/Marginal Farmer PSL", "SHG Panchasutra & DAY-NRLM Collateral-Free Limits", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-caiib-cb",
				code: "CAIIB ELEC: CB",
				title: "CAIIB Elective — Central Banking (Trilemma, Bagehot & RBI ECF)",
				shortTitle: "CAIIB Central Bank",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Mundell-Fleming Impossible Trinity & Bagehot's Dictum", "RBI Economic Capital Framework (5.5%–6.5% CRB)", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-caiib-hrm",
				code: "CAIIB ELEC: HRM",
				title: "CAIIB Elective — Human Resources Management (Appraisals, Kirkpatrick & POSH)",
				shortTitle: "CAIIB HRM",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_caiib_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Halo/Horns Appraisal Bias & Kirkpatrick 4-Level Training", "POSH Act 2013 Mandatory ICC (≥10 Employees)", "Included in CAIIB Pass"],
			},
			{
				courseId: "iibf-ccp",
				code: "IIBF CCP",
				title: "IIBF Certified Credit Professional (Working Capital & CMA Appraisal)",
				shortTitle: "Credit (CCP)",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_bundle_all",
				priceInr: 799,
				mrpInr: 2499,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["Nayak Turnover & Tandon Method II MPBF", "SMA-0/1/2 Early Warning & Drawing Power Math", "UCP 600 Letters of Credit & Security Creation"],
			},
			{
				courseId: "iibf-ctp",
				code: "IIBF CTP",
				title: "IIBF Certified Treasury Professional (G-Sec, Forex, OIS & ALM)",
				shortTitle: "Treasury (CTP)",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_bundle_all",
				priceInr: 799,
				mrpInr: 2499,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["RBI 2024 AFS Reserve Investment Master Direction", "T-Bill Yield, PV01/DV01 & SDF/MSF LAF Corridor", "Covered Interest Parity & MIBOR/SORR OIS"],
			},
			{
				courseId: "iibf-dra",
				code: "IIBF DRA",
				title: "IIBF Debt Recovery Agent (DRA) & BC/BF Compliance",
				shortTitle: "DRA / BC-BF",
				examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Neg",
				proPlanCode: "iibf_bundle_all",
				priceInr: 399,
				mrpInr: 1299,
				validityDays: 60,
				feebackEligible: false,
				highlights: ["RBI 8 AM–7 PM Calling Window & Fair Practices", "50/100-Hr Training Norms & Repossession Panchnama", "Lok Adalat ₹20L & Privacy Compliance"],
			},
		],
		freeStarterNismSlugs: ["series-vd-sif", "series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly issued IIBF syllabi and RBI master circulars. FintekPro Academy is not affiliated with or endorsed by IIBF.",
	},
	{
		slug: "ibbi",
		courseId: "ibbi-rv-sfa",
		proPlanCode: "ibbi_valuer_180d",
		name: "IBBI Valuation & Insolvency Suite (Registered Valuer SFA & LIE)",
		shortName: "IBBI Valuer",
		category: "banking_valuation",
		status: "live",
		tagline: "Premium Exam Prep for CAs, CFAs, CS & Finance Leaders — DCF/WACC, IVS & IBC 2016",
		description:
			"High-precision preparation for India's two premier statutory corporate-finance credentials: IBBI Registered Valuer (Securities or Financial Assets) and IBBI Limited Insolvency Examination — backed by our deterministic WACC/DCF & Option Greeks calculators.",
		governingBody: "IBBI (Insolvency & Bankruptcy Board of India)",
		examFormat: "100 Marks • 2 Hours • 60% Pass • −0.25 Negative Marking",
		priceFromInr: 2499,
		marketComparisonInr: 15000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 2",
		accentGradient: "from-slate-800 via-zinc-900 to-amber-950",
		badgeLabel: "LIVE • IBBI RV (SFA) & LIE",
		syllabusModules: [
			{ code: "VAL-1", title: "Valuation Approaches, IVS, FCFF/FCFE, WACC & Hamada Beta", weightPct: 30, fintekproOverlapNote: "Includes Live WACC/DCF Calculator" },
			{ code: "VAL-2", title: "Companies Act §247, DLOC/DLOM, Intangibles & Ind AS 102 ESOPs", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XV & Fin Modeling" },
			{ code: "IBC-1", title: "IBC 2016 CIRP (§4 ₹1Cr, §12 330d, §29A, §30 66% CoC Voting)", weightPct: 25, fintekproOverlapNote: "Latest IBC & NCLT/NCLAT Rulings" },
			{ code: "IBC-2", title: "Liquidation Waterfall (§53), PUFE Avoidance (§43/45) & MSME PPIRP", weightPct: 20, fintekproOverlapNote: "Watermarked Statutory Limits Sheet" },
		],
		subCourses: [
			{
				courseId: "ibbi-rv-sfa",
				code: "IBBI RV (SFA)",
				title: "IBBI Registered Valuer — Securities or Financial Assets (SFA)",
				shortTitle: "Valuer (SFA)",
				examPattern: "100 Marks • 2 Hours • 60% Pass • −0.25 Neg",
				proPlanCode: "ibbi_valuer_180d",
				priceInr: 2499,
				mrpInr: 15000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["FCFF/WACC, Hamada Beta & DLOC/DLOM Numericals", "Companies Act §247 & CIRP Reg 35 Two-Valuer Rule", "Ind AS 102 ESOP & Relief-from-Royalty Intangibles"],
			},
			{
				courseId: "ibbi-lie",
				code: "IBBI LIE",
				title: "IBBI Limited Insolvency Examination (IBC 2016)",
				shortTitle: "Insolvency (LIE)",
				examPattern: "100 Marks • 2 Hours • 60% Pass • −0.25 Neg",
				proPlanCode: "ibbi_valuer_180d",
				priceInr: 2499,
				mrpInr: 15000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["CIRP 180/270/330-Day Timelines & §29A Ineligibility", "§53 Liquidation Waterfall & §43/45 PUFE Look-Back", "MSME PPIRP (₹10L) & NCLT/NCLAT Appeal Windows"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly issued IBBI syllabi, IBC 2016, and Companies Act 2013 rules. FintekPro Academy is not affiliated with IBBI.",
	},
	{
		slug: "caia",
		courseId: "caia-l1",
		proPlanCode: "caia_l1_180d",
		name: "CAIA® Level 1 & Level 2 — Chartered Alternative Investment Analyst",
		shortName: "CAIA® L1 & L2",
		category: "global_designation",
		status: "live",
		tagline: "55% Direct Synergy with FintekPro's NISM XIX (AIF) & XXI (PMS) Flagship Series",
		description:
			"High-efficiency Indian disruptor prep for CAIA® Level 1 (PE/VC waterfalls, Hedge Funds, Real Assets, CDOs) and Level 2 (Endowment Model, KS-PME, Portable Alpha, Risk Parity, Private Credit & ODD).",
		governingBody: "CAIA Association",
		examFormat: "L1: 200 MCQs • L2: 100 MCQs + 3 CR Sets • Zero Negative Marking",
		priceFromInr: 2999,
		marketComparisonInr: 28000,
		validityLabel: "180–365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Level 1 & Level 2",
		accentGradient: "from-violet-800 via-fuchsia-900 to-slate-950",
		badgeLabel: "LIVE • SAVE 89% • L1 & L2",
		syllabusModules: [
			{ code: "PE/VC", title: "Private Equity, Venture Capital, J-Curve, Waterfalls & KS-PME", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XIX AIF Mega-Bundle" },
			{ code: "HF/PA", title: "Hedge Funds, Merger Arbitrage, Portable Alpha & Risk Parity", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XXI PMS & Cat-III AIF" },
			{ code: "RA/PC", title: "Real Assets, Direct Cap Valuation, Commodities & Private Credit", weightPct: 25, fintekproOverlapNote: "Backwardation/Contango + Floating-Rate Credit" },
			{ code: "SP/ODD", title: "Structured Products (CDOs), Operational Due Diligence & Ethics", weightPct: 25, fintekproOverlapNote: "Includes Portfolio & Greeks Calculators" },
		],
		subCourses: [
			{
				courseId: "caia-l1",
				code: "CAIA® LEVEL 1",
				title: "CAIA® Level 1 — Alternative Assets, Waterfalls & Quantitative Foundations",
				shortTitle: "CAIA® Level 1",
				examPattern: "200 MCQs • 4 Hours • CBT • Zero Neg",
				proPlanCode: "caia_l1_180d",
				priceInr: 2999,
				mrpInr: 28000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["PE/VC European Waterfalls & Appraisal Smoothing", "Hedge Funds, Commodities Roll Yield & CDO Tranches", "Bonus NISM XIX AIF & XXI PMS Question Banks"],
			},
			{
				courseId: "caia-l2",
				code: "CAIA® LEVEL 2",
				title: "CAIA® Level 2 — Institutional Allocation, Private Credit & ODD",
				shortTitle: "CAIA® Level 2",
				examPattern: "100 MCQs + 3 CR Sets • 4 Hours • Zero Neg",
				proPlanCode: "caia_combo_365d",
				priceInr: 3499,
				mrpInr: 32000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Yale Endowment Model, KS-PME & Portable Alpha", "Risk Parity & Floating-Rate Private Credit", "Hedge Fund Operational Due Diligence (ODD)"],
			},
		],
		freeStarterNismSlugs: ["series-xix-aif", "series-xxia-pms"],
		trademarkDisclaimer:
			"CAIA® is a registered trademark of the Chartered Alternative Investment Analyst Association. FintekPro Academy is an independent prep provider and is not affiliated with CAIA Association.",
	},
	{
		slug: "wealth",
		courseId: "cwm-india",
		proPlanCode: "cwm_india_180d",
		name: "CWM® & QPFP® India — Private Wealth & Personal Finance Designations",
		shortName: "CWM® & QPFP®",
		category: "global_designation",
		status: "live",
		tagline: "Built for Indian Private Bankers, Family Office RMs, MFDs & RIAs",
		description:
			"Dual Indian wealth-management track covering Chartered Wealth Manager (CWM® India — UHNI family offices, Private Trusts, LRS/FEMA, PMS HWM) and Qualified Personal Finance Professional (QPFP® — goal-based planning, protection, glide paths & debt optimization).",
		governingBody: "AAFM India / Indian Personal Finance Bodies",
		examFormat: "100 MCQs / Modular Assessments • Zero Negative Marking",
		priceFromInr: 1499,
		marketComparisonInr: 16000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 80,
		launchTarget: "Live Now • Wave 3",
		accentGradient: "from-amber-700 via-yellow-800 to-slate-950",
		badgeLabel: "LIVE • CWM® & QPFP® SUITE",
		syllabusModules: [
			{ code: "WM-1", title: "UHNI Core-Satellite Allocation, PMS High-Water Marks & REITs (90% NDCF)", weightPct: 25, fintekproOverlapNote: "Reuses NISM XXI-A & X-B" },
			{ code: "WM-2", title: "Private Family Trusts, Succession, Wills vs Nominee & Estate Structuring", weightPct: 25, fintekproOverlapNote: "Reuses NISM X-B Unit 4" },
			{ code: "WM-3", title: "Cross-Border Wealth, RBI LRS ($250k), FEMA & Behavioral Biases", weightPct: 25, fintekproOverlapNote: "Disposition Effect & Bias Audits" },
			{ code: "WM-4", title: "Personal Finance Ratios, Emergency Buffers, STP Glide Paths & Debt Math", weightPct: 25, fintekproOverlapNote: "Includes Deterministic TVM Calculator" },
		],
		subCourses: [
			{
				courseId: "cwm-india",
				code: "CWM® INDIA",
				title: "CWM® — Chartered Wealth Manager (India Private Wealth & Family Office)",
				shortTitle: "CWM® India",
				examPattern: "Level 1 & Level 2 Modular • Zero Neg",
				proPlanCode: "cwm_india_180d",
				priceInr: 2499,
				mrpInr: 16000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Family Office Core-Satellite & Private Trusts", "RBI LRS $250k, PMS HWM & SEBI 90% REIT NDCF", "80% Overlap with CFP® & NISM X-A/X-B"],
			},
			{
				courseId: "qpfp-india",
				code: "QPFP® INDIA",
				title: "QPFP® — Qualified Personal Finance Professional",
				shortTitle: "QPFP® India",
				examPattern: "100 MCQs • 2 Hours • Zero Neg",
				proPlanCode: "cwm_india_180d",
				priceInr: 1499,
				mrpInr: 9000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Goal-Based SIPs, Glide Paths & Inflation Math", "Term vs Endowment & Debt Avalanche Optimization", "Nominee vs Will Legal Clarity"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser", "series-xb-investment-adviser-l2", "series-xxia-pms"],
		trademarkDisclaimer:
			"CWM® is a registered mark of AAFM. FintekPro Academy is an independent educational prep platform and is not affiliated with AAFM India or any certifying body.",
	},
	{
		slug: "cmt",
		courseId: "cmt-l1",
		proPlanCode: "cmt_l1_180d",
		name: "CMT® Level 1, 2 & 3 — Chartered Market Technician Complete Prep",
		shortName: "CMT® L1–L3",
		category: "global_designation",
		status: "live",
		tagline: "Complete Technical Analysis Ladder — Dow Theory, Systems, Intermarket, VRP & RRG",
		description:
			"Full-ladder preparation for CMT® Level 1 (Dow Theory, RSI/MACD, Chart Targets, Breadth) and Level 2/3 (Walk-Forward Systems, Murphy Intermarket Cycles, Volatility Risk Premium, Calmar Ratio & RRG Rotation).",
		governingBody: "CMT Association",
		examFormat: "L1: 132 MCQs • L2: 170 MCQs • L3: Constructed Response • Zero Neg",
		priceFromInr: 2499,
		marketComparisonInr: 20000,
		validityLabel: "180–365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 45,
		launchTarget: "Live Now • L1, L2 & L3",
		accentGradient: "from-rose-800 via-red-900 to-slate-950",
		badgeLabel: "LIVE • CMT® L1, L2 & L3",
		syllabusModules: [
			{ code: "CMT-1", title: "Dow Theory, Primary Trends, Volume Confirmation & Polarity", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XV Ch 15" },
			{ code: "CMT-2", title: "Momentum Oscillators, Chart Targets, Breadth & RRG Quadrants", weightPct: 25, fintekproOverlapNote: "Worked Nifty & Sector Caselets" },
			{ code: "CMT-3", title: "Walk-Forward System Design, Volatility Risk Premium & Greeks", weightPct: 25, fintekproOverlapNote: "Includes Option Greeks Calculator" },
			{ code: "CMT-4", title: "Murphy Intermarket Cycles, Momentum Crashes & Calmar Risk Control", weightPct: 25, fintekproOverlapNote: "Watermarked TA Formula Sheet" },
		],
		subCourses: [
			{
				courseId: "cmt-l1",
				code: "CMT® LEVEL 1",
				title: "CMT® Level 1 — Classical Technical Analysis, Momentum & Breadth",
				shortTitle: "CMT® Level 1",
				examPattern: "132 MCQs • 2 Hours • CBT • Zero Neg",
				proPlanCode: "cmt_l1_180d",
				priceInr: 2499,
				mrpInr: 20000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Dow Theory, RSI/MACD Divergences & Head-and-Shoulders", "Bollinger Squeezes & Advance-Decline Breadth", "Relative Strength Ratio Charts"],
			},
			{
				courseId: "cmt-l2",
				code: "CMT® L2 & L3",
				title: "CMT® Level 2 & Level 3 — Systems, Intermarket, VRP & RRG Rotation",
				shortTitle: "CMT® L2 & L3",
				examPattern: "L2: 170 MCQs / L3: Essays • Zero Neg",
				proPlanCode: "cmt_combo_365d",
				priceInr: 3499,
				mrpInr: 28000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Walk-Forward Optimization & Calmar Ratio", "Murphy Intermarket Bond → Equity → Commodity Cycle", "Volatility Risk Premium (VRP) & RRG Quadrants"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst", "series-viii-derivatives"],
		trademarkDisclaimer:
			"CMT® and Chartered Market Technician® are registered marks of the CMT Association. FintekPro Academy is an independent study provider and is not affiliated with CMT Association.",
	},
	{
		slug: "ncfm",
		courseId: "ncfm-capital-market",
		proPlanCode: "ncfm_bundle_90d",
		name: "NSE Academy NCFM Suite (Capital Market, Derivatives, Technicals & Modeling)",
		shortName: "NCFM Suite",
		category: "global_designation",
		status: "live",
		tagline: "4 Popular NSE Academy Modules for Students, Traders & Dealing Desks",
		description:
			"Complete prep for NSE Academy's 4 most popular NCFM modules — Capital Market (Dealers), Derivatives Market (Dealers), Technical Analysis, and Financial Modeling — with authentic −0.25 negative-marked CBT mocks and formula cheat sheets.",
		governingBody: "NSE Academy (NCFM)",
		examFormat: "60 MCQs • 120 Min • 50%–60% Pass • −0.25 Negative Marking",
		priceFromInr: 399,
		marketComparisonInr: 1999,
		validityLabel: "90 Days All-4 Bundle",
		feebackEligible: false,
		overlapPctFromExisting: 75,
		launchTarget: "Live Now • 4 NCFM Modules",
		accentGradient: "from-orange-700 via-amber-800 to-slate-950",
		badgeLabel: "LIVE • 4 NCFM MODULES",
		syllabusModules: [
			{ code: "CM", title: "Capital Market (NEAT Price-Time, Circuit Breakers, T+1, VaR+ELM, ASM)", weightPct: 25, fintekproOverlapNote: "Overlaps NISM XI & VII" },
			{ code: "F&O", title: "Derivatives (Cost of Carry, Straddles, Greeks, Physical Delivery & OI)", weightPct: 25, fintekproOverlapNote: "Overlaps NISM VIII Derivatives" },
			{ code: "TA", title: "Technical Analysis (Candlesticks, ADX, Fibonacci 61.8% & Position Sizing)", weightPct: 25, fintekproOverlapNote: "Overlaps CMT® L1 & NISM XV" },
			{ code: "FM", title: "Financial Modeling (3-Statement Linkages, DCF/WACC, EV Bridge & Excel)", weightPct: 25, fintekproOverlapNote: "Includes Live WACC/DCF Calculator" },
		],
		subCourses: [
			{
				courseId: "ncfm-capital-market",
				code: "NCFM CM",
				title: "NCFM Capital Market (Dealers) Module",
				shortTitle: "Capital Market",
				examPattern: "60 MCQs • 120 Min • 50% Pass • −0.25 Neg",
				proPlanCode: "ncfm_bundle_90d",
				priceInr: 399,
				mrpInr: 999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["NEAT Price-Time Priority & Pre-Open Auction", "10%/15%/20% Circuit Breakers & NCL Short-Delivery Auction", "Free-Float Nifty 50 & ASM Surveillance"],
			},
			{
				courseId: "ncfm-derivatives",
				code: "NCFM F&O",
				title: "NCFM Derivatives Market (Dealers) Module",
				shortTitle: "Derivatives",
				examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Neg",
				proPlanCode: "ncfm_bundle_90d",
				priceInr: 399,
				mrpInr: 999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["Cost-of-Carry Pricing & Straddle Breakevens", "SPAN Margins, Option Greeks & Physical Delivery", "Open Interest Build-Up / Short-Covering Signals"],
			},
			{
				courseId: "ncfm-technical-analysis",
				code: "NCFM TA",
				title: "NCFM Technical Analysis Module",
				shortTitle: "Technicals",
				examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Neg",
				proPlanCode: "ncfm_bundle_90d",
				priceInr: 499,
				mrpInr: 1199,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["Candlesticks, Polarity & Fibonacci Retracements", "ADX Trend Strength & Fixed-Fractional Position Sizing", "Breakaway vs Exhaustion Gaps"],
			},
			{
				courseId: "ncfm-financial-modeling",
				code: "NCFM FM",
				title: "NCFM Financial Modeling Module",
				shortTitle: "Fin Modeling",
				examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Neg",
				proPlanCode: "ncfm_bundle_90d",
				priceInr: 599,
				mrpInr: 1499,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["3-Statement Depreciation Tax-Shield Linkages", "Gordon Growth DCF & EV-to-Equity Bridge", "Two-Way Excel Sensitivity & Interest Coverage"],
			},
		],
		freeStarterNismSlugs: ["series-viii-derivatives", "series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly available NSE Academy (NCFM) outlines. FintekPro Academy is not affiliated with NSE Academy.",
	},
	{
		slug: "practitioner",
		courseId: "prac-ria-compliance",
		proPlanCode: "prac_all_access_365d",
		name: "Applied Practitioner Bootcamps (RIA Compliance, HNI Tax/NRI, Credit DSA & Valuation)",
		shortName: "Practitioner",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Zero External Exam Fees • FintekPro Verified Certificates + 100% Partner Fee-Back",
		description:
			"Hands-on practitioner playbooks built for live Indian wealth advisors, CAs, credit DSAs, and equity analysts — covering SEBI RIA/RA registration & AI governance, HNI tax/estate/NRI/GIFT City structuring, RBI KFS/DSCR loan underwriting, and forensic NSE/BSE financial modeling.",
		governingBody: "FintekPro Academy (Verified Practitioner Credential)",
		examFormat: "30 Applied Case MCQs per Bootcamp • 70% Pass • Zero Neg • Digital Certificate",
		priceFromInr: 999,
		marketComparisonInr: 14999,
		validityLabel: "180–365 Days All-Access",
		feebackEligible: true,
		overlapPctFromExisting: 90,
		launchTarget: "Live Now • 4 Bootcamps",
		accentGradient: "from-emerald-800 via-green-900 to-slate-950",
		badgeLabel: "LIVE • 4 PRACTITIONER BOOTCAMPS",
		syllabusModules: [
			{ code: "RIA-OPS", title: "SEBI RIA/RA Practice (IAASB Deposits, CeFCoM, Ad Code, SMART ODR, AI Norms)", weightPct: 25, fintekproOverlapNote: "100% Partner Fee-Back Eligible" },
			{ code: "HNI-TAX", title: "HNI Tax-Gain Harvesting, NRI NRE/NRO/RNOR, GIFT City & Private Trusts", weightPct: 25, fintekproOverlapNote: "Budget 2026 & FEMA Compliant" },
			{ code: "DSA-CRD", title: "Credit & Loan DSA Underwriting (RBI LTV, DSCR, FOIR, CIBIL & KFS/APR)", weightPct: 25, fintekproOverlapNote: "Includes Live Credit Calculator" },
			{ code: "NSE-VAL", title: "Forensic NSE/BSE Valuation (CFO/EBITDA, Ind AS 116, Bank P/B-ROE, M&A)", weightPct: 25, fintekproOverlapNote: "Includes Live WACC/DCF Calculator" },
		],
		subCourses: [
			{
				courseId: "prac-ria-compliance",
				code: "RIA COMPLIANCE",
				title: "SEBI RIA / RA Practice & Compliance Masterclass",
				shortTitle: "RIA Compliance",
				examPattern: "30 Case MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "prac_all_access_365d",
				priceInr: 1999,
				mrpInr: 7999,
				validityDays: 365,
				feebackEligible: true,
				highlights: ["IAASB Deposit Slabs & ₹1.51L / 2.5% AUA Fee Caps", "Strict Advisory vs Distribution Segregation & PaRRVA", "SEBI AI/ML Governance & SMART ODR Audit Readiness"],
			},
			{
				courseId: "prac-hni-tax-nri",
				code: "HNI TAX & NRI",
				title: "Indian HNI Tax, Estate & NRI/FEMA Planning Bootcamp",
				shortTitle: "HNI Tax & NRI",
				examPattern: "30 Case MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "prac_all_access_365d",
				priceInr: 1999,
				mrpInr: 7999,
				validityDays: 365,
				feebackEligible: true,
				highlights: ["Annual ₹1.25L §112A Tax-Gain Harvesting & 15% Surcharge Cap", "NRE vs NRO Repatriation (15CA/15CB) & RNOR 2–3 Yr Shield", "GIFT City IFSCA Funds & §64 Clubbing Rules"],
			},
			{
				courseId: "prac-credit-dsa",
				code: "CREDIT DSA",
				title: "Credit & Loan DSA Underwriting Bootcamp",
				shortTitle: "Credit DSA",
				examPattern: "30 Case MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "prac_all_access_365d",
				priceInr: 999,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: true,
				highlights: ["RBI Home Loan LTV (90/80/75%) & Floating Prepayment Waiver", "SME DSCR, CMA Reading & Current Account Bounce Forensics", "RBI Key Fact Statement (KFS) & All-In APR Math"],
			},
			{
				courseId: "prac-fin-modeling",
				code: "NSE VALUATION",
				title: "Financial Modeling & Equity Valuation (NSE/BSE Filings)",
				shortTitle: "Fin Modeling",
				examPattern: "30 Case MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "prac_all_access_365d",
				priceInr: 2499,
				mrpInr: 9999,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Forensic CFO/EBITDA & Promoter Pledge Red Flags", "Ind AS 116 Lease Adjustments & Bank P/B-ROE Valuation", "ROIC vs WACC Spread & All-Stock M&A Accretion"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser", "series-xb-investment-adviser-l2", "series-xv-research-analyst"],
		trademarkDisclaimer:
			"FintekPro Verified Practitioner Certificates are proprietary continuing-education credentials issued by FintekPro Academy and do not replace statutory SEBI, IRDAI, RBI, or PFRDA registrations.",
	},
	{
		slug: "campus",
		courseId: "campus-capital-markets",
		proPlanCode: "campus_b2b_50seats",
		name: "Campus-to-Capital-Markets B2B Placement Track (MBA / BBA / B.Com)",
		shortName: "Campus B2B",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Turnkey College Placement Bundle: NISM XII + V-A + VIII + XV + Financial Modeling",
		description:
			"Institutional B2B placement-readiness suite for Indian universities, business schools, and AMC/broking campus cohorts — combining 4 high-demand NISM tracks, NSE Capital Markets, DuPont/Beta hedging drills, and buy-side/sell-side interview prep.",
		governingBody: "FintekPro Institutional B2B Academy",
		examFormat: "50-MCQ Placement Readiness Diagnostic + Full NISM/NCFM CBT Suite",
		priceFromInr: 14999,
		marketComparisonInr: 75000,
		validityLabel: "365 Days • 50 Institutional Seats",
		feebackEligible: false,
		overlapPctFromExisting: 95,
		launchTarget: "Live Now • B2B Seat Packs",
		accentGradient: "from-cyan-800 via-slate-900 to-emerald-950",
		badgeLabel: "LIVE • B2B COLLEGE SEAT PACKS",
		syllabusModules: [
			{ code: "CAP-1", title: "Indian Capital Markets, IPOs (ICDR), Mutual Funds & Direct vs Regular Plans", weightPct: 25, fintekproOverlapNote: "Bundles NISM XII + V-A" },
			{ code: "CAP-2", title: "Derivatives, Portfolio Beta Hedging & Fixed Income Duration Risk", weightPct: 25, fintekproOverlapNote: "Bundles NISM VIII + IV" },
			{ code: "CAP-3", title: "Equity Research, 3-Factor DuPont ROE & Financial Modeling Basics", weightPct: 25, fintekproOverlapNote: "Bundles NISM XV + NCFM FM" },
			{ code: "CAP-4", title: "Buy-Side vs Sell-Side Career & Placement Interview Readiness", weightPct: 25, fintekproOverlapNote: "50-Seat Campus Admin Dashboard" },
		],
		freeStarterNismSlugs: ["series-va-mutual-funds", "series-viii-derivatives", "series-xv-research-analyst"],
		trademarkDisclaimer:
			"Institutional campus training bundle by FintekPro Academy. Official NISM/NCFM examination registrations are completed separately by students with the respective bodies.",
	},
	{
		slug: "iii-fellowship",
		courseId: "iii-licentiate",
		proPlanCode: "iii_fellowship_180d",
		name: "III Insurance Career Ladder (Licentiate, AIII, FIII & IRDAI Surveyor SLA)",
		shortName: "III AIII / FIII",
		category: "indian_regulatory",
		status: "live",
		tagline: "Mandatory Promotion & Technical Track for LIC, PSU & Private Insurance Professionals",
		description:
			"Complete Insurance Institute of India (III) professional ladder covering Licentiate (IC-01/02/11), Associateship (AIII — Reinsurance Treaties, XoL, Marine & IBNR), Fellowship (FIII — Solvency 1.50, IFRS 17 CSM, VNB & ORSA), and IRDAI Surveyor & Loss Assessor (SLA).",
		governingBody: "Insurance Institute of India (III) / IRDAI",
		examFormat: "100 MCQs per Paper • 60% Pass • Zero Negative Marking",
		priceFromInr: 799,
		marketComparisonInr: 4999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 70,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-sky-800 via-cyan-900 to-slate-950",
		badgeLabel: "LIVE • LICENTIATE, AIII, FIII & SLA",
		syllabusModules: [
			{ code: "LIC", title: "III Licentiate (Proximate Cause, Paid-Up Value, Average Clause, Ombudsman ₹50L)", weightPct: 25, fintekproOverlapNote: "Builds on IRDAI IC-38 Suite" },
			{ code: "AIII", title: "III Associateship (Surplus Treaties, XoL, General Average, Combined Ratio, IBNR)", weightPct: 25, fintekproOverlapNote: "Overlaps Broker BQP Reinsurance" },
			{ code: "FIII", title: "III Fellowship (IRDAI Solvency 1.50, IFRS 17 CSM, VNB/APE, EoM & ORSA)", weightPct: 25, fintekproOverlapNote: "ALM Bond FRAs & Actuarial EV" },
			{ code: "SLA", title: "IRDAI Surveyor & Loss Assessor (§64UM Thresholds, IMT Depreciation, LOP & IIISLA)", weightPct: 25, fintekproOverlapNote: "2024 15-Day Survey TAT Norms" },
		],
		subCourses: [
			{
				courseId: "iii-licentiate",
				code: "LICENTIATE",
				title: "III Licentiate (IC-01 Principles, IC-02 Life, IC-11 General)",
				shortTitle: "Licentiate",
				examPattern: "100 MCQs • 2 Hours • 60% Pass • Zero Neg",
				proPlanCode: "iii_fellowship_180d",
				priceInr: 799,
				mrpInr: 2499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Proximate Cause, Indemnity, Average Clause & Contribution", "Life Paid-Up Value & Insurable Interest Timing", "₹50 Lakh Insurance Ombudsman Jurisdiction"],
			},
			{
				courseId: "iii-associateship",
				code: "AIII",
				title: "III Associateship (Reinsurance, Marine, Underwriting & IBNR)",
				shortTitle: "Associateship",
				examPattern: "Credit Papers • 60% Pass • Zero Neg",
				proPlanCode: "iii_fellowship_180d",
				priceInr: 1299,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Surplus Treaty Lines & Catastrophe XoL Layer Math", "Marine General Average & D&O Claims-Made Triggers", "Combined Ratio & IBNR Actuarial Reserves"],
			},
			{
				courseId: "iii-fellowship",
				code: "FIII",
				title: "III Fellowship (Solvency, IFRS 17, Embedded Value & ORSA)",
				shortTitle: "Fellowship",
				examPattern: "Fellowship Papers • 60% Pass • Zero Neg",
				proPlanCode: "iii_fellowship_180d",
				priceInr: 1499,
				mrpInr: 4999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["IRDAI 1.50 Solvency & EoM 30%/35% Caps", "IFRS 17 Contractual Service Margin (CSM) & VNB Margin", "ORSA Enterprise Risk & Life ALM Bond FRAs"],
			},
			{
				courseId: "irdai-sla",
				code: "SURVEYOR SLA",
				title: "IRDAI Insurance Surveyor & Loss Assessor (SLA — §64UM)",
				shortTitle: "Surveyor SLA",
				examPattern: "III Surveyor Exams • 60% Pass • Zero Neg",
				proPlanCode: "iii_fellowship_180d",
				priceInr: 999,
				mrpInr: 3499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["₹50k Motor / ₹1L Non-Motor Statutory Thresholds", "IMT Depreciation Slabs, Salvage & Fire LOP", "IIISLA Membership & 2024 15-Day Survey TAT"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly available III and IRDAI syllabi. FintekPro Academy is not affiliated with Insurance Institute of India or IRDAI.",
	},
	{
		slug: "regulatory-officers",
		courseId: "sebi-grade-a",
		proPlanCode: "reg_officers_180d",
		name: "Regulatory Officer Exams (SEBI Grade A, RBI Grade B, IFSCA & NABARD)",
		shortName: "SEBI / RBI Grade A-B",
		category: "banking_valuation",
		status: "live",
		tagline: "India's Premier Finance Officer Exams — 70% Overlap with NISM & IIBF Core Banks",
		description:
			"Focused Phase 1 & Phase 2 Paper 2 preparation for SEBI Grade A (General/Research), RBI Grade B (FM & ESI), and IFSCA/NABARD Grade A — covering Securities Laws, Costing, Companies Act, MPC Inflation, BoP/REER, PCA, GIFT City IFSC, and RIDF.",
		governingBody: "SEBI / RBI / IFSCA / NABARD",
		examFormat: "Objective + Descriptive CBT • −0.25 Negative Marking",
		priceFromInr: 1499,
		marketComparisonInr: 12000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 70,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-indigo-900 via-blue-950 to-slate-950",
		badgeLabel: "LIVE • SEBI A + RBI B + IFSCA",
		syllabusModules: [
			{ code: "SEBI-A", title: "SEBI Grade A (SEBI Act §15T, Costing BEP, Companies Act §68, Ind AS 115, LODR)", weightPct: 35, fintekproOverlapNote: "Overlaps NISM XV & IBBI" },
			{ code: "RBI-B", title: "RBI Grade B (MPC 4%±2%, Gini, REER, Primary Deficit, PCA & OB Management)", weightPct: 35, fintekproOverlapNote: "Overlaps IIBF JAIIB & CAIIB" },
			{ code: "IFSCA", title: "IFSCA GIFT City (Unified Powers, IBU CRR/SLR Exemption, §80LA & IIBX)", weightPct: 15, fintekproOverlapNote: "GIFT City IFSC Regulations" },
			{ code: "NABARD", title: "NABARD Grade A (RIDF PSL Shortfalls, KCC 4% MISS & Rural Refinance)", weightPct: 15, fintekproOverlapNote: "Includes Finance Calculators" },
		],
		subCourses: [
			{
				courseId: "sebi-grade-a",
				code: "SEBI GRADE A",
				title: "SEBI Grade A Officer (General & Research — Commerce, Costing, Laws & Finance)",
				shortTitle: "SEBI Grade A",
				examPattern: "Phase 1 & 2 Paper 2 • −0.25 Neg",
				proPlanCode: "reg_officers_180d",
				priceInr: 1499,
				mrpInr: 9999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["SEBI Act §15T/§15Z, LODR & Companies Act §68", "Costing BEP/MoS, Ind AS 115 & Commercial Paper", "Cross-linked NISM XV & IBBI Valuation Banks"],
			},
			{
				courseId: "rbi-grade-b",
				code: "RBI GRADE B",
				title: "RBI Grade B Officer (Finance & Management + Economic & Social Issues)",
				shortTitle: "RBI Grade B",
				examPattern: "Phase 2 FM + ESI • −0.25 Neg",
				proPlanCode: "reg_officers_180d",
				priceInr: 1499,
				mrpInr: 12000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["MPC 4%±2% CPI Target, Primary Deficit & REER", "RBI PCA Framework & Basel III Supervision", "Management & Organizational Behavior Core"],
			},
			{
				courseId: "ifsca-nabard-officer",
				code: "IFSCA / NABARD",
				title: "IFSCA & NABARD Grade A Officer (GIFT City IFSC & Rural Finance)",
				shortTitle: "IFSCA & NABARD",
				examPattern: "Phase 1 & 2 CBT • −0.25 Neg",
				proPlanCode: "reg_officers_180d",
				priceInr: 1299,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["IFSCA Unified Regulator, IBUs & §80LA Tax Holiday", "IIBX Bullion Exchange & GIFT City Funds", "NABARD RIDF & 4% KCC Prompt Repayment Scheme"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst", "series-vd-sif"],
		trademarkDisclaimer:
			"Independent educational exam preparation for public competitive examinations. FintekPro Academy is not affiliated with SEBI, RBI, IFSCA, or NABARD.",
	},
	{
		slug: "bfsi-compliance",
		courseId: "cams-aml",
		proPlanCode: "bfsi_compliance_180d",
		name: "BFSI Financial Crime, AML (CAMS®), SEBI CSCRF & DPDP Data Privacy",
		shortName: "AML / CSCRF / DPDP",
		category: "banking_valuation",
		status: "live",
		tagline: "High-Urgency Compliance Tracks for Banks, Brokers, AMCs, NBFCs & FinTechs",
		description:
			"Mandatory institutional compliance suite covering CAMS® & IIBF AML/KYC (FATF 40, PMLA 2002, FIU-IND CTR/STR, TBML), SEBI CSCRF 2024–2026 Cybersecurity (Market-SOC, 6-Hr CERT-In, S-BOM, CCI), and DPDP Act 2023 Data Privacy (SDFs, DPIAs & ₹250 Cr Penalty).",
		governingBody: "ACAMS / SEBI CSCRF / MeitY DPDP / FIU-IND",
		examFormat: "CAMS: 120 MCQs • CSCRF & DPDP: 30 Case MCQs • Zero Neg",
		priceFromInr: 1499,
		marketComparisonInr: 22000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-slate-900 via-red-950 to-zinc-950",
		badgeLabel: "LIVE • CAMS® + CSCRF + DPDP",
		syllabusModules: [
			{ code: "AML", title: "CAMS® & PMLA (Placement/Layering, FIU-IND ₹10L CTR/7d STR, TBML, PEPs & Sanctions)", weightPct: 40, fintekproOverlapNote: "Overlaps NISM XIV & IIBF" },
			{ code: "CSCRF", title: "SEBI CSCRF 2024–26 (Market-SOC, 6-Hr CERT-In Reporting, S-BOM, PAM/MFA & CCI)", weightPct: 30, fintekproOverlapNote: "Mandatory for All SEBI REs" },
			{ code: "DPDP", title: "DPDP Act 2023 (Data Fiduciary/Principal, §6 Consent, SDF DPO/DPIA & ₹250Cr Cap)", weightPct: 30, fintekproOverlapNote: "DPDP vs PMLA Lawful Retention" },
		],
		subCourses: [
			{
				courseId: "cams-aml",
				code: "CAMS® / AML",
				title: "CAMS® & IIBF AML/KYC Financial Crime Specialist",
				shortTitle: "CAMS® / AML",
				examPattern: "120 MCQs • 3.5 Hours • Zero Neg",
				proPlanCode: "bfsi_compliance_180d",
				priceInr: 2499,
				mrpInr: 22000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["FATF 40 Recs, PMLA §12 5-Yr Retention & FIU-IND CTR/STR", "Trade-Based Money Laundering & Wire Stripping", "PEP Enhanced Due Diligence & Sanctions Screening"],
			},
			{
				courseId: "sebi-cscrf",
				code: "SEBI CSCRF",
				title: "SEBI CSCRF Cybersecurity & Cyber Resilience Framework Bootcamp",
				shortTitle: "SEBI CSCRF",
				examPattern: "30 Applied Compliance MCQs • 70% Pass",
				proPlanCode: "bfsi_compliance_180d",
				priceInr: 1499,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Market-SOC (M-SOC) Onboarding & Cyber Capability Index", "6-Hour CERT-In/SEBI Reporting & S-BOM Inventory", "Zero-Trust PAM/MFA & RTO/RPO DR Testing"],
			},
			{
				courseId: "dpdp-bfsi",
				code: "DPDP ACT 2023",
				title: "DPDP Act 2023 Data Privacy & FinTech Compliance Officer",
				shortTitle: "DPDP Privacy",
				examPattern: "30 Applied Privacy MCQs • 70% Pass",
				proPlanCode: "bfsi_compliance_180d",
				priceInr: 1499,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["§6 Affirmative Consent & §9 Children's Data Rules", "SDF India-Based DPO, Independent Auditor & DPIAs", "₹250 Cr Penalty Schedule & PMLA Lawful Retention"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"CAMS® is a registered mark of ACAMS. FintekPro Academy is an independent training provider and is not affiliated with ACAMS, SEBI, FIU-IND, or MeitY.",
	},
	{
		slug: "global-accounting",
		courseId: "us-cma",
		proPlanCode: "global_accounting_365d",
		name: "Global Accounting & Tax Suite (US CMA®, US CPA®, ACCA® & GSTP / ITP)",
		shortName: "CMA / CPA / ACCA",
		category: "global_designation",
		status: "live",
		tagline: "Built for Big-4 GCCs, Corporate Finance Teams & Indian Tax Practitioners",
		description:
			"Comprehensive corporate accounting, audit, and statutory tax preparation covering US CMA® (IMA Parts 1 & 2), US CPA® Evolution (FAR/AUD/REG + Discipline), ACCA® (IFRS/SBR/FM/AFM), and Indian GSTP (NACIN) / ITP.",
		governingBody: "IMA / AICPA / ACCA / NACIN (CBIC)",
		examFormat: "Modular CBT Exams • Zero Negative Marking",
		priceFromInr: 1499,
		marketComparisonInr: 35000,
		validityLabel: "180–365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-emerald-900 via-teal-950 to-slate-950",
		badgeLabel: "LIVE • US CMA® + CPA® + ACCA® + GSTP",
		syllabusModules: [
			{ code: "CMA", title: "US CMA® (Variance Analysis, Balanced Scorecard, COSO, Marginal Costing & NPV/CCC)", weightPct: 25, fintekproOverlapNote: "Includes WACC/DCF Calculator" },
			{ code: "CPA", title: "US CPA® (US GAAP LIFO, ASC 740 DTL, ASC 842 Leases, Audit Risk Model & S-Corps)", weightPct: 25, fintekproOverlapNote: "Big-4 GCC Career Track" },
			{ code: "ACCA", title: "ACCA® (IAS 36 Impairment, IFRS 9 ECL, Modigliani-Miller, APV & IESBA Ethics)", weightPct: 25, fintekproOverlapNote: "IFRS & Strategic Fin Mgmt" },
			{ code: "GSTP", title: "GSTP & ITP India (Rule 88A IGST First, ₹5Cr E-Invoice, RCM, §44AB ₹10Cr & §44ADA)", weightPct: 25, fintekproOverlapNote: "Statutory Indian Tax Practice" },
		],
		subCourses: [
			{
				courseId: "us-cma",
				code: "US CMA®",
				title: "US CMA® — Certified Management Accountant (IMA Parts 1 & 2)",
				shortTitle: "US CMA®",
				examPattern: "2 Parts × (100 MCQs + 2 Essays) • 4 Hrs",
				proPlanCode: "global_accounting_365d",
				priceInr: 2999,
				mrpInr: 35000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Standard Costing Variances, COSO & Balanced Scorecard", "Special-Order Marginal Costing & NPV vs IRR", "Cash Conversion Cycle & WACC/DCF Calculators"],
			},
			{
				courseId: "us-cpa",
				code: "US CPA®",
				title: "US CPA® Evolution (FAR, AUD, REG + BAR / ISC / TCP)",
				shortTitle: "US CPA®",
				examPattern: "3 Core + 1 Discipline • 75/99 Pass",
				proPlanCode: "global_accounting_365d",
				priceInr: 3999,
				mrpInr: 45000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["US GAAP LIFO, ASC 740 Deferred Taxes & ASC 842 Leases", "Audit Risk Model (AR = IR × CR × DR)", "C-Corp vs S-Corp Pass-Through Federal Tax"],
			},
			{
				courseId: "acca-global",
				code: "ACCA®",
				title: "ACCA® — Applied Skills & Strategic Professional (IFRS, FM/AFM, SBR)",
				shortTitle: "ACCA®",
				examPattern: "13 Modular Papers • 50% Pass • CBE",
				proPlanCode: "global_accounting_365d",
				priceInr: 2999,
				mrpInr: 30000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["IAS 36 Recoverable Amount & IFRS 9 3-Stage ECL", "Modigliani-Miller Tax Shield & Adjusted Present Value (APV)", "Porter's Five Forces & IESBA Audit Independence"],
			},
			{
				courseId: "gstp-itp-india",
				code: "GSTP / ITP",
				title: "GST Practitioner (NACIN) & Income Tax Practitioner (ITP §288)",
				shortTitle: "GSTP / ITP",
				examPattern: "100 MCQs • 2.5 Hours • 50% Pass • Zero Neg",
				proPlanCode: "global_accounting_365d",
				priceInr: 1499,
				mrpInr: 6999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Rule 88A IGST-First ITC Utilization & RCM §9(3)", "₹40L/₹20L GST Thresholds & ₹5Cr E-Invoicing", "§44AB ₹10Cr Tax Audit & §44ADA ₹75L Presumptive Caps"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"CMA® (IMA), CPA® (AICPA), and ACCA® are registered trademarks of their respective global accounting bodies. FintekPro Academy is an independent study provider.",
	},
	{
		slug: "quant-algo",
		courseId: "algo-sebi-2026",
		proPlanCode: "quant_algo_180d",
		name: "Quant, Algo Trading (SEBI 2026), Actuarial ACET & Indian FinTech Architecture",
		shortName: "Algo / Actuarial / FinTech",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Modern Quantitative, Algorithmic & Digital Banking Tracks for Engineers & Quants",
		description:
			"Next-generation technical finance suite covering SEBI 2025–2026 Retail Algorithmic Trading (Algo IDs, Static IP, Greeks automation & Half-Kelly), Actuarial Foundations (IAI ACET & IFoA CM1/CS1), and Indian FinTech Architecture (Account Aggregator, UPI Credit Line, ONDC FS & RBI Digital Lending).",
		governingBody: "FintekPro Quant & FinTech Academy / IAI-IFoA Aligned",
		examFormat: "Applied Technical Assessments & ACET/CM1 Mocks • Zero Neg",
		priceFromInr: 1499,
		marketComparisonInr: 25000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-purple-900 via-indigo-950 to-slate-950",
		badgeLabel: "LIVE • ALGO + ACTUARIAL + FINTECH",
		syllabusModules: [
			{ code: "ALGO", title: "SEBI 2025–26 Retail Algo Rules, Look-Ahead Bias, Gamma-Theta, Kill-Switch & Kelly", weightPct: 35, fintekproOverlapNote: "Includes Option Greeks Calculator" },
			{ code: "ACT", title: "Actuarial Foundations (Force of Interest δ, Survival ₁₅p₄₀, Poisson, Credibility)", weightPct: 35, fintekproOverlapNote: "IAI ACET & IFoA CM1/CS1" },
			{ code: "FIN", title: "Indian FinTech Stack (Data-Blind AA, RBI 5% DLG, Credit Line on UPI, ONDC & e₹)", weightPct: 30, fintekproOverlapNote: "FinTech PM & Architect Track" },
		],
		subCourses: [
			{
				courseId: "algo-sebi-2026",
				code: "ALGO TRADING",
				title: "Quantitative & Algorithmic Trading (SEBI 2025–2026 Retail Algo Rules)",
				shortTitle: "Algo Trading",
				examPattern: "30 Quant & Compliance MCQs • 70% Pass",
				proPlanCode: "quant_algo_180d",
				priceInr: 1999,
				mrpInr: 25000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["SEBI Exchange Algo ID, Static IP & OPS Risk Checks", "Backtesting Look-Ahead Bias & Budget 2026 STT Friction", "Delta-Neutral Gamma/Theta, Kill-Switches & Half-Kelly"],
			},
			{
				courseId: "actuarial-acet",
				code: "ACTUARIAL ACET",
				title: "Actuarial Foundations (IAI ACET & IFoA CM1 / CS1 Core)",
				shortTitle: "Actuarial",
				examPattern: "70 MCQs (ACET) / Modular CM1-CS1 • Zero Neg",
				proPlanCode: "quant_algo_180d",
				priceInr: 1499,
				mrpInr: 12000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Force of Interest δ, Perpetuities & Equivalence Principle", "Life Tables, Survival Probabilities & Poisson Claims", "Bühlmann Credibility Theory & Deterministic TVM"],
			},
			{
				courseId: "fintech-india-arch",
				code: "FINTECH STACK",
				title: "Indian FinTech & Digital Banking Architecture (UPI, AA, ONDC & RBI)",
				shortTitle: "FinTech Stack",
				examPattern: "30 Architecture MCQs • 70% Pass",
				proPlanCode: "quant_algo_180d",
				priceInr: 1499,
				mrpInr: 10000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Data-Blind Account Aggregator (FIP/FIU) Architecture", "RBI Digital Lending Direct Flow & 5% DLG Cap", "Credit Line on UPI, ONDC Beckn APIs, PA Escrow & e₹"],
			},
		],
		freeStarterNismSlugs: ["series-viii-derivatives"],
		trademarkDisclaimer:
			"Independent quantitative, actuarial, and FinTech education by FintekPro Academy. Not affiliated with IAI, IFoA, NPCI, Sahamati, ONDC, or SEBI.",
	},
	{
		slug: "retail-investor",
		courseId: "sebi-investor-cert",
		proPlanCode: "retail_investor_90d",
		name: "Retail Investor & Personal Tax Academy (SEBI Investor, ITR-1/2/3 & Direct Bonds)",
		shortName: "Investor & ITR",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Jargon-Free Indian Investor Literacy, ITR Capital Gains Filing & Direct Fixed Income",
		description:
			"High-impact B2C investor education suite covering the SEBI Investor Certification Exam, ITR-1/2/3 & Capital Gains Filing (AIS/TIS, Schedule FA, §80 Loss Carry-Forward), and Smart Retail Fixed Income (SEBI OBPP ₹10k Bonds, RBI Retail Direct, SGBs & REITs).",
		governingBody: "FintekPro Investor Education / NISM Aligned",
		examFormat: "30–50 Applied Investor MCQs • Zero Negative Marking",
		priceFromInr: 299,
		marketComparisonInr: 2999,
		validityLabel: "90 Days All-3 Retail Pass",
		feebackEligible: false,
		overlapPctFromExisting: 85,
		launchTarget: "Live Now • Wave 5",
		accentGradient: "from-green-700 via-emerald-800 to-slate-950",
		badgeLabel: "LIVE • INVESTOR + ITR + BONDS",
		syllabusModules: [
			{ code: "SEBI-INV", title: "SEBI Investor Certification (Rule of 72, ASBA, 6-Level Riskometer, SCORES 2.0)", weightPct: 35, fintekproOverlapNote: "Safe Investing & Fraud Checks" },
			{ code: "ITR-CG", title: "ITR-1/2/3 & Capital Gains (AIS Reconciliation, Advance Tax, §80 Bar & Schedule FA)", weightPct: 35, fintekproOverlapNote: "Overlaps NISM XX Taxation" },
			{ code: "BONDS", title: "Direct Fixed Income (OBPP ₹10k NCDs, RBI Retail Direct, SGB §47(viic) & Bond Ladders)", weightPct: 30, fintekproOverlapNote: "Includes Bond Duration Calculator" },
		],
		subCourses: [
			{
				courseId: "sebi-investor-cert",
				code: "SEBI INVESTOR",
				title: "SEBI Investor Certification Examination (NISM Retail Literacy)",
				shortTitle: "SEBI Investor",
				examPattern: "50 MCQs • 60 Min • 50% Pass • Zero Neg",
				proPlanCode: "retail_investor_90d",
				priceInr: 299,
				mrpInr: 999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["Rule of 72, Diversification & 6-Level Riskometer", "IPO ASBA Safety & Verifying SEBI Registration", "SCORES 2.0 & SMART ODR Grievance Redressal"],
			},
			{
				courseId: "itr-capital-gains",
				code: "ITR & CAP GAINS",
				title: "ITR Filing & Capital Gains Masterclass (ITR-1/2/3, AIS & Schedule FA)",
				shortTitle: "ITR Filing",
				examPattern: "30 Applied Tax MCQs • 70% Pass",
				proPlanCode: "retail_investor_90d",
				priceInr: 499,
				mrpInr: 1999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["ITR-1 vs ITR-2 vs ITR-3 (Mandatory for F&O)", "AIS/TIS Reconciliation, Advance Tax & §80 Loss Rules", "US Stocks Schedule FA (₹10L Penalty) & Demat FIFO"],
			},
			{
				courseId: "retail-fixed-income",
				code: "DIRECT BONDS",
				title: "Smart Retail Fixed Income (Direct Bonds, G-Secs, SGBs & REITs)",
				shortTitle: "Direct Bonds",
				examPattern: "30 Applied Fixed-Income MCQs • 70% Pass",
				proPlanCode: "retail_investor_90d",
				priceInr: 499,
				mrpInr: 1999,
				validityDays: 90,
				feebackEligible: false,
				highlights: ["SEBI OBPP ₹10,000 NCDs & Zero-Fee RBI Retail Direct", "SGB 8-Yr Tax-Free Maturity & REIT Dividend Tax", "Credit Spread Analysis & 5-Year Bond Laddering"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds", "series-vd-sif"],
		trademarkDisclaimer:
			"Independent investor education by FintekPro Academy. Not affiliated with SEBI, NISM, RBI, or the Income Tax Department.",
	},
	{
		slug: "rera-infra",
		courseId: "rera-agent-cert",
		proPlanCode: "rera_infra_180d",
		name: "Real Estate (MahaRERA / State RERA) & Infrastructure Project Finance",
		shortName: "RERA & Infra PF",
		category: "indian_regulatory",
		status: "live",
		tagline: "Mandatory MahaRERA / State RERA Agent Licensing + PPP / HAM / InvIT Project Finance",
		description:
			"Dual real-asset suite covering statutory MahaRERA & State RERA Real Estate Agent licensing (70% escrow, Carpet Area, 10% booking cap, 5-yr defect liability) alongside Institutional Infrastructure Project Finance (NHAI HAM, LLCR/PLCR, P90 solar/wind sizing & NaBFID).",
		governingBody: "MahaRERA / State RERAs • NHAI / NaBFID Aligned",
		examFormat: "RERA: 50 MCQs (Zero Neg) • Infra PF: 30 Case MCQs (70% Pass)",
		priceFromInr: 499,
		marketComparisonInr: 4999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 50,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-amber-800 via-orange-900 to-slate-950",
		badgeLabel: "LIVE • RERA AGENT + INFRA PF",
		syllabusModules: [
			{ code: "RERA-1", title: "RERA Act 2016 (§3 >500m²/8 Units, §4 70% Escrow, §2(k) Carpet Area, §13 10% Cap)", weightPct: 30, fintekproOverlapNote: "Mandatory MahaRERA Agent Exam" },
			{ code: "RERA-2", title: "Agent Registration (§9/§10), Ad Compliance, 5-Yr Defect Liability & Penalties", weightPct: 20, fintekproOverlapNote: "State RERA Practice Drills" },
			{ code: "INFRA-1", title: "Non-Recourse SPV, TRA Cash Waterfall, 6-Mo DSRA, LLCR & PLCR Debt Sizing", weightPct: 25, fintekproOverlapNote: "Includes Live Credit/DSCR Calc" },
			{ code: "INFRA-2", title: "NHAI HAM (40%/60%), Renewable P90 vs P50 Sizing, InvITs & NaBFID DFI", weightPct: 25, fintekproOverlapNote: "Includes Live WACC/DCF Calc" },
		],
		subCourses: [
			{
				courseId: "rera-agent-cert",
				code: "RERA AGENT",
				title: "MahaRERA / State RERA Real Estate Agent Certification",
				shortTitle: "RERA Agent",
				examPattern: "50 MCQs • 60 Min • Zero Neg",
				proPlanCode: "rera_infra_180d",
				priceInr: 499,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["70% Project Escrow & §2(k) Standardized Carpet Area", "10% Booking Cap (§13) & 5-Yr Defect Liability (§14(3))", "Unregistered Project Ban & ₹10k/day Agent Penalties"],
			},
			{
				courseId: "infra-project-finance",
				code: "INFRA PF",
				title: "Infrastructure & Project Finance Modeling (PPP, HAM, P90 & InvITs)",
				shortTitle: "Infra Project Fin",
				examPattern: "30 Applied Case MCQs • 70% Pass",
				proPlanCode: "rera_infra_180d",
				priceInr: 1999,
				mrpInr: 9999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["LLCR, PLCR, TRA Cash Waterfall & 6-Month DSRA", "NHAI HAM 40%/60% Split & Renewable P90 Debt Sizing", "NaBFID Long-Tenor Infrastructure DFI Architecture"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to RERA Act 2016 and Indian PPP frameworks. FintekPro Academy is not affiliated with MahaRERA or any State RERA.",
	},
	{
		slug: "governance-forensic",
		courseId: "iica-independent-director",
		proPlanCode: "governance_forensic_180d",
		name: "Corporate Governance (IICA Independent Director) & Forensic Audit (CFE® / FAFD)",
		shortName: "Board ID & CFE®",
		category: "banking_valuation",
		status: "live",
		tagline: "Executive Boardroom & Forensic Suite — MCA Databank ID Exam, ACFE CFE® & ICAI FAIS",
		description:
			"High-impact executive and audit track covering the mandatory IICA Independent Director Proficiency Self-Assessment (Companies Act §149/§177 & LODR), CFE® Fraud Examination (Cressey Triangle, Skimming/Larceny, Digital Forensics), and Indian Forensic Accounting (Benford's Law, RBI RFA Diversion & SFIO).",
		governingBody: "IICA (MCA) / ACFE (CFE®) / ICAI FAIS Aligned",
		examFormat: "IICA: 50 MCQs (50% Pass) • CFE: 4×100 MCQs • Zero Neg",
		priceFromInr: 1499,
		marketComparisonInr: 18000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-zinc-800 via-slate-900 to-amber-950",
		badgeLabel: "LIVE • IICA ID + CFE® + FAFD",
		syllabusModules: [
			{ code: "IICA", title: "Independent Director Exam (§149 2×5-Yr Terms, LODR 17A 7-Cap, Reg 18/23 & §149(12))", weightPct: 35, fintekproOverlapNote: "Mandatory MCA Databank Test" },
			{ code: "CFE", title: "ACFE CFE® (Fraud Triangle, Skimming vs Larceny, Shell Vendors, Interviews & SHA-256)", weightPct: 35, fintekproOverlapNote: "Global Gold Standard Forensics" },
			{ code: "FAFD", title: "Indian Forensic Audit (Benford's Law, RBI RFA Diversion, SFIO §212 & CWIP Fraud)", weightPct: 30, fintekproOverlapNote: "ICAI FAIS & Bank Forensic Audits" },
		],
		subCourses: [
			{
				courseId: "iica-independent-director",
				code: "IICA ID",
				title: "IICA Independent Director Proficiency Exam (MCA Databank)",
				shortTitle: "Independent Dir",
				examPattern: "50 MCQs • 75 Min • 50% Pass • Zero Neg",
				proPlanCode: "governance_forensic_180d",
				priceInr: 1499,
				mrpInr: 6999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Companies Act §149 Tenure, Schedule IV & §149(12) Shield", "SEBI LODR Reg 17A Directorship Caps & Reg 23 Material RPTs", "Audit Committee 2/3 ID Composition Drills"],
			},
			{
				courseId: "cfe-fraud-examiner",
				code: "CFE®",
				title: "CFE® — Certified Fraud Examiner Prep (ACFE 4 Sections)",
				shortTitle: "CFE® Fraud",
				examPattern: "4 Sections × 100 MCQs • 75% Pass • Zero Neg",
				proPlanCode: "governance_forensic_180d",
				priceInr: 2499,
				mrpInr: 18000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Cressey Fraud Triangle & ACFE Fraud Tree", "Skimming vs Larceny, Shell Billing & Channel Stuffing", "Outside-In Interviewing & SHA-256 Digital Chain of Custody"],
			},
			{
				courseId: "forensic-audit-india",
				code: "FAFD INDIA",
				title: "Indian Forensic Accounting & Fraud Detection (ICAI FAIS / RBI / SFIO)",
				shortTitle: "Forensic India",
				examPattern: "30 Applied Forensic MCQs • 70% Pass",
				proPlanCode: "governance_forensic_180d",
				priceInr: 1499,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Benford's Law (30.1% vs 4.6%) & GST Circular Trading", "RBI Red Flagged Accounts (RFA) Fund Diversion & Siphoning", "SFIO §212 Exclusive Jurisdiction & CWIP Capitalization Fraud"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"CFE® is a registered mark of ACFE. FintekPro Academy is an independent prep provider and is not affiliated with IICA, MCA, ACFE, or ICAI.",
	},
	{
		slug: "trade-treasury",
		courseId: "cdcs-trade-finance",
		proPlanCode: "trade_treasury_180d",
		name: "Trade Finance (CDCS®), Indian EXIM / FEMA & Global Corporate Treasury (AFP CTP®)",
		shortName: "CDCS® & Treasury",
		category: "banking_valuation",
		status: "live",
		tagline: "Built for Bank Trade Desks, EXIM CFOs & MNC Corporate Treasurers",
		description:
			"Specialized institutional trade and liquidity suite covering CDCS®/CSDG® (UCP 600, ISBP 821, Incoterms 2020, URDG 758), Indian EXIM & FEMA Compliance (EDPMS/IDPMS, PCFC, Trade Credit, MTT, EEFC), and AFP CTP® Global Corporate Treasury (Notional Pooling, 2/10 Net 30, ISO 20022 & RAROC).",
		governingBody: "LIBF / ICC / AFP / RBI FEMA Aligned",
		examFormat: "CDCS: 100 MCQs • CTP: 170 MCQs • Zero Negative Marking",
		priceFromInr: 1499,
		marketComparisonInr: 24000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-blue-900 via-teal-950 to-slate-950",
		badgeLabel: "LIVE • CDCS® + EXIM/FEMA + CTP®",
		syllabusModules: [
			{ code: "CDCS", title: "UCP 600 (5-Day Art 14b, 21-Day Art 14c, Clean B/L), Incoterms 2020 & URDG 758", weightPct: 40, fintekproOverlapNote: "Overlaps IIBF CCP UCP 600" },
			{ code: "EXIM", title: "Indian FEMA Export/Import (9-Mo EDPMS, IDPMS, PCFC, Buyer's Credit, MTT & EEFC)", weightPct: 30, fintekproOverlapNote: "AD-Category I Bank Rules" },
			{ code: "CTP", title: "Global Corporate Treasury (Notional Pooling, SLY Policy, FX Exposure, ISO 20022)", weightPct: 30, fintekproOverlapNote: "Overlaps IIBF CTP & NISM I FX" },
		],
		subCourses: [
			{
				courseId: "cdcs-trade-finance",
				code: "CDCS® / CSDG®",
				title: "CDCS® & CSDG® Trade Finance Specialist (UCP 600, Incoterms 2020 & URDG 758)",
				shortTitle: "CDCS® Trade",
				examPattern: "100 MCQs • 3 Hours • 70% Pass • Zero Neg",
				proPlanCode: "trade_treasury_180d",
				priceInr: 2499,
				mrpInr: 20000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["UCP 600 Art 14 5-Banking-Day & 21-Day Presentation Rules", "Incoterms 2020 CIF ICC(C) vs CIP ICC(A) Upgrade", "Confirmed LCs, Clean B/L & URDG 758 Extend-or-Pay"],
			},
			{
				courseId: "exim-fema-india",
				code: "EXIM / FEMA",
				title: "Indian EXIM & FEMA Trade Finance Compliance (EDPMS / IDPMS / PCFC)",
				shortTitle: "EXIM / FEMA",
				examPattern: "30 Applied FEMA MCQs • 70% Pass",
				proPlanCode: "trade_treasury_180d",
				priceInr: 1499,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["9-Month Export Realization (EDPMS) & IDPMS BoE Matching", "PCFC Natural FX Hedging & Buyer's Credit Caps", "Merchanting Trade (9m/4m) & EEFC Monthly Conversion"],
			},
			{
				courseId: "afp-ctp-global",
				code: "AFP CTP®",
				title: "AFP CTP® — Global Corporate Treasury & Liquidity Management",
				shortTitle: "AFP CTP®",
				examPattern: "170 MCQs • 4 Hours • CBT • Zero Neg",
				proPlanCode: "trade_treasury_180d",
				priceInr: 2499,
				mrpInr: 24000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Notional Pooling vs ZBA Sweeps & 37.24% Trade Credit Math", "SLY Investment Policy & Transaction/Translation FX Risk", "ISO 20022 MX XML & Relationship Bank RAROC"],
			},
		],
		freeStarterNismSlugs: ["series-vd-sif"],
		trademarkDisclaimer:
			"CDCS® (LIBF/ICC) and CTP® (AFP) are registered marks of their respective bodies. FintekPro Academy is an independent study provider.",
	},
	{
		slug: "climate-carbon",
		courseId: "garp-scr",
		proPlanCode: "climate_carbon_180d",
		name: "Climate Risk (GARP SCR®) & Indian Carbon Markets (CCTS / Green Finance)",
		shortName: "SCR® & Carbon",
		category: "global_designation",
		status: "live",
		tagline: "Natural Companion to FRM® & CFA® ESG — NGFS Scenarios, PCAF, EU CBAM & India CCTS",
		description:
			"Cutting-edge sustainability and climate risk suite covering GARP's Sustainability & Climate Risk (SCR®) certificate alongside India's Carbon Credit Trading Scheme (CCTS — BEE/CERC/Grid-India), RBI Green Deposits, and Transition Finance.",
		governingBody: "GARP (SCR®) / BEE-CERC India CCTS Aligned",
		examFormat: "SCR: 80 MCQs (3 Hrs) • CCTS: 30 Case MCQs • Zero Neg",
		priceFromInr: 1999,
		marketComparisonInr: 20000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-emerald-900 via-green-950 to-slate-950",
		badgeLabel: "LIVE • GARP SCR® + INDIA CCTS",
		syllabusModules: [
			{ code: "SCR-1", title: "Physical (Acute vs Chronic) & Transition Risks, NGFS Scenarios & ISSB S1/S2", weightPct: 35, fintekproOverlapNote: "Overlaps CFA® ESG & FRM®" },
			{ code: "SCR-2", title: "PCAF Scope 3 Cat 15 Financed Emissions, Carbon Tax vs ETS & EU CBAM", weightPct: 30, fintekproOverlapNote: "Bank Loan-Book Climate VaR" },
			{ code: "CCTS-1", title: "India CCTS (BEE/CERC/Grid-India), GHG Intensity CCCs & Additionality", weightPct: 20, fintekproOverlapNote: "India's PAT → CCTS Market" },
			{ code: "CCTS-2", title: "RBI Green Deposits Assurance, 500 GW 2030 Target & Transition Finance", weightPct: 15, fintekproOverlapNote: "Net Zero 2070 Roadmap" },
		],
		subCourses: [
			{
				courseId: "garp-scr",
				code: "GARP SCR®",
				title: "GARP SCR® — Sustainability and Climate Risk Certificate",
				shortTitle: "GARP SCR®",
				examPattern: "80 MCQs • 3 Hours • CBT • Zero Neg",
				proPlanCode: "climate_carbon_180d",
				priceInr: 2499,
				mrpInr: 20000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["NGFS Orderly / Disorderly / Hot House Scenarios", "ISSB S2 4 Pillars & PCAF Scope 3 Financed Emissions", "EU CBAM Impact on Indian Steel, Aluminum & Cement"],
			},
			{
				courseId: "india-ccts-carbon",
				code: "INDIA CCTS",
				title: "Indian Carbon Credit Trading Scheme (CCTS) & Transition Finance",
				shortTitle: "India CCTS",
				examPattern: "30 Applied Carbon/ESG MCQs • 70% Pass",
				proPlanCode: "climate_carbon_180d",
				priceInr: 1499,
				mrpInr: 7999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["BEE / CERC / Grid-India Governance & Emission Intensity CCCs", "Additionality, Permanence & Article 6 Carbon Integrity", "RBI Green Deposits Verification & Hard-to-Abate Transition Finance"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"GARP® and SCR® are registered trademarks of the Global Association of Risk Professionals. FintekPro Academy is not affiliated with GARP, BEE, or CERC.",
	},
	{
		slug: "cross-border-gcc",
		courseId: "cisi-uk-uae",
		proPlanCode: "cross_border_gcc_365d",
		name: "Cross-Border GCC & NRI Licensing (CISI UK/UAE, US Enrolled Agent & FINRA SIE/65)",
		shortName: "CISI / US EA / FINRA",
		category: "global_designation",
		status: "live",
		tagline: "Built for Dubai DIFC / Abu Dhabi ADGM, London & US-Tax / Brokerage GCCs in India",
		description:
			"International licensing suite tailored for Indian finance professionals serving global GCCs or relocating abroad — covering CISI (UK FCA / DIFC / ADGM IOC & Wealth + UCITS), US Enrolled Agent (IRS SEE Parts 1–3, Circular 230 & FBAR), and FINRA SIE / Series 65.",
		governingBody: "CISI (UK/UAE) / IRS (US EA) / FINRA & NASAA",
		examFormat: "CISI: 50–100 MCQs • US EA: 3×100 MCQs • SIE/65: 75/130 MCQs • Zero Neg",
		priceFromInr: 2499,
		marketComparisonInr: 30000,
		validityLabel: "365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-sky-900 via-indigo-950 to-slate-950",
		badgeLabel: "LIVE • CISI + US EA + FINRA SIE/65",
		syllabusModules: [
			{ code: "CISI", title: "CISI UK/UAE (DIFC DFSA, ADGM FSRA, FCA Consumer Duty, CASS, DvP & Ireland UCITS)", weightPct: 35, fintekproOverlapNote: "UAE & UK Wealth/Ops Track" },
			{ code: "US-EA", title: "US Enrolled Agent (Form 1040, §1091 Wash Sale, K-1 Basis, §179, Circular 230 & FBAR)", weightPct: 35, fintekproOverlapNote: "Big-4 & US-Tax Outsourcing" },
			{ code: "FINRA", title: "FINRA SIE & Series 65 (SIPC $500k, IA ABC Test, SEC $110M, Form ADV, Reg T & §28(e))", weightPct: 30, fintekproOverlapNote: "US Brokerage & Cross-Border RIA" },
		],
		subCourses: [
			{
				courseId: "cisi-uk-uae",
				code: "CISI UK / UAE",
				title: "CISI Wealth & Operations (UK FCA, Dubai DIFC & Abu Dhabi ADGM)",
				shortTitle: "CISI UK/UAE",
				examPattern: "50–100 MCQs • 70% Pass • Zero Neg",
				proPlanCode: "cross_border_gcc_365d",
				priceInr: 2499,
				mrpInr: 22000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["DIFC DFSA & ADGM FSRA Common Law Wealth Licensing", "FCA Consumer Duty, CASS Segregation & DvP Settlement", "Ireland UCITS ETFs (0% US Estate Tax, 15% WHT) & MAR"],
			},
			{
				courseId: "us-ea-irs",
				code: "US EA (IRS)",
				title: "US Enrolled Agent (IRS SEE Parts 1, 2 & 3 — Circular 230 & FBAR)",
				shortTitle: "US EA (IRS)",
				examPattern: "3 Parts × 100 MCQs • 3.5 Hrs • Zero Neg",
				proPlanCode: "cross_border_gcc_365d",
				priceInr: 2999,
				mrpInr: 30000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Form 1040, 61-Day §1091 Wash Sales & K-1 Basis Hurdles", "§179 vs Bonus Depreciation & Unlimited Circular 230 Rights", "FBAR $10k FinCEN 114 & FATCA Reporting for US NRIs"],
			},
			{
				courseId: "finra-sie-65",
				code: "FINRA SIE / 65",
				title: "FINRA SIE & Series 65 (US Securities & Investment Adviser Law)",
				shortTitle: "FINRA SIE/65",
				examPattern: "SIE: 75 MCQs • Series 65: 130 MCQs • Zero Neg",
				proPlanCode: "cross_border_gcc_365d",
				priceInr: 2499,
				mrpInr: 20000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["SIPC $500k Protection, Reg T 50% & $25k PDT Rule", "Investment Adviser ABC Test & SEC $110M Registration", "Form ADV 48-Hr Brochure Rule & §28(e) Soft Dollars"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent exam preparation aligned to publicly published CISI, IRS SEE, FINRA SIE, and NASAA Series 65 outlines. FintekPro Academy is not affiliated with CISI, IRS, FINRA, or NASAA.",
	},
	{
		slug: "vc-ma-deals",
		courseId: "startup-vc-captable",
		proPlanCode: "vc_ma_deals_180d",
		name: "Venture Capital, Startup Cap Tables & India M&A / LBO Dealmaking",
		shortName: "VC & M&A / LBO",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "End-to-End Indian Deal Structuring — CCPS, ESOPs, FEMA FDI, SEBI SAST & CCI",
		description:
			"Practitioner dealmaking suite for founders, angel/VC analysts, investment bankers, and corporate lawyers — covering Startup Valuation, Cap Tables, Liquidation Preferences, Anti-Dilution, Indian ESOP Tax, SEBI SAST 25% Open Offers, CCI ₹2,000 Cr DVT, and LBO mechanics.",
		governingBody: "FintekPro Investment Banking & VC Academy",
		examFormat: "30 Applied Deal-Structuring MCQs per Track • 70% Pass • Digital Certificate",
		priceFromInr: 1999,
		marketComparisonInr: 25000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-fuchsia-900 via-purple-950 to-slate-950",
		badgeLabel: "LIVE • VC CAP TABLES + M&A/LBO",
		syllabusModules: [
			{ code: "VC-1", title: "Pre/Post-Money Dilution, ESOP Pool Shuffle, 1x Non-Participating vs Participating CCPS", weightPct: 25, fintekproOverlapNote: "Worked Series A Cap Tables" },
			{ code: "VC-2", title: "Broad-Based Weighted Avg Anti-Dilution, Dual-Stage ESOP Tax & FEMA FC-GPR", weightPct: 25, fintekproOverlapNote: "FEMA NDI Valuation Floor" },
			{ code: "MA-1", title: "SEBI SAST (25% Trigger / 26% Open Offer), CCI ₹2,000 Cr DVT & Tax-Neutral §2(1B)", weightPct: 25, fintekproOverlapNote: "Overlaps IBBI Valuation" },
			{ code: "LBO-1", title: "LBO IRR Levers, Indian Bank Funding Curbs (HoldCo NCDs/AIFs) & Slump Sale (§50B)", weightPct: 25, fintekproOverlapNote: "Includes WACC/DCF Calculator" },
		],
		subCourses: [
			{
				courseId: "startup-vc-captable",
				code: "VC & CAPTABLE",
				title: "Startup Valuation, Cap Tables, CCPS/ESOPs & FEMA FDI Structuring",
				shortTitle: "Startup & VC",
				examPattern: "30 Applied VC MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "vc_ma_deals_180d",
				priceInr: 1999,
				mrpInr: 14999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Pre/Post-Money Math, ESOP Shuffles & Liquidation Preferences", "Weighted-Avg vs Full Ratchet Anti-Dilution Mechanics", "Indian ESOP Dual Taxation & FEMA NDI FC-GPR Rules"],
			},
			{
				courseId: "ma-lbo-india",
				code: "M&A / LBO",
				title: "India M&A, Private Equity & LBO Deal Execution (SAST, CCI & §50B)",
				shortTitle: "M&A & LBO",
				examPattern: "30 Applied M&A/LBO MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "vc_ma_deals_180d",
				priceInr: 2499,
				mrpInr: 25000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["SEBI SAST 25% Open Offer & CCI ₹2,000 Cr Deal Value Threshold", "Tax-Neutral Mergers (§2(1B) 75%) & Slump Sales (§50B)", "LBO IRR Drivers & Indian NBFC/Credit AIF Deal Structuring"],
			},
		],
		freeStarterNismSlugs: ["series-xix-aif", "series-xv-research-analyst"],
		trademarkDisclaimer:
			"Proprietary investment-banking and venture-capital practitioner education by FintekPro Academy.",
	},
	{
		slug: "ai-finance-tools",
		courseId: "genai-python-finance",
		proPlanCode: "ai_finance_tools_180d",
		name: "GenAI, Python, SQL & CFO Power BI Automation for Finance Professionals",
		shortName: "AI, Python & BI",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Zero-Hallucination RAG Research, Python/SQL Analytics & Automated CFO MIS Dashboards",
		description:
			"Hands-on modern finance toolkit for equity analysts, risk quants, RIAs, and CFO teams — covering RAG + deterministic Python/BigQuery pipelines under SEBI AI & DPDP guardrails alongside modern Excel (`XIRR`/Power Query), Power BI Star Schemas, DAX measures, and FAST standards.",
		governingBody: "FintekPro AI & Analytics Academy",
		examFormat: "30 Applied Technical MCQs per Track • 70% Pass • Digital Certificate",
		priceFromInr: 1499,
		marketComparisonInr: 18000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 6",
		accentGradient: "from-cyan-900 via-teal-950 to-slate-950",
		badgeLabel: "LIVE • GENAI + PYTHON + POWER BI",
		syllabusModules: [
			{ code: "GENAI", title: "RAG Filing Analysis, Zero-Hallucination Math, FinBERT & SEBI/DPDP PII Masking", weightPct: 30, fintekproOverlapNote: "FASP-AI v1.0 Governance Aligned" },
			{ code: "PY-SQL", title: "Python (pandas/NumPy √252 Vol), SQL Window Functions & Reproducible Seeds", weightPct: 25, fintekproOverlapNote: "Audit-Ready Financial Pipelines" },
			{ code: "EXCEL", title: "Modern Excel (`XIRR`, `XLOOKUP`, Power Query Unpivot & FAST Color Standards)", weightPct: 25, fintekproOverlapNote: "Automated Tally/ERP Ingestion" },
			{ code: "PBI", title: "Power BI Star Schema, Dynamic Ratio DAX Measures & Board EBITDA Bridges", weightPct: 20, fintekproOverlapNote: "CFO MIS Dashboard Engineering" },
		],
		subCourses: [
			{
				courseId: "genai-python-finance",
				code: "AI & PYTHON",
				title: "Python, SQL & GenAI for Equity Research, Risk & SEBI-Compliant Advisory",
				shortTitle: "GenAI & Python",
				examPattern: "30 Applied AI/Quant MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "ai_finance_tools_180d",
				priceInr: 1999,
				mrpInr: 18000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RAG with PDF Citations + Deterministic Python Calculation Layer", "pandas √252 Volatility & BigQuery SQL Window Functions", "PII Masking, FinBERT Sentiment & Reproducible Audit Seeds"],
			},
			{
				courseId: "excel-powerbi-cfo",
				code: "CFO BI / EXCEL",
				title: "Financial Excel, Power Query, DAX & Automated CFO MIS Dashboards",
				shortTitle: "Excel & Power BI",
				examPattern: "30 Applied BI MCQs • 70% Pass • Digital Certificate",
				proPlanCode: "ai_finance_tools_180d",
				priceInr: 1499,
				mrpInr: 12000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["XIRR Irregular Cash Flows & Power Query Trial-Balance Unpivot", "Power BI Star Schema & Dynamic DAX Margin Measures", "Board-Ready EBITDA Waterfall Bridges & FAST Color Coding"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Proprietary applied technology and financial analytics education by FintekPro Academy.",
	},
	{
		slug: "commodities-agri",
		courseId: "commodity-hedging",
		proPlanCode: "commodities_agri_180d",
		name: "Commodity Hedging (MCX / LME / IIBX) & Agri-Warehouse Finance (e-NWR / WDRA)",
		shortName: "Commodities & Agri",
		category: "indian_regulatory",
		status: "live",
		tagline: "Corporate Bullion/Energy Hedging + WDRA e-NWR Pledge & FPO Rural Credit",
		description:
			"End-to-end physical commodity and agricultural finance suite covering MCX/LME/IIBX corporate hedging (Basis Risk, Gold Metal Loans, 3:2:1 Crack Spreads, Ind AS 109) and WDRA e-NWR Warehouse Receipt Lending (RBI ₹75L PSL, MTM margin calls & NABSanrakshan FPO guarantees).",
		governingBody: "MCX / LME / WDRA / NABARD Aligned",
		examFormat: "30 Applied MCQs per Track • 70% Pass • Zero Negative Marking",
		priceFromInr: 1299,
		marketComparisonInr: 9999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-yellow-800 via-amber-900 to-slate-950",
		badgeLabel: "LIVE • MCX/LME + WDRA e-NWR",
		syllabusModules: [
			{ code: "COMM-1", title: "Commodity Basis Risk, Gold Metal Loans (GML), 3:2:1 Crack Spreads & LME Prompt Dates", weightPct: 30, fintekproOverlapNote: "Extends NISM XVI Commodities" },
			{ code: "COMM-2", title: "Ind AS 109 Cash Flow Hedge Accounting & RBI Overseas Hedging Rules", weightPct: 20, fintekproOverlapNote: "Corporate Treasury Hedging" },
			{ code: "AGRI-1", title: "WDRA e-NWR (NERL/CCRL), RBI ₹75L Agriculture PSL & Daily MTM Margin Calls", weightPct: 30, fintekproOverlapNote: "Post-Harvest Pledge Lending" },
			{ code: "AGRI-2", title: "NABARD / SFAC FPO Credit Guarantee (₹2Cr), Shelf-Life & DLTC Scale of Finance", weightPct: 20, fintekproOverlapNote: "Rural & Agri-Bankers Suite" },
		],
		subCourses: [
			{
				courseId: "commodity-hedging",
				code: "COMM-HEDGE",
				title: "Corporate Commodity Hedging (Bullion, Energy & Base Metals — MCX / LME / IIBX)",
				shortTitle: "Commodity Hedge",
				examPattern: "30 Applied Hedging MCQs • 70% Pass",
				proPlanCode: "commodities_agri_180d",
				priceInr: 1499,
				mrpInr: 9999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Basis Risk, Gold Metal Loans (GML) & 3:2:1 Crack Spreads", "LME 3-Month Rolling Prompt Dates & Ind AS 109 OCI", "RBI Overseas Commodity Hedging Underlying Rules"],
			},
			{
				courseId: "agri-enwr-finance",
				code: "AGRI / e-NWR",
				title: "Agri-Finance, WDRA e-NWR Warehouse Receipt Lending & FPO Credit",
				shortTitle: "Agri e-NWR",
				examPattern: "30 Applied Agri-Credit MCQs • 70% Pass",
				proPlanCode: "commodities_agri_180d",
				priceInr: 1299,
				mrpInr: 6999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["WDRA Statutory e-NWRs & RBI ₹75L Agriculture PSL", "Daily MTM Margin Calls & Commodity Shelf-Life Rules", "NABARD / SFAC FPO ₹2Cr Credit Guarantee & DLTC Scale"],
			},
		],
		freeStarterNismSlugs: ["series-viii-derivatives"],
		trademarkDisclaimer:
			"Independent commodity and agricultural finance education by FintekPro Academy. Not affiliated with MCX, LME, WDRA, or NABARD.",
	},
	{
		slug: "internal-audit-erm",
		courseId: "cia-internal-auditor",
		proPlanCode: "internal_audit_erm_180d",
		name: "Internal Audit (CIA® — IIA) & BFSI Operational Resilience / RBI IT Outsourcing",
		shortName: "CIA® & Ops ERM",
		category: "banking_valuation",
		status: "live",
		tagline: "Global #1 Internal Audit Credential + RBI 2023 IT Outsourcing & ISO 22301/31000",
		description:
			"Built for internal auditors, chief risk officers, and Big-4 GCC audit teams — covering all 3 IIA CIA® Parts (Global Internal Audit Standards, Three Lines Model, QAIP, 5 Cs) and BFSI Operational Resilience (RBI 2023 IT Outsourcing, MTPD/RTO, Cloud Concentration & Leading KRIs).",
		governingBody: "IIA (CIA®) / RBI IT Outsourcing / ISO 22301-31000",
		examFormat: "CIA: 3 Parts (125/100/100 MCQs) • Ops Resilience: 30 MCQs • Zero Neg",
		priceFromInr: 1999,
		marketComparisonInr: 26000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-slate-800 via-blue-950 to-zinc-950",
		badgeLabel: "LIVE • CIA® (IIA) + RBI OPS RESILIENCE",
		syllabusModules: [
			{ code: "CIA-1", title: "IIA Global Standards, Dual Reporting (Board/CEO), Three Lines Model & 1-Yr Cooling-Off", weightPct: 35, fintekproOverlapNote: "Overlaps CFE® & SEBI Audit" },
			{ code: "CIA-2", title: "Risk-Based Audit Planning, Residual Risk, 5-Yr QAIP External Assessment & 5 Cs", weightPct: 25, fintekproOverlapNote: "Parts 1, 2 & 3 Core" },
			{ code: "OPS-1", title: "RBI 2023 IT Outsourcing (Board Accountability, Right-to-Audit & Exit Strategy)", weightPct: 20, fintekproOverlapNote: "Mandatory for Banks & NBFCs" },
			{ code: "OPS-2", title: "ISO 22301 (BIA/MTPD/RTO), ISO 31000 ERM, Cloud Concentration & Leading KRIs", weightPct: 20, fintekproOverlapNote: "Overlaps SEBI CSCRF" },
		],
		subCourses: [
			{
				courseId: "cia-internal-auditor",
				code: "CIA® (IIA)",
				title: "CIA® — Certified Internal Auditor (IIA Parts 1, 2 & 3)",
				shortTitle: "CIA® (IIA)",
				examPattern: "3 Parts × 100–125 MCQs • Zero Neg",
				proPlanCode: "internal_audit_erm_180d",
				priceInr: 2499,
				mrpInr: 26000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["IIA Dual Reporting, Three Lines Model & 1-Yr Objectivity Rule", "Residual Risk Planning & 5-Yr External QAIP Standard", "5 Cs Audit Findings & Evidence Quality"],
			},
			{
				courseId: "bfsi-ops-resilience",
				code: "BFSI OPS-RES",
				title: "BFSI Operational Resilience, ISO 31000 ERM & RBI IT Outsourcing (2023)",
				shortTitle: "Ops Resilience",
				examPattern: "30 Applied Resilience MCQs • 70% Pass",
				proPlanCode: "internal_audit_erm_180d",
				priceInr: 1499,
				mrpInr: 9999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RBI 2023 IT Outsourcing Accountability & Right-to-Audit", "ISO 22301 BIA / MTPD / RTO & Cloud Concentration Risk", "Risk Appetite vs Tolerance & Leading KRIs"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"CIA® is a registered trademark of The Institute of Internal Auditors (IIA). FintekPro Academy is an independent prep provider and is not affiliated with IIA or ISO.",
	},
	{
		slug: "securitization-credit",
		courseId: "securitization-colending",
		proPlanCode: "securitization_credit_180d",
		name: "Indian Securitization (PTCs), RBI Co-Lending & Corporate Credit Rating Analysis",
		shortName: "PTC & Credit Rating",
		category: "banking_valuation",
		status: "live",
		tagline: "Structured Debt Capital Markets — RBI 2021 PTC/DA, CLM 80/20 & CRISIL/ICRA Ratings",
		description:
			"Deep institutional debt-markets track covering RBI 2021 Securitization Directions (MRR 5%/10%, MHP, PTC vs Direct Assignment, True Sale & EIS waterfalls), RBI Bank–NBFC Co-Lending (20% NBFC retention), and Corporate/Sovereign Credit Rating Analysis (BBB− cut-off, FFO/Debt, SEBI (CE) vs (SO) & Structural Subordination).",
		governingBody: "RBI Securitization / SEBI CRA / Institutional DCM",
		examFormat: "30 Structured-Credit MCQs per Track • 70% Pass • Digital Certificate",
		priceFromInr: 1999,
		marketComparisonInr: 18000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-indigo-900 via-slate-900 to-cyan-950",
		badgeLabel: "LIVE • PTC/CO-LENDING + CREDIT RATING",
		syllabusModules: [
			{ code: "SEC-1", title: "RBI 2021 Securitization (MRR 5%/10%, MHP 3–6m, True Sale & EIS/Cash Collateral)", weightPct: 30, fintekproOverlapNote: "NBFC & Treasury DCM Core" },
			{ code: "SEC-2", title: "PTC vs Direct Assignment (Zero CE Rule) & RBI Bank–NBFC Co-Lending (20%/80%)", weightPct: 20, fintekproOverlapNote: "Overlaps IIBF CCP" },
			{ code: "CRA-1", title: "Rating Scales (BBB− Floor / Fallen Angels), FFO/Debt, Liquidity Walls & Sovereign Pillars", weightPct: 25, fintekproOverlapNote: "Includes Bond & Credit Calcs" },
			{ code: "CRA-2", title: "SEBI (CE) vs (SO) Suffixes, Parent Support & HoldCo Structural Subordination Notching", weightPct: 25, fintekproOverlapNote: "CRISIL / ICRA / S&P Methodology" },
		],
		subCourses: [
			{
				courseId: "securitization-colending",
				code: "PTC / CO-LEND",
				title: "Indian Securitization (PTCs / DA) & RBI Co-Lending (CLM 1 & 2)",
				shortTitle: "PTC & Co-Lending",
				examPattern: "30 Structured-Credit MCQs • 70% Pass",
				proPlanCode: "securitization_credit_180d",
				priceInr: 1999,
				mrpInr: 14999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["RBI MRR (5%/10%), MHP & Bankruptcy-Remote True Sale", "PTC Credit Enhancement (EIS) vs Direct Assignment (Zero CE)", "RBI Bank–NBFC Co-Lending 20% Minimum Retention"],
			},
			{
				courseId: "credit-rating-analysis",
				code: "CREDIT RATING",
				title: "Corporate & Sovereign Credit Rating Methodology (CRISIL / ICRA / S&P)",
				shortTitle: "Credit Ratings",
				examPattern: "30 Applied Credit MCQs • 70% Pass",
				proPlanCode: "securitization_credit_180d",
				priceInr: 1999,
				mrpInr: 14999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["BBB− Investment Grade Cut-Off & FFO/Total Debt Ratios", "SEBI (CE) vs (SO) Suffixes & Standalone Rating Disclosure", "Liquidity Refinancing Walls & HoldCo Structural Notching"],
			},
		],
		freeStarterNismSlugs: ["series-vd-sif"],
		trademarkDisclaimer:
			"Independent structured-credit and credit-rating education by FintekPro Academy. Not affiliated with CRISIL, ICRA, CARE, S&P, Moody's, or RBI.",
	},
	{
		slug: "step-family-office",
		courseId: "step-trust-estate",
		proPlanCode: "step_family_office_365d",
		name: "UHNI Trust & Estate Law (STEP®) & Indian Family Business / CSR Governance",
		shortName: "STEP® & Family Office",
		category: "global_designation",
		status: "live",
		tagline: "Global UHNI Succession Gold Standard — Trusts, DIFC/ADGM Foundations, §135 CSR & SSE",
		description:
			"Premier UHNI wealth-structuring suite covering STEP® International Trust & Estate Management (Three Certainties, Letters of Wishes, DIFC/ADGM Foundations, DIFC Wills & Indian §161/§164 tax) alongside Indian Family Business Governance (Three-Circle Model, SFO vs MFO, §135 CSR & Social Stock Exchange ZCZP).",
		governingBody: "STEP® / DIFC-ADGM / SEBI SSE Aligned",
		examFormat: "Modular Trust, Estate & Governance Case Assessments • Zero Neg",
		priceFromInr: 2499,
		marketComparisonInr: 30000,
		validityLabel: "365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 70,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-amber-900 via-yellow-950 to-slate-950",
		badgeLabel: "LIVE • STEP® TRUSTS + FAMILY OFFICE",
		syllabusModules: [
			{ code: "STEP-1", title: "Common Law Trusts (Three Certainties, Letters of Wishes, Sham Risk & Impartiality)", weightPct: 30, fintekproOverlapNote: "Overlaps CWM® & CFP® Estate" },
			{ code: "STEP-2", title: "DIFC/ADGM Foundations, Non-Muslim UAE Wills & Indian Trust Tax (§161 vs §164 MMR)", weightPct: 25, fintekproOverlapNote: "Cross-Border UHNI Structuring" },
			{ code: "FAM-1", title: "Three-Circle Governance, Family Constitutions, Next-Gen Induction & SFO vs MFO", weightPct: 25, fintekproOverlapNote: "₹250Cr+ Family Office Economics" },
			{ code: "CSR-SSE", title: "Companies Act §135 (2% CSR), §12AB/§80G Foundations & Social Stock Exchange (ZCZP)", weightPct: 20, fintekproOverlapNote: "Overlaps NISM XXIII SSE" },
		],
		subCourses: [
			{
				courseId: "step-trust-estate",
				code: "STEP® TRUSTS",
				title: "STEP® International Trust & Estate Management (DIFC / ADGM / India)",
				shortTitle: "STEP® Trusts",
				examPattern: "Modular Trust & Estate Cases • Zero Neg",
				proPlanCode: "step_family_office_365d",
				priceInr: 2999,
				mrpInr: 30000,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Three Certainties, Non-Binding Letters of Wishes & Sham Risk", "DIFC/ADGM Orphan Foundations & Non-Muslim DIFC Wills", "Indian Specific (§161) vs Discretionary (§164 MMR) Trust Tax"],
			},
			{
				courseId: "family-business-csr",
				code: "FAMILY & CSR",
				title: "Indian Family Business Governance, Philanthropy (§135 CSR) & SSE",
				shortTitle: "Family & CSR",
				examPattern: "30 Applied Governance MCQs • 70% Pass",
				proPlanCode: "step_family_office_365d",
				priceInr: 1999,
				mrpInr: 14999,
				validityDays: 365,
				feebackEligible: false,
				highlights: ["Harvard Three-Circle Governance & Next-Gen Induction", "§135 Mandatory 2% CSR Thresholds & §12AB/§80G Tax Rules", "SEBI Social Stock Exchange (SSE) ₹1,000 ZCZP Instruments"],
			},
		],
		freeStarterNismSlugs: ["series-xb-investment-adviser-l2"],
		trademarkDisclaimer:
			"STEP® is a registered trademark of the Society of Trust and Estate Practitioners. FintekPro Academy is an independent study provider and is not affiliated with STEP.",
	},
	{
		slug: "singapore-apac-wealth",
		courseId: "sg-mas-cmfas",
		proPlanCode: "singapore_apac_365d",
		name: "Singapore MAS CMFAS, Variable Capital Companies (VCCs) & APAC Private Banking",
		shortName: "Singapore MAS / VCC",
		category: "global_designation",
		status: "live",
		tagline: "APAC Private Banking & Family Office Hub — MAS 13O/13U, VCCs, SFA AI & STRO AML",
		description:
			"Dedicated APAC wealth-management preparation for Indian bankers and fund managers expanding to Singapore — covering Umbrella VCC statutory ring-fencing, MAS Section 13O (S$20M) & 13U (S$50M) Family Office incentives, SFA Accredited Investor opt-in, FAA Balanced Scorecard, STRO AML, and India–Singapore DTAA substance.",
		governingBody: "MAS / IBF Singapore Aligned",
		examFormat: "Modular CMFAS / APAC Wealth MCQs • 75% Pass • Zero Neg",
		priceFromInr: 2499,
		marketComparisonInr: 25000,
		validityLabel: "365 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-red-900 via-rose-950 to-slate-950",
		badgeLabel: "LIVE • MAS CMFAS + VCC + 13O/13U",
		syllabusModules: [
			{ code: "VCC", title: "Umbrella VCC Statutory Ring-Fencing, Flexible NAV Redemptions & Register Privacy", weightPct: 30, fintekproOverlapNote: "Overlaps NISM XIX AIF" },
			{ code: "13O-13U", title: "MAS Section 13O (S$20M) & 13U (S$50M) SFO Tax Schemes & Local Deployment", weightPct: 25, fintekproOverlapNote: "APAC Family Office Hub" },
			{ code: "SFA-FAA", title: "SFA Accredited Investor Opt-In (S$2M/S$1M/S$300k) & FAA Balanced Scorecard", weightPct: 25, fintekproOverlapNote: "Overlaps CISI & CWM®" },
			{ code: "AML-TAX", title: "MAS Notice 626 / STRO Reporting & India–Singapore DTAA / GAAR Substance", weightPct: 20, fintekproOverlapNote: "Cross-Border Fund Structuring" },
		],
		freeStarterNismSlugs: ["series-xix-aif", "series-xxia-pms"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly available MAS, SFA/FAA, and IBF outlines. FintekPro Academy is not affiliated with MAS or IBF Singapore.",
	},
	{
		slug: "vda-rwa-compliance",
		courseId: "vda-rwa-india",
		proPlanCode: "vda_rwa_180d",
		name: "Digital Assets, India VDA Tax (§115BBH / §194S), FIU-IND & RWA Tokenization",
		shortName: "VDA Tax & RWA",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Compliant VDA Taxation, PMLA VASP / Travel Rule & Institutional Tokenized Bonds",
		description:
			"Compliance-first digital asset track for Indian CAs, compliance officers, and treasury architects — covering §115BBH 30% flat tax (no loss set-off), §194S 1% TDS, FIU-IND VASP registration, FATF Rec 16 Travel Rule, 1:1 regulated stablecoin reserves, and institutional RWA tokenization (Project Guardian/BUIDL).",
		governingBody: "FintekPro Digital Assets Compliance Academy",
		examFormat: "30 Applied Compliance MCQs • 70% Pass • Digital Certificate",
		priceFromInr: 1499,
		marketComparisonInr: 12000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-violet-900 via-slate-900 to-indigo-950",
		badgeLabel: "LIVE • VDA TAX + FIU-IND + RWA",
		syllabusModules: [
			{ code: "VDA-TAX", title: "Section 115BBH (30% Flat, Zero Loss Set-Off) & Section 194S (1% TDS Thresholds)", weightPct: 35, fintekproOverlapNote: "Overlaps NISM XX & ITR" },
			{ code: "FIU-AML", title: "FIU-IND VASP Reporting Entity Registration, PMLA 2002 & FATF Rec 16 Travel Rule", weightPct: 30, fintekproOverlapNote: "Overlaps CAMS® AML" },
			{ code: "RWA-STB", title: "Institutional RWA Tokenization (24×7 Atomic DvP) & 1:1 Regulated Stablecoin Reserves", weightPct: 35, fintekproOverlapNote: "MAS Guardian / MiCA Standards" },
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Strictly educational compliance and taxation training by FintekPro Academy. Does not constitute legal, tax, or investment advice on Virtual Digital Assets.",
	},
	{
		slug: "advisor-growth-behavior",
		courseId: "behavioral-finance-india",
		proPlanCode: "advisor_growth_180d",
		name: "Behavioral Finance & Scaling a ₹100 Cr+ Indian MFD / RIA Wealth Practice",
		shortName: "Behavioral & ₹100Cr+",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Eliminate the 2%–4% Investor Behavior Gap & Scale Recurring Trail AUM to ₹100 Cr+",
		description:
			"Growth and psychology playbook built exclusively for Indian MFDs, RIAs, and private bankers — pairing Kahneman-Tversky Prospect Theory, Behavior Gap coaching, and IPS emotional inoculation with ₹100 Cr+ AUM trail economics, 80/20 client segmentation, book valuation (3%–5% AUM), and compliance tech automation.",
		governingBody: "FintekPro Partner Growth Academy",
		examFormat: "30 Applied Advisory MCQs per Track • 70% Pass • 100% Partner Fee-Back",
		priceFromInr: 1499,
		marketComparisonInr: 15000,
		validityLabel: "180 Days Pro Pass (100% Fee-Back)",
		feebackEligible: true,
		overlapPctFromExisting: 85,
		launchTarget: "Live Now • Wave 7",
		accentGradient: "from-emerald-700 via-teal-900 to-slate-950",
		badgeLabel: "LIVE • BEHAVIORAL + ₹100Cr+ SCALE",
		syllabusModules: [
			{ code: "BEH-1", title: "Prospect Theory (2.5× Loss Aversion), Behavior Gap (2%–4% Drag) & Recency Bias", weightPct: 25, fintekproOverlapNote: "Kahneman & Thaler Applied" },
			{ code: "BEH-2", title: "Anchoring Reframing, Positive Goal Bucketing & Calm-Market IPS Pre-Commitment", weightPct: 25, fintekproOverlapNote: "Stop Panic SIP Redemptions" },
			{ code: "SCALE-1", title: "₹100 Cr Trail Economics (₹75L/yr), ₹50L/mo SIP Multipliers & 80/20 Segmentation", weightPct: 25, fintekproOverlapNote: "100% Partner Fee-Back Eligible" },
			{ code: "SCALE-2", title: "Practice Valuation Multiples (3%–5% AUM), Open Architecture & Tech Automation", weightPct: 25, fintekproOverlapNote: "FintekPro Partner Flywheel" },
		],
		subCourses: [
			{
				courseId: "behavioral-finance-india",
				code: "BEHAV-FIN",
				title: "Applied Behavioral Finance & HNI Client Coaching (Indian Advisors)",
				shortTitle: "Behavioral Fin",
				examPattern: "30 Applied Advisory MCQs • 70% Pass",
				proPlanCode: "advisor_growth_180d",
				priceInr: 1499,
				mrpInr: 9999,
				validityDays: 180,
				feebackEligible: true,
				highlights: ["2.5× Loss Aversion & Closing the 2%–4% Behavior Gap", "Anchoring Reframing & Positive Goal-Bucket Mental Accounting", "Calm-Market IPS Drawdown Pre-Commitment Playbooks"],
			},
			{
				courseId: "scale-wealth-practice",
				code: "SCALE-100CR",
				title: "Building & Scaling a ₹100 Cr+ Indian MFD / RIA Wealth Practice",
				shortTitle: "Scale ₹100Cr+",
				examPattern: "30 Practice-Management MCQs • 70% Pass",
				proPlanCode: "advisor_growth_180d",
				priceInr: 1999,
				mrpInr: 15000,
				validityDays: 180,
				feebackEligible: true,
				highlights: ["₹100 Cr AUM Trail Math & 10-Yr SIP Book Compounding", "Pareto 80/20 Client Tiering & Multi-Product Wallet Share", "ARN/RIA Book Valuation Multiples & Digital Tech Automation"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds", "series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Proprietary practice-management and behavioral-finance training by FintekPro Academy.",
	},
	{
		slug: "microfinance-sfb",
		courseId: "rbi-mfi-sfb",
		proPlanCode: "microfinance_sfb_180d",
		name: "RBI Microfinance (NBFC-MFI), Small Finance Banks & UCB Governance",
		shortName: "MFI & SFB Regs",
		category: "indian_regulatory",
		status: "live",
		tagline: "RBI 2022 Microfinance MD (₹3L Cap, 50% FOIR), SFB 75% PSL & UCB 4-Tier Norms",
		description:
			"Comprehensive financial-inclusion regulatory suite for NBFC-MFI, Small Finance Bank, and Urban Cooperative Bank officers — covering the ₹3L collateral-free household threshold, 50% cross-lender FOIR cap, MFIN/Sa-Dhan SRO guardrails, SFB 75% PSL / 50% ≤₹25L mandates, and UCB Tier 1–4 CRAR.",
		governingBody: "RBI / MFIN & Sa-Dhan SRO Aligned",
		examFormat: "30 Applied Regulatory MCQs • 70% Pass • Zero Negative Marking",
		priceFromInr: 999,
		marketComparisonInr: 5999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-teal-800 via-emerald-950 to-slate-950",
		badgeLabel: "LIVE • MFI + SFB + UCB 4-TIER",
		syllabusModules: [
			{ code: "MFI-1", title: "RBI 2022 Microfinance MD (₹3L Household Cap, 50% Cross-Lender FOIR & KFS)", weightPct: 35, fintekproOverlapNote: "Includes Credit/FOIR Calculator" },
			{ code: "MFI-2", title: "NBFC-MFI 75% Qualifying Assets, Risk-Based Pricing & MFIN/Sa-Dhan 3-Lender Cap", weightPct: 25, fintekproOverlapNote: "SRO Indebtedness Guardrails" },
			{ code: "SFB-UCB", title: "SFB (75% PSL / 50% ≤₹25L / 15% CRAR) & UCB 4-Tier Regulatory Framework", weightPct: 40, fintekproOverlapNote: "Overlaps IIBF JAIIB & CCP" },
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent regulatory training aligned to publicly issued RBI Master Directions and SRO guidelines. Not affiliated with RBI, MFIN, or Sa-Dhan.",
	},
	{
		slug: "municipal-public-finance",
		courseId: "muni-bonds-vgf",
		proPlanCode: "muni_public_fin_180d",
		name: "Municipal Bonds (SEBI ILMDS), State Development Loans & Public-Private VGF",
		shortName: "Muni Bonds & VGF",
		category: "indian_regulatory",
		status: "live",
		tagline: "ULB AA/AA+ Escrow Waterfalls, AMRUT Grants, RBI SDLs, DEA VGF & NIIF",
		description:
			"India's public-finance debt-markets track covering SEBI ILMDS Municipal Debt Securities (property-tax escrow, IPA/SFA/DSRA), MoHUA AMRUT grants, Pooled Finance (TNUDF), RBI State Development Loans (SDLs), DEA Viability Gap Funding (VGF), and NIIF sovereign co-investment.",
		governingBody: "SEBI ILMDS / MoHUA / DEA / RBI Aligned",
		examFormat: "30 Public-Finance MCQs • 70% Pass • Zero Negative Marking",
		priceFromInr: 1299,
		marketComparisonInr: 7999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-sky-900 via-blue-950 to-slate-950",
		badgeLabel: "LIVE • MUNI BONDS + SDLs + VGF",
		syllabusModules: [
			{ code: "MUNI", title: "SEBI ILMDS Municipal Bonds, Escrow/IPA/SFA/DSRA, Green ULBs & AMRUT Grants", weightPct: 35, fintekproOverlapNote: "Includes Bond Duration Calc" },
			{ code: "SDL", title: "State Development Loans (100% SLR, 25–50 bps Spread) & Pooled Finance (TNUDF)", weightPct: 30, fintekproOverlapNote: "Overlaps Direct Fixed Income" },
			{ code: "VGF-NIIF", title: "DEA Viability Gap Funding (20% Economic / 30–40% Social) & NIIF (49%/51%)", weightPct: 35, fintekproOverlapNote: "Overlaps Infra Project Finance" },
		],
		freeStarterNismSlugs: ["series-vd-sif"],
		trademarkDisclaimer:
			"Independent public-finance education by FintekPro Academy. Not affiliated with SEBI, MoHUA, DEA, NIIF, or RBI.",
	},
	{
		slug: "gift-leasing",
		courseId: "gift-aviation-shipping",
		proPlanCode: "gift_leasing_180d",
		name: "GIFT City Aircraft & Ship Leasing Finance (IFSCA)",
		shortName: "GIFT Leasing",
		category: "banking_valuation",
		status: "live",
		tagline: "IFSCA Aviation & Maritime Leasing — Cape Town IBC Carve-Out, §80LA & Bareboat SPVs",
		description:
			"Specialized institutional leasing track built around India's booming GIFT City IFSC aviation and maritime hub — covering Dry vs Wet (ACMI) leases, Bareboat Charters, the Oct 2023 Cape Town Convention IBC §14 carve-out, Maintenance Reserves, §80LA tax arbitrage, and Residual Value risk.",
		governingBody: "IFSCA (GIFT City) / Cape Town Convention Aligned",
		examFormat: "30 Applied Leasing MCQs • 70% Pass • Digital Certificate",
		priceFromInr: 1999,
		marketComparisonInr: 14999,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-cyan-900 via-sky-950 to-slate-950",
		badgeLabel: "LIVE • GIFT CITY AIRCRAFT & SHIP",
		syllabusModules: [
			{ code: "IFSC-TAX", title: "IFSCA Licensing, §80LA 10-Yr Holiday, Zero Lease GST & WHT Exemptions", weightPct: 35, fintekproOverlapNote: "Overlaps IFSCA Officer Track" },
			{ code: "AV-FIN", title: "Dry vs Wet (ACMI) Leases, Cape Town IBC §14 Carve-Out & Maintenance Reserves", weightPct: 35, fintekproOverlapNote: "60-Day Repossession Certainty" },
			{ code: "MAR-RES", title: "Ship Bareboat (Demise) Charters, SPV Debt & Operating Lease Residual Risk", weightPct: 30, fintekproOverlapNote: "Includes WACC/DCF & Credit Calc" },
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent aviation and maritime leasing education by FintekPro Academy. Not affiliated with IFSCA or GIFT City.",
	},
	{
		slug: "distressed-arc",
		courseId: "arc-distressed-debt",
		proPlanCode: "distressed_arc_180d",
		name: "Asset Reconstruction (ARCs), Security Receipts & Distressed Debt Investing",
		shortName: "ARCs & Distressed",
		category: "banking_valuation",
		status: "live",
		tagline: "RBI ARC ₹300 Cr NOF, 15:85 SRs, RR1–RR5 Ratings, Swiss Challenge & NARCL",
		description:
			"Deep special-situations and distressed-credit suite covering RBI ARC Master Directions (₹300 Cr NOF, 15% SR skin-in-the-game, RR1–RR5 recovery ratings), Swiss Challenge ROFR auctions, Fulcrum Security valuation, and NARCL/IDRCL government-guaranteed SRs.",
		governingBody: "RBI ARC / IBC Special Situations Aligned",
		examFormat: "30 Applied Distressed-Debt MCQs • 70% Pass • Digital Certificate",
		priceFromInr: 1999,
		marketComparisonInr: 16000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 70,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-stone-800 via-red-950 to-slate-950",
		badgeLabel: "LIVE • ARCs + SRs + SPECIAL SITUATIONS",
		syllabusModules: [
			{ code: "ARC-REG", title: "RBI ARC Master Directions (₹300Cr NOF, ₹1,000Cr IBC RA, 15% SR Skin-in-the-Game)", weightPct: 35, fintekproOverlapNote: "Overlaps IBBI LIE & PTCs" },
			{ code: "DEAL-EXEC", title: "Swiss Challenge ROFR Auctions, SR Recovery Ratings (RR1–RR5) & Management Fees", weightPct: 35, fintekproOverlapNote: "Bank NPA Portfolio Sales" },
			{ code: "SSF-NARCL", title: "Fulcrum Security Valuation, Special Situations Funds & NARCL 15:85 GoI SRs", weightPct: 30, fintekproOverlapNote: "Includes WACC/DCF Calculator" },
		],
		freeStarterNismSlugs: ["series-xix-aif"],
		trademarkDisclaimer:
			"Independent distressed-debt and ARC training by FintekPro Academy. Not affiliated with RBI, NARCL, or IBBI.",
	},
	{
		slug: "islamic-finance",
		courseId: "islamic-finance-ifq",
		proPlanCode: "islamic_finance_180d",
		name: "Islamic Finance & Sukuk Structuring (CISI IFQ / AAOIFI Standards)",
		shortName: "Islamic Finance",
		category: "global_designation",
		status: "live",
		tagline: "Built for UAE, Saudi Arabia (Vision 2030), Qatar, Bahrain & Malaysia Finance Careers",
		description:
			"Comprehensive preparation for CISI Islamic Finance Qualification (IFQ) and AAOIFI standards — covering Riba/Gharar/Maysir prohibitions, Murabaha, Ijara, Mudaraba vs Musharaka, Sukuk vs conventional bonds, Takaful (Tabarru), and AAOIFI Shariah equity screening.",
		governingBody: "CISI (IFQ) / AAOIFI Aligned",
		examFormat: "100 MCQs • 2 Hours • 70% Pass • Zero Negative Marking",
		priceFromInr: 2499,
		marketComparisonInr: 20000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 45,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-emerald-900 via-teal-950 to-slate-950",
		badgeLabel: "LIVE • CISI IFQ + AAOIFI SUKUK",
		syllabusModules: [
			{ code: "SHARIAH", title: "Core Prohibitions (Riba, Gharar, Maysir) & Murabaha / Ijara Asset-Backed Contracts", weightPct: 35, fintekproOverlapNote: "Pairs with CISI UK/UAE Track" },
			{ code: "PLS-SUKUK", title: "Mudaraba vs Musharaka Loss Sharing & Sukuk (Beneficial Ownership) vs Bonds", weightPct: 35, fintekproOverlapNote: "Nasdaq Dubai / GCC Capital Mkts" },
			{ code: "TAK-EQ", title: "Takaful (Tabarru Mutual Pool) & AAOIFI Shariah Equity Screening (<30% Debt, <5%)", weightPct: 30, fintekproOverlapNote: "Nifty Shariah & GCC Wealth" },
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent educational preparation aligned to publicly available CISI IFQ and AAOIFI outlines. Not affiliated with CISI or AAOIFI.",
	},
	{
		slug: "sector-valuation-labs",
		courseId: "saas-fintech-val",
		proPlanCode: "sector_valuation_180d",
		name: "Sector-Specific Equity Valuation Labs (SaaS/FinTech & Indian Pharma/Hospitals)",
		shortName: "Sector Val Labs",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "Buy-Side & Sell-Side Deep Dives — NRR/Rule of 40, USFDA Para IV, Hospital ARPOB & China+1",
		description:
			"Specialized sector-modeling bootcamp for Indian equity analysts and fund managers — mastering SaaS/FinTech unit economics (ARR, NRR, Rule of 40, GM-Adjusted CAC Payback, Take-Rate) alongside Indian Pharma, Hospitals & Specialty Chemicals (USFDA OAI/Para IV, ARPOB/ALOS, Brownfield ROCE & CapEx Turnover).",
		governingBody: "FintekPro Institutional Equity Research Academy",
		examFormat: "30 Applied Sector-Modeling MCQs per Lab • 70% Pass • Digital Certificate",
		priceFromInr: 1999,
		marketComparisonInr: 18000,
		validityLabel: "180 Days Both-Labs Pass",
		feebackEligible: false,
		overlapPctFromExisting: 70,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-blue-800 via-violet-950 to-slate-950",
		badgeLabel: "LIVE • SAAS/FINTECH + PHARMA/HOSP",
		syllabusModules: [
			{ code: "SAAS", title: "SaaS & FinTech (ARR, NRR >100%, Rule of 40, CAC Payback, Magic Number & Take-Rate)", weightPct: 50, fintekproOverlapNote: "Overlaps VC & Fin Modeling" },
			{ code: "PHARMA", title: "Pharma, Hospitals & Chem (USFDA Para IV/OAI, ARPOB/ALOS, Brownfield & 1.5x CapEx)", weightPct: 50, fintekproOverlapNote: "Includes WACC/DCF Calculator" },
		],
		subCourses: [
			{
				courseId: "saas-fintech-val",
				code: "SAAS / FINTECH",
				title: "SaaS, FinTech & Consumer-Tech Unit Economics Valuation Lab",
				shortTitle: "SaaS & FinTech",
				examPattern: "30 Applied Valuation MCQs • 70% Pass",
				proPlanCode: "sector_valuation_180d",
				priceInr: 1999,
				mrpInr: 12000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["ARR, Net Revenue Retention (NRR) & Rule of 40 Multiples", "GM-Adjusted CAC Payback, Magic Number & Smiling Cohorts", "GMV vs Net Take-Rate Valuation for FinTechs"],
			},
			{
				courseId: "pharma-hospital-val",
				code: "PHARMA / HOSP",
				title: "Indian Pharma, Hospitals & Specialty Chemicals Equity Research Lab",
				shortTitle: "Pharma & Hospitals",
				examPattern: "30 Sector-Research MCQs • 70% Pass",
				proPlanCode: "sector_valuation_180d",
				priceInr: 1999,
				mrpInr: 12000,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["USFDA NAI/VAI/OAI & 180-Day Para IV SOTP Valuation", "Hospital ARPOB, ALOS Compression & Brownfield ROCE", "Specialty Chemical China+1 Gross Block Turnover Math"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Proprietary sector equity-research training by FintekPro Academy.",
	},
	{
		slug: "global-mobility-tax",
		courseId: "expat-mobility-comp",
		proPlanCode: "global_mobility_180d",
		name: "Global Mobility, Expat Tax (SSAs), Labour Codes & CXO Compensation",
		shortName: "Expat & CXO Comp",
		category: "practitioner_bootcamp",
		status: "live",
		tagline: "EPFO Certificates of Coverage, Tax Equalization, Code on Wages 50% & RSU Sourcing",
		description:
			"High-demand HR-finance and international-tax bootcamp for CAs, global mobility leads, and CXOs — covering bilateral Social Security Agreements (EPFO CoC), Expat Tax Equalization, India's 50% Wage Floor & Gratuity (§10(10)), Phantom Stock/SARs, and OECD workday-apportioned RSU trailing tax.",
		governingBody: "FintekPro Global Mobility & Tax Academy",
		examFormat: "30 Applied Mobility/Comp MCQs • 70% Pass • Digital Certificate",
		priceFromInr: 1499,
		marketComparisonInr: 12000,
		validityLabel: "180 Days Pro Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 8",
		accentGradient: "from-slate-800 via-emerald-950 to-zinc-950",
		badgeLabel: "LIVE • EXPAT TAX + LABOUR + CXO COMP",
		syllabusModules: [
			{ code: "SSA-EQ", title: "Bilateral SSAs (EPFO CoC Detachment) & MNC Expat Tax Equalization (Hypo Tax)", weightPct: 35, fintekproOverlapNote: "Overlaps HNI Tax & US EA" },
			{ code: "LABOUR", title: "Code on Wages (50% Floor), Ind AS 19 Gratuity Impact & §10(10) ₹20L Cap", weightPct: 35, fintekproOverlapNote: "Indian Corporate HR-Finance" },
			{ code: "CXO-LTI", title: "Phantom Stock / Cash-Settled SARs & OECD Cross-Border RSU Workday Apportionment", weightPct: 30, fintekproOverlapNote: "Overlaps Startup ESOPs" },
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent global-mobility and compensation education by FintekPro Academy.",
	},
	// =========================================================================
	// WAVE 9: STUDENT GROWTH, CAMPUS PLACEMENTS & EXAM MAGNETS (6 TRACKS)
	// =========================================================================
	{
		slug: "campus-placements",
		courseId: "student-ib-valuation-prep",
		proPlanCode: "campus_placements_180d",
		name: "IB, Equity Research & Big 4 Placement Bootcamp",
		shortName: "IB & Big 4 Placements",
		category: "student_careers",
		status: "live",
		tagline: "Crack Investment Banking, Big 4 FDD/Audit & Equity Research Interviews",
		description:
			"Built specifically for B.Com, BBA, BMS, BA Economics, and MBA finance students targeting campus internships and final placements at global IBs, Big 4 Deal Advisory, and AMCs. Covers 3-statement linkages, EV/EBITDA, DCF/LBO, Quality of Earnings (QoE), Ind AS 116, and 5-minute stock pitches.",
		governingBody: "FintekPro Campus Careers Academy",
		examFormat: "3 Placement Tracks • Interview-Grade Drills • Verifiable LinkedIn Certificate",
		priceFromInr: 499,
		marketComparisonInr: 2999,
		validityLabel: "180 Days Student Pass",
		feebackEligible: false,
		overlapPctFromExisting: 60,
		launchTarget: "Live Now • Wave 9 Student Pack",
		accentGradient: "from-violet-700 via-indigo-800 to-slate-900",
		badgeLabel: "STUDENT FAVORITE • IB + BIG 4 + STOCK PITCH",
		syllabusModules: [
			{ code: "IB-VAL", title: "3-Statement Linkages, EV Bridge, FCFF/DCF, M&A Accretion & LBO Drivers", weightPct: 35, fintekproOverlapNote: "Includes Live WACC/DCF Calculator" },
			{ code: "BIG4-FDD", title: "Big 4 Quality of Earnings, Debt-Like Items, Audit Assertions, Ind AS 116 & Transfer Pricing", weightPct: 35, fintekproOverlapNote: "Big 4 Deal Advisory & Audit Prep" },
			{ code: "EQ-PITCH", title: "Annual Report Forensics (CFO/EBITDA, RPTs, DuPont) & 5-Min Variant Perception Pitch", weightPct: 30, fintekproOverlapNote: "Overlaps NISM XV Research Analyst" },
		],
		subCourses: [
			{
				courseId: "student-ib-valuation-prep",
				code: "IB-VAL",
				title: "Investment Banking & Valuation Interview Prep",
				shortTitle: "IB & Valuation Prep",
				examPattern: "Interview-Grade MCQs • 3-Statement, EV, DCF, M&A & LBO",
				proPlanCode: "campus_placements_180d",
				priceInr: 499,
				mrpInr: 2999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Depreciation Tax Shield & EV Bridge", "All-Stock M&A Accretion/Dilution", "LBO IRR Levers & Precedent Multiples"],
			},
			{
				courseId: "student-big4-fdd-audit",
				code: "BIG4-FDD",
				title: "Big 4 Audit, Tax & Deal Advisory (FDD)",
				shortTitle: "Big 4 FDD & Audit",
				examPattern: "Applied Caselet MCQs • QoE, Ind AS 116, Audit & GST/TP",
				proPlanCode: "campus_placements_180d",
				priceInr: 499,
				mrpInr: 2999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Normalized EBITDA & Debt-Like Items", "Existence vs Completeness Assertions", "TNMM Transfer Pricing & GSTR-2B ITC"],
			},
			{
				courseId: "student-equity-pitch-lab",
				code: "EQ-PITCH",
				title: "Equity Research, Annual Report Forensics & Stock Pitch Lab",
				shortTitle: "Equity Pitch Lab",
				examPattern: "Forensic Case MCQs • CFO/EBITDA, DuPont, ROIC & Bank P/B",
				proPlanCode: "campus_placements_180d",
				priceInr: 499,
				mrpInr: 2999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["CFO/EBITDA & Promoter Pledge Red Flags", "DuPont ROE Quality & ROIC vs WACC", "Variant Perception Stock Pitch Framework"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent campus placement & interview preparation by FintekPro Academy.",
	},
	{
		slug: "banking-govt-exams",
		courseId: "govt-sbi-ibps-po",
		proPlanCode: "banking_govt_exams_180d",
		name: "SBI/IBPS PO, NABARD Grade A & LIC AAO Banking Exams",
		shortName: "SBI/IBPS/NABARD/LIC",
		category: "student_careers",
		status: "live",
		tagline: "Timed −0.25 Neg-Marked Banking, RBI, ESI/ARD & Insurance Awareness Drills",
		description:
			"High-yield Banking, Financial, Economic & Insurance Awareness preparation for India's largest student competitive exams — SBI PO, IBPS PO/Clerk, NABARD Grade A (ESI & ARD), and LIC AAO — built with real −0.25 negative marking CBT simulation.",
		governingBody: "IBPS / SBI / NABARD / LIC Prep (Independent)",
		examFormat: "Timed CBT Mocks • −0.25 Negative Marking • RBI & Insurance Cheat Sheets",
		priceFromInr: 299,
		marketComparisonInr: 1999,
		validityLabel: "180 Days Exam Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 9 Student Pack",
		accentGradient: "from-sky-700 via-blue-800 to-slate-900",
		badgeLabel: "STUDENT EXAM MAGNET • −0.25 CBT SIMULATOR",
		syllabusModules: [
			{ code: "RBI-LAF", title: "RBI Monetary Policy (Repo, SDF, MSF), CRR/SLR & Priority Sector Lending (40%)", weightPct: 30, fintekproOverlapNote: "Updated RBI Circulars" },
			{ code: "NPA-NI", title: "IRACP 90-Day NPA Norms, DICGC ₹5L Cover, Section 138 NI Act & Basel III", weightPct: 25, fintekproOverlapNote: "Overlaps IIBF JAIIB" },
			{ code: "NABARD", title: "NABARD RIDF, KCC 4% Interest Subvention, PMFBY & ESI Gini/Macro Indicators", weightPct: 25, fintekproOverlapNote: "NABARD Grade A High-Yield" },
			{ code: "LIC-AAO", title: "Principles of Insurance, Section 45 Indisputability & IRDAI 1.50 Solvency", weightPct: 20, fintekproOverlapNote: "Overlaps IRDAI IC-38" },
		],
		subCourses: [
			{
				courseId: "govt-sbi-ibps-po",
				code: "SBI-IBPS",
				title: "SBI & IBPS PO Banking & Financial Awareness",
				shortTitle: "SBI / IBPS PO",
				examPattern: "Timed CBT • −0.25 Negative Marking • RBI, PSL, NPA & DICGC",
				proPlanCode: "banking_govt_exams_180d",
				priceInr: 299,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["LAF Corridor (SDF/Repo/MSF) & CRR/SLR", "40% PSL & 90-Day NPA Classification", "DICGC ₹5L & Section 138 Cheque Norms"],
			},
			{
				courseId: "govt-nabard-lic-aao",
				code: "NAB-LIC",
				title: "NABARD Grade A (ESI/ARD) & LIC AAO Insurance Awareness",
				shortTitle: "NABARD & LIC AAO",
				examPattern: "Timed CBT • −0.25 Negative Marking • RIDF, KCC, PMFBY & IRDAI",
				proPlanCode: "banking_govt_exams_180d",
				priceInr: 299,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Sivaraman Committee, RIDF & 4% KCC", "Gini Coefficient & PMFBY 2%/1.5%/5%", "Insurable Interest, §45 & 1.50 Solvency"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent exam preparation by FintekPro Academy; not affiliated with IBPS, SBI, NABARD, or LIC.",
	},
	{
		slug: "ca-cs-cma-bridge",
		courseId: "student-ca-inter-fm-tax",
		proPlanCode: "ca_cs_cma_bridge_180d",
		name: "CA, CS & CMA Foundation & Inter Finance Companion",
		shortName: "CA / CS / CMA Bridge",
		category: "student_careers",
		status: "live",
		tagline: "Rapid MCQ & Formula Revision for CA Inter FM/Tax, CS Securities Law & CMA Costing",
		description:
			"Designed as a fast, interactive MCQ & formula-sheet revision companion for Indian CA, CS, and CMA students. Master Operating/Financial Leverage, NPV vs IRR, Cash Conversion Cycle, Budget 2026 Capital Gains, GST RCM, Companies Act §135 CSR, SEBI LODR/SAST/PIT, and ABC/Variance Analysis.",
		governingBody: "ICAI / ICSI / ICMAI Syllabus Aligned (Independent)",
		examFormat: "Applied Numerical & Statutory Law MCQs • Formula Sheets • Digital Certificate",
		priceFromInr: 399,
		marketComparisonInr: 2499,
		validityLabel: "180 Days Student Pass",
		feebackEligible: false,
		overlapPctFromExisting: 65,
		launchTarget: "Live Now • Wave 9 Student Pack",
		accentGradient: "from-emerald-700 via-teal-800 to-slate-900",
		badgeLabel: "STUDENT COMPANION • CA + CS + CMA",
		syllabusModules: [
			{ code: "CA-FM", title: "Leverage (DOL/DFL/DCL), Capital Budgeting (NPV vs IRR) & Working Capital CCC", weightPct: 30, fintekproOverlapNote: "Includes Live TVM & WACC Calculators" },
			{ code: "TAX-GST", title: "Budget 2026 Capital Gains (§111A 20% / §112A 12.5%), Break-Even & GST RCM", weightPct: 25, fintekproOverlapNote: "Budget 2026 Aligned" },
			{ code: "CS-SEBI", title: "Companies Act §135 CSR, SEBI LODR Independent Directors, SAST 25%/26% & PIT", weightPct: 25, fintekproOverlapNote: "CS Executive High-Yield" },
			{ code: "CMA-COST", title: "Activity-Based Costing (ABC) Cost Drivers & Material Price/Usage Variances", weightPct: 20, fintekproOverlapNote: "Worked Numericals" },
		],
		subCourses: [
			{
				courseId: "student-ca-inter-fm-tax",
				code: "CA-FM-TAX",
				title: "CA Inter Financial Management, Costing & Budget 2026 Tax Bridge",
				shortTitle: "CA Inter FM & Tax",
				examPattern: "Numerical & Tax MCQs • Leverage, NPV, CCC, §111A/§112A & RCM",
				proPlanCode: "ca_cs_cma_bridge_180d",
				priceInr: 399,
				mrpInr: 2499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["DCL & Cash Conversion Cycle Drills", "Budget 2026 Equity STCG/LTCG Rules", "Break-Even P/V Ratio & GST RCM"],
			},
			{
				courseId: "student-cs-cma-corp-law",
				code: "CS-CMA",
				title: "CS Executive & CMA Securities Law, Companies Act & Strategic Costing",
				shortTitle: "CS Law & CMA Costing",
				examPattern: "Statutory & Costing MCQs • §135 CSR, LODR, SAST, PIT & Variances",
				proPlanCode: "ca_cs_cma_bridge_180d",
				priceInr: 399,
				mrpInr: 2499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["§135 CSR & SEBI LODR Board Rules", "SAST 25% Open Offer & PIT Trading Window", "ABC Cost Drivers & Material Variances"],
			},
		],
		freeStarterNismSlugs: ["series-xa-investment-adviser"],
		trademarkDisclaimer:
			"Independent revision companion by FintekPro Academy; not affiliated with ICAI, ICSI, or ICMAI.",
	},
	{
		slug: "finance-analytics-tools",
		courseId: "student-excel-sql-finance",
		proPlanCode: "finance_analytics_tools_180d",
		name: "Excel, SQL, Power BI & Python for Finance Students",
		shortName: "Excel, SQL & Python",
		category: "student_careers",
		status: "live",
		tagline: "Resume-Ready Modeling, SQL Ledger Queries, Power BI & Python Backtesting",
		description:
			"The technical finance toolkit every B.Com, BBA, MBA, and B.Tech student needs on their resume. Master dynamic Excel (`XLOOKUP`, `XIRR`, Wall Street color discipline), SQL (`WHERE` vs `HAVING`, `LAG()` window functions), Power BI Star Schemas, and Python portfolio analytics (`sqrt(252)` vol, Sortino, Max Drawdown, and look-ahead-free backtesting).",
		governingBody: "FintekPro Finance Analytics Academy",
		examFormat: "Applied Tool & Code MCQs • Verifiable LinkedIn Certificate",
		priceFromInr: 299,
		marketComparisonInr: 1999,
		validityLabel: "180 Days Student Pass",
		feebackEligible: false,
		overlapPctFromExisting: 50,
		launchTarget: "Live Now • Wave 9 Student Pack",
		accentGradient: "from-cyan-700 via-slate-800 to-zinc-950",
		badgeLabel: "RESUME BOOSTER • EXCEL + SQL + PYTHON",
		syllabusModules: [
			{ code: "XLS-MOD", title: "Dynamic Excel (XLOOKUP/INDEX-MATCH, XIRR vs IRR & Wall Street Color Rules)", weightPct: 30, fintekproOverlapNote: "Overlaps NCFM Financial Modeling" },
			{ code: "SQL-PBI", title: "SQL Ledger Analytics (WHERE vs HAVING, LAG() Window Functions) & Power BI Star Schema", weightPct: 35, fintekproOverlapNote: "Analyst & FP&A Interviews" },
			{ code: "PY-QUANT", title: "Python for Finance (Annualized Vol, Sortino, Max Drawdown, w'Σw & Backtest Biases)", weightPct: 35, fintekproOverlapNote: "B.Tech & Quant Bridge" },
		],
		subCourses: [
			{
				courseId: "student-excel-sql-finance",
				code: "XLS-SQL",
				title: "Financial Modeling in Excel, SQL & Power BI",
				shortTitle: "Excel, SQL & Power BI",
				examPattern: "Practical Toolkit MCQs • XLOOKUP, XIRR, SQL LAG() & Star Schema",
				proPlanCode: "finance_analytics_tools_180d",
				priceInr: 299,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["XLOOKUP & XIRR Cash-Flow Modeling", "SQL WHERE vs HAVING & Window Functions", "Power BI Star Schema & DAX Time Intelligence"],
			},
			{
				courseId: "student-python-market-data",
				code: "PY-FIN",
				title: "Python for Finance, Portfolio Analytics & Backtesting",
				shortTitle: "Python for Finance",
				examPattern: "Quant & Pandas MCQs • Vol, Sortino, Max DD & Bias Prevention",
				proPlanCode: "finance_analytics_tools_180d",
				priceInr: 299,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Pandas Vectorized Returns & Max Drawdown", "Markowitz Portfolio Variance (w.T @ Sigma @ w)", "Eliminating Look-Ahead & Survivorship Bias"],
			},
		],
		freeStarterNismSlugs: ["series-xv-research-analyst"],
		trademarkDisclaimer:
			"Independent technical finance education by FintekPro Academy.",
	},
	{
		slug: "fintech-payments-pm",
		courseId: "student-upi-aa-fintech",
		proPlanCode: "fintech_payments_pm_180d",
		name: "FinTech, UPI, Account Aggregator & Payments Product Track",
		shortName: "FinTech & UPI PM",
		category: "student_careers",
		status: "live",
		tagline: "India Stack, NPCI UPI Rails, Sahamati AA, RBI PA Escrow & Digital Lending PM",
		description:
			"Built for MBA and B.Tech students targeting Product Management, Strategy, and Engineering roles at Razorpay, PhonePe, CRED, Groww, Zerodha, and digital banks. Covers UPI TPAP/PSP 4-party routing, UPI Lite, Account Aggregator FIP/FIU consent, RBI PA Escrow, Card Tokenization (CoFT), and Digital Lending KFS.",
		governingBody: "FintekPro FinTech Product Academy",
		examFormat: "Product & Architecture MCQs • Verifiable LinkedIn Certificate",
		priceFromInr: 399,
		marketComparisonInr: 2499,
		validityLabel: "180 Days Student Pass",
		feebackEligible: false,
		overlapPctFromExisting: 45,
		launchTarget: "Live Now • Wave 9 Student Pack",
		accentGradient: "from-fuchsia-700 via-purple-900 to-slate-950",
		badgeLabel: "B.TECH & MBA MAGNET • INDIA STACK + UPI",
		syllabusModules: [
			{ code: "UPI-NPCI", title: "UPI 4-Party Architecture (TPAP vs PSP Bank), UPI Lite & Credit Line on UPI", weightPct: 35, fintekproOverlapNote: "Core FinTech PM Interviews" },
			{ code: "AA-STACK", title: "RBI Account Aggregator (FIP, FIU, Data-Blind Consent Manager & Sahamati)", weightPct: 30, fintekproOverlapNote: "Open Finance Architecture" },
			{ code: "PA-LEND", title: "RBI Payment Aggregator Escrow, Card-on-File Tokenization (CoFT) & Digital Lending KFS", weightPct: 35, fintekproOverlapNote: "Regulatory Product Design" },
		],
		subCourses: [
			{
				courseId: "student-upi-aa-fintech",
				code: "FINTECH-PM",
				title: "India Stack, UPI/NPCI Rails, Account Aggregator & Payments PM",
				shortTitle: "UPI, AA & FinTech PM",
				examPattern: "Applied FinTech PM MCQs • TPAP/PSP, AA, PA Escrow & Digital Lending",
				proPlanCode: "fintech_payments_pm_180d",
				priceInr: 399,
				mrpInr: 2499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["UPI TPAP vs PSP Bank & UPI Lite", "Data-Blind Account Aggregator (FIP/FIU)", "RBI PA Escrow, CoFT & Digital Lending KFS"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent FinTech product and payments education by FintekPro Academy.",
	},
	{
		slug: "student-money-ipo",
		courseId: "student-first-salary-tax",
		proPlanCode: "student_money_ipo_180d",
		name: "Student Personal Finance, First Salary & IPO DRHP Lab",
		shortName: "First Salary & IPO 101",
		category: "student_careers",
		status: "live",
		tagline: "₹99 Viral Starter: CTC vs In-Hand, ₹12.75L Tax-Free Slab, SIPs & Indian IPO Forensics",
		description:
			"Our ultra-accessible ₹99 entry-point certification for every college student and young earner in India. Decode your first CTC offer letter, optimize New Tax Regime (§115BAC ₹12.75L effective threshold), avoid credit-card minimum-due traps, harness early SIP compounding, and spot Indian IPO DRHP red flags before investing.",
		governingBody: "FintekPro Financial Literacy Initiative",
		examFormat: "Beginner-Friendly MCQs • ₹99 Pass • 1-Click LinkedIn Certificate",
		priceFromInr: 99,
		marketComparisonInr: 999,
		validityLabel: "180 Days Starter Pass",
		feebackEligible: false,
		overlapPctFromExisting: 40,
		launchTarget: "Live Now • ₹99 Student Starter",
		accentGradient: "from-amber-600 via-orange-700 to-rose-900",
		badgeLabel: "₹99 STARTER • FIRST SALARY + IPO DRHP",
		syllabusModules: [
			{ code: "SAL-TAX", title: "Decoding CTC vs In-Hand Salary, New Tax Regime (§115BAC ₹75k Std Ded + ₹12L §87A)", weightPct: 30, fintekproOverlapNote: "Budget 2025/2026 Aligned" },
			{ code: "SIP-CIBIL", title: "Emergency Fund, Early SIP Compounding (Rule of 72), Credit Card Traps & Direct vs Regular MF", weightPct: 35, fintekproOverlapNote: "Includes Live TVM Calculator" },
			{ code: "IPO-DRHP", title: "Indian IPO Mechanics (Fresh Issue vs OFS, ₹2L Retail Lottery, 30d/90d Anchor Lock-In & P/E)", weightPct: 35, fintekproOverlapNote: "Stepping Stone to NISM V-A & XV" },
		],
		subCourses: [
			{
				courseId: "student-first-salary-tax",
				code: "MONEY-101",
				title: "First Salary, CTC Decoding, New Tax Regime & SIP Starter",
				shortTitle: "First Salary & Tax",
				examPattern: "Starter MCQs • CTC, §115BAC, Emergency Fund, SIP & CIBIL",
				proPlanCode: "student_money_ipo_180d",
				priceInr: 99,
				mrpInr: 999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["CTC vs Take-Home Breakdown", "₹12.75L Effectively Zero-Tax New Regime", "Early SIP Compounding & CIBIL Hygiene"],
			},
			{
				courseId: "student-ipo-drhp-101",
				code: "IPO-101",
				title: "Stock Market 101 & How to Read an Indian IPO DRHP",
				shortTitle: "IPO DRHP & Stocks 101",
				examPattern: "Starter MCQs • OFS vs Fresh, Retail Lottery, Anchor Lock-In & T+1",
				proPlanCode: "student_money_ipo_180d",
				priceInr: 99,
				mrpInr: 999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Fresh Issue vs 100% OFS Analysis", "SEBI ₹2L Retail Lottery & 30d/90d Lock-In", "Limit vs Market Orders & P/E Myths"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Educational financial literacy module by FintekPro Academy; does not constitute personalized investment advice.",
	},
	// =========================================================================
	// WAVE 10: CBSE/ICSE COMMERCE, CUET-UG & B.TECH QUANT / FINTECH (4 TRACKS)
	// =========================================================================
	{
		slug: "cbse-icse-commerce",
		courseId: "school-cbse-accountancy-eco",
		proPlanCode: "cbse_icse_commerce_180d",
		name: "CBSE / ICSE Class 11–12 Accountancy, Economics & Applied Math",
		shortName: "CBSE / ICSE Commerce",
		category: "student_careers",
		status: "live",
		tagline: "Class 11–12 Board Mastery: Cash Flow (AS 3), Macro, Applied Math (241), FMM & NFLAT",
		description:
			"High-scoring board & Olympiad companion for CBSE and ICSE Class 11–12 students. Covers AS 3 Cash Flows, Accounting Ratios, §52 Securities Premium, Money Multiplier, Fiscal/Primary Deficit, BoP, CBSE Applied Maths (241) Financial Math (Perpetuity, Sinking Fund, Flat vs Reducing EMI, CAGR), FMM & NCFE NFLAT.",
		governingBody: "CBSE / CISCE Syllabus Aligned (Independent)",
		examFormat: "Board & Olympiad MCQs • Zero Negative Marking • Live TVM Calculator",
		priceFromInr: 199,
		marketComparisonInr: 1499,
		validityLabel: "180 Days Student Pass",
		feebackEligible: false,
		overlapPctFromExisting: 45,
		launchTarget: "Live Now • Wave 10 School Pack",
		accentGradient: "from-teal-700 via-emerald-800 to-slate-900",
		badgeLabel: "CLASS 11–12 • CBSE + ICSE + APPLIED MATH",
		syllabusModules: [
			{ code: "ACC-12", title: "Accountancy: AS 3 Cash Flow, Quick Ratio & §52 Securities Premium", weightPct: 35, fintekproOverlapNote: "Board Exam High-Weightage" },
			{ code: "ECO-12", title: "Macroeconomics: Money Multiplier, Fiscal vs Primary Deficit & BoP", weightPct: 30, fintekproOverlapNote: "NCERT & ISC Aligned" },
			{ code: "MATH-241", title: "CBSE Applied Math (241), FMM & NFLAT: Perpetuity, Sinking Fund, EMI & CAGR", weightPct: 35, fintekproOverlapNote: "Powered by Live TVM Calculator" },
		],
		subCourses: [
			{
				courseId: "school-cbse-accountancy-eco",
				code: "CBSE-ACC-ECO",
				title: "CBSE / ICSE Class 11–12 Accountancy & Macroeconomics",
				shortTitle: "Accountancy & Macro",
				examPattern: "Board-Grade MCQs • AS 3, Quick Ratio, §52, Multiplier & BoP",
				proPlanCode: "cbse_icse_commerce_180d",
				priceInr: 199,
				mrpInr: 1499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["AS 3 Cash Flow Activity Classification", "Quick Ratio & §52 Securities Premium", "Money Multiplier, Primary Deficit & BoP"],
			},
			{
				courseId: "school-cbse-applied-math-fmm",
				code: "MATH-241-FMM",
				title: "CBSE Applied Math (241), Financial Markets (FMM) & NFLAT",
				shortTitle: "Applied Math & FMM",
				examPattern: "Numerical & Literacy MCQs • Perpetuity, Sinking Fund, EMI & CAGR",
				proPlanCode: "cbse_icse_commerce_180d",
				priceInr: 199,
				mrpInr: 1499,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Perpetuity Endowment & Sinking Funds", "Flat vs Reducing EMI & Exact CAGR", "Primary vs Secondary Market & NFLAT"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent academic revision by FintekPro Academy; not affiliated with CBSE, CISCE, or NCFE.",
	},
	{
		slug: "cuet-ug-commerce",
		courseId: "cuet-ug-accountancy-bst",
		proPlanCode: "cuet_ug_commerce_180d",
		name: "CUET-UG Accountancy, Economics & Business Studies Prep",
		shortName: "CUET-UG Commerce",
		category: "student_careers",
		status: "live",
		tagline: "Timed −0.20 Neg-Marked CBT Drills for SRCC, DU North Campus & Top B.Com (H) Colleges",
		description:
			"Targeted NTA CUET-UG domain preparation for Accountancy, Business Studies, and Economics with authentic −0.20 (+5/−1 ratio) negative marking simulation. Covers Partnership Goodwill/§48 Dissolution, Share Forfeiture Capital Reserve, Trading on Equity, SEBI Functions, Elasticity, GDP Deflator, Keynesian Multiplier & 1991 LPG Reforms.",
		governingBody: "NTA CUET-UG Domain Aligned (Independent)",
		examFormat: "Timed CBT Mocks • −0.20 Negative Marking (+5/−1 Ratio) • Weakness Heatmap",
		priceFromInr: 249,
		marketComparisonInr: 1999,
		validityLabel: "180 Days Entrance Pass",
		feebackEligible: false,
		overlapPctFromExisting: 40,
		launchTarget: "Live Now • Wave 10 Entrance Pack",
		accentGradient: "from-rose-700 via-red-800 to-slate-900",
		badgeLabel: "CUET-UG • −0.20 CBT SIMULATOR",
		syllabusModules: [
			{ code: "CUET-ACC", title: "Partnership Sacrificing Ratio, §48 Dissolution & Share Forfeiture Capital Reserve", weightPct: 35, fintekproOverlapNote: "High-Frequency CUET Numericals" },
			{ code: "CUET-BST", title: "Financial Management (Trading on Equity), SEBI Functions & T-Bills / Money Markets", weightPct: 30, fintekproOverlapNote: "Overlaps NISM V-A Basics" },
			{ code: "CUET-ECO", title: "Price Elasticity, GDP Deflator, Keynesian Multiplier, RBI OMO & 1991 LPG Reforms", weightPct: 35, fintekproOverlapNote: "Micro + Macro + IED Complete" },
		],
		subCourses: [
			{
				courseId: "cuet-ug-accountancy-bst",
				code: "CUET-ACC-BST",
				title: "CUET-UG Accountancy & Business Studies Domain",
				shortTitle: "CUET Accounts & BST",
				examPattern: "Timed CBT • −0.20 Neg • Partnership, Shares, Leverage & SEBI",
				proPlanCode: "cuet_ug_commerce_180d",
				priceInr: 249,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Sacrificing Ratio & §48 Dissolution Order", "Share Forfeiture Capital Reserve Math", "Trading on Equity, SEBI & T-Bills"],
			},
			{
				courseId: "cuet-ug-economics",
				code: "CUET-ECO",
				title: "CUET-UG Microeconomics, Macroeconomics & Indian Economy",
				shortTitle: "CUET Economics",
				examPattern: "Timed CBT • −0.20 Neg • Elasticity, Real GDP, Multiplier & LPG 1991",
				proPlanCode: "cuet_ug_commerce_180d",
				priceInr: 249,
				mrpInr: 1999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Elasticity & Total Revenue Rules", "GDP Deflator & Keynesian Multiplier", "RBI OMO, 1991 Reforms & Unemployment"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent entrance exam preparation by FintekPro Academy; not affiliated with NTA or University of Delhi.",
	},
	{
		slug: "btech-quant-strats",
		courseId: "btech-quant-probability",
		proPlanCode: "btech_quant_strats_180d",
		name: "B.Tech Quant, Probability & Strats Interview Prep",
		shortName: "B.Tech Quant & Strats",
		category: "student_careers",
		status: "live",
		tagline: "IIT / NIT / BITS Quant Prep: Probability Brainteasers, Kelly, PCA, Itô's Lemma & Monte Carlo",
		description:
			"Built for B.Tech / M.Tech / Mathematics & Computing students targeting Quant Researcher, Strats, and HFT roles at Goldman Sachs, JPM, WorldQuant, Tower Research, and Citadel. Master stopping-time coin-flip brainteasers, Bayes updates, Kelly sizing, Gambler's Ruin, PSD covariance, yield-curve PCA, Itô's Lemma, Black-Scholes replication & Monte Carlo variance reduction.",
		governingBody: "FintekPro Quant Engineering Academy",
		examFormat: "Interview-Grade Quant Drills • Verifiable LinkedIn Cert • Live Greeks & VaR Calc",
		priceFromInr: 499,
		marketComparisonInr: 3999,
		validityLabel: "180 Days Engineering Pass",
		feebackEligible: false,
		overlapPctFromExisting: 55,
		launchTarget: "Live Now • Wave 10 Engineering Pack",
		accentGradient: "from-indigo-700 via-blue-900 to-slate-950",
		badgeLabel: "B.TECH / CS MAGNET • QUANT & STRATS",
		syllabusModules: [
			{ code: "QNT-PROB", title: "Stopping Times (HH vs HT), Bayes Coin Updates, Kelly Criterion & Gambler's Ruin", weightPct: 35, fintekproOverlapNote: "Top HFT / Strats Interview Drills" },
			{ code: "LIN-PCA", title: "PSD Covariance Matrices, Yield-Curve PCA (Level/Slope/Curvature) & Ledoit-Wolf Shrinkage", weightPct: 30, fintekproOverlapNote: "Overlaps FRM® & Quant Algo" },
			{ code: "STOCH-MC", title: "Itô's Lemma Volatility Drag (−½σ²), Risk-Neutral Black-Scholes & Antithetic Monte Carlo", weightPct: 35, fintekproOverlapNote: "Includes Live Option Greeks Calculator" },
		],
		subCourses: [
			{
				courseId: "btech-quant-probability",
				code: "QNT-PROB",
				title: "Quant & Strats Probability, Expected Value & Brainteasers",
				shortTitle: "Quant Probability",
				examPattern: "Quant Interview MCQs • HH Stopping Time, Bayes, Kelly & Market Making",
				proPlanCode: "btech_quant_strats_180d",
				priceInr: 499,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Expected Coin Tosses & Bayes Updates", "Kelly Sizing & Martingale Gambler's Ruin", "Order Statistics & Adverse Selection"],
			},
			{
				courseId: "btech-stochastic-lin-alg",
				code: "QNT-STOCH",
				title: "Financial Linear Algebra, Optimization & Stochastic Intuition",
				shortTitle: "Stochastic & LinAlg",
				examPattern: "Quant Math MCQs • PSD, PCA, Itô's Lemma, Black-Scholes & Monte Carlo",
				proPlanCode: "btech_quant_strats_180d",
				priceInr: 499,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["PSD Covariance & Yield-Curve PCA", "Itô's Lemma & Risk-Neutral Hedging", "Antithetic Monte Carlo & Ledoit-Wolf"],
			},
		],
		freeStarterNismSlugs: ["series-viii-equity-derivatives"],
		trademarkDisclaimer:
			"Independent quantitative finance interview preparation by FintekPro Academy.",
	},
	{
		slug: "btech-fintech-ml",
		courseId: "btech-fintech-systems",
		proPlanCode: "btech_fintech_ml_180d",
		name: "FinTech Systems Engineering & ML for Finance (B.Tech/CS)",
		shortName: "FinTech & ML Eng",
		category: "student_careers",
		status: "live",
		tagline: "Double-Entry Ledgers, Idempotency, Outbox, 3-Way Recon, Credit KS/PSI & Financial RAG",
		description:
			"Production engineering & applied ML track for CS, IT, and Data Science students targeting Razorpay, PhonePe, CRED, Stripe, Zerodha, and bank AI/ML teams. Covers idempotency keys, immutable double-entry ledgers, exact integer/decimal money math, Transactional Outbox, 3-way reconciliation, Credit PD scorecards (KS/Gini/WOE/IV/PSI), Fraud PR-AUC, Purged K-Fold CV & anti-hallucination Financial RAG.",
		governingBody: "FintekPro Engineering & AI Academy",
		examFormat: "Systems Design & ML MCQs • Verifiable LinkedIn Engineering Certificate",
		priceFromInr: 499,
		marketComparisonInr: 3999,
		validityLabel: "180 Days Engineering Pass",
		feebackEligible: false,
		overlapPctFromExisting: 45,
		launchTarget: "Live Now • Wave 10 Engineering Pack",
		accentGradient: "from-slate-800 via-cyan-900 to-zinc-950",
		badgeLabel: "B.TECH CS/AI • LEDGERS + CREDIT ML + RAG",
		syllabusModules: [
			{ code: "SYS-LEDGER", title: "Idempotency Keys, Immutable Double-Entry Ledgers, BIGINT Paise & Concurrency Locks", weightPct: 35, fintekproOverlapNote: "Production Payment Backend Design" },
			{ code: "SYS-RECON", title: "Transactional Outbox (PG + Kafka) & 3-Way Payment Gateway / Bank Escrow Reconciliation", weightPct: 25, fintekproOverlapNote: "FinTech SDE-1/SDE-2 Interviews" },
			{ code: "ML-FIN-RAG", title: "Credit PD (KS/WOE/PSI), Fraud PR-AUC, Purged K-Fold, SHAP & Deterministic Financial RAG", weightPct: 40, fintekproOverlapNote: "GATE DA & Banking AI Roles" },
		],
		subCourses: [
			{
				courseId: "btech-fintech-systems",
				code: "FINTECH-SYS",
				title: "FinTech Backend, Double-Entry Ledger & Payment Systems Design",
				shortTitle: "FinTech Systems Design",
				examPattern: "Backend Architecture MCQs • Idempotency, Ledgers, Outbox & 3-Way Recon",
				proPlanCode: "btech_fintech_ml_180d",
				priceInr: 499,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["Idempotency Keys & Double-Spend Locks", "Immutable Double-Entry & Paise Math", "Transactional Outbox & 3-Way Recon"],
			},
			{
				courseId: "btech-ml-credit-rag",
				code: "ML-FIN-RAG",
				title: "ML Credit Risk Scoring, Fraud Detection & Financial RAG Systems",
				shortTitle: "Credit ML & Fin RAG",
				examPattern: "Applied ML MCQs • KS/WOE/PSI, PR-AUC, Purged CV, SHAP & RAG",
				proPlanCode: "btech_fintech_ml_180d",
				priceInr: 499,
				mrpInr: 3999,
				validityDays: 180,
				feebackEligible: false,
				highlights: ["KS, Gini, WOE/IV & PSI Drift Checks", "Imbalanced Fraud PR-AUC & Purged CV", "SHAP Explainability & Grounded RAG"],
			},
		],
		freeStarterNismSlugs: ["series-va-mutual-funds"],
		trademarkDisclaimer:
			"Independent FinTech systems engineering & applied ML education by FintekPro Academy.",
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
		const limit = Math.min(100, Math.max(1, Math.floor(params?.limit ?? 60)));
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
		const allDirectBanks = [
			...IIBF_PAPERS_QUESTION_BANK,
			...ACADEMY_WAVE10_QUESTION_BANK,
			...ACADEMY_WAVE9_QUESTION_BANK,
			...ACADEMY_WAVE8_QUESTION_BANK,
			...ACADEMY_WAVE7_QUESTION_BANK,
			...ACADEMY_WAVE6_QUESTION_BANK,
			...ACADEMY_WAVE5_QUESTION_BANK,
			...ACADEMY_WAVES12_QUESTION_BANK,
			...ACADEMY_WAVES34_QUESTION_BANK,
			...IRDAI_IC38_BQP_QUESTION_BANK,
			...ACADEMY_GLOBAL_QUESTION_BANK,
		];
		const directPool = allDirectBanks.filter((q) => q.courseId === track.courseId);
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
			const scDirect = allDirectBanks.filter((q) => q.courseId === sc.courseId);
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

		const { videoLessons, youtubePlaylistUrl } = await resolveTrackVideos(norm);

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
			videoLessons,
			youtubeChannelUrl: "https://www.youtube.com/@fintekpro?sub_confirmation=1",
			youtubePlaylistUrl,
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

	/**
	 * Build programmatic SEO metadata & Schema.org JSON-LD (Course + FAQPage) for any Academy track.
	 *
	 * Purpose: Unlock rich Google search snippets across all 41 tracks & 120+ courses on academy.fintekpro.com.
	 * Inputs: trackSlug string.
	 * Outputs: SEO title, description, canonicalUrl, and ready-to-inject JSON-LD array, or null if unknown.
	 * Edge cases: Returns null for invalid slugs.
	 */
	getTrackSeoMetadata(trackSlug: string) {
		const norm = trackSlug.trim().toLowerCase();
		const track = ACADEMY_TRACKS.find((t) => t.slug === norm);
		if (!track) return null;

		const canonicalUrl = `https://academy.fintekpro.com/tracks/${track.slug}`;
		const seoTitle = `${track.name} — Free Mock Quiz, Formula Sheet & Exam Prep | FintekPro Academy`;
		const seoDescription = `${track.tagline}. ${track.examFormat}. Pro pass from ₹${track.priceFromInr} + GST with deterministic financial calculators & watermarked cheat sheets.`;

		const courseJsonLd = {
			"@context": "https://schema.org",
			"@type": "Course",
			name: track.name,
			description: track.description,
			url: canonicalUrl,
			provider: {
				"@type": "Organization",
				name: "FintekPro Academy",
				sameAs: "https://academy.fintekpro.com",
			},
			educationalCredentialAwarded: track.governingBody,
			offers: {
				"@type": "Offer",
				price: String(track.priceFromInr),
				priceCurrency: "INR",
				availability:
					track.status === "live"
						? "https://schema.org/InStock"
						: "https://schema.org/PreOrder",
				url: canonicalUrl,
			},
			hasCourseInstance: (track.subCourses ?? []).slice(0, 15).map((sc) => ({
				"@type": "CourseInstance",
				name: sc.title,
				courseMode: "online",
			})),
		};

		const faqJsonLd = {
			"@context": "https://schema.org",
			"@type": "FAQPage",
			mainEntity: [
				{
					"@type": "Question",
					name: `What is the exam pattern for ${track.shortName}?`,
					acceptedAnswer: {
						"@type": "Answer",
						text: `${track.examFormat}. Governed by ${track.governingBody}.`,
					},
				},
				{
					"@type": "Question",
					name: `What is included in FintekPro Academy's ${track.shortName} Pro Pass?`,
					acceptedAnswer: {
						"@type": "Answer",
						text: `Starting at ₹${track.priceFromInr} + GST (${track.validityLabel}), the pass unlocks full CBT mock simulators, Wrong-Only drills, watermarked formula cheat sheets, and deterministic financial calculators.`,
					},
				},
			],
		};

		return {
			trackSlug: track.slug,
			seoTitle,
			seoDescription,
			canonicalUrl,
			jsonLd: [courseJsonLd, faqJsonLd],
		};
	}

	/**
	 * Generate a dynamic XML sitemap covering academy.fintekpro.com home, all 41 tracks, and NISM SEO pages.
	 *
	 * Purpose: Enable full search-engine crawlability of all Academy tracks and courses.
	 * Inputs: None.
	 * Outputs: Valid UTF-8 XML sitemap string.
	 * Edge cases: Uses current ISO date for lastmod.
	 */
	generateSitemapXml(): string {
		const lastmod = new Date().toISOString().slice(0, 10);
		const urls: Array<{ loc: string; priority: string; changefreq: string }> = [
			{ loc: "https://academy.fintekpro.com/", priority: "1.0", changefreq: "daily" },
		];
		for (const track of ACADEMY_TRACKS) {
			urls.push({
				loc: `https://academy.fintekpro.com/tracks/${track.slug}`,
				priority: track.status === "live" ? "0.9" : "0.7",
				changefreq: "weekly",
			});
		}
		for (const nism of PUBLIC_SEO_COURSE_SLUGS) {
			urls.push({
				loc: `https://academy.fintekpro.com/nism/${nism.slug}`,
				priority: "0.85",
				changefreq: "weekly",
			});
		}
		const body = urls
			.map(
				(u) =>
					`  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
			)
			.join("\n");
		return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
	}
}

export const academyTracksService = new AcademyTracksService();
