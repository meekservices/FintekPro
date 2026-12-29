import crypto from "crypto";

export const UPRANK_COUPON_ENGINE_VERSION = "uprank-partner-coupon-v1.1.0";
export const UPRANK_PARTNER_MIN_AUM_INR = 50_000_000; // ₹5 Crore verified managed AUM
export const UPRANK_PARTNER_DISCOUNT_PCT = 40;
export const UPRANK_LAUNCH_FALLBACK_COUPON = "UPRANK20";
export const UPRANK_LAUNCH_FALLBACK_DISCOUNT_PCT = 20;
export const UPRANK_COUPON_TTL_DAYS = 90;
export const UPRANK_PUBLIC_ORIGIN = "https://uprank.fintekpro.com";

const SIGNED_PARTNER_COUPON_RE = /^UPR5CR-(\d{2})-(\d{8})-([A-Z0-9]{4})-([A-F0-9]{10})$/;

export interface PartnerUprankEligibility {
	eligible: boolean;
	reasonCode: "ELIGIBLE" | "PARTNER_ROLE_REQUIRED" | "INSUFFICIENT_AUM";
	verifiedAumInr: number;
	requiredAumInr: number;
	shortfallInr: number;
	progressPct: number;
	discountPct: number;
	uprankUrl: string;
	fallbackCouponCode: string;
	fallbackDiscountPct: number;
	fallbackRedeemUrl: string;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		verifiedAumInr: number;
		isPartnerRole: boolean;
		requiredAumInr: number;
		discountPct: number;
	};
	formula_applied: string;
	intermediate_steps: string[];
}

export interface MintedUprankCoupon {
	couponCode: string;
	discountPct: number;
	expiresOn: string;
	redeemUrl: string;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		verifiedAumInr: number;
		isPartnerRole: boolean;
		discountPct: number;
		ttlDays: number;
	};
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Evaluates whether a FintekPro partner qualifies for a ₹5 Cr+ AUM UpRank CE discount coupon.
 *
 * Purpose: Deterministic eligibility gate keeping UpRank outside FintekPro's regulated perimeter
 * while rewarding high-AUM partners via offline verifiable discount coupons.
 * Inputs: `{ verifiedAumInr, isPartnerRole }`.
 * Outputs: `PartnerUprankEligibility` with full GCR v1.0 explainability fields.
 * Edge cases: Negative or NaN AUM is clamped to 0; non-partner roles fail closed.
 */
export function evaluatePartnerUprankEligibility(params: {
	verifiedAumInr: number;
	isPartnerRole: boolean;
}): PartnerUprankEligibility {
	const safeAum = Number.isFinite(params.verifiedAumInr) && params.verifiedAumInr > 0
		? Math.round(params.verifiedAumInr * 100) / 100
		: 0;
	const shortfallInr = Math.max(0, Math.round((UPRANK_PARTNER_MIN_AUM_INR - safeAum) * 100) / 100);
	const progressPct = Math.min(
		100,
		Math.round((safeAum / UPRANK_PARTNER_MIN_AUM_INR) * 10000) / 100,
	);

	let reasonCode: PartnerUprankEligibility["reasonCode"] = "ELIGIBLE";
	if (!params.isPartnerRole) {
		reasonCode = "PARTNER_ROLE_REQUIRED";
	} else if (safeAum < UPRANK_PARTNER_MIN_AUM_INR) {
		reasonCode = "INSUFFICIENT_AUM";
	}

	return {
		eligible: reasonCode === "ELIGIBLE",
		reasonCode,
		verifiedAumInr: safeAum,
		requiredAumInr: UPRANK_PARTNER_MIN_AUM_INR,
		shortfallInr,
		progressPct,
		discountPct: UPRANK_PARTNER_DISCOUNT_PCT,
		uprankUrl: UPRANK_PUBLIC_ORIGIN,
		fallbackCouponCode: UPRANK_LAUNCH_FALLBACK_COUPON,
		fallbackDiscountPct: UPRANK_LAUNCH_FALLBACK_DISCOUNT_PCT,
		fallbackRedeemUrl: `${UPRANK_PUBLIC_ORIGIN}/?coupon=${UPRANK_LAUNCH_FALLBACK_COUPON}`,
		engine_version: UPRANK_COUPON_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: {
			verifiedAumInr: safeAum,
			isPartnerRole: params.isPartnerRole,
			requiredAumInr: UPRANK_PARTNER_MIN_AUM_INR,
			discountPct: UPRANK_PARTNER_DISCOUNT_PCT,
		},
		formula_applied: "eligible = isPartnerRole && (verifiedAumInr >= 50000000); shortfallInr = max(0, 50000000 - verifiedAumInr)",
		intermediate_steps: [
			`Partner role check: ${params.isPartnerRole ? "PASS" : "FAIL"}`,
			`Verified managed AUM: ₹${(safeAum / 10_000_000).toFixed(2)} Cr vs threshold ₹5.00 Cr`,
			`Progress: ${progressPct.toFixed(2)}% | Shortfall: ₹${(shortfallInr / 10_000_000).toFixed(2)} Cr`,
			`Decision: ${reasonCode}`,
		],
	};
}

