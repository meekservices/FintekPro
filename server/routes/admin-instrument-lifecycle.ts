/**
 * Instrument Lifecycle Admin Routes
 *
 * Purpose: Admin-facing API endpoints for manual lifecycle management of
 *          instruments (unlisted → pre_ipo → listed transitions, name changes,
 *          ISIN changes). These are the "escape hatch" when automated detection
 *          does not fire.
 *
 * SEBI Compliance:
 *   - All manual overrides are audit-logged with admin user ID
 *   - No automated investment action is taken — only pick status updates
 *   - Requires admin role (enforced via requireAdmin middleware)
 *
 * Endpoints:
 *   POST /api/admin/instruments/lifecycle/override      — manual stage override
 *   POST /api/admin/instruments/lifecycle/sweep         — trigger full sweep now
 *   POST /api/admin/instruments/lifecycle/sweep/pre-ipo — promote sweep only
 *   GET  /api/admin/instruments/lifecycle/events        — audit log
 *   GET  /api/admin/instruments/lifecycle/isin-changes  — ISIN change log
 */

import { Router, Request, Response } from "express";
import { db } from "../db";
import { instrumentLifecycleManager } from "../services/instrument-lifecycle-manager";
import { instrumentLifecycleEvents, isinChangeLog } from "@shared/schema";
import { desc, sql } from "drizzle-orm";
import { requireAdmin } from "../middleware/roleMiddleware";
import { lifecycleGovernanceService } from "../services/lifecycle-governance-service";
import { iborReconciliationService } from "../services/ibor-reconciliation-service";
import { instrumentLifecycleOutboxService } from "../services/instrument-lifecycle-outbox-service";

const router = Router();

// ── POST /override ────────────────────────────────────────────────────────────
/**
 * Manually override an instrument's lifecycle stage.
 * Body: { instrumentId, toStage, notes }
 */
router.post(
	"/override",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const { instrumentId, toStage, notes } = req.body as {
				instrumentId: string;
				toStage: string;
				notes?: string;
			};

			if (!instrumentId || !toStage) {
				return res.status(400).json({
					success: false,
					data: null,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
					error: {
						error_code: "MISSING_PARAMS",
						message: "instrumentId and toStage are required",
						retryable: false,
					},
				});
			}

			const validStages = [
				"unlisted",
				"pre_ipo",
				"ipo",
				"privately_listed",
				"listed",
				"suspended",
				"delisted",
				"merged",
				"matured",
				"inactive",
			];
			if (!validStages.includes(toStage)) {
				return res.status(400).json({
					success: false,
					data: null,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
					error: {
						error_code: "INVALID_STAGE",
						message: `toStage must be one of: ${validStages.join(", ")}`,
						retryable: false,
					},
				});
			}

			const adminId = (req as any).user?.id ?? "unknown";
			const result = await instrumentLifecycleManager.adminOverride(
				instrumentId,
				toStage as any,
				adminId,
				notes ?? "Manual admin override",
			);

			return res.json({
				success: result.success,
				data: { message: result.message },
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: {
					error_code: "LIFECYCLE_OVERRIDE_FAILED",
					message: err?.message ?? "Unknown error",
					retryable: false,
				},
			});
		}
	},
);

// ── POST /sweep ───────────────────────────────────────────────────────────────
/**
 * Trigger the full lifecycle sweep immediately (all 4 tasks).
 */
router.post("/sweep", requireAdmin, async (req: Request, res: Response) => {
	try {
		const result = await instrumentLifecycleManager.runFullSweep();
		return res.json({
			success: true,
			data: {
				promoted: result.promoted.length,
				listed: result.listed.length,
				nameChanges: result.nameChanges.length,
				isinChanges: result.isinChanges.length,
				latencyMs: result.latencyMs,
				details: result,
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: {
				error_code: "LIFECYCLE_SWEEP_FAILED",
				message: err?.message ?? "Unknown error",
				retryable: true,
			},
		});
	}
});

// ── POST /sweep/pre-ipo ───────────────────────────────────────────────────────
/**
 * Trigger only the pre_ipo promotion sweep (unlisted → pre_ipo).
 */
router.post(
	"/sweep/pre-ipo",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const promoted = await instrumentLifecycleManager.promoteToPreIpo();
			return res.json({
				success: true,
				data: {
					promoted: promoted.length,
					instruments: promoted.map((p) => ({
						name: p.instrumentName,
						from: p.fromStage,
						to: p.toStage,
						detectedBy: p.detectedBy,
						picksExpired: p.picksExpired,
						picksCreated: p.picksCreated,
					})),
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: {
					error_code: "PREIPO_SWEEP_FAILED",
					message: err?.message ?? "Unknown error",
					retryable: true,
				},
			});
		}
	},
);

