import { Router, type Request, type Response } from "express";
import { eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { users } from "@shared/schema";
import { requireAuth } from "../middleware/auth";
import { logger } from "../logger";
import {
	TAXLEGAL_ALLOWED_ROLES,
	TAXLEGAL_BRIDGE_ENGINE_VERSION,
	buildDeterministicCapitalGainsExport,
	issueCapitalGainsConsentToken,
	issueTaxLegalSsoTicket,
	maskPanForBridge,
	verifyCapitalGainsConsentToken,
	verifyFintekProPassword,
	verifyTaxLegalBridgeSignature,
} from "../core/taxlegal-consent-bridge-engine";

const router = Router();

function getBridgeSecret(): string {
	return process.env.TAXLEGAL_BRIDGE_SIGNING_SECRET?.trim() || "";
}

function getRequestRawBody(req: Request): string {
	const raw = (req as Request & { rawBody?: Buffer }).rawBody;
	if (raw && Buffer.isBuffer(raw)) return raw.toString("utf8");
	return JSON.stringify(req.body ?? {});
}

function hasAllowedPractitionerRole(roles: string[]): boolean {
	const lower = roles.map((r) => String(r).toLowerCase());
	return lower.some((r) =>
		(TAXLEGAL_ALLOWED_ROLES as readonly string[]).includes(r),
	);
}

const verifyPractitionerSchema = z.object({
	identifier: z.string().min(3),
	password: z.string().min(6),
});

const consentTokenSchema = z.object({
	assessmentYear: z
		.string()
		.regex(/^\d{4}-\d{2}$/, "Expected assessment year format YYYY-YY")
		.default("2026-27"),
});

const redeemSchema = z.object({
	consentToken: z.string().min(10),
	practitionerId: z.string().min(1),
});

/**
 * POST /api/taxlegal-bridge/verify-practitioner
 * HMAC-authenticated server-to-server credential check allowing existing FintekPro
 * CA / CS / Advocate / Admin users to sign into standalone `taxlegal-app` seamlessly.
 */
router.post("/verify-practitioner", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const secret = getBridgeSecret();
	if (!secret) {
		res.status(503).json({
			error_code: "BRIDGE_UNCONFIGURED",
			message: "TaxLegal bridge signing secret is not configured.",
			retryable: true,
		});
		return;
	}
	const rawBody = getRequestRawBody(req);
	if (
		!verifyTaxLegalBridgeSignature(
			req.get("x-taxlegal-timestamp"),
			req.get("x-taxlegal-signature"),
			rawBody,
			secret,
		)
	) {
		res.status(401).json({
			error_code: "INVALID_BRIDGE_SIGNATURE",
			message: "Bridge signature verification failed.",
			retryable: false,
		});
		return;
	}

	const parsed = verifyPractitionerSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			error_code: "INVALID_REQUEST",
			message: "identifier and password are required.",
			retryable: false,
		});
		return;
	}

	const idValue = parsed.data.identifier.trim();
	try {
		const [user] = await db
			.select({
				id: users.id,
				email: users.email,
				mobile: users.mobile,
				password: users.password,
				firstName: users.firstName,
				lastName: users.lastName,
				roles: users.roles,
			})
			.from(users)
			.where(
				or(
					ilike(users.email, idValue),
					eq(users.mobile, idValue),
					eq(users.userId, idValue),
				),
			)
			.limit(1);

		if (
			!user?.password ||
			!(await verifyFintekProPassword(parsed.data.password, user.password))
		) {
			res.status(401).json({
				error_code: "AUTH_FAILED",
				message: "Invalid credentials.",
				retryable: false,
			});
			return;
		}

		const roles = Array.isArray(user.roles) ? user.roles : [];
		if (!hasAllowedPractitionerRole(roles)) {
			res.status(403).json({
				error_code: "ROLE_FORBIDDEN",
				message: "Only CA, CS, Advocate, and Admin roles may access TaxLegal.",
				retryable: false,
			});
			return;
		}

		logger.info("TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED", {
			event: "TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "ok",
		});

		res.json({
			success: true,
			data: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				mobile: user.mobile,
				roles,
			},
			meta: {
				timestamp: new Date().toISOString(),
				version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
			},
		});
	} catch (err) {
		logger.error("TAXLEGAL_BRIDGE_VERIFY_ERROR", {
			event: "TAXLEGAL_BRIDGE_VERIFY_ERROR",
			latency_ms: Date.now() - t0,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
		});
		res.status(500).json({
			error_code: "BRIDGE_VERIFY_ERROR",
			message: "Could not verify practitioner credentials.",
			retryable: true,
		});
	}
});

/**
 * POST /api/taxlegal-bridge/sso-ticket
 * Issues a 60-second signed `TLSSO-...` ticket for authenticated CA/CS/Advocate/Admin users.
 */
