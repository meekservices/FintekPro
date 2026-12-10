/**
 * FintekPro Academy NISM Monetization & Pro Mock Routes (/api/academy/nism)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Thin API controller ONLY (zero business logic, zero direct DB access)
 * - Zero trust: validates all inputs via Zod before calling services
 * - Standardized API envelope: { success, data, meta: { timestamp, version } }
 * - Standardized errors: { success: false, error_code, message, retryable }
 * - Pagination (page, limit, total) on all list endpoints
 */

import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/roleMiddleware";
import {
	canManageAcademyGrants,
	nismMonetizationService,
} from "../services/nism-monetization-service";
import {
	nismMockEngineService,
	type NismMockMode,
} from "../services/nism-mock-engine-service";
import { nismCheatSheetService } from "../services/nism-cheatsheet-service";
import { nismB2bAndFeebackService } from "../services/nism-b2b-feeback-service";

const API_VERSION = "1.0.0";
const router = Router();

interface AuthenticatedUser {
	id?: string;
	email?: string;
	phone?: string;
	mobile?: string;
	firstName?: string;
	lastName?: string;
	name?: string;
	roles?: string[];
	role?: string;
}

function getAuthUser(req: Request): AuthenticatedUser | undefined {
	return (req as Request & { user?: AuthenticatedUser }).user;
}

function isPartnerUser(user: AuthenticatedUser | undefined): boolean {
	if (!user) return false;
	const roles = Array.isArray(user.roles)
		? user.roles
		: user.role
			? [user.role]
			: [];
	return roles.some((r) =>
		[
			"partner",
			"agent",
			"advisor",
			"sub_broker",
			"master_agent",
			"ca",
			"cs",
			"advocate",
			"chartered_accountant",
			"ca_partner",
			"compliance_officer",
			"admin",
			"superadmin",
			"super_admin",
		].includes(r.toLowerCase()),
	);
}

function sendOk<T>(res: Response, data: T, status = 200): void {
	res.status(status).json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: API_VERSION,
		},
	});
}

function sendErr(
	res: Response,
	status: number,
	errorCode: string,
	message: string,
	retryable = false,
): void {
	res.status(status).json({
		success: false,
		error_code: errorCode,
		message,
		retryable,
		meta: {
			timestamp: new Date().toISOString(),
			version: API_VERSION,
		},
	});
}