// ── POST /sweep/listing ───────────────────────────────────────────────────────
/**
 * Trigger only the pre_ipo → listed sweep.
 */
router.post(
	"/sweep/listing",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const listed = await instrumentLifecycleManager.sweepPreIpoListings();
			return res.json({
				success: true,
				data: {
					listed: listed.length,
					instruments: listed.map((l) => ({
						name: l.instrumentName,
						exchange: l.exchange,
						symbol: l.exchangeSymbol,
						picksExpired: l.picksExpired,
					})),
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: {
					error_code: "LISTING_SWEEP_FAILED",
					message: err?.message ?? "Unknown error",
					retryable: true,
				},
			});
		}
	},
);

// ── GET /events ────────────────────────────────────────────────────────────────
/**
 * Get instrument lifecycle audit log.
 * Query params: page (default 1), limit (default 50), transitionType
 */
router.get("/events", requireAdmin, async (req: Request, res: Response) => {
	try {
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 50);
		const offset = (page - 1) * limit;

		const events = await db
			.select()
			.from(instrumentLifecycleEvents)
			.orderBy(desc(instrumentLifecycleEvents.createdAt))
			.limit(limit)
			.offset(offset);

		const totalResult = await db.execute(
			sql`SELECT COUNT(*)::int as total FROM instrument_lifecycle_events`,
		);
		const total = (totalResult as any).rows?.[0]?.total ?? 0;

		return res.json({
			success: true,
			data: events,
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.0",
				page,
				limit,
				total,
			},
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: {
				error_code: "EVENTS_FETCH_FAILED",
				message: err?.message,
				retryable: false,
			},
		});
	}
});

// ── GET /isin-changes ──────────────────────────────────────────────────────────
/**
 * Get ISIN change log.
 */
router.get(
	"/isin-changes",
	requireAdmin,
	async (req: Request, res: Response) => {
		try {
			const page = Math.max(1, Number(req.query.page) || 1);
			const limit = Math.min(100, Number(req.query.limit) || 50);
			const offset = (page - 1) * limit;

			const [changes, countRes] = await Promise.all([
				db
					.select()
					.from(isinChangeLog)
					.orderBy(desc(isinChangeLog.detectedAt))
					.limit(limit)
					.offset(offset),
				db.execute(sql`SELECT COUNT(*)::int AS total FROM isin_change_log`),
			]);
			const total = Number((countRes as any).rows?.[0]?.total ?? 0);

			return res.json({
				success: true,
				data: changes,
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.0",
					page,
					limit,
					total,
				},
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: {
					error_code: "ISIN_CHANGES_FETCH_FAILED",
					message: err?.message,
					retryable: false,
				},
			});
		}
	},
);

// ── POST /rename ──────────────────────────────────────────────────────────────
/**
 * Registers and propagates an NSE/BSE corporate name & symbol change
 * across daily_picks, listed_stocks, instrument_master, isin_registry,
 * golden_prices, company_rename_log, and instrument_lifecycle_events.
 */
