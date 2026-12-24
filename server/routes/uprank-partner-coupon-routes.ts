import { Router, type Request, type Response } from "express";
import { requireAuth } from "../middleware/auth";
import { UPRANK_COUPON_ENGINE_VERSION } from "../core/uprank-partner-coupon-engine";
import {
	checkPartnerUprankEligibility,
	issuePartnerUprankCoupon,
} from "../services/uprank-partner-coupon-service";

const router = Router();

function getSessionUser(req: Request): { id: string; role?: string | null; roles?: string[] | null } | null {
	const u = (req as Request & { user?: { id?: string; role?: string | null; roles?: string[] | null } }).user;
	if (!u?.id) return null;
	return { id: u.id, role: u.role, roles: u.roles };
}

/**
 * GET /api/partner/uprank-coupon/eligibility
 * Checks authenticated partner's verified managed AUM against the ₹5 Cr UpRank CE discount gate.
 */
router.get("/eligibility", requireAuth, async (req: Request, res: Response) => {
	const user = getSessionUser(req);
	if (!user) {
		res.status(401).json({
			error_code: "UNAUTHENTICATED",
			message: "Authentication required.",
			retryable: false,
		});
		return;
	}
	try {
		const data = await checkPartnerUprankEligibility(user);
		res.json({
			success: true,
			data,
			meta: { timestamp: new Date().toISOString(), version: UPRANK_COUPON_ENGINE_VERSION },
		});
	} catch {
		res.status(500).json({
			error_code: "ELIGIBILITY_CHECK_FAILED",
			message: "Could not evaluate UpRank partner coupon eligibility.",
			retryable: true,
		});
	}
});

/**
 * POST /api/partner/uprank-coupon/issue
 * Issues a zero-PII signed coupon code (`UPR5CR-...`) for partners with ≥₹5 Cr verified AUM.
 */
router.post("/issue", requireAuth, async (req: Request, res: Response) => {
	const user = getSessionUser(req);
	if (!user) {
		res.status(401).json({
			error_code: "UNAUTHENTICATED",
			message: "Authentication required.",
			retryable: false,
		});
		return;
	}
	const idempotencyKey =
		(typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined) ??
		(typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : undefined);

	try {
		const data = await issuePartnerUprankCoupon(user, idempotencyKey);
		res.status(200).json({
			success: true,
			data,
			meta: { timestamp: new Date().toISOString(), version: UPRANK_COUPON_ENGINE_VERSION },
		});
	} catch (err) {
		const code = err instanceof Error ? err.message : "COUPON_ISSUE_FAILED";
		if (code === "PARTNER_ROLE_REQUIRED") {
			res.status(403).json({
				error_code: "PARTNER_ROLE_REQUIRED",
				message: "Only active FintekPro Partners may generate UpRank CE discount coupons.",
				retryable: false,
			});
			return;
		}
		if (code === "INSUFFICIENT_AUM_FOR_COUPON") {
			const eligibility = await checkPartnerUprankEligibility(user);
			res.status(403).json({
				error_code: "INSUFFICIENT_AUM_FOR_COUPON",
				message: `Verified AUM must be at least ₹5.00 Cr to unlock this coupon (shortfall: ₹${(eligibility.shortfallInr / 10_000_000).toFixed(2)} Cr).`,
				retryable: false,
				data: eligibility,
			});
			return;
		}
		if (code === "COUPON_SIGNING_UNCONFIGURED") {
			res.status(503).json({
				error_code: "COUPON_SIGNING_UNCONFIGURED",
				message: "UpRank coupon signing key is not configured in this environment.",
				retryable: true,
			});
			return;
		}
		res.status(500).json({
			error_code: "COUPON_ISSUE_FAILED",
			message: "Could not issue UpRank partner coupon.",
			retryable: true,
		});
	}
});

export default router;
