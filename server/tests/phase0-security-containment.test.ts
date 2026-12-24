import { describe, it, expect, afterEach, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import path from "path";

vi.mock("../db", () => ({ db: {}, pool: {} }));
vi.mock("../middleware/rate-limiter", () => ({
	globalLimiter: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../services/upstox-webhook-handler", () => ({
	upstoxWebhookHandler: { handlePostback: vi.fn() },
}));
vi.mock("../services/dhan-webhook-handler", () => ({
	dhanWebhookHandler: { handlePostback: vi.fn() },
}));
vi.mock("../services/alpaca/core/alpacaWebhookHandler", () => ({
	alpacaWebhookHandler: { handleEvent: vi.fn() },
	verifyAlpacaWebhookSignature: vi.fn(() => true),
}));

import { isAllowedCorsOrigin } from "../startup/preboot-middleware";
import { createCsrfProtection } from "../middleware/csrf";
import { verifyBrokerWebhookSignature } from "../routes/webhook-routes";
import { irisWebhookHandler } from "../services/iris/irisWebhookHandler";
import { PiiVault } from "../core/security/pii-vault";
import { getFinvuMasterKey } from "../utils/finvu-config";
import { AuditIntegrityVerifier } from "../services/audit-integrity-verifier";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
	process.env = { ...ORIGINAL_ENV };
});

