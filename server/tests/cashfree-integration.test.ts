import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { CashfreeService } from "../cashfree-service";
import {
	appendCashfreeReturnOrderPlaceholder,
	buildCashfreeHostedCheckoutBridgeUrl,
	getCashfreePGEnvironment,
	inferEnvironmentFromCredentials,
} from "../utils/cashfree-config";

class MockAxiosClient {
	lastRequest: {
		method: string;
		url: string;
		body?: any;
		headers: Record<string, string>;
		baseURL?: string;
	} | null = null;

	async post(url: string, body?: any, config?: any) {
		this.lastRequest = {
			method: "POST",
			url,
			body,
			headers: config?.headers || {},
			baseURL: config?.baseURL,
		};
		return {
			data: {
				cf_order_id: 294857293,
				order_id: body?.order_id || "order_test_123",
				payment_session_id: "session_live_xyz_123",
			},
		};
	}

	async get(url: string, config?: any) {
		this.lastRequest = {
			method: "GET",
			url,
			headers: config?.headers || {},
			baseURL: config?.baseURL,
		};
		return {
			data: {
				order_id: "order_test_123",
				order_status: "PAID",
				order_amount: 999,
				cf_order_id: 294857293,
				payment_method: "upi",
			},
		};
	}
}

describe("Cashfree PG v5 configuration, checkout bridge & webhook security", () => {
	it("auto-detects PRODUCTION from cfsk_ma_prod_ even if CASHFREE_ENVIRONMENT=sandbox", () => {
		const prevEnv = process.env.CASHFREE_ENVIRONMENT;
		const prevId = process.env.CASHFREE_PG_APP_ID;
		const prevSec = process.env.CASHFREE_PG_SECRET_KEY;

		try {
			process.env.CASHFREE_ENVIRONMENT = "sandbox";
			process.env.CASHFREE_PG_APP_ID = "9384729384729384";
			process.env.CASHFREE_PG_SECRET_KEY = "cfsk_ma_prod_unit_test_key";

			expect(
				inferEnvironmentFromCredentials(
					process.env.CASHFREE_PG_APP_ID,
					process.env.CASHFREE_PG_SECRET_KEY,
				),
			).toBe("PRODUCTION");
			expect(getCashfreePGEnvironment()).toBe("PRODUCTION");

			process.env.CASHFREE_PG_SECRET_KEY = "cfsk_ma_test_unit_test_key";
			expect(getCashfreePGEnvironment()).toBe("SANDBOX");
		} finally {
			if (prevEnv === undefined) delete process.env.CASHFREE_ENVIRONMENT;
			else process.env.CASHFREE_ENVIRONMENT = prevEnv;
			if (prevId === undefined) delete process.env.CASHFREE_PG_APP_ID;
			else process.env.CASHFREE_PG_APP_ID = prevId;
			if (prevSec === undefined) delete process.env.CASHFREE_PG_SECRET_KEY;
			else process.env.CASHFREE_PG_SECRET_KEY = prevSec;
		}
	});

	it("preserves existing query params on return_url without generating double '?'", () => {
		expect(
			appendCashfreeReturnOrderPlaceholder(
				"https://partner.fintekpro.com/agent/knowledge-hub/certifications?nismOrder=NISM-123",
			),
		).toBe(
			"https://partner.fintekpro.com/agent/knowledge-hub/certifications?nismOrder=NISM-123&order_id={order_id}",
		);
		expect(
			appendCashfreeReturnOrderPlaceholder(
				"https://gurukul.fintekpro.com/?billing=return",
				{ gateway: "cashfree" },
			),
		).toBe(
			"https://gurukul.fintekpro.com/?billing=return&order_id={order_id}&gateway=cashfree",
		);
		expect(
			appendCashfreeReturnOrderPlaceholder(
				"https://fintekpro.com/api/payments/cashfree/callback",
			),
		).toBe(
			"https://fintekpro.com/api/payments/cashfree/callback?order_id={order_id}",
		);
	});

	it("creates ESM-safe order IDs, sends v5 headers dynamically, and builds JS v3 SDK bridge URLs", async () => {
		const prevId = process.env.CASHFREE_PG_APP_ID;
		const prevSec = process.env.CASHFREE_PG_SECRET_KEY;
		try {
			process.env.CASHFREE_PG_APP_ID = "prod_client_id";
			process.env.CASHFREE_PG_SECRET_KEY = "cfsk_ma_prod_dynamic_secret";

			const service = new CashfreeService();
			const mock = new MockAxiosClient();
			(service as any).apiClient = mock;

			const res = await service.createOrder({
				amount: 588.82,
				userId: "user-abc-123",
				phone: "+91 98765 43210",
				email: "advisor@fintekpro.com",
				name: "Sangram Mohanty",
				returnUrl:
					"https://partner.fintekpro.com/agent/knowledge-hub/certifications?nismOrder=NISM-777",
			});

			expect(res.success).toBe(true);
			expect(res.paymentSessionId).toBe("session_live_xyz_123");
			expect(res.cashfreeOrderId).toBe("294857293");
			expect(res.paymentUrl).toContain(
				"/api/payments/cashfree/checkout?session_id=session_live_xyz_123",
			);
			expect(res.paymentUrl).toContain("mode=production");

			expect(mock.lastRequest?.baseURL).toBe("https://api.cashfree.com/pg");
			expect(mock.lastRequest?.headers["x-api-version"]).toBe("2025-01-01");
			expect(mock.lastRequest?.headers["x-client-id"]).toBe("prod_client_id");
			expect(mock.lastRequest?.body.customer_details.customer_phone).toBe(
				"9876543210",
			);
			expect(mock.lastRequest?.body.order_meta.return_url).toBe(
				"https://partner.fintekpro.com/agent/knowledge-hub/certifications?nismOrder=NISM-777&order_id={order_id}",
			);

			const html = service.renderHostedCheckoutHtml({
				paymentSessionId: "session_live_xyz_123",
				orderId: res.orderId,
				mode: "production",
			});
			expect(html).toContain("https://sdk.cashfree.com/js/v3/cashfree.js");
			expect(html).toContain('/api/payments/cashfree/checkout-init.js');
			expect(html).toContain('data-session-id="session_live_xyz_123"');
		} finally {
			if (prevId === undefined) delete process.env.CASHFREE_PG_APP_ID;
			else process.env.CASHFREE_PG_APP_ID = prevId;
			if (prevSec === undefined) delete process.env.CASHFREE_PG_SECRET_KEY;
			else process.env.CASHFREE_PG_SECRET_KEY = prevSec;
		}
	});

	it("verifies Cashfree webhook HMAC using timestamp+rawBody (no dot) with 5-minute replay guard", () => {
		const prevSec = process.env.CASHFREE_PG_SECRET_KEY;
		process.env.CASHFREE_PG_SECRET_KEY = "cfsk_ma_test_webhook_secret";
		try {
			const service = new CashfreeService();
			const ts = String(Date.now());
			const rawBody = JSON.stringify({
				type: "PAYMENT_SUCCESS_WEBHOOK",
				data: {
					order: { order_id: "order_123" },
					payment: { payment_status: "SUCCESS", cf_payment_id: 991122 },
				},
			});

			const officialSig = crypto
				.createHmac("sha256", process.env.CASHFREE_PG_SECRET_KEY)
				.update(`${ts}${rawBody}`)
				.digest("base64");
			expect(service.verifyWebhookSignature(officialSig, rawBody, ts)).toBe(
				true,
			);

			// Dotted payload must fail
			const legacyDottedSig = crypto
				.createHmac("sha256", process.env.CASHFREE_PG_SECRET_KEY)
				.update(`${ts}.${rawBody}`)
				.digest("base64");
			expect(
				service.verifyWebhookSignature(legacyDottedSig, rawBody, ts),
			).toBe(false);

			// Replay > 5 minutes old must fail
			const expiredTs = String(Date.now() - 10 * 60 * 1000);
			const expiredSig = crypto
				.createHmac("sha256", process.env.CASHFREE_PG_SECRET_KEY)
				.update(`${expiredTs}${rawBody}`)
				.digest("base64");
			expect(
				service.verifyWebhookSignature(expiredSig, rawBody, expiredTs),
			).toBe(false);

			expect(
				buildCashfreeHostedCheckoutBridgeUrl(
					"https://fintekpro.com/",
					"sess_1",
					"ord_1",
					"PRODUCTION",
				),
			).toBe(
				"https://fintekpro.com/api/payments/cashfree/checkout?session_id=sess_1&order_id=ord_1&mode=production",
			);
		} finally {
			if (prevSec === undefined) delete process.env.CASHFREE_PG_SECRET_KEY;
			else process.env.CASHFREE_PG_SECRET_KEY = prevSec;
		}
	});
});
