import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../services/iris-kfintech-service", () => ({
	irisKfintechService: {
		isConfigured: false,
		sendWhatsAppMessage: vi.fn(),
	},
}));

vi.mock("../services/twilio-whatsapp-service", () => ({
	twilioWhatsAppService: {
		sendMessage: vi.fn(),
		sendLoginOTP: vi.fn(),
	},
}));

import {
	metaWhatsAppService,
	normalizeMetaWhatsAppPhone,
	maskPhoneNumber,
	verifyMetaWebhookSignature,
	verifyMetaWebhookChallenge,
} from "../services/meta-whatsapp-service";
import {
	whatsappDispatcher,
	resolveProviderOrder,
} from "../services/whatsapp-dispatcher";
import { whatsAppMarketingService } from "../services/whatsapp-marketing-service";
import { irisKfintechService } from "../services/iris-kfintech-service";
import { twilioWhatsAppService } from "../services/twilio-whatsapp-service";

describe("Meta WhatsApp Cloud API Service", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...originalEnv };
		vi.restoreAllMocks();
	});

	afterEach(() => {
		process.env = originalEnv;
		vi.unstubAllGlobals();
	});

	it("normalizes Indian 10-digit, E.164, whatsapp: prefix, and legacy @c.us phone numbers", () => {
		expect(normalizeMetaWhatsAppPhone("9876543210")).toBe("919876543210");
		expect(normalizeMetaWhatsAppPhone("+91 98765-43210")).toBe("919876543210");
		expect(normalizeMetaWhatsAppPhone("09876543210")).toBe("919876543210");
		expect(normalizeMetaWhatsAppPhone("whatsapp:+919876543210")).toBe(
			"919876543210",
		);
		expect(normalizeMetaWhatsAppPhone("919876543210@c.us")).toBe(
			"919876543210",
		);
	});

	it("masks phone numbers without exposing middle digits", () => {
		expect(maskPhoneNumber("919876543210")).toBe("91********10");
		expect(maskPhoneNumber("123")).toBe("****");
	});

	it("builds text, media, and template Graph API payloads", () => {
		expect(
			metaWhatsAppService.buildPayload(
				{ mobile: "9876543210", message: "Hello FintekPro" },
				"919876543210",
			),
		).toEqual({
			messaging_product: "whatsapp",
			recipient_type: "individual",
			to: "919876543210",
			type: "text",
			text: { preview_url: false, body: "Hello FintekPro" },
		});

		expect(
			metaWhatsAppService.buildPayload(
				{
					mobile: "9876543210",
					message: "",
					templateName: "fintekpro_login_otp",
					languageCode: "en_US",
					templateParams: ["482910"],
				},
				"919876543210",
			),
		).toEqual({
			messaging_product: "whatsapp",
			recipient_type: "individual",
			to: "919876543210",
			type: "template",
			template: {
				name: "fintekpro_login_otp",
				language: { code: "en_US" },
				components: [
					{
						type: "body",
						parameters: [{ type: "text", text: "482910" }],
					},
				],
			},
		});

		expect(
			metaWhatsAppService.buildPayload(
				{
					mobile: "9876543210",
					message: "",
					templateName: "fintekpro_login_otp",
					languageCode: "en_US",
					templateParams: ["482910"],
					buttonUrlParam: "482910",
				},
				"919876543210",
			),
		).toEqual({
			messaging_product: "whatsapp",
			recipient_type: "individual",
			to: "919876543210",
			type: "template",
			template: {
				name: "fintekpro_login_otp",
				language: { code: "en_US" },
				components: [
					{
						type: "body",
						parameters: [{ type: "text", text: "482910" }],
					},
					{
						type: "button",
						sub_type: "url",
						index: "0",
						parameters: [{ type: "text", text: "482910" }],
					},
				],
			},
		});

		expect(
			metaWhatsAppService.buildPayload(
				{
					mobile: "9876543210",
					message: "Quarterly statement",
					mediaUrl: "https://cdn.fintekpro.com/report.pdf",
					mediaType: "document",
				},
				"919876543210",
			),
		).toEqual({
			messaging_product: "whatsapp",
			recipient_type: "individual",
			to: "919876543210",
			type: "document",
			document: {
				link: "https://cdn.fintekpro.com/report.pdf",
				caption: "Quarterly statement",
			},
		});
	});

	it("returns META_WA_NOT_CONFIGURED when env credentials are missing", async () => {
		delete process.env.META_WHATSAPP_ACCESS_TOKEN;
		delete process.env.META_WHATSAPP_PHONE_NUMBER_ID;

		const res = await metaWhatsAppService.sendMessage({
			mobile: "9876543210",
			message: "Test",
		});
		expect(res.success).toBe(false);
		expect(res.errorCode).toBe("META_WA_NOT_CONFIGURED");
	});

	it("sends successfully and retries transient 5xx responses", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "test-token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "1234567890";

		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce({
				ok: false,
				status: 503,
				text: async () =>
					JSON.stringify({ error: { message: "Temporary outage", code: 2 } }),
			})
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				text: async () =>
					JSON.stringify({ messages: [{ id: "wamid.HBgMOTE5ODc2" }] }),
			});
		vi.stubGlobal("fetch", fetchMock);

		const res = await metaWhatsAppService.sendMessage({
			mobile: "9876543210",
			message: "Portfolio ready",
		});

		expect(res.success).toBe(true);
		expect(res.messageId).toBe("wamid.HBgMOTE5ODc2");
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("fails fast without retrying on 4xx client errors", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "test-token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "1234567890";

		const fetchMock = vi.fn().mockResolvedValue({
			ok: false,
			status: 400,
			text: async () =>
				JSON.stringify({
					error: { message: "Invalid template parameter", code: 132000 },
				}),
		});
		vi.stubGlobal("fetch", fetchMock);

		const res = await metaWhatsAppService.sendMessage({
			mobile: "9876543210",
			message: "Bad request",
		});

		expect(res.success).toBe(false);
		expect(res.errorCode).toBe("META_GRAPH_132000");
		expect(res.retryable).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("verifies X-Hub-Signature-256 fail-closed", () => {
		const secret = "meta-app-secret-123";
		const body = Buffer.from(
			JSON.stringify({ object: "whatsapp_business_account", entry: [] }),
			"utf8",
		);
		const validSig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;

		expect(verifyMetaWebhookSignature(body, validSig, secret).valid).toBe(true);
		expect(
			verifyMetaWebhookSignature(body, "sha256=deadbeef", secret).valid,
		).toBe(false);
		expect(verifyMetaWebhookSignature(body, undefined, secret).valid).toBe(
			false,
		);
		expect(verifyMetaWebhookSignature(body, validSig, undefined).valid).toBe(
			false,
		);
	});

	it("verifies GET webhook challenge fail-closed", () => {
		const ok = verifyMetaWebhookChallenge(
			"subscribe",
			"verify-tok-1",
			"challenge-999",
			"verify-tok-1",
		);
		expect(ok).toEqual({ valid: true, challenge: "challenge-999" });

		expect(
			verifyMetaWebhookChallenge(
				"subscribe",
				"wrong-tok",
				"challenge-999",
				"verify-tok-1",
			).valid,
		).toBe(false);
		expect(
			verifyMetaWebhookChallenge(
				"subscribe",
				"verify-tok-1",
				"challenge-999",
				undefined,
			).valid,
		).toBe(false);
	});

	it("parses Meta webhook inbound messages and delivery statuses", () => {
		const summary = metaWhatsAppService.handleWebhookPayload({
			object: "whatsapp_business_account",
			entry: [
				{
					changes: [
						{
							field: "messages",
							value: {
								statuses: [
									{
										id: "wamid.1",
										status: "delivered",
										recipient_id: "919876543210",
										timestamp: "1734320000",
									},
								],
								messages: [
									{
										id: "wamid.2",
										from: "919876543210",
										type: "text",
										text: { body: "Portfolio summary" },
										timestamp: "1734320005",
									},
								],
							},
						},
					],
				},
			],
		});

		expect(summary.processedStatuses).toBe(1);
		expect(summary.processedMessages).toBe(1);
		expect(summary.inboundMessages[0].text).toBe("Portfolio summary");
	});

	it("sends login and reset OTPs with Copy Code button when META_WHATSAPP_OTP_TEMPLATE is set", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "test-token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "1234567890";
		process.env.META_WHATSAPP_OTP_TEMPLATE = "fintekpro_login_otp";
		delete process.env.META_WHATSAPP_OTP_COPY_BUTTON;

		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ messages: [{ id: "wamid.otp1" }] }),
		});
		vi.stubGlobal("fetch", fetchMock);

		const loginRes = await metaWhatsAppService.sendLoginOTP(
			"9876543210",
			"654321",
		);
		expect(loginRes.success).toBe(true);

		const sentBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
		expect(sentBody.template.name).toBe("fintekpro_login_otp");
		expect(sentBody.template.components).toEqual([
			{ type: "body", parameters: [{ type: "text", text: "654321" }] },
			{
				type: "button",
				sub_type: "url",
				index: "0",
				parameters: [{ type: "text", text: "654321" }],
			},
		]);

		process.env.META_WHATSAPP_OTP_COPY_BUTTON = "false";
		const resetRes = await metaWhatsAppService.sendPasswordResetOTP(
			"9876543210",
			"999888",
		);
		expect(resetRes.success).toBe(true);
		const resetBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
		expect(resetBody.template.components).toEqual([
			{ type: "body", parameters: [{ type: "text", text: "999888" }] },
		]);
	});

	it("supports optional phoneNumberId override (defaulting to primary consolidated line) and detects opt-out quick replies", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "test-token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "1503048006234025";

		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ messages: [{ id: "wamid.override1" }] }),
		});
		vi.stubGlobal("fetch", fetchMock);

		await metaWhatsAppService.sendMessage({ mobile: "9876543210", message: "Primary" });
		expect(String(fetchMock.mock.calls[0][0])).toContain("/1503048006234025/messages");

		await metaWhatsAppService.sendMessage({
			mobile: "9876543210",
			message: "Segmented",
			phoneNumberId: "9999888877776666",
		});
		expect(String(fetchMock.mock.calls[1][0])).toContain("/9999888877776666/messages");

		const summary = metaWhatsAppService.handleWebhookPayload({
			object: "whatsapp_business_account",
			entry: [
				{
					changes: [
						{
							value: {
								messages: [
									{
										id: "wamid.btn1",
										from: "919876543210",
										type: "button",
										button: { text: "Stop promotions" },
									},
									{
										id: "wamid.int1",
										from: "919876543210",
										type: "interactive",
										interactive: {
											button_reply: { id: "opt_out", title: "STOP" },
										},
									},
									{
										id: "wamid.txt1",
										from: "919876543210",
										type: "text",
										text: { body: "Hi, portfolio status?" },
									},
								],
							},
						},
					],
				},
			],
		});
		expect(summary.inboundMessages[0].isOptOut).toBe(true);
		expect(summary.inboundMessages[0].text).toBe("Stop promotions");
		expect(summary.inboundMessages[1].isOptOut).toBe(true);
		expect(summary.inboundMessages[2].isOptOut).toBe(false);
	});

	it("routes utility and festival templates via Meta Cloud API and honors META_WHATSAPP_MARKETING_PHONE_NUMBER_ID post-100", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "test-token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "1503048006234025";
		delete process.env.META_WHATSAPP_MARKETING_PHONE_NUMBER_ID;
		delete process.env.META_WHATSAPP_TRANSACTION_TEMPLATE;
		delete process.env.META_WHATSAPP_FESTIVAL_TEMPLATE;

		const sendSpy = vi
			.spyOn(metaWhatsAppService, "sendMessage")
			.mockResolvedValue({ success: true, messageId: "wamid.mkt1" });

		const utilRes = await whatsAppMarketingService.sendTemplateMessage(
			"9876543210",
			"order_update",
			{
				order_id: "ORD-101",
				order_status: "Executed",
				order_details: "SIP processed",
			},
		);
		expect(utilRes.success).toBe(true);
		expect(sendSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				templateName: "fintekpro_transaction_alert",
				templateParams: [
					"ORD-101",
					"order id: ORD-101 | order status: Executed | order details: SIP processed",
				],
			}),
		);
		expect(sendSpy.mock.calls[0][0].phoneNumberId).toBeUndefined();

		process.env.META_WHATSAPP_MARKETING_PHONE_NUMBER_ID = "2222333344445555";
		const festRes = await whatsAppMarketingService.sendTemplateMessage(
			"9876543210",
			"diwali_greeting",
			{
				customer_name: "Sangram",
				festival_year: "2027",
				custom_message: "Prosperity and happiness!",
			},
		);
		expect(festRes.success).toBe(true);
		expect(sendSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				templateName: "fintekpro_festival_greeting",
				phoneNumberId: "2222333344445555",
				templateParams: [
					"Sangram",
					"diwali greeting 2027",
					"Prosperity and happiness!",
				],
			}),
		);
	});
});

