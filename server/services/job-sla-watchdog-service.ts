/**
 * @module job-sla-watchdog-service
 * @description Institutional Dead-Man's Switch & SLA Watchdog for FintekPro Cloud Run Jobs.
 *
 * Purpose:
 *   Tracks completion heartbeats of all scheduled Cloud Run jobs against their
 *   expected freshness SLAs and raises structured CRITICAL/WARNING alerts when a job
 *   misses its window (e.g. `fintekpro-picks`, `fintekpro-nav-sync`, `fintekpro-premarket-watchdog`).
 *
 * GCR v1.0 Compliance:
 *   - Pure deterministic evaluator (`evaluateJobSlaStatus`)
 *   - Emits structured logs `{ event, job_id, latency_ms, status }` and reports to `telemetryBus`
 *
 * @version 1.0.0
 */

import { logger } from "../logger";
import { withEngineEnvelopeSync, type EngineEnvelopeResult } from "./engine-envelope";

export const JOB_SLA_WATCHDOG_VERSION = "1.0.0";

export interface JobSlaDefinition {
	jobName: string;
	description: string;
	/** Maximum allowed age in hours between successful runs before SLA breach */
	maxStalenessHours: number;
	severityOnBreach: "CRITICAL" | "WARNING";
	/** True if job only runs on NSE trading weekdays */
	tradingDaysOnly?: boolean;
}

export const CLOUD_RUN_JOB_SLAS: readonly JobSlaDefinition[] = [
	{ jobName: "fintekpro-picks", description: "Daily Pick of the Day generation", maxStalenessHours: 26, severityOnBreach: "CRITICAL", tradingDaysOnly: true },
	{ jobName: "fintekpro-premarket-watchdog", description: "Pre-market macro & quote readiness check", maxStalenessHours: 26, severityOnBreach: "CRITICAL", tradingDaysOnly: true },
	{ jobName: "fintekpro-nav-sync", description: "AMFI / MF NAV daily sync", maxStalenessHours: 28, severityOnBreach: "CRITICAL" },
	{ jobName: "fintekpro-market-intel", description: "DMIE / GMTE macro & sector intelligence", maxStalenessHours: 12, severityOnBreach: "WARNING", tradingDaysOnly: true },
	{ jobName: "fintekpro-enrichment", description: "Screener & fundamentals enrichment", maxStalenessHours: 36, severityOnBreach: "WARNING" },
	{ jobName: "fintekpro-rebalance", description: "Portfolio drift & auto-rebalance evaluation", maxStalenessHours: 28, severityOnBreach: "WARNING", tradingDaysOnly: true },
	{ jobName: "fintekpro-compliance", description: "SEBI / KYC / Surveillance compliance sweep", maxStalenessHours: 28, severityOnBreach: "CRITICAL" },
	{ jobName: "fintekpro-regulatory-sync", description: "SEBI / RBI / CBDT circular polling", maxStalenessHours: 48, severityOnBreach: "WARNING" },
	{ jobName: "fintekpro-data-maintenance", description: "Master-data hygiene & snapshot rebuild", maxStalenessHours: 36, severityOnBreach: "WARNING" },
	{ jobName: "fintekpro-prop-algo-paper", description: "Autonomous ₹20L prop algo paper evaluation cycles (India NSE & US Alpaca)", maxStalenessHours: 26, severityOnBreach: "CRITICAL", tradingDaysOnly: true },
] as const;

export interface JobHeartbeat {
	jobName: string;
	lastSuccessAt: string; // ISO timestamp
	lastStatus: "success" | "failed";
	durationMs?: number;
	error?: string;
}

export interface JobSlaEvaluation {
	jobName: string;
	description: string;
	status: "HEALTHY" | "WARNING" | "CRITICAL" | "NEVER_REPORTED";
	lastSuccessAt: string | null;
	ageHours: number | null;
	maxStalenessHours: number;
	breached: boolean;
	message: string;
}

export interface JobSlaReport {
	overallStatus: "HEALTHY" | "DEGRADED" | "CRITICAL";
	evaluatedAt: string;
	totalJobs: number;
	healthyCount: number;
	breachedCount: number;
	criticalBreaches: number;
	jobs: JobSlaEvaluation[];
}

/**
 * Pure deterministic Dead-Man's Switch SLA evaluator.
 *
 * @param heartbeats - Map or array of latest job execution heartbeats
 * @param nowIso - Evaluation reference timestamp (ISO string)
 * @param slaDefs - Optional SLA definitions (defaults to `CLOUD_RUN_JOB_SLAS`)
 * @returns GCR v1.0 enveloped JobSlaReport
 */
