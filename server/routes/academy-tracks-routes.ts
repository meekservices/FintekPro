/**
 * FintekPro Academy Universal Multi-Track & Waitlist Routes (/api/academy)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Thin Express router ONLY (zero business logic, zero direct DB access)
 * - Zod validation + standardized { success, data, meta } envelopes + pagination
 */

import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { logger } from "../logger";
import { academyTracksService } from "../services/academy-tracks-service";
import { academyPracticeStateService } from "../services/academy-practice-state-service";
import { academyCertificateService } from "../services/academy-certificate-service";
import {
	calculateBondDuration,
	calculateCreditUnderwriting,
	calculateDcfWacc,
	calculateOptionGreeks,
	calculateParametricVar,
	calculatePortfolioRatios,
	calculateTvm,
} from "../core/academy-financial-calculator";

const API_VERSION = "1.0.0";
const router = Router();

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
			if (msg.startsWith("INVALID_TRACK:") || msg.startsWith("INVALID_CERT_INPUT:")) {
				sendErr(
					res,
					400,
					msg.startsWith("INVALID_CERT_INPUT:") ? "INVALID_CERT_INPUT" : "INVALID_TRACK",
					msg.replace(/^(INVALID_TRACK|INVALID_CERT_INPUT): /, ""),
					false,
				);
				return;
			}
			sendErr(res, 500, "ACADEMY_TRACKS_ERROR", msg, true);
		});
	};

const joinWaitlistSchema = z.object({
	trackSlug: z.enum([
		"nism",
		"irdai",
		"pfrda",
		"iii-fellowship",
		"rera-infra",
		"commodities-agri",
		"microfinance-sfb",
		"municipal-public-finance",
		"iibf",
		"ibbi",
		"regulatory-officers",
		"bfsi-compliance",
		"governance-forensic",
		"trade-treasury",
		"internal-audit-erm",
		"securitization-credit",
		"gift-leasing",
		"distressed-arc",
		"cfp",
		"frm",
		"cfa",
		"caia",
		"wealth",
		"cmt",
		"ncfm",
		"global-accounting",
		"climate-carbon",
		"cross-border-gcc",
		"step-family-office",
		"singapore-apac-wealth",
		"islamic-finance",
		"practitioner",
		"quant-algo",
		"retail-investor",
		"vc-ma-deals",
		"ai-finance-tools",
		"vda-rwa-compliance",
		"advisor-growth-behavior",
		"sector-valuation-labs",
		"global-mobility-tax",
		"campus",
	]),
	email: z.string().email().max(255),
	fullName: z.string().min(2).max(160).optional(),
	phone: z.string().max(32).optional(),
	targetExamWindow: z.string().max(64).optional(),
	currentRole: z
		.enum(["student", "analyst", "advisor", "banker", "ca_finance", "other"])
		.optional(),
	utmSource: z.string().max(96).optional(),
});

/**
 * GET /api/academy/tracks
 * Public paginated multi-track catalog (NISM, IRDAI, CFP, FRM, CFA).
 */
router.get(
	"/tracks",
	asyncHandler(async (req, res) => {
		const page = Number(req.query.page ?? 1);
		const limit = Number(req.query.limit ?? 50);
		const category =
			typeof req.query.category === "string" ? req.query.category : undefined;
		const data = await academyTracksService.listTracks({ page, limit, category });
		sendOk(res, data);
	}),
);

/**
 * GET /api/academy/tracks/:trackSlug
 * Public syllabus weightages, starter NISM preview courses & waitlist stats for a track.
 */
router.get(
	"/tracks/:trackSlug",
	asyncHandler(async (req, res) => {
		const track = await academyTracksService.getTrackBySlug(req.params.trackSlug);
		if (!track) {
			sendErr(res, 404, "TRACK_NOT_FOUND", "Academy track not found.", false);
			return;
		}
		sendOk(res, track);
	}),
);

/**
 * POST /api/academy/waitlist
 * Idempotent Early-Bird Waitlist registration for CFP, FRM, or CFA tracks (reserves EARLYBIRD25).
 */
router.post(
	"/waitlist",
	asyncHandler(async (req, res) => {
		const parsed = joinWaitlistSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid waitlist registration",
				false,
			);
			return;
		}
		const result = await academyTracksService.joinWaitlist(parsed.data);
		sendOk(res, result, result.idempotentReplay ? 200 : 201);
	}),
);

const calculatorRequestSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("tvm"),
		solveFor: z.enum(["fv", "pv", "pmt"]),
		ratePctPerPeriod: z.number().min(-50).max(200),
		periods: z.number().int().min(1).max(1200),
		pv: z.number().optional(),
		fv: z.number().optional(),
		pmt: z.number().optional(),
		annuityDue: z.boolean().optional(),
	}),
	z.object({
		type: z.literal("bond_duration"),
		faceValue: z.number().positive().max(1e9),
		couponRatePct: z.number().min(0).max(50),
		ytmPct: z.number().min(0).max(50),
		yearsToMaturity: z.number().positive().max(100),
		frequency: z.union([z.literal(1), z.literal(2)]).optional(),
		yieldShockBps: z.number().min(-2000).max(2000).optional(),
	}),
	z.object({
		type: z.literal("parametric_var"),
		portfolioValue: z.number().positive().max(1e12),
		annualVolatilityPct: z.number().positive().max(300),
		annualExpectedReturnPct: z.number().min(-100).max(200).optional(),
		confidenceLevel: z.union([z.literal(95), z.literal(99)]),
		horizonDays: z.number().int().min(1).max(365),
		tradingDaysPerYear: z.number().int().min(200).max(365).optional(),
	}),
	z.object({
		type: z.literal("portfolio_ratios"),
		portfolioReturnPct: z.number().min(-100).max(500),
		riskFreeRatePct: z.number().min(-10).max(50),
		marketReturnPct: z.number().min(-100).max(500),
		portfolioStdDevPct: z.number().positive().max(300),
		portfolioBeta: z.number().min(-5).max(10),
	}),
	z.object({
		type: z.literal("credit_underwriting"),
		loanAmount: z.number().positive().max(1e11),
		annualInterestRatePct: z.number().min(0).max(60),
		tenureMonths: z.number().int().min(1).max(480),
		monthlyNetIncome: z.number().positive().max(1e10),
		existingMonthlyObligations: z.number().min(0).max(1e10).optional(),
		annualNetOperatingIncome: z.number().min(0).max(1e11).optional(),
		maxFoirPct: z.number().min(10).max(90).optional(),
	}),
	z.object({
		type: z.literal("dcf_wacc"),
		riskFreeRatePct: z.number().min(0).max(30),
		beta: z.number().min(-2).max(5),
		equityRiskPremiumPct: z.number().min(0).max(30),
		preTaxCostOfDebtPct: z.number().min(0).max(40),
		taxRatePct: z.number().min(0).max(60),
		equityWeightPct: z.number().min(0).max(100),
		nextYearFcf: z.number().positive().max(1e11),
		explicitGrowthPct: z.number().min(-50).max(100),
		explicitYears: z.number().int().min(1).max(20),
		terminalGrowthPct: z.number().min(-5).max(15),
		netDebt: z.number().min(-1e11).max(1e11).optional(),
		sharesOutstanding: z.number().positive().max(1e12).optional(),
	}),
	z.object({
		type: z.literal("option_greeks"),
		spotPrice: z.number().positive().max(1e9),
		strikePrice: z.number().positive().max(1e9),
		timeToExpiryYears: z.number().positive().max(30),
		riskFreeRatePct: z.number().min(-5).max(40),
		volatilityPct: z.number().positive().max(300),
		optionType: z.enum(["call", "put"]),
		dividendYieldPct: z.number().min(0).max(30).optional(),
	}),
]);

/**
 * POST /api/academy/calculator
 * Deterministic financial exam calculator (TVM, Bond Duration/Convexity, Parametric VaR/ES, CAPM/Sharpe).
 */
router.post(
	"/calculator",
	asyncHandler(async (req, res) => {
		const start = Date.now();
		const parsed = calculatorRequestSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid calculator inputs",
				false,
			);
			return;
		}
		const payload = parsed.data;
		let output: unknown;
		if (payload.type === "tvm") {
			output = calculateTvm(payload);
		} else if (payload.type === "bond_duration") {
			output = calculateBondDuration(payload);
		} else if (payload.type === "parametric_var") {
			output = calculateParametricVar(payload);
		} else if (payload.type === "portfolio_ratios") {
			output = calculatePortfolioRatios(payload);
		} else if (payload.type === "credit_underwriting") {
			output = calculateCreditUnderwriting(payload);
		} else if (payload.type === "dcf_wacc") {
			output = calculateDcfWacc(payload);
		} else {
			output = calculateOptionGreeks(payload);
		}

		logger.info("ACADEMY_CALCULATOR_COMPUTED", {
			event: "ACADEMY_CALCULATOR_COMPUTED",
			user_id: (req as Request & { user?: { id?: string } }).user?.id || "public",
			calculator_type: payload.type,
			latency_ms: Date.now() - start,
			status: "ok",
		});
		sendOk(res, output);
	}),
);

const practiceStatePutSchema = z.object({
	mistakes: z.record(z.string(), z.unknown()).default({}),
	masteredCards: z.record(z.string(), z.boolean()).default({}),
	readinessPct: z.number().min(0).max(100).default(0),
});