const asyncHandler =
	(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
	(req: Request, res: Response, next: NextFunction): void => {
		Promise.resolve(fn(req, res, next)).catch((err: unknown) => {
			const msg = err instanceof Error ? err.message : "Unexpected server error";
			if (msg.startsWith("INVALID_PLAN:")) {
				sendErr(res, 400, "INVALID_PLAN", msg.replace("INVALID_PLAN: ", ""), false);
				return;
			}
			if (msg.startsWith("INVALID_COURSE:")) {
				sendErr(res, 400, "INVALID_COURSE", msg.replace("INVALID_COURSE: ", ""), false);
				return;
			}
			if (msg.startsWith("INVALID_COUPON:")) {
				sendErr(res, 400, "INVALID_COUPON", msg.replace("INVALID_COUPON: ", ""), false);
				return;
			}
			if (msg.startsWith("ORDER_NOT_FOUND:")) {
				sendErr(res, 404, "ORDER_NOT_FOUND", msg.replace("ORDER_NOT_FOUND: ", ""), false);
				return;
			}
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			if (msg.startsWith("USER_NOT_FOUND:")) {
				sendErr(res, 404, "USER_NOT_FOUND", msg.replace("USER_NOT_FOUND: ", ""), false);
				return;
			}
			if (msg.startsWith("GRANT_NOT_FOUND:")) {
				sendErr(res, 404, "GRANT_NOT_FOUND", msg.replace("GRANT_NOT_FOUND: ", ""), false);
				return;
			}
			if (
				msg.startsWith("SEAT_CAPACITY_EXCEEDED:") ||
				msg.startsWith("INVALID_SEAT_CODE:") ||
				msg.startsWith("SEAT_EXPIRED:") ||
				msg.startsWith("SEAT_ALREADY_CLAIMED:")
			) {
				const code = msg.split(":")[0];
				sendErr(res, 400, code, msg.slice(code.length + 2), false);
				return;
			}
			if (msg.startsWith("GATEWAY_ERROR:")) {
				sendErr(res, 502, "GATEWAY_ERROR", msg.replace("GATEWAY_ERROR: ", ""), true);
				return;
			}
			sendErr(res, 500, "NISM_ACADEMY_ERROR", msg, true);
		});
	};

const validateCouponSchema = z.object({
	couponCode: z.string().min(2).max(48),
	planCode: z.string().min(2).max(64),
	quantity: z.number().int().min(1).max(500).optional(),
});

const checkoutSchema = z.object({
	planCode: z.string().min(2).max(64),
	selectedCourseId: z.string().min(2).max(64).optional(),
	couponCode: z.string().max(48).optional(),
	quantity: z.number().int().min(1).max(500).optional(),
	returnUrl: z.string().url().optional(),
});

const submitMockSchema = z.object({
	sessionId: z.string().min(3).max(96),
	mode: z.enum(["demo", "practice", "exam", "wrong_only"]),
	totalQuestionsInSession: z.number().int().min(1).max(200).optional(),
	answers: z
		.array(
			z.object({
				questionId: z.string().min(1).max(128),
				selectedIndex: z.number().int().min(0).max(5),
				timeSpentSec: z.number().int().min(0).max(3600).optional(),
			}),
		)
		.min(1)
		.max(200),
});

/**
 * GET /api/academy/nism/plans
 * Public paginated pricing catalog for NISM Exam Passes, Bundles & B2B Packs.
 */
router.get(
	"/plans",
	asyncHandler(async (req, res) => {
		const page = Number(req.query.page ?? 1);
		const limit = Number(req.query.limit ?? 20);
		const tier = typeof req.query.tier === "string" ? req.query.tier : undefined;
		const result = await nismMonetizationService.listPlans({ page, limit, tier });
		sendOk(res, result);
	}),
);

/**
 * GET /api/academy/nism/entitlements
 * Returns the authenticated user's active Pro entitlements + partner discount eligibility.
 */
router.get(
	"/entitlements",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		const userId = user?.id;
		if (!userId) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const active = await nismMonetizationService.getActiveEntitlements(userId);
		const policy = await nismMonetizationService.resolveUserComplimentaryPolicy(
			userId,
			{ user },
		);
		const superadminComplimentary = policy.tier === "superadmin";
		const hasAllAccess =
			policy.grantsAllAccess || active.some((e) => e.courseId === "*");
		const formattedEntitlements = active.map((e) => ({
			courseId: e.courseId,
			planCode: e.planCode,
			orderRef: e.orderRef,
			grantSource: e.grantSource,
			startsAt: e.startsAt.toISOString(),
			expiresAt: e.expiresAt.toISOString(),
			feebackEligible: e.feebackEligible,
		}));
		if (policy.eligible && policy.planCode) {
			for (const pat of policy.coursePatterns) {
				formattedEntitlements.unshift({
					courseId: pat,
					planCode: policy.planCode,
					orderRef: `COMPLIMENTARY-${(policy.tier || "TIER").toUpperCase()}`,
					grantSource: policy.planCode,
					startsAt: new Date(0).toISOString(),
					expiresAt: "2099-12-31T23:59:59.000Z",
					feebackEligible: false,
				});
			}
		}
		const hasAdminGrant = active.some(
			(e) => e.grantSource === "admin_complimentary",
		);
		sendOk(res, {
			userId,
			hasAllAccess,
			superadminComplimentary,
			complimentaryTier: policy.tier ?? (hasAdminGrant ? "admin_grant" : null),
			complimentaryLabel:
				policy.label ?? (hasAdminGrant ? "VIP Complimentary Access" : null),
			canManageGrants: canManageAcademyGrants(user),
			partnerLoyaltyEligible: isPartnerUser(user),
			partnerCouponHint: isPartnerUser(user) ? "PARTNER50" : "LAUNCH20",
			entitlements: formattedEntitlements,
		});
	}),
);

/**
 * GET /api/academy/nism/courses/:courseId/access
 * Returns course-specific Free vs Pro feature flags for the authenticated candidate.
 */
router.get(
	"/courses/:courseId/access",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const status = await nismMonetizationService.checkCourseAccess(
			user.id,
			req.params.courseId,
			{ user },
		);
		sendOk(res, status);
	}),
);

/**
 * POST /api/academy/nism/coupons/validate
 * Deterministic coupon validation & GST quote preview.
 */
router.post(
	"/coupons/validate",
	requireAuth,
	asyncHandler(async (req, res) => {
		const parsed = validateCouponSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid payload", false);
			return;
		}
		const user = getAuthUser(req);
		const result = await nismMonetizationService.validateCoupon({
			...parsed.data,
			isActivePartner: isPartnerUser(user),
		});
		if (!result.valid) {
			sendErr(res, 400, "INVALID_COUPON", result.reason || "Invalid coupon code", false);
			return;
		}
		sendOk(res, result);
	}),
);

