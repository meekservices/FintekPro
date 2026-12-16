import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../services/twilio-client", () => ({
	isTwilioConfigured: vi.fn().mockResolvedValue(false),
	getTwilioClient: vi.fn(),
	getTwilioFromPhoneNumber: vi.fn().mockResolvedValue(undefined),
}));

import {
	fast2SmsService,
	normalizeIndianMobileForFast2Sms,
} from "../services/fast2sms-service";
import { smsService, resolveSmsProviderOrder } from "../services/sms-service";
import { isTwilioConfigured, getTwilioClient } from "../services/twilio-client";

describe("Fast2SMS Service (India DLT & OTP)", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...originalEnv };
		vi.restoreAllMocks();
	});

	afterEach(() => {
		process.env = originalEnv;
		vi.unstubAllGlobals();
	});

	it("normalizes Indian mobile formats and rejects non-Indian numbers", () => {
		expect(normalizeIndianMobileForFast2Sms("9686854321")).toBe("9686854321");
		expect(normalizeIndianMobileForFast2Sms("+91 96868-54321")).toBe(
			"9686854321",
		);
		expect(normalizeIndianMobileForFast2Sms("09686854321")).toBe("9686854321");
		expect(normalizeIndianMobileForFast2Sms("00919686854321")).toBe(
			"9686854321",
		);
		expect(normalizeIndianMobileForFast2Sms("+14155550199")).toBeNull();
		expect(normalizeIndianMobileForFast2Sms("12345")).toBeNull();
	});

	it("builds TRAI DLT payload when sender ID and template ID are configured", () => {
		process.env.FAST2SMS_DLT_SENDER_ID = "FNTKPR";
		process.env.FAST2SMS_DLT_ENTITY_ID = "1201160000000000001";

		const built = fast2SmsService.buildPayload(
			{
				mobile: "+919686854321",
				message: "482910",
				dltTemplateId: "1207160000000000002",
				variablesValues: ["482910"],
			},
			"9686854321",
		);

		expect(built.route).toBe("dlt");
		expect(built.payload).toEqual({
			route: "dlt",
			sender_id: "FNTKPR",
			message: "1207160000000000002",
			variables_values: "482910",
			flash: 0,
			numbers: "9686854321",
			entity_id: "1201160000000000001",
		});
	});

	it("retries transient 5xx errors and succeeds on retry", async () => {
		process.env.FAST2SMS_API_KEY = "f2s-test-key";
		process.env.FAST2SMS_DLT_SENDER_ID = "FNTKPR";
		process.env.FAST2SMS_DLT_OTP_TEMPLATE_ID = "1207160000000000002";

		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce({
				ok: false,
				status: 503,
				text: async () =>
					JSON.stringify({ return: false, message: "Upstream busy" }),
			})
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				text: async () =>
					JSON.stringify({
						return: true,
						request_id: "req_f2s_123",
						message: ["SMS sent successfully."],
					}),
			});
		vi.stubGlobal("fetch", fetchMock);

		const res = await fast2SmsService.sendOTP("+919686854321", "482910");
		expect(res.success).toBe(true);
		expect(res.requestId).toBe("req_f2s_123");
		expect(res.route).toBe("dlt");
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("fails fast on 4xx client errors without retrying", async () => {
		process.env.FAST2SMS_API_KEY = "f2s-bad-key";

		const fetchMock = vi.fn().mockResolvedValue({
			ok: false,
			status: 401,
			text: async () =>
				JSON.stringify({
					return: false,
					status_code: 412,
					message: "Invalid Authorization Key",
				}),
		});
		vi.stubGlobal("fetch", fetchMock);

		const res = await fast2SmsService.sendOTP("9686854321", "112233");
		expect(res.success).toBe(false);
		expect(res.errorCode).toBe("FAST2SMS_412");
		expect(res.retryable).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("rejects non-Indian numbers cleanly so smsService falls back to Twilio", async () => {
		process.env.FAST2SMS_API_KEY = "f2s-test-key";
		process.env.TWILIO_PRIMARY_PHONE = "+15550001111";

		const res = await fast2SmsService.sendOTP("+14155550199", "998877");
		expect(res.success).toBe(false);
		expect(res.errorCode).toBe("NON_INDIAN_NUMBER");

		vi.mocked(isTwilioConfigured).mockResolvedValue(true);
		vi.mocked(getTwilioClient).mockResolvedValue({
			messages: {
				create: vi.fn().mockResolvedValue({ sid: "SM_INTL_1" }),
			},
		} as unknown as Awaited<ReturnType<typeof getTwilioClient>>);

		const sent = await smsService.sendOTP("+14155550199", "998877");
		expect(sent).toBe(true);
	});

	it("resolves default and custom SMS_PROVIDER_ORDER", () => {
		expect(resolveSmsProviderOrder(undefined)).toEqual(["fast2sms", "twilio"]);
		expect(resolveSmsProviderOrder("twilio,fast2sms")).toEqual([
			"twilio",
			"fast2sms",
		]);
		expect(resolveSmsProviderOrder("bogus")).toEqual(["fast2sms", "twilio"]);
	});
});
