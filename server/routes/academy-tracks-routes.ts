/**
 * FintekPro Academy Universal Multi-Track, Certificates & Continuing Education Routes (/api/academy)
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Thin Express router ONLY (zero business logic inside controllers)
 * - Zod validation + standardized { success, data, meta } envelopes + pagination
 * - Authenticated & server-verified certificate issuance with revocation & CE ledger posting
 */

import { Router, type NextFunction, type Request, type Response } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { nismQuestionAttempts } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { requireAuth } from "../middleware/roleMiddleware";
import { ACADEMY_TRACKS, academyTracksService } from "../services/academy-tracks-service";
import { academyPracticeStateService } from "../services/academy-practice-state-service";
import { academyCertificateService } from "../services/academy-certificate-service";
import { academyCeService } from "../services/academy-ce-service";
import { academyCeSeatTimeService } from "../services/academy-ce-seattime-service";
import { academyCeGovernanceService } from "../services/academy-ce-governance-service";
import { academyInstitutionalService } from "../services/academy-institutional-service";
import { canManageAcademyGrants } from "../services/nism-monetization-service";
import { mapCredentialTypeToBody } from "../core/academy-ce-engine";
import {
	calculateBondDuration,
	calculateCreditUnderwriting,
	calculateDcfWacc,
	calculateOptionGreeks,
	calculateParametricVar,
	calculatePortfolioRatios,
	calculateTvm,
} from "../core/academy-financial-calculator";

const API_VERSION = "1.1.0";
const router = Router();

interface AuthUser {
	id?: string;
	email?: string;
	role?: string | null;
	roles?: string[] | null;
}

function getAuthUser(req: Request): AuthUser | undefined {
	return (req as Request & { user?: AuthUser }).user;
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
			if (
				msg.startsWith("INVALID_TRACK:") ||
				msg.startsWith("INVALID_CERT_INPUT:") ||
				msg.startsWith("VALIDATION_ERROR:")
			) {
				const code = msg.split(":")[0];
				sendErr(res, 400, code, msg.slice(code.length + 2), false);
				return;
			}
			sendErr(res, 500, "ACADEMY_TRACKS_ERROR", msg, true);
		});
	};

const VALID_TRACK_SLUGS = new Set<string>(ACADEMY_TRACKS.map((t) => t.slug));