/**
 * POST /api/academy/nism/checkout
 * Idempotent Cashfree/PhonePe UPI order creation (requires Idempotency-Key header).
 */
router.post(
	"/checkout",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const idempotencyKey =
			(req.headers["idempotency-key"] as string | undefined)?.trim() ||
			(typeof req.body?.idempotencyKey === "string"
				? req.body.idempotencyKey.trim()
				: "");
		if (!idempotencyKey || idempotencyKey.length < 8) {
			sendErr(
				res,
				400,
				"MISSING_IDEMPOTENCY_KEY",
				"An Idempotency-Key header (min 8 chars) is required for safe payment retries.",
				false,
			);
			return;
		}
		const parsed = checkoutSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid checkout request", false);
			return;
		}

		const fullName =
			user.name ||
			[user.firstName, user.lastName].filter(Boolean).join(" ") ||
			"FintekPro Candidate";
		const order = await nismMonetizationService.createCheckoutOrder({
			userId: user.id,
			planCode: parsed.data.planCode,
			selectedCourseId: parsed.data.selectedCourseId,
			couponCode: parsed.data.couponCode,
			quantity: parsed.data.quantity,
			returnUrl: parsed.data.returnUrl,
			idempotencyKey,
			isActivePartner: isPartnerUser(user),
			customerName: fullName,
			customerEmail: user.email,
			customerPhone: user.mobile || user.phone,
		});
		sendOk(res, order, order.idempotentReplay ? 200 : 201);
	}),
);

/**
 * POST /api/academy/nism/orders/:orderRef/verify
 * Verify Cashfree/PhonePe payment settlement and activate Pro entitlements idempotently.
 */
router.post(
	"/orders/:orderRef/verify",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const result = await nismMonetizationService.verifyAndActivateOrder(
			req.params.orderRef,
			user.id,
		);
		sendOk(res, result);
	}),
);

/**
 * GET /api/academy/nism/orders
 * Paginated order & GST invoice history for the authenticated user.
 */
router.get(
	"/orders",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const page = Number(req.query.page ?? 1);
		const limit = Number(req.query.limit ?? 20);
		const result = await nismMonetizationService.listUserOrders(
			user.id,
			page,
			limit,
		);
		sendOk(res, result);
	}),
);

/**
 * GET /api/academy/nism/courses/:courseId/mock
 * Generate a freemium or Pro mock paper in demo | practice | exam | wrong_only mode.
 */
router.get(
	"/courses/:courseId/mock",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const rawMode = String(req.query.mode ?? "demo").toLowerCase();
		const allowedModes: NismMockMode[] = ["demo", "practice", "exam", "wrong_only"];
		if (!allowedModes.includes(rawMode as NismMockMode)) {
			sendErr(res, 400, "INVALID_MODE", "Mode must be one of: demo, practice, exam, wrong_only.", false);
			return;
		}
		const chapter =
			req.query.chapter !== undefined && req.query.chapter !== ""
				? Number(req.query.chapter)
				: undefined;
		const questionCount =
			req.query.count !== undefined && req.query.count !== ""
				? Number(req.query.count)
				: undefined;

		const paper = await nismMockEngineService.generateMockPaper({
			userId: user.id,
			courseId: req.params.courseId,
			mode: rawMode as NismMockMode,
			chapter: Number.isFinite(chapter) ? chapter : undefined,
			questionCount: Number.isFinite(questionCount) ? questionCount : undefined,
			user,
		});
		sendOk(res, paper);
	}),
);

/**
 * POST /api/academy/nism/courses/:courseId/mock/submit
 * Submit mock session answers, compute deterministic CBT negative-marked score, and record attempts.
 */
router.post(
	"/courses/:courseId/mock/submit",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const parsed = submitMockSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid submission", false);
			return;
		}
		const result = await nismMockEngineService.submitMockSession({
			userId: user.id,
			courseId: req.params.courseId,
			sessionId: parsed.data.sessionId,
			mode: parsed.data.mode,
			answers: parsed.data.answers,
			totalQuestionsInSession: parsed.data.totalQuestionsInSession,
		});
		sendOk(res, result);
	}),
);

/**
 * GET /api/academy/nism/courses/:courseId/heatmap
 * Returns Chapter Weakness Heatmap & unresolved wrong-question counts.
 */
