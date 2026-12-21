/**
 * FintekPro Academy NISM Monetization & Entitlement Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Layered architecture: /api -> /services -> /core -> /data
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Idempotent checkout orders via (userId, idempotencyKey)
 * - Self-healing transient retry (max 3 with exponential backoff) + fallback catalog
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import {
	agentPerformanceMetrics,
	nismCoupons,
	nismPassOrders,
	nismPassPlans,
	nismUserEntitlements,
	users,
	type NismCouponRow,
	type NismPassOrderRow,
	type NismPassPlanRow,
	type NismUserEntitlementRow,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { cashfreeService } from "../cashfree-service";
import { phonePeService } from "../phonepe-service";
import { unifiedPaymentGateway } from "./unified-payment-gateway";
import {
	calculateNismOrderPricing,
	type NismOrderPricingOutput,
} from "../core/nism-pricing-engine";

export interface NismPlanCatalogItem {
	code: string;
	name: string;
	description: string;
	tier: "core" | "specialist" | "bundle" | "annual" | "b2b";
	selectionMode: "single_choice" | "fixed" | "all";
	courseIds: string[];
	basePriceInr: number;
	gstRatePct: number;
	validityDays: number;
	seatCount: number;
	feebackEligible: boolean;
	features: string[];
	isActive: boolean;
	sortOrder: number;
}

export interface NismCouponCatalogItem {
	code: string;
	description: string;
	discountType: "percent" | "flat";
	discountValue: number;
	applicablePlanCodes: string[];
	maxRedemptions: number | null;
	redemptionsCount: number;
	partnerOnly: boolean;
	expiresAt: string | null;
	isActive: boolean;
}

export interface CourseAccessStatus {
	courseId: string;
	tier: "free" | "pro";
	hasProAccess: boolean;
	isSuperadminComplimentary?: boolean;
	complimentaryTier?:
		| "superadmin"
		| "internal_staff"
		| "ca_partner"
		| "top_partner_aum"
		| "admin_grant"
		| null;
	complimentaryLabel?: string | null;
	planCode: string | null;
	expiresAt: string | null;
	feebackEligible: boolean;
	freeDemoMocksAllowed: number;
	freePracticeChapterLimit: number;
	unlockedFeatures: {
		youtubeVideoLectures: boolean;
		demoMock: boolean;
		fullTimedCbtMocks: boolean;
		fullPracticeMode: boolean;
		wrongOnlyDrill: boolean;
		chapterWeaknessHeatmap: boolean;
		formulaCheatSheet: boolean;
	};
}

export interface RoleContextUser {
	id?: string;
	role?: string | null;
	roles?: string[] | null;
	verifiedAumInr?: number;
}

export const TOP_PARTNER_AUM_THRESHOLD_INR = 2_500_000; // ₹25 Lakh AUM

export const INTERNAL_COMPLIMENTARY_ROLES = [
	"superadmin",
	"super_admin",
	"admin",
	"compliance_officer",
	"master_agent",
] as const;

export const CA_COMPLIMENTARY_ROLES = [
	"ca",
	"cs",
	"advocate",
	"chartered_accountant",
	"ca_partner",
] as const;

export const CA_COMPLIMENTARY_COURSES = [
	"nism-xa",
	"nism-xb",
	"nism-xxia",
	"nism-xxib",
	"nism-xixa",
	"nism-xixb",
	"nism-xixc",
	"nism-vd",
] as const;

function collectLowerRoles(user?: RoleContextUser): string[] {
	if (!user) return [];
	const collected: string[] = [];
	if (typeof user.role === "string" && user.role.trim()) {
		collected.push(user.role.trim().toLowerCase());
	}
	if (Array.isArray(user.roles)) {
		for (const r of user.roles) {
			if (typeof r === "string" && r.trim()) {
				collected.push(r.trim().toLowerCase());
			}
		}
	}
	return collected;
}

/**
 * Determine whether an authenticated user holds superadmin privileges.
 *
 * Purpose: Grant complimentary, unrestricted Pro access across FintekPro Academy to superadmin users.
 * Inputs: Optional user object with `role` string and/or `roles` string array.
 * Outputs: Boolean true iff user has `superadmin` or `super_admin` role.
 * Edge cases: Case-insensitive; handles missing or malformed role fields safely.
 */
export function isSuperadminRole(user?: RoleContextUser): boolean {
	const roles = collectLowerRoles(user);
	return roles.includes("superadmin") || roles.includes("super_admin");
}

/**
 * Determine whether a user can manage Academy complimentary grants (superadmin or admin).
 *
 * Purpose: RBAC guard for Superadmin/Admin complimentary email grant & revoke endpoints.
 * Inputs: Optional RoleContextUser.
 * Outputs: Boolean true for superadmin, super_admin, or admin.
 * Edge cases: Fails closed (false) on undefined or empty role inputs.
 */
export function canManageAcademyGrants(user?: RoleContextUser): boolean {
	const roles = collectLowerRoles(user);
	return (
		roles.includes("superadmin") ||
		roles.includes("super_admin") ||
		roles.includes("admin")
	);
}

export interface ResolvedComplimentaryPolicy {
	eligible: boolean;
	tier: "superadmin" | "internal_staff" | "ca_partner" | "top_partner_aum" | null;
	label: string | null;
	planCode: string | null;
	grantsAllAccess: boolean;
	/** Wildcard "*", prefix patterns like "nism-*", or explicit course IDs */
	coursePatterns: string[];
}

/**
 * Deterministically resolve role-based & AUM-based complimentary Academy access.
 *
 * Purpose: Centralize all complimentary tiers (Superadmin, Internal Staff, CA/CS/Advocate, Top Partner ₹25L+ AUM).
 * Inputs: user role context and optional verified partner AUM in INR.
 * Outputs: ResolvedComplimentaryPolicy specifying tier, label, and unlocked course patterns.
 * Edge cases: Evaluates strictly highest privilege first; returns eligible=false for standard retail users.
 */
export function resolveComplimentaryAccessPolicy(
	user?: RoleContextUser,
	verifiedAumInr?: number,
): ResolvedComplimentaryPolicy {
	const roles = collectLowerRoles(user);
	if (roles.includes("superadmin") || roles.includes("super_admin")) {
		return {
			eligible: true,
			tier: "superadmin",
			label: "Superadmin Free All-Access",
			planCode: "superadmin_complimentary",
			grantsAllAccess: true,
			coursePatterns: ["*"],
		};
	}

	if (
		roles.some((r) =>
			(INTERNAL_COMPLIMENTARY_ROLES as readonly string[]).includes(r),
		)
	) {
		return {
			eligible: true,
			tier: "internal_staff",
			label: "Internal Staff Free All-Access",
			planCode: "internal_staff_complimentary",
			grantsAllAccess: true,
			coursePatterns: ["*"],
		};
	}

	if (
		roles.some((r) => (CA_COMPLIMENTARY_ROLES as readonly string[]).includes(r))
	) {
		return {
			eligible: true,
			tier: "ca_partner",
			label: "CA / Legal Partner Free Wealth & Advisory Access",
			planCode: "ca_partner_complimentary",
			grantsAllAccess: false,
			coursePatterns: [...CA_COMPLIMENTARY_COURSES],
		};
	}

	const aum = verifiedAumInr ?? user?.verifiedAumInr ?? 0;
	const isPartnerRole = roles.some((r) =>
		["partner", "agent", "advisor", "sub_broker", "ria"].includes(r),
	);
	if (isPartnerRole && aum >= TOP_PARTNER_AUM_THRESHOLD_INR) {
		return {
			eligible: true,
			tier: "top_partner_aum",
			label: "Top Partner (₹25L+ AUM) Free NISM & IRDAI Access",
			planCode: "top_partner_aum_complimentary",
			grantsAllAccess: false,
			coursePatterns: ["nism-*", "irdai-*"],
		};
	}

	return {
		eligible: false,
		tier: null,
		label: null,
		planCode: null,
		grantsAllAccess: false,
		coursePatterns: [],
	};
}

export function matchesCoursePattern(
	courseId: string,
	patterns: string[],
): boolean {
	const norm = courseId.trim().toLowerCase();
	for (const p of patterns) {
		const pat = p.trim().toLowerCase();
		if (pat === "*") return true;
		if (pat.endsWith("*")) {
			const prefix = pat.slice(0, -1);
			if (norm.startsWith(prefix)) return true;
		} else if (pat === norm) {
			return true;
		}
	}
	return false;
}

export interface CheckoutOrderRequest {
	userId: string;
	planCode: string;
	selectedCourseId?: string;
	couponCode?: string;
	quantity?: number;
	idempotencyKey: string;
	isActivePartner?: boolean;
	customerName?: string;
	customerEmail?: string;
	customerPhone?: string;
	returnUrl?: string;
}

export interface CheckoutOrderResult {
	orderRef: string;
	gateway: "cashfree" | "phonepe";
	gatewayOrderId: string | null;
	paymentSessionId: string | null;
	paymentUrl: string | null;
	fallbackUsed: boolean;
	idempotentReplay: boolean;
	status: string;
	pricing: NismOrderPricingOutput;
}

