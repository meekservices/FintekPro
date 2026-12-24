import crypto from "crypto";
import { promisify } from "util";
import bcrypt from "bcryptjs";

const scryptAsync = promisify(crypto.scrypt);

export const TAXLEGAL_BRIDGE_ENGINE_VERSION = "taxlegal-consent-bridge-v1.0.0";
export const TAXLEGAL_ALLOWED_ROLES = [
	"ca",
	"chartered_accountant",
	"cs",
	"company_secretary",
	"advocate",
	"admin",
	"superadmin",
	"super_admin",
] as const;

export interface SsoTicketPayload {
	fintekproUserId: string;
	email: string;
	firstName?: string | null;
	lastName?: string | null;
	roles: string[];
	exp: number;
}

export interface CapitalGainsConsentPayload {
	userId: string;
	maskedPan: string;
	assessmentYear: string;
	scope: "capital_gains_read_only";
	exp: number;
	jti: string;
}

/**
 * Purpose: Compute HMAC-SHA256 digest over `<timestamp>.<rawBody>` for server-to-server bridge calls.
 * Inputs: timestamp (unix seconds string), rawBody (JSON string), secret (shared HMAC key).
 * Outputs: Lowercase hex HMAC-SHA256 digest.
 * Edge cases: Deterministic pure function; throws if secret is empty.
 */
export function signTaxLegalBridgePayload(
	timestamp: string,
	rawBody: string,
	secret: string,
): string {
	if (!secret) throw new Error("TAXLEGAL_BRIDGE_SIGNING_SECRET_MISSING");
	return crypto
		.createHmac("sha256", secret)
		.update(`${timestamp}.${rawBody}`)
		.digest("hex");
}

/**
 * Purpose: Verify incoming TaxLegal bridge HMAC signature with constant-time comparison and ±300s replay guard.
 * Inputs: timestamp header, signature header, rawBody string, secret.
 * Outputs: Boolean indicating signature authenticity and freshness.
 * Edge cases: Fails closed (`false`) if missing secret/headers or outside 300s clock skew window.
 */
export function verifyTaxLegalBridgeSignature(
	timestamp: string | undefined,
	signature: string | undefined,
	rawBody: string,
	secret: string,
): boolean {
	if (!secret || !timestamp || !signature) return false;
	const tsNum = Number(timestamp);
	if (!Number.isFinite(tsNum)) return false;
	if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) return false;

	const expected = signTaxLegalBridgePayload(timestamp, rawBody, secret);
	const a = Buffer.from(expected, "utf8");
	const b = Buffer.from(signature.trim(), "utf8");
	if (a.length !== b.length) return false;
	return crypto.timingSafeEqual(a, b);
}

/**
 * Purpose: Mint a 60-second HMAC-signed SSO ticket (`TLSSO-<payload>.<sig>`) for standalone TaxLegal login.
 * Inputs: Practitioner identity fields and shared HMAC secret.
 * Outputs: Signed ticket string with expiry timestamp.
 * Edge cases: Throws if secret is empty.
 */
export function issueTaxLegalSsoTicket(
	input: Omit<SsoTicketPayload, "exp">,
	secret: string,
	ttlMs = 60_000,
): { ticket: string; expiresAt: string } {
	if (!secret) throw new Error("TAXLEGAL_BRIDGE_SIGNING_SECRET_MISSING");
	const exp = Date.now() + ttlMs;
	const payloadB64 = Buffer.from(
		JSON.stringify({ ...input, exp }),
	).toString("base64url");
	const sig = crypto
		.createHmac("sha256", secret)
		.update(`TLSSO.${payloadB64}`)
		.digest("base64url");
	return {
		ticket: `TLSSO-${payloadB64}.${sig}`,
		expiresAt: new Date(exp).toISOString(),
	};
}

/**
 * Purpose: Mint a 24-hour client-consented read-only Capital Gains token (`TLCG-<payload>.<sig>`).
 * Inputs: userId, maskedPan, assessmentYear, secret, optional idempotency jti & ttlMs.
 * Outputs: Signed consent token string and expiry ISO timestamp.
 * Edge cases: Throws if secret is empty; never embeds raw PAN or PII.
 */
export function issueCapitalGainsConsentToken(
	input: {
		userId: string;
		maskedPan: string;
		assessmentYear: string;
		jti?: string;
	},
	secret: string,
	ttlMs = 24 * 60 * 60 * 1000,
): { token: string; expiresAt: string } {
	if (!secret) throw new Error("TAXLEGAL_BRIDGE_SIGNING_SECRET_MISSING");
	const exp = Date.now() + ttlMs;
	const payload: CapitalGainsConsentPayload = {
		userId: input.userId,
		maskedPan: input.maskedPan,
		assessmentYear: input.assessmentYear,
		scope: "capital_gains_read_only",
		exp,
		jti: input.jti || crypto.randomUUID(),
	};
	const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
	const sig = crypto
		.createHmac("sha256", secret)
		.update(`TLCG.${payloadB64}`)
		.digest("base64url");
	return {
		token: `TLCG-${payloadB64}.${sig}`,
		expiresAt: new Date(exp).toISOString(),
	};
}

