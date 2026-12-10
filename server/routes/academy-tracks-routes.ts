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
import {
	calculateBondDuration,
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
			if (msg.startsWith("INVALID_TRACK:")) {
				sendErr(res, 400, "INVALID_TRACK", msg.replace("INVALID_TRACK: ", ""), false);
				return;
			}
			sendErr(res, 500, "ACADEMY_TRACKS_ERROR", msg, true);
		});
	};

const joinWaitlistSchema = z.object({
	trackSlug: z.enum(["nism", "irdai", "cfp", "frm", "cfa"]),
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
		const limit = Number(req.query.limit ?? 20);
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
		} else {
			output = calculatePortfolioRatios(payload);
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

export default router;
