/**
 * Transaction Automation Engine
 *
 * Routes all financial orders through the correct instrument gateway.
 * Enforces KYC gate, API readiness gate, and fires parallel admin notifications
 * for any back-office tasks that should not block the client.
 *
 * Design:
 *  - Client always gets a response (ORDER_CONFIRMED, ORDER_QUEUED, or GATEWAY_UNAVAILABLE) < 3s
 *  - If a gateway is not configured → "Coming Soon" + admin is notified in parallel
 *  - If commission % is missing → order placed at 0%, admin notified
 *  - If value > ₹10L → high-value alert fired in parallel
 *  - Admin/agent are never on the critical path for a client transaction
 */

import crypto from "crypto";
import { logger } from "../logger";
import { checkGateway, type InstrumentType } from "./api-gateway-readiness";
import {
	notifyGatewayNotConfigured,
	notifySetCommission,
	notifyHighValueTransaction,
} from "./admin-parallel-notifier";
import { getUserKYCLevel } from "../middleware/kyc-level-gate";
import { telemetryBus } from "./engine-telemetry-bus";
import { db } from "../db";
import * as schema from "@shared/schema";
import { eq, and } from "drizzle-orm";

const HIGH_VALUE_THRESHOLD_INR = 1_000_000; // ₹10 Lakh
const MAX_SINGLE_ORDER_INR = 25_000_000; // ₹2.5 Cr fat-finger cap without secondary approval
const ENGINE_VERSION = "transaction-automation-v1.1.0";

export type OrderStatus =
	| "SUBMITTED" // Successfully sent to gateway
	| "QUEUED" // Accepted locally, will be sent when gateway is ready
	| "GATEWAY_UNAVAILABLE" // Gateway not configured (coming soon or missing keys)
	| "KYC_REQUIRED" // User does not have required KYC level
	| "FAILED"; // Gateway rejected the order

export interface OrderRequest {
	userId: string;
	/** Agent or partner placing order on behalf of client */
	agentId?: string;
	partnerId?: string;
	instrumentType: InstrumentType;
	/** Amount in INR */
	amountInr?: number;
	/** Payload forwarded as-is to the gateway */
	gatewayPayload: Record<string, unknown>;
	/** Required KYC level for this instrument (default: '1') */
	requiredKycLevel?: "1" | "2";
	/** Mandatory idempotency key to prevent duplicate execution on retries */
	idempotencyKey?: string;
	/** Explicit user/advisor confirmation token for high-value orders */
	advisorApprovalId?: string;
}

export interface OrderResult {
	status: OrderStatus;
	orderId?: string;
	gatewayOrderId?: string;
	idempotencyKey?: string;
	engine_version?: string;
	calculation_timestamp?: string;
	message: string;
	/** Human-friendly message for the client UI */
	clientMessage: string;
	/** If GATEWAY_UNAVAILABLE, whether this is a coming-soon feature */
	comingSoon?: boolean;
	/** Instrument-specific gateway that would handle this order */
	provider?: string;
}

class TransactionAutomationEngine {
	private readonly recentIdempotency = new Map<string, { result: OrderResult; expiresAt: number }>();