export function evaluateJobSlaStatus(
	heartbeats: JobHeartbeat[],
	nowIso: string = new Date().toISOString(),
	slaDefs: readonly JobSlaDefinition[] = CLOUD_RUN_JOB_SLAS,
): EngineEnvelopeResult<JobSlaReport> {
	return withEngineEnvelopeSync<JobSlaReport>(
		{
			engineId: "job-sla-watchdog",
			engineName: "Cloud Run Job SLA Dead-Man's Switch",
			engineVersion: JOB_SLA_WATCHDOG_VERSION,
			category: "Background Services",
			inputsUsed: { jobsMonitored: slaDefs.length, heartbeatsProvided: heartbeats.length, nowIso },
			formulaApplied: "SLA_Breach = (now - lastSuccessAt) > maxStalenessHours OR lastStatus == 'failed'",
			calculationTimestamp: nowIso,
			itemsProcessed: slaDefs.length,
			getQualityScore: (r) => (r.overallStatus === "HEALTHY" ? 100 : r.overallStatus === "DEGRADED" ? 70 : 30),
			getIntermediateSteps: (r) => ({
				healthyCount: r.healthyCount,
				breachedCount: r.breachedCount,
				criticalBreaches: r.criticalBreaches,
			}),
		},
		() => {
			const nowMs = new Date(nowIso).getTime();
			const hbByName = new Map(heartbeats.map((h) => [h.jobName, h]));

			const jobs: JobSlaEvaluation[] = slaDefs.map((def) => {
				const hb = hbByName.get(def.jobName);
				if (!hb) {
					return {
						jobName: def.jobName,
						description: def.description,
						status: "NEVER_REPORTED",
						lastSuccessAt: null,
						ageHours: null,
						maxStalenessHours: def.maxStalenessHours,
						breached: true,
						message: `No heartbeat recorded yet for ${def.jobName} (SLA <= ${def.maxStalenessHours}h)`,
					};
				}

				const ageHours = +((nowMs - new Date(hb.lastSuccessAt).getTime()) / (1000 * 60 * 60)).toFixed(2);
				const isStale = !Number.isFinite(ageHours) || ageHours > def.maxStalenessHours;
				const isFailed = hb.lastStatus === "failed";
				const breached = isStale || isFailed;

				const status: JobSlaEvaluation["status"] = breached ? def.severityOnBreach : "HEALTHY";
				const message = breached
					? `${def.jobName} SLA BREACHED (age=${ageHours}h, limit=${def.maxStalenessHours}h, status=${hb.lastStatus}${hb.error ? `, err=${hb.error}` : ""})`
					: `${def.jobName} healthy (last success ${ageHours}h ago)`;

				return {
					jobName: def.jobName,
					description: def.description,
					status,
					lastSuccessAt: hb.lastSuccessAt,
					ageHours,
					maxStalenessHours: def.maxStalenessHours,
					breached,
					message,
				};
			});

			const criticalBreaches = jobs.filter((j) => j.status === "CRITICAL").length;
			const breachedCount = jobs.filter((j) => j.breached).length;
			const healthyCount = jobs.length - breachedCount;
			const overallStatus: JobSlaReport["overallStatus"] =
				criticalBreaches > 0 ? "CRITICAL" : breachedCount > 0 ? "DEGRADED" : "HEALTHY";

			if (criticalBreaches > 0) {
				logger.error("[JobSlaWatchdog] CRITICAL Cloud Run Job SLA breach detected", {
					event: "CLOUD_RUN_JOB_SLA_BREACH",
					critical_breaches: criticalBreaches,
					breached_jobs: jobs.filter((j) => j.status === "CRITICAL").map((j) => j.jobName),
					status: "critical",
				});
			}

			return {
				overallStatus,
				evaluatedAt: nowIso,
				totalJobs: jobs.length,
				healthyCount,
				breachedCount,
				criticalBreaches,
				jobs,
			};
		},
	);
}

class JobSlaWatchdogService {
	private heartbeats = new Map<string, JobHeartbeat>();

	recordHeartbeat(hb: JobHeartbeat): void {
		this.heartbeats.set(hb.jobName, hb);
		logger.info("[JobSlaWatchdog] Job heartbeat recorded", {
			event: "CLOUD_RUN_JOB_HEARTBEAT",
			job_name: hb.jobName,
			latency_ms: hb.durationMs ?? 0,
			status: hb.lastStatus,
		});
	}

	getReport(nowIso?: string): EngineEnvelopeResult<JobSlaReport> {
		return evaluateJobSlaStatus(Array.from(this.heartbeats.values()), nowIso);
	}
}

export const jobSlaWatchdogService = new JobSlaWatchdogService();