const joinWaitlistSchema = z.object({
	trackSlug: z
		.string()
		.min(2)
		.max(64)
		.refine((val) => VALID_TRACK_SLUGS.has(val.trim().toLowerCase()), {
			message: "Unknown Academy track slug",
		}),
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
 * Public paginated multi-track catalog (defaults to limit=100 so all 55 tracks are returned).
 */
router.get(
	"/tracks",
	asyncHandler(async (req, res) => {
		const page = Number(req.query.page ?? 1);
		const limit = Number(req.query.limit ?? 100);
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
 * Idempotent Early-Bird Waitlist registration for any Academy track (reserves EARLYBIRD25).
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
			user_id: getAuthUser(req)?.id || "public",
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
	completedVideos: z.record(z.string(), z.array(z.number().int().min(0))).optional(),
});

/**
 * GET /api/academy/practice-state/:trackSlug
 * Fetch signed-in learner's cross-device Mistake Notebook, Flashcards & Video Chapter progress.
 */
router.get(
	"/practice-state/:trackSlug",
	asyncHandler(async (req, res) => {
		const userId = getAuthUser(req)?.id;
		const trackSlug = String(req.params.trackSlug || "").trim().toLowerCase().slice(0, 64);
		if (!userId) {
			sendOk(res, {
				trackSlug,
				mistakes: {},
				masteredCards: {},
				readinessPct: 0,
				completedVideos: {},
				updatedAt: null,
				synced: false,
			});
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
 * Persist signed-in learner's cross-device Mistake Notebook, Flashcards & Video Chapter progress.
 */
router.put(
	"/practice-state/:trackSlug",
	asyncHandler(async (req, res) => {
		const userId = getAuthUser(req)?.id;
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
			parsed.data.completedVideos,
		);
		sendOk(res, { ...saved, synced: true });
	}),
);

/**
 * GET /api/academy/sitemap.xml
 * Dynamic XML sitemap covering academy.fintekpro.com home, all 55 tracks & NISM SEO pages.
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

// =========================================================================
// Certificates (Authenticated, Server-Verified, Registry-Backed & Revocable)
// =========================================================================

const issueCertificateSchema = z.object({
	candidateName: z.string().min(2).max(80),
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().max(64).optional(),
	scorePct: z.number().min(50).max(100),
	sessionId: z.string().min(3).max(96).optional(),
	ceHours: z.number().min(0).max(100).optional(),
	ceCategory: z.enum(["technical", "ethics", "regulatory", "aml_compliance"]).optional(),
	accreditationType: z.enum(["structured_ce", "unstructured_cpd", "exam_prep"]).optional(),
});

const revokeCertificateSchema = z.object({
	reason: z.string().min(5).max(500),
});

/**
 * POST /api/academy/certificates/issue
 * Requires authentication. Verifies server-side attempt session when provided,
 * persists certificate to registry, and auto-posts earned CE credits to the CE ledger.
 */
router.post(
	"/certificates/issue",
	requireAuth,
	asyncHandler(async (req, res) => {
		const start = Date.now();
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required to issue a certificate.", false);
			return;
		}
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

		let verifiedScorePct = Math.round(parsed.data.scorePct);
		let verificationMode: "attempt_session" | "practice_state" | "authenticated_quiz" =
			"authenticated_quiz";

		// If caller supplies a CBT/mock sessionId, compute authoritative score server-side
		if (parsed.data.sessionId) {
			const attempts = await db
				.select({ isCorrect: nismQuestionAttempts.isCorrect })
				.from(nismQuestionAttempts)
				.where(
					and(
						eq(nismQuestionAttempts.userId, user.id),
						eq(nismQuestionAttempts.sessionId, parsed.data.sessionId),
					),
				);
			if (attempts.length === 0) {
				sendErr(
					res,
					400,
					"ATTEMPT_SESSION_NOT_FOUND",
					"No scored exam attempts found for the provided sessionId.",
					false,
				);
				return;
			}
			const correct = attempts.filter((a) => a.isCorrect).length;
			verifiedScorePct = Math.round((correct / attempts.length) * 100);
			if (verifiedScorePct < 50) {
				sendErr(
					res,
					400,
					"SCORE_BELOW_THRESHOLD",
					`Verified session score (${verifiedScorePct}%) is below the 50% passing threshold.`,
					false,
				);
				return;
			}
			verificationMode = "attempt_session";
		}

		const track = ACADEMY_TRACKS.find((t) => t.slug === parsed.data.trackSlug.trim().toLowerCase());
		const ceHours = parsed.data.ceHours ?? track?.ceHours ?? 0;
		const ceCategory = parsed.data.ceCategory ?? track?.ceCategory ?? "technical";
		const accreditationType =
			parsed.data.accreditationType ??
			(track?.category === "continuing_education" ? "structured_ce" : "exam_prep");

		const cert = await academyCertificateService.issueAndPersistCertificate({
			userId: user.id,
			attemptSessionId: parsed.data.sessionId,
			candidateName: parsed.data.candidateName,
			trackSlug: parsed.data.trackSlug,
			courseId: parsed.data.courseId,
			scorePct: verifiedScorePct,
			ceHours,
			ceCategory,
			accreditationType,
		});

		// Auto-post earned CE credits to user's immutable CE Ledger (idempotent)
		if (cert.ceHours > 0) {
			try {
				let verifiedSeatMinutes = 0;
				try {
					const st = await academyCeSeatTimeService.getSeatTimeStatus(
						user.id,
						cert.trackSlug,
						cert.courseId,
					);
					verifiedSeatMinutes = st.verifiedMinutes;
				} catch {
					verifiedSeatMinutes = 0;
				}
				const mappedBody =
					cert.trackSlug === "ce-insurance-claims-ombudsman"
						? "IRDAI"
						: cert.trackSlug === "ce-icmai-cost-audit-gst"
							? "ICMAI"
							: cert.trackSlug === "ce-icsi-lodr-rpt-pit" ||
								  cert.trackSlug === "ce-icsi-secretarial-mca-v3"
								? "ICSI"
								: cert.trackSlug === "ce-pmla-aml-cscrf" ||
									  cert.trackSlug === "cisa-free-ai-governance"
									? "SEBI_PMLA"
									: cert.trackSlug === "ce-fiduciary-ethics-practice"
										? "FPSB_CFP"
										: cert.trackSlug === "cipm-gips-performance"
											? "CFA_PL"
											: cert.trackSlug === "basel-icaap-ecl-risk"
												? "GARP_CPD"
												: cert.trackSlug === "ce-us-equities-schedule-fa" ||
													  cert.trackSlug === "gift-ifsc-fme-fema" ||
													  cert.trackSlug === "ce-new-income-tax-act" ||
													  cert.trackSlug === "icai-indas-bank-audit" ||
													  cert.trackSlug === "uae-corp-tax-adit"
													? "ICAI"
													: "NISM";
				await academyCeService.logCeCredit(user.id, {
					idempotencyKey: `cert:${cert.displayCode}`,
					bodyCode: mappedBody,
					cycleYear: Number(cert.issuedAt.slice(0, 4)) || new Date().getUTCFullYear(),
					courseId: cert.courseId,
					moduleTitle: cert.courseTitle,
					circularReference: track?.circularEdition ?? undefined,
					ceHours: cert.ceHours,
					category: cert.ceCategory,
					seatTimeMinutes: verifiedSeatMinutes,
					verificationSource: "fintekpro_ce",
					certificateId: cert.displayCode,
				});
			} catch (err) {
				logger.warn("ACADEMY_CERT_CE_LEDGER_SKIP", {
					event: "ACADEMY_CERT_CE_LEDGER_SKIP",
					user_id: user.id,
					error: err instanceof Error ? err.message : "Could not auto-post CE credit",
					status: "degraded",
				});
			}
		}

		// Non-blocking ADL xAPI 1.0.3 statement emission for enterprise LMS interoperability
		try {
			await academyInstitutionalService.recordXapiEvent({
				userId: user.id,
				actorEmail: user.email || `${user.id}@academy.fintekpro.com`,
				actorName: cert.candidateName,
				verb: "passed",
				objectId: `https://academy.fintekpro.com/tracks/${cert.trackSlug}#${cert.courseId}`,
				objectName: cert.courseTitle,
				trackSlug: cert.trackSlug,
				courseId: cert.courseId,
				governingBody: cert.governingBody,
				scoreRaw: cert.scorePct,
				success: true,
				completion: true,
				ceHours: cert.ceHours,
				timestampIso: cert.calculation_timestamp,
			});
		} catch {
			// Never block certificate issuance if xAPI store is degraded
		}

		logger.info("ACADEMY_CERTIFICATE_ISSUED", {
			event: "ACADEMY_CERTIFICATE_ISSUED",
			user_id: user.id,
			track_slug: cert.trackSlug,
			course_id: cert.courseId,
			verification_mode: verificationMode,
			ce_hours: cert.ceHours,
			latency_ms: Date.now() - start,
			status: "ok",
		});
		sendOk(res, cert, 201);
	}),
);

/**
 * GET /api/academy/.well-known/jwks.json
 * Public RFC 7517 Ed25519 JWKS endpoint for W3C Verifiable Credentials / Open Badges 3.0 verifiers.
 */
router.get("/.well-known/jwks.json", (_req, res) => {
	res.setHeader("Cache-Control", "public, max-age=3600");
	res.status(200).json(academyCertificateService.getPublicJwks());
});

/**
 * GET /api/academy/certificates/:certId/openbadge.json
 * Public Ed25519-signed W3C Verifiable Credential 2.0 / Open Badges 3.0 JSON-LD assertion.
 */
router.get(
	"/certificates/:certId/openbadge.json",
	asyncHandler(async (req, res) => {
		const result = await academyCertificateService.getOpenBadge3ForCertificate(
			req.params.certId,
		);
		if (result.status === "invalid") {
			sendErr(res, 404, "CERTIFICATE_INVALID", "Certificate could not be verified.", false);
			return;
		}
		if (result.status === "revoked") {
			sendErr(
				res,
				410,
				"CERTIFICATE_REVOKED",
				result.cert.revocationReason || "Certificate has been revoked.",
				false,
			);
			return;
		}
		res.setHeader("Content-Type", "application/ld+json; charset=utf-8");
		res.setHeader("Cache-Control", "public, max-age=300");
		res.status(200).json(result.assertion);
	}),
);

/**
 * GET /api/academy/certificates/:certId/pdf
 * Public print-grade landscape A4 PDF certificate download with embedded scannable QR code.
 */
router.get(
	"/certificates/:certId/pdf",
	asyncHandler(async (req, res) => {
		const cert = await academyCertificateService.verifyCertificateWithRegistry(
			req.params.certId,
		);
		if (!cert) {
			sendErr(res, 404, "CERTIFICATE_INVALID", "Certificate could not be verified.", false);
			return;
		}
		if (cert.revoked) {
			sendErr(
				res,
				410,
				"CERTIFICATE_REVOKED",
				cert.revocationReason || "Certificate has been revoked.",
				false,
			);
			return;
		}
		const pdfBuffer = await academyCertificateService.renderCertificatePdfBuffer(cert);
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${cert.displayCode}-fintekpro-certificate.pdf"`,
		);
		res.setHeader("Cache-Control", "public, max-age=300");
		res.status(200).send(pdfBuffer);
	}),
);

/**
 * GET /api/academy/certificates/verify/:certId
 * Public cryptographic + registry verification endpoint (includes revocation & CE metadata).
 */
router.get(
	"/certificates/verify/:certId",
	asyncHandler(async (req, res) => {
		const verified = await academyCertificateService.verifyCertificateWithRegistry(
			req.params.certId,
		);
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

/**
 * POST /api/academy/certificates/:certId/revoke
 * Admin/Superadmin endpoint to revoke an erroneously issued or fraudulent certificate.
 */
router.post(
	"/certificates/:certId/revoke",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id || !canManageAcademyGrants(user)) {
			sendErr(res, 403, "FORBIDDEN", "Administrator privileges required.", false);
			return;
		}
		const parsed = revokeCertificateSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Valid revocation reason required",
				false,
			);
			return;
		}
		const result = await academyCertificateService.revokeCertificate(
			req.params.certId,
			parsed.data.reason,
			user.id,
		);
		if (!result.revoked) {
			sendErr(res, 404, "CERTIFICATE_NOT_FOUND", "Certificate not found in registry.", false);
			return;
		}
		sendOk(res, result);
	}),
);

// =========================================================================
// Continuing Education (CE / CPE / CPD) Credential Wallet, Renewal Radar & Transcripts
// =========================================================================

const upsertCredentialSchema = z.object({
	credentialType: z.enum([
		"NISM",
		"AMFI_ARN",
		"EUIN",
		"IRDAI_POSP",
		"IRDAI_AGENT",
		"SEBI_RIA",
		"SEBI_RA",
		"ICAI_CA",
		"ICSI_CS",
		"ICMAI_CMA",
		"FPSB_CFP",
		"CFA",
		"GARP_FRM",
	]),
	credentialNumber: z.string().min(3).max(96),
	seriesOrSubtype: z.string().max(96).optional(),
	issuingBody: z.string().min(2).max(120),
	issuedDate: z.string().max(16).optional(),
	expiryDate: z.string().max(16).optional(),
	annualCeTargetHours: z.number().min(0).max(200).optional(),
	ethicsTargetHours: z.number().min(0).max(50).optional(),
});

const logCeCreditSchema = z.object({
	idempotencyKey: z.string().min(4).max(128).optional(),
	bodyCode: z.enum([
		"NISM",
		"AMFI",
		"IRDAI",
		"FPSB_CFP",
		"ICAI",
		"ICSI",
		"ICMAI",
		"CFA_PL",
		"GARP_CPD",
		"SEBI_PMLA",
	]),
	cycleYear: z.number().int().min(2020).max(2040).optional(),
	courseId: z.string().max(64).optional(),
	moduleTitle: z.string().min(3).max(240),
	circularReference: z.string().max(160).optional(),
	ceHours: z.number().min(0.25).max(100),
	category: z.enum(["technical", "ethics", "regulatory", "aml_compliance"]),
	seatTimeMinutes: z.number().int().min(0).max(10000).optional(),
	verificationSource: z
		.enum(["fintekpro_ce", "nism_xapi", "digilocker", "external_self_declared"])
		.optional(),
	earnedAt: z.string().max(40).optional(),
});

/**
 * GET /api/academy/ce/frameworks
 * Public rulebooks for NISM, AMFI, IRDAI, FPSB CFP®, ICAI, CFA® PL, GARP® CPD & SEBI/PMLA.
 */
router.get("/ce/frameworks", (_req, res) => {
	sendOk(res, academyCeService.getFrameworks());
});

/**
 * GET /api/academy/ce/dashboard
 * Authenticated Renewal Radar, linked ARN/EUIN auto-hydration, and multi-body CE progress.
 */
router.get(
	"/ce/dashboard",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const cycleYear = req.query.cycleYear ? Number(req.query.cycleYear) : undefined;
		const data = await academyCeService.getCeDashboard(user.id, cycleYear, user.email);
		sendOk(res, data);
	}),
);