router.get(
	"/courses/:courseId/heatmap",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const access = await nismMonetizationService.checkCourseAccess(
			user.id,
			req.params.courseId,
			{ user },
		);
		if (!access.hasProAccess) {
			sendErr(
				res,
				403,
				"PRO_PASS_REQUIRED",
				"Chapter Weakness Heatmap requires an active NISM Pro Pass for this course.",
				false,
			);
			return;
		}
		const heatmap = await nismMockEngineService.getChapterWeaknessHeatmap(
			user.id,
			req.params.courseId,
		);
		sendOk(res, heatmap);
	}),
);

/**
 * GET /api/academy/nism/public/courses
 * Public paginated catalog of SEO-indexable NISM landing courses (zero login wall).
 */
router.get(
	"/public/courses",
	asyncHandler(async (req, res) => {
		const page = Math.max(1, Math.floor(Number(req.query.page ?? 1)));
		const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit ?? 20))));
		const all = nismCheatSheetService.listPublicLandingCourses();
		const total = all.length;
		const items = all.slice((page - 1) * limit, page * limit);
		sendOk(res, { items, page, limit, total });
	}),
);

/**
 * GET /api/academy/nism/public/courses/:slug
 * Public SEO landing payload (preview YouTube embed ID, 5 sample MCQs, pricing).
 */
router.get(
	"/public/courses/:slug",
	asyncHandler(async (req, res) => {
		const payload = nismCheatSheetService.getPublicLandingBySlug(req.params.slug);
		if (!payload) {
			sendErr(res, 404, "COURSE_NOT_FOUND", "NISM course landing page not found.", false);
			return;
		}
		sendOk(res, payload);
	}),
);

/**
 * GET /api/academy/nism/courses/:courseId/cheatsheet
 * Pro-gated dynamically watermarked 1-Page Formula & 2026 Exam-Trap Cheat Sheet.
 */
router.get(
	"/courses/:courseId/cheatsheet",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const access = await nismMonetizationService.checkCourseAccess(
			user.id,
			req.params.courseId,
			{ user },
		);
		if (!access.hasProAccess) {
			sendErr(
				res,
				403,
				"PRO_PASS_REQUIRED",
				"Watermarked 1-Page Formula & Exam-Trap Cheat Sheets require an active NISM Pro Pass.",
				false,
			);
			return;
		}
		const candidateName =
			user.name ||
			[user.firstName, user.lastName].filter(Boolean).join(" ") ||
			"FintekPro Pro Candidate";
		const sheet = nismCheatSheetService.getWatermarkedCheatSheet({
			courseId: req.params.courseId,
			candidateName,
			candidateEmail: user.email,
		});
		sendOk(res, sheet);
	}),
);

const feebackClaimSchema = z.object({
	orderRef: z.string().min(4).max(64),
	courseId: z.string().min(2).max(64),
	certificateNumber: z.string().min(4).max(96),
	digilockerVerified: z.boolean().optional(),
	verifiedAumInr: z.number().min(0).optional(),
});

const createB2bOrgSchema = z.object({
	orgName: z.string().min(2).max(180),
	gstin: z.string().max(24).optional(),
	orderRef: z.string().max(64).optional(),
	seatsPurchased: z.number().int().min(5).max(1000).optional(),
	validityDays: z.number().int().min(30).max(365).optional(),
});

const assignB2bSeatsSchema = z.object({
	assignees: z
		.array(
			z.object({
				email: z.string().email(),
				name: z.string().max(160).optional(),
				courseId: z.string().max(64).optional(),
			}),
		)
		.min(1)
		.max(250),
});

const redeemSeatSchema = z.object({
	seatCode: z.string().min(6).max(64),
});

/**
 * GET /api/academy/nism/feeback/status
 * Lists Fee-Back eligible NISM Exam Passes & submitted claims for the authenticated user.
 */
router.get(
	"/feeback/status",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const data = await nismB2bAndFeebackService.getFeebackStatus(user.id);
		sendOk(res, data);
	}),
);

/**
 * POST /api/academy/nism/feeback/claim
 * Submit an idempotent 100% Partner Fee-Back claim after passing NISM & verifying certificate.
 */
router.post(
	"/feeback/claim",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const parsed = feebackClaimSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid claim payload", false);
			return;
		}
		const result = await nismB2bAndFeebackService.submitFeebackClaim({
			userId: user.id,
			...parsed.data,
		});
		sendOk(res, result, result.idempotentReplay ? 200 : 201);
	}),
);

