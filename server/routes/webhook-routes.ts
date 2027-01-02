import { Router, Request, Response } from "express";
import crypto from "crypto";
import { logger } from "../logger";
import { irisWebhookHandler } from "../services/iris/irisWebhookHandler";
import {
	alpacaWebhookHandler,
	verifyAlpacaWebhookSignature,
} from "../services/alpaca/core/alpacaWebhookHandler";
import { upstoxWebhookHandler } from "../services/upstox-webhook-handler";
import { dhanWebhookHandler } from "../services/dhan-webhook-handler";
import {
	metaWhatsAppService,
	verifyMetaWebhookChallenge,
	verifyMetaWebhookSignature,
} from "../services/meta-whatsapp-service";
import { whatsAppMarketingService } from "../services/whatsapp-marketing-service";
import { campaignDispatchService } from "../services/campaign-dispatch-service";
import { inboundWhatsAppEngagementService } from "../services/inbound-whatsapp-engagement-service";

const router = Router();

/**
 * Fail-closed HMAC-SHA256 webhook verifier for broker postbacks (Upstox, Dhan).
 * Accepts hex or base64 signatures and compares in constant time.
 */
export function verifyBrokerWebhookSignature(
	rawBody: Buffer | string | undefined,
	signature: string | undefined,
	secret: string | undefined,
): { valid: boolean; reason?: string } {
	if (!secret) {
		if (process.env.NODE_ENV === "production") {
			return { valid: false, reason: "webhook_secret_not_configured" };
		}
		return { valid: true, reason: "dev_mode_no_secret" };
	}
	if (!signature || !rawBody) {
		return { valid: false, reason: "missing_signature_or_body" };
	}
	const bodyBuf = Buffer.isBuffer(rawBody)
		? rawBody
		: Buffer.from(rawBody, "utf8");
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
		if (candBuf.length === sigBuf.length && crypto.timingSafeEqual(candBuf, sigBuf)) {
			return { valid: true };
		}
	}
	return { valid: false, reason: "signature_mismatch" };
}

// ─── IRIS Webhook ────────────────────────────────────────────────────────────

router.post("/iris", async (req: Request, res: Response) => {
	try {
		const payload = req.body;
		const signature = req.headers["x-iris-signature"] as string;

		logger.info("[Webhook] Received IRIS webhook", {
			eventType: payload?.eventType,
		});

		await irisWebhookHandler.handleWebhook(
			payload,
			signature,
			(req as any).rawBody,
		);

		res
			.status(200)
			.json({ success: true, message: "Webhook processed successfully" });
	} catch (error: any) {
		logger.error("[Webhook] Failed to process IRIS webhook", {
			error: error.message,
		});
		if (error.message.includes("signature")) {
			res.status(401).json({ success: false, message: "Invalid signature" });
		} else {
			res
				.status(500)
				.json({ success: false, message: "Internal server error" });
		}
	}
});

// ─── Alpaca Webhook ─────────────────────────────────────────────────────────
/**
 * POST /api/webhooks/alpaca
 *
 * Receives broker events from Alpaca (trade_updates, account_updates, journal_status).
 *
 * Security:
 *  - HMAC-SHA256 signature verified using ALPACA_WEBHOOK_SECRET env var
 *  - Raw body must be captured before JSON parsing (set in express config)
 *
 * Alpaca delivers a JSON payload with { event: string, data: object }.
 * See: https://docs.alpaca.markets/reference/events
 */