/**
 * Purpose: Verify and decode a `TLCG-<payload>.<sig>` client consent token.
 * Inputs: token string, secret.
 * Outputs: Verified `CapitalGainsConsentPayload` or `null` if invalid/expired.
 * Edge cases: Constant-time HMAC verification; rejects wrong scope or expired tokens.
 */
export function verifyCapitalGainsConsentToken(
	token: string,
	secret: string,
): CapitalGainsConsentPayload | null {
	if (!secret || !token || !token.startsWith("TLCG-")) return null;
	const body = token.slice("TLCG-".length);
	const dotIdx = body.lastIndexOf(".");
	if (dotIdx <= 0) return null;
	const payloadB64 = body.slice(0, dotIdx);
	const sig = body.slice(dotIdx + 1);
	const expected = crypto
		.createHmac("sha256", secret)
		.update(`TLCG.${payloadB64}`)
		.digest("base64url");
	const a = Buffer.from(expected, "utf8");
	const b = Buffer.from(sig, "utf8");
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

	try {
		const parsed = JSON.parse(
			Buffer.from(payloadB64, "base64url").toString("utf8"),
		) as CapitalGainsConsentPayload;
		if (
			!parsed.userId ||
			parsed.scope !== "capital_gains_read_only" ||
			Date.now() > Number(parsed.exp)
		) {
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
}

/**
 * Purpose: Verify supplied password against FintekPro's scrypt (`<hex>.<salt>`) or bcrypt hash.
 * Inputs: supplied plaintext password, stored hash.
 * Outputs: Promise<boolean>.
 * Edge cases: Returns `false` safely on malformed stored hash.
 */
export async function verifyFintekProPassword(
	supplied: string,
	stored: string,
): Promise<boolean> {
	if (!supplied || !stored) return false;
	try {
		if (stored.startsWith("$2")) {
			return await bcrypt.compare(supplied, stored);
		}
		const [hashed, salt] = stored.split(".");
		if (!hashed || !salt) return false;
		const hashedBuf = Buffer.from(hashed, "hex");
		const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
		if (hashedBuf.length !== suppliedBuf.length) return false;
		return crypto.timingSafeEqual(hashedBuf, suppliedBuf);
	} catch {
		return false;
	}
}

/**
 * Purpose: Build deterministic Sec 112A / STCG 111A export payload with GCR v1.0 explainability.
 * Inputs: maskedPan, assessmentYear, raw realized gains inputs.
 * Outputs: Explainable deterministic Capital Gains schedule.
 * Edge cases: Exemption capped at ₹1,25,000 per Finance (No. 2) Act 2024 for AY 2025-26+.
 */
export function buildDeterministicCapitalGainsExport(input: {
	maskedPan: string;
	assessmentYear: string;
	stcg111aInr: number;
	ltcg112aGrossInr: number;
	grandfatheredCostAppliedInr: number;
}) {
	const exemptionLimit = 125_000;
	const stcg = Math.max(0, Number(input.stcg111aInr) || 0);
	const ltcgGross = Math.max(0, Number(input.ltcg112aGrossInr) || 0);
	const ltcgExempt = Math.min(ltcgGross, exemptionLimit);
	const ltcgTaxable = Math.max(0, ltcgGross - ltcgExempt);
	const gfCost = Math.max(0, Number(input.grandfatheredCostAppliedInr) || 0);

	return {
		assessment_year: input.assessmentYear,
		client_masked_pan: input.maskedPan,
		stcg_111a_inr: stcg,
		ltcg_112a_inr: ltcgTaxable,
		ltcg_112a_exempt_inr: ltcgExempt,
		grandfathered_cost_applied_inr: gfCost,
		engine_version: TAXLEGAL_BRIDGE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: {
			stcg_111a_inr: stcg,
			ltcg_112a_gross_inr: ltcgGross,
			grandfathered_cost_applied_inr: gfCost,
			sec_112a_exemption_cap_inr: exemptionLimit,
		},
		formula_applied:
			"Taxable_LTCG_112A = max(0, Gross_LTCG_112A - min(Gross_LTCG_112A, 125000))",
		intermediate_steps: [
			`STCG u/s 111A reported: INR ${stcg.toFixed(2)}`,
			`Gross LTCG u/s 112A (post grandfathering cost INR ${gfCost.toFixed(2)}): INR ${ltcgGross.toFixed(2)}`,
			`Section 112A exemption applied (cap INR 1,25,000): INR ${ltcgExempt.toFixed(2)}`,
			`Net taxable LTCG u/s 112A: INR ${ltcgTaxable.toFixed(2)}`,
		],
	};
}

/**
 * Purpose: Mask PAN string for zero-PII logs and bridge tokens (`ABCDE1234F` → `XXXXX1234F`).
 * Inputs: raw pan string (nullable).
 * Outputs: Masked PAN string.
 * Edge cases: Returns `"UNVERIFIED"` when empty.
 */
export function maskPanForBridge(pan: string | null | undefined): string {
	const clean = (pan || "").trim().toUpperCase();
	if (clean.length < 5) return "UNVERIFIED";
	return `XXXXX${clean.slice(-5)}`;
}
