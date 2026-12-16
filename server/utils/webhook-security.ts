import crypto from "crypto";
import type { Request } from "express";

export interface WebhookSignatureCheckResult {
	valid: boolean;
	reason?: string;
}

/**
 * Extracts the exact raw request body string captured by Express `verify` middleware.
 *
 * Purpose : Preserve exact wire bytes for HMAC-SHA256 verification.
 * Inputs  : req - Express Request (with optional `rawBody` Buffer)
 * Outputs : UTF-8 raw body string
 * Edge cases: Falls back to `req.body` stringification only if `rawBody` was not attached.
 */
export function extractRawBody(req: Request): string {
	const raw = (req as Request & { rawBody?: Buffer }).rawBody;
	if (Buffer.isBuffer(raw)) {
		return raw.toString("utf8");
	}
	if (Buffer.isBuffer(req.body)) {
		return req.body.toString("utf8");
	}
	if (typeof req.body === "string") {
		return req.body;
	}
	return JSON.stringify(req.body ?? {});
}

/**
 * Fail-closed HMAC-SHA256 signature verification (accepts hex or base64 signatures).
 *
 * Purpose : Cryptographically verify inbound webhook payloads in constant time.
 * Inputs  : rawBody - Exact payload bytes/string
 *           signature - Header signature value (optional `sha256=` prefix supported)
 *           secret - Shared webhook signing secret
 * Outputs : { valid, reason? }
 * Edge cases:
 *   - Missing secret → fails closed (`WEBHOOK_SECRET_NOT_CONFIGURED`)
 *   - Missing signature or body → fails closed (`MISSING_SIGNATURE_OR_BODY`)
 *   - Compares hex and base64 digests via `crypto.timingSafeEqual`
 */
export function verifyHmacSha256Signature(
	rawBody: Buffer | string | undefined,
	signature: string | undefined,
	secret: string | undefined,
): WebhookSignatureCheckResult {
	if (!secret?.trim()) {
		return { valid: false, reason: "WEBHOOK_SECRET_NOT_CONFIGURED" };
	}
	if (!signature?.trim() || !rawBody) {
		return { valid: false, reason: "MISSING_SIGNATURE_OR_BODY" };
	}

	const bodyBuf = Buffer.isBuffer(rawBody)
		? rawBody
		: Buffer.from(rawBody, "utf8");
	const cleanSig = signature.replace(/^sha256=/i, "").trim();
	const sigBuf = Buffer.from(cleanSig, "utf8");

	const expectedHex = crypto
		.createHmac("sha256", secret.trim())
		.update(bodyBuf)
		.digest("hex");
	const expectedB64 = crypto
		.createHmac("sha256", secret.trim())
		.update(bodyBuf)
		.digest("base64");

	for (const candidate of [expectedHex, expectedB64]) {
		const candBuf = Buffer.from(candidate, "utf8");
		if (
			candBuf.length === sigBuf.length &&
			crypto.timingSafeEqual(candBuf, sigBuf)
		) {
			return { valid: true };
		}
	}

	return { valid: false, reason: "SIGNATURE_MISMATCH" };
}

/**
 * Constant-time shared token verification for token-authenticated webhooks.
 *
 * Purpose : Verify static shared webhook tokens (e.g., query/header tokens) fail-closed.
 * Inputs  : provided - Token from request header or query; expected - Configured secret token
 * Outputs : { valid, reason? }
 * Edge cases: Fails closed when expected token is unset or lengths differ.
 */
export function verifySharedWebhookToken(
	provided: string | undefined,
	expected: string | undefined,
): WebhookSignatureCheckResult {
	if (!expected?.trim()) {
		return { valid: false, reason: "WEBHOOK_SECRET_NOT_CONFIGURED" };
	}
	if (!provided?.trim()) {
		return { valid: false, reason: "MISSING_WEBHOOK_TOKEN" };
	}
	const a = Buffer.from(provided.trim(), "utf8");
	const b = Buffer.from(expected.trim(), "utf8");
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
		return { valid: false, reason: "TOKEN_MISMATCH" };
	}
	return { valid: true };
}
