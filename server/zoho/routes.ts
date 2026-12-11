import { Router, Request, Response, NextFunction } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { ZohoOAuthService } from "./oauth";
import { db } from "../db";
import {
	zohoConnections,
	zohoSyncLogs,
	zohoWebhookEvents,
} from "@shared/schema";
import { eq, desc, and, gte, sql } from "drizzle-orm";
import { zohoRateLimiter } from "./rate-limiter";
import { requireAdmin } from "../middleware/auth";

/**
 * Zoho Integration Router — Zoho Books ONLY.
 * All other Zoho products (CRM, Mail, Meeting, Campaigns, Desk, Sign, Commerce)
 * have been decommissioned in favor of Google Workspace and native FintekPro services.
 */
const router = Router();

// Require admin auth for all Zoho routes except OAuth callback and HMAC-verified webhooks
router.use((req: Request, res: Response, next: NextFunction) => {
	if (req.path === "/callback" || req.path.startsWith("/webhooks/")) {
		return next();
	}
	return requireAdmin(req as any, res, next);
});

interface WebhookRequest extends Request {
	rawBody?: Buffer;
}

function validateZohoWebhookSignature(
	req: WebhookRequest,
	res: Response,
	next: NextFunction,
): void {
	const webhookSecret = process.env.ZOHO_WEBHOOK_SECRET;

	if (!webhookSecret) {
		console.warn(
			"[Zoho Webhook] ZOHO_WEBHOOK_SECRET not configured - skipping signature validation in development",
		);
		if (process.env.NODE_ENV === "production") {
			res.status(500).json({
				message: "Webhook secret not configured",
				code: "WEBHOOK_CONFIG_ERROR",
			});
			return;
		}
		next();
		return;
	}

	const signature = req.headers["x-zoho-webhook-signature"] as string;
	if (!signature) {
		res.status(401).json({
			message: "Missing webhook signature",
			code: "MISSING_SIGNATURE",
		});
		return;
	}

	try {
		const rawBody = req.rawBody
			? req.rawBody.toString("utf8")
			: JSON.stringify(req.body);
		const expectedSignature = createHmac("sha256", webhookSecret)
			.update(rawBody, "utf8")
			.digest("base64");

		const signatureBuffer = Buffer.from(signature, "base64");
		const expectedBuffer = Buffer.from(expectedSignature, "base64");

		if (
			signatureBuffer.length !== expectedBuffer.length ||
			!timingSafeEqual(signatureBuffer, expectedBuffer)
		) {
			res.status(401).json({
				message: "Invalid webhook signature",
				code: "SIGNATURE_INVALID",
			});
			return;
		}
		next();
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		console.error("[Zoho Webhook] Signature validation error:", msg);
		res.status(401).json({
			message: "Webhook signature validation failed",
			code: "VALIDATION_ERROR",
		});
	}
}

/**
 * GET /api/zoho/auth/url
 * Generate Zoho OAuth URL strictly scoped to Zoho Books.
 */
router.get("/auth/url", async (req, res) => {
	try {
		const { dataCenter = "in" } = req.query;
		const servicesList = ["Books"];
		const scopes = ["ZohoBooks.fullaccess.all"];

		const oauthService = new ZohoOAuthService(String(dataCenter));
		const state = Buffer.from(
			JSON.stringify({ services: servicesList, dataCenter }),
		).toString("base64");
		const authUrl = oauthService.getAuthorizationUrl(scopes, state);

		res.json({ authUrl, state, services: servicesList });
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		console.error("Zoho Books auth URL generation error:", msg);
		res.status(500).json({ message: msg });
	}
});

/**
 * GET /api/zoho/callback
 * Zoho Books OAuth callback endpoint.
 */