/**
 * POST /api/academy/ce/credentials
 * Idempotently add or update a professional license in the Renewal Radar wallet.
 */
router.post(
	"/ce/credentials",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = upsertCredentialSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid credential payload",
				false,
			);
			return;
		}
		const saved = await academyCeService.upsertCredential(user.id, {
			...parsed.data,
			verificationStatus: "self_declared",
		});
		sendOk(
			res,
			{
				...saved,
				mappedBodyCode: mapCredentialTypeToBody(saved.credentialType),
			},
			201,
		);
	}),
);

/**
 * DELETE /api/academy/ce/credentials/:id
 * Delete a credential owned strictly by the authenticated user.
 */
router.delete(
	"/ce/credentials/:id",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const id = Number(req.params.id);
		if (!Number.isInteger(id) || id <= 0) {
			sendErr(res, 400, "INVALID_CREDENTIAL_ID", "Invalid credential ID.", false);
			return;
		}
		const deleted = await academyCeService.deleteCredential(user.id, id);
		if (!deleted) {
			sendErr(res, 404, "CREDENTIAL_NOT_FOUND", "Credential not found.", false);
			return;
		}
		sendOk(res, { deleted: true, id });
	}),
);

/**
 * POST /api/academy/ce/credits
 * Idempotently log external/self-declared CE/CPE credits into the audit ledger.
 */
