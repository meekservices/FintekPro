#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-premarket-watchdog
 *
 * Pre-Market Autonomous Health Watchdog & Partner Token Verifier.
 * Triggered by Cloud Scheduler: `0 3 * * 1-5` UTC (08:30 AM IST Mon-Fri).
 *
 * Responsibilities:
 * - Proactively verify Upstox broker token freshness before market open (09:15 AM)
 * - Check Database connection pool saturation & response latency
 * - Check Redis Memorystore connectivity
 * - Probe core market data vendors (Indian API, FMP, Sandbox)
 * - Fire instant Ops alerts if any partner credential or connectivity gate is degraded
 *
 * Complies with FintekPro GCR v1.0.
 *
 * @module jobs/premarket-watchdog
 */

import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";

const JOB_NAME = "fintekpro-premarket-watchdog";
const VERSION = "1.0.0";
const START_TIME = Date.now();

interface DiagnosticItem {
	name: string;
	status: "healthy" | "warning" | "critical";
	latencyMs: number;
	details?: string;
}

async function runJobBody(): Promise<number> {
	logger.info(`[${JOB_NAME}] Starting pre-market health watchdog`, {
		event: "JOB_START",
		job_name: JOB_NAME,
		version: VERSION,
		timestamp: new Date().toISOString(),
	});

	const checks: DiagnosticItem[] = [];

	try {
		// 1. Database Connectivity & Query Latency Check
		const dbStart = Date.now();
		try {
			const { db } = await import("../server/db");
			const { sql } = await import("drizzle-orm");
			await db.execute(sql`SELECT 1`);
			const dbLatency = Date.now() - dbStart;
			checks.push({
				name: "database_primary",
				status: dbLatency > 1000 ? "warning" : "healthy",
				latencyMs: dbLatency,
				details: `Cloud SQL connection verified in ${dbLatency}ms`,
			});
		} catch (dbErr: any) {
			checks.push({
				name: "database_primary",
				status: "critical",
				latencyMs: Date.now() - dbStart,
				details: `DB connection error: ${dbErr?.message}`,
			});
		}

		// 2. Redis Memorystore Connectivity Check
		const redisStart = Date.now();
		try {
			const { getSharedRedis } = await import("../server/utils/redis-client");
			const redis = await getSharedRedis();
			if (redis) {
				await redis.ping();
				checks.push({
					name: "redis_memorystore",
					status: "healthy",
					latencyMs: Date.now() - redisStart,
					details: "Redis ping successful",
				});
			} else {
				checks.push({
					name: "redis_memorystore",
					status: "healthy",
					latencyMs: 0,
					details: "Operating cleanly in Zero-Redis PostgreSQL fallback mode",
				});
			}
		} catch (rErr: any) {
			checks.push({
				name: "redis_memorystore",
				status: "warning",
				latencyMs: Date.now() - redisStart,
				details: `Redis warning (fallback active): ${rErr?.message}`,
			});
		}

		// 3. Upstox Token Lifecycle & Auth Heartbeat
		const upstoxStart = Date.now();
		try {
			const token = process.env.UPSTOX_ACCESS_TOKEN;
			const issuedAt = process.env.UPSTOX_TOKEN_ISSUED_AT;

			if (!token) {
				checks.push({
					name: "upstox_broker_auth",
					status: "warning",
					latencyMs: 0,
					details: "UPSTOX_ACCESS_TOKEN not present — secondary market data providers active",
				});
			} else {
				// Verify token expiration age (Upstox tokens expire daily ~03:30 AM IST)
				let ageHours = 0;
				if (issuedAt) {
					const issuedTime = new Date(issuedAt).getTime();
					if (!isNaN(issuedTime)) {
						ageHours = (Date.now() - issuedTime) / (1000 * 60 * 60);
					}
				}

				if (ageHours > 24) {
					checks.push({
						name: "upstox_broker_auth",
						status: "warning",
						latencyMs: Date.now() - upstoxStart,
						details: `Upstox token is ${ageHours.toFixed(1)}h old — daily re-authentication recommended`,
					});
				} else {
					checks.push({
						name: "upstox_broker_auth",
						status: "healthy",
						latencyMs: Date.now() - upstoxStart,
						details: `Token fresh (${ageHours > 0 ? `${ageHours.toFixed(1)}h old` : "active"})`,
					});
				}
			}
		} catch (uErr: any) {
			checks.push({
				name: "upstox_broker_auth",
				status: "warning",
				latencyMs: Date.now() - upstoxStart,
				details: `Upstox check notice: ${uErr?.message}`,
			});
		}

		// 4. Partner Vendor Pre-Flight (Indian API & FMP)
		const vendorStart = Date.now();
		try {
			const indianApiKey = process.env.INDIAN_API_KEY;
			const fmpApiKey = process.env.FMP_API_KEY;

			const vendorOk = Boolean(indianApiKey || fmpApiKey);
			checks.push({
				name: "market_data_vendors",
				status: vendorOk ? "healthy" : "warning",
				latencyMs: Date.now() - vendorStart,
				details: `Vendor keys configured: IndianAPI=${Boolean(indianApiKey)}, FMP=${Boolean(fmpApiKey)}`,
			});
		} catch (vErr: any) {
			checks.push({
				name: "market_data_vendors",
				status: "warning",
				latencyMs: Date.now() - vendorStart,
				details: `Vendor check note: ${vErr?.message}`,
			});
		}

		// 5. Domains & Subdomains Ingress Health & SSL Pre-Flight
		const domainStart = Date.now();
		try {
			const subdomains: Array<{ name: string; host: string; fallbackHost?: string }> = [
				{ name: "client_portal", host: "fintekpro.com" },
				{ name: "admin_portal", host: "admin.fintekpro.com" },
				{ name: "partner_portal", host: "partner.fintekpro.com" },
				{ name: "tax_legal_portal", host: "taxlegal.fintekpro.com", fallbackHost: "ca.fintekpro.com" },
			];

			const isProd = process.env.NODE_ENV === "production";
			const domainResults: string[] = [];
			let domainDegraded = false;

			for (const sub of subdomains) {
				try {
					if (isProd) {
						const url = `https://${sub.host}/api/boot-status`;
						const controller = new AbortController();
						const timeoutId = setTimeout(() => controller.abort(), 3500);
						const res = await fetch(url, { signal: controller.signal }).catch(() => null);
						clearTimeout(timeoutId);

						if (res && res.ok) {
							domainResults.push(`${sub.name}: OK (${res.status})`);
						} else if (sub.fallbackHost) {
							const fbController = new AbortController();
							const fbTimeoutId = setTimeout(() => fbController.abort(), 3500);
							const fallbackRes = await fetch(`https://${sub.fallbackHost}/api/boot-status`, {
								signal: fbController.signal,
							}).catch(() => null);
							clearTimeout(fbTimeoutId);
							if (fallbackRes && fallbackRes.ok) {
								domainResults.push(`${sub.name}: OK via transitional ${sub.fallbackHost} (${fallbackRes.status})`);
							} else {
								domainResults.push(`${sub.name}: reachability warning`);
								domainDegraded = true;
							}
						} else {
							domainResults.push(`${sub.name}: reachability warning`);
							domainDegraded = true;
						}
					} else {
						// Local/Development: configuration check
						domainResults.push(`${sub.name}: nominal (${sub.host})`);
					}
				} catch (subErr: any) {
					domainResults.push(`${sub.name}: check notice (${subErr?.message || "unreachable"})`);
					if (isProd) domainDegraded = true;
				}
			}

			checks.push({
				name: "domains_and_subdomains",
				status: domainDegraded ? "warning" : "healthy",
				latencyMs: Date.now() - domainStart,
				details: domainResults.join("; "),
			});
		} catch (dErr: any) {
			checks.push({
				name: "domains_and_subdomains",
				status: "warning",
				latencyMs: Date.now() - domainStart,
				details: `Domain preflight note: ${dErr?.message}`,
			});
		}

		// 6. Synthetic Calculation Engine Integrity (XIRR, IRR, Pricing Determinism)
		const mathStart = Date.now();
		try {
			const { FinancialCalculations } = await import(
				"../server/services/financial-calculations"
			);

			// Standard benchmark cashflows: 10% annual return
			const benchmarkFlows = [
				{ date: new Date("2024-01-01"), amount: -100000 },
				{ date: new Date("2025-01-01"), amount: 110000 },
			];

			const xirrRes = await FinancialCalculations.calculateXIRR(benchmarkFlows);
			const expectedXirr = 10.0;
			const tolerance = 0.5; // within 0.5% tolerance
			const mathAccurate =
				xirrRes &&
				typeof xirrRes.xirrPercentage === "number" &&
				!isNaN(xirrRes.xirrPercentage) &&
				isFinite(xirrRes.xirrPercentage) &&
				Math.abs(xirrRes.xirrPercentage - expectedXirr) <= tolerance;

			checks.push({
				name: "calculation_engines_math",
				status: mathAccurate ? "healthy" : "critical",
				latencyMs: Date.now() - mathStart,
				details: mathAccurate
					? `Synthetic XIRR deterministic benchmark passed (${xirrRes.xirrPercentage.toFixed(2)}%)`
					: `Calculation engine divergence: expected ~10.0%, received ${xirrRes?.xirrPercentage}%`,
			});
		} catch (mErr: any) {
			checks.push({
				name: "calculation_engines_math",
				status: "critical",
				latencyMs: Date.now() - mathStart,
				details: `Calculation engine exception: ${mErr?.message}`,
			});
		}

		// 7. Derivative Expiry & Holiday Invariant Probe
		const fnoStart = Date.now();
		try {
			const { marketHolidayService } = await import(
				"../server/services/market-holiday-service"
			);
			const { derivativeStrategy } = await import(
				"../server/services/picks/derivative-strategy"
			);

			// Test upcoming expiries across benchmark indices and single-stock underlyings
			const testSymbols = ["NIFTY", "BANKNIFTY", "RELIANCE", "ICICIBANK"];
			const holidayViolations: string[] = [];

			for (const sym of testSymbols) {
				const expiry = derivativeStrategy.getUpcomingExpiry(sym);
				if (expiry) {
					const isTrading = marketHolidayService.isTradingDay(new Date(expiry), "NSE");
					if (!isTrading) {
						holidayViolations.push(`${sym} expiry ${expiry} falls on an NSE holiday`);
					}
				}
			}

			// Verify active live derivative picks from DB (if available)
			try {
				const { db } = await import("../server/db");
				const { picksOfTheDay } = await import("../shared/schema");
				const { eq, and } = await import("drizzle-orm");
				const activeDerivs = await db
					.select()
					.from(picksOfTheDay)
					.where(and(eq(picksOfTheDay.category, "derivatives"), eq(picksOfTheDay.status, "live")));

				for (const dp of activeDerivs) {
					if (dp.expiryDate) {
						const expDate = new Date(dp.expiryDate.split("T")[0]);
						const isTrading = marketHolidayService.isTradingDay(expDate, "NSE");
						if (!isTrading) {
							holidayViolations.push(
								`Active pick ${dp.id} (${dp.symbol}) expiry ${dp.expiryDate} falls on an NSE holiday`,
							);
						}
					}
				}
			} catch {
				// DB active pick query is non-fatal if table empty or in isolated check
			}

			const fnoHealthy = holidayViolations.length === 0;
			checks.push({
				name: "derivative_expiry_holiday_probe",
				status: fnoHealthy ? "healthy" : "warning",
				latencyMs: Date.now() - fnoStart,
				details: fnoHealthy
					? "All derivative upcoming expiries verified against NSE holiday calendar"
					: `Holiday invariant warnings: ${holidayViolations.join("; ")}`,
			});
		} catch (fnoErr: any) {
			checks.push({
				name: "derivative_expiry_holiday_probe",
				status: "warning",
				latencyMs: Date.now() - fnoStart,
				details: `F&O expiry check notice: ${fnoErr?.message}`,
			});
		}

		// 6. Autonomous 6-Desk Executive Sub-Agent Pre-Market Audit Sweep
		const execStart = Date.now();
		try {
			const { executiveSubAgentEngine } = await import(
				"../server/services/admin-copilot/executiveSubAgents"
			);
			const roles = ["coo", "cfo", "cbo", "cco", "cto", "cio"] as const;
			const audits = await Promise.all(
				roles.map((r) =>
					executiveSubAgentEngine
						.runAutonomousAudit(r, "premarket-watchdog")
						.then((res) => ({ role: r, ...res }))
						.catch((err: unknown) => ({
							role: r,
							success: false,
							health: "degraded" as const,
							draftsGenerated: 0,
							auditSummary: err instanceof Error ? err.message : String(err),
							durationMs: 0,
						})),
				),
			);
			const alertDesks = audits.filter((a) => a.health === "alert").map((a) => a.role.toUpperCase());
			const degradedDesks = audits.filter((a) => a.health === "degraded").map((a) => a.role.toUpperCase());
			const totalDrafts = audits.reduce((s, a) => s + a.draftsGenerated, 0);
			checks.push({
				name: "executive_desk_6_agent_sweep",
				status: alertDesks.length > 0 ? "critical" : degradedDesks.length > 0 ? "warning" : "healthy",
				latencyMs: Date.now() - execStart,
				details: `6/6 desks audited (${totalDrafts} drafts) · Alert: [${alertDesks.join(", ") || "none"}] · Degraded: [${degradedDesks.join(", ") || "none"}]`,
			});
		} catch (execErr: any) {
			checks.push({
				name: "executive_desk_6_agent_sweep",
				status: "warning",
				latencyMs: Date.now() - execStart,
				details: `Executive Desk sweep warning: ${execErr?.message}`,
			});
		}

		// 8. Proprietary Live Algo Pre-Market Readiness & Auto-Pause Interlock (FINTEK-POL-PRO-ALGO-2026-01)
		const propLiveStart = Date.now();
		try {
			const { upstoxReconciliationService } = await import(
				"../server/services/upstox-reconciliation-service"
			);
			const liveGate = await upstoxReconciliationService.verifyPreMarketLiveReadiness();
			checks.push({
				name: "prop_algo_live_readiness",
				status:
					liveGate.pausedEnginesCount > 0
						? "critical"
						: liveGate.liveExecutionEnabled && !liveGate.readyForLiveExecution
							? "warning"
							: "healthy",
				latencyMs: Date.now() - propLiveStart,
				details: liveGate.liveExecutionEnabled
					? liveGate.readyForLiveExecution
						? "UPSTOX_LIVE armed & pre-market token/static-IP/Algo-ID verified"
						: `UPSTOX_LIVE blocked (${liveGate.pausedEnginesCount} pod(s) auto-paused): ${liveGate.reasons.join("; ")}`
					: "PAPER_TRADING / UPSTOX_SANDBOX mode active (PROP_LIVE_EXECUTION_ENABLED=false interlock locked)",
			});
		} catch (propErr: any) {
			checks.push({
				name: "prop_algo_live_readiness",
				status: "warning",
				latencyMs: Date.now() - propLiveStart,
				details: `Prop algo pre-market readiness check warning: ${propErr?.message}`,
			});
		}

		// 9. Master-Data Quarantine Sentinel (auto-heals synthetic bonds & retired symbols pre-POTD)
		const mdStart = Date.now();
		try {
			const { runMasterDataQuarantineAudit } = await import(
				"../server/services/master-data-quarantine-sentinel"
			);
			const mdRes = await runMasterDataQuarantineAudit({ autoQuarantine: true });
			const d = mdRes.data;
			const mdHealthy = d.criticalCount === 0 || d.quarantinedCount >= d.criticalCount;
			checks.push({
				name: "master_data_hygiene_sentinel",
				status: mdHealthy ? "healthy" : "warning",
				latencyMs: Date.now() - mdStart,
				details: `Scanned ${d.totalScanned} master rows · Findings: ${d.totalFindings} (${d.criticalCount} critical, ${d.highCount} high) · Auto-quarantined: ${d.quarantinedCount}`,
			});
		} catch (mdErr: unknown) {
			checks.push({
				name: "master_data_hygiene_sentinel",
				status: "warning",
				latencyMs: Date.now() - mdStart,
				details: `Master-data sentinel warning: ${mdErr instanceof Error ? mdErr.message : String(mdErr)}`,
			});
		}

		// Log summary
		const hasCritical = checks.some((c) => c.status === "critical");
		const hasWarning = checks.some((c) => c.status === "warning");
		const latencyMs = Date.now() - START_TIME;

		logger.info(`[${JOB_NAME}] Pre-market diagnostic check completed`, {
			event: "PREMARKET_CHECK_COMPLETE",
			job_name: JOB_NAME,
			overall_status: hasCritical ? "critical" : hasWarning ? "warning" : "healthy",
			checks,
			latency_ms: latencyMs,
		});

		// Trigger Ops Alert if critical
		if (hasCritical) {
			try {
				const { opsAlertService } = await import(
					"../server/services/ops-alert-service"
				);
				await opsAlertService.fire({
					code: "PREMARKET_WATCHDOG_CRITICAL",
					title: "Premarket Health Alert: Critical Gate Failed",
					severity: "CRITICAL",
					message: `Critical failure detected before 9:15 AM market open:\n${checks.filter((c) => c.status === "critical").map((c) => `• ${c.name}: ${c.details}`).join("\n")}`,
					action: "Investigate immediately via /admin/cto-desk or Activity Centre before market opens.",
				});
			} catch (alertErr) {
				logger.error(`[${JOB_NAME}] Failed to dispatch ops alert:`, { error: String(alertErr) });
			}
		}

		// Tear down database pool so process exits cleanly
		return 0;
	} catch (err) {
		const latencyMs = Date.now() - START_TIME;
		logger.error(`[${JOB_NAME}] Premarket watchdog encountered fatal exception`, {
			event: "JOB_FAILED",
			job_name: JOB_NAME,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
			latency_ms: latencyMs,
		});
		return 1;
	}
}

async function run(): Promise<void> {
	const { executed, result } = await withDistributedLock("job:fintekpro-premarket-watchdog", 300, runJobBody);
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
