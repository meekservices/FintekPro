/* eslint-disable no-console */
import axios, { AxiosInstance, AxiosRequestConfig } from "axios";
import crypto from "crypto";
import { getAppBaseUrl } from "./utils/app-url";
import {
	appendCashfreeReturnOrderPlaceholder,
	buildCashfreeHostedCheckoutBridgeUrl,
	getCashfreePGAppId,
	getCashfreePGBaseUrl,
	getCashfreePGEnvironment,
	getCashfreePGSecretKey,
	getCashfreeSecureIDAppId,
	getCashfreeSecureIDBaseUrl,
	getCashfreeSecureIDSecretKey,
	hasCashfreePGCredentials,
	hasCashfreeSecureIDCredentials,
} from "./utils/cashfree-config";

export interface CashfreePaymentRequest {
	amount: number;
	userId: string;
	phone?: string;
	name?: string;
	email?: string;
	returnUrl?: string;
	orderNote?: string;
	terminalId?: string;
}

export interface CashfreeOrderResponse {
	success: boolean;
	orderId?: string;
	cashfreeOrderId?: string;
	paymentSessionId?: string;
	paymentUrl?: string;
	environment?: "PRODUCTION" | "SANDBOX";
	message?: string;
	/** HTTP status code from Cashfree — undefined means a network/transport error (no response received) */
	statusCode?: number;
	/** 'business' = Cashfree rejected the request (4xx), 'network' = transport/5xx failure */
	errorType?: "business" | "network";
}

export interface CashfreeOrderStatus {
	orderId: string;
	orderStatus: string;
	orderAmount: number;
	transactionId?: string;
	paymentMethod?: string;
}

function sanitizeCustomerId(rawUserId: string): string {
	const cleaned = rawUserId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
	return cleaned.length >= 3 ? cleaned : `cust_${cleaned || "guest"}`;
}

function sanitizeCustomerPhone(rawPhone?: string): string {
	const digits = (rawPhone || "").replace(/\D/g, "");
	if (digits.length >= 10) {
		return digits.slice(-10);
	}
	return "9999999999";
}

