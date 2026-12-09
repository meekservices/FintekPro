/**
 * FintekPro Academy Universal Multi-Track & Waitlist Routes (/api/academy)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Thin Express router ONLY (zero business logic, zero direct DB access)
 * - Zod validation + standardized { success, data, meta } envelopes + pagination
 */

import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { academyTracksService } from "../services/academy-tracks-service";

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

export default router;