	/**
	 * Submit an order. Returns immediately with a result.
	 * Admin/agent notifications are fired asynchronously — never on the critical path.
	 */
	async submitOrder(request: OrderRequest): Promise<OrderResult> {
		const t0 = Date.now();
		const {
			userId,
			agentId,
			partnerId,
			instrumentType,
			amountInr,
			gatewayPayload,
			requiredKycLevel = "1",
		} = request;

		const idempotencyKey =
			request.idempotencyKey ||
			`tx_${crypto.createHash("sha256").update(`${userId}:${instrumentType}:${amountInr ?? 0}:${JSON.stringify(gatewayPayload)}`).digest("hex").slice(0, 24)}`;

		const cached = this.recentIdempotency.get(idempotencyKey);
		if (cached && cached.expiresAt > Date.now()) {
			return cached.result;
		}

		// ── 0. Pre-trade fat-finger & high-value approval guard ──────────────────
		if (amountInr !== undefined && (!Number.isFinite(amountInr) || amountInr <= 0)) {
			return {
				status: "FAILED",
				idempotencyKey,
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				message: "Invalid order amount: amountInr must be positive and finite.",
				clientMessage: "Order amount must be greater than zero.",
			};
		}
		if (amountInr && amountInr > MAX_SINGLE_ORDER_INR && !request.advisorApprovalId) {
			return {
				status: "FAILED",
				idempotencyKey,
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				message: `Order exceeds single-order fat-finger cap (₹${MAX_SINGLE_ORDER_INR.toLocaleString("en-IN")}) without advisorApprovalId.`,
				clientMessage: "High-value orders require explicit advisor/2FA approval before submission.",
			};
		}

		// ── 1. Fail-Closed KYC Gate ──────────────────────────────────────────────
		try {
			const { level } = await getUserKYCLevel(userId);
			const levelNum = Number.parseInt(String(level), 10);
			const requiredNum = Number.parseInt(requiredKycLevel, 10);
			if (!Number.isFinite(levelNum) || !Number.isFinite(requiredNum) || levelNum < requiredNum) {
				return {
					status: "KYC_REQUIRED",
					idempotencyKey,
					engine_version: ENGINE_VERSION,
					calculation_timestamp: new Date().toISOString(),
					message: `KYC Level ${requiredKycLevel} required for ${instrumentType} transactions.`,
					clientMessage: `Please complete your KYC verification before investing in ${instrumentType.replace(/_/g, " ")}.`,
				};
			}
		} catch (kycErr) {
			logger.error(
				"[TransactionEngine] KYC verification check failed — blocking order (fail-closed)",
				{
					event: "KYC_CHECK_FAILED_CLOSED",
					error_code: "KYC_CHECK_FAILED",
					retryable: true,
					user_id: userId,
					instrumentType,
					error: kycErr instanceof Error ? kycErr.message : String(kycErr),
				},
			);
			return {
				status: "KYC_REQUIRED",
				idempotencyKey,
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				message: "Unable to verify KYC status right now; order blocked per compliance fail-closed policy.",
				clientMessage: "We could not verify your KYC status at the moment. Please retry shortly.",
			};
		}

		// ── 2. Gateway Readiness Gate ─────────────────────────────────────────────
		const gateway = checkGateway(instrumentType);

		if (!gateway.ready) {
			// Fire admin notification in background — never blocks client
			notifyGatewayNotConfigured({
				instrumentType,
				provider: gateway.provider,
				missingKeys: gateway.missingKeys,
				comingSoon: gateway.comingSoon,
				affectedUserId: userId,
				adminNote: gateway.adminNote,
			});

			return {
				status: "GATEWAY_UNAVAILABLE",
				message: gateway.comingSoon
					? `${instrumentType} gateway is coming soon.`
					: `${instrumentType} gateway is not configured.`,
				clientMessage: gateway.clientMessage,
				comingSoon: gateway.comingSoon,
				provider: gateway.provider,
			};
		}

		// ── 3. Submit to appropriate gateway ─────────────────────────────────────
		let result: OrderResult;
		try {
			result = await this.dispatchToGateway(
				instrumentType,
				gateway.provider,
				{ ...gatewayPayload, idempotencyKey },
				userId,
			);
			result.idempotencyKey = idempotencyKey;
			result.engine_version = ENGINE_VERSION;
			result.calculation_timestamp = new Date().toISOString();
		} catch (err) {
			logger.error("[TransactionEngine] Gateway dispatch failed", {
				event:          "GATEWAY_DISPATCH_FAILED",
				error_code:     "GATEWAY_DISPATCH_FAILED",
				retryable:      true,
				instrumentType,
				provider:       gateway.provider,
				user_id:        userId,
				latency_ms:     Date.now() - t0,
				status:         "error",
				message:        err instanceof Error ? err.message : String(err),
			});
			telemetryBus.report({
				engineId: "transaction-automation-engine",
				engineName: "Transaction Automation Engine",
				category: "Transaction",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: 0,
				itemsProcessed: 1,
				errorCount: 1,
			});
			return {
				status: "FAILED",
				idempotencyKey,
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				message: `Order submission failed: ${err instanceof Error ? err.message : "Unknown error"}`,
				clientMessage:
					"Your order could not be submitted. Please try again or contact support.",
				provider: gateway.provider,
			};
		}

		if (this.recentIdempotency.size >= 5000) {
			const firstKey = this.recentIdempotency.keys().next().value;
			if (firstKey) this.recentIdempotency.delete(firstKey);
		}
		this.recentIdempotency.set(idempotencyKey, { result, expiresAt: Date.now() + 5 * 60 * 1000 });

		telemetryBus.report({
			engineId: "transaction-automation-engine",
			engineName: "Transaction Automation Engine",
			category: "Transaction",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: result.status === "SUBMITTED" || result.status === "QUEUED" ? 100 : 40,
			itemsProcessed: 1,
			errorCount: result.status === "FAILED" ? 1 : 0,
		});

		// ── 4. Post-submission parallel notifications (never blocks client) ───────
		if (result.status === "SUBMITTED" || result.status === "QUEUED") {
			// High-value alert
			if (amountInr && amountInr >= HIGH_VALUE_THRESHOLD_INR) {
				notifyHighValueTransaction({
					userId,
					orderId: result.orderId ?? "unknown",
					amount: amountInr,
					instrumentType,
					agentId,
				});
			}

			// Commission check — notify admin if commission is not configured for this partner
			if (partnerId) {
				this.checkCommissionConfig(
					partnerId,
					instrumentType,
					result.orderId ?? "unknown",
				).catch(() => {});
			}
		}

		return result;
	}