/**
 * POST /api/academy/nism/b2b/orgs
 * Provision a B2B Corporate or College bulk seat organization cohort.
 */
router.post(
	"/b2b/orgs",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const parsed = createB2bOrgSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid org payload", false);
			return;
		}
		const org = await nismB2bAndFeebackService.createB2bOrgCohort({
			adminUserId: user.id,
			...parsed.data,
		});
		sendOk(res, org, 201);
	}),
);

/**
 * POST /api/academy/nism/b2b/orgs/:orgCode/assign
 * Bulk-assign redeemable seat codes (FP-SEAT-XXXX-XXXX) to employees/students.
 */
router.post(
	"/b2b/orgs/:orgCode/assign",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const parsed = assignB2bSeatsSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid assignees", false);
			return;
		}
		const result = await nismB2bAndFeebackService.assignBulkSeats({
			orgCode: req.params.orgCode,
			adminUserId: user.id,
			assignees: parsed.data.assignees,
		});
		sendOk(res, result, 201);
	}),
);

/**
 * POST /api/academy/nism/b2b/redeem-seat
 * Redeem a Corporate/College seat code (FP-SEAT-XXXX-XXXX) to unlock Pro NISM access immediately.
 */
router.post(
	"/b2b/redeem-seat",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const parsed = redeemSeatSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid seat code", false);
			return;
		}
		const result = await nismB2bAndFeebackService.redeemSeatCode({
			userId: user.id,
			seatCode: parsed.data.seatCode,
		});
		sendOk(res, result);
	}),
);

/**
 * GET /api/academy/nism/b2b/orgs/:orgCode/dashboard
 * HR / Branch-Head NISM Exam Readiness & Seat Utilization Dashboard.
 */
router.get(
	"/b2b/orgs/:orgCode/dashboard",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "UNAUTHORIZED", "Authentication required.", false);
			return;
		}
		const dashboard = await nismB2bAndFeebackService.getOrgReadinessDashboard(
			req.params.orgCode,
			user.id,
		);
		sendOk(res, dashboard);
	}),
);

const adminGrantSchema = z.object({
	recipientEmail: z.string().email().max(255),
	courseScope: z.string().min(1).max(64).default("*"),
	validityDays: z.number().int().min(7).max(3650).default(90),
	reason: z.string().max(160).optional(),
});

/**
 * GET /api/academy/nism/admin/grants
 * Paginated list of Superadmin/Admin complimentary Academy grants.
 */
router.get(
	"/admin/grants",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id || !canManageAcademyGrants(user)) {
			sendErr(res, 403, "FORBIDDEN", "Superadmin or Admin access required.", false);
			return;
		}
		const page = Number(req.query.page ?? 1);
		const limit = Number(req.query.limit ?? 20);
		const data = await nismMonetizationService.listComplimentaryGrants({
			page,
			limit,
		});
		sendOk(res, data);
	}),
);

/**
 * POST /api/academy/nism/admin/grants
 * Grant complimentary Academy Pro access to a registered user by email (Superadmin / Admin only).
 */
router.post(
	"/admin/grants",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id || !canManageAcademyGrants(user)) {
			sendErr(res, 403, "FORBIDDEN", "Superadmin or Admin access required.", false);
			return;
		}
		const parsed = adminGrantSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid grant payload",
				false,
			);
			return;
		}
		const grant = await nismMonetizationService.grantComplimentaryAccessByEmail({
			grantedByUserId: user.id,
			recipientEmail: parsed.data.recipientEmail,
			courseScope: parsed.data.courseScope,
			validityDays: parsed.data.validityDays,
			reason: parsed.data.reason,
		});
		sendOk(res, grant, 201);
	}),
);

/**
 * DELETE /api/academy/nism/admin/grants/:entitlementId
 * Immediately revoke a complimentary Academy grant (Superadmin / Admin only).
 */
router.delete(
	"/admin/grants/:entitlementId",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id || !canManageAcademyGrants(user)) {
			sendErr(res, 403, "FORBIDDEN", "Superadmin or Admin access required.", false);
			return;
		}
		const entitlementId = Number(req.params.entitlementId);
		if (!Number.isInteger(entitlementId) || entitlementId <= 0) {
			sendErr(res, 400, "INVALID_GRANT_ID", "Valid numeric entitlementId required.", false);
			return;
		}
		const result = await nismMonetizationService.revokeComplimentaryGrant({
			entitlementId,
			revokedByUserId: user.id,
		});
		sendOk(res, result);
	}),
);

export default router;
