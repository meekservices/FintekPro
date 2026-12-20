#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-enrichment
 *
 * Entrypoint for stock and MF data enrichment as a Cloud Run Job.
 * Triggered by Cloud Scheduler: `30 2 * * *` IST (2:30 AM daily, after NAV sync).
 *
 * Replaces Phase 3 (dataEnrichmentScheduler + financialDataScheduler)
 * from background-schedulers.ts.
 *
 * Deploy:
 *   gcloud run jobs create fintekpro-enrichment \
 *     --image gcr.io/fintekpro/fintekpro-app:latest \
 *     --command "node" \
 *     --args "dist/jobs/enrichment.js" \
 *     --region asia-south1 \
 *     --project fintekpro \
 *     --set-secrets DATABASE_URL=DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest \
 *     --vpc-connector fintekpro-vpc-connector \
 *     --max-retries 2 \
 *     --task-timeout 3600s \
 *     --memory 2Gi
 *
 * @module jobs/enrichment
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-enrichment";
const VERSION = "1.0.0";
const START_TIME = Date.now();

async function runJobBody(): Promise<number> {
	logger.info(`[${JOB_NAME}] Starting data enrichment job`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	try {
		// Phase A0: Official NSE Bhavcopy Settlement Ingestion (₹0 GCP Native)
		logger.info(`[${JOB_NAME}] Phase A0: Ingesting official NSE Bhavcopy settlement prices`);
		try {
			const { nseBhavcopyService } = await import(
				"../server/services/nse-bhavcopy-service"
			);
			const bhavResult = await nseBhavcopyService.syncLatestBhavcopy();
			logger.info(`[${JOB_NAME}] Phase A0 complete`, {
				tradeDate: bhavResult.tradeDate,
				updatedStocks: bhavResult.updatedStocks,
				bigQueryInserted: bhavResult.bigQueryInserted,
			});
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase A0 failed (non-fatal)`, { error: String(err) });
		}

		// Phase A0-BSE: Official BSE Bhavcopy Settlement Ingestion (₹0 GCP Native)
		logger.info(`[${JOB_NAME}] Phase A0-BSE: Ingesting official BSE Bhavcopy settlement prices`);
		try {
			const { bseBhavcopyService } = await import(
				"../server/services/bse-bhavcopy-service"
			);
			const bseResult = await bseBhavcopyService.syncLatestBhavcopy();
			logger.info(`[${JOB_NAME}] Phase A0-BSE complete`, {
				tradeDate: bseResult.tradeDate,
				updatedStocks: bseResult.updatedStocks,
				goldenInserted: bseResult.goldenInserted,
				totalTurnoverCr: bseResult.totalTurnoverCr,
			});
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase A0-BSE failed (non-fatal)`, { error: String(err) });
		}

		// Phase A0-SPH: Keep screener_price_history & benchmark indices fresh nightly
		logger.info(`[${JOB_NAME}] Phase A0-SPH: Syncing benchmark indices & stale screener_price_history symbols`);
		try {
			const { ingestBenchmarkSymbols, ingestPriceHistory } = await import(
				"../server/services/screener/screener-price-history-service"
			);
			const benchRes = await ingestBenchmarkSymbols(["^NSEI", "^BSESN", "^NSEBANK"]);
			const sphRes = await ingestPriceHistory(250, false, 0);
			logger.info(`[${JOB_NAME}] Phase A0-SPH complete`, {
				event: "ENRICHMENT_PRICE_HISTORY_SYNC",
				user_id: "SYSTEM",
				benchmarks: benchRes.length,
				processed: sphRes.processed,
				succeeded: sphRes.succeeded,
				rows: sphRes.totalRows,
				latency_ms: Date.now() - START_TIME,
				status: "success",
			});
		} catch (sphErr: unknown) {
			logger.warn(`[${JOB_NAME}] Phase A0-SPH failed (non-fatal)`, {
				event: "ENRICHMENT_PRICE_HISTORY_SYNC_WARN",
				user_id: "SYSTEM",
				latency_ms: Date.now() - START_TIME,
				status: "warning",
				error: sphErr instanceof Error ? sphErr.message : String(sphErr),
			});
		}

		// Phase A0-FO: Official NSE F&O Participant Open Interest Ingestion
		logger.info(`[${JOB_NAME}] Phase A0-FO: Ingesting official NSE F&O Participant OI`);
		try {
			const { nseFoParticipantService } = await import(
				"../server/services/nse-fo-participant-service"
			);
			const foResult = await nseFoParticipantService.syncParticipantOi();
			if (foResult) {
				logger.info(`[${JOB_NAME}] Phase A0-FO complete`, {
					tradeDate: foResult.tradeDate,
					fiiRatio: foResult.fiiIndexFuturesLongShortRatio,
					posture: foResult.institutionalPosture,
				});
			}
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase A0-FO failed (non-fatal)`, { error: String(err) });
		}

		// Phase A: Stock data enrichment (IndianAPI + Finnhub)
		logger.info(`[${JOB_NAME}] Phase A: Stock/financial data enrichment`);
		try {
			const { dataEnrichmentScheduler } = await import(
				"../server/services/data-enrichment-scheduler"
			);
			await dataEnrichmentScheduler.runEnrichmentJobs();
			logger.info(`[${JOB_NAME}] Phase A complete`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase A failed (non-fatal)`, { error: String(err) });
		}

		// Phase B: Financial metrics enrichment (PE, PB, ROE etc.)
		// Note: financialDataScheduler.start() creates a cron loop — not suitable for one-shot jobs.
		// Its data (FMP ratios/returns) is already covered by Phase A (dataEnrichmentScheduler)
		// so this phase is intentionally skipped in one-shot mode.
		logger.info(`[${JOB_NAME}] Phase B: Skipped (financialDataScheduler is cron-loop-only; covered by Phase A)`);

		// Phase C: MF comprehensive enrichment (ratings, returns, metrics)
		logger.info(`[${JOB_NAME}] Phase C: MF comprehensive enrichment`);
		try {
			const { runComprehensiveEnrichment } = await import(
				"../server/services/mf-comprehensive-enrichment-service"
			);
			await runComprehensiveEnrichment();
			logger.info(`[${JOB_NAME}] Phase C complete`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase C failed (non-fatal)`, { error: String(err) });
		}

		// Phase D: IRIS KFintech instrument seeding
		//   D1 — Fixed Deposit product catalog (GET /user/fixed-deposit/products)
		//   D2 — NPS fund options            (GET /user/nps/links)
		//   D3 — PMS + AIF catalog           (GET /pms/links + /aif/links)
		//   D4 — MF portfolio-holdings       (GET /sif/schemes/{code}/portfolio-holdings)
		//   D5 — MF factsheet enrichment     (GET /sif/schemes/{code}/factsheet)
		// All sub-jobs are independently non-fatal; skipped if IRIS_USERNAME not configured.
		logger.info(`[${JOB_NAME}] Phase D: IRIS instrument seeding (FD / NPS / PMS+AIF / MF enrichment)`);
		try {
			const { runAllSeedingJobs } = await import(
				"../server/services/iris-instrument-seeding-service"
			);
			await runAllSeedingJobs();
			logger.info(`[${JOB_NAME}] Phase D complete`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase D failed (non-fatal)`, { error: String(err) });
		}

		// Phase E: Model Portfolio Engine Nightly Execution (GCP Cloud Run Job offload)
		//   E1 — refreshAllModelPortfolioMetrics: CAGRs, Sharpe, Sortino, VaR-95, Vertex AI insights
		//   E2 — computeAndPersistAllPortfolioTWRRPeriods: 1M, 3M, 6M, YTD, 2Y, inception returns
		//   E3 — computeAndPersistDividendYields: trailing portfolio dividend yield
		//   E4 — refreshAllPortfolioNavHistory: Cloud SQL & BigQuery monthly NAV timeseries
		//   E5 — runNightlyModelPortfolioRebalance: drift detection & portfolio rebalance triggers
		logger.info(`[${JOB_NAME}] Phase E: Model Portfolio Engine execution (Metrics, TWRR, NAV, Rebalance)`);
		try {
			const {
				refreshAllModelPortfolioMetrics,
				computeAndPersistAllPortfolioTWRRPeriods,
				computeAndPersistDividendYields,
			} = await import("../server/services/model-portfolio-metrics-service");
			const { refreshAllPortfolioNavHistory } = await import(
				"../server/services/model-portfolio-nav-service"
			);
			const { runNightlyModelPortfolioRebalance } = await import(
				"../server/services/model-portfolio-quant-service"
			);
			const { db } = await import("../server/db");

			logger.info(`[${JOB_NAME}] Phase E1: Refreshing model portfolio metrics`);
			await refreshAllModelPortfolioMetrics();

			logger.info(`[${JOB_NAME}] Phase E2: Computing TWRR periods`);
			await computeAndPersistAllPortfolioTWRRPeriods();

			logger.info(`[${JOB_NAME}] Phase E3: Computing dividend yields`);
			await computeAndPersistDividendYields();

			logger.info(`[${JOB_NAME}] Phase E4: Refreshing model portfolio NAV histories`);
			await refreshAllPortfolioNavHistory(db);

			logger.info(`[${JOB_NAME}] Phase E5: Running nightly quant rebalance check`);
			await runNightlyModelPortfolioRebalance();

			logger.info(`[${JOB_NAME}] Phase E complete`);
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase E failed (non-fatal)`, { error: String(err) });
		}

		// Phase F: Quant Pre-Warming & Fleet Synergy (Covariance Matrix & Thematic Synergy Map)
		logger.info(`[${JOB_NAME}] Phase F: Pre-warming Quant Covariance & Pro Thematic Synergy Map`);
		try {
			// Phase F0: Materialize normalized quarterly financials for thematic screeners
			try {
				const { stockQuarterlyFinancialsService } = await import(
					"../server/services/stock-quarterly-financials-service"
				);
				const qSync = await stockQuarterlyFinancialsService.syncAllFromScreener(1000);
				logger.info(`[${JOB_NAME}] Phase F0: Stock Quarterly Financials populated`, qSync);
			} catch (qErr: any) {
				logger.warn(`[${JOB_NAME}] Phase F0 quarterly financials non-fatal warning:`, { error: String(qErr) });
			}

			const { proThematicScreenerService } = await import(
				"../server/services/pro-thematic-screener-service"
			);
			const thematicMap = await proThematicScreenerService.getThematicSynergyMap();
			logger.info(`[${JOB_NAME}] Phase F1: Pro Thematic Synergy Map pre-warmed`, {
				constituentsCount: thematicMap.size,
			});

			const { quantOrchestrator } = await import(
				"../server/services/quant/quant-orchestrator"
			);
			await quantOrchestrator.prewarmCovarianceCache();
			logger.info(`[${JOB_NAME}] Phase F2: Quant Covariance cache pre-warmed`);

			// Phase F3: Data Sufficiency & Telemetry Sync
			const { dataSufficiencyEngine } = await import(
				"../server/services/data-sufficiency-engine"
			);
			const syncRes = await dataSufficiencyEngine.syncSufficiencyMetrics();
			logger.info(`[${JOB_NAME}] Phase F3: Data sufficiency metrics synced to listed_stocks`, syncRes);

			// Phase F4: Vectorized Technical Indicators Materialization & Auto Self-Healing
			const { materializeAllTechnicalIndicators } = await import(
				"../server/services/screener/screener-enrichment-engine"
			);
			const techRes = await materializeAllTechnicalIndicators({ concurrency: 25, refreshSnapshots: true });
			logger.info(`[${JOB_NAME}] Phase F4: Technical indicators materialized across universe`, techRes);

			const healRes = await dataSufficiencyEngine.autoSelfHealIfDegraded(true);
			logger.info(`[${JOB_NAME}] Phase F5: Data sufficiency auto-healing evaluated`, {
				triggered: healRes.triggered,
				message: healRes.message,
				overallSufficiency: healRes.stats?.overallSufficiencyPercent,
			});
		} catch (err) {
			logger.warn(`[${JOB_NAME}] Phase F failed (non-fatal)`, { error: String(err) });
		}

		const latencyMs = Date.now() - START_TIME;
		logger.info(`[${JOB_NAME}] Job completed successfully`, {
			event: "JOB_COMPLETE",
			job_name: JOB_NAME,
			status: "success",
			latency_ms: latencyMs,
		});
		return 0;

	} catch (err) {
		const latencyMs = Date.now() - START_TIME;
		logger.error(`[${JOB_NAME}] Job failed`, {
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
	const { executed, result } = await withDistributedLock("job:fintekpro-enrichment", 3600, runJobBody);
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