export const DEFAULT_NISM_PASS_PLANS: NismPlanCatalogItem[] = [
	{
		code: "nism_core_60d",
		name: "Core Single-Exam Pro Pass",
		description:
			"60-day unlimited Pro mock suite for 1 core NISM exam (Series V-A, V-B, VIII, IV, I, or CPE) with Timed CBT negative marking, Practice Mode, Wrong-Only Re-attempt, and Chapter Weakness Heatmap.",
		tier: "core",
		selectionMode: "single_choice",
		courseIds: ["nism-va", "nism-vb", "nism-viii", "nism-iv", "nism-i", "nism-cpe-mf"],
		basePriceInr: 399,
		gstRatePct: 18,
		validityDays: 60,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Unlimited Timed CBT Mocks (exact NISM negative marking)",
			"Practice Mode with step-by-step rationales & worked math",
			"Wrong-Questions-Only Re-attempt Drill",
			"Chapter Weakness Heatmap & Readiness Score",
			"100% Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 1,
	},
	{
		code: "nism_spec_60d",
		name: "Specialist Single-Exam Pro Pass",
		description:
			"60-day Pro mock suite for 1 high-value 2026 specialist NISM certification: Series V-D (MF-SIF Sept 2026), X-A, X-B, XV (RA), XXI-A/B (PMS 2026), or XIX-A/B/C (AIF).",
		tier: "specialist",
		selectionMode: "single_choice",
		courseIds: [
			"nism-vd",
			"nism-xa",
			"nism-xb",
			"nism-xv",
			"nism-xxia",
			"nism-xxib",
			"nism-xixa",
			"nism-xixb",
			"nism-xixc",
		],
		basePriceInr: 599,
		gstRatePct: 18,
		validityDays: 60,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Aligned to 2026 SEBI, Budget 2026, PMS PRIM & AIF Reg 29B rules",
			"Unlimited Timed CBT Mocks + Practice Mode + Worked Case Studies",
			"Wrong-Questions-Only Re-attempt & Chapter Weakness Heatmap",
			"100% Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 2,
	},
	{
		code: "nism_bundle_ria",
		name: "SEBI RIA Dual-Pass (Series X-A + X-B)",
		description:
			"120-day Pro access to both Investment Adviser Level 1 (X-A) and Level 2 (X-B) updated for SEBI IAASB 2024–2026 regulations & Budget 2026 taxation.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["nism-xa", "nism-xb"],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 120,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Full Pro access to Series X-A & Series X-B (Save ₹199)",
			"120-day extended validity for Level 1 + Level 2 progression",
			"Worked CPPI, Fisher Real Return, §87A & Estate Trust drills",
			"Wrong-Only Re-attempt & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 3,
	},
	{
		code: "nism_bundle_deriv",
		name: "Derivatives Mastery Bundle (VIII + IV + I + XIII)",
		description:
			"120-day Pro access across Equity, Interest Rate, Currency, and Common Derivatives — updated for Budget 2026 STT & RBI IRD 2025/2026.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["nism-viii", "nism-iv", "nism-i", "nism-xiii"],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 120,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 Derivatives certifications unlocked (Save ₹597)",
			"Authentic -0.25 negative marking CBT simulator",
			"Black-76, CTD/Conversion Factor, SPAN/MTM & Budget 2026 STT",
			"Wrong-Only Re-attempt & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 4,
	},
	{
		code: "nism_bundle_alts",
		name: "Wealth & Alternatives Pro (SIF + PMS + AIF)",
		description:
			"180-day flagship institutional bundle covering Series V-D (MF-SIF), Series XXI-A/B (PMS Distributors/Managers), and Series XIX-A/B/C (AIF).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: [
			"nism-vd",
			"nism-xxia",
			"nism-xxib",
			"nism-xixa",
			"nism-xixb",
			"nism-xixc",
		],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"6 specialist HNI/Institutional certifications unlocked",
			"180-day validity with continuous 2026 regulatory updates",
			"TWRR, HWM, AIF Waterfall/TVPI/DPI & Reg 29B case drills",
			"100% Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 5,
	},
	{
		code: "nism_all_annual",
		name: "FintekPro Academy All-Access Annual Pass",
		description:
			"365-day unlimited Pro access to all 15+ NISM certification series, every future 2026–2027 syllabus update, and full CBT analytics.",
		tier: "annual",
		selectionMode: "all",
		courseIds: ["*"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"All 15+ NISM series unlocked for 365 days",
			"Automatic access to every new NISM module & circular update",
			"Unlimited Timed CBT, Practice Mode, Wrong-Only & Heatmaps",
			"Priority DigiLocker Certificate Verification & Partner Fast-Track",
		],
		isActive: true,
		sortOrder: 6,
	},
	{
		code: "nism_b2b_25",
		name: "Corporate & College 25-Seat Pack",
		description:
			"90-day bulk institutional pack for broking desks, banks, AMC sales teams, and finance colleges (25 assignable NISM Pro seats + readiness reporting).",
		tier: "b2b",
		selectionMode: "all",
		courseIds: ["*"],
		basePriceInr: 4999,
		gstRatePct: 18,
		validityDays: 90,
		seatCount: 25,
		feebackEligible: false,
		features: [
			"25 assignable NISM Pro exam seats (₹200/seat effective)",
			"90-day cohort validity across all NISM series",
			"HR / Faculty Exam Readiness & xAPI Completion Tracking",
			"GST Tax Invoice for corporate ITC credit",
		],
		isActive: true,
		sortOrder: 7,
	},
	{
		code: "cfp_india_180d",
		name: "CFP® India Pro Exam Pass (180 Days)",
		description:
			"180-day Pro access to CFP® India original LOS practice & CBT mock suite across all 4 specialist pathways (Investment, Retirement & Budget 2026 Tax, Risk & Estate, Integrated Plan) — plus bonus NISM Series X-A & X-B Pro mocks.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["cfp-india", "nism-xa", "nism-xb"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 FPSB India specialist pathways mapped (original LOS bank + bonus X-A & X-B)",
			"Budget 2026 Tax (§87A, §112A, §50AA, NPS 14%) & IRDAI 2024 case drills",
			"Watermarked CFP® India 1-Page Formula & Exam-Trap Cheat Sheet",
			"Unlimited Timed CBT Mocks, Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 8,
	},
	{
		code: "frm_p1_180d",
		name: "FRM® Part 1 Pro Exam Pass (180 Days)",
		description:
			"180-day disruptor Pro access covering all 4 GARP FRM® Part 1 books (Foundations, Quant/EWMA/GARCH, Markets & Products, Valuation/VaR/ES/Greeks) — plus bonus NISM VIII, IV & I Derivatives Pro mocks.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["frm-part1", "nism-viii", "nism-iv", "nism-i"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 GARP FRM® Part 1 books (original LOS numericals + bonus Derivatives banks)",
			"Deterministic VaR / Expected Shortfall / Duration-Convexity Exam Calculator",
			"Watermarked FRM® Part 1 1-Page Quant & Greeks Formula Cheat Sheet",
			"Authentic 4-Hour Zero-Negative-Marking CBT Simulator & Wrong-Only Drill",
		],
		isActive: true,
		sortOrder: 9,
	},
	{
		code: "academy_global_annual",
		name: "FintekPro Global + India All-Access Annual Pass",
		description:
			"365-day institutional pass unlocking ALL FintekPro Academy tracks: 15+ NISM series, all 5 IRDAI courses (POSP + IC-38 Life/Health/General + BQP), CFP® India, FRM® Part 1, and automatic Day-1 access to CFA® Level 1 on launch.",
		tier: "annual",
		selectionMode: "all",
		courseIds: ["*"],
		basePriceInr: 4999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Unlock EVERY Indian (NISM + 5 IRDAI) and Global (CFP® + FRM® + CFA® L1) track for 365 days",
			"All Watermarked Formula Cheat Sheets & Deterministic Exam Calculators",
			"Unlimited Timed CBT Mocks, Wrong-Only Drills & Chapter Heatmaps",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 10,
	},
	{
		code: "irdai_ic38_60d",
		name: "IRDAI IC-38 Single-Stream Pro Pass (Life / Health / General)",
		description:
			"60-day Pro mock suite for 1 III IC-38 Agent Exam (Life, Health, or General) updated for IRDAI 2024 Policyholder Protection Regs (30-day free-look, 36m PED, 60m moratorium, Year-1 SSV & §64VB).",
		tier: "core",
		selectionMode: "single_choice",
		courseIds: ["irdai-ic38-life", "irdai-ic38-health", "irdai-ic38-general"],
		basePriceInr: 299,
		gstRatePct: 18,
		validityDays: 60,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Authentic 50-MCQ, 60-Min III IC-38 CBT Simulator (35% pass, zero negative marking)",
			"IRDAI 2024 Master Circular updates: 30-day free-look, 36m PED, 1-hr/3-hr cashless TAT",
			"Watermarked 1-Page IRDAI 2024 Regulatory & Numerical Cheat Sheet",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 11,
	},
	{
		code: "irdai_bundle_all",
		name: "IRDAI Composite IC-38 + POSP All-in-One Pack (90 Days)",
		description:
			"90-day composite insurance licensing bundle unlocking IRDAI POSP (15-Hr) plus ALL THREE IC-38 streams (Life, Health & General) — ideal for Bank RMs, Corporate Agency Specified Persons & multi-line advisors.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: [
			"irdai-posp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
			"irdai-imf-fse",
			"irdai-corporate-agent",
		],
		basePriceInr: 499,
		gstRatePct: 18,
		validityDays: 90,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"All 4 retail licensing tracks: POSP + IC-38 Life + IC-38 Health + IC-38 General",
			"Includes 15-Hr anti-skipping POSP LMS + 150+ IRDAI 2024 MCQs & numericals",
			"All 3 Watermarked IC-38 Formula & Statutory Trap Cheat Sheets",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 12,
	},
	{
		code: "irdai_bqp_90d",
		name: "IRDAI Insurance Broker (BQP / Principal Officer) Pro Pass",
		description:
			"90-day institutional Pro prep for the III Broker Qualified Person (BQP) & Principal Officer (PO) examination (60% pass threshold) covering Direct/Reinsurance/Composite Regs, PI cover, IBA ring-fencing, XoL Reinsurance & D&O — plus all IC-38 bonus banks.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: [
			"irdai-bqp",
			"irdai-ic38-life",
			"irdai-ic38-health",
			"irdai-ic38-general",
		],
		basePriceInr: 599,
		gstRatePct: 18,
		validityDays: 90,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Full BQP / Principal Officer regulatory, commercial lines & reinsurance mock suite (60% pass)",
			"Bonus access to IC-38 Life, Health & General question banks (150+ MCQs)",
			"Watermarked BQP Capital Slabs, Co-Broking & Reinsurance Cheat Sheet",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 13,
	},
	{
		code: "pfrda_pop_60d",
		name: "PFRDA / NPS PoP-SP & NISM XVII Retirement Pass (60 Days)",
		description:
			"60-day Pro Pass covering PFRDA Point of Presence (PoP-SP), NPS Vatsalya, Budget 2026 14% employer §80CCD(2), and NISM Series XVII Retirement Adviser.",
		tier: "core",
		selectionMode: "fixed",
		courseIds: ["pfrda-pop-sp", "nism-xvii"],
		basePriceInr: 399,
		gstRatePct: 18,
		validityDays: 60,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"PFRDA PoP-SP + NISM Series XVII full CBT mocks",
			"Budget 2026 NPS 14% §80CCD(2) & NPS Vatsalya Cheat Sheet",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 14,
	},
	{
		code: "iibf_jaiib_180d",
		name: "IIBF JAIIB Complete 4-Paper Pro Pass (180 Days)",
		description:
			"180-day Pro prep across all 4 revised IIBF JAIIB papers (IE&IFS, PPB, AFM, RBWM) with dedicated paper mocks & EMI/FOIR/DSCR calculators.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: [
			"iibf-jaiib",
			"iibf-jaiib-ieifs",
			"iibf-jaiib-ppb",
			"iibf-jaiib-afm",
			"iibf-jaiib-rbwm",
		],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 revised JAIIB papers + zero-negative CBT simulators",
			"Deterministic EMI/FOIR/DSCR & Bond Yield Calculators",
			"RBI 2026 PSL, CRR/SLR & DICGC Watermarked Cheat Sheet",
		],
		isActive: true,
		sortOrder: 15,
	},
	{
		code: "iibf_caiib_180d",
		name: "IIBF CAIIB Complete Pro Pass — 4 Compulsory + 5 Electives (180 Days)",
		description:
			"180-day Pro prep for IIBF CAIIB covering ABM, BFM, ABFM, BRBL plus all 5 electives (Risk, IT & Digital Banking, Rural, Central Banking, HRM).",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: [
			"iibf-caiib",
			"iibf-caiib-abm",
			"iibf-caiib-bfm",
			"iibf-caiib-abfm",
			"iibf-caiib-brbl",
			"iibf-caiib-risk",
			"iibf-caiib-itdb",
			"iibf-caiib-rural",
			"iibf-caiib-cb",
			"iibf-caiib-hrm",
		],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"ABM, BFM, ABFM & BRBL CBT mock suite",
			"Deterministic Duration Gap, Credit & VaR Calculators",
			"Basel III, IRAC & SARFAESI Watermarked Cheat Sheet",
		],
		isActive: true,
		sortOrder: 16,
	},
	{
		code: "iibf_bundle_all",
		name: "IIBF All-in-One Banking & Treasury Suite (180 Days)",
		description:
			"Unlocks all 5 IIBF tracks: JAIIB, CAIIB, Certified Credit Professional (CCP), Certified Treasury Professional (CTP), and DRA.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: [
			"iibf-jaiib",
			"iibf-jaiib-ieifs",
			"iibf-jaiib-ppb",
			"iibf-jaiib-afm",
			"iibf-jaiib-rbwm",
			"iibf-caiib",
			"iibf-caiib-abm",
			"iibf-caiib-bfm",
			"iibf-caiib-abfm",
			"iibf-caiib-brbl",
			"iibf-caiib-risk",
			"iibf-caiib-itdb",
			"iibf-caiib-rural",
			"iibf-caiib-cb",
			"iibf-caiib-hrm",
			"iibf-ccp",
			"iibf-ctp",
			"iibf-dra",
		],
		basePriceInr: 2299,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 5 IIBF tracks (JAIIB + CAIIB + CCP + CTP + DRA)",
			"Full Credit, Treasury & Bond Duration Calculators",
			"All 5 Watermarked Formula & RBI Circular Cheat Sheets",
		],
		isActive: true,
		sortOrder: 17,
	},
	{
		code: "ibbi_valuer_180d",
		name: "IBBI Registered Valuer (SFA) & Insolvency (LIE) Pro Pass (180 Days)",
		description:
			"180-day Pro Pass unlocking both IBBI Registered Valuer (Securities or Financial Assets) and IBBI Limited Insolvency Examination (IBC 2016).",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["ibbi-rv-sfa", "ibbi-lie"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both IBBI Registered Valuer (SFA) & LIE (−0.25 neg CBT)",
			"Deterministic WACC/DCF & Black-Scholes ESOP Calculators",
			"Companies Act §247, IVS & IBC §53 Waterfall Cheat Sheets",
		],
		isActive: true,
		sortOrder: 18,
	},
	{
		code: "caia_l1_180d",
		name: "CAIA® Level 1 — Alternatives Pro Pass (180 Days)",
		description:
			"180-day Pro prep for CAIA® Level 1 covering PE/VC waterfalls, Hedge Funds, Real Assets, Commodities, and CDOs — with bonus NISM XIX & XXI AIF/PMS banks.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["caia-l1", "nism-xixa", "nism-xxia"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CAIA® Level 1 LOS bank + bonus NISM XIX AIF & XXI PMS mocks",
			"Deterministic Portfolio Ratios, VaR & Option Greeks Calculators",
			"Watermarked Alternatives Waterfall & Roll-Yield Cheat Sheet",
		],
		isActive: true,
		sortOrder: 19,
	},
	{
		code: "frm_p2_180d",
		name: "FRM® Part 2 — Applied Risk Management Pro Pass (180 Days)",
		description:
			"180-day Pro prep for GARP FRM® Part 2 covering Market Risk/FRTB, Credit/CVA, Operational SMA, Liquidity LCR/NSFR, and Component VaR.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["frm-part2", "frm-part1"],
		basePriceInr: 3499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"FRM® Part 2 full CBT mocks + Part 1 refresher bank",
			"Deterministic VaR/ES, Duration & Black-Scholes Calculators",
			"Basel III, FRTB & Merton Credit Risk Cheat Sheet",
		],
		isActive: true,
		sortOrder: 20,
	},
	{
		code: "frm_combo_365d",
		name: "FRM® Part 1 + Part 2 Complete 1-Year Combo Pass",
		description:
			"365-day full GARP FRM® Part 1 & Part 2 pass with all quantitative calculators and NISM Derivatives/IRD bonus banks.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["frm-part1", "frm-part2", "nism-viii", "nism-iv", "nism-i"],
		basePriceInr: 5499,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both FRM® Part 1 & Part 2 for 365 days",
			"Bonus NISM VIII, IV & I derivatives banks",
			"All Risk & Derivatives Calculators + Formula Cheat Sheets",
		],
		isActive: true,
		sortOrder: 21,
	},
	{
		code: "cwm_india_180d",
		name: "CWM® & QPFP® India Wealth Designation Suite (180 Days)",
		description:
			"180-day wealth management pass unlocking both CWM® India (Family Office, Trusts, LRS) and QPFP® India (Personal Finance Planning).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cwm-india", "qpfp-india", "cfp-india"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both CWM® India & QPFP® India + CFP® synergy bank",
			"Deterministic TVM & Portfolio Attribution Calculators",
			"Family Trust, LRS & Retirement Formula Cheat Sheets",
		],
		isActive: true,
		sortOrder: 22,
	},
	{
		code: "cmt_l1_180d",
		name: "CMT® Level 1 — Technical Analysis Pro Pass (180 Days)",
		description:
			"180-day Pro prep for CMT® Level 1 covering Dow Theory, RSI/MACD divergences, chart targets, Bollinger squeezes, and breadth.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["cmt-l1", "ncfm-technical-analysis"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CMT® Level 1 + NCFM Technical Analysis combined mocks",
			"Chart Pattern, Breadth & Position Sizing Cheat Sheets",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 23,
	},
	{
		code: "ncfm_bundle_90d",
		name: "NSE Academy NCFM All-4 Modules Bundle (90 Days)",
		description:
			"90-day bundle unlocking NCFM Capital Market, Derivatives, Technical Analysis, and Financial Modeling with −0.25 negative-marked CBT mocks.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: [
			"ncfm-capital-market",
			"ncfm-derivatives",
			"ncfm-technical-analysis",
			"ncfm-financial-modeling",
		],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 90,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 high-demand NCFM modules in one pass",
			"Deterministic WACC/DCF & Option Greeks Calculators",
			"All 4 Watermarked NCFM Formula Cheat Sheets",
		],
		isActive: true,
		sortOrder: 24,
	},
	{
		code: "prac_all_access_365d",
		name: "FintekPro Practitioner All-Access Bootcamp Pass (365 Days)",
		description:
			"365-day access to all 4 applied practitioner bootcamps: SEBI RIA/RA Compliance, HNI Tax/Estate/NRI, Credit DSA Underwriting, and NSE/BSE Financial Modeling.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: [
			"prac-ria-compliance",
			"prac-hni-tax-nri",
			"prac-credit-dsa",
			"prac-fin-modeling",
		],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"All 4 FintekPro Practitioner Bootcamps + Verified Digital Certificates",
			"All 7 Deterministic Financial, Valuation & Credit Calculators",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 25,
	},
	{
		code: "campus_b2b_50seats",
		name: "Campus-to-Capital-Markets Institutional Pack (50 Seats • 365 Days)",
		description:
			"Turnkey B2B college placement pack for 50 students unlocking NISM XII, V-A, VIII, XV, NCFM Capital Market & Financial Modeling.",
		tier: "b2b",
		selectionMode: "fixed",
		courseIds: [
			"campus-capital-markets",
			"nism-xii",
			"nism-va",
			"nism-viii",
			"nism-xv",
			"ncfm-capital-market",
			"ncfm-financial-modeling",
		],
		basePriceInr: 14999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 50,
		feebackEligible: false,
		features: [
			"50 Student Seats (₹300/student) for 365 Days",
			"Bundles NISM XII + V-A + VIII + XV + Financial Modeling",
			"Placement Readiness Diagnostic & Institutional GST Invoice",
		],
		isActive: true,
		sortOrder: 26,
	},
	{
		code: "academy_all_access_annual",
		name: "FintekPro Academy Master All-Access Annual Pass (365 Days)",
		description:
			"Unlocks EVERY course on academy.fintekpro.com — all NISM series, 7 IRDAI courses, PFRDA/NPS, 5 IIBF banking tracks, IBBI Valuer/LIE, CFP®, FRM® P1/P2, CAIA®, CFA® L1–L3/ESG, CWM®, CMT®, NCFM, and all 4 Practitioner Bootcamps.",
		tier: "annual",
		selectionMode: "all",
		courseIds: [],
		basePriceInr: 7999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Unlimited 365-day access to all 14 Academy tracks & 55+ courses",
			"All 7 deterministic financial, credit, valuation & derivatives calculators",
			"All watermarked 2026 formula cheat sheets & Wrong-Only drills",
		],
		isActive: true,
		sortOrder: 27,
	},
	{
		code: "iii_fellowship_180d",
		name: "III Insurance Career Ladder — Licentiate, AIII, FIII & Surveyor SLA (180 Days)",
		description:
			"180-day insurance technical pass unlocking III Licentiate, Associateship (AIII), Fellowship (FIII — IFRS 17/Solvency/ORSA), and IRDAI Surveyor & Loss Assessor (SLA).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["iii-licentiate", "iii-associateship", "iii-fellowship", "irdai-sla"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 4 III & Surveyor tracks (Licentiate + AIII + FIII + SLA)",
			"Reinsurance XoL, IFRS 17 CSM, VNB & IMT Depreciation Cheat Sheets",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 28,
	},
	{
		code: "reg_officers_180d",
		name: "Regulatory Officers Suite — SEBI Grade A, RBI Grade B, IFSCA & NABARD (180 Days)",
		description:
			"180-day Phase 1 & Phase 2 Paper 2 exam pass covering SEBI Grade A, RBI Grade B (FM + ESI), and IFSCA/NABARD Grade A with −0.25 negative-marked CBT mocks.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["sebi-grade-a", "rbi-grade-b", "ifsca-nabard-officer"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"SEBI Grade A + RBI Grade B + IFSCA & NABARD Grade A combined",
			"Bonus overlap access to NISM XV & IIBF Banking question pools",
			"All 3 Watermarked Statutory & Macro Formula Cheat Sheets",
		],
		isActive: true,
		sortOrder: 29,
	},
	{
		code: "bfsi_compliance_180d",
		name: "BFSI Compliance Suite — CAMS® AML, SEBI CSCRF & DPDP Act 2023 (180 Days)",
		description:
			"180-day institutional compliance pass unlocking CAMS® / IIBF AML, SEBI CSCRF Cybersecurity, and DPDP Act 2023 Data Privacy.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cams-aml", "sebi-cscrf", "dpdp-bfsi"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CAMS® AML + SEBI CSCRF + DPDP Act 2023 full case banks",
			"FATF 40, FIU-IND CTR/STR, 6-Hr CERT-In & ₹250 Cr DPDP Cheat Sheets",
			"FintekPro Verified Compliance Certificates",
		],
		isActive: true,
		sortOrder: 30,
	},
	{
		code: "global_accounting_365d",
		name: "Global Accounting & Tax Suite — US CMA®, US CPA®, ACCA® & GSTP (365 Days)",
		description:
			"365-day accounting & tax pass unlocking US CMA® (Parts 1 & 2), US CPA® Evolution, ACCA® (IFRS/FM/AFM), and Indian GSTP/ITP.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["us-cma", "us-cpa", "acca-global", "gstp-itp-india"],
		basePriceInr: 4999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"US CMA® + US CPA® + ACCA® + GSTP/ITP in one annual pass",
			"Deterministic WACC/DCF, Bond & TVM Calculators included",
			"US GAAP vs IFRS, COSO, Audit Risk & GST Rule 88A Cheat Sheets",
		],
		isActive: true,
		sortOrder: 31,
	},
	{
		code: "quant_algo_180d",
		name: "Quant, Algo Trading (SEBI 2026), Actuarial ACET & FinTech Stack (180 Days)",
		description:
			"180-day quantitative & FinTech pass covering SEBI 2025–2026 Retail Algo Trading, Actuarial ACET/CM1/CS1, and Indian FinTech Architecture (UPI/AA/ONDC).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["algo-sebi-2026", "actuarial-acet", "fintech-india-arch"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Algo Trading (SEBI 2026) + Actuarial ACET + Indian FinTech Stack",
			"Deterministic Black-Scholes Option Greeks & TVM Calculators",
			"All 3 Watermarked Quant & Architecture Cheat Sheets",
		],
		isActive: true,
		sortOrder: 32,
	},
	{
		code: "retail_investor_90d",
		name: "Retail Investor & ITR Tax Academy All-3 Pass (90 Days)",
		description:
			"90-day B2C investor pass unlocking SEBI Investor Certification, ITR-1/2/3 & Capital Gains Masterclass, and Smart Retail Direct Bonds/SGBs/REITs.",
		tier: "core",
		selectionMode: "fixed",
		courseIds: ["sebi-investor-cert", "itr-capital-gains", "retail-fixed-income"],
		basePriceInr: 499,
		gstRatePct: 18,
		validityDays: 90,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"SEBI Investor Cert + ITR-1/2/3 Capital Gains + Direct Bonds/SGBs",
			"AIS Reconciliation, Schedule FA & OBPP ₹10k Bond Cheat Sheets",
			"Deterministic Bond Duration & SIP TVM Calculators",
		],
		isActive: true,
		sortOrder: 33,
	},
	{
		code: "caia_combo_365d",
		name: "CAIA® Level 1 + Level 2 Complete 1-Year Combo Pass",
		description:
			"365-day full CAIA® Level 1 & Level 2 alternatives pass with bonus NISM XIX AIF & XXI PMS banks.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["caia-l1", "caia-l2", "nism-xixa", "nism-xxia"],
		basePriceInr: 5499,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both CAIA® Level 1 & Level 2 for 365 days",
			"Bonus NISM XIX AIF & XXI PMS mocks",
			"Waterfalls, KS-PME, Portable Alpha & ODD Cheat Sheets",
		],
		isActive: true,
		sortOrder: 34,
	},
	{
		code: "cmt_combo_365d",
		name: "CMT® Level 1, 2 & 3 Complete 1-Year Combo Pass",
		description:
			"365-day full CMT® Level 1, 2 & 3 technical analysis pass with NCFM Technical Analysis bonus bank.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cmt-l1", "cmt-l2", "ncfm-technical-analysis"],
		basePriceInr: 4999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Complete CMT® Level 1, Level 2 & Level 3 prep for 365 days",
			"Bonus NCFM Technical Analysis bank",
			"Dow Theory, Walk-Forward, VRP & RRG Rotation Cheat Sheets",
		],
		isActive: true,
		sortOrder: 35,
	},
	{
		code: "rera_infra_180d",
		name: "RERA Real Estate Agent & Infrastructure Project Finance Pass (180 Days)",
		description:
			"180-day real-asset pass unlocking MahaRERA / State RERA Agent Licensing and Infrastructure Project Finance Modeling (PPP, HAM, LLCR/PLCR, P90 & NaBFID).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["rera-agent-cert", "infra-project-finance"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"MahaRERA / State RERA Agent Exam + Infra Project Finance Suite",
			"70% Escrow, Carpet Area, LLCR/PLCR & NHAI HAM Cheat Sheets",
			"Deterministic Credit/DSCR & WACC/DCF Calculators included",
		],
		isActive: true,
		sortOrder: 36,
	},
	{
		code: "governance_forensic_180d",
		name: "Board Governance (IICA ID) & Forensic Audit (CFE® / FAFD) Pass (180 Days)",
		description:
			"180-day executive & audit pass unlocking IICA Independent Director Proficiency Exam, ACFE CFE®, and Indian Forensic Accounting (Benford's Law, RBI RFA & SFIO).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["iica-independent-director", "cfe-fraud-examiner", "forensic-audit-india"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"IICA Independent Director + ACFE CFE® + Indian Forensic Audit",
			"Companies Act §149/LODR, Fraud Triangle & Benford's Law Cheat Sheets",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 37,
	},
	{
		code: "trade_treasury_180d",
		name: "Trade Finance (CDCS®), EXIM / FEMA & Global Treasury (AFP CTP®) Pass (180 Days)",
		description:
			"180-day corporate banking & treasury pass unlocking CDCS®/CSDG® (UCP 600/Incoterms 2020), Indian EXIM/FEMA (EDPMS/IDPMS/PCFC), and AFP CTP®.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cdcs-trade-finance", "exim-fema-india", "afp-ctp-global"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CDCS® Trade Finance + Indian EXIM/FEMA + AFP CTP® Treasury",
			"UCP 600, Incoterms 2020, EDPMS/PCFC & ISO 20022 Cheat Sheets",
			"Deterministic Bond Duration & Credit Calculators included",
		],
		isActive: true,
		sortOrder: 38,
	},
	{
		code: "climate_carbon_180d",
		name: "Climate Risk (GARP SCR®) & Indian Carbon Markets (CCTS) Pass (180 Days)",
		description:
			"180-day climate finance pass unlocking GARP SCR® (NGFS Scenarios, ISSB S2, PCAF, EU CBAM) and India CCTS / RBI Green Deposits.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["garp-scr", "india-ccts-carbon", "cfa-esg"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"GARP SCR® + India CCTS Carbon Markets + bonus CFA® ESG bank",
			"NGFS Scenarios, PCAF Financed Emissions & BEE/CERC CCTS Cheat Sheets",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 39,
	},
	{
		code: "cross_border_gcc_365d",
		name: "Cross-Border GCC & NRI Suite — CISI (UK/UAE), US EA & FINRA SIE/65 (365 Days)",
		description:
			"365-day global licensing pass unlocking CISI (UK FCA / DIFC / ADGM), US Enrolled Agent (IRS SEE Parts 1–3), and FINRA SIE & Series 65.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cisi-uk-uae", "us-ea-irs", "finra-sie-65"],
		basePriceInr: 4499,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CISI UK/UAE + US Enrolled Agent (IRS) + FINRA SIE & Series 65",
			"DIFC/ADGM, UCITS, FBAR $10k, Wash Sales & SIPC/ADV Cheat Sheets",
			"All 7 Deterministic Financial & Tax Calculators included",
		],
		isActive: true,
		sortOrder: 40,
	},
	{
		code: "vc_ma_deals_180d",
		name: "VC Startup Cap Tables & India M&A / LBO Dealmaking Pass (180 Days)",
		description:
			"180-day dealmaking pass unlocking Startup Valuation/CCPS/ESOPs/FEMA FDI and India M&A/PE/LBO (SEBI SAST 25%, CCI ₹2,000 Cr & Slump Sale §50B).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["startup-vc-captable", "ma-lbo-india"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Startup VC Cap Tables + India M&A / PE / LBO Bootcamps",
			"Deterministic WACC/DCF & Option Greeks Calculators included",
			"CCPS Liquidation Pref, FEMA FC-GPR & SEBI SAST Cheat Sheets",
		],
		isActive: true,
		sortOrder: 41,
	},
	{
		code: "ai_finance_tools_180d",
		name: "GenAI, Python, SQL & CFO Power BI Finance Automation Pass (180 Days)",
		description:
			"180-day modern finance tech pass unlocking Python/SQL/GenAI for Equity & Risk and Financial Excel/Power Query/Power BI CFO MIS Dashboards.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["genai-python-finance", "excel-powerbi-cfo"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"GenAI/Python/SQL for Finance + Excel/Power BI CFO MIS Bootcamps",
			"RAG Filing Architecture, DAX Measures & FAST Color Cheat Sheets",
			"FintekPro Verified Analytics Certificates",
		],
		isActive: true,
		sortOrder: 42,
	},
	{
		code: "commodities_agri_180d",
		name: "Commodity Hedging (MCX/LME) & Agri-Warehouse Finance (e-NWR) Pass (180 Days)",
		description:
			"180-day physical-markets pass unlocking Corporate Commodity Hedging (GML, Crack Spreads, Ind AS 109) and WDRA e-NWR Agri-Warehouse Financing.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["commodity-hedging", "agri-enwr-finance"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"MCX/LME/IIBX Corporate Commodity Hedging + WDRA e-NWR Agri-Finance",
			"Gold Metal Loans, 3:2:1 Crack Spreads & RBI ₹75L PSL Cheat Sheets",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 43,
	},
	{
		code: "internal_audit_erm_180d",
		name: "Internal Audit (CIA® — IIA) & BFSI Operational Resilience Pass (180 Days)",
		description:
			"180-day audit & resilience pass unlocking IIA CIA® (Parts 1–3) and BFSI Operational Resilience (RBI 2023 IT Outsourcing, ISO 22301 & ISO 31000 ERM).",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cia-internal-auditor", "bfsi-ops-resilience"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"IIA CIA® Parts 1–3 + BFSI Operational Resilience / RBI Outsourcing",
			"Three Lines Model, 5-Yr QAIP, MTPD/RTO & Leading KRI Cheat Sheets",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 44,
	},
	{
		code: "securitization_credit_180d",
		name: "Indian Securitization (PTCs), RBI Co-Lending & Credit Rating Pass (180 Days)",
		description:
			"180-day structured debt pass unlocking RBI 2021 Securitization (PTCs/DA/MRR/MHP), RBI Co-Lending (20%/80%), and Corporate/Sovereign Credit Rating Analysis.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["securitization-colending", "credit-rating-analysis"],
		basePriceInr: 2999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"PTCs & Co-Lending + CRISIL/ICRA/S&P Credit Rating Methodology",
			"MRR/MHP, True Sale, SEBI (CE)/(SO) & HoldCo Notching Cheat Sheets",
			"Deterministic Bond Duration & Credit Calculators included",
		],
		isActive: true,
		sortOrder: 45,
	},
	{
		code: "step_family_office_365d",
		name: "UHNI Trust Law (STEP®) & Indian Family Business / CSR Pass (365 Days)",
		description:
			"365-day UHNI succession pass unlocking STEP® International Trust & Estate Management (DIFC/ADGM Foundations, §161/§164) and Family Business / §135 CSR / SSE.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["step-trust-estate", "family-business-csr"],
		basePriceInr: 3999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"STEP® International Trusts + Indian Family Business / CSR / SSE",
			"Three Certainties, DIFC Wills, §164 MMR & §135 CSR Cheat Sheets",
			"Deterministic TVM & Portfolio Calculators included",
		],
		isActive: true,
		sortOrder: 46,
	},
	{
		code: "singapore_apac_365d",
		name: "Singapore MAS CMFAS, VCCs & APAC Private Banking Pass (365 Days)",
		description:
			"365-day APAC wealth pass covering Singapore Umbrella VCCs, MAS 13O/13U Family Office Tax Schemes, SFA Accredited Investor, FAA BSC & STRO AML.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["sg-mas-cmfas"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"MAS CMFAS, Umbrella VCC & Section 13O/13U Family Office Suite",
			"SFA AI Opt-In, Balanced Scorecard & India–SG DTAA Cheat Sheet",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 47,
	},
	{
		code: "vda_rwa_180d",
		name: "India VDA Tax (§115BBH/§194S), FIU-IND & RWA Tokenization Pass (180 Days)",
		description:
			"180-day digital-asset compliance pass covering 30% VDA tax, 1% TDS, FIU-IND VASP PMLA rules, FATF Travel Rule, and institutional RWA tokenization.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["vda-rwa-india"],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"India VDA Tax (§115BBH/§194S) + FIU-IND Travel Rule + RWA Tokenization",
			"Watermarked Digital Assets Tax & PMLA Compliance Cheat Sheet",
			"FintekPro Verified Compliance Certificate",
		],
		isActive: true,
		sortOrder: 48,
	},
	{
		code: "advisor_growth_180d",
		name: "Behavioral Finance & Scaling a ₹100 Cr+ Wealth Practice Pass (180 Days)",
		description:
			"180-day partner growth pass unlocking Applied Behavioral Finance and Scaling a ₹100 Cr+ Indian MFD/RIA Practice — 100% Partner Fee-Back eligible.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["behavioral-finance-india", "scale-wealth-practice"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: true,
		features: [
			"Behavioral Finance + Scaling a ₹100 Cr+ MFD/RIA Practice",
			"Loss Aversion, Trail Annuity & Book Valuation Cheat Sheets",
			"100% Partner Fee-Back eligible on FintekPro Partner Empanelment",
		],
		isActive: true,
		sortOrder: 49,
	},
	{
		code: "microfinance_sfb_180d",
		name: "RBI Microfinance (NBFC-MFI), Small Finance Banks & UCB Pass (180 Days)",
		description:
			"180-day financial-inclusion pass covering RBI 2022 Microfinance MD (₹3L cap, 50% FOIR), MFIN/Sa-Dhan SRO rules, SFB 75% PSL & UCB 4-Tier CRAR.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["rbi-mfi-sfb"],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"RBI 2022 Microfinance + SFB + UCB 4-Tier Regulatory Suite",
			"Deterministic Credit/FOIR Calculator & Watermarked Cheat Sheet",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 50,
	},
	{
		code: "muni_public_fin_180d",
		name: "Municipal Bonds (SEBI ILMDS), SDLs & Public-Private VGF Pass (180 Days)",
		description:
			"180-day public-finance pass covering SEBI ILMDS Municipal Debt, AMRUT grants, RBI SDLs, DEA VGF & NIIF sovereign co-investment.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["muni-bonds-vgf"],
		basePriceInr: 1299,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Municipal Bonds (ILMDS) + SDLs + DEA VGF & NIIF Suite",
			"Deterministic Bond Duration Calculator & Watermarked Cheat Sheet",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 51,
	},
	{
		code: "gift_leasing_180d",
		name: "GIFT City Aircraft & Ship Leasing Finance (IFSCA) Pass (180 Days)",
		description:
			"180-day institutional leasing pass covering IFSCA Aviation & Maritime Leasing, Cape Town IBC carve-out, §80LA tax arbitrage & Bareboat SPVs.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["gift-aviation-shipping"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"GIFT City Aircraft & Ship Leasing (IFSCA) full case bank",
			"Cape Town Carve-Out, ACMI/Bareboat & §80LA Cheat Sheet",
			"Deterministic WACC/DCF & Credit Calculators included",
		],
		isActive: true,
		sortOrder: 52,
	},
	{
		code: "distressed_arc_180d",
		name: "Asset Reconstruction (ARCs), SRs & Distressed Debt Pass (180 Days)",
		description:
			"180-day special-situations pass covering RBI ARC ₹300 Cr NOF, 15:85 SRs, RR1–RR5 ratings, Swiss Challenge ROFR, Fulcrum Security & NARCL.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["arc-distressed-debt"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"ARCs, Security Receipts & Distressed Debt full bank (+ IBBI LIE overlap)",
			"Swiss Challenge, RR1–RR5 & NARCL 15:85 Cheat Sheet",
			"Deterministic WACC/DCF Calculator included",
		],
		isActive: true,
		sortOrder: 53,
	},
	{
		code: "islamic_finance_180d",
		name: "Islamic Finance & Sukuk Structuring (CISI IFQ / AAOIFI) Pass (180 Days)",
		description:
			"180-day global Islamic finance pass covering Riba/Gharar/Maysir, Murabaha, Ijara, Mudaraba/Musharaka, Sukuk, Takaful & AAOIFI equity screening.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["islamic-finance-ifq"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CISI IFQ & AAOIFI Islamic Finance + Sukuk CBT mocks",
			"Shariah Contracts, Sukuk & <30% Debt/<5% Impure Screening Cheat Sheet",
			"Wrong-Only Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 54,
	},
	{
		code: "sector_valuation_180d",
		name: "Sector Equity Valuation Labs — SaaS/FinTech & Pharma/Hospitals (180 Days)",
		description:
			"180-day equity research pass unlocking both SaaS/FinTech Unit Economics (ARR/NRR/Rule of 40) and Indian Pharma/Hospitals/Chemicals Labs.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["saas-fintech-val", "pharma-hospital-val"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both SaaS/FinTech & Indian Pharma/Hospitals/Chem Research Labs",
			"NRR, Rule of 40, USFDA Para IV & ARPOB/ALOS Cheat Sheets",
			"Deterministic WACC/DCF Calculator included",
		],
		isActive: true,
		sortOrder: 55,
	},
	{
		code: "global_mobility_180d",
		name: "Global Mobility, Expat Tax (SSAs), Labour Codes & CXO Comp Pass (180 Days)",
		description:
			"180-day HR-finance & mobility pass covering EPFO Certificates of Coverage, Tax Equalization, Code on Wages 50%, Gratuity & RSU workday sourcing.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["expat-mobility-comp"],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Expat Tax Equalization, SSAs, Labour Codes & CXO LTI Suite",
			"Gratuity §10(10), Phantom Stock & OECD RSU Sourcing Cheat Sheet",
			"FintekPro Verified Mobility & Comp Certificate",
		],
		isActive: true,
		sortOrder: 56,
	},
	// =========================================================================
	// WAVE 9: STUDENT GROWTH & CAMPUS PLACEMENT PASSES (Student-Friendly Pricing)
	// =========================================================================
	{
		code: "campus_placements_180d",
		name: "IB, Equity Research & Big 4 Placement Bootcamp Pass (180 Days)",
		description:
			"Student placement accelerator covering Investment Banking & Valuation interviews, Big 4 FDD/Audit/Tax, and Equity Research Stock Pitch Lab.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["student-ib-valuation-prep", "student-big4-fdd-audit", "student-equity-pitch-lab"],
		basePriceInr: 499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"IB Valuation, Big 4 FDD/Audit & Stock Pitch Interview Drills",
			"3-Statement, EV Bridge, Ind AS 116 & Forensic Red-Flag Cheat Sheet",
			"Verifiable FP-ACAD LinkedIn Placement Certificate + Live WACC/DCF Calculator",
		],
		isActive: true,
		sortOrder: 57,
	},
	{
		code: "banking_govt_exams_180d",
		name: "SBI/IBPS PO, NABARD Grade A & LIC AAO Banking Exams Pass (180 Days)",
		description:
			"180-day timed CBT exam pass (-0.25 negative marking) covering RBI Monetary Policy, PSL, NPA norms, NABARD ESI/ARD, and LIC AAO Insurance Awareness.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["govt-sbi-ibps-po", "govt-nabard-lic-aao"],
		basePriceInr: 299,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"SBI PO, IBPS PO, NABARD Grade A & LIC AAO Timed CBT Mocks (−0.25 Neg)",
			"RBI LAF Corridor, PSL, DICGC, KCC & Insurance Act Cheat Sheet",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 58,
	},
	{
		code: "ca_cs_cma_bridge_180d",
		name: "CA Inter FM/Tax, CS Securities Law & CMA Costing Companion Pass (180 Days)",
		description:
			"180-day rapid MCQ & formula revision companion for CA, CS, and CMA students covering Leverage, WACC, Budget 2026 Tax, GST RCM, SEBI LODR/SAST & Variances.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["student-ca-inter-fm-tax", "student-cs-cma-corp-law"],
		basePriceInr: 399,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CA Inter FM & Tax + CS Executive Securities Law + CMA Strategic Costing",
			"Leverage, CCC, Variance Analysis & Budget 2026 Capital Gains Cheat Sheet",
			"Verifiable FP-ACAD Digital Certificate + Live Financial Calculators",
		],
		isActive: true,
		sortOrder: 59,
	},
	{
		code: "finance_analytics_tools_180d",
		name: "Excel, SQL, Power BI & Python for Finance Students Pass (180 Days)",
		description:
			"180-day practical toolkit pass covering XLOOKUP/XIRR modeling, SQL window functions, Power BI Star Schemas, and Python portfolio backtesting.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["student-excel-sql-finance", "student-python-market-data"],
		basePriceInr: 299,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Excel/SQL/Power BI + Python Portfolio Analytics & Backtesting",
			"XIRR, SQL LAG(), Max Drawdown & Markowitz Cheat Sheet",
			"Verifiable FP-ACAD LinkedIn Certificate for Finance & Data Resumes",
		],
		isActive: true,
		sortOrder: 60,
	},
	{
		code: "fintech_payments_pm_180d",
		name: "FinTech, UPI/NPCI, Account Aggregator & Payments PM Pass (180 Days)",
		description:
			"180-day India Stack & FinTech Product Management pass covering UPI TPAP/PSP rails, Account Aggregator FIP/FIU consent, RBI PA Escrow & Digital Lending KFS.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["student-upi-aa-fintech"],
		basePriceInr: 399,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"UPI/NPCI, Account Aggregator, CoFT Tokenization & RBI Digital Lending",
			"India Stack Architecture & PA/PG Compliance Cheat Sheet",
			"Verifiable FP-ACAD FinTech Product Certificate for Campus Placements",
		],
		isActive: true,
		sortOrder: 61,
	},
	{
		code: "student_money_ipo_180d",
		name: "Student Personal Finance, First Salary & IPO DRHP Starter Pass (180 Days)",
		description:
			"Ultra-accessible ₹99 starter pass for college students & freshers: CTC decoding, ₹12.75L New Regime tax, SIP compounding, CIBIL hygiene & Indian IPO DRHP forensics.",
		tier: "core",
		selectionMode: "fixed",
		courseIds: ["student-first-salary-tax", "student-ipo-drhp-101"],
		basePriceInr: 99,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"First Salary Tax (§115BAC), Emergency Fund, SIP & CIBIL Hygiene",
			"Stock Market 101 & Indian IPO DRHP Forensics (OFS vs Fresh, Lock-Ins)",
			"1-Click Verifiable FP-ACAD LinkedIn Starter Certificate",
		],
		isActive: true,
		sortOrder: 62,
	},
	// =========================================================================
	// WAVE 10: CBSE/ICSE COMMERCE, CUET-UG & B.TECH QUANT / FINTECH PASSES
	// =========================================================================
	{
		code: "cbse_icse_commerce_180d",
		name: "CBSE / ICSE Class 11–12 Accountancy, Economics & Applied Math Pass (180 Days)",
		description:
			"180-day board & Olympiad companion covering Class 11–12 Accountancy (AS 3, Ratios, §52), Macroeconomics, CBSE Applied Math (241), FMM & NCFE NFLAT.",
		tier: "core",
		selectionMode: "fixed",
		courseIds: ["school-cbse-accountancy-eco", "school-cbse-applied-math-fmm"],
		basePriceInr: 199,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"CBSE/ICSE Class 11–12 Accountancy, Macro & Applied Math (241) Drills",
			"AS 3 Cash Flow, Ratios, Sinking Fund, Perpetuity & FMM Cheat Sheet",
			"Verifiable FP-ACAD Academic Achievement Certificate + Live TVM Calculator",
		],
		isActive: true,
		sortOrder: 63,
	},
	{
		code: "cuet_ug_commerce_180d",
		name: "CUET-UG Accountancy, Business Studies & Economics CBT Pass (180 Days)",
		description:
			"180-day NTA CUET-UG timed CBT mock pass (−0.20 negative marking) targeting SRCC, DU North Campus & top commerce colleges.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["cuet-ug-accountancy-bst", "cuet-ug-economics"],
		basePriceInr: 249,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Authentic CUET-UG (−0.20 Neg) Timed CBT Mocks for Accounts, BST & Eco",
			"Partnership §48, Share Forfeiture, Multiplier & LPG 1991 Cheat Sheet",
			"Wrong-Only Re-attempt Drill & Chapter Weakness Heatmap",
		],
		isActive: true,
		sortOrder: 64,
	},
	{
		code: "btech_quant_strats_180d",
		name: "B.Tech Quant, Probability & Strats Interview Prep Pass (180 Days)",
		description:
			"180-day engineering-to-quant interview accelerator covering probability brainteasers, Kelly Criterion, PSD/PCA Linear Algebra, Itô's Lemma & Monte Carlo.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["btech-quant-probability", "btech-stochastic-lin-alg"],
		basePriceInr: 499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Quant Probability Brainteasers, Bayes, Martingales & Kelly Criterion",
			"Yield-Curve PCA, Itô's Lemma, Black-Scholes & Ledoit-Wolf Shrinkage",
			"Verifiable FP-ACAD Quant Certificate + Live Option Greeks & VaR Calculators",
		],
		isActive: true,
		sortOrder: 65,
	},
	{
		code: "btech_fintech_ml_180d",
		name: "FinTech Systems Engineering & ML for Finance (B.Tech/CS) Pass (180 Days)",
		description:
			"180-day FinTech & AI engineering pass covering idempotent payment APIs, immutable double-entry ledgers, Transactional Outbox, 3-way recon, Credit KS/PSI & Financial RAG.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["btech-fintech-systems", "btech-ml-credit-rag"],
		basePriceInr: 499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Idempotency, Immutable Double-Entry Ledgers, Outbox & 3-Way Recon",
			"Credit Risk KS/WOE/IV, Fraud PR-AUC, Purged K-Fold & Anti-Hallucination RAG",
			"Verifiable FP-ACAD LinkedIn Engineering Certificate for Campus Placements",
		],
		isActive: true,
		sortOrder: 66,
	},
	{
		code: "academy_ce_annual_pro",
		name: "Annual Professional CE & CPE Renewal Pass (365 Days)",
		description:
			"Full-year Continuing Education access across all 14 Wave 11–15 CE tracks (42.0 Structured CE Hours incl. 2.0 Ethics, 6.0 ICSI CS & 3.0 ICMAI CMA) covering NISM CPE, 2026 Circulars, PMLA/CSCRF, Fiduciary Ethics, US Equities/Schedule FA, Unlisted/ESOP, OBPP Bonds, LAS/LAMF, New IT Act, Tax Harvesting, Claims Advocacy, ICSI LODR/MR-3 & ICMAI Cost Audit/GST.",
		tier: "annual",
		selectionMode: "fixed",
		courseIds: [
			"ce-nism-cpe-multi",
			"ce-regulatory-circulars-2026",
			"ce-pmla-aml-cscrf",
			"ce-fiduciary-ethics-practice",
			"ce-us-equities-schedule-fa",
			"ce-unlisted-preipo-esop",
			"ce-fixed-income-obpp-desk",
			"ce-las-lamf-credit-desk",
			"ce-new-income-tax-act",
			"ce-portfolio-tax-harvesting",
			"ce-insurance-claims-ombudsman",
			"ce-icsi-lodr-rpt-pit",
			"ce-icsi-secretarial-mca-v3",
			"ce-icmai-cost-audit-gst",
			"nism-cpe-mf",
			"nism-cpe-ia",
			"nism-cpe-ra",
			"nism-cpe-ed",
			"nism-cpe-pms",
			"nism-cpe-aif",
		],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"All 14 Continuing Education Tracks (42.0 Structured CE Hours incl. 2.0 Ethics)",
			"CA + CS + CMA Trilogy + 6 NISM CPE Refresher Suites",
			"SHA-256 Annual CE Transcript CSV Export for ICAI / ICSI / ICMAI / FPSB / CFA",
		],
		isActive: true,
		sortOrder: 67,
	},
	{
		code: "academy_ce_b2b_25",
		name: "Firm Annual CE & Compliance 25-Seat Pack (365 Days)",
		description:
			"Enterprise annual continuing education pack for RIA firms, MFD houses, broking desks, CA, PCS & CMA firms — 25 seats covering all 14 CE tracks (42.0 hrs) & NISM/ICSI/ICMAI readiness.",
		tier: "b2b",
		selectionMode: "fixed",
		courseIds: [
			"ce-nism-cpe-multi",
			"ce-regulatory-circulars-2026",
			"ce-pmla-aml-cscrf",
			"ce-fiduciary-ethics-practice",
			"ce-us-equities-schedule-fa",
			"ce-unlisted-preipo-esop",
			"ce-fixed-income-obpp-desk",
			"ce-las-lamf-credit-desk",
			"ce-new-income-tax-act",
			"ce-portfolio-tax-harvesting",
			"ce-insurance-claims-ombudsman",
			"ce-icsi-lodr-rpt-pit",
			"ce-icsi-secretarial-mca-v3",
			"ce-icmai-cost-audit-gst",
			"nism-cpe-mf",
			"nism-cpe-ia",
			"nism-cpe-ra",
			"nism-cpe-ed",
			"nism-cpe-pms",
			"nism-cpe-aif",
		],
		basePriceInr: 9999,
		gstRatePct: 18,
		validityDays: 365,
		seatCount: 25,
		feebackEligible: false,
		features: [
			"25 Redeemable Annual CE & Compliance Seats (FP-SEAT codes)",
			"Mandatory Annual PMLA/AML, SEBI CSCRF & All 14 CE Tracks (CA/CS/CMA/RIA)",
			"GST Tax Invoice + Audit-Ready CE Completion Transcripts",
		],
		isActive: true,
		sortOrder: 68,
	},
	{
		code: "reits_smreits_180d",
		name: "REITs, InvITs & SEBI SM-REITs Yield Specialist Pass (180 Days)",
		description:
			"180-day specialist pass covering SEBI SM-REITs (₹50–500 Cr, ₹10L), 90% NDCF rules, §115UA 3-way distribution taxes, §56(2)(xii), and 12m listed LTCG.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["reits-invits-smreits"],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"SEBI SM-REITs, Mainboard REITs & Infrastructure InvITs Prep",
			"Section 115UA NDCF Tax Split & Cap-Rate Cheat Sheet",
			"Verifiable FP-ACAD LinkedIn Specialist Certificate (3.0 CE Hrs)",
		],
		isActive: true,
		sortOrder: 69,
	},
	{
		code: "gift_ifsc_fme_180d",
		name: "GIFT City IFSC FME / FIF & FEMA FDI/ODI Suite Pass (180 Days)",
		description:
			"180-day institutional pass spanning IFSCA Fund Management Entities, USD 10M FIFs, §80LA / §10(4D), RBI OI Rules 2022, FC-GPR/FC-TRS, FLA Return & FEMA §15 compounding.",
		tier: "bundle",
		selectionMode: "fixed",
		courseIds: ["gift-ifsc-fme-fema", "fema-fdi-odi-structuring"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: [
			"Both GIFT City IFSC FME/FIF & FEMA FDI/ODI Structuring Courses",
			"§80LA, §10(4D), 2-Layer Rule & FIRMS Deadline Cheat Sheet",
			"Verifiable FP-ACAD Institutional Certificate (4.0 CE Hrs)",
		],
		isActive: true,
		sortOrder: 70,
	},
	{
		code: "nism_fund_compliance_180d",
		name: "NISM Series III-C & XIX-D / XIX-E Modular AIF Pass (180 Days)",
		description: "Fund-based compliance (AMC/AIF/PMS/REIT) plus modular Cat I/II/III AIF Manager preparation.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["nism-iiic", "nism-xixd", "nism-xixe"],
		basePriceInr: 1499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["SCORES 2.0, PPM Audits & Chinese Walls", "Demat AIF Units, Reg 29B & 2× Leverage", "4.0 CE Hrs + Watermarked Cheat Sheet"],
		isActive: true,
		sortOrder: 71,
	},
	{
		code: "icai_indas_audit_180d",
		name: "ICAI Post-Qualification: Ind AS 109, IFRS 17 & Bank Audit Pass (180 Days)",
		description: "3-Stage ECL, RBI SMA/NPA, IFRS 17 CSM, LFAR, 18-char UDIN & DISA ITGC preparation.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["icai-indas-bank-audit"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["Ind AS 109 / 117 & RBI IRAC Rules", "Bank Concurrent Audit & DISA Controls", "4.0 CE Hrs Auto-Posted to ICAI Ledger"],
		isActive: true,
		sortOrder: 72,
	},
	{
		code: "ibbi_rv_land_plant_180d",
		name: "IBBI Registered Valuer — L&B + P&M Pass (180 Days)",
		description: "Completes the IBBI Registered Valuer trilogy alongside SFA.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["ibbi-rv-land-plant"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["Income Cap, HBU 4-Part & DRC", "Physical/Functional/Economic Obsolescence", "3.0 CE Hrs + Verifiable Certificate"],
		isActive: true,
		sortOrder: 73,
	},
	{
		code: "cipm_gips_180d",
		name: "CIPM® & GIPS® Performance Measurement Pass (180 Days)",
		description: "TWRR, Modified Dietz, Brinson Attribution, Information Ratio & GIPS® composite compliance.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["cipm-gips-performance"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["TWRR vs MWRR & Brinson Attribution", "Firm-Wide GIPS® Composite Standards", "3.0 CE Hrs (CFA® PL Ready)"],
		isActive: true,
		sortOrder: 74,
	},
	{
		code: "basel_icaap_180d",
		name: "Basel III / IV, ICAAP, IRRBB & Bank ALM Pass (180 Days)",
		description: "RBI 11.5% CRAR+CCB, Basel IV 72.5% Output Floor, LCR/NSFR, ΔEVE/ΔNII & Reverse Stress.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["basel-icaap-ecl-risk"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["RBI Basel III & Basel IV Output Floor", "LCR, NSFR & IRRBB Sensitivity", "3.0 CE Hrs (GARP® CPD Ready)"],
		isActive: true,
		sortOrder: 75,
	},
	{
		code: "uae_tax_adit_180d",
		name: "UAE Corporate Tax (9%), GCC VAT & ADIT® Pass (180 Days)",
		description: "0%/9% slabs, QFZP substance, AED 3M SBR, 5% VAT, Pillar Two 15% & India–UAE DTAA.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["uae-corp-tax-adit"],
		basePriceInr: 2499,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["UAE CT Law, QFZP & Small Business Relief", "GCC VAT & Pillar Two 15% GMT", "3.0 CE Hrs (ICAI Ledger Ready)"],
		isActive: true,
		sortOrder: 76,
	},
	{
		code: "cisa_free_ai_180d",
		name: "CISA®, BFSI IT Audit & RBI FREE-AI Governance Pass (180 Days)",
		description: "RBI FREE-AI 7 Sutras, SR 11-7 MRM, SEBI AI Liability, ITGC & RAG safety.",
		tier: "specialist",
		selectionMode: "fixed",
		courseIds: ["cisa-free-ai-governance"],
		basePriceInr: 1999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["RBI FREE-AI & SR 11-7 Validation", "SEBI AI Liability & Prompt-Injection Defense", "3.0 CE Hrs (SEBI_PMLA Ready)"],
		isActive: true,
		sortOrder: 77,
	},
	{
		code: "wealthtech_rta_ops_180d",
		name: "WealthTech Ops, RTA (CAMS/KFintech) & KRA/KYC Pass (180 Days)",
		description: "3 PM NAV realization, MFCentral, KRA Validated tiers, EUIN, UPI AutoPay & transmission.",
		tier: "core",
		selectionMode: "fixed",
		courseIds: ["wealthtech-rta-ops"],
		basePriceInr: 999,
		gstRatePct: 18,
		validityDays: 180,
		seatCount: 1,
		feebackEligible: false,
		features: ["Uniform 3 PM NAV & MFCentral Workflows", "KYC Validated vs Registered & EUIN", "2.0 CE Hrs (B2B Ops Onboarding)"],
		isActive: true,
		sortOrder: 78,
	},
];