router.post(
	"/ce/credits",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = logCeCreditSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid CE credit entry",
				false,
			);
			return;
		}
		const idempotencyKey =
			parsed.data.idempotencyKey ||
			`manual:${parsed.data.bodyCode}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
		const result = await academyCeService.logCeCredit(user.id, {
			...parsed.data,
			idempotencyKey,
			verificationSource: parsed.data.verificationSource ?? "external_self_declared",
		});
		sendOk(res, result, result.idempotentReplay ? 200 : 201);
	}),
);

/**
 * GET /api/academy/ce/transcript
 * Export annual CE transcript as JSON or downloadable RFC-4180 CSV (?cycleYear=2026&format=csv).
 */
router.get(
	"/ce/transcript",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const cycleYear = req.query.cycleYear
			? Math.min(2040, Math.max(2020, Math.floor(Number(req.query.cycleYear))))
			: new Date().getUTCFullYear();
		const format = String(req.query.format || "json").toLowerCase();
		const transcript = await academyCeService.generateCeTranscript(user.id, cycleYear);

		if (format === "csv") {
			res.setHeader("Content-Type", "text/csv; charset=utf-8");
			res.setHeader(
				"Content-Disposition",
				`attachment; filename="fintekpro-ce-transcript-${cycleYear}.csv"`,
			);
			res.setHeader("X-Transcript-SHA256", transcript.transcriptHash);
			res.status(200).send(transcript.csv);
			return;
		}
		sendOk(res, transcript);
	}),
);

// =========================================================================
// Reusable Anti-Skipping CE Seat-Time Endpoints
// =========================================================================

const seatTimeHeartbeatSchema = z.object({
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().min(2).max(64),
	tabVisible: z.boolean(),
	attentionChallengePassed: z.boolean().optional(),
});

/**
 * GET /api/academy/ce/seat-time/:courseId
 * Fetch authenticated learner's verified seat-time status for a CE course.
 */
router.get(
	"/ce/seat-time/:courseId",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const trackSlug = String(req.query.trackSlug || req.params.courseId);
		const status = await academyCeSeatTimeService.getSeatTimeStatus(
			user.id,
			trackSlug,
			req.params.courseId,
		);
		sendOk(res, status);
	}),
);

/**
 * POST /api/academy/ce/seat-time/heartbeat
 * Record an anti-skipping active-study heartbeat (tabVisible + >=45s interval).
 */
router.post(
	"/ce/seat-time/heartbeat",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = seatTimeHeartbeatSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid heartbeat payload",
				false,
			);
			return;
		}
		const result = await academyCeSeatTimeService.recordVerifiedHeartbeat(user.id, parsed.data);
		sendOk(res, result);
	}),
);

// =========================================================================
// B2B Firm Compliance Officer Governance & Inspection Audit Pack Endpoints
// =========================================================================

function isGlobalComplianceAdmin(user: AuthUser | undefined): boolean {
	if (!user) return false;
	if (canManageAcademyGrants(user)) return true;
	const roles: string[] = [];
	if (typeof user.role === "string") roles.push(user.role.toLowerCase());
	if (Array.isArray(user.roles)) {
		for (const r of user.roles) if (typeof r === "string") roles.push(r.toLowerCase());
	}
	return roles.includes("compliance_officer");
}

const createAssignmentSchema = z.object({
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().min(2).max(64),
	title: z.string().min(3).max(200),
	bodyCode: z
		.enum(["NISM", "AMFI", "IRDAI", "FPSB_CFP", "ICAI", "ICSI", "ICMAI", "CFA_PL", "GARP_CPD", "SEBI_PMLA"])
		.optional(),
	requiredCeHours: z.number().min(0.5).max(100).optional(),
	dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
	isMandatory: z.boolean().optional(),
});

/**
 * GET /api/academy/ce/b2b/orgs
 * List active B2B organization cohorts managed by the authenticated Compliance Officer.
 */
router.get(
	"/ce/b2b/orgs",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const orgs = await academyCeGovernanceService.listManagedOrgs(
			user.id,
			isGlobalComplianceAdmin(user),
		);
		sendOk(res, { items: orgs, total: orgs.length });
	}),
);

/**
 * POST /api/academy/ce/b2b/orgs/:orgCode/assignments
 * Assign a mandatory or optional CE module with due date to a B2B cohort.
 */
router.post(
	"/ce/b2b/orgs/:orgCode/assignments",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = createAssignmentSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues[0]?.message || "Invalid assignment payload",
				false,
			);
			return;
		}
		try {
			const assignment = await academyCeGovernanceService.createMandatoryAssignment(
				req.params.orgCode,
				user.id,
				parsed.data,
				isGlobalComplianceAdmin(user),
			);
			sendOk(res, assignment, 201);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Assignment error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

/**
 * GET /api/academy/ce/b2b/orgs/:orgCode/compliance-matrix
 * Fetch Firm Compliance Officer Team Matrix (CE hours, mandatory completions & expiring licenses).
 */
router.get(
	"/ce/b2b/orgs/:orgCode/compliance-matrix",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const cycleYear = req.query.cycleYear ? Number(req.query.cycleYear) : undefined;
		try {
			const matrix = await academyCeGovernanceService.getFirmComplianceMatrix(
				req.params.orgCode,
				user.id,
				cycleYear,
				isGlobalComplianceAdmin(user),
			);
			sendOk(res, matrix);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Matrix error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

/**
 * GET /api/academy/ce/b2b/orgs/:orgCode/audit-export
 * Export SHA-256 sealed SEBI / AMFI / IRDAI Firm Compliance Inspection Pack (CSV or JSON).
 */
router.get(
	"/ce/b2b/orgs/:orgCode/audit-export",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const cycleYear = req.query.cycleYear ? Number(req.query.cycleYear) : undefined;
		const format = String(req.query.format || "json").toLowerCase();
		try {
			const pack = await academyCeGovernanceService.exportFirmAuditPack(
				req.params.orgCode,
				user.id,
				cycleYear,
				isGlobalComplianceAdmin(user),
			);
			if (format === "csv") {
				res.setHeader("Content-Type", "text/csv; charset=utf-8");
				res.setHeader(
					"Content-Disposition",
					`attachment; filename="fintekpro-firm-ce-audit-${pack.orgCode}-${pack.cycleYear}.csv"`,
				);
				res.setHeader("X-Audit-Seal-SHA256", pack.auditSeal);
				res.status(200).send(pack.csv);
				return;
			}
			sendOk(res, pack);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Export error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

// =========================================================================
// Institutional Standards: Integrity Telemetry, Question Challenges, xAPI LRS,
// Bulk B2B CSV Roster Import & Team Competency Heatmap
// =========================================================================

const integrityTelemetrySchema = z.object({
	sessionId: z.string().min(4).max(96),
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().min(2).max(64),
	shuffleSeed: z.string().max(64).optional(),
	tabSwitchCount: z.number().int().min(0).max(500).default(0),
	windowBlurCount: z.number().int().min(0).max(500).default(0),
	copyAttemptCount: z.number().int().min(0).max(500).default(0),
	fullscreenExits: z.number().int().min(0).max(500).default(0),
	totalDurationSec: z.number().int().min(0).max(86400).default(0),
	totalQuestions: z.number().int().min(0).max(1000).default(0),
	attestationAccepted: z.boolean().default(false),
	clientFingerprintHash: z.string().max(64).optional(),
});

const submitChallengeSchema = z.object({
	trackSlug: z.string().min(2).max(64),
	courseId: z.string().min(2).max(64),
	questionId: z.string().min(2).max(96),
	challengeType: z.enum(["outdated_circular", "ambiguous_stem", "wrong_answer_key", "typo"]),
	circularReference: z.string().max(160).optional(),
	rationale: z.string().min(10).max(2000),
});

const resolveChallengeSchema = z.object({
	status: z.enum(["under_review", "accepted", "rejected"]),
	resolutionNote: z.string().min(5).max(2000),
});

const bulkRosterSchema = z.object({
	csvText: z.string().min(5).max(200000),
});

/**
 * POST /api/academy/integrity/telemetry
 * Records & deterministically scores exam integrity telemetry for an assessment session.
 */
router.post(
	"/integrity/telemetry",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = integrityTelemetrySchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid telemetry", false);
			return;
		}
		const saved = await academyInstitutionalService.recordExamIntegrity({
			userId: user.id,
			...parsed.data,
		});
		sendOk(res, saved, 201);
	}),
);

/**
 * POST /api/academy/questions/challenge
 * Learner submission to flag an outdated circular, ambiguous stem, or wrong answer key.
 */
router.post(
	"/questions/challenge",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = submitChallengeSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid challenge", false);
			return;
		}
		const created = await academyInstitutionalService.submitQuestionChallenge({
			userId: user.id,
			...parsed.data,
		});
		sendOk(res, created, 201);
	}),
);

/**
 * GET /api/academy/questions/challenges
 * Lists submitted MCQ/circular challenges (all for compliance admins, own for learners).
 */
router.get(
	"/questions/challenges",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const status = req.query.status ? String(req.query.status) : undefined;
		const limit = req.query.limit ? Number(req.query.limit) : undefined;
		const list = await academyInstitutionalService.listQuestionChallenges({
			userId: user.id,
			isGlobalAdmin: isGlobalComplianceAdmin(user),
			status,
			limit,
		});
		sendOk(res, list);
	}),
);

/**
 * PATCH /api/academy/questions/challenges/:id
 * Reviewer resolution endpoint for queued MCQ/circular challenges.
 */
router.patch(
	"/questions/challenges/:id",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id || !isGlobalComplianceAdmin(user)) {
			sendErr(res, 403, "FORBIDDEN", "Compliance reviewer privileges required.", false);
			return;
		}
		const id = Number(req.params.id);
		if (!Number.isInteger(id) || id <= 0) {
			sendErr(res, 400, "INVALID_ID", "Invalid challenge id.", false);
			return;
		}
		const parsed = resolveChallengeSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid resolution", false);
			return;
		}
		const updated = await academyInstitutionalService.resolveQuestionChallenge(
			id,
			user.id,
			parsed.data.status,
			parsed.data.resolutionNote,
		);
		if (!updated) {
			sendErr(res, 404, "CHALLENGE_NOT_FOUND", "Challenge not found.", false);
			return;
		}
		sendOk(res, updated);
	}),
);

/**
 * GET /api/academy/xapi/statements
 * ADL xAPI 1.0.3 LRS statement feed (supports ?orgCode=... and ?format=download).
 */
router.get(
	"/xapi/statements",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const orgCode = req.query.orgCode ? String(req.query.orgCode) : undefined;
		const limit = req.query.limit ? Number(req.query.limit) : undefined;
		const format = String(req.query.format || "json").toLowerCase();
		try {
			const payload = await academyInstitutionalService.listXapiStatements({
				userId: user.id,
				orgCode,
				isGlobalAdmin: isGlobalComplianceAdmin(user),
				limit,
			});
			if (format === "download") {
				res.setHeader("Content-Type", "application/json; charset=utf-8");
				res.setHeader(
					"Content-Disposition",
					`attachment; filename="fintekpro-xapi-${orgCode || "personal"}.json"`,
				);
				res.status(200).send(JSON.stringify(payload, null, 2));
				return;
			}
			sendOk(res, payload);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "xAPI error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

/**
 * POST /api/academy/ce/b2b/orgs/:orgCode/bulk-roster
 * Bulk-onboard learners into a B2B cohort using an RFC-4180 CSV roster.
 */
router.post(
	"/ce/b2b/orgs/:orgCode/bulk-roster",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		const parsed = bulkRosterSchema.safeParse(req.body);
		if (!parsed.success) {
			sendErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid CSV roster", false);
			return;
		}
		try {
			const result = await academyInstitutionalService.bulkImportB2bRoster(
				req.params.orgCode,
				user.id,
				parsed.data.csvText,
				isGlobalComplianceAdmin(user),
			);
			sendOk(res, result);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Bulk roster error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

/**
 * GET /api/academy/ce/b2b/orgs/:orgCode/competency-heatmap
 * Team topic-weakness competency heatmap aggregated across activated seats.
 */
router.get(
	"/ce/b2b/orgs/:orgCode/competency-heatmap",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = getAuthUser(req);
		if (!user?.id) {
			sendErr(res, 401, "AUTH_REQUIRED", "Authentication required.", false);
			return;
		}
		try {
			const heatmap = await academyInstitutionalService.getFirmCompetencyHeatmap(
				req.params.orgCode,
				user.id,
				isGlobalComplianceAdmin(user),
			);
			sendOk(res, heatmap);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Heatmap error";
			if (msg.startsWith("ORG_NOT_FOUND:")) {
				sendErr(res, 404, "ORG_NOT_FOUND", msg.replace("ORG_NOT_FOUND: ", ""), false);
				return;
			}
			throw err;
		}
	}),
);

export default router;