router.post("/rename", requireAdmin, async (req: Request, res: Response) => {
	try {
		const {
			isin,
			oldSymbol,
			newSymbol,
			oldName,
			newName,
			effectiveDate,
			aliases,
			reason,
		} = req.body as {
			isin: string;
			oldSymbol?: string;
			newSymbol: string;
			oldName: string;
			newName: string;
			effectiveDate?: string;
			aliases?: string[];
			reason?: string;
		};

		if (!isin || !newSymbol || !oldName || !newName) {
			return res.status(400).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: {
					error_code: "MISSING_PARAMS",
					message: "isin, newSymbol, oldName, and newName are required",
					retryable: false,
				},
			});
		}

		const result = await instrumentLifecycleManager.applyCorporateRenameToDatabase({
			isin,
			oldSymbol,
			newSymbol,
			oldName,
			newName,
			effectiveDate,
			aliases,
			source: "admin",
			notes: reason,
		});
		await instrumentLifecycleManager.syncRenameCacheFromDb();

		return res.json({
			success: true,
			data: { ...result, isin, oldSymbol: oldSymbol || newSymbol, newSymbol, newName },
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: {
				error_code: "CORPORATE_RENAME_FAILED",
				message: err?.message ?? "Failed to apply corporate rename",
				retryable: false,
			},
		});
	}
});

// ── GET /renames ──────────────────────────────────────────────────────────────
/**
 * Lists corporate name & symbol migrations from company_rename_log.
 */
router.get("/renames", requireAdmin, async (req: Request, res: Response) => {
	try {
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 50);
		const offset = (page - 1) * limit;

		const [rowsRes, countRes] = await Promise.all([
			db.execute(sql`
				SELECT id, isin, old_symbol, new_symbol, old_name, new_name, exchange, effective_date, source, detected_at
				FROM company_rename_log
				ORDER BY detected_at DESC
				LIMIT ${limit} OFFSET ${offset}
			`),
			db.execute(sql`SELECT COUNT(*)::int AS total FROM company_rename_log`),
		]);
		const total = Number((countRes as any).rows?.[0]?.total ?? 0);

		return res.json({
			success: true,
			data: (rowsRes as any).rows ?? [],
			meta: { timestamp: new Date().toISOString(), version: "1.0", page, limit, total },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: {
				error_code: "RENAMES_FETCH_FAILED",
				message: err?.message,
				retryable: false,
			},
		});
	}
});

// ── P2: Maker-Checker Governance, Quarantine & IBOR Reconciliation Routes ─────