function escapeHtmlAttr(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

export class CashfreeService {
	private apiClient: AxiosInstance;

	constructor() {
		const appId = getCashfreePGAppId();
		const secretKey = getCashfreePGSecretKey();

		if (!appId || !secretKey) {
			console.warn(
				"⚠️ Cashfree PG credentials (CASHFREE_PG_APP_ID, CASHFREE_PG_SECRET_KEY) not yet loaded at module init — will resolve dynamically per request.",
			);
		}

		// Create axios instance; baseURL and headers are also supplied dynamically per request
		// so asynchronous secret bootstrap / secret rotation works without server restart.
		this.apiClient = axios.create({
			baseURL: getCashfreePGBaseUrl(),
			timeout: 15000,
			headers: {
				"x-client-id": appId,
				"x-client-secret": secretKey,
				"x-api-version": "2025-01-01",
				"Content-Type": "application/json",
				Accept: "application/json",
			},
		});
	}

	/**
	 * Build fresh request config with latest PG credentials & baseURL.
	 *
	 * Purpose: Support async GCP Secret Manager bootstrap and secret rotation without stale constructor state.
	 * Inputs: None (reads via cashfree-config).
	 * Outputs: AxiosRequestConfig with `baseURL` and Cashfree v5 (`2025-01-01`) headers.
	 * Edge cases: Safe even when credentials are injected after module import.
	 */
	private getPGRequestConfig(): AxiosRequestConfig {
		return {
			baseURL: getCashfreePGBaseUrl(),
			headers: {
				"x-client-id": getCashfreePGAppId(),
				"x-client-secret": getCashfreePGSecretKey(),
				"x-api-version": "2025-01-01",
				"Content-Type": "application/json",
				Accept: "application/json",
			},
		};
	}

	/**
	 * Check if Payment Gateway has valid credentials configured.
	 */
	hasValidCredentials(): boolean {
		return hasCashfreePGCredentials();
	}

	/**
	 * Generate a cryptographically random unique order ID (ESM-safe, no CommonJS `require`).
	 */
	generateOrderId(): string {
		const nano = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
		return `order_${Date.now()}_${nano}`;
	}

	/**
	 * Create a new Cashfree Payment Gateway order (v5 `2025-01-01` compliant).
	 *
	 * Purpose: Initialize a Cashfree PG order and return both `paymentSessionId` (for JS SDK v3)
	 *          and `paymentUrl` (self-hosted JS SDK v3 checkout bridge for redirect/popup callers).
	 * Inputs: CashfreePaymentRequest (`amount`, `userId`, contact fields, optional `returnUrl`).
	 * Outputs: CashfreeOrderResponse with `orderId`, `paymentSessionId`, `paymentUrl`, `statusCode`, `errorType`.
	 * Edge cases: Preserves existing query parameters on `returnUrl` without double-`?`; classifies 4xx vs 5xx/network errors accurately for PhonePe failover.
	 */
	async createOrder(
		paymentRequest: CashfreePaymentRequest,
	): Promise<CashfreeOrderResponse> {
		try {
			const orderId = this.generateOrderId();
			const appBaseUrl = getAppBaseUrl();
			const baseReturnUrl =
				paymentRequest.returnUrl ||
				`${appBaseUrl}/api/payments/cashfree/callback`;
			const formattedReturnUrl =
				appendCashfreeReturnOrderPlaceholder(baseReturnUrl);
			const environment = getCashfreePGEnvironment();
			const roundedAmount = Math.round(Number(paymentRequest.amount) * 100) / 100;

			const requestBody: Record<string, unknown> = {
				order_amount: roundedAmount,
				order_currency: "INR",
				order_id: orderId,
				customer_details: {
					customer_id: sanitizeCustomerId(paymentRequest.userId),
					customer_phone: sanitizeCustomerPhone(paymentRequest.phone),
					customer_email:
						paymentRequest.email?.trim() ||
						`${sanitizeCustomerId(paymentRequest.userId)}@fintekpro.com`,
					customer_name: (paymentRequest.name || "Customer").trim().slice(0, 80),
				},
				order_meta: {
					return_url: formattedReturnUrl,
					notify_url: `${appBaseUrl.replace(/\/$/, "")}/api/payments/cashfree/webhook`,
				},
			};

			if (paymentRequest.orderNote) {
				requestBody.order_note = paymentRequest.orderNote.slice(0, 200);
			}
			if (paymentRequest.terminalId) {
				requestBody.terminal_id = paymentRequest.terminalId;
			}

			console.log("Creating Cashfree v5 order:", {
				orderId,
				amount: roundedAmount,
				environment,
			});

			const response = await this.apiClient.post(
				"/orders",
				requestBody,
				this.getPGRequestConfig(),
			);

			if (response.data?.payment_session_id) {
				const resolvedOrderId: string = response.data.order_id || orderId;
				const paymentSessionId: string = response.data.payment_session_id;
				const paymentUrl = buildCashfreeHostedCheckoutBridgeUrl(
					appBaseUrl,
					paymentSessionId,
					resolvedOrderId,
					environment,
				);

				return {
					success: true,
					orderId: resolvedOrderId,
					cashfreeOrderId: response.data.cf_order_id
						? String(response.data.cf_order_id)
						: undefined,
					paymentSessionId,
					paymentUrl,
					environment,
					message: "Order created successfully",
				};
			}
			throw new Error("Cashfree response missing payment_session_id");
		} catch (error: any) {
			const errorData = error.response?.data;
			const statusCode: number | undefined = error.response?.status;
			console.error("Cashfree v5 order creation error:", {
				status: statusCode,
				code: errorData?.code,
				type: errorData?.type,
				message: errorData?.message || error.message,
			});

			let userMessage = "Failed to create order";
			if (statusCode === 401 || statusCode === 403) {
				userMessage =
					"Payment gateway authentication failed. Please verify Cashfree API credentials and environment.";
			} else if (errorData?.message) {
				userMessage = errorData.message;
			} else if (error.message) {
				userMessage = error.message;
			}

			// Auth/credential misconfiguration (401/403) or network/5xx should allow PhonePe failover
			const isGatewayOrAuthOutage =
				statusCode === undefined ||
				statusCode === 401 ||
				statusCode === 403 ||
				statusCode === 429 ||
				statusCode >= 500;

			return {
				success: false,
				message: userMessage,
				statusCode,
				errorType: isGatewayOrAuthOutage ? "network" : "business",
			};
		}
	}

	/**
	 * Render CSP-compliant HTML for the Cashfree JS v3 Hosted Checkout bridge.
	 *
	 * Purpose: Launch Cashfree v3 Hosted Checkout (`sdk.cashfree.com/js/v3/cashfree.js`)
	 *          using an external self-hosted initializer script so strict CSP (`script-src 'self' https://sdk.cashfree.com`)
	 *          works without `'unsafe-inline'`.
	 * Inputs: paymentSessionId, optional orderId, mode ("production" | "sandbox").
	 * Outputs: Complete HTML5 document string.
	 * Edge cases: HTML-escapes all attributes to prevent reflected XSS.
	 */
	renderHostedCheckoutHtml(params: {
		paymentSessionId: string;
		orderId?: string;
		mode?: "production" | "sandbox";
	}): string {
		const resolvedMode =
			params.mode ||
			(getCashfreePGEnvironment() === "PRODUCTION" ? "production" : "sandbox");
		const safeSession = escapeHtmlAttr(params.paymentSessionId.trim());
		const safeOrder = escapeHtmlAttr((params.orderId || "").trim());
		const safeMode = resolvedMode === "sandbox" ? "sandbox" : "production";

		return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FintekPro Secure Payment — Cashfree Checkout</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0f172a; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .card { max-width: 420px; width: 90%; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 28px 24px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.35); }
    .spinner { width: 36px; height: 36px; margin: 0 auto 16px; border: 3px solid #334155; border-top-color: #10b981; border-radius: 50%; animation: spin 0.8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    h1 { font-size: 17px; margin: 0 0 8px; font-weight: 700; }
    p { font-size: 13px; color: #94a3b8; margin: 0; line-height: 1.5; }
    .err { color: #fca5a5; margin-top: 12px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="spinner" id="cf-spinner"></div>
    <h1>Redirecting to Cashfree Secure Checkout…</h1>
    <p>UPI, Cards (RBI Tokenized), NetBanking &amp; Wallets${safeOrder ? ` · Order ${safeOrder}` : ""}</p>
    <p class="err" id="cf-error"></p>
  </div>
  <script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>
  <script
    id="cf-launcher"
    src="/api/payments/cashfree/checkout-init.js"
    data-session-id="${safeSession}"
    data-mode="${safeMode}"
  ></script>
</body>
</html>`;
	}

	/**
	 * Return external JS initializer for the Cashfree v3 SDK bridge page (avoids inline script CSP violations).
	 */
	getHostedCheckoutInitScript(): string {
		return `(function () {
  var el = document.getElementById("cf-launcher");
  var errEl = document.getElementById("cf-error");
  var spinEl = document.getElementById("cf-spinner");
  function fail(msg) {
    if (spinEl) spinEl.style.display = "none";
    if (errEl) {
      errEl.textContent = msg;
      errEl.style.display = "block";
    }
  }
  if (!el) return fail("Missing checkout launcher configuration.");
  var sessionId = el.getAttribute("data-session-id");
  var mode = el.getAttribute("data-mode") === "sandbox" ? "sandbox" : "production";
  if (!sessionId) return fail("Missing Cashfree payment_session_id.");
  if (typeof window.Cashfree !== "function") {
    return fail("Unable to load Cashfree Secure SDK. Please check your connection and retry.");
  }
  try {
    var cf = window.Cashfree({ mode: mode });
    cf.checkout({ paymentSessionId: sessionId, redirectTarget: "_self" }).then(function (result) {
      if (result && result.error) {
        fail(result.error.message || "Payment checkout could not be opened.");
      }
    });
  } catch (e) {
    fail(e && e.message ? e.message : "Failed to launch Cashfree Checkout.");
  }
})();`;
	}

	/**
	 * Create a payment session (for mobile/headless SDK flows)
	 */
	async createPaymentSession(
		orderId: string,
	): Promise<{ success: boolean; sessionId?: string; message?: string }> {
		try {
			const response = await this.apiClient.post(
				`/orders/${encodeURIComponent(orderId)}/sessions`,
				{},
				this.getPGRequestConfig(),
			);
			return {
				success: true,
				sessionId: response.data.payment_session_id,
				message: "Session created successfully",
			};
		} catch (error: any) {
			console.error(
				"Cashfree session creation error:",
				error.response?.data || error.message,
			);
			return {
				success: false,
				message: error.response?.data?.message || error.message,
			};
		}
	}

	/**
	 * Fetch order status from Cashfree PG v5.
	 */
	async getOrderStatus(orderId: string): Promise<CashfreeOrderStatus | null> {
		try {
			const response = await this.apiClient.get(
				`/orders/${encodeURIComponent(orderId)}`,
				this.getPGRequestConfig(),
			);

			if (response.data) {
				return {
					orderId: response.data.order_id,
					orderStatus: response.data.order_status,
					orderAmount: response.data.order_amount,
					transactionId: response.data.cf_order_id
						? String(response.data.cf_order_id)
						: undefined,
					paymentMethod: response.data.payment_method,
				};
			}

			return null;
		} catch (error: any) {
			console.error(
				"Cashfree order status error:",
				error.response?.data || error.message,
			);
			return null;
		}
	}

	/**
	 * Fetch all payment attempts for an order.
	 */
	async fetchPaymentsForOrder(orderId: string): Promise<any[]> {
		try {
			const response = await this.apiClient.get(
				`/orders/${encodeURIComponent(orderId)}/payments`,
				this.getPGRequestConfig(),
			);
			return response.data || [];
		} catch (error: any) {
			console.error(
				"Cashfree fetch payments error:",
				error.response?.data || error.message,
			);
			return [];
		}
	}

	/**
	 * Create a refund on an existing Cashfree order.
	 */
	async createRefund(
		orderId: string,
		refundAmount: number,
		refundId?: string,
		refundNote?: string,
	): Promise<any> {
		try {
			const payload = {
				refund_amount: refundAmount,
				refund_id: refundId || `ref_${Date.now()}`,
				refund_note: refundNote,
			};
			const response = await this.apiClient.post(
				`/orders/${orderId}/refunds`,
				payload,
				this.getPGRequestConfig(),
			);
			return { success: true, data: response.data };
		} catch (error: any) {
			console.error(
				"Cashfree refund error:",
				error.response?.data || error.message,
			);
			return {
				success: false,
				message: error.response?.data?.message || error.message,
			};
		}
	}

	/**
	 * Fetch settlements
	 */
	async getSettlements(orderId?: string): Promise<any[]> {
		try {
			const path = orderId
				? `/settlements?order_id=${encodeURIComponent(orderId)}`
				: "/settlements";
			const response = await this.apiClient.get(path, this.getPGRequestConfig());
			return response.data || [];
		} catch (error: any) {
			console.error(
				"Cashfree settlements error:",
				error.response?.data || error.message,
			);
			return [];
		}
	}

	/**
	 * Fetch reconciliation report
	 */
	async getReconciliation(params: {
		from: string;
		to: string;
		contentType?: string;
	}): Promise<any> {
		try {
			const response = await this.apiClient.post(
				"/recon",
				params,
				this.getPGRequestConfig(),
			);
			return response.data;
		} catch (error: any) {
			console.error(
				"Cashfree reconciliation error:",
				error.response?.data || error.message,
			);
			return null;
		}
	}

	/**
	 * Verify Cashfree PG webhook signature (HMAC-SHA256, constant-time, replay-window protected).
	 *
	 * Purpose: Authenticate incoming Cashfree webhooks using Cashfree's official
	 *          `Base64(HMAC_SHA256(timestamp + rawBody, secretKey))` specification.
	 * Inputs: `signature` (`x-webhook-signature`), `rawBody` (exact UTF-8 string), `timestamp` (`x-webhook-timestamp`).
	 * Outputs: Boolean true iff timestamp is within 5-minute window and HMAC matches in constant time.
	 * Edge cases: Rejects missing secret/headers or replay timestamps older than 5 minutes.
	 */
	verifyWebhookSignature(
		signature: string,
		rawBody: string,
		timestamp: string,
	): boolean {
		try {
			const secretKey = getCashfreePGSecretKey();
			if (!secretKey || !signature || !timestamp) {
				return false;
			}
			const parsedTs = Number(timestamp);
			if (!Number.isFinite(parsedTs)) {
				return false;
			}
			// Cashfree sends Unix milliseconds (or seconds in legacy hooks) — enforce 5-min replay window
			const tsMs = parsedTs > 1e12 ? parsedTs : parsedTs * 1000;
			if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
				console.warn(
					"Cashfree webhook rejected: timestamp outside 5-minute replay window",
				);
				return false;
			}

			// Official Cashfree PG v3/v5 webhook signature concatenates timestamp + rawBody (NO dot separator)
			const computedSignature = crypto
				.createHmac("sha256", secretKey)
				.update(`${timestamp}${rawBody}`)
				.digest("base64");

			const sigBuf = Buffer.from(signature.trim(), "utf8");
			const expBuf = Buffer.from(computedSignature, "utf8");
			return (
				sigBuf.length === expBuf.length &&
				crypto.timingSafeEqual(sigBuf, expBuf)
			);
		} catch (error) {
			console.error("Webhook signature verification failed:", error);
			return false;
		}
	}

	/**
	 * Penny drop bank verification — uses Cashfree Secure ID (VRS) credentials & baseUrl.
	 */
	async verifyBankAccount(
		accountNumber: string,
		ifsc: string,
		accountHolderName: string,
	): Promise<BankVerificationResult> {
		if (!hasCashfreeSecureIDCredentials()) {
			throw new Error("Cashfree Secure ID credentials not configured.");
		}

		try {
			const verificationUrl = `${getCashfreeSecureIDBaseUrl()}/bank-account/sync`;

			const requestBody = {
				bank_account: accountNumber,
				ifsc: ifsc.toUpperCase(),
				name: accountHolderName,
			};

			const response = await axios.post(verificationUrl, requestBody, {
				headers: {
					"x-client-id": getCashfreeSecureIDAppId(),
					"x-client-secret": getCashfreeSecureIDSecretKey(),
					"Content-Type": "application/json",
				},
				timeout: 30000,
			});

			const data = response.data;

			if (
				data.account_status === "VALID" ||
				data.status === "SUCCESS" ||
				data.verification_status === "SUCCESS"
			) {
				const verifiedName = data.name_at_bank || data.registered_name || "";
				const nameMatchScore = this.calculateNameMatchScore(
					accountHolderName,
					verifiedName,
				);

				return {
					success: true,
					verified: true,
					accountExists: true,
					verifiedName,
					nameMatchScore,
					accountStatus: "active",
					transactionId: data.reference_id
						? String(data.reference_id)
						: data.transaction_id,
					message: "Bank account verified successfully",
				};
			}

			return {
				success: false,
				verified: false,
				accountExists: false,
				message: data.message || "Verification failed",
			};
		} catch (error: any) {
			console.error(
				"Cashfree bank verification error:",
				error.response?.data || error.message,
			);
			return {
				success: false,
				verified: false,
				accountExists: false,
				message: error.response?.data?.message || error.message || "Verification service error",
			};
		}
	}

	private calculateNameMatchScore(name1: string, name2: string): number {
		if (!name1 || !name2) return 0;
		const normalize = (str: string) =>
			str
				.toUpperCase()
				.replace(/[^A-Z0-9\s]/g, "")
				.replace(/\s+/g, " ")
				.trim();
		const n1 = normalize(name1);
		const n2 = normalize(name2);
		if (n1 === n2) return 100;

		const matrix = Array(n1.length + 1)
			.fill(null)
			.map(() => Array(n2.length + 1).fill(null));
		for (let i = 0; i <= n1.length; i++) matrix[i][0] = i;
		for (let j = 0; j <= n2.length; j++) matrix[0][j] = j;
		for (let i = 1; i <= n1.length; i++) {
			for (let j = 1; j <= n2.length; j++) {
				if (n1[i - 1] === n2[j - 1]) matrix[i][j] = matrix[i - 1][j - 1];
				else
					matrix[i][j] = Math.min(
						matrix[i - 1][j - 1] + 1,
						matrix[i][j - 1] + 1,
						matrix[i - 1][j] + 1,
					);
			}
		}
		const distance = matrix[n1.length][n2.length];
		const maxLength = Math.max(n1.length, n2.length);
		return Math.round(((maxLength - distance) / maxLength) * 100);
	}

	/**
	 * v5 Eligible eMandate initiation (ESM-safe, uses `crypto.randomBytes`).
	 */
	async createEMandate(
		userId: string,
		accountNumber: string,
		ifscCode: string,
		accountHolderName: string,
		maxAmount: number,
		frequency:
			| "DAILY"
			| "WEEKLY"
			| "MONTHLY"
			| "QUARTERLY"
			| "YEARLY" = "MONTHLY",
		startDate?: Date,
		endDate?: Date,
	): Promise<EMandateCreateResult> {
		if (!this.hasValidCredentials()) {
			throw new Error("Cashfree credentials not configured.");
		}

		try {
			const eMandateUrl = `${getCashfreePGBaseUrl()}/eligibility/emandate`;

			const mandateId = `mandate_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
			const start = startDate || new Date();
			const end =
				endDate || new Date(start.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);

			const requestBody = {
				mandate_id: mandateId,
				customer_id: sanitizeCustomerId(userId),
				mandate_amount: maxAmount,
				frequency,
				start_date: start.toISOString().split("T")[0],
				end_date: end.toISOString().split("T")[0],
				bank_account: {
					account_number: accountNumber,
					ifsc: ifscCode.toUpperCase(),
					account_holder_name: accountHolderName,
				},
				authorization_mode: "DEBIT_CARD",
				return_url: `${getAppBaseUrl()}/api/kyc/wizard/emandate-callback`,
			};

			const response = await axios.post(eMandateUrl, requestBody, {
				headers: {
					"x-client-id": getCashfreePGAppId(),
					"x-client-secret": getCashfreePGSecretKey(),
					"x-api-version": "2025-01-01",
					"Content-Type": "application/json",
				},
				timeout: 30000,
			});

			if (response.data.status === "SUCCESS" || response.data.mandate_url) {
				return {
					success: true,
					mandateId: response.data.mandate_id || mandateId,
					mandateUrl: response.data.mandate_url,
					status: "PENDING_AUTHORIZATION",
					message: "eMandate created",
				};
			}
			return {
				success: false,
				status: "FAILED",
				message: response.data.message || "eMandate creation failed",
			};
		} catch (error: any) {
			console.error(
				"Cashfree eMandate error:",
				error.response?.data || error.message,
			);
			return { success: false, status: "FAILED", message: error.message };
		}
	}

	async getEMandateStatus(mandateId: string): Promise<EMandateStatusResult> {
		try {
			const statusUrl = `${getCashfreePGBaseUrl()}/eligibility/emandate/${encodeURIComponent(mandateId)}`;
			const response = await axios.get(statusUrl, {
				headers: {
					"x-client-id": getCashfreePGAppId(),
					"x-client-secret": getCashfreePGSecretKey(),
					"x-api-version": "2025-01-01",
				},
				timeout: 15000,
			});
			return {
				success: true,
				mandateId: response.data.mandate_id,
				status: response.data.status || "PENDING",
				authorizationDate: response.data.authorization_date,
				expiryDate: response.data.end_date,
				maxAmount: response.data.mandate_amount,
				frequency: response.data.frequency,
			};
		} catch (error: any) {
			return { success: false, status: "UNKNOWN", message: error.message };
		}
	}

	async cancelEMandate(
		mandateId: string,
	): Promise<{ success: boolean; message: string }> {
		try {
			const cancelUrl = `${getCashfreePGBaseUrl()}/eligibility/emandate/${encodeURIComponent(mandateId)}/cancel`;
			await axios.post(
				cancelUrl,
				{},
				{
					headers: {
						"x-client-id": getCashfreePGAppId(),
						"x-client-secret": getCashfreePGSecretKey(),
						"x-api-version": "2025-01-01",
					},
					timeout: 15000,
				},
			);
			return { success: true, message: "eMandate cancelled successfully" };
		} catch (error: any) {
			return { success: false, message: error.message };
		}
	}
}

export interface BankVerificationResult {
	success: boolean;
	verified: boolean;
	accountExists: boolean;
	verifiedName?: string;
	nameMatchScore?: number;
	accountStatus?: "active" | "inactive" | "dormant";
	transactionId?: string;
	message?: string;
	errorCode?: string;
}

export interface EMandateCreateResult {
	success: boolean;
	mandateId?: string;
	mandateUrl?: string;
	status: "PENDING_AUTHORIZATION" | "ACTIVE" | "FAILED" | "CANCELLED";
	message?: string;
	errorCode?: string;
}

export interface EMandateStatusResult {
	success: boolean;
	mandateId?: string;
	status: "PENDING" | "ACTIVE" | "FAILED" | "CANCELLED" | "EXPIRED" | "UNKNOWN";
	authorizationDate?: string;
	expiryDate?: string;
	maxAmount?: number;
	frequency?: string;
	message?: string;
}

export const cashfreeService = new CashfreeService();