router.post("/alpaca", async (req: Request, res: Response) => {
	try {
		const payload = req.body;
		const signature = (req.headers["apca-signature"] as string) ?? "";
		// rawBody is attached by the express raw-body capture middleware (see server/index.ts)
		const rawBody: Buffer | undefined = (req as any).rawBody;

		// ── HMAC verification ───────────────────────────────────────────────────
		if (rawBody) {
			const isValid = verifyAlpacaWebhookSignature(rawBody, signature);
			if (!isValid) {
				logger.warn("[Webhook] Alpaca HMAC verification failed", {
					event: "ALPACA_WEBHOOK_SIGNATURE_INVALID",
					status: "rejected",
				});
				return res
					.status(401)
					.json({ success: false, message: "Invalid signature" });
			}
		} else {
			// rawBody not captured — this means express raw-body middleware is not mounted.
			// In production this is a hard reject: we cannot verify authenticity without the raw body.
			// In development/test, emit a warning and continue (allows local dev without extra middleware).
			if (process.env.NODE_ENV === "production") {
				logger.error(
					"[Webhook] Alpaca HMAC check SKIPPED — rawBody not available. " +
						"Ensure express raw-body capture middleware is registered before webhook routes. " +
						"Rejecting request to prevent unauthenticated event injection.",
					{
						event: "ALPACA_WEBHOOK_RAWBODY_MISSING",
						status: "rejected",
					},
				);
				return res.status(403).json({
					success: false,
					message:
						"Webhook rejected: signature could not be verified (server misconfiguration)",
				});
			}
			logger.warn(
				"[Webhook] rawBody not available for Alpaca HMAC check — " +
					"configure express raw-body middleware. Skipping in non-production only.",
				{
					event: "ALPACA_WEBHOOK_RAWBODY_MISSING_DEV",
				},
			);
		}

		logger.info("[Webhook] Received Alpaca webhook", {
			event: "ALPACA_WEBHOOK_RECEIVED",
			alpacaEvent: payload?.event,
			status: "processing",
		});

		await alpacaWebhookHandler.handleEvent(payload, rawBody, signature);

		return res
			.status(200)
			.json({
				success: true,
				message: "Alpaca webhook processed successfully",
			});
	} catch (error: any) {
		logger.error("[Webhook] Failed to process Alpaca webhook", {
			event: "ALPACA_WEBHOOK_ERROR",
			error: error.message,
			retryable: !error.message.includes("signature"),
			status: "error",
		});
		if (error.message.includes("signature")) {
			return res
				.status(401)
				.json({ success: false, message: "Invalid webhook signature" });
		}
		return res
			.status(500)
			.json({ success: false, message: "Internal server error" });
	}
});

// ─── Upstox Postback Webhook ────────────────────────────────────────────────
/**
 * POST /api/webhooks/upstox
 *
 * Receives real-time asynchronous order fill & lifecycle postbacks from Upstox.
 * Configured in Upstox Developer App console as Postback URL.
 *
 * Upstox delivers a JSON payload with order status changes:
 * { order_id, status, filled_quantity, average_price, tag, status_message }
 */
router.post("/upstox", async (req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		const signature =
			(req.headers["x-upstox-signature"] as string) ||
			(req.headers["x-webhook-signature"] as string);
		const rawBody: Buffer | string | undefined =
			(req as any).rawBody ||
			(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}));
		const secret =
			process.env.UPSTOX_WEBHOOK_SECRET || process.env.UPSTOX_API_SECRET;

		const sigCheck = verifyBrokerWebhookSignature(rawBody, signature, secret);
		if (!sigCheck.valid) {
			logger.warn("[Webhook] Upstox signature verification rejected", {
				event: "UPSTOX_WEBHOOK_SIGNATURE_INVALID",
				reason: sigCheck.reason,
			});
			return res
				.status(401)
				.json({ success: false, message: "Invalid webhook signature" });
		}

		const payload = req.body;
		logger.info("[Webhook] Received Upstox postback event", {
			event: "UPSTOX_WEBHOOK_RECEIVED",
			orderId: payload?.order_id || payload?.data?.order_id,
			status: payload?.status || payload?.data?.status,
		});

		const result = await upstoxWebhookHandler.handlePostback(payload);

		// Upstox requires an immediate 200 HTTP response
		return res.status(200).json({
			success: true,
			data: result,
			meta: {
				timestamp: new Date().toISOString(),
				latency_ms: Date.now() - t0,
			},
		});
	} catch (error: any) {
		logger.error("[Webhook] Failed to process Upstox webhook", {
			event: "UPSTOX_WEBHOOK_ERROR",
			error: error.message,
			latency_ms: Date.now() - t0,
		});
		// Always return 200 to prevent Upstox from disabling the webhook endpoint, but log error internally
		return res.status(200).json({
			success: false,
			message: "Upstox postback recorded with internal warning",
			error: error.message,
		});
	}
});

// ─── Dhan Postback Webhook ──────────────────────────────────────────────────
/**
 * POST /api/webhooks/dhan
 *
 * Receives real-time asynchronous order fill & lifecycle postbacks from DhanHQ.
 * Configured in Dhan Developer App console as Webhook / Postback URL.
 */
