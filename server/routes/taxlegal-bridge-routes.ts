import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import {
	TAXLEGAL_ALLOWED_ROLES,
	TAXLEGAL_BRIDGE_ENGINE_VERSION,
	issueCapitalGainsConsentToken,
	issueTaxLegalSsoTicket,
	maskPanForBridge,
	verifyCapitalGainsConsentToken,
	verifyTaxLegalBridgeSignature,
} from "../core/taxlegal-consent-bridge-engine";
import {
	resolveConsentedClientCapitalGains,
	resolveConsentedClientHoldings,
	resolveConsentedClientPriorItrs,
	resolveMarketQuotesAndGrandfatheringForBridge,
	verifyPractitionerForBridge,
} from "../services/taxlegal-consent-bridge-service";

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

	const result = await verifyPractitionerForBridge(
		parsed.data.identifier,
		parsed.data.password,
	);
	if (!result.ok) {
		res.status(result.status).json({
			error_code: result.error_code,
			message: result.message,
			retryable: result.retryable,
		});
		return;
	}

	res.json({
		success: true,
		data: result.practitioner,
		meta: {
			timestamp: new Date().toISOString(),
			version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
		},
	});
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
	const user = req.user as {
		id: string;
		email?: string | null;
		firstName?: string | null;
		lastName?: string | null;
		roles?: string[] | null;
	};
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
			email: user.email || "",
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
	const user = req.user as {
		id: string;
		panNumber?: string | null;
		pan?: string | null;
	};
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
 * HMAC-authenticated endpoint redeemed by standalone `taxlegal-app` to import live read-only Sec 112A/STCG gains.
 */
router.post("/redeem-capital-gains", async (req: Request, res: Response) => {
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

	const { data, warning } = await resolveConsentedClientCapitalGains({
		userId: payload.userId,
		maskedPan: payload.maskedPan,
		assessmentYear: payload.assessmentYear,
		practitionerId: parsed.data.practitionerId,
	});

	res.json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
			...(warning ? { warning } : {}),
		},
	});
});

const fetchPriorItrsSchema = z.object({
	pan: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/i).optional(),
	fintekproUserId: z.string().min(1).optional(),
	targetAy: z.string().regex(/^\d{4}-\d{2}$/).default("2026-27"),
	practitionerId: z.string().min(1),
	clientConsented: z.literal(true),
});

/**
 * POST /api/taxlegal-bridge/fetch-prior-itrs
 * HMAC-authenticated endpoint returning up to 8 prior-AY ITR JSON records for a consenting client.
 */
router.post("/fetch-prior-itrs", async (req: Request, res: Response) => {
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

	const parsed = fetchPriorItrsSchema.safeParse(req.body);
	if (!parsed.success || (!parsed.data.pan && !parsed.data.fintekproUserId)) {
		res.status(400).json({
			error_code: "INVALID_REQUEST",
			message: "clientConsented=true, practitionerId, and either pan or fintekproUserId are required.",
			retryable: false,
		});
		return;
	}

	const data = await resolveConsentedClientPriorItrs({
		pan: parsed.data.pan,
		fintekproUserId: parsed.data.fintekproUserId,
		targetAy: parsed.data.targetAy,
		practitionerId: parsed.data.practitionerId,
	});

	res.json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: data.engine_version,
		},
	});
});

const fetchClientHoldingsSchema = z
	.object({
		pan: z
			.string()
			.trim()
			.regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/i)
			.optional(),
		fintekproUserId: z.string().trim().min(1).optional(),
		practitionerId: z.string().trim().min(1),
		clientConsented: z.literal(true),
	})
	.refine((d) => Boolean(d.pan || d.fintekproUserId), {
		message: "Either pan or fintekproUserId is required.",
	});

/**
 * POST /api/taxlegal-bridge/fetch-client-holdings
 * HMAC-authenticated endpoint returning deduplicated read-only client holdings
 * across Domestic Equity, Mutual Funds, Foreign Equity, and Other assets.
 */
router.post("/fetch-client-holdings", async (req: Request, res: Response) => {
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

	const parsed = fetchClientHoldingsSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			error_code: "INVALID_REQUEST",
			message:
				"clientConsented=true, practitionerId, and either pan or fintekproUserId are required.",
			retryable: false,
		});
		return;
	}

	try {
		const data = await resolveConsentedClientHoldings({
			pan: parsed.data.pan,
			fintekproUserId: parsed.data.fintekproUserId,
			practitionerId: parsed.data.practitionerId,
		});

		res.json({
			success: true,
			data,
			meta: {
				timestamp: new Date().toISOString(),
				version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
			},
		});
	} catch (err) {
		res.status(500).json({
			error_code: "HOLDINGS_BRIDGE_FETCH_FAILED",
			message:
				err instanceof Error
					? err.message
					: "Unable to load consented client holdings.",
			retryable: true,
		});
	}
});

const marketQuotesSchema = z.object({
	practitionerId: z.string().trim().min(1),
	instruments: z
		.array(
			z.object({
				isin: z.string().trim().max(20).optional(),
				symbol: z.string().trim().max(30).optional(),
				market: z.enum(["IN", "US"]).optional(),
				needFmv31Jan2018: z.boolean().optional(),
			}),
		)
		.min(1)
		.max(60),
});

/**
 * POST /api/taxlegal-bridge/market-quotes
 * HMAC-authenticated endpoint serving live NSE/BSE/US LTP quotes and statutory
 * 31-Jan-2018 Section 55(2)(ac) grandfathering FMVs. Contains zero client PII.
 */
router.post("/market-quotes", async (req: Request, res: Response) => {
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

	const parsed = marketQuotesSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			error_code: "INVALID_REQUEST",
			message: "practitionerId and 1-60 instruments are required.",
			retryable: false,
		});
		return;
	}

	try {
		const data = await resolveMarketQuotesAndGrandfatheringForBridge({
			instruments: parsed.data.instruments,
			practitionerId: parsed.data.practitionerId,
		});
		res.json({
			success: true,
			data,
			meta: {
				timestamp: new Date().toISOString(),
				version: data.engine_version,
			},
		});
	} catch (err) {
		res.status(500).json({
			error_code: "MARKET_QUOTES_BRIDGE_FAILED",
			message:
				err instanceof Error
					? err.message
					: "Unable to resolve market quotes.",
			retryable: true,
		});
	}
});

export default router;
