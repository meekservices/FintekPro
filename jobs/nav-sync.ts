#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-nav-sync
 *
 * Entrypoint for NAV sync as a Cloud Run Job.
 * Triggered by Cloud Scheduler: `30 15 * * 1-5` IST (3:30 PM after market close).
 *
 * This job replaces Phase 3 (mfSyncScheduler + amfiNavScheduler) from
 * background-schedulers.ts. Running as a Cloud Run Job means:
 *   - Zero CPU contention with live HTTP requests on fintekpro-app
 *   - Automatic retries handled by Cloud Run Jobs (max 3)
 *   - Logs visible separately in Cloud Logging with job_name label
 *
 * Deploy:
 *   gcloud run jobs create fintekpro-nav-sync \
 *     --image gcr.io/fintekpro/fintekpro-app:latest \
 *     --command "node" \
 *     --args "dist/jobs/nav-sync.js" \
 *     --region asia-south1 \
 *     --project fintekpro \
 *     --set-secrets DATABASE_URL=DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest \
 *     --vpc-connector fintekpro-vpc-connector \
 *     --max-retries 3 \
 *     --task-timeout 1800s
 *
 * Schedule:
 *   gcloud scheduler jobs create http fintekpro-nav-sync-trigger \
 *     --schedule "30 10 * * 1-5" \
 *     --uri "https://run.googleapis.com/apis/run.googleapis.com/v1/namespaces/fintekpro/jobs/fintekpro-nav-sync:run" \
 *     --oauth-service-account-email fintekpro-jobs@fintekpro.iam.gserviceaccount.com \
 *     --location asia-south1
 *
 * @module jobs/nav-sync
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-nav-sync";
const VERSION = "1.0.0";
const START_TIME = Date.now();

async function runJobBody(): Promise<number> {
	logger.info(`[${JOB_NAME}] Starting NAV sync job`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	let phasesSucceeded = 0;

	try {
		// Phase A: Mutual Fund NAV sync (AMFI)
		logger.info(`[${JOB_NAME}] Phase A: AMFI NAV sync`);
		try {
			const { amfiNavScheduler } = await import("../server/services/amfi-nav-scheduler");
			await amfiNavScheduler.runAMFIMasterSync();
			phasesSucceeded++;
			logger.info(`[${JOB_NAME}] Phase A complete: AMFI NAV sync`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase A failed (non-fatal)`, { error: String(err) });
		}

		// Phase B: MF sync (scheme metadata, portfolio linkage)
		logger.info(`[${JOB_NAME}] Phase B: MF scheme sync`);
		try {
			const { mfSyncScheduler } = await import("../server/services/mf-sync-scheduler");
			await mfSyncScheduler.runAMFIMasterSync();
			phasesSucceeded++;
			logger.info(`[${JOB_NAME}] Phase B complete: MF sync`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase B failed (non-fatal)`, { error: String(err) });
		}

		// Phase C: MF return metrics calculation (1Y, 3Y, 5Y CAGR)
		logger.info(`[${JOB_NAME}] Phase C: MF return metrics calculation`);
		try {
			const { mutualFundMetricsService } = await import("../server/services/mutual-fund-metrics-service");
			const result = await mutualFundMetricsService.batchUpdateReturns();
			phasesSucceeded++;
			logger.info(`[${JOB_NAME}] Phase C complete: ${result.successfulUpdates} schemes updated`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase C failed (non-fatal)`, { error: String(err) });
		}

		// Phase D: Model Portfolio Unitized NAV & History sync
		logger.info(`[${JOB_NAME}] Phase D: Model portfolio unitized NAV sync`);
		try {
			const { refreshAllPortfolioNavHistory } = await import("../server/services/model-portfolio-nav-service");
			const { db } = await import("../server/db");
			const navResult = await refreshAllPortfolioNavHistory(db);
			phasesSucceeded++;
			logger.info(`[${JOB_NAME}] Phase D complete: ${navResult.ok}/${navResult.total} model portfolios NAV updated`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase D failed (non-fatal)`, { error: String(err) });
		}

		const latencyMs = Date.now() - START_TIME;
		if (phasesSucceeded === 0) {
			logger.error(`[${JOB_NAME}] All NAV sync phases failed — returning non-zero exit code for Cloud Run retry`, {
				event: "JOB_FAILED",
				job_name: JOB_NAME,
				status: "error",
				latency_ms: latencyMs,
				retryable: true,
			});
			return 1;
		}
		logger.info(`[${JOB_NAME}] Job completed successfully`, {
			event: "JOB_COMPLETE",
			job_name: JOB_NAME,
			status: "success",
			phases_succeeded: phasesSucceeded,
			latency_ms: latencyMs,
		});
		return 0;
	} catch (err) {
		const latencyMs = Date.now() - START_TIME;
		logger.error(`[${JOB_NAME}] Job failed with unhandled error`, {
			event: "JOB_FAILED",
			job_name: JOB_NAME,
			status: "error",
			error: String(err),
			latency_ms: latencyMs,
			retryable: true,
		});
		return 1;
	}
}

async function run(): Promise<void> {
	const { executed, result } = await withDistributedLock("job:fintekpro-nav-sync", 1800, runJobBody);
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