export const DEFAULT_NISM_COUPONS: NismCouponCatalogItem[] = [
	{
		code: "LAUNCH20",
		description: "Launch Offer — 20% off any FintekPro Academy NISM Pro Pass",
		discountType: "percent",
		discountValue: 20,
		applicablePlanCodes: [],
		maxRedemptions: 500,
		redemptionsCount: 0,
		partnerOnly: false,
		expiresAt: "2027-03-31T23:59:59Z",
		isActive: true,
	},
	{
		code: "PARTNER50",
		description: "Empaneled FintekPro Partner Loyalty — 50% off any NISM Pro Pass",
		discountType: "percent",
		discountValue: 50,
		applicablePlanCodes: [],
		maxRedemptions: null,
		redemptionsCount: 0,
		partnerOnly: true,
		expiresAt: null,
		isActive: true,
	},
	{
		code: "BUY2GET1",
		description: "Bundle Saver — ₹250 flat off any Career Track or All-Access Pass",
		discountType: "flat",
		discountValue: 250,
		applicablePlanCodes: [
			"nism_bundle_ria",
			"nism_bundle_deriv",
			"nism_bundle_alts",
			"nism_all_annual",
			"academy_global_annual",
		],
		maxRedemptions: 1000,
		redemptionsCount: 0,
		partnerOnly: false,
		expiresAt: "2027-06-30T23:59:59Z",
		isActive: true,
	},
	{
		code: "EARLYBIRD25",
		description: "Global Academy Launch Offer — 25% off CFP® India, FRM® Part 1 & Global Annual Pass",
		discountType: "percent",
		discountValue: 25,
		applicablePlanCodes: [
			"cfp_india_180d",
			"frm_p1_180d",
			"frm_p2_180d",
			"frm_combo_365d",
			"caia_l1_180d",
			"cwm_india_180d",
			"cmt_l1_180d",
			"ibbi_valuer_180d",
			"reg_officers_180d",
			"bfsi_compliance_180d",
			"global_accounting_365d",
			"quant_algo_180d",
			"caia_combo_365d",
			"cmt_combo_365d",
			"governance_forensic_180d",
			"trade_treasury_180d",
			"climate_carbon_180d",
			"cross_border_gcc_365d",
			"vc_ma_deals_180d",
			"ai_finance_tools_180d",
			"internal_audit_erm_180d",
			"securitization_credit_180d",
			"step_family_office_365d",
			"singapore_apac_365d",
			"gift_leasing_180d",
			"distressed_arc_180d",
			"islamic_finance_180d",
			"sector_valuation_180d",
			"academy_global_annual",
			"academy_all_access_annual",
		],
		maxRedemptions: 1000,
		redemptionsCount: 0,
		partnerOnly: false,
		expiresAt: "2027-06-30T23:59:59Z",
		isActive: true,
	},
];

