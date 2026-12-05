import crypto from "crypto";
import { logger } from "../../logger";
import { db } from "../../db";
import { eq } from "drizzle-orm";
import { products } from "@shared/schema";

export class IrisWebhookHandler {
	/**
	 * Processes incoming webhook payloads from IRIS
	 */
	async handleWebhook(
		payload: any,
		signature?: string,
		rawBody?: Buffer | string,
	) {
		logger.info("[IrisWebhookHandler] Received webhook payload", {
			eventType: payload.eventType,
		});

		// Fail-closed signature validation
		if (!this.validateSignature(payload, signature, rawBody)) {
			throw new Error("Invalid webhook signature");
		}

		try {
			switch (payload.eventType) {
				case "ORDER_SUCCESS":
				case "ORDER_FAILED":
					await this.processOrderStatusUpdate(payload);
					break;
				case "SIP_REGISTERED":
				case "SIP_REJECTED":
					await this.processSipUpdate(payload);
					break;
				case "REDEMPTION_PROCESSED":
					await this.processRedemptionUpdate(payload);
					break;
				default:
					logger.warn(
						`[IrisWebhookHandler] Unhandled event type: ${payload.eventType}`,
					);
			}
			return { success: true };
		} catch (error: any) {
			logger.error("[IrisWebhookHandler] Failed to process webhook", {
				error: error.message,
			});
			throw error;
		}
	}

	public validateSignature(
		payload: any,
		signature?: string,
		rawBody?: Buffer | string,
	): boolean {
		const secret = process.env.IRIS_WEBHOOK_SECRET;
		if (!secret) {
			if (process.env.NODE_ENV === "production") {
				logger.error(
					"[IrisWebhookHandler] IRIS_WEBHOOK_SECRET missing in production — rejecting webhook",
				);
				return false;
			}
			logger.warn(
				"[IrisWebhookHandler] IRIS_WEBHOOK_SECRET not configured (non-prod only)",
			);
			return true;
		}
		if (!signature) {
			return false;
		}
		const bodyBuf = Buffer.isBuffer(rawBody)
			? rawBody
			: Buffer.from(
					typeof rawBody === "string" ? rawBody : JSON.stringify(payload ?? {}),
					"utf8",
				);
		const cleanSig = signature.replace(/^sha256=/i, "").trim();
		const sigBuf = Buffer.from(cleanSig, "utf8");
		const expectedHex = crypto
			.createHmac("sha256", secret)
			.update(bodyBuf)
			.digest("hex");
		const expectedB64 = crypto
			.createHmac("sha256", secret)
			.update(bodyBuf)
			.digest("base64");

		for (const candidate of [expectedHex, expectedB64]) {
			const candBuf = Buffer.from(candidate, "utf8");
			if (
				candBuf.length === sigBuf.length &&
				crypto.timingSafeEqual(candBuf, sigBuf)
			) {
				return true;
			}
		}
		return false;
	}

	private async processOrderStatusUpdate(payload: any) {
		const { orderId, status, remarks } = payload;
		logger.info(
			`[IrisWebhookHandler] Updating order ${orderId} to status ${status}`,
		);
		// Database updates go here...
	}

	private async processSipUpdate(payload: any) {
		const { sipId, status } = payload;
		logger.info(
			`[IrisWebhookHandler] Updating SIP ${sipId} to status ${status}`,
		);
		// Database updates go here...
	}

	private async processRedemptionUpdate(payload: any) {
		const { orderId, status, amount } = payload;
		logger.info(
			`[IrisWebhookHandler] Processing redemption ${orderId} for amount ${amount}`,
		);
		// Database updates go here...
	}
}

export const irisWebhookHandler = new IrisWebhookHandler();
