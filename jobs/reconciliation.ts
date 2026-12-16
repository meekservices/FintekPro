#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-reconciliation
 *
 * Autonomous daily financial reconciliation, corporate-action ingestion/adjustment,
 * and WORM audit-chain integrity verification.
 *
 * Replaces stranded in-process schedulers disabled by RUN_BACKGROUND_SCHEDULERS=false
 * in production Cloud Run web containers.
 *
 * Recommended Cloud Scheduler trigger: `30 19 * * *` UTC (01:00 AM IST daily).
 *
 * @module jobs/reconciliation
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-reconciliation";
const VERSION = "1.0.0";
const START_TIME = Date.now();

interface PhaseOutcome {
	phase: string;
	status: "success" | "failed";
	latency_ms: number;
	details?: Record<string, unknown>;
	error?: string;
}

/**
 * Executes a single isolated reconciliation phase with structured telemetry so one
 * upstream failure never aborts unrelated financial reconciliation phases.
 *
 * @param phase - Human-readable phase identifier
 * @param fn - Async phase handler returning optional telemetry details
 * @returns Structured outcome with latency and error details
 */
async function runPhase(
	phase: string,
	fn: () => Promise<Record<string, unknown> | undefined>,
): Promise<PhaseOutcome> {
	const t0 = Date.now();
	try {
		const details = await fn();
		const latency_ms = Date.now() - t0;
		logger.info(`[${JOB_NAME}] Phase complete: ${phase}`, {
			event: "RECONCILIATION_PHASE_COMPLETE",
			job_name: JOB_NAME,
			phase,
			status: "success",
			latency_ms,
			...details,
		});
		return { phase, status: "success", latency_ms, details };
	} catch (err: unknown) {
		const latency_ms = Date.now() - t0;
		const message = err instanceof Error ? err.message : String(err);
		logger.error(`[${JOB_NAME}] Phase failed: ${phase}`, {
			event: "RECONCILIATION_PHASE_FAILED",
			job_name: JOB_NAME,
			phase,
			status: "error",
			latency_ms,
			error: message,
			retryable: true,
		});
		return { phase, status: "failed", latency_ms, error: message };
	}
}

/**
 * Main locked job body. Never calls process.exit() so withDistributedLock()
 * always releases the lock cleanly.
 *
 * @returns Exit code (0 when all phases succeed, 1 if any critical phase fails)
 */
async function runJobBody(): Promise<number> {
	logger.info(`[${JOB_NAME}] Starting autonomous reconciliation job`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	const outcomes: PhaseOutcome[] = [];

	// Phase 1: Daily Payment & Order Reconciliation (T-1)
	outcomes.push(
		await runPhase("daily_payment_order_reconciliation", async () => {
			const { dailyReconciliationService } = await import(
				"../server/services/daily-reconciliation-service"
			);
			const yesterday = new Date();
			yesterday.setDate(yesterday.getDate() - 1);
			const report = await dailyReconciliationService.runDailyReconciliation(
				yesterday,
				"cloud_run_job",
			);
			if (report.summary.discrepancyCount > 0) {
				logger.warn(`[${JOB_NAME}] Daily reconciliation discrepancies detected`, {
					event: "RECONCILIATION_DISCREPANCIES",
					report_id: report.id,
					discrepancy_count: report.summary.discrepancyCount,
				});
			}
			return {
				report_id: report.id,
				total_transactions: report.summary.totalTransactions,
				discrepancy_count: report.summary.discrepancyCount,
			};
		}),
	);

	// Phase 2: Broker EOD Reconciliation (Upstox)
	outcomes.push(
		await runPhase("upstox_eod_reconciliation", async () => {
			const { upstoxReconciliationService } = await import(
				"../server/services/upstox-reconciliation-service"
			);
			const report = await upstoxReconciliationService.runEODReconciliation();
			return {
				total_orders: (report as any)?.totalOrders ?? 0,
				discrepancies: (report as any)?.discrepancies?.length ?? 0,
			};
		}),
	);

	// Phase 3: NSE Corporate Actions Ingestion + Backward Price Adjustments
	outcomes.push(
		await runPhase("nse_corporate_actions_ingestion", async () => {
			const { nseCorporateActionsIngestionService } = await import(
				"../server/services/golden-pricing/nse-corporate-actions-ingestion-service"
			);
			const ingestion = await nseCorporateActionsIngestionService.ingestAndTriggerAdjustments();
			return {
				success: ingestion.success,
				fetched: (ingestion as any).fetchedCount ?? 0,
				upserted: (ingestion as any).upsertedCount ?? 0,
			};
		}),
	);

	outcomes.push(
		await runPhase("corporate_actions_price_adjustments", async () => {
			const { corporateActionsAdjustmentWorker } = await import(
				"../server/services/golden-pricing/corporate-actions-adjustment-worker"
			);
			const results = await corporateActionsAdjustmentWorker.processPendingCorporateActions();
			const succeeded = results.filter((r) => r.success).length;
			return {
				total_processed: results.length,
				succeeded,
				failed: results.length - succeeded,
			};
		}),
	);

	// Phase 4: WORM Audit Chain Integrity Verification
	outcomes.push(
		await runPhase("audit_chain_integrity_verification", async () => {
			const { auditIntegrityChecker } = await import(
				"../server/services/audit-integrity-checker"
			);
			const result = await auditIntegrityChecker.runIntegrityCheck();
			return {
				valid: (result as any)?.valid ?? (result as any)?.isValid ?? true,
				checked_records: (result as any)?.checkedRecords ?? 0,
			};
		}),
	);

	const failedPhases = outcomes.filter((o) => o.status === "failed");
	const latencyMs = Date.now() - START_TIME;

	logger.info(`[${JOB_NAME}] Job finished`, {
		event: failedPhases.length === 0 ? "JOB_COMPLETE" : "JOB_PARTIAL_FAILURE",
		job_name: JOB_NAME,
		status: failedPhases.length === 0 ? "success" : "partial_failure",
		phases_total: outcomes.length,
		phases_failed: failedPhases.length,
		failed_phase_names: failedPhases.map((p) => p.phase),
		latency_ms: latencyMs,
	});

	return failedPhases.length === 0 ? 0 : 1;
}

async function teardownAndExit(exitCode: number): Promise<void> {
	try {
		const { closePool } = await import("../server/db");
		await closePool();
	} catch {
		// Non-fatal pool teardown
	}
	process.exit(exitCode);
}

async function run(): Promise<void> {
	const { executed, result } = await withDistributedLock(
		"job:fintekpro-reconciliation",
		1800,
		runJobBody,
	);
	if (!executed) {
		logger.info(`[${JOB_NAME}] Skipped — distributed lock held by another execution`);
		await teardownAndExit(0);
		return;
	}
	await teardownAndExit(result ?? 0);
}

run();
