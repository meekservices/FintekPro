import { randomUUID } from "crypto";
import { logger } from "../../logger";
import { db } from "../../db";
import { users, unifiedOrders, kycVault } from "@shared/schema";
import { eq } from "drizzle-orm";
import { irisTransactionEngine } from "../iris/irisTransactionEngine";
import { productEligibilityEngine } from "../products/productEligibilityEngine";
import { telemetryBus } from "../engine-telemetry-bus";

export class TransactionOrchestrator {
	/**
	 * Orchestrates the end-to-end flow for placing a new order
	 */
	async placeOrder(userId: string, orderPayload: any) {
		const t0 = Date.now();
		logger.info(
			`[TransactionOrchestrator] Initiating order for user ${userId}`,
			{ productType: orderPayload.productType },
		);

		try {
			const orderAmount = Number(orderPayload?.amount ?? 0);
			if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
				throw new Error("Order amount must be a positive finite number");
			}

			// 1. Get User Profile & Vault segment
			const [user] = await db
				.select()
				.from(users)
				.where(eq(users.id, userId))
				.limit(1);
			if (!user) throw new Error("User not found");
			if (!user.pan) throw new Error("User PAN is required for transactions");

			let netWorthCategory: "RETAIL" | "HNI" | "SHNI" = "RETAIL";
			try {
				const [vault] = await db
					.select({ netWorthBand: kycVault.netWorthBand, annualIncomeBand: kycVault.annualIncomeBand })
					.from(kycVault)
					.where(eq(kycVault.userId, userId))
					.limit(1);
				const band = `${vault?.netWorthBand || ""} ${vault?.annualIncomeBand || ""}`.toUpperCase();
				if (band.includes("5_CR") || band.includes("10_CR") || band.includes("SHNI") || band.includes("UHNI")) {
					netWorthCategory = "SHNI";
				} else if (band.includes("HNI") || band.includes("1_CR") || band.includes("50L")) {
					netWorthCategory = "HNI";
				}
			} catch {
				/* fallback to RETAIL if vault lookup fails */
			}

			// 2. Validate Eligibility
			const userProfile = {
				kycStatus: user.kycStatus || "UNVERIFIED",
				riskProfile: (user.riskTolerance || "MODERATE") as any,
				netWorthCategory: netWorthCategory as any,
			};

			const productProfile = {
				assetClass: orderPayload.productType,
				riskLevel: orderPayload.productRisk || "MEDIUM",
				minInvestment: orderAmount,
			};

			const eligibility = productEligibilityEngine.evaluateEligibility(
				userProfile,
				productProfile,
			);
			if (!eligibility.eligible) {
				logger.warn(`[TransactionOrchestrator] User ineligible for order`, {
					reasons: eligibility.reasons,
				});
				throw new Error(`Ineligible: ${eligibility.reasons.join(", ")}`);
			}

			// 3. Construct Final IRIS Payload
			const idempotencyKey =
				orderPayload.idempotencyKey ||
				`txo_${userId}_${Date.now()}_${randomUUID().slice(0, 8)}`;
			const irisPayload = {
				pan: user.pan,
				...orderPayload,
				idempotencyKey,
			};

			// 4. Execute via IRIS
			const result = await irisTransactionEngine.executeOrder(irisPayload);

			// 5. Local DB Tracking in unifiedOrders
			try {
				await db.insert(unifiedOrders).values({
					orderNumber: result.orderId || `TXO-${randomUUID().slice(0, 12)}`,
					userId,
					productType: String(orderPayload.productType || "MUTUAL_FUND"),
					productId: orderPayload.productId ? String(orderPayload.productId) : null,
					productName: String(orderPayload.productName || orderPayload.fundName || orderPayload.productType || "Investment Order"),
					orderType: String(orderPayload.transactionType || orderPayload.orderType || "BUY"),
					amount: orderAmount.toFixed(2),
					currency: "INR",
					status: "initiated",
					paymentStatus: result.paymentUrl ? "pending" : "initiated",
					executionStatus: "submitted",
					externalOrderId: result.orderId,
					kycStatus: user.kycStatus || "verified",
					metadata: { idempotencyKey, source: "transactionOrchestrator" },
					createdBy: userId,
				});
			} catch (dbErr: any) {
				logger.warn(`[TransactionOrchestrator] Order persistence skipped`, {
					error: dbErr?.message,
				});
			}

			telemetryBus.report({
				engineId: "transaction-orchestrator",
				engineName: "Transaction Orchestrator",
				category: "Transaction",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: 95,
				itemsProcessed: 1,
				errorCount: 0,
				meta: { userId, orderId: result.orderId },
			});

			logger.info(`[TransactionOrchestrator] Order successfully initiated`, {
				event: "ORDER_INITIATED",
				user_id: userId,
				orderId: result.orderId,
				latency_ms: Date.now() - t0,
				status: "success",
			});

			return {
				success: true,
				orderId: result.orderId,
				paymentUrl: result.paymentUrl,
				idempotencyKey,
			};
		} catch (error: any) {
			telemetryBus.report({
				engineId: "transaction-orchestrator",
				engineName: "Transaction Orchestrator",
				category: "Transaction",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: 40,
				itemsProcessed: 0,
				errorCount: 1,
				meta: { userId, error: error?.message },
			});
			logger.error(`[TransactionOrchestrator] Order placement failed`, {
				error: error.message,
			});
			throw error;
		}
	}
}

export const transactionOrchestrator = new TransactionOrchestrator();