router.get("/governance", requireAdmin, async (req: Request, res: Response) => {
	try {
		const status = typeof req.query.status === "string" ? req.query.status : undefined;
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 25);
		const result = await lifecycleGovernanceService.listQueue({ status, page, limit });
		return res.json({
			success: true,
			data: result.items,
			meta: { timestamp: new Date().toISOString(), version: "1.0", page: result.page, limit: result.limit, total: result.total },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "GOVERNANCE_LIST_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

router.post("/governance/propose", requireAdmin, async (req: Request, res: Response) => {
	try {
		const makerId = String((req as any).user?.id ?? "unknown");
		const { eventType, isin, symbol, instrumentName, primarySource, secondarySource, payload } = req.body || {};
		if (!eventType || !primarySource) {
			return res.status(400).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "MISSING_PARAMS", message: "eventType and primarySource are required", retryable: false },
			});
		}
		const created = await lifecycleGovernanceService.proposeAction({
			eventType,
			isin,
			symbol,
			instrumentName,
			primarySource,
			secondarySource,
			payload: payload || {},
			makerId,
		});
		return res.status(201).json({
			success: true,
			data: created,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "GOVERNANCE_PROPOSE_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

router.post("/governance/:id/decision", requireAdmin, async (req: Request, res: Response) => {
	try {
		const checkerId = String((req as any).user?.id ?? "unknown");
		const { decision, decisionNotes } = req.body || {};
		if (decision !== "approved" && decision !== "rejected") {
			return res.status(400).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "INVALID_DECISION", message: "decision must be 'approved' or 'rejected'", retryable: false },
			});
		}
		const result = await lifecycleGovernanceService.decideAction({
			id: req.params.id,
			checkerId,
			decision,
			decisionNotes,
		});
		if (!result.success) {
			const code = result.status === "not_found" ? 404 : result.status === "conflict" ? 409 : 400;
			return res.status(code).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "GOVERNANCE_DECISION_BLOCKED", message: result.message, retryable: false },
			});
		}
		return res.json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "GOVERNANCE_DECISION_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

router.get("/quarantine", requireAdmin, async (req: Request, res: Response) => {
	try {
		const status = typeof req.query.status === "string" ? req.query.status : "quarantined";
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 25);
		const result = await lifecycleGovernanceService.listQuarantinedActions({ status, page, limit });
		return res.json({
			success: true,
			data: result.items,
			meta: { timestamp: new Date().toISOString(), version: "1.0", page: result.page, limit: result.limit, total: result.total },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "QUARANTINE_LIST_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

router.get("/reconciliation", requireAdmin, async (req: Request, res: Response) => {
	try {
		const status = typeof req.query.status === "string" ? req.query.status : "open";
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 25);
		const result = await iborReconciliationService.listBreaks({ status, page, limit });
		return res.json({
			success: true,
			data: result.items,
			meta: { timestamp: new Date().toISOString(), version: "1.0", page: result.page, limit: result.limit, total: result.total },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "RECONCILIATION_LIST_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

router.post("/reconciliation/run", requireAdmin, async (_req: Request, res: Response) => {
	try {
		const summary = await iborReconciliationService.runDailyReconciliation();
		return res.json({
			success: true,
			data: summary,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "RECONCILIATION_RUN_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

// ── GET /summary ──────────────────────────────────────────────────────────────
router.get("/summary", requireAdmin, async (_req: Request, res: Response) => {
	try {
		const summary = await lifecycleGovernanceService.getLifecycleConsoleSummary();
		return res.json({
			success: true,
			data: summary,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "LIFECYCLE_SUMMARY_FAILED", message: err?.message ?? "Unknown error", retryable: true },
		});
	}
});

// ── POST /quarantine/:id/resolve ──────────────────────────────────────────────
router.post("/quarantine/:id/resolve", requireAdmin, async (req: Request, res: Response) => {
	try {
		const id = Number(req.params.id);
		const resolvedBy = String((req as any).user?.id ?? "unknown");
		const { action, notes } = (req.body || {}) as { action?: "resolved" | "dismissed"; notes?: string };
		if (action !== "resolved" && action !== "dismissed") {
			return res.status(400).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "INVALID_ACTION", message: "action must be 'resolved' or 'dismissed'", retryable: false },
			});
		}
		const result = await lifecycleGovernanceService.resolveQuarantinedAction({
			id,
			resolvedBy,
			action,
			notes,
		});
		if (!result.success) {
			return res.status(404).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "QUARANTINE_ITEM_NOT_FOUND", message: result.message, retryable: false },
			});
		}
		return res.json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "QUARANTINE_RESOLVE_FAILED", message: err?.message ?? "Unknown error", retryable: false },
		});
	}
});

// ── GET /outbox ───────────────────────────────────────────────────────────────
router.get("/outbox", requireAdmin, async (req: Request, res: Response) => {
	try {
		const status = typeof req.query.status === "string" ? req.query.status : undefined;
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(100, Number(req.query.limit) || 25);
		const result = await instrumentLifecycleOutboxService.listOutboxEvents({ status, page, limit });
		return res.json({
			success: true,
			data: result.items,
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.0",
				page: result.page,
				limit: result.limit,
				total: result.total,
			},
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "OUTBOX_LIST_FAILED", message: err?.message ?? "Unknown error", retryable: true },
		});
	}
});

// ── POST /outbox/:id/retry ────────────────────────────────────────────────────
router.post("/outbox/:id/retry", requireAdmin, async (req: Request, res: Response) => {
	try {
		const result = await instrumentLifecycleOutboxService.retryOutboxEvent(req.params.id);
		if (!result.retried) {
			return res.status(404).json({
				success: false,
				data: null,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
				error: { error_code: "OUTBOX_ITEM_NOT_RETRYABLE", message: "Outbox item not found or already completed", retryable: false },
			});
		}
		return res.json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		return res.status(500).json({
			success: false,
			data: null,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
			error: { error_code: "OUTBOX_RETRY_FAILED", message: err?.message ?? "Unknown error", retryable: true },
		});
	}
});

export default router;
