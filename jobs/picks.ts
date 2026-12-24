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

async function runJobBody(): Promise<number> {
	logger.info(`[${JOB_NAME}] Starting pick execution job (action: ${actionArg})`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		action: actionArg,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	try {
		// Exchange-aware market holiday guard rail:
		// - NSE open (regular or special session): full multi-asset universe
		// - NSE holiday on a weekday while NYSE (Global Stocks) or MCX (Commodities) is open:
		//   run only the open-exchange categories instead of halting global/MCX coverage
		// - All exchanges closed (weekends / global holidays): exit cleanly
		const { marketHolidayService } = await import(
			"../server/services/market-holiday-service"
		);
		await marketHolidayService.hydrateFromDatabase().catch(() => {});
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];

		const isNseTradingDay =
			marketHolidayService.isTradingDay(todayIST, "NSE") ||
			marketHolidayService.hasSpecialSession(todayIST, "NSE");
		const isMcxTradingDay = marketHolidayService.isTradingDay(todayIST, "MCX");
		const isUsTradingDay = marketHolidayService.isTradingDay(todayIST, "NYSE");

		const holidayCategories: Array<"global_stocks" | "commodities"> = [];
		if (!isNseTradingDay) {
			if (isUsTradingDay) holidayCategories.push("global_stocks");
			if (isMcxTradingDay) holidayCategories.push("commodities");
		}

		const shouldSkipCompletely =
			actionArg === "square-off"
				? !isNseTradingDay
				: !isNseTradingDay && holidayCategories.length === 0;

		if (shouldSkipCompletely) {
			const holiday = marketHolidayService.getHoliday(todayIST, "NSE");
			const reason = holiday ? `Market Holiday: ${holiday.name}` : "Weekend / Closed Session";
			logger.info(
				`[${JOB_NAME}] Skipping pick operation (${actionArg}) — today (${todayIST}) has no open exchange sessions (${reason}). Exiting cleanly.`,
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
			return 0;
		}

		// Import service dynamically to ensure clean process boot
		const { pickOfTheDayService } = await import(
			"../server/services/pick-of-the-day-service"
		);

		let resultSummary: Record<string, unknown> = {};

		if (actionArg === "refresh") {
			logger.info(`[${JOB_NAME}] Invoking refreshLivePicks() to update prices and trail stop-losses...`);
			const refreshResult = await pickOfTheDayService.refreshLivePicks({
				awaitPostRefreshTasks: true,
			});
			resultSummary = {
				refreshed_count: refreshResult.updated,
				errors_count: refreshResult.errors,
				session_mode: isNseTradingDay ? "FULL_NSE" : "HOLIDAY_GLOBAL_MCX",
			};
		} else if (actionArg === "square-off") {
			logger.info(`[${JOB_NAME}] Invoking squareOffIntradayPicks() for 3:25 PM IST auto-square-off...`);
			const squareOffResult = await pickOfTheDayService.squareOffIntradayPicks({
				awaitPostRefreshTasks: true,
			});
			resultSummary = {
				squared_off_count: squareOffResult.squaredOff,
			};
		} else {
			// Pre-warm Pro Thematic Screener synergy map before generating picks (0ms cache lookup)
			if (isNseTradingDay) {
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
			}

			const sessionMode: "FULL_NSE" | "HOLIDAY_GLOBAL_MCX" = isNseTradingDay
				? "FULL_NSE"
				: "HOLIDAY_GLOBAL_MCX";
			const exchangeNote = isNseTradingDay
				? undefined
				: `NSE closed (${marketHolidayService.getHoliday(todayIST, "NSE")?.name || "Holiday"}); running open exchanges: ${holidayCategories.join(", ")}`;

			logger.info(
				`[${JOB_NAME}] Invoking generateDailyPicks() (${sessionMode}${exchangeNote ? ` — ${exchangeNote}` : ""})...`,
			);
			const picks = isNseTradingDay
				? await pickOfTheDayService.generateDailyPicks()
				: await pickOfTheDayService.generateDailyPicks({
						bypassHolidayGuard: true,
						categoriesFilter: holidayCategories,
					});

			const expectedCategories = isNseTradingDay
				? [
						"listed_stocks",
						"mutual_funds",
						"bonds",
						"unlisted",
						"pre_ipo",
						"global_stocks",
						"etfs",
						"reits_invits",
						"sgb",
						"fixed_deposits",
						"derivatives",
						"commodities",
						"currency_derivatives",
					]
				: holidayCategories;
			const coveredSet = new Set((picks ?? []).map((p) => p.category));
			const categoriesCovered = Array.from(coveredSet);
			const categoriesMissing = expectedCategories.filter((c) => !coveredSet.has(c as any));
			const boilerplateFallbackCount = (picks ?? []).filter((p) =>
				(p.rationale || "").toLowerCase().includes("technical outlook remains positive"),
			).length;

			resultSummary = {
				picks_count: picks?.length ?? 0,
				session_mode: sessionMode,
				categories_covered: categoriesCovered.length,
				categories_missing: categoriesMissing.length,
				boilerplate_fallbacks: boilerplateFallbackCount,
			};

			// Automated Clara-CIO Morning Scorecard to Google Chat / Gmail (non-fatal)
			try {
				const { workspaceInstitutionalBridge } = await import(
					"../server/services/workspace-institutional-bridge"
				);
				await workspaceInstitutionalBridge.dispatchPotdMorningScorecard({
					recoDate: todayIST,
					sessionMode,
					totalPicks: picks?.length ?? 0,
					categoriesCovered,
					categoriesMissing,
					boilerplateFallbackCount,
					latencyMs: Date.now() - START_TIME,
					exchangeNote,
				});
			} catch (scorecardErr) {
				logger.warn(`[${JOB_NAME}] Clara-CIO Morning Scorecard dispatch skipped (non-fatal)`, {
					error: scorecardErr instanceof Error ? scorecardErr.message : String(scorecardErr),
				});
			}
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

		return 0;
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
		return 1;
	}
}

async function run(): Promise<void> {
	const { executed, result } = await withDistributedLock(`job:fintekpro-picks:${actionArg}`, 600, runJobBody);
	if (!executed) {
		logger.info(`[${JOB_NAME}] Skipped (action=${actionArg}) — distributed lock held by another execution`);
	}
	try {
		const { closePool } = await import("../server/db");
		await closePool();
	} catch {}
	process.exit(executed ? (result ?? 0) : 0);
}

run();