/**
 * GET /api/academy/practice-state/:trackSlug
 * Fetch signed-in learner's cross-device Mistake Notebook & Flashcards mastery.
 */
router.get(
	"/practice-state/:trackSlug",
	asyncHandler(async (req, res) => {
		const userId = (req as Request & { user?: { id?: string } }).user?.id;
		const trackSlug = String(req.params.trackSlug || "").trim().toLowerCase().slice(0, 64);
		if (!userId) {
			sendOk(res, { trackSlug, mistakes: {}, masteredCards: {}, readinessPct: 0, updatedAt: null, synced: false });
			return;
		}
		if (!/^[a-z0-9-]+$/.test(trackSlug)) {
			sendErr(res, 400, "INVALID_TRACK_SLUG", "Invalid track slug", false);
			return;
		}
		const state = await academyPracticeStateService.getState(userId, trackSlug);
		sendOk(res, { ...state, synced: true });
	}),
);

/**
 * PUT /api/academy/practice-state/:trackSlug
 * Persist signed-in learner's cross-device Mistake Notebook & Flashcards mastery.
 */
router.put(
	"/practice-state/:trackSlug",
	asyncHandler(async (req, res) => {
		const userId = (req as Request & { user?: { id?: string } }).user?.id;
		const trackSlug = String(req.params.trackSlug || "").trim().toLowerCase().slice(0, 64);
		if (!userId) {
			sendErr(res, 401, "AUTH_REQUIRED", "Sign in to sync practice state across devices", false);
			return;
		}
		if (!/^[a-z0-9-]+$/.test(trackSlug)) {
			sendErr(res, 400, "INVALID_TRACK_SLUG", "Invalid track slug", false);
			return;
		}
		const parsed = practiceStatePutSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid payload", false);
			return;
		}
		const saved = await academyPracticeStateService.upsertState(
			userId,
			trackSlug,
			parsed.data.mistakes,
			parsed.data.masteredCards,
			parsed.data.readinessPct,
		);
		sendOk(res, { ...saved, synced: true });
	}),
);

/**
 * GET /api/academy/sitemap.xml
 * Dynamic XML sitemap covering academy.fintekpro.com home, all 41 tracks & NISM SEO pages.
 */
router.get("/sitemap.xml", (_req, res) => {
	const xml = academyTracksService.generateSitemapXml();
	res.setHeader("Content-Type", "application/xml; charset=utf-8");
	res.setHeader("Cache-Control", "public, max-age=3600");
	res.status(200).send(xml);
});

/**
 * GET /api/academy/tracks/:trackSlug/seo
 * Programmatic SEO metadata + Schema.org JSON-LD (Course & FAQPage) for a track.
 */
router.get(
	"/tracks/:trackSlug/seo",
	asyncHandler(async (req, res) => {
		const seo = academyTracksService.getTrackSeoMetadata(req.params.trackSlug);
		if (!seo) {
			sendErr(res, 404, "TRACK_NOT_FOUND", "Academy track not found.", false);
			return;
		}
		sendOk(res, seo);
	}),
);

const issueCertificateSchema = z.object({
	candidateName: z.string().min(2).max(80),
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().max(64).optional(),
	scorePct: z.number().min(50).max(100),
});

/**
 * POST /api/academy/certificates/issue
 * Issue a tamper-evident HMAC-signed FintekPro Academy digital certificate with 1-click LinkedIn URL.
 */
router.post(
	"/certificates/issue",
	asyncHandler(async (req, res) => {
		const start = Date.now();
		const parsed = issueCertificateSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid certificate request",
				false,
			);
			return;
		}
		const cert = academyCertificateService.issueCertificate(parsed.data);
		logger.info("ACADEMY_CERTIFICATE_ISSUED", {
			event: "ACADEMY_CERTIFICATE_ISSUED",
			user_id: (req as Request & { user?: { id?: string } }).user?.id || "public",
			track_slug: cert.trackSlug,
			course_id: cert.courseId,
			latency_ms: Date.now() - start,
			status: "ok",
		});
		sendOk(res, cert, 201);
	}),
);

/**
 * GET /api/academy/certificates/verify/:certId
 * Public cryptographic verification endpoint for /verify/:certId & LinkedIn credential audits.
 */
router.get(
	"/certificates/verify/:certId",
	asyncHandler(async (req, res) => {
		const verified = academyCertificateService.verifyCertificate(req.params.certId);
		if (!verified) {
			sendErr(
				res,
				404,
				"CERTIFICATE_INVALID",
				"Certificate ID is invalid or could not be cryptographically verified.",
				false,
			);
			return;
		}
		sendOk(res, verified);
	}),
);

export default router;
