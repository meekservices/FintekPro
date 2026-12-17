import crypto from "crypto";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhonePeService } from "../phonepe-service";
import {
	getPhonePeBaseUrl,
	getPhonePeEnvironment,
	hasPhonePeCredentials,
} from "../utils/phonepe-config";

const ORIGINAL_ENV = { ...process.env };

function sha256(input: string): string {
	return crypto.createHash("sha256").update(input).digest("hex");
}

describe("PhonePe Payment Gateway Service", () => {
	beforeEach(() => {
		process.env = { ...ORIGINAL_ENV };
		delete process.env.PHONEPE_MERCHANT_ID;
		delete process.env.PHONEPE_SALT_KEY;
		delete process.env.PHONEPE_SALT_INDEX;
		delete process.env.PHONEPE_ENVIRONMENT;
		process.env.APP_URL = "https://fintekpro.com";
	});

	afterEach(() => {
		process.env = { ...ORIGINAL_ENV };
		vi.restoreAllMocks();
	});

	describe("Dynamic Configuration & Environment Resolution", () => {
		it("resolves credentials dynamically even when loaded after service instantiation", () => {
			// Instantiate before secrets are injected (mirrors async GCP Secret Manager bootstrap)
			const service = new PhonePeService();
			expect(service.hasValidCredentials()).toBe(false);
			expect(hasPhonePeCredentials()).toBe(false);

			process.env.PHONEPE_MERCHANT_ID = "M_LIVE_12345";
			process.env.PHONEPE_SALT_KEY = "live-salt-key-xyz";
			process.env.PHONEPE_SALT_INDEX = "2";
			process.env.PHONEPE_ENVIRONMENT = "production"; // lowercase

			expect(service.hasValidCredentials()).toBe(true);
			expect(getPhonePeEnvironment()).toBe("PRODUCTION");
			expect(getPhonePeBaseUrl()).toBe("https://api.phonepe.com/apis/hermes");
		});

		it("routes PGTESTPAYUAT merchant IDs to SANDBOX even if PHONEPE_ENVIRONMENT=production", () => {
			process.env.PHONEPE_MERCHANT_ID = "PGTESTPAYUAT86";
			process.env.PHONEPE_ENVIRONMENT = "production";

			expect(getPhonePeEnvironment()).toBe("SANDBOX");
			expect(getPhonePeBaseUrl()).toBe(
				"https://api-preprod.phonepe.com/apis/pg-sandbox",
			);
		});
	});

	describe("createOrder", () => {
		it("fails fast when credentials are not configured", async () => {
			const service = new PhonePeService();
			const result = await service.createOrder({
				amount: 499,
				userId: "user-123",
			});

			expect(result.success).toBe(false);
			expect(result.errorType).toBe("network");
			expect(result.message).toContain("not configured");
		});

		it("rejects invalid amounts below ₹1 with business errorType", async () => {
			process.env.PHONEPE_MERCHANT_ID = "M_TEST_001";
			process.env.PHONEPE_SALT_KEY = "test-salt-key";

			const service = new PhonePeService();
			const result = await service.createOrder({
				amount: 0.5,
				userId: "user-123",
			});

			expect(result.success).toBe(false);
			expect(result.errorType).toBe("business");
			expect(result.statusCode).toBe(400);
		});

		it("sends valid PG v1 payload, sanitized fields, REDIRECT mode, and exact X-VERIFY header", async () => {
			const service = new PhonePeService();

			// Inject credentials AFTER constructor
			process.env.PHONEPE_MERCHANT_ID = "M_PROD_999";
			process.env.PHONEPE_SALT_KEY = "super-secret-salt";
			process.env.PHONEPE_SALT_INDEX = "3";
			process.env.PHONEPE_ENVIRONMENT = "production";

			const postSpy = vi
				.spyOn((service as any).apiClient, "post")
				.mockResolvedValueOnce({
					status: 200,
					data: {
						success: true,
						code: "PAYMENT_INITIATED",
						data: {
							instrumentResponse: {
								redirectInfo: {
									url: "https://mercury.phonepe.com/transact/pg?token=abc",
									method: "GET",
								},
							},
						},
					},
				});

			const result = await service.createOrder({
				amount: 1499.5,
				userId: "user@example.com/with spaces/very-long-identifier-1234567890",
				phone: "+91 98765-43210",
				redirectUrl: "https://fintekpro.com/academy/nism?order=NISM-1",
			});

			expect(result.success).toBe(true);
			expect(result.environment).toBe("PRODUCTION");
			expect(result.paymentUrl).toBe(
				"https://mercury.phonepe.com/transact/pg?token=abc",
			);
			expect(result.merchantTransactionId).toMatch(/^TXN_\d+_[a-f0-9]{12}$/);
			expect(result.merchantTransactionId!.length).toBeLessThanOrEqual(38);

			expect(postSpy).toHaveBeenCalledTimes(1);
			const [endpoint, body, config] = postSpy.mock.calls[0];
			expect(endpoint).toBe("/pg/v1/pay");
			expect(config.baseURL).toBe("https://api.phonepe.com/apis/hermes");

			const decodedPayload = JSON.parse(
				Buffer.from(body.request, "base64").toString("utf8"),
			);
			expect(decodedPayload.merchantId).toBe("M_PROD_999");
			expect(decodedPayload.amount).toBe(149950);
			expect(decodedPayload.mobileNumber).toBe("9876543210");
			expect(decodedPayload.merchantUserId).toMatch(/^[a-zA-Z0-9_-]{3,36}$/);
			expect(decodedPayload.redirectMode).toBe("REDIRECT");
			expect(decodedPayload.redirectUrl).toBe(
				"https://fintekpro.com/academy/nism?order=NISM-1",
			);
			expect(decodedPayload.callbackUrl).toBe(
				"https://fintekpro.com/api/payments/phonepe/callback",
			);

			const expectedXVerify = `${sha256(`${body.request}/pg/v1/pay${process.env.PHONEPE_SALT_KEY}`)}###3`;
			expect(config.headers["X-VERIFY"]).toBe(expectedXVerify);
		});

		it("retries transient 503 errors with the same merchantTransactionId", async () => {
			process.env.PHONEPE_MERCHANT_ID = "M_RETRY_001";
			process.env.PHONEPE_SALT_KEY = "retry-salt";
			process.env.PHONEPE_ENVIRONMENT = "sandbox";

			const service = new PhonePeService();
			const transientErr = new axios.AxiosError("Service Unavailable");
			transientErr.response = {
				status: 503,
				statusText: "Service Unavailable",
				headers: {},
				config: {} as any,
				data: { message: "Temporary outage" },
			};

			const postSpy = vi
				.spyOn((service as any).apiClient, "post")
				.mockRejectedValueOnce(transientErr)
				.mockResolvedValueOnce({
					status: 200,
					data: {
						success: true,
						code: "PAYMENT_INITIATED",
						data: {
							instrumentResponse: {
								redirectInfo: {
									url: "https://mercury-uat.phonepe.com/transact/pg?token=ok",
									method: "GET",
								},
							},
						},
					},
				});

			const result = await service.createOrder({
				amount: 250,
				userId: "user-retry",
			});

			expect(result.success).toBe(true);
			expect(postSpy).toHaveBeenCalledTimes(2);
			// Both attempts must carry the identical base64 payload (same merchantTransactionId)
			expect(postSpy.mock.calls[0][1].request).toBe(
				postSpy.mock.calls[1][1].request,
			);
		});
	});

	describe("checkOrderStatus", () => {
		it("sends mandatory X-MERCHANT-ID and exact X-VERIFY headers", async () => {
			process.env.PHONEPE_MERCHANT_ID = "M_STATUS_123";
			process.env.PHONEPE_SALT_KEY = "status-salt-key";
			process.env.PHONEPE_SALT_INDEX = "4";
			process.env.PHONEPE_ENVIRONMENT = "production";

			const service = new PhonePeService();
			const txnId = "TXN_1734456789123_abcdef123456";

			const getSpy = vi
				.spyOn((service as any).apiClient, "get")
				.mockResolvedValueOnce({
					status: 200,
					data: {
						success: true,
						code: "PAYMENT_SUCCESS",
						data: {
							merchantId: "M_STATUS_123",
							merchantTransactionId: txnId,
							transactionId: "T2401011234567890",
							amount: 50000,
							state: "COMPLETED",
							responseCode: "SUCCESS",
							paymentInstrument: { type: "UPI" },
						},
					},
				});

			const status = await service.checkOrderStatus(txnId);

			expect(status).not.toBeNull();
			expect(status?.state).toBe("COMPLETED");
			expect(status?.amount).toBe(50000);
			expect(status?.amountInRupees).toBe(500);
			expect(status?.transactionId).toBe("T2401011234567890");

			const expectedEndpoint = `/pg/v1/status/M_STATUS_123/${txnId}`;
			const expectedXVerify = `${sha256(`${expectedEndpoint}status-salt-key`)}###4`;

			expect(getSpy).toHaveBeenCalledTimes(1);
			const [endpoint, config] = getSpy.mock.calls[0];
			expect(endpoint).toBe(expectedEndpoint);
			expect(config.baseURL).toBe("https://api.phonepe.com/apis/hermes");
			expect(config.headers["X-MERCHANT-ID"]).toBe("M_STATUS_123");
			expect(config.headers["X-VERIFY"]).toBe(expectedXVerify);
		});
	});

	describe("verifyCallback & decodeCallbackResponse", () => {
		it("verifies official PhonePe S2S callback signature SHA256(base64 + saltKey)###saltIndex", () => {
			process.env.PHONEPE_SALT_KEY = "webhook-salt-secret";
			process.env.PHONEPE_SALT_INDEX = "2";

			const service = new PhonePeService();
			const payload = {
				success: true,
				code: "PAYMENT_SUCCESS",
				data: {
					merchantId: "M_123",
					merchantTransactionId: "TXN_123",
					transactionId: "T_999",
					amount: 10000,
					state: "COMPLETED",
					responseCode: "SUCCESS",
				},
			};
			const base64Response = Buffer.from(JSON.stringify(payload), "utf8").toString(
				"base64",
			);

			const validSignature = `${sha256(`${base64Response}webhook-salt-secret`)}###2`;
			const wrongLegacySignature = `${sha256(`${base64Response}/pg/v1/callbackwebhook-salt-secret`)}###2`;

			expect(service.verifyCallback(base64Response, validSignature)).toBe(true);
			expect(service.verifyCallback(base64Response, wrongLegacySignature)).toBe(
				false,
			);
			expect(service.verifyCallback(base64Response, "tampered###2")).toBe(false);

			const decoded = service.decodeCallbackResponse(base64Response);
			expect(decoded?.data?.merchantTransactionId).toBe("TXN_123");
			expect(decoded?.data?.state).toBe("COMPLETED");
		});

		it("fails closed when PHONEPE_SALT_KEY is missing or payload is malformed", () => {
			const service = new PhonePeService();
			const base64Response = Buffer.from('{"success":true}', "utf8").toString(
				"base64",
			);

			expect(service.verifyCallback(base64Response, "abc###1")).toBe(false);
			expect(service.decodeCallbackResponse("not-valid-json-base64!!!")).toBeNull();
			expect(service.decodeCallbackResponse("")).toBeNull();
		});
	});
});
