/* eslint-disable no-console */
/**
 * Google Workspace Platform Routes (Phases 1–3)
 *
 * Mount point: /api/google-workspace
 * Provides admin/advisor endpoints for:
 *  - GET  /health                   -> Workspace DWD, OIDC, Chat, Drive, Vault readiness
 *  - POST /calendar/freebusy        -> Advisor availability across Workspace calendars
 *  - GET  /meet/transcript/:code    -> Google Meet REST API v2 transcript retrieval
 *  - POST /chat/alert               -> Google Chat Space operational alerts
 *  - POST /drive/sync               -> Upload/convert collateral to Shared Drives
 *  - POST /compliance-calendar/sync -> Sync CA/SEBI deadlines to shared calendar
 */

import { Router, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";
import { googleCalendarService } from "../services/google-calendar-service";
import { googleChatService } from "../services/google-chat-service";
import { googleWorkspaceDriveService } from "../services/google-workspace-drive-service";
import { gmailWatchService } from "../services/gmail-watch-service";
import { syncCurrentMonthComplianceDeadlines } from "../services/workspace-sync-scheduler";
import { bigQueryConnectedSheetsService } from "../services/bigquery-connected-sheets-service";
import {
	fetchGoogleSheetsBenchmarks,
	GOOGLE_SHEETS_FEED_VERSION,
	isGoogleSheetsFeedConfigured,
	provisionGoogleFinanceWorkspaceTabs,
	syncGoogleSheetsToGoldenPrices,
} from "../services/google-sheets-market-feed";
import { OAuth2Client } from "google-auth-library";

const pubsubOidcClient = new OAuth2Client();

const router = Router();

/**
 * GET /api/google-workspace/health
 */
router.get("/health", requireAdmin, (_req: Request, res: Response) => {
	const health = googleWorkspaceAuth.getHealthStatus();
	res.json({
		success: true,
		data: {
			...health,
			gmailWatch: gmailWatchService.getStatus(),
			cloudIapEnabled: process.env.GOOGLE_CLOUD_IAP_ENABLED === "true",
		},
		meta: { timestamp: new Date().toISOString(), version: "1.1" },
	});
});

/**
 * POST /api/google-workspace/gmail/watch
 * Registers or renews the Gmail API Pub/Sub push watch subscription.
 */
router.post(
	"/gmail/watch",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const mailboxEmail =
				typeof req.body?.mailboxEmail === "string"
					? req.body.mailboxEmail
					: undefined;
			const result = await gmailWatchService.registerWatch(mailboxEmail);
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "GMAIL_WATCH_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/gmail/webhook
 * Cloud Pub/Sub push endpoint for real-time Gmail triage (DRAFT-only).
 */
router.post("/gmail/webhook", async (req: Request, res: Response) => {
	try {
		// Verify Pub/Sub push authenticity via shared token or Google OIDC Bearer token (fail-closed)
		const expectedToken = process.env.GOOGLE_PUBSUB_VERIFICATION_TOKEN;
		const expectedAudience = process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE;
		if (!expectedToken && !expectedAudience) {
			return res.status(503).json({
				error_code: "PUBSUB_AUTH_NOT_CONFIGURED",
				message: "Pub/Sub webhook verification is not configured",
				retryable: false,
			});
		}

		if (expectedToken) {
			const { verifySharedWebhookToken } = await import(
				"../utils/webhook-security"
			);
			const providedToken =
				typeof req.query.token === "string" ? req.query.token : undefined;
			if (!verifySharedWebhookToken(providedToken, expectedToken).valid) {
				return res.status(401).json({
					success: false,
					error: {
						error_code: "PUBSUB_INVALID_TOKEN",
						message: "Invalid Pub/Sub verification token",
						retryable: false,
					},
				});
			}
		}

		const authHeader = req.headers.authorization;
		if (expectedAudience) {
			if (!authHeader?.startsWith("Bearer ")) {
				return res.status(401).json({
					success: false,
					error: {
						error_code: "PUBSUB_MISSING_OIDC",
						message: "Missing Pub/Sub OIDC Bearer token",
						retryable: false,
					},
				});
			}
			const idToken = authHeader.slice("Bearer ".length).trim();
			await pubsubOidcClient.verifyIdToken({
				idToken,
				audience: expectedAudience,
			});
		}

		const payload = gmailWatchService.decodePubSubPushBody(req.body);
		if (!payload) {
			return res.status(400).json({
				success: false,
				error: {
					error_code: "PUBSUB_INVALID_PAYLOAD",
					message: "Malformed Gmail Pub/Sub push message",
					retryable: false,
				},
			});
		}

		const result = await gmailWatchService.handlePushNotification(payload);
		return res.status(200).json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : String(err);
		console.error("[Gmail Pub/Sub Webhook] Processing error:", msg);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "GMAIL_WEBHOOK_ERROR",
				message: msg,
				retryable: true,
			},
		});
	}
});

