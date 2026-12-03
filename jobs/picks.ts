#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-picks
 *
 * Entrypoint for daily investment recommendations (Pick of the Day) as a Cloud Run Job.
 * Triggered by Cloud Scheduler: `15 3 * * *` UTC (08:45 AM IST Daily, strictly on market open days).
 *
 * Runs deterministic candidate evaluation across 11 asset classes:
 * - Stocks, Mutual Funds, Unlisted & Pre-IPO, Bonds, REITs/InvITs, ETFs, Global Stocks
 * - Real-time Google Search grounding check via Gemini (Phase 2)
 * - GCS PDF 1-Pager creation & FCM Push Broadcast (Phase 3)
 * - In-memory Redis cache warmup for sub-20ms market open load times
 *
 * Deploy:
 *   gcloud run jobs create fintekpro-picks \
 *     --image asia-south1-docker.pkg.dev/fintekpro/fintekpro-repo/fintekpro-app:latest \
 *     --command "node" \
 *     --args "dist/jobs/picks.js" \
 *     --region asia-south1 \
 *     --project fintekpro \
 *     --set-secrets DATABASE_URL=DATABASE_URL:latest,PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest \
 *     --vpc-connector fintekpro-vpc-connector \
 *     --vpc-egress all \
 *     --add-cloudsql-instances fintekpro:asia-south1:fintekpro-db \
 *     --max-retries 1 \
 *     --task-timeout 600s
 *
 * @module jobs/picks
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-picks";
const VERSION = "1.1.0";
const START_TIME = Date.now();

// Parse action mode from CLI arguments: --action=generate | --action=refresh | --action=square-off
const actionArg =
	process.argv.find((a) => a.startsWith("--action="))?.split("=")[1]?.toLowerCase() ||
	"generate";

async function runJobBody(): Promise<void> {
	logger.info(`[${JOB_NAME}] Starting pick execution job (action: ${actionArg})`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		action: actionArg,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	try {
		// Enforce market holiday guard rail: Cloud Run Job scheduled daily Mon-Fri
		// must strictly skip operations on exchange holidays
		const { marketHolidayService } = await import(
			"../server/services/market-holiday-service"
		);
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];

		const isTradingDay = marketHolidayService.isTradingDay(todayIST, "NSE");
		const hasSpecialSession = marketHolidayService.hasSpecialSession(todayIST, "NSE");

		if (!isTradingDay && !hasSpecialSession) {
			const holiday = marketHolidayService.getHoliday(todayIST, "NSE");
			const reason = holiday ? `Market Holiday: ${holiday.name}` : "Weekend / Closed Session";
			logger.info(
				`[${JOB_NAME}] Skipping pick operation (${actionArg}) — today (${todayIST}) is not an NSE trading or special session day (${reason}). Exiting cleanly.`,
				{
					event: "JOB_SKIPPED_HOLIDAY",
					job_name: JOB_NAME,
					action: actionArg,
					date: todayIST,
					reason,
					holiday_name: holiday?.name,
					status: "skipped",
				},
			);
			process.exit(0);
		}

		// Import service dynamically to ensure clean process boot
		const { pickOfTheDayService } = await import(
			"../server/services/pick-of-the-day-service"
		);

		let resultSummary: Record<string, unknown> = {};

		if (actionArg === "refresh") {
			logger.info(`[${JOB_NAME}] Invoking refreshLivePicks() to update prices and trail stop-losses...`);
			const refreshResult = await pickOfTheDayService.refreshLivePicks();
			resultSummary = {
				refreshed_count: refreshResult.updated,
				errors_count: refreshResult.errors,
			};
		} else if (actionArg === "square-off") {
			logger.info(`[${JOB_NAME}] Invoking squareOffIntradayPicks() for 3:25 PM IST auto-square-off...`);
			const squareOffResult = await pickOfTheDayService.squareOffIntradayPicks();
			resultSummary = {
				squared_off_count: squareOffResult.squaredOff,
			};
		} else {
			// Pre-warm Pro Thematic Screener synergy map before generating picks (0ms cache lookup)
			try {
				const { proThematicScreenerService } = await import(
					"../server/services/pro-thematic-screener-service"
				);
				const thematicMap = await proThematicScreenerService.getThematicSynergyMap();
				logger.info(`[${JOB_NAME}] Thematic synergy map pre-warmed for POTD generation`, {
					constituentsCount: thematicMap.size,
				});
			} catch (themeErr) {
				logger.warn(`[${JOB_NAME}] Thematic synergy map pre-warm skipped (non-fatal)`, { error: String(themeErr) });
			}

			logger.info(`[${JOB_NAME}] Invoking generateDailyPicks() across multi-asset universe...`);
			const picks = await pickOfTheDayService.generateDailyPicks();
			resultSummary = {
				picks_count: picks?.length ?? 0,
			};
		}

		const latencyMs = Date.now() - START_TIME;
		logger.info(`[${JOB_NAME}] Pick job completed successfully (${actionArg})`, {
			event: "JOB_COMPLETE",
			job_name: JOB_NAME,
			action: actionArg,
			status: "success",
			latency_ms: latencyMs,
			...resultSummary,
		});

		// Tear down database pool so the container process exits immediately without hanging
		try {
			const { pool } = await import("../server/db");
			if (pool && typeof pool.end === "function") {
				await pool.end();
			}
		} catch {
			// Non-fatal pool teardown
		}

		process.exit(0);
	} catch (err) {
		const latencyMs = Date.now() - START_TIME;
		logger.error(`[${JOB_NAME}] Job failed with error`, {
			event: "JOB_FAILED",
			job_name: JOB_NAME,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
			latency_ms: latencyMs,
			retryable: false,
		});

		try {
			const { pool } = await import("../server/db");
			if (pool && typeof pool.end === "function") {
				await pool.end();
			}
		} catch {
			// Non-fatal pool teardown
		}

		process.exit(1);
	}
}

async function run(): Promise<void> {
	const { executed } = await withDistributedLock(`job:fintekpro-picks:${actionArg}`, 600, runJobBody);
	if (!executed) {
		logger.info(`[${JOB_NAME}] Skipped (action=${actionArg}) — distributed lock held by another execution`);
		process.exit(0);
	}
}

run();