function formatYyyymmddUtc(timestampMs: number): string {
	const d = new Date(timestampMs);
	const y = d.getUTCFullYear();
	const m = String(d.getUTCMonth() + 1).padStart(2, "0");
	const day = String(d.getUTCDate()).padStart(2, "0");
	return `${y}${m}${day}`;
}

function generateNonce4(): string {
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const bytes = crypto.randomBytes(4);
	let out = "";
	for (let i = 0; i < 4; i++) {
		out += chars[bytes[i] % chars.length];
	}
	return out;
}

/**
 * Mints a zero-PII HMAC-SHA256 signed coupon verifiable offline by UpRank.
 *
 * Purpose: Let eligible partners (≥₹5 Cr AUM) redeem a discount on uprank.fintekpro.com
 * without SSO, shared user sessions, or cross-service DB/API calls.
 * Inputs: `{ verifiedAumInr, isPartnerRole, secret, issuedAtMs?, nonce?, discountPct?, ttlDays? }`.
 * Outputs: `MintedUprankCoupon` containing code `UPR5CR-<DD>-<YYYYMMDD>-<NONCE4>-<SIG10>`.
 * Edge cases: Throws typed errors (`PARTNER_ROLE_REQUIRED`, `INSUFFICIENT_AUM_FOR_COUPON`, `COUPON_SIGNING_UNCONFIGURED`, `INVALID_DISCOUNT_RANGE`).
 */
