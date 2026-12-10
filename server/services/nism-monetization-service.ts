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
			"academy_global_annual",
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