router.post("/dhan", async (req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		const signature =
			(req.headers["x-dhan-signature"] as string) ||
			(req.headers["x-webhook-signature"] as string);
		const rawBody: Buffer | string | undefined =
			(req as any).rawBody ||
			(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}));
		const secret =
			process.env.DHAN_WEBHOOK_SECRET || process.env.DHAN_API_SECRET;

		const sigCheck = verifyBrokerWebhookSignature(rawBody, signature, secret);
		if (!sigCheck.valid) {
			logger.warn("[Webhook] Dhan signature verification rejected", {
				event: "DHAN_WEBHOOK_SIGNATURE_INVALID",
				reason: sigCheck.reason,
			});
			return res
				.status(401)
				.json({ success: false, message: "Invalid webhook signature" });
		}

		const payload = req.body;
		logger.info("[Webhook] Received Dhan postback event", {
			event: "DHAN_WEBHOOK_RECEIVED",
			orderId: payload?.orderId || payload?.data?.orderId,
			status: payload?.orderStatus || payload?.data?.orderStatus,
		});

		const result = await dhanWebhookHandler.handlePostback(payload);

		// Dhan requires an immediate 200 HTTP response
		return res.status(200).json({
			success: true,
			data: result,
			meta: {
				timestamp: new Date().toISOString(),
				latency_ms: Date.now() - t0,
			},
		});
	} catch (error: any) {
		logger.error("[Webhook] Failed to process Dhan webhook", {
			event: "DHAN_WEBHOOK_ERROR",
			error: error.message,
			latency_ms: Date.now() - t0,
		});
		return res.status(200).json({
			success: false,
			message: "Dhan postback recorded with internal warning",
			error: error.message,
		});
	}
});

// ─── Meta WhatsApp Cloud API Webhook ────────────────────────────────────────

/**
 * GET /api/webhooks/meta-whatsapp
 * Meta webhook subscription verification handshake (fail-closed).
 */
router.get("/meta-whatsapp", (req: Request, res: Response) => {
	const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : undefined;
	const token =
		typeof req.query["hub.verify_token"] === "string"
			? req.query["hub.verify_token"]
			: undefined;
	const challenge =
		typeof req.query["hub.challenge"] === "string"
			? req.query["hub.challenge"]
			: undefined;

	const check = verifyMetaWebhookChallenge(mode, token, challenge);
	if (!check.valid || !check.challenge) {
		const statusCode =
			check.reason === "META_WHATSAPP_VERIFY_TOKEN_NOT_CONFIGURED" ? 503 : 403;
		logger.warn("[Webhook] Meta WhatsApp challenge verification rejected", {
			event: "META_WA_WEBHOOK_VERIFY_REJECTED",
			reason: check.reason,
			status: "rejected",
		});
		return res.status(statusCode).json({
			error_code: check.reason ?? "WEBHOOK_VERIFY_FAILED",
			message: "Meta WhatsApp webhook verification failed",
			retryable: false,
		});
	}

	logger.info("[Webhook] Meta WhatsApp webhook verified", {
		event: "META_WA_WEBHOOK_VERIFIED",
		status: "success",
	});
	return res.status(200).send(check.challenge);
});

/**
 * POST /api/webhooks/meta-whatsapp
 * Receives inbound WhatsApp messages and delivery receipts from Meta Cloud API.
 * Enforces fail-closed X-Hub-Signature-256 HMAC-SHA256 verification over rawBody.
 */
router.post("/meta-whatsapp", (req: Request, res: Response) => {
	const t0 = Date.now();
	const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
	const signature =
		typeof req.headers["x-hub-signature-256"] === "string"
			? req.headers["x-hub-signature-256"]
			: undefined;

	const sigCheck = verifyMetaWebhookSignature(rawBody, signature);
	if (!sigCheck.valid) {
		const statusCode =
			sigCheck.reason === "META_WHATSAPP_APP_SECRET_NOT_CONFIGURED" ? 503 : 401;
		logger.warn("[Webhook] Meta WhatsApp signature verification rejected", {
			event: "META_WA_WEBHOOK_SIGNATURE_INVALID",
			reason: sigCheck.reason,
			latency_ms: Date.now() - t0,
			status: "rejected",
		});
		return res.status(statusCode).json({
			error_code: sigCheck.reason ?? "INVALID_WEBHOOK_SIGNATURE",
			message: "Invalid Meta WhatsApp webhook signature",
			retryable: false,
		});
	}

	const summary = metaWhatsAppService.handleWebhookPayload(req.body);
	for (const inbound of summary.inboundMessages) {
		if (inbound.isOptOut) {
			void campaignDispatchService.recordOptOut(inbound.from);
		} else {
			void inboundWhatsAppEngagementService.processInboundMessage(inbound);
		}
	}
	for (const statusEvent of summary.statuses) {
		void campaignDispatchService.recordMetaDeliveryStatus(statusEvent);
	}
	return res.status(200).json({
		success: true,
		data: {
			processedMessages: summary.processedMessages,
			processedStatuses: summary.processedStatuses,
		},
		meta: {
			timestamp: new Date().toISOString(),
			version: "1.0",
			latency_ms: Date.now() - t0,
		},
	});
});

export const webhookRoutes = router;