router.get("/callback", async (req, res) => {
	try {
		const { code, state } = req.query;
		if (!code || !state) {
			return res
				.status(400)
				.json({ message: "Missing authorization code or state" });
		}

		const stateData = JSON.parse(
			Buffer.from(String(state), "base64").toString(),
		);
		const { dataCenter = "in" } = stateData;
		const services = ["Books"];

		const oauthService = new ZohoOAuthService(dataCenter);
		const tokenResponse = await oauthService.getTokensFromCode(String(code));

		const userId = (req.user as { id?: string } | undefined)?.id;
		if (!userId) {
			return res.status(401).json({ message: "User not authenticated" });
		}

		const connectionName = `Zoho Books - ${new Date().toISOString().split("T")[0]}`;
		const connectionId = await oauthService.saveConnection(
			tokenResponse,
			userId,
			connectionName,
			services,
		);

		res.redirect(`/admin/integrations/zoho?connected=${connectionId}`);
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		console.error("Zoho Books OAuth callback error:", msg);
		res.redirect(`/admin/integrations/zoho?error=${encodeURIComponent(msg)}`);
	}
});

/**
 * GET /api/zoho/connections
 * List all Zoho Books connections (with tokens masked).
 */
router.get("/connections", async (_req, res) => {
	try {
		const connections = await db
			.select()
			.from(zohoConnections)
			.orderBy(desc(zohoConnections.createdAt));

		const safe = connections.map((c) => ({
			...c,
			accessToken: "***",
			refreshToken: "***",
		}));
		res.json(safe);
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

/**
 * GET /api/zoho/connections/:id
 */
router.get("/connections/:id", async (req, res) => {
	try {
		const [connection] = await db
			.select()
			.from(zohoConnections)
			.where(eq(zohoConnections.id, req.params.id))
			.limit(1);

		if (!connection) {
			return res.status(404).json({ message: "Connection not found" });
		}

		res.json({
			...connection,
			accessToken: "***",
			refreshToken: "***",
		});
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

/**
 * POST /api/zoho/connections/:id/refresh
 */
router.post("/connections/:id/refresh", async (req, res) => {
	try {
		const [connection] = await db
			.select()
			.from(zohoConnections)
			.where(eq(zohoConnections.id, req.params.id))
			.limit(1);

		if (!connection) {
			return res.status(404).json({ message: "Connection not found" });
		}

		const oauthService = new ZohoOAuthService(
			connection.zohoDataCenter || "in",
		);
		await oauthService.getValidAccessToken(connection.id);
		res.json({ success: true, message: "Zoho Books token refreshed" });
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

/**
 * DELETE /api/zoho/connections/:id
 */
router.delete("/connections/:id", async (req, res) => {
	try {
		const [connection] = await db
			.select()
			.from(zohoConnections)
			.where(eq(zohoConnections.id, req.params.id))
			.limit(1);

		if (!connection) {
			return res.status(404).json({ message: "Connection not found" });
		}

		const oauthService = new ZohoOAuthService(
			connection.zohoDataCenter || "in",
		);
		try {
			const { encryptionService } = await import("../encryption-service");
			const decryptedToken = encryptionService.decrypt(connection.accessToken);
			if (decryptedToken) {
				await oauthService.revokeToken(decryptedToken);
			}
		} catch (revokeErr) {
			console.warn("[Zoho Books] Token revocation failed (continuing delete):", revokeErr);
		}

		await db
			.delete(zohoConnections)
			.where(eq(zohoConnections.id, req.params.id));

		res.json({ success: true, message: "Connection deleted" });
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

/**
 * POST /api/zoho/webhooks/books
 * Receive Zoho Books invoice/bill/payment webhooks.
 */
router.post(
	"/webhooks/books",
	validateZohoWebhookSignature,
	async (req: WebhookRequest, res: Response) => {
		try {
			const payload = req.body || {};
			const eventType =
				String(payload.event_type || payload.event || "books_event");
			const entityId = String(
				payload.invoice?.invoice_id ||
					payload.bill?.bill_id ||
					payload.payment?.payment_id ||
					payload.id ||
					"unknown",
			);

			await db.insert(zohoWebhookEvents).values({
				eventType,
				zohoService: "Books",
				zohoModule: payload.invoice
					? "invoice"
					: payload.bill
						? "bill"
						: "payment",
				zohoRecordId: entityId,
				webhookPayload: payload,
				status: "pending",
			});

			res.status(200).json({ received: true, service: "Books" });
		} catch (error: unknown) {
			const msg = error instanceof Error ? error.message : String(error);
			console.error("[Zoho Books Webhook] Failed to enqueue event:", msg);
			res.status(500).json({ error: msg });
		}
	},
);

/**
 * Admin telemetry endpoints (Zoho Books only)
 */
router.get("/admin/sync-logs", async (req, res) => {
	try {
		const limit = Math.min(Number(req.query.limit) || 50, 200);
		const logs = await db
			.select()
			.from(zohoSyncLogs)
			.orderBy(desc(zohoSyncLogs.createdAt))
			.limit(limit);
		res.json(logs);
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

router.get("/admin/rate-limits", async (_req, res) => {
	try {
		const connections = await db.select().from(zohoConnections);
		const limits = connections.map((c) => ({
			connectionId: c.id,
			connectionName: c.connectionName,
			availableTokens: zohoRateLimiter.getAvailableTokens(c.id),
			maxTokens: 50000,
		}));
		res.json(limits);
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

router.get("/admin/stats", async (req, res) => {
	try {
		const days = Math.min(Number(req.query.days) || 7, 90);
		const since = new Date(Date.now() - days * 86_400_000);
		const [stats] = await db
			.select({
				totalLogs: sql<number>`count(*)::int`,
			})
			.from(zohoSyncLogs)
			.where(gte(zohoSyncLogs.createdAt, since));
		res.json({
			days,
			service: "Zoho Books",
			totalSyncEvents: stats?.totalLogs ?? 0,
		});
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ message: msg });
	}
});

router.get("/integration-status", async (_req, res) => {
	try {
		const [activeConn] = await db
			.select()
			.from(zohoConnections)
			.where(and(eq(zohoConnections.status, "active")))
			.limit(1);

		res.json({
			success: true,
			data: {
				zohoBooks: {
					configured: !!(
						process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET
					),
					connected: !!activeConn,
					dataCenter: activeConn?.zohoDataCenter || process.env.ZOHO_DATA_CENTER || "in",
					lastSyncAt: activeConn?.lastSyncAt ?? null,
				},
				decommissionedProducts: [
					"Zoho CRM (migrated to Native FintekPro CRM)",
					"Zoho Mail (migrated to Google Workspace Gmail API)",
					"Zoho Meeting (migrated to Google Workspace Meet & Calendar)",
					"Zoho Desk (migrated to Native FintekPro Support)",
					"Zoho Campaigns (migrated to Native Marketing + Gmail)",
					"Zoho Sign (migrated to Unified Aadhaar/AuthBridge eSign)",
					"Zoho Commerce (removed)",
				],
			},
			meta: { timestamp: new Date().toISOString(), version: "2.0" },
		});
	} catch (error: unknown) {
		const msg = error instanceof Error ? error.message : String(error);
		res.status(500).json({ success: false, message: msg });
	}
});

// Explicitly retire non-Books Zoho routes with HTTP 410 Gone
const RETIRED_PREFIXES = ["/crm", "/campaigns", "/meeting", "/sign", "/webhooks/crm"];
for (const prefix of RETIRED_PREFIXES) {
	router.all(`${prefix}*`, (_req, res) => {
		res.status(410).json({
			success: false,
			error: {
				error_code: "ZOHO_PRODUCT_DECOMMISSIONED",
				message:
					"Only Zoho Books is supported. CRM, Mail, Meeting, Campaigns, Desk, and Sign have been migrated to Google Workspace and native FintekPro services.",
				retryable: false,
			},
			meta: { timestamp: new Date().toISOString(), version: "2.0" },
		});
	});
}

export default router;
