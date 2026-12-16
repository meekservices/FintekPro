import crypto from "crypto";
import { describe, it, expect } from "vitest";
import type { Request } from "express";
import {
	extractRawBody,
	verifyHmacSha256Signature,
	verifySharedWebhookToken,
} from "../utils/webhook-security";

describe("Webhook Security Utilities (Fail-Closed)", () => {
	it("extracts exact rawBody Buffer when attached by Express verify middleware", () => {
		const raw = Buffer.from('{"order_id":"ord_123"}', "utf8");
		const req = { rawBody: raw, body: { order_id: "ord_123" } } as unknown as Request;
		expect(extractRawBody(req)).toBe('{"order_id":"ord_123"}');
	});

	it("accepts valid hex, sha256=-prefixed hex, and base64 HMAC-SHA256 signatures", () => {
		const secret = "whsec_fintekpro_test_999";
		const body = '{"event":"PAYMENT_SUCCESS"}';
		const hex = crypto.createHmac("sha256", secret).update(body).digest("hex");
		const b64 = crypto.createHmac("sha256", secret).update(body).digest("base64");

		expect(verifyHmacSha256Signature(body, hex, secret).valid).toBe(true);
		expect(verifyHmacSha256Signature(body, `sha256=${hex}`, secret).valid).toBe(true);
		expect(verifyHmacSha256Signature(body, b64, secret).valid).toBe(true);
	});

	it("fails closed on missing secret, missing signature, or mismatched signature", () => {
		const body = '{"event":"PAYMENT_SUCCESS"}';
		expect(verifyHmacSha256Signature(body, "abc", undefined)).toEqual({
			valid: false,
			reason: "WEBHOOK_SECRET_NOT_CONFIGURED",
		});
		expect(verifyHmacSha256Signature(body, undefined, "secret")).toEqual({
			valid: false,
			reason: "MISSING_SIGNATURE_OR_BODY",
		});
		expect(verifyHmacSha256Signature(body, "deadbeef", "secret")).toEqual({
			valid: false,
			reason: "SIGNATURE_MISMATCH",
		});
	});

	it("verifies shared tokens in constant time and fails closed when unconfigured", () => {
		expect(verifySharedWebhookToken("tok_123", "tok_123").valid).toBe(true);
		expect(verifySharedWebhookToken("tok_bad", "tok_123").valid).toBe(false);
		expect(verifySharedWebhookToken("tok_123", undefined)).toEqual({
			valid: false,
			reason: "WEBHOOK_SECRET_NOT_CONFIGURED",
		});
	});
});
