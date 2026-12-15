#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-prop-algo-paper
 *
 * Autonomous ₹20L Proprietary Algo Paper Trading Evaluation Cycle Worker.
 * Triggered by Cloud Scheduler every 30 minutes Mon–Fri during India NSE/BSE
 * (04:00–09:45 UTC / 09:30–15:15 IST) and US NYSE/NASDAQ (13:30–20:00 UTC) sessions.
 *
 * Compliance (FintekPro GCR v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Strict Chinese Wall: operates exclusively on isolated prop_paper_* tables
 *   - Distributed lock prevents overlapping executions
 *   - Structured observability logs with latency_ms and status
 *
 * @module jobs/prop-algo-paper
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-prop-algo-paper";
const VERSION = "1.0.0";
const START_TIME = Date.now();

/**
 * Determines whether the current UTC timestamp falls inside active India NSE/BSE
 * or US NYSE/NASDAQ market sessions.
 *
 * Inputs: now (Date)
 * Outputs: { active: boolean; session: string }
 * Edge cases: returns inactive on Saturday/Sunday unless FORCE_PROP_PAPER_CYCLE=true.
 */
function isActiveMarketSessionUtc(now: Date): {
	active: boolean;
	session: string;
	marketFilter: "all" | "india" | "us";
} {
	if (process.env.FORCE_PROP_PAPER_CYCLE === "true") {
		return { active: true, session: "FORCED", marketFilter: "all" };
	}
	const day = now.getUTCDay();
	if (day === 0 || day === 6) return { active: false, session: "weekend", marketFilter: "all" };
	const minsUtc = now.getUTCHours() * 60 + now.getUTCMinutes();
	// India NSE/BSE: 09:30 - 15:15 IST => 04:00 (240) - 09:45 (585) UTC
	if (minsUtc >= 240 && minsUtc <= 585) {
		return { active: true, session: "INDIA_NSE", marketFilter: "india" };
	}
	// US NYSE/NASDAQ: 13:30 (810) - 20:00 (1200) UTC (covers EDT & EST)
	if (minsUtc >= 810 && minsUtc <= 1200) {
		return { active: true, session: "US_ALPACA", marketFilter: "us" };
	}
	return { active: false, session: "off_hours", marketFilter: "all" };
}

/**
 * Executes one autonomous prop paper evaluation cycle.
 * Inputs: none
 * Outputs: exit code (0 on success/skip, 1 on fatal error)
 */
async function runJobBody(): Promise<number> {
	const now = new Date();
	const { active, session, marketFilter } = isActiveMarketSessionUtc(now);
	logger.info(`[${JOB_NAME}] Starting prop algo paper cycle job`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		version: VERSION,
		session,
		marketFilter,
		active,
		timestamp: now.toISOString(),
	});

	if (!active) {
		logger.info(`[${JOB_NAME}] Outside active India/US market hours (${session}) — skipping cycle`, {
			event: "JOB_SKIPPED_OFF_HOURS",
			job_name: JOB_NAME,
			session,
			latency_ms: Date.now() - START_TIME,
			status: "skipped",
		});
		return 0;
	}

	// Exchange-aware market holiday guard (prevents evaluating against stale quotes on weekday holidays)
	if (session === "INDIA_NSE" || session === "US_ALPACA") {
		try {
			const { marketHolidayService } = await import("../server/services/market-holiday-service");
			const exchange = session === "INDIA_NSE" ? "NSE" : "NYSE";
			const dateKey =
				session === "INDIA_NSE"
					? new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().split("T")[0]
					: now.toISOString().split("T")[0];
			const isOpen =
				marketHolidayService.isTradingDay(dateKey, exchange) ||
				(exchange === "NSE" && marketHolidayService.hasSpecialSession(dateKey, "NSE"));
			if (!isOpen) {
				const holiday = marketHolidayService.getHoliday(dateKey, exchange);
				logger.info(
					`[${JOB_NAME}] Skipping ${session} cycle — ${dateKey} is a ${exchange} holiday (${holiday?.name || "Closed"})`,
					{
						event: "JOB_SKIPPED_HOLIDAY",
						job_name: JOB_NAME,
						session,
						exchange,
						date: dateKey,
						latency_ms: Date.now() - START_TIME,
						status: "skipped",
					},
				);
				return 0;
			}
		} catch (holErr) {
			logger.warn(`[${JOB_NAME}] Exchange holiday check skipped (non-fatal)`, {
				error: holErr instanceof Error ? holErr.message : String(holErr),
			});
		}
	}

	try {
		const { propAlgoPaperEngine } = await import(
			"../server/services/prop-algo-paper-engine"
		);

		await propAlgoPaperEngine.ensureInitialized();
		const res = await propAlgoPaperEngine.runPaperEvaluationCycle("cron", marketFilter);

		logger.info(`[${JOB_NAME}] ${session} paper evaluation cycle completed`, {
			event: "JOB_COMPLETE",
			job_name: JOB_NAME,
			session,
			marketFilter,
			executedTrades: res.executedTrades,
			skippedNoPrice: res.skippedNoPrice,
			rmsBlocked: res.rmsBlocked,
			latency_ms: Date.now() - START_TIME,
			status: "success",
		});
		return 0;
	} catch (err: unknown) {
		logger.error(`[${JOB_NAME}] Prop algo paper cycle failed`, {
			event: "JOB_FAILED",
			job_name: JOB_NAME,
			session,
			error: err instanceof Error ? err.message : String(err),
			latency_ms: Date.now() - START_TIME,
			status: "error",
		});
		return 1;
	}
}

async function run(): Promise<void> {
	const { executed, result } = await withDistributedLock(
		"job:fintekpro-prop-algo-paper",
		600,
		runJobBody,
	);
	if (!executed) {
		logger.info(`[${JOB_NAME}] Skipped — distributed lock held by another execution`);
	}
	try {
		const { closePool } = await import("../server/db");
		await closePool();
	} catch {}
	process.exit(executed ? (result ?? 0) : 0);
}

run();
