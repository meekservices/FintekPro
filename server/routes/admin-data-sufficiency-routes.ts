/**
 * Admin Data Sufficiency & Quality Assurance Routes
 *
 * Endpoints for monitoring data completeness, surfacing regulatory alerts,
 * and triggering immediate background enrichments for data gaps.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 */

import { Router, Request, Response } from "express";
import { dataSufficiencyEngine } from "../services/data-sufficiency-engine";
import { requireAdmin } from "../middleware/roleMiddleware";
import { logger } from "../logger";

export const adminDataSufficiencyRouter = Router();

adminDataSufficiencyRouter.use(requireAdmin);

/**
 * GET /api/admin/data-sufficiency/status
 * Real-time sufficiency statistics, coverage rates, and active warnings
 */
adminDataSufficiencyRouter.get("/status", async (req: Request, res: Response) => {
	const startTime = Date.now();
	try {
		const forceRefresh = req.query.force === "true";
		const stats = await dataSufficiencyEngine.getUniverseSufficiencyStats(forceRefresh);

		logger.info("Admin data sufficiency stats requested", {
			event: "ADMIN_DATA_SUFFICIENCY_VIEWED",
			latency_ms: Date.now() - startTime,
			status: "success",
		});

		return res.json({
			success: true,
			data: stats,
			meta: {
				timestamp: new Date().toISOString(),
				version: stats.engineVersion,
			},
		});
	} catch (error: any) {
		logger.error("Error retrieving data sufficiency status:", error);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "DATA_SUFFICIENCY_ERROR",
				message: error.message || "Failed to retrieve data sufficiency status.",
				retryable: true,
			},
		});
	}
});

/**
 * GET /api/admin/data-sufficiency/stocks
 * Paginated list of stocks flagged for data gaps or staleness
 */
adminDataSufficiencyRouter.get("/stocks", async (req: Request, res: Response) => {
	try {
		const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
		const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
		const search = req.query.search as string | undefined;
		const severity = req.query.severity as
			| "HEALTHY"
			| "STALE_WARNING"
			| "CRITICAL_INSUFFICIENT"
			| undefined;

		const result = await dataSufficiencyEngine.getInsufficientStocks({
			limit,
			offset,
			search,
			severity,
		});

		return res.json({
			success: true,
			data: result.stocks,
			pagination: {
				page: Math.floor(result.offset / Math.max(1, result.limit)) + 1,
				total: result.total,
				limit: result.limit,
				offset: result.offset,
			},
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.0.0",
			},
		});
	} catch (error: any) {
		logger.error("Error retrieving insufficient stocks:", error);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "INSUFFICIENT_STOCKS_FETCH_ERROR",
				message: error.message || "Failed to retrieve insufficient stocks list.",
				retryable: true,
			},
		});
	}
});

/**
 * POST /api/admin/data-sufficiency/sync
 * Manually or programmatically triggers telemetry synchronization & deactivation of unquoted symbols.
 */
adminDataSufficiencyRouter.post("/sync", async (req: Request, res: Response) => {
	try {
		const syncResult = await dataSufficiencyEngine.syncSufficiencyMetrics();
		const stats = await dataSufficiencyEngine.getUniverseSufficiencyStats(true);

		return res.json({
			success: true,
			data: {
				syncResult,
				stats,
			},
			meta: {
				timestamp: new Date().toISOString(),
				version: stats.engineVersion,
			},
		});
	} catch (error: any) {
		logger.error("Error executing data sufficiency sync:", error);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "SYNC_FAILED",
				message: error.message || "Failed to execute sync.",
				retryable: true,
			},
		});
	}
});

/**
 * POST /api/admin/data-sufficiency/trigger-enrichment
 * Admin-triggered or automated job to backfill missing ratios, filings, and prices
 */
adminDataSufficiencyRouter.post("/trigger-enrichment", async (req: Request, res: Response) => {
	try {
		// Immediately sync metrics, prices, ratios, and purge unquoted securities synchronously
		const syncResult = await dataSufficiencyEngine.syncSufficiencyMetrics();
		// Invalidate cache and fetch fresh universe stats immediately
		const stats = await dataSufficiencyEngine.getUniverseSufficiencyStats(true);
		// Trigger non-blocking deep background repair
		const result = await dataSufficiencyEngine.triggerSelfHealing();

		return res.json({
			success: true,
			data: {
				message: `Enrichment & telemetry reconciled. Overall sufficiency: ${stats.overallSufficiencyPercent}%. Active deficits: ${stats.criticalInsufficientCount}.`,
				status: result.triggered ? "RUNNING" : "HEALTHY",
				stats,
				syncResult,
			},
			meta: {
				timestamp: new Date().toISOString(),
				version: stats.engineVersion,
			},
		});
	} catch (error: any) {
		logger.error("Error triggering data enrichment:", error);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "TRIGGER_ENRICHMENT_FAILED",
				message: error.message || "Failed to trigger enrichment job.",
				retryable: false,
			},
		});
	}
});

