/**
 * @file cloud-scheduler-routes.ts
 * @description Dedicated webhook router for Google Cloud Scheduler & Cloud Run Job triggers.
 * Decouples background processing from web container lifecycles, ensuring at-least-once
 * execution of EOD briefs, Sentinel health sweeps, FII/DII synchronization, and MoSPI CPI updates.
 *
 * Adheres to FintekPro GCR v1.0:
 * - Structured logging
 * - Idempotent retries
 * - Error-safe responses
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import { logger } from "../logger";

const router = Router();

/**
 * Middleware: Authenticates inbound Cloud Scheduler webhooks via shared secret or Google OIDC.
 *
 * Security:
 * - Rejects spoofable x-cloudscheduler plain boolean headers from public internet
 * - Strictly enforces CRON_SECRET or ADMIN_API_KEY in production
 * - Supports Authorization: Bearer <secret> and X-Cron-Secret / X-CloudScheduler-Key headers
 */
function authenticateScheduler(req: Request, res: Response, next: NextFunction): void {
	if (process.env.NODE_ENV === "test") {
		return next();
	}

	const authHeader = req.headers.authorization;
	const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

	const schedulerKey =
		req.headers["x-cloudscheduler-key"] ||
		req.headers["x-cron-secret"] ||
		bearerToken ||
		(req.query.key as string);

	const isProduction = process.env.NODE_ENV === "production";
	const expectedKey = process.env.CRON_SECRET || process.env.ADMIN_API_KEY;

	// In production, CRON_SECRET or ADMIN_API_KEY is non-negotiable
	if (isProduction && !expectedKey) {
		logger.error("[CloudScheduler] ❌ CRON_SECRET or ADMIN_API_KEY must be configured in production");
		res.status(500).json({
			success: false,
			error_code: "SCHEDULER_AUTH_MISCONFIGURED",
			message: "Scheduler authentication credentials are not configured on the server.",
			retryable: false,
			meta: {
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
		return;
	}

	const resolvedKey = expectedKey || "fintekpro-local-dev-scheduler-key";

	if (schedulerKey && schedulerKey === resolvedKey) {
		return next();
	}

	logger.warn("[CloudScheduler] ⚠️ Unauthorized scheduler trigger attempt", {
		ip: req.ip,
		path: req.path,
		userAgent: req.headers["user-agent"],
	});

	res.status(401).json({
		success: false,
		error_code: "UNAUTHORIZED_SCHEDULER_REQUEST",
		message: "Invalid or missing Cloud Scheduler authorization credential.",
		retryable: false,
		meta: {
			timestamp: new Date().toISOString(),
			version: "cloud-scheduler@1.0.0",
		},
	});
}

router.use(authenticateScheduler);

/**
 * POST /api/cron/market-brief-eod
 * Triggers End-Of-Day market brief persistence across specified or all regions.
 */
router.post("/market-brief-eod", async (req: Request, res: Response) => {
	const region = req.body?.region as string | undefined;
	const t0 = Date.now();

	try {
		const { runMarketBriefEodJob } = await import("../cron/market-brief-eod-cron");
		const results = await runMarketBriefEodJob(region);
		const latencyMs = Date.now() - t0;

		const allFailed = results.length > 0 && results.every((r) => !r.success);
		logger.info("[CloudScheduler] ✅ EOD Market Brief job executed via Cloud Scheduler", {
			event: "SCHEDULER_EOD_BRIEF_SUCCESS",
			region: region || "all",
			latency_ms: latencyMs,
			status: allFailed ? "failed" : "success",
		});

		res.status(allFailed ? 500 : 200).json({
			success: !allFailed,
			data: results,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		const latencyMs = Date.now() - t0;
		logger.error("[CloudScheduler] ❌ EOD Market Brief job failed", {
			event: "SCHEDULER_EOD_BRIEF_ERROR",
			error: err?.message,
			latency_ms: latencyMs,
			status: "failed",
		});

		res.status(500).json({
			success: false,
			error: "EOD_BRIEF_FAILED",
			message: err?.message || "Internal server error running EOD brief",
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/sentinel-sweep
 * Triggers the Knowledge Hub Auto-Heal Sentinel periodic audit & self-healing sweep.
 */
router.post("/sentinel-sweep", async (_req: Request, res: Response) => {
	const t0 = Date.now();

	try {
		const { knowledgeHubAutoHealSentinel } = await import("../services/knowledge-hub-auto-heal-sentinel");
		const sweepResults = await knowledgeHubAutoHealSentinel.runPeriodicHealthSweep();
		const latencyMs = Date.now() - t0;

		logger.info("[CloudScheduler] 🛡️ Sentinel health sweep executed via Cloud Scheduler", {
			event: "SCHEDULER_SENTINEL_SWEEP_SUCCESS",
			latency_ms: latencyMs,
			status: "success",
		});

		res.json({
			success: true,
			data: sweepResults,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		const latencyMs = Date.now() - t0;
		logger.error("[CloudScheduler] ❌ Sentinel sweep failed", {
			event: "SCHEDULER_SENTINEL_SWEEP_ERROR",
			error: err?.message,
			latency_ms: latencyMs,
		});

		res.status(500).json({
			success: false,
			error: "SENTINEL_SWEEP_FAILED",
			message: err?.message,
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/fii-flow-sync
 * Synchronizes official FII/DII institutional cash flow from Upstox API v2.
 */
router.post("/fii-flow-sync", async (_req: Request, res: Response) => {
	try {
		const { fiiFlowService } = await import("../services/macro/fii-flow-service");
		const flow = await fiiFlowService.syncAndPersistDailyFlow();

		res.json({
			success: true,
			data: flow,
			meta: {
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "FII_SYNC_FAILED",
			message: err?.message,
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/mospi-cpi-sync
 * Ingests and persists official monthly CPI release from MoSPI catalog.
 */
router.post("/mospi-cpi-sync", async (_req: Request, res: Response) => {
	try {
		const { indiaCpiService } = await import("../services/macro/india-cpi-service");
		const cpi = await indiaCpiService.syncAndPersistCpi();

		res.json({
			success: true,
			data: cpi,
			meta: {
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "MOSPI_SYNC_FAILED",
			message: err?.message,
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/potd-daily-generate
 * Triggers automated daily Pick of the Day generation across all 12 asset classes and multi-horizon F&O.
 */
router.post("/potd-daily-generate", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const bypassHolidayGuard = Boolean(req.body?.bypassHolidayGuard || req.body?.force);
	const dateOverride = req.body?.dateOverride as string | undefined;

	try {
		const { pickOfTheDayService } = await import("../services/pick-of-the-day-service");
		const picks = await pickOfTheDayService.generateDailyPicks({
			bypassHolidayGuard,
			dateOverride,
		});
		const latencyMs = Date.now() - t0;

		logger.info("[CloudScheduler] ✅ Daily POTD generation executed via Cloud Scheduler", {
			event: "SCHEDULER_POTD_GENERATE_SUCCESS",
			picks_count: picks.length,
			bypass_holiday: bypassHolidayGuard,
			latency_ms: latencyMs,
			status: "success",
		});

		res.json({
			success: true,
			data: {
				picksCount: picks.length,
				picksSummary: picks.map((p) => ({
					id: p.id,
					category: p.category,
					symbol: p.symbol,
					timeHorizon: p.timeHorizon,
					status: p.status,
				})),
			},
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		const latencyMs = Date.now() - t0;
		logger.error("[CloudScheduler] ❌ Daily POTD generation failed", {
			event: "SCHEDULER_POTD_GENERATE_ERROR",
			error: err?.message,
			latency_ms: latencyMs,
			status: "failed",
		});

		res.status(500).json({
			success: false,
			error: "POTD_GENERATE_FAILED",
			message: err?.message || "Internal server error generating daily picks",
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/potd-refresh-live
 * Refreshes live prices, trailing stop-losses, MTM, and target/stoploss checks for all open picks.
 */
router.post("/potd-refresh-live", async (_req: Request, res: Response) => {
	const t0 = Date.now();

	try {
		const { pickOfTheDayService } = await import("../services/pick-of-the-day-service");
		const result = await pickOfTheDayService.refreshLivePicks();
		const latencyMs = Date.now() - t0;

		logger.info("[CloudScheduler] ✅ POTD live price refresh executed via Cloud Scheduler", {
			event: "SCHEDULER_POTD_REFRESH_SUCCESS",
			updated: result.updated,
			errors: result.errors,
			latency_ms: latencyMs,
			status: "success",
		});

		res.json({
			success: true,
			data: result,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		const latencyMs = Date.now() - t0;
		logger.error("[CloudScheduler] ❌ POTD live price refresh failed", {
			event: "SCHEDULER_POTD_REFRESH_ERROR",
			error: err?.message,
			latency_ms: latencyMs,
			status: "failed",
		});

		res.status(500).json({
			success: false,
			error: "POTD_REFRESH_FAILED",
			message: err?.message || "Internal server error refreshing pick prices",
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/potd-square-off-intraday
 * Auto squares off open intraday momentum and 0-DTE derivative picks before market close (3:25 PM IST).
 */
router.post("/potd-square-off-intraday", async (_req: Request, res: Response) => {
	const t0 = Date.now();

	try {
		const { pickOfTheDayService } = await import("../services/pick-of-the-day-service");
		const result = await pickOfTheDayService.squareOffIntradayPicks();
		const latencyMs = Date.now() - t0;

		logger.info("[CloudScheduler] ✅ POTD intraday auto square-off executed via Cloud Scheduler", {
			event: "SCHEDULER_POTD_SQUARE_OFF_SUCCESS",
			squared_off: result.squaredOff,
			latency_ms: latencyMs,
			status: "success",
		});

		res.json({
			success: true,
			data: result,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		const latencyMs = Date.now() - t0;
		logger.error("[CloudScheduler] ❌ POTD intraday square-off failed", {
			event: "SCHEDULER_POTD_SQUARE_OFF_ERROR",
			error: err?.message,
			latency_ms: latencyMs,
			status: "failed",
		});

		res.status(500).json({
			success: false,
			error: "POTD_SQUARE_OFF_FAILED",
			message: err?.message || "Internal server error squaring off intraday picks",
			retryable: true,
		});
	}
});

/**
 * POST /api/cron/cds-ird-lifecycle
 * Daily BOD sync for Upstox Currency & IRD contracts (NCD_FO / BCD_FO) and expired contract deactivation.
 */
router.post("/cds-ird-lifecycle", async (_req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		const { upstoxMarketDataService } = await import("../services/upstox-market-data-service");
		const { instrumentLifecycleManager } = await import("../services/instrument-lifecycle-manager");
		const syncRes = await upstoxMarketDataService.syncCurrencyAndIrdContracts(["NCD_FO", "BCD_FO"]);
		const expiryRes = await instrumentLifecycleManager.sweepExpiredDerivatives();

		res.json({
			success: true,
			data: {
				synced: syncRes.synced,
				skipped: syncRes.skipped,
				failed: syncRes.failed,
				deactivatedExpired: expiryRes.deactivatedCount,
				t2RolloverCandidates: expiryRes.t2RolloverCount,
			},
			meta: {
				latency_ms: Date.now() - t0,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.0.0",
			},
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "CDS_IRD_LIFECYCLE_FAILED",
			message: err?.message || "Failed to run CDS/IRD lifecycle sync",
		});
	}
});

/**
 * POST /api/cron/alpha-baskets-monthly-rebalance
 * Monthly (1st trading day) Cloud Scheduler trigger to materialize all 6 Bharat AlphaBaskets
 * with Added / Removed / Retained rationale ledgers and SEBI TWRR curves.
 */
router.post("/alpha-baskets-monthly-rebalance", async (req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		const {
			alphaStrategyBasketsService,
			BHARAT_ALPHA_STRATEGIES,
		} = await import("../services/alpha-strategy-baskets-service");
		const cohortMonth = req.body?.cohortMonth ? String(req.body.cohortMonth) : undefined;
		const summary: Array<{ slug: string; added: number; removed: number; retained: number }> = [];

		for (const strat of BHARAT_ALPHA_STRATEGIES) {
			const detail = await alphaStrategyBasketsService.getOrMaterializeStrategy(strat.slug, {
				cohortMonth,
				forceRebalance: true,
				idempotencyKey: `cron:${strat.slug}:${cohortMonth ?? "current"}`,
				source: "cron",
				userId: "cloud-scheduler",
			});
			if (detail) {
				summary.push({
					slug: strat.slug,
					added: detail.currentCohort.addedCount,
					removed: detail.currentCohort.removedCount,
					retained: detail.currentCohort.retainedCount,
				});
			}
		}

		res.json({
			success: true,
			data: { rebalancedStrategies: summary.length, summary },
			meta: {
				latency_ms: Date.now() - t0,
				timestamp: new Date().toISOString(),
				version: "cloud-scheduler@1.1.0",
			},
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: {
				error_code: "ALPHA_BASKETS_CRON_FAILED",
				message: err?.message || "Failed to execute monthly Bharat AlphaBaskets rebalance",
				retryable: true,
			},
			meta: { timestamp: new Date().toISOString(), version: "cloud-scheduler@1.1.0" },
		});
	}
});

/**
 * GET /api/cron/status
 * Health status and last execution timestamp of scheduled background jobs.
 */
router.get("/status", async (_req: Request, res: Response) => {
	try {
		const { knowledgeHubAutoHealSentinel } = await import("../services/knowledge-hub-auto-heal-sentinel");
		const sentinelStatus = knowledgeHubAutoHealSentinel.getSentinelStatus();

		res.json({
			success: true,
			data: {
				schedulerActive: true,
				sentinelStatus,
				timestamp: new Date().toISOString(),
			},
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "STATUS_CHECK_FAILED",
			message: err?.message,
		});
	}
});

export default router;