export function mintUprankPartnerCoupon(params: {
	verifiedAumInr: number;
	isPartnerRole: boolean;
	secret: string;
	issuedAtMs?: number;
	nonce?: string;
	discountPct?: number;
	ttlDays?: number;
}): MintedUprankCoupon {
	const eligibility = evaluatePartnerUprankEligibility({
		verifiedAumInr: params.verifiedAumInr,
		isPartnerRole: params.isPartnerRole,
	});
	if (!eligibility.eligible) {
		throw new Error(
			eligibility.reasonCode === "PARTNER_ROLE_REQUIRED"
				? "PARTNER_ROLE_REQUIRED"
				: "INSUFFICIENT_AUM_FOR_COUPON",
		);
	}
	const cleanSecret = params.secret.trim();
	if (!cleanSecret) {
		throw new Error("COUPON_SIGNING_UNCONFIGURED");
	}
	const discountPct = Math.floor(params.discountPct ?? UPRANK_PARTNER_DISCOUNT_PCT);
	if (discountPct < 5 || discountPct > 60) {
		throw new Error("INVALID_DISCOUNT_RANGE");
	}
	const ttlDays = Math.max(1, Math.min(365, Math.floor(params.ttlDays ?? UPRANK_COUPON_TTL_DAYS)));
	const issuedAtMs = params.issuedAtMs ?? Date.now();
	const expiresAtMs = issuedAtMs + ttlDays * 24 * 60 * 60 * 1000;
	const expYyyymmdd = formatYyyymmddUtc(expiresAtMs);
	const expiresOn = `${expYyyymmdd.slice(0, 4)}-${expYyyymmdd.slice(4, 6)}-${expYyyymmdd.slice(6, 8)}`;
	const discountStr = String(discountPct).padStart(2, "0");
	const nonce = (params.nonce ?? generateNonce4()).toUpperCase().replace(/[^A-Z0-9]/g, "X").slice(0, 4).padEnd(4, "X");
	const payload = `UPR5CR-${discountStr}-${expYyyymmdd}-${nonce}`;
	const sigHex = crypto
		.createHmac("sha256", cleanSecret)
		.update(payload)
		.digest("hex")
		.slice(0, 10)
		.toUpperCase();
	const couponCode = `${payload}-${sigHex}`;

	return {
		couponCode,
		discountPct,
		expiresOn,
		redeemUrl: `${UPRANK_PUBLIC_ORIGIN}/?coupon=${encodeURIComponent(couponCode)}`,
		engine_version: UPRANK_COUPON_ENGINE_VERSION,
		calculation_timestamp: new Date(issuedAtMs).toISOString(),
		inputs_used: {
			verifiedAumInr: eligibility.verifiedAumInr,
			isPartnerRole: params.isPartnerRole,
			discountPct,
			ttlDays,
		},
		formula_applied: "payload = `UPR5CR-${discount2}-${expYYYYMMDD}-${nonce4}`; sig10 = HMAC_SHA256(secret, payload).hex[:10].upper()",
		intermediate_steps: [
			...eligibility.intermediate_steps,
			`Issued discount: ${discountPct}% OFF valid through ${expiresOn} (${ttlDays} days)`,
			"Signed zero-PII token generated (no user ID, PAN, or email embedded)",
		],
	};
}

/**
 * Verifies a signed `UPR5CR-...` coupon code deterministically (mirrors UpRank's offline verifier).
 *
 * Purpose: Support unit/contract parity testing between FintekPro issuer and UpRank verifier.
 * Inputs: `code`, `secret`, optional `nowMs`.
 * Outputs: `{ valid, discountPct?, expiresOn?, reason? }`.
 * Edge cases: Constant-time HMAC comparison; rejects expired, malformed, or tampered codes.
 */
export function verifyUprankPartnerCoupon(
	code: string,
	secret: string,
	nowMs = Date.now(),
): { valid: boolean; discountPct?: number; expiresOn?: string; reason?: string } {
	const clean = code.trim().toUpperCase();
	const match = SIGNED_PARTNER_COUPON_RE.exec(clean);
	if (!match) return { valid: false, reason: "INVALID_COUPON_FORMAT" };
	const cleanSecret = secret.trim();
	if (!cleanSecret) return { valid: false, reason: "COUPON_SIGNING_UNCONFIGURED" };

	const [, discountStr, expYyyymmdd, nonce, sigHex] = match;
	const discountPct = Number(discountStr);
	if (!Number.isInteger(discountPct) || discountPct < 5 || discountPct > 60) {
		return { valid: false, reason: "INVALID_DISCOUNT_RANGE" };
	}
	const year = expYyyymmdd.slice(0, 4);
	const month = expYyyymmdd.slice(4, 6);
	const day = expYyyymmdd.slice(6, 8);
	const expiresMs = Date.parse(`${year}-${month}-${day}T23:59:59.999Z`);
	if (!Number.isFinite(expiresMs) || expiresMs < nowMs) {
		return { valid: false, reason: "COUPON_EXPIRED" };
	}
	const payload = `UPR5CR-${discountStr}-${expYyyymmdd}-${nonce}`;
	const expectedSig = crypto
		.createHmac("sha256", cleanSecret)
		.update(payload)
		.digest("hex")
		.slice(0, 10)
		.toUpperCase();
	const a = Buffer.from(sigHex, "utf8");
	const b = Buffer.from(expectedSig, "utf8");
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
		return { valid: false, reason: "INVALID_COUPON_SIGNATURE" };
	}
	return {
		valid: true,
		discountPct,
		expiresOn: `${year}-${month}-${day}`,
	};
}