/**
 * POST /api/google-workspace/compliance-calendar/sync-current-month
 * One-click admin sync of CA/SEBI statutory deadlines into shared Workspace Calendar.
 */
router.post(
	"/compliance-calendar/sync-current-month",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const year =
				typeof req.body?.year === "number" ? req.body.year : undefined;
			const month =
				typeof req.body?.month === "number" ? req.body.month : undefined;
			const calendarId =
				typeof req.body?.calendarId === "string"
					? req.body.calendarId
					: undefined;
			const result = await syncCurrentMonthComplianceDeadlines({
				year,
				month,
				calendarId,
			});
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "COMPLIANCE_CALENDAR_SYNC_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/bigquery/provision-views
 * Provisions curated, PII-masked BigQuery views for Google Sheets Connected Sheets.
 */
router.post(
	"/bigquery/provision-views",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const userId =
				(req.user as { id?: string } | undefined)?.id || "admin";
			const result =
				await bigQueryConnectedSheetsService.provisionConnectedSheetsViews(
					userId,
				);
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(500).json({
				success: false,
				error: {
					error_code: "BIGQUERY_VIEWS_PROVISION_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/calendar/freebusy
 */
router.post(
	"/calendar/freebusy",
	requireAuth,
	async (req: Request, res: Response) => {
		try {
			const schema = z.object({
				emails: z.array(z.string().email()).min(1).max(20),
				timeMin: z.string().datetime(),
				timeMax: z.string().datetime(),
				hostEmail: z.string().email().optional(),
			});
			const parsed = schema.parse(req.body);
			const busyMap = await googleCalendarService.queryFreeBusy(
				parsed.emails,
				new Date(parsed.timeMin),
				new Date(parsed.timeMax),
				parsed.hostEmail,
			);
			res.json({
				success: true,
				data: busyMap,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "WORKSPACE_FREEBUSY_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * GET /api/google-workspace/meet/transcript/:meetingCode
 */
router.get(
	"/meet/transcript/:meetingCode",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const { meetingCode } = req.params;
			const hostEmail =
				typeof req.query.hostEmail === "string"
					? req.query.hostEmail
					: undefined;
			const transcript = await googleCalendarService.fetchMeetTranscript(
				meetingCode,
				hostEmail,
			);
			res.json({
				success: true,
				data: {
					meetingCode,
					available: Boolean(transcript),
					transcript,
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(500).json({
				success: false,
				error: {
					error_code: "MEET_TRANSCRIPT_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/chat/alert
 */
router.post(
	"/chat/alert",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const schema = z.object({
				space: z.enum(["ops", "kyc", "approvals", "compliance"]),
				title: z.string().min(1).max(200),
				subtitle: z.string().max(200).optional(),
				severity: z.enum(["info", "warning", "critical"]).optional(),
				message: z.string().min(1).max(4000),
				actionUrl: z.string().url().optional(),
				actionLabel: z.string().max(60).optional(),
			});
			const parsed = schema.parse(req.body);
			const result = await googleChatService.sendAlert({
				...parsed,
				userId: (req.user as { id?: string } | undefined)?.id,
			});
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "WORKSPACE_CHAT_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/drive/sync
 */
router.post(
	"/drive/sync",
	requireAuth,
	async (req: Request, res: Response) => {
		try {
			const schema = z.object({
				fileName: z.string().min(1).max(255),
				contentBase64: z.string().min(1),
				sourceMimeType: z.string().min(1),
				convertToNative: z.enum(["doc", "sheet", "slide"]).optional(),
				clientCode: z.string().max(64).optional(),
				advisorEmail: z.string().email().optional(),
			});
			const parsed = schema.parse(req.body);
			const uploaded = await googleWorkspaceDriveService.uploadToSharedDrive({
				fileName: parsed.fileName,
				content: Buffer.from(parsed.contentBase64, "base64"),
				sourceMimeType: parsed.sourceMimeType,
				convertToNative: parsed.convertToNative,
				clientCode: parsed.clientCode,
				advisorEmail: parsed.advisorEmail,
				userId: (req.user as { id?: string } | undefined)?.id,
			});
			res.json({
				success: true,
				data: uploaded,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "WORKSPACE_DRIVE_SYNC_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/compliance-calendar/sync
 */
router.post(
	"/compliance-calendar/sync",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const schema = z.object({
				calendarId: z.string().optional(),
				events: z
					.array(
						z.object({
							title: z.string().min(1).max(200),
							description: z.string().max(2000).optional(),
							dueDate: z.string().datetime(),
							category: z.string().max(60).optional(),
						}),
					)
					.min(1)
					.max(100),
			});
			const parsed = schema.parse(req.body);
			const result =
				await googleWorkspaceDriveService.syncComplianceEventsToCalendar(
					parsed.events.map((e) => ({
						title: e.title,
						description: e.description,
						dueDate: new Date(e.dueDate),
						category: e.category,
					})),
					parsed.calendarId,
				);
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			res.status(400).json({
				success: false,
				error: {
					error_code: "COMPLIANCE_CALENDAR_SYNC_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * GET /api/google-workspace/sheets/finance-status
 * Purpose: Inspect readiness and latest parsed summary of the Google Workspace Finance sheet feed.
 */
router.get(
	"/sheets/finance-status",
	requireAdmin,
	async (_req: Request, res: Response) => {
		const configured = isGoogleSheetsFeedConfigured();
		const rawId = process.env.FINTEKPRO_BENCHMARKS_SHEET_ID?.trim() || "";
		const sheetIdMasked =
			rawId.length > 8 ? `${rawId.slice(0, 4)}...${rawId.slice(-4)}` : rawId ? "***" : null;
		const snapshot = configured ? await fetchGoogleSheetsBenchmarks(false) : null;

		return res.json({
			success: true,
			data: {
				configured,
				sheetIdMasked,
				dwdReady: googleWorkspaceAuth.isDwdConfigured(),
				feedVersion: GOOGLE_SHEETS_FEED_VERSION,
				snapshotSummary: snapshot
					? {
							asOfDate: snapshot.asOfDate,
							calculationTimestamp: snapshot.calculation_timestamp,
							rowsLoaded: snapshot.rowsLoaded,
							rowsRejected: snapshot.rowsRejected,
							screenerQuotes: snapshot.screenerUniverse.length,
							globalEquities: snapshot.globalEquities?.length ?? 0,
							benchmarkHistoryRows: snapshot.benchmarkHistory?.length ?? 0,
							fxPairsLoaded: Object.keys(snapshot.forex).length,
						}
					: null,
			},
			meta: { timestamp: new Date().toISOString(), version: GOOGLE_SHEETS_FEED_VERSION },
		});
	},
);

/**
 * POST /api/google-workspace/sheets/provision-finance-tabs
 * Purpose: Auto-create and populate `Global_Equities` and `Benchmark_History_365D` tabs via DWD.
 */
router.post(
	"/sheets/provision-finance-tabs",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const schema = z.object({
				overwrite: z.boolean().optional(),
			});
			const parsed = schema.parse(req.body ?? {});
			const result = await provisionGoogleFinanceWorkspaceTabs({
				overwrite: parsed.overwrite ?? false,
			});
			return res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: GOOGLE_SHEETS_FEED_VERSION },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			return res.status(400).json({
				success: false,
				error: {
					error_code: "WORKSPACE_SHEETS_PROVISION_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

/**
 * POST /api/google-workspace/sheets/sync-golden-prices
 * Purpose: Trigger an immediate batched sync from the Google Workspace Master Sheet into `golden_prices`.
 */
router.post(
	"/sheets/sync-golden-prices",
	requireAdmin,
	async (_req: Request, res: Response) => {
		try {
			const result = await syncGoogleSheetsToGoldenPrices(true);
			return res.json({
				success: result.success,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: GOOGLE_SHEETS_FEED_VERSION },
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			return res.status(500).json({
				success: false,
				error: {
					error_code: "WORKSPACE_SHEETS_SYNC_ERROR",
					message: msg,
					retryable: true,
				},
			});
		}
	},
);

export default router;