	private async dispatchToGateway(
		instrumentType: InstrumentType,
		provider: string,
		payload: Record<string, any>,
		userId: string,
	): Promise<OrderResult> {
		switch (provider) {
			case "iris_kfintech": {
				// Import Iris/KFintech service dynamically to avoid circular deps
				const { irisKfintechService } = await import("./iris-kfintech-service");
				const response = await irisKfintechService.placeOrder({
					...payload,
					userId,
				});
				return {
					status: response.success ? "SUBMITTED" : "FAILED",
					orderId: response.orderId,
					gatewayOrderId: response.gatewayOrderId,
					message:
						response.message ??
						(response.success
							? "Order submitted to KFintech (Iris)."
							: "KFintech order failed."),
					clientMessage: response.success
						? "Your order has been submitted and is being processed."
						: `Order failed: ${response.message ?? "Please try again."}`,
					provider,
				};
			}

			case "alpaca": {
				const { alpacaBrokerService } = await import("./alpaca-broker-service");
				const response = await alpacaBrokerService.createOrder({
					...payload,
					userId,
				});
				return {
					status: response.id ? "SUBMITTED" : "FAILED",
					orderId: response.id,
					gatewayOrderId: response.id,
					message: response.id
						? "Order submitted to Alpaca."
						: "Alpaca order failed.",
					clientMessage: response.id
						? "Your US stock order has been submitted."
						: "Order failed. Please try again.",
					provider,
				};
			}

			case "bse_star": {
				// BSE STAR MF / Bond / FD orders
				const { bseUccService } = await import("./bse-ucc-service");
				const response = await bseUccService.placeOrder({
					...payload,
					userId,
				});
				return {
					status: response.success ? "SUBMITTED" : "FAILED",
					orderId: response.orderId,
					gatewayOrderId: response.gatewayRef,
					message:
						response.message ??
						(response.success
							? "Order submitted to BSE STAR."
							: "BSE STAR order failed."),
					clientMessage: response.success
						? "Your order has been submitted to BSE STAR and is being processed."
						: `Order failed: ${response.message ?? "Please try again."}`,
					provider,
				};
			}

			case "iifl": {
				// Should never reach here since iifl is marked comingSoon in the gateway config
				return {
					status: "GATEWAY_UNAVAILABLE",
					message: "IIFL gateway is coming soon.",
					clientMessage:
						"Indian stock trading is coming soon. We are finalising our partnership with IIFL Securities.",
					comingSoon: true,
					provider,
				};
			}

			default: {
				// Unknown provider — treat as gateway unavailable
				logger.error("[TransactionEngine] No dispatch handler for provider", {
					provider,
					instrumentType,
				});
				return {
					status: "GATEWAY_UNAVAILABLE",
					message: `No handler for provider: ${provider}`,
					clientMessage:
						"This service is temporarily unavailable. Please try again later.",
					provider,
				};
			}
		}
	}

	/** Check commission config and notify admin if missing — fire-and-forget */
	private async checkCommissionConfig(
		partnerId: string,
		instrumentType: string,
		orderId: string,
	): Promise<void> {
		try {
			const [commission] = await db
				.select()
				.from(schema.commissionConfig)
				.where(
					and(
						eq(schema.commissionConfig.partnerId, partnerId),
						eq(schema.commissionConfig.productType, instrumentType),
					),
				)
				.limit(1);

			if (!commission || commission.commissionRate === null) {
				// Find partner name for readable notification
				const [partner] = await db
					.select({ name: schema.partners.businessName })
					.from(schema.partners)
					.where(eq(schema.partners.userId, partnerId))
					.limit(1);

				notifySetCommission({
					partnerId,
					partnerName: partner?.name ?? partnerId,
					instrumentType,
					orderId,
				});
			}
		} catch (err) {
			// Non-fatal — commission check should never block order
			logger.warn("[TransactionEngine] Commission check failed", {
				event:          "COMMISSION_CHECK_FAILED",
				error_code:     "COMMISSION_CHECK_FAILED",
				retryable:      false,
				partnerId,
				instrumentType,
				message:        err instanceof Error ? (err as Error).message : String(err),
			});
		}
	}
}

export const transactionAutomationEngine = new TransactionAutomationEngine();