async function withBackoffRetry<T>(
	fn: () => Promise<T>,
	maxAttempts = 3,
): Promise<T> {
	let lastErr: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fn();
		} catch (err) {
			lastErr = err;
			if (attempt < maxAttempts) {
				await new Promise((resolve) =>
					setTimeout(resolve, 250 * Math.pow(2, attempt - 1)),
				);
			}
		}
	}
	throw lastErr;
}

function mapPlanRow(row: NismPassPlanRow): NismPlanCatalogItem {
	return {
		code: row.code,
		name: row.name,
		description: row.description,
		tier: row.tier as NismPlanCatalogItem["tier"],
		selectionMode: row.selectionMode as NismPlanCatalogItem["selectionMode"],
		courseIds: Array.isArray(row.courseIds) ? row.courseIds : [],
		basePriceInr: Number(row.basePriceInr),
		gstRatePct: Number(row.gstRatePct),
		validityDays: row.validityDays,
		seatCount: row.seatCount,
		feebackEligible: row.feebackEligible,
		features: Array.isArray(row.features) ? row.features : [],
		isActive: row.isActive,
		sortOrder: row.sortOrder,
	};
}

function mapCouponRow(row: NismCouponRow): NismCouponCatalogItem {
	return {
		code: row.code,
		description: row.description,
		discountType: row.discountType as "percent" | "flat",
		discountValue: Number(row.discountValue),
		applicablePlanCodes: Array.isArray(row.applicablePlanCodes)
			? row.applicablePlanCodes
			: [],
		maxRedemptions: row.maxRedemptions ?? null,
		redemptionsCount: row.redemptionsCount,
		partnerOnly: row.partnerOnly,
		expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
		isActive: row.isActive,
	};
}