describe("WhatsAppDispatcher Failover Order", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...originalEnv };
		vi.restoreAllMocks();
	});

	afterEach(() => {
		process.env = originalEnv;
	});

	it("resolves default and custom WHATSAPP_PROVIDER_ORDER", () => {
		expect(resolveProviderOrder(undefined)).toEqual(["meta", "iris", "twilio"]);
		expect(resolveProviderOrder("iris,meta,twilio")).toEqual([
			"iris",
			"meta",
			"twilio",
		]);
		expect(resolveProviderOrder("invalid")).toEqual(["meta", "iris", "twilio"]);
	});

	it("falls back from Meta to Twilio when Meta fails and IRIS is unconfigured", async () => {
		process.env.META_WHATSAPP_ACCESS_TOKEN = "token";
		process.env.META_WHATSAPP_PHONE_NUMBER_ID = "12345";
		delete process.env.WHATSAPP_PROVIDER_ORDER;

		vi.spyOn(metaWhatsAppService, "sendMessage").mockResolvedValue({
			success: false,
			error: "Meta rate limited",
			errorCode: "META_HTTP_429",
			retryable: true,
		});
		(irisKfintechService as { isConfigured: boolean }).isConfigured = false;
		vi.spyOn(twilioWhatsAppService, "sendMessage").mockResolvedValue({
			success: true,
			messageSid: "SM_TEST_123",
		});

		const result = await whatsappDispatcher.send({
			mobile: "9876543210",
			message: "Alert",
		});

		expect(result.success).toBe(true);
		expect(result.provider).toBe("twilio");
		expect(result.messageSid).toBe("SM_TEST_123");
	});
});