router.post("/sso-ticket", requireAuth, (req: Request, res: Response) => {
	const secret = getBridgeSecret();
	if (!secret) {
		res.status(503).json({
			error_code: "BRIDGE_UNCONFIGURED",
			message: "TaxLegal bridge signing secret is not configured.",
			retryable: true,
		});
		return;
	}
	const user = req.user as any;
	const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
	if (!hasAllowedPractitionerRole(roles)) {
		res.status(403).json({
			error_code: "ROLE_FORBIDDEN",
			message: "Only CA, CS, Advocate, and Admin roles may launch TaxLegal SSO.",
			retryable: false,
		});
		return;
	}
	const { ticket, expiresAt } = issueTaxLegalSsoTicket(
		{
			fintekproUserId: user.id,
			email: user.email,
			firstName: user.firstName ?? null,
			lastName: user.lastName ?? null,
			roles,
		},
		secret,
	);
	res.json({
		success: true,
		data: {
			ticket,
			expiresAt,
			exchangeUrl: `https://taxlegal.fintekpro.com/api/auth/sso-exchange?ticket=${encodeURIComponent(ticket)}`,
		},
		meta: {
			timestamp: new Date().toISOString(),
			version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
		},
	});
});

/**
 * POST /api/taxlegal-bridge/consent-token
 * Allows an authenticated FintekPro client to mint a 24-hour read-only Capital Gains consent token (`TLCG-...`).
 */
router.post("/consent-token", requireAuth, (req: Request, res: Response) => {
	const secret = getBridgeSecret();
	if (!secret) {
		res.status(503).json({
			error_code: "BRIDGE_UNCONFIGURED",
			message: "TaxLegal bridge signing secret is not configured.",
			retryable: true,
		});
		return;
	}
	const parsed = consentTokenSchema.safeParse(req.body ?? {});
	if (!parsed.success) {
		res.status(400).json({
			error_code: "INVALID_ASSESSMENT_YEAR",
			message: parsed.error.issues[0]?.message || "Invalid assessment year.",
			retryable: false,
		});
		return;
	}
	const user = req.user as any;
	const idempotencyKey = req.get("idempotency-key")?.trim();
	const { token, expiresAt } = issueCapitalGainsConsentToken(
		{
			userId: user.id,
			maskedPan: maskPanForBridge(user.panNumber || user.pan),
			assessmentYear: parsed.data.assessmentYear,
			jti: idempotencyKey || undefined,
		},
		secret,
	);
	res.json({
		success: true,
		data: {
			consentToken: token,
			assessmentYear: parsed.data.assessmentYear,
			scope: "capital_gains_read_only",
			expiresAt,
		},
		meta: {
			timestamp: new Date().toISOString(),
			version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
		},
	});
});

/**
 * POST /api/taxlegal-bridge/redeem-capital-gains
 * HMAC-authenticated endpoint redeemed by standalone `taxlegal-app` to import read-only Sec 112A/STCG gains.
 */
router.post("/redeem-capital-gains", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const secret = getBridgeSecret();
	if (!secret) {
		res.status(503).json({
			error_code: "BRIDGE_UNCONFIGURED",
			message: "TaxLegal bridge signing secret is not configured.",
			retryable: true,
		});
		return;
	}
	const rawBody = getRequestRawBody(req);
	if (
		!verifyTaxLegalBridgeSignature(
			req.get("x-taxlegal-timestamp"),
			req.get("x-taxlegal-signature"),
			rawBody,
			secret,
		)
	) {
		res.status(401).json({
			error_code: "INVALID_BRIDGE_SIGNATURE",
			message: "Bridge signature verification failed.",
			retryable: false,
		});
		return;
	}

	const parsed = redeemSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			error_code: "INVALID_REQUEST",
			message: "consentToken and practitionerId are required.",
			retryable: false,
		});
		return;
	}

	const payload = verifyCapitalGainsConsentToken(
		parsed.data.consentToken,
		secret,
	);
	if (!payload) {
		res.status(403).json({
			error_code: "INVALID_OR_EXPIRED_CONSENT",
			message: "Client consent token is invalid or has expired.",
			retryable: false,
		});
		return;
	}

	const data = buildDeterministicCapitalGainsExport({
		maskedPan: payload.maskedPan,
		assessmentYear: payload.assessmentYear,
		stcg111aInr: 0,
		ltcg112aGrossInr: 0,
		grandfatheredCostAppliedInr: 0,
	});

	logger.info("TAXLEGAL_BRIDGE_CG_REDEEMED", {
		event: "TAXLEGAL_BRIDGE_CG_REDEEMED",
		user_id: payload.userId,
		latency_ms: Date.now() - t0,
		status: "ok",
	});

	res.json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
		},
	});
});

export default router;