class NismMonetizationService {
	private seeded = false;

	/**
	 * Idempotently seed default NISM plans and launch coupons via Drizzle ORM.
	 *
	 * Purpose: Ensure plans and coupons exist in Postgres on cold start without manual scripts.
	 * Inputs: None.
	 * Outputs: Promise<void>.
	 * Edge cases: Gracefully degrades to in-memory default catalog if DB tables are not yet migrated.
	 */
	async ensureCatalogSeeded(): Promise<void> {
		if (this.seeded) return;
		const start = Date.now();
		try {
			for (const plan of DEFAULT_NISM_PASS_PLANS) {
				await db
					.insert(nismPassPlans)
					.values({
						code: plan.code,
						name: plan.name,
						description: plan.description,
						tier: plan.tier,
						selectionMode: plan.selectionMode,
						courseIds: plan.courseIds,
						basePriceInr: plan.basePriceInr.toFixed(2),
						gstRatePct: plan.gstRatePct.toFixed(2),
						validityDays: plan.validityDays,
						seatCount: plan.seatCount,
						feebackEligible: plan.feebackEligible,
						features: plan.features,
						isActive: plan.isActive,
						sortOrder: plan.sortOrder,
						source: "system",
					})
					.onConflictDoNothing({ target: nismPassPlans.code });
			}

			for (const coupon of DEFAULT_NISM_COUPONS) {
				await db
					.insert(nismCoupons)
					.values({
						code: coupon.code,
						description: coupon.description,
						discountType: coupon.discountType,
						discountValue: coupon.discountValue.toFixed(2),
						applicablePlanCodes: coupon.applicablePlanCodes,
						maxRedemptions: coupon.maxRedemptions,
						redemptionsCount: coupon.redemptionsCount,
						partnerOnly: coupon.partnerOnly,
						expiresAt: coupon.expiresAt ? new Date(coupon.expiresAt) : null,
						isActive: coupon.isActive,
						source: "system",
					})
					.onConflictDoNothing({ target: nismCoupons.code });
			}
			this.seeded = true;
			logger.info("NISM_CATALOG_SEEDED", {
				event: "NISM_CATALOG_SEEDED",
				user_id: "system",
				latency_ms: Date.now() - start,
				status: "ok",
			});
		} catch (err) {
			logger.warn("NISM_CATALOG_SEED_FALLBACK", {
				event: "NISM_CATALOG_SEED_FALLBACK",
				user_id: "system",
				latency_ms: Date.now() - start,
				status: "degraded",
				reason: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * List active NISM Exam Pass plans with pagination and deterministic GST pricing preview.
	 *
	 * Purpose: Serve public and partner Academy pricing tables.
	 * Inputs: page (default 1), limit (default 20, max 50), optional tier filter.
	 * Outputs: Paginated list of plans with computed GST totals.
	 * Edge cases: Falls back to DEFAULT_NISM_PASS_PLANS when DB is unavailable.
	 */
	async listPlans(params?: {
		page?: number;
		limit?: number;
		tier?: string;
	}): Promise<{
		items: Array<NismPlanCatalogItem & { pricingPreview: NismOrderPricingOutput }>;
		page: number;
		limit: number;
		total: number;
		warning?: string;
	}> {
		const page = Math.max(1, Math.floor(params?.page ?? 1));
		const limit = Math.min(50, Math.max(1, Math.floor(params?.limit ?? 20)));
		await this.ensureCatalogSeeded();

		let allPlans: NismPlanCatalogItem[] = [];
		let warning: string | undefined;
		try {
			const rows = await db
				.select()
				.from(nismPassPlans)
				.where(eq(nismPassPlans.isActive, true))
				.orderBy(nismPassPlans.sortOrder);
			allPlans = rows.length > 0 ? rows.map(mapPlanRow) : DEFAULT_NISM_PASS_PLANS;
		} catch {
			allPlans = DEFAULT_NISM_PASS_PLANS;
			warning = "Serving static fallback catalog while database initializes.";
		}

		const filtered = params?.tier
			? allPlans.filter((p) => p.tier === params.tier)
			: allPlans;
		const total = filtered.length;
		const sliced = filtered.slice((page - 1) * limit, page * limit);

		const items = sliced.map((plan) => ({
			...plan,
			pricingPreview: calculateNismOrderPricing({
				plan: {
					code: plan.code,
					name: plan.name,
					basePriceInr: plan.basePriceInr,
					gstRatePct: plan.gstRatePct,
				},
			}),
		}));

		return { items, page, limit, total, warning };
	}

	/**
	 * Retrieve a single plan by planCode.
	 *
	 * Purpose: Resolve authoritative server-side pricing for checkout and coupon validation.
	 * Inputs: planCode string.
	 * Outputs: NismPlanCatalogItem | null.
	 * Edge cases: Falls back to DEFAULT_NISM_PASS_PLANS if DB read fails.
	 */
	async getPlanByCode(planCode: string): Promise<NismPlanCatalogItem | null> {
		await this.ensureCatalogSeeded();
		const normalized = planCode.trim().toLowerCase();
		try {
			const [row] = await db
				.select()
				.from(nismPassPlans)
				.where(and(eq(nismPassPlans.code, normalized), eq(nismPassPlans.isActive, true)))
				.limit(1);
			if (row) return mapPlanRow(row);
		} catch {
			// Fallback below
		}
		return (
			DEFAULT_NISM_PASS_PLANS.find((p) => p.code === normalized && p.isActive) ??
			null
		);
	}

	/**
	 * Validate a coupon code against plan eligibility, expiry, redemption caps, and partner status.
	 *
	 * Purpose: Provide deterministic coupon validation and live checkout quote preview.
	 * Inputs: couponCode, planCode, quantity, isActivePartner.
	 * Outputs: Validation result with pricing breakdown or structured reason.
	 * Edge cases: Rejects expired, exhausted, inactive, or partner-only coupons for non-partners.
	 */
	async validateCoupon(params: {
		couponCode: string;
		planCode: string;
		quantity?: number;
		isActivePartner?: boolean;
	}): Promise<{
		valid: boolean;
		reason?: string;
		coupon?: NismCouponCatalogItem;
		pricing?: NismOrderPricingOutput;
	}> {
		const plan = await this.getPlanByCode(params.planCode);
		if (!plan) {
			return { valid: false, reason: "Selected exam pass plan not found." };
		}

		const normalizedCode = params.couponCode.trim().toUpperCase();
		if (!normalizedCode) {
			return { valid: false, reason: "Coupon code is required." };
		}

		let coupon: NismCouponCatalogItem | null = null;
		try {
			const [row] = await db
				.select()
				.from(nismCoupons)
				.where(eq(nismCoupons.code, normalizedCode))
				.limit(1);
			if (row) coupon = mapCouponRow(row);
		} catch {
			coupon =
				DEFAULT_NISM_COUPONS.find((c) => c.code === normalizedCode) ?? null;
		}
		if (!coupon) {
			coupon =
				DEFAULT_NISM_COUPONS.find((c) => c.code === normalizedCode) ?? null;
		}
		if (!coupon || !coupon.isActive) {
			return { valid: false, reason: "Invalid or inactive coupon code." };
		}
		if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
			return { valid: false, reason: "This coupon code has expired." };
		}
		if (
			coupon.maxRedemptions !== null &&
			coupon.redemptionsCount >= coupon.maxRedemptions
		) {
			return { valid: false, reason: "This coupon has reached its redemption limit." };
		}
		if (coupon.partnerOnly && !params.isActivePartner) {
			return {
				valid: false,
				reason: "This coupon is exclusively for active empaneled FintekPro partners.",
			};
		}
		if (
			coupon.applicablePlanCodes.length > 0 &&
			!coupon.applicablePlanCodes.includes(plan.code)
		) {
			return {
				valid: false,
				reason: `Coupon ${coupon.code} does not apply to ${plan.name}.`,
			};
		}

		const pricing = calculateNismOrderPricing({
			plan: {
				code: plan.code,
				name: plan.name,
				basePriceInr: plan.basePriceInr,
				gstRatePct: plan.gstRatePct,
			},
			quantity: params.quantity ?? 1,
			coupon: {
				code: coupon.code,
				discountType: coupon.discountType,
				discountValue: coupon.discountValue,
			},
		});

		return { valid: true, coupon, pricing };
	}

	/**
	 * Fetch all active (non-expired) NISM Pro entitlements for a user.
	 *
	 * Purpose: Determine unlocked courses, expiration timestamps, and fee-back eligibility.
	 * Inputs: userId string.
	 * Outputs: List of active entitlement rows (graceful empty fallback if DB unavailable).
	 * Edge cases: Filters out expired entitlements strictly using current UTC timestamp.
	 */
	async getActiveEntitlements(userId: string): Promise<NismUserEntitlementRow[]> {
		try {
			const now = new Date();
			return await db
				.select()
				.from(nismUserEntitlements)
				.where(
					and(
						eq(nismUserEntitlements.userId, userId),
						gt(nismUserEntitlements.expiresAt, now),
					),
				)
				.orderBy(desc(nismUserEntitlements.expiresAt));
		} catch (err) {
			logger.warn("NISM_ENTITLEMENTS_READ_FALLBACK", {
				event: "NISM_ENTITLEMENTS_READ_FALLBACK",
				user_id: userId,
				latency_ms: 0,
				status: "degraded",
				reason: err instanceof Error ? err.message : String(err),
			});
			return [];
		}
	}

	/**
	 * Fetch verified latest managed AUM (INR) for a partner/agent from agent_performance_metrics.
	 *
	 * Purpose: Support automatic Top-Producing Partner (≥₹25L AUM) complimentary NISM & IRDAI access.
	 * Inputs: userId string.
	 * Outputs: Numeric INR AUM (0 if unavailable or no partner metrics found).
	 * Edge cases: Gracefully returns 0 on DB error without blocking auth/access flows.
	 */
	async getPartnerVerifiedAumInr(userId: string): Promise<number> {
		try {
			const [row] = await db
				.select({ totalAumManaged: agentPerformanceMetrics.totalAumManaged })
				.from(agentPerformanceMetrics)
				.where(eq(agentPerformanceMetrics.agentId, userId))
				.orderBy(desc(agentPerformanceMetrics.periodEnd))
				.limit(1);
			const parsed = Number(row?.totalAumManaged ?? 0);
			return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
		} catch {
			return 0;
		}
	}

	/**
	 * Resolve full complimentary policy for a user including live DB partner AUM check when applicable.
	 *
	 * Purpose: Single source of truth for complimentary access across entitlements, mocks, heatmaps & cheat sheets.
	 * Inputs: userId, optional RoleContextUser, optional pre-known isSuperadmin boolean.
	 * Outputs: ResolvedComplimentaryPolicy.
	 * Edge cases: Skips DB AUM lookup when role already grants Superadmin, Internal Staff, or CA Partner access.
	 */
	async resolveUserComplimentaryPolicy(
		userId: string,
		options?: { isSuperadmin?: boolean; user?: RoleContextUser },
	): Promise<ResolvedComplimentaryPolicy> {
		if (options?.isSuperadmin) {
			return {
				eligible: true,
				tier: "superadmin",
				label: "Superadmin Free All-Access",
				planCode: "superadmin_complimentary",
				grantsAllAccess: true,
				coursePatterns: ["*"],
			};
		}
		const base = resolveComplimentaryAccessPolicy(options?.user);
		if (base.eligible) return base;

		// Only query AUM if user has a partner/agent/advisor role and no explicit AUM override was supplied
		const roles = collectLowerRoles(options?.user);
		const isPartnerRole = roles.some((r) =>
			["partner", "agent", "advisor", "sub_broker", "ria"].includes(r),
		);
		if (isPartnerRole && options?.user?.verifiedAumInr === undefined) {
			const liveAum = await this.getPartnerVerifiedAumInr(userId);
			return resolveComplimentaryAccessPolicy(options?.user, liveAum);
		}
		return base;
	}

	/**
	 * Check whether a user has Pro access to a specific Academy course.
	 *
	 * Purpose: Enforce freemium vs Pro gating across Practice, Timed CBT, Wrong-Only, and Heatmap endpoints.
	 * Inputs: userId, courseId, optional { isSuperadmin, user } context for tiered complimentary access.
	 * Outputs: CourseAccessStatus with explicit feature flags & complimentary tier metadata.
	 * Edge cases: Evaluates role/AUM complimentary tiers first, then paid/admin-granted DB entitlements.
	 */
	async checkCourseAccess(
		userId: string,
		courseId: string,
		options?: { isSuperadmin?: boolean; user?: RoleContextUser },
	): Promise<CourseAccessStatus> {
		const normalizedCourseId = courseId.trim().toLowerCase();
		const policy = await this.resolveUserComplimentaryPolicy(userId, options);
		if (
			policy.eligible &&
			matchesCoursePattern(normalizedCourseId, policy.coursePatterns)
		) {
			return {
				courseId: normalizedCourseId,
				tier: "pro",
				hasProAccess: true,
				isSuperadminComplimentary: policy.tier === "superadmin",
				complimentaryTier: policy.tier,
				complimentaryLabel: policy.label,
				planCode: policy.planCode,
				expiresAt: null,
				feebackEligible: false,
				freeDemoMocksAllowed: 999,
				freePracticeChapterLimit: 999,
				unlockedFeatures: {
					youtubeVideoLectures: true,
					demoMock: true,
					fullTimedCbtMocks: true,
					fullPracticeMode: true,
					wrongOnlyDrill: true,
					chapterWeaknessHeatmap: true,
					formulaCheatSheet: true,
				},
			};
		}

		const active = await this.getActiveEntitlements(userId);
		const matched = active.find((e) =>
			matchesCoursePattern(normalizedCourseId, [e.courseId]),
		);

		const hasProAccess = Boolean(matched);
		const isAdminGrant = matched?.grantSource === "admin_complimentary";
		return {
			courseId: normalizedCourseId,
			tier: hasProAccess ? "pro" : "free",
			hasProAccess,
			isSuperadminComplimentary: false,
			complimentaryTier: isAdminGrant ? "admin_grant" : null,
			complimentaryLabel: isAdminGrant ? "VIP Complimentary Access" : null,
			planCode: matched?.planCode ?? null,
			expiresAt: matched?.expiresAt ? matched.expiresAt.toISOString() : null,
			feebackEligible: matched?.feebackEligible ?? false,
			freeDemoMocksAllowed: 1,
			freePracticeChapterLimit: 2,
			unlockedFeatures: {
				youtubeVideoLectures: true, // Always $0 via youtube-nocookie.com
				demoMock: true,
				fullTimedCbtMocks: hasProAccess,
				fullPracticeMode: hasProAccess,
				wrongOnlyDrill: hasProAccess,
				chapterWeaknessHeatmap: hasProAccess,
				formulaCheatSheet: hasProAccess,
			},
		};
	}

	/**
	 * Grant complimentary Academy Pro access to a specific user by email (Superadmin / Admin only).
	 *
	 * Purpose: Safely gift free time-bounded access to faculty, mentors, VIP prospects, or scholarship learners.
	 * Inputs: grantedByUserId, recipientEmail, courseScope ("*" | "nism-*" | "irdai-*" | courseId), validityDays, reason.
	 * Outputs: Created entitlement metadata with expiry timestamp and order reference.
	 * Edge cases: Throws USER_NOT_FOUND if recipient email is not registered; clamps validityDays to 7–3650.
	 */
	async grantComplimentaryAccessByEmail(params: {
		grantedByUserId: string;
		recipientEmail: string;
		courseScope: string;
		validityDays: number;
		reason?: string;
	}): Promise<{
		entitlementId: number;
		targetUserId: string;
		recipientEmail: string;
		courseScope: string;
		orderRef: string;
		expiresAt: string;
	}> {
		const start = Date.now();
		const normalizedEmail = params.recipientEmail.trim().toLowerCase();
		const normalizedScope = params.courseScope.trim().toLowerCase() || "*";
		const clampedDays = Math.min(3650, Math.max(7, Math.floor(params.validityDays || 90)));

		const [recipient] = await db
			.select({
				id: users.id,
				email: users.email,
				firstName: users.firstName,
				lastName: users.lastName,
			})
			.from(users)
			.where(sql`lower(${users.email}) = ${normalizedEmail}`)
			.limit(1);

		if (!recipient) {
			throw new Error(
				`USER_NOT_FOUND: No registered FintekPro account found for '${normalizedEmail}'. Ask them to sign up first.`,
			);
		}

		const now = new Date();
		const expiresAt = new Date(now.getTime() + clampedDays * 86_400_000);
		const orderRef = `COMP-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

		const [inserted] = await db
			.insert(nismUserEntitlements)
			.values({
				userId: recipient.id,
				courseId: normalizedScope,
				planCode: "complimentary_vip",
				orderRef,
				grantSource: "admin_complimentary",
				startsAt: now,
				expiresAt,
				feebackEligible: false,
				source: "api",
			})
			.returning();

		logger.info("ACADEMY_COMPLIMENTARY_GRANTED", {
			event: "ACADEMY_COMPLIMENTARY_GRANTED",
			user_id: params.grantedByUserId,
			target_user_id: recipient.id,
			course_scope: normalizedScope,
			validity_days: clampedDays,
			reason: params.reason?.slice(0, 160) || "admin_vip_grant",
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			entitlementId: inserted.id,
			targetUserId: recipient.id,
			recipientEmail: normalizedEmail,
			courseScope: normalizedScope,
			orderRef,
			expiresAt: expiresAt.toISOString(),
		};
	}

	/**
	 * List paginated Superadmin/Admin complimentary grants with recipient identity and active status.
	 *
	 * Purpose: Full audit transparency for VIP/faculty/scholarship complimentary Academy grants.
	 * Inputs: page (default 1), limit (default 20, max 100).
	 * Outputs: Paginated grant rows.
	 * Edge cases: Gracefully returns empty list if DB is unreachable.
	 */
	async listComplimentaryGrants(params?: {
		page?: number;
		limit?: number;
	}): Promise<{
		items: Array<{
			id: number;
			userId: string;
			recipientEmail: string | null;
			recipientName: string;
			courseId: string;
			planCode: string;
			orderRef: string | null;
			startsAt: string;
			expiresAt: string;
			isActive: boolean;
		}>;
		page: number;
		limit: number;
		total: number;
	}> {
		const page = Math.max(1, Math.floor(params?.page ?? 1));
		const limit = Math.min(100, Math.max(1, Math.floor(params?.limit ?? 20)));
		const offset = (page - 1) * limit;
		const nowMs = Date.now();

		try {
			const rows = await db
				.select({
					id: nismUserEntitlements.id,
					userId: nismUserEntitlements.userId,
					courseId: nismUserEntitlements.courseId,
					planCode: nismUserEntitlements.planCode,
					orderRef: nismUserEntitlements.orderRef,
					startsAt: nismUserEntitlements.startsAt,
					expiresAt: nismUserEntitlements.expiresAt,
					email: users.email,
					firstName: users.firstName,
					lastName: users.lastName,
				})
				.from(nismUserEntitlements)
				.leftJoin(users, eq(nismUserEntitlements.userId, users.id))
				.where(eq(nismUserEntitlements.grantSource, "admin_complimentary"))
				.orderBy(desc(nismUserEntitlements.createdAt));

			const total = rows.length;
			const items = rows.slice(offset, offset + limit).map((r) => ({
				id: r.id,
				userId: r.userId,
				recipientEmail: r.email ?? null,
				recipientName:
					[r.firstName, r.lastName].filter(Boolean).join(" ") || "FintekPro User",
				courseId: r.courseId,
				planCode: r.planCode,
				orderRef: r.orderRef ?? null,
				startsAt: r.startsAt.toISOString(),
				expiresAt: r.expiresAt.toISOString(),
				isActive: r.expiresAt.getTime() > nowMs,
			}));

			return { items, page, limit, total };
		} catch {
			return { items: [], page, limit, total: 0 };
		}
	}

	/**
	 * Immediately revoke an active complimentary Academy grant while preserving its audit row.
	 *
	 * Purpose: Safe revocation by expiring the grant immediately (no destructive hard delete).
	 * Inputs: entitlementId, revokedByUserId.
	 * Outputs: Revoked entitlement ID and timestamp.
	 * Edge cases: Throws GRANT_NOT_FOUND if no matching admin_complimentary grant exists.
	 */
	async revokeComplimentaryGrant(params: {
		entitlementId: number;
		revokedByUserId: string;
	}): Promise<{ entitlementId: number; revokedAt: string }> {
		const start = Date.now();
		const now = new Date();
		const updated = await db
			.update(nismUserEntitlements)
			.set({ expiresAt: now, updatedAt: now })
			.where(
				and(
					eq(nismUserEntitlements.id, params.entitlementId),
					eq(nismUserEntitlements.grantSource, "admin_complimentary"),
				),
			)
			.returning();

		if (!updated.length) {
			throw new Error("GRANT_NOT_FOUND: Complimentary grant not found.");
		}

		logger.info("ACADEMY_COMPLIMENTARY_REVOKED", {
			event: "ACADEMY_COMPLIMENTARY_REVOKED",
			user_id: params.revokedByUserId,
			entitlement_id: params.entitlementId,
			latency_ms: Date.now() - start,
			status: "ok",
		});

		return {
			entitlementId: params.entitlementId,
			revokedAt: now.toISOString(),
		};
	}

	/**
	 * Create an idempotent NISM Exam Pass order via UnifiedPaymentGateway (Cashfree -> PhonePe).
	 *
	 * Purpose: Initiate UPI/Card/NetBanking checkout safely with strict idempotency and server-side GST pricing.
	 * Inputs: CheckoutOrderRequest including mandatory idempotencyKey.
	 * Outputs: CheckoutOrderResult with gateway redirect/session details and pricing breakdown.
	 * Edge cases:
	 * - Replaying the same (userId, idempotencyKey) returns the existing order without double-charging.
	 * - Single-choice plans require a valid selectedCourseId from plan.courseIds.
	 */
	async createCheckoutOrder(
		req: CheckoutOrderRequest,
	): Promise<CheckoutOrderResult> {
		const start = Date.now();
		await this.ensureCatalogSeeded();

		// 1. Idempotency check (safe retries)
		const [existingOrder] = await db
			.select()
			.from(nismPassOrders)
			.where(
				and(
					eq(nismPassOrders.userId, req.userId),
					eq(nismPassOrders.idempotencyKey, req.idempotencyKey),
				),
			)
			.limit(1);

		if (existingOrder) {
			logger.info("NISM_CHECKOUT_IDEMPOTENT_REPLAY", {
				event: "NISM_CHECKOUT_IDEMPOTENT_REPLAY",
				user_id: req.userId,
				latency_ms: Date.now() - start,
				status: "ok",
			});
			return {
				orderRef: existingOrder.orderRef,
				gateway: existingOrder.gateway as "cashfree" | "phonepe",
				gatewayOrderId: existingOrder.gatewayOrderId ?? null,
				paymentSessionId: existingOrder.paymentSessionId ?? null,
				paymentUrl: existingOrder.paymentUrl ?? null,
				fallbackUsed: existingOrder.gateway === "phonepe",
				idempotentReplay: true,
				status: existingOrder.status,
				pricing: existingOrder.pricingMeta as unknown as NismOrderPricingOutput,
			};
		}

		// 2. Validate plan & single-course choice
		const plan = await this.getPlanByCode(req.planCode);
		if (!plan) {
			throw new Error("INVALID_PLAN: Selected NISM exam pass plan was not found.");
		}
		let normalizedCourseId: string | null = null;
		if (plan.selectionMode === "single_choice") {
			normalizedCourseId = (req.selectedCourseId || "").trim().toLowerCase();
			if (!normalizedCourseId || !plan.courseIds.includes(normalizedCourseId)) {
				throw new Error(
					`INVALID_COURSE: Plan ${plan.code} requires selecting one of: ${plan.courseIds.join(", ")}`,
				);
			}
		}

		// 3. Validate optional coupon & compute deterministic pricing
		let validatedCoupon: NismCouponCatalogItem | null = null;
		if (req.couponCode && req.couponCode.trim()) {
			const cCheck = await this.validateCoupon({
				couponCode: req.couponCode,
				planCode: plan.code,
				quantity: req.quantity ?? 1,
				isActivePartner: req.isActivePartner,
			});
			if (!cCheck.valid || !cCheck.coupon) {
				throw new Error(`INVALID_COUPON: ${cCheck.reason || "Invalid coupon code."}`);
			}
			validatedCoupon = cCheck.coupon;
		}

		const pricing = calculateNismOrderPricing({
			plan: {
				code: plan.code,
				name: plan.name,
				basePriceInr: plan.basePriceInr,
				gstRatePct: plan.gstRatePct,
			},
			quantity: req.quantity ?? 1,
			coupon: validatedCoupon
				? {
						code: validatedCoupon.code,
						discountType: validatedCoupon.discountType,
						discountValue: validatedCoupon.discountValue,
					}
				: null,
		});

		const orderRef = `NISM-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

		// 4. Create gateway order (Cashfree primary, PhonePe fallback)
		const gwRes = await withBackoffRetry(() =>
			unifiedPaymentGateway.createOrder({
				amount: pricing.totalInr,
				userId: req.userId,
				name: req.customerName || "FintekPro Candidate",
				email: req.customerEmail || "candidate@fintekpro.com",
				phone: req.customerPhone || "9999999999",
				returnUrl:
					req.returnUrl ||
					`https://partner.fintekpro.com/agent/knowledge-hub/certifications?nismOrder=${orderRef}`,
			}),
		);

		if (!gwRes.success) {
			logger.error("NISM_CHECKOUT_GATEWAY_FAILED", {
				event: "NISM_CHECKOUT_GATEWAY_FAILED",
				user_id: req.userId,
				latency_ms: Date.now() - start,
				status: "error",
				gateway: gwRes.gateway,
				reason: gwRes.message,
			});
			throw new Error(
				`GATEWAY_ERROR: ${gwRes.message || "Payment gateway could not initialize order."}`,
			);
		}

		// 5. Persist order via Drizzle ORM
		await db.insert(nismPassOrders).values({
			orderRef,
			userId: req.userId,
			planCode: plan.code,
			selectedCourseId: normalizedCourseId,
			couponCode: validatedCoupon?.code ?? null,
			quantity: req.quantity ?? 1,
			idempotencyKey: req.idempotencyKey,
			gateway: gwRes.gateway,
			gatewayOrderId: gwRes.orderId ?? null,
			paymentSessionId: gwRes.paymentSessionId ?? null,
			paymentUrl: gwRes.paymentUrl ?? null,
			subtotalInr: pricing.subtotalInr.toFixed(2),
			discountInr: pricing.discountInr.toFixed(2),
			taxableInr: pricing.taxableInr.toFixed(2),
			gstInr: pricing.gstInr.toFixed(2),
			totalInr: pricing.totalInr.toFixed(2),
			pricingMeta: pricing as unknown as Record<string, unknown>,
			status: "pending",
			source: "api",
		});

		logger.info("NISM_CHECKOUT_CREATED", {
			event: "NISM_CHECKOUT_CREATED",
			user_id: req.userId,
			latency_ms: Date.now() - start,
			status: "ok",
			order_ref: orderRef,
			plan_code: plan.code,
			gateway: gwRes.gateway,
			total_inr: pricing.totalInr,
		});

		return {
			orderRef,
			gateway: gwRes.gateway,
			gatewayOrderId: gwRes.orderId ?? null,
			paymentSessionId: gwRes.paymentSessionId ?? null,
			paymentUrl: gwRes.paymentUrl ?? null,
			fallbackUsed: Boolean(gwRes.fallbackUsed),
			idempotentReplay: false,
			status: "pending",
			pricing,
		};
	}

	/**
	 * Verify payment status with Cashfree or PhonePe and atomically activate user entitlements.
	 *
	 * Purpose: Confirm settled payment, issue GST invoice number, and unlock Pro courses idempotently.
	 * Inputs: orderRef, userId.
	 * Outputs: Order verification status, invoice number, and granted entitlements.
	 * Edge cases: Re-verifying an already-paid order is idempotent and returns existing entitlements.
	 */
	async verifyAndActivateOrder(
		orderRef: string,
		userId: string,
	): Promise<{
		orderRef: string;
		status: "pending" | "paid" | "failed" | "refunded";
		invoiceNumber: string | null;
		unlockedCourses: string[];
		expiresAt: string | null;
	}> {
		const start = Date.now();
		const [order] = await db
			.select()
			.from(nismPassOrders)
			.where(
				and(
					eq(nismPassOrders.orderRef, orderRef),
					eq(nismPassOrders.userId, userId),
				),
			)
			.limit(1);

		if (!order) {
			throw new Error("ORDER_NOT_FOUND: Exam pass order not found.");
		}

		// Already paid -> idempotent return
		if (order.status === "paid") {
			const existingEnts = await db
				.select()
				.from(nismUserEntitlements)
				.where(eq(nismUserEntitlements.orderRef, order.orderRef));
			return {
				orderRef: order.orderRef,
				status: "paid",
				invoiceNumber: order.invoiceNumber ?? null,
				unlockedCourses: existingEnts.map((e) => e.courseId),
				expiresAt: existingEnts[0]?.expiresAt?.toISOString() ?? null,
			};
		}

		// Verify live status with payment gateway
		let isPaid = false;
		let isFailed = false;
		if (order.gatewayOrderId) {
			if (order.gateway === "cashfree") {
				const cfStatus = await withBackoffRetry(() =>
					cashfreeService.getOrderStatus(order.gatewayOrderId!),
				);
				const st = (cfStatus?.orderStatus || "").toUpperCase();
				isPaid = st === "PAID" || st === "SUCCESS";
				isFailed = st === "EXPIRED" || st === "TERMINATED" || st === "FAILED";
			} else {
				const ppStatus = await withBackoffRetry(() =>
					phonePeService.checkOrderStatus(order.gatewayOrderId!),
				);
				const st = (ppStatus?.state || "").toUpperCase();
				isPaid = st === "COMPLETED" || st === "SUCCESS" || st === "PAID";
				isFailed = st === "FAILED" || st === "DECLINED";
			}
		}

		if (isFailed) {
			await db
				.update(nismPassOrders)
				.set({ status: "failed", updatedAt: new Date() })
				.where(eq(nismPassOrders.id, order.id));
			return {
				orderRef: order.orderRef,
				status: "failed",
				invoiceNumber: null,
				unlockedCourses: [],
				expiresAt: null,
			};
		}

		if (!isPaid) {
			return {
				orderRef: order.orderRef,
				status: "pending",
				invoiceNumber: null,
				unlockedCourses: [],
				expiresAt: null,
			};
		}

		const plan = await this.getPlanByCode(order.planCode);
		const validityDays = plan?.validityDays ?? 60;
		const expiresAt = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
		const invoiceNumber = `FP-ACAD-${new Date().getFullYear()}-${String(order.id).padStart(5, "0")}`;

		const coursesToUnlock = this.resolveCoursesForOrder(order, plan);

		await db
			.update(nismPassOrders)
			.set({
				status: "paid",
				invoiceNumber,
				paidAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(nismPassOrders.id, order.id));

		if (order.couponCode) {
			await db
				.update(nismCoupons)
				.set({
					redemptionsCount: sql`${nismCoupons.redemptionsCount} + 1`,
					updatedAt: new Date(),
				})
				.where(eq(nismCoupons.code, order.couponCode));
		}

		for (const cid of coursesToUnlock) {
			await db.insert(nismUserEntitlements).values({
				userId: order.userId,
				courseId: cid,
				planCode: order.planCode,
				orderRef: order.orderRef,
				grantSource: plan?.tier === "bundle" ? "bundle" : "purchase",
				startsAt: new Date(),
				expiresAt,
				feebackEligible: Boolean(plan?.feebackEligible),
				source: "api",
			});
		}

		logger.info("NISM_ORDER_ACTIVATED", {
			event: "NISM_ORDER_ACTIVATED",
			user_id: userId,
			latency_ms: Date.now() - start,
			status: "ok",
			order_ref: order.orderRef,
			invoice_number: invoiceNumber,
			courses_unlocked: coursesToUnlock.length,
		});

		return {
			orderRef: order.orderRef,
			status: "paid",
			invoiceNumber,
			unlockedCourses: coursesToUnlock,
			expiresAt: expiresAt.toISOString(),
		};
	}

	/**
	 * List a user's past exam pass orders with pagination.
	 *
	 * Purpose: Let candidates view payment status and GST invoice references.
	 * Inputs: userId, page, limit.
	 * Outputs: Paginated order list.
	 * Edge cases: Returns empty array on graceful fallback if DB is unreachable.
	 */
	async listUserOrders(
		userId: string,
		page = 1,
		limit = 20,
	): Promise<{ items: NismPassOrderRow[]; page: number; limit: number; total: number }> {
		const safePage = Math.max(1, Math.floor(page));
		const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
		try {
			const allRows = await db
				.select()
				.from(nismPassOrders)
				.where(eq(nismPassOrders.userId, userId))
				.orderBy(desc(nismPassOrders.createdAt));
			const total = allRows.length;
			const items = allRows.slice((safePage - 1) * safeLimit, safePage * safeLimit);
			return { items, page: safePage, limit: safeLimit, total };
		} catch {
			return { items: [], page: safePage, limit: safeLimit, total: 0 };
		}
	}

	private resolveCoursesForOrder(
		order: NismPassOrderRow,
		plan: NismPlanCatalogItem | null,
	): string[] {
		if (!plan) return order.selectedCourseId ? [order.selectedCourseId] : [];
		if (plan.selectionMode === "all") return ["*"];
		if (plan.selectionMode === "single_choice") {
			return order.selectedCourseId ? [order.selectedCourseId] : [];
		}
		return plan.courseIds;
	}
}

export const nismMonetizationService = new NismMonetizationService();