describe("Phase 0 Security Containment — Institutional Regression Suite", () => {
	describe("CORS Origin Anchoring (P0-C2)", () => {
		const prodOrigins = [
			"https://fintekpro.com",
			"https://admin.fintekpro.com",
			"https://fintekpro-app-7f3fb64pqq-el.a.run.app",
			"https://fintekpro-app-124901641600.asia-south1.run.app",
		];

		it("rejects attacker-controlled Cloud Run origins containing fintekpro-app", () => {
			expect(
				isAllowedCorsOrigin(
					"https://evil-fintekpro-app-999999.a.run.app",
					prodOrigins,
				),
			).toBe(false);
			expect(
				isAllowedCorsOrigin(
					"https://fintekpro-app-attackerhash-uc.a.run.app",
					prodOrigins,
				),
			).toBe(false);
			expect(
				isAllowedCorsOrigin("https://fintekpro.com.evil.com", prodOrigins),
			).toBe(false);
		});

		it("explicitly blocks ring-fenced external CE origins (uprank & legacy academy)", () => {
			expect(
				isAllowedCorsOrigin("https://uprank.fintekpro.com", prodOrigins),
			).toBe(false);
			expect(
				isAllowedCorsOrigin("https://academy.fintekpro.com", prodOrigins),
			).toBe(false);
		});

		it("allows legitimate FintekPro origins and anchored Cloud Run preview URLs", () => {
			expect(isAllowedCorsOrigin("https://fintekpro.com", prodOrigins)).toBe(
				true,
			);
			expect(
				isAllowedCorsOrigin("https://taxlegal.fintekpro.com", prodOrigins),
			).toBe(true);
			expect(
				isAllowedCorsOrigin("https://agent.fintekpro.com", prodOrigins),
			).toBe(true);
			expect(
				isAllowedCorsOrigin(
					"https://pr-42---fintekpro-app-7f3fb64pqq-el.a.run.app",
					prodOrigins,
				),
			).toBe(true);
			expect(
				isAllowedCorsOrigin(
					"https://fintekpro-app-124901641600.asia-south1.run.app",
					prodOrigins,
				),
			).toBe(true);
		});
	});

	describe("CSRF Middleware Path Matching & Webhook Exemptions", () => {
		const csrf = createCsrfProtection();

		function invokeCsrf(reqPath: string, method = "POST") {
			let nextCalled = false;
			let statusCode = 200;
			const req: any = {
				method,
				path: reqPath,
				headers: {},
				get: () => undefined,
				session: { csrfToken: "valid-csrf-token-32bytes-hex-value" },
			};
			const res: any = {
				status(code: number) {
					statusCode = code;
					return this;
				},
				json() {
					return this;
				},
			};
			csrf(req, res, () => {
				nextCalled = true;
			});
			return { nextCalled, statusCode };
		}

		it("blocks forged paths ending with /login or /register (no endsWith bypass)", () => {
			const res = invokeCsrf("/admin/impersonate/login");
			expect(res.nextCalled).toBe(false);
			expect(res.statusCode).toBe(403);
		});

		it("exempts signed external webhook endpoints from browser CSRF checks", () => {
			expect(invokeCsrf("/webhooks/upstox").nextCalled).toBe(true);
			expect(invokeCsrf("/webhooks/dhan").nextCalled).toBe(true);
			expect(invokeCsrf("/payments/cashfree/webhook").nextCalled).toBe(true);
			expect(invokeCsrf("/payments/phonepe/callback").nextCalled).toBe(true);
		});
	});

	describe("Fail-Closed Webhook HMAC Verification (P1-H2)", () => {
		it("fails closed in production when broker webhook secret is missing", () => {
			process.env.NODE_ENV = "production";
			const res = verifyBrokerWebhookSignature(
				Buffer.from('{"order_id":"123"}'),
				"deadbeef",
				undefined,
			);
			expect(res.valid).toBe(false);
		});

		it("accepts valid hex and base64 HMAC-SHA256 signatures and rejects invalid ones", () => {
			process.env.NODE_ENV = "production";
			const secret = "test-webhook-secret-2026";
			const raw = Buffer.from('{"order_id":"ORD-1","status":"complete"}');
			const hexSig = crypto
				.createHmac("sha256", secret)
				.update(raw)
				.digest("hex");
			const b64Sig = crypto
				.createHmac("sha256", secret)
				.update(raw)
				.digest("base64");

			expect(verifyBrokerWebhookSignature(raw, hexSig, secret).valid).toBe(
				true,
			);
			expect(verifyBrokerWebhookSignature(raw, b64Sig, secret).valid).toBe(
				true,
			);
			expect(
				verifyBrokerWebhookSignature(raw, "tampered-sig", secret).valid,
			).toBe(false);
			expect(verifyBrokerWebhookSignature(raw, undefined, secret).valid).toBe(
				false,
			);
		});

		it("IRIS webhook handler fails closed in production without secret and validates HMAC", () => {
			process.env.NODE_ENV = "production";
			delete process.env.IRIS_WEBHOOK_SECRET;
			expect(
				irisWebhookHandler.validateSignature({ eventType: "ORDER_SUCCESS" }),
			).toBe(false);

			process.env.IRIS_WEBHOOK_SECRET = "iris-prod-secret";
			const raw = Buffer.from('{"eventType":"ORDER_SUCCESS","orderId":"1"}');
			const sig = crypto
				.createHmac("sha256", "iris-prod-secret")
				.update(raw)
				.digest("hex");
			expect(
				irisWebhookHandler.validateSignature(
					{ eventType: "ORDER_SUCCESS" },
					sig,
					raw,
				),
			).toBe(true);
			expect(
				irisWebhookHandler.validateSignature(
					{ eventType: "ORDER_SUCCESS" },
					"bad-sig",
					raw,
				),
			).toBe(false);
		});
	});

	describe("Fail-Closed Production Encryption & Signing Keys (P1-H3/H6)", () => {
		it("PiiVault throws in production when PII_ENCRYPTION_KEY & FIELD_ENCRYPTION_KEY are unset", () => {
			process.env.NODE_ENV = "production";
			delete process.env.PII_ENCRYPTION_KEY;
			delete process.env.FIELD_ENCRYPTION_KEY;
			expect(() => PiiVault.encrypt("ABCDE1234F", "PAN")).toThrow(
				/PII_ENCRYPTION_KEY/,
			);
		});

		it("getFinvuMasterKey throws in production when FINVU_LOCAL_MASTER_KEY & encryption keys are unset", () => {
			process.env.NODE_ENV = "production";
			delete process.env.FINVU_LOCAL_MASTER_KEY;
			delete process.env.FIELD_ENCRYPTION_KEY;
			delete process.env.ENCRYPTION_MASTER_KEY;
			expect(() => getFinvuMasterKey()).toThrow(/FINVU_LOCAL_MASTER_KEY/);
		});

		it("AuditIntegrityVerifier throws in production when SEBI_AUDIT_HMAC_KEY & COMPLIANCE_SECRET are unset", () => {
			process.env.NODE_ENV = "production";
			delete process.env.SEBI_AUDIT_HMAC_KEY;
			delete process.env.COMPLIANCE_SECRET;
			expect(() =>
				AuditIntegrityVerifier.computeRecordHash(
					0,
					new Date(),
					"TEST",
					"abc",
					AuditIntegrityVerifier.GENESIS_HASH,
				),
			).toThrow(/SEBI_AUDIT_HMAC_KEY/);
		});
	});

	describe("Secret & Ignore Hygiene Guards (P0-C4 / P1-H1)", () => {
		const repoRoot = path.resolve(process.cwd());

		it(".gcloudignore never whitelists cloudrun-env.yaml and excludes secret files", () => {
			const content = fs.readFileSync(
				path.join(repoRoot, ".gcloudignore"),
				"utf8",
			);
			expect(content).not.toContain("!cloudrun-env.yaml");
			expect(content).toContain("cloudrun-env.yaml");
			expect(content).toContain("tmp-gcloud/");
		});

		it(".dockerignore excludes cloudrun-env.yaml, .env.*, and gcloud dirs", () => {
			const content = fs.readFileSync(
				path.join(repoRoot, ".dockerignore"),
				"utf8",
			);
			expect(content).toContain("cloudrun-env.yaml");
			expect(content).toContain(".env.*");
			expect(content).toContain("tmp-gcloud/");
		});

		it("server/auth-setup.ts does not enable unsafe trust proxy=true", () => {
			const content = fs.readFileSync(
				path.join(repoRoot, "server/auth-setup.ts"),
				"utf8",
			);
			expect(content).not.toMatch(/app\.set\(\s*["']trust proxy["']\s*,\s*true\s*\)/);
		});
	});
});
