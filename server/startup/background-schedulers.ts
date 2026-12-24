/* eslint-disable no-console */
/**
 * FintekPro — Background Scheduler Registry
 *
 * Philosophy: Admin supervises, system operates.
 * Every market-data operation runs automatically on a schedule.
 * Admin routes remain for compliance overrides, regulatory exceptions, and manual escalations.
 *
 * Execution order matters — data must exist before picks can be generated:
 *   AutoPublish → StockSync → MFSync → Enrichment → PickScheduler → AutoHeal loop
 */


const SCHEDULER_START_DELAY_MS = 5000;
const AUDIT_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

// EOD pricing health check imports (loaded at startup, not in hot path)
import { opsAlertService } from "../services/ops-alert-service";
import { upstoxMarketDataService } from "../services/upstox-market-data-service";
import { indianApiService } from "../services/indian-api-service";
import { unifiedStockPriceService } from "../services/unified-stock-price-service";
import { withDistributedLock } from "../utils/distributed-lock";
import { withTraceSpan, type TraceContext } from "../telemetry";

// ─────────────────────────────────────────────────────────────────────────────
// HELPER
// ─────────────────────────────────────────────────────────────────────────────

async function runStartupTask(name: string, task: (ctx?: TraceContext) => Promise<void>) {
	try {
		console.log(`⚙️  [Scheduler] Starting: ${name}`);
		await withTraceSpan(`startup:${name}`, async (ctx) => {
			await task(ctx);
		});
		console.log(`✅ [Scheduler] Ready:    ${name}`);
	} catch (error) {
		console.error(`❌ [Scheduler] Failed:   ${name}`, error);
	}
}

/**
 * Runs a periodic cron task guarded by a cluster-wide distributed lock.
 * Across autoscaled Cloud Run pods, only one pod will acquire the lock and execute.
 */
async function runWithClusterLock(
	lockKey: string,
	ttlSeconds: number,
	task: (ctx?: TraceContext) => Promise<void>,
) {
	await withTraceSpan(`cron:${lockKey}`, async (ctx) => {
		const { executed } = await withDistributedLock(lockKey, ttlSeconds, () => task(ctx));
		if (!executed) {
			console.log(`🔒 [Scheduler] Contested lock '${lockKey}' active on another instance — skipping`);
		}
	});
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. AUTO-PUBLISH ALL INSTRUMENT TYPES
//    Root cause of pick failures: instruments default to isPublished=false.
//    This task auto-publishes any instrument that has valid price/NAV data.
//    Runs on boot + every 24 h. Admin can still manually unpublish bad data.
// ─────────────────────────────────────────────────────────────────────────────

async function autoPublishAllInstruments() {
	const { db } = await import("../db");
	const { sql } = await import("drizzle-orm");

	// Tables and their publish conditions (using actual DB column names from schema).
	// Tables that have no is_published flag are skipped silently — they're always visible.
	const tasks: Array<{ label: string; query: ReturnType<typeof sql> }> = [
		{
			// listed_stocks: has is_published, is_active, current_price columns
			label: "listed_stocks",
			query: sql`
        UPDATE listed_stocks
        SET is_published = true, published_at = NOW(), published_by = 'system_auto_publish'
        WHERE is_published = false
          AND is_active = true
          AND current_price IS NOT NULL
          AND CAST(current_price AS DECIMAL) > 50
      `,
		},
		{
			// mutual_funds: main catalogue table — timestamp column is `last_updated` (not updated_at)
			label: "mutual_funds",
			query: sql`
        UPDATE mutual_funds
        SET is_published = true, last_updated = NOW()
        WHERE is_published = false
          AND is_active = true
          AND nav IS NOT NULL
          AND CAST(nav AS DECIMAL) > 0
      `,
		},
		{
			// bond_catalog: uses is_active, no is_published gate — publish by setting is_active=true
			// for bonds that have a valid clean_price or ytm (meaning they have market data)
			label: "bond_catalog",
			query: sql`
        UPDATE bond_catalog
        SET is_active = true
        WHERE is_active = false
          AND face_value IS NOT NULL
          AND maturity_date > NOW()
          AND isin ~ '^IN[E0-9][A-Z0-9]{8}[0-9]$'
          AND COALESCE(CAST(coupon_rate AS DECIMAL), 0) <= 16
      `,
		},
		{
			// reits: uses current_price (not nav_per_unit), no is_published — ensure is_active
			label: "reits",
			query: sql`
        UPDATE reits
        SET is_active = true
        WHERE is_active = false
          AND current_price IS NOT NULL
          AND CAST(current_price AS DECIMAL) > 0
      `,
		},
		{
			// invits: same pattern as reits
			label: "invits",
			query: sql`
        UPDATE invits
        SET is_active = true
        WHERE is_active = false
          AND current_price IS NOT NULL
          AND CAST(current_price AS DECIMAL) > 0
      `,
		},
		{
			// global_instruments: uses last_price (not current_price), is_active flag
			label: "global_instruments",
			query: sql`
        UPDATE global_instruments
        SET is_active = true
        WHERE is_active = false
          AND last_price IS NOT NULL
          AND CAST(last_price AS DECIMAL) > 0
      `,
		},
		{
			// aif_master: uses fund_status, is_published
			label: "aif_master",
			query: sql`
        UPDATE aif_master
        SET is_published = true, updated_at = NOW()
        WHERE is_published = false
          AND fund_status = 'active'
          AND name IS NOT NULL
      `,
		},
		{
			// pms_master: uses status, is_published
			label: "pms_master",
			query: sql`
        UPDATE pms_master
        SET is_published = true, updated_at = NOW()
        WHERE is_published = false
          AND status = 'active'
          AND name IS NOT NULL
      `,
		},
	];

	console.log(
		"🔓 [AutoPublish] Running auto-publish for all instrument types...",
	);
	for (const { label, query } of tasks) {
		try {
			const result = await db.execute(query);
			const count = (result as any).rowCount ?? (result as any).count ?? 0;
			if (count > 0) {
				console.log(`  ✅ [AutoPublish] ${label}: published ${count} records`);
			}
		} catch (err: any) {
			// Table may not exist for all instrument types — non-fatal
			if (!err.message?.includes("does not exist")) {
				console.error(`  ⚠️  [AutoPublish] ${label} failed:`, err.message);
			}
		}
	}

	// Re-run every 24h so newly synced instruments go live without admin action
	setInterval(async () => {
		await runWithClusterLock("cron:auto-publish-all", 3600, async () => {
			for (const { label, query } of tasks) {
				try {
					await db.execute(query);
				} catch {
					// Silent — non-critical periodic task
				}
			}
			console.log("[AutoPublish] Periodic instrument publish check complete");
		});
	}, TWENTY_FOUR_HOURS_MS);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. STOCK SYNC — NSE & BSE daily at 6 AM / 6:30 AM IST
//    The StockSyncScheduler was coded but never wired up. Connecting it here.
// ─────────────────────────────────────────────────────────────────────────────

async function startStockSyncScheduler() {
	const { stockSyncScheduler } = await import(
		"../services/stock-sync-scheduler"
	);
	stockSyncScheduler.initialize();
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. PICK OF THE DAY — 9 AM IST daily + 6h auto-heal
// ─────────────────────────────────────────────────────────────────────────────

async function startPickOfTheDayScheduler() {
	const { pickOfTheDayService } = await import(
		"../services/pick-of-the-day-service"
	);
	pickOfTheDayService.startDailyScheduler();
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. MUTUAL FUND DATA SYNC — AMFI NAV + MF catalogue + returns
// ─────────────────────────────────────────────────────────────────────────────

async function startMutualFundSync() {
	try {
		const { mfSyncScheduler } = await import("../services/mf-sync-scheduler");
		mfSyncScheduler.start();
	} catch {
		console.warn("[Scheduler] mf-sync-scheduler not available, skipping");
	}

	try {
		const { amfiNavScheduler } = await import("../services/amfi-nav-scheduler");
		amfiNavScheduler.initialize();
	} catch {
		console.warn("[Scheduler] amfi-nav-scheduler not available, skipping");
	}

	try {
		const { mfReturnsScheduler } = await import(
			"../services/mf-returns-scheduler"
		);
		await mfReturnsScheduler.initialize();
	} catch {
		console.warn("[Scheduler] mf-returns-scheduler not available, skipping");
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. DATA ENRICHMENT — Screener stock enrichment (FMP / Alpha Vantage)
// ─────────────────────────────────────────────────────────────────────────────

async function startDataEnrichment() {
	try {
		const { dataEnrichmentScheduler } = await import(
			"../services/data-enrichment-scheduler"
		);
		dataEnrichmentScheduler.initialize();
	} catch {
		console.warn(
			"[Scheduler] data-enrichment-scheduler not available, skipping",
		);
	}
}

// ── Market Cap Category Normalization ──────────────────────────────────────────
// Fixes 'Micro Cap' -> 'micro', 'Large Cap' -> 'large', etc.
// Runs on every boot AND daily at 1:30 AM IST (20:00 UTC) to heal newly-added
// stocks that arrive with raw category strings from NSE/BSE data feeds.
async function normalizeMarketCapCategories() {
	try {
		const { recalculateAllMetrics } = await import(
			"../services/screener/derived-metrics-engine"
		);
		// recalculateAllMetrics already includes the normalization step as Step 2
		await recalculateAllMetrics();
		console.log("[Scheduler] Market cap category normalization complete");

		// Invalidate distribution cache so next /api/screener/distribution
		// reflects the fresh normalized data (avoids 5-min stale window after normalization)
		try {
			const { invalidateDistributionCache } = await import(
				"../routes/screener-routes"
			);
			invalidateDistributionCache();
			console.log("[Scheduler] Distribution cache invalidated after normalization");
		} catch {
			// screener-routes may not be loaded yet on first boot pass — safe to ignore
		}
	} catch (err: any) {
		console.warn("[Scheduler] Market cap normalization skipped:", err?.message);
	}
}

// Daily normalization cron: 1:30 AM IST = 20:00 UTC
// Uses a lightweight setInterval wrapper \u2014 fires once per 24h from boot time,
// then self-corrects to wall-clock time within the same day window.
function scheduleDailyNormalization() {
	const TWENTY_FOUR_H_MS = 24 * 60 * 60 * 1000;

	// Calculate ms until next 20:00 UTC (1:30 AM IST)
	function msUntilNext2000UTC(): number {
		const now = new Date();
		const next = new Date(now);
		next.setUTCHours(20, 0, 0, 0);
		if (next.getTime() <= now.getTime()) {
			next.setUTCDate(next.getUTCDate() + 1);
		}
		return next.getTime() - now.getTime();
	}

	// Fire once at the next 20:00 UTC, then repeat every 24h
	setTimeout(() => {
		void runWithClusterLock("cron:daily-mcap-norm", 7200, async () => {
			console.log("[Scheduler] Daily market cap normalization triggered (1:30 AM IST)");
			await normalizeMarketCapCategories();
		});
		setInterval(() => {
			void runWithClusterLock("cron:daily-mcap-norm", 7200, async () => {
				console.log("[Scheduler] Daily market cap normalization triggered (1:30 AM IST)");
				await normalizeMarketCapCategories();
			});
		}, TWENTY_FOUR_H_MS);
	}, msUntilNext2000UTC());

	console.log(
		`[Scheduler] Daily market cap normalization scheduled — next run in ${Math.round(msUntilNext2000UTC() / 60000)} min`,
	);
}


// ─────────────────────────────────────────────────────────────────────────────
// 6. FINANCIAL DATA SCHEDULER — PE/PB/EPS/financial metrics refresh
// ─────────────────────────────────────────────────────────────────────────────

async function startFinancialDataScheduler() {
	try {
		// Wait for background migrations to finish before querying
		// financial_instruments_cache — the confidence_score column (among others)
		// is added by Step 2e-1 and queries will fail if we start too early.
		const { schemaReady } = await import("../utils/schema-gate");
		await schemaReady;
		const { financialDataScheduler } = await import(
			"../services/financial-data-scheduler"
		);
		await financialDataScheduler.start();
	} catch {
		console.warn(
			"[Scheduler] financial-data-scheduler not available, skipping",
		);
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. REIT/InvIT DATA REFRESH — every 6 hours
// ─────────────────────────────────────────────────────────────────────────────

async function startReitInvitRefresh() {
	try {
		const { reitInvitDataService } = await import(
			"../services/reit-invit-data-service"
		);
		reitInvitDataService.startScheduledRefresh(6); // every 6 hours
	} catch {
		console.warn("[Scheduler] reit-invit-data-service not available, skipping");
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// 7b. IPO GMP AUTO-REFRESH — every 4 hours from investorgain.com
//     Scrapes live Grey Market Premium data and populates in-memory cache +
//     persists to pre_ipo_companies.expected_returns. Non-fatal if site is down.
// ─────────────────────────────────────────────────────────────────────────────

async function startIpoGmpRefresh() {
	try {
		const { startIpoGmpRefreshScheduler } = await import(
			"../services/ipo-gmp-refresh-service"
		);
		startIpoGmpRefreshScheduler();
	} catch {
		console.warn("[Scheduler] ipo-gmp-refresh-service not available, skipping");
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. KYC & COMPLIANCE
// ─────────────────────────────────────────────────────────────────────────────

async function startKycExpiryMonitor() {
	if (process.env.NODE_ENV !== "production") return;
	const { kycExpiryMonitor } = await import("../services/kyc-expiry-monitor");
	kycExpiryMonitor.start();
}

async function startKycLrsMonitor() {
	const { kycLrsMonitorService } = await import(
		"../services/kyc-lrs-monitor-service"
	);
	kycLrsMonitorService.start();
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. AI REGULATORY MONITORING & ACTIVITY INSIGHTS
// ─────────────────────────────────────────────────────────────────────────────

async function startActivityInsightsMonitoring() {
	const { activityInsightsService } = await import(
		"../services/activity-insights-service"
	);
	activityInsightsService.startAutomatedMonitoring();
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. AUDIT & COMPLIANCE CLEANUP
// ─────────────────────────────────────────────────────────────────────────────

async function startUnlistedRegulatoryAuditCleanup() {
	const { unlistedRegulatoryAuditService } = await import(
		"../services/unlisted-regulatory-audit-service"
	);
	await unlistedRegulatoryAuditService.cleanupExpiredRecords(false);
	setInterval(async () => {
		try {
			await unlistedRegulatoryAuditService.cleanupExpiredRecords(false);
		} catch (error) {
			console.error("❌ Failed to run periodic audit cleanup:", error);
		}
	}, AUDIT_CLEANUP_INTERVAL_MS);
}

async function verifyForensicAuditIntegrity() {
	const { auditLogService } = await import("../services/audit-log-service");
	const integrityResult = await auditLogService.verifyChainIntegrity();
	if (integrityResult.valid) {
		console.log(
			"✅ Forensic Audit Chain Integrity: VERIFIED (HMAC-SHA256 Chain Intact)",
		);
	} else {
		console.error(
			"❌ [CRITICAL] Forensic Audit Chain BREACHED! Tampering detected.",
		);
		console.error(
			"Broken Links:",
			JSON.stringify(integrityResult.brokenLinks, null, 2),
		);
	}
	if (!process.env.COMPLIANCE_SECRET) {
		console.warn(
			"⚠️  [WARNING] COMPLIANCE_SECRET is not set. Forensic integrity is compromised.",
		);
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// 11. DATA HEALTH MONITOR — logs a system-wide data health snapshot every hour
//     Gives admin a supervisor view without requiring manual triggers.
// ─────────────────────────────────────────────────────────────────────────────

async function startDataHealthMonitor() {
	const logHealthSnapshot = async () => {
		try {
			const { db } = await import("../db");
			const { sql } = await import("drizzle-orm");

			const [stocks, mfs, bonds, picks] = await Promise.all([
				db
					.execute(
						sql`SELECT COUNT(*) as total, SUM(CASE WHEN is_published THEN 1 ELSE 0 END) as published FROM listed_stocks WHERE is_active = true`,
					)
					.catch(() => null),
				db
					.execute(
						sql`SELECT COUNT(*) as total, SUM(CASE WHEN is_published THEN 1 ELSE 0 END) as published FROM mutual_funds WHERE is_active = true`,
					)
					.catch(() => null),
				db
					.execute(
						sql`SELECT COUNT(*) as total, SUM(CASE WHEN is_published THEN 1 ELSE 0 END) as published FROM bond_catalog WHERE is_active = true`,
					)
					.catch(() => null),
				db
					.execute(
						sql`SELECT COUNT(*) as count FROM daily_picks WHERE reco_date = CURRENT_DATE`,
					)
					.catch(() => null),
			]);

			const stockRow = (stocks as any)?.rows?.[0];
			const mfRow = (mfs as any)?.rows?.[0];
			const bondRow = (bonds as any)?.rows?.[0];
			const pickCount = (picks as any)?.rows?.[0]?.count ?? 0;

			console.log(
				`📊 [DataHealth] ${new Date().toISOString()} | ` +
					`Stocks: ${stockRow?.published ?? "?"}/${stockRow?.total ?? "?"} published | ` +
					`MFs: ${mfRow?.published ?? "?"}/${mfRow?.total ?? "?"} | ` +
					`Bonds: ${bondRow?.published ?? "?"}/${bondRow?.total ?? "?"} | ` +
					`Today's picks: ${pickCount}`,
			);
		} catch {
			// Non-critical monitor
		}
	};

	// Run once at startup (after a short delay), then every hour
	setTimeout(logHealthSnapshot, 30000);
	setInterval(logHealthSnapshot, 60 * 60 * 1000);
}

// ─────────────────────────────────────────────────────────────────────────────
// EOD PRICING HEALTH CHECK
// Runs once at startup — validates the pricing provider stack before any
// market data ops begin. Fires an ops alert if the stack is degraded.
// ─────────────────────────────────────────────────────────────────────────────

async function eodPricingHealthCheck(): Promise<void> {
	const t0 = Date.now();

	// 0. Proactively evaluate Upstox token age and dispatch alert if nearing yearly expiry
	upstoxMarketDataService.checkTokenAge();

	// 1. Upstox token probe — single getLTP("RELIANCE") to validate the Bearer token
	const upstoxStatus = await upstoxMarketDataService.probeToken();

	// 2. IndianAPI key configured?
	const indianApiOk = indianApiService.isReady();

	// 3. Canary price — RELIANCE on NSE (most liquid Indian equity, always available)
	const canary = await unifiedStockPriceService
		.getPrice("RELIANCE", "NSE")
		.catch(() => null);

	const tokenHealth = upstoxMarketDataService.getTokenHealth();
	const status =
		upstoxStatus !== "expired" && canary !== null ? "OK" : "DEGRADED";

	console.log(
		`[EODPricingHealthCheck] status=${status} upstox=${upstoxStatus} ` +
		`indianApi=${indianApiOk ? "OK" : "MISSING_KEY"} ` +
		`canary=${canary ? `₹${canary.price} via ${canary.source}` : "FAILED"} ` +
		`latency=${Date.now() - t0}ms`,
	);

	if (status === "DEGRADED") {
		await opsAlertService.fire({
			code: "EOD_PRICING_DEGRADED",
			severity: "CRITICAL",
			title: "🚨 EOD Pricing Stack DEGRADED at Startup",
			message:
				`Upstox: ${upstoxStatus} | ` +
				`IndianAPI: ${indianApiOk ? "configured" : "MISSING_KEY"} | ` +
				`Canary (RELIANCE): ${canary ? `₹${canary.price} via ${canary.source}` : "FAILED"} | ` +
				`Token issued ${tokenHealth.daysSinceIssued ?? "unknown"} days ago`,
			action:
				"1. Check UPSTOX_ACCESS_TOKEN (expired → rotate via gcloud run services update) " +
				"2. Check INDIAN_API_KEY is set and valid ",
		});
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ENTRY POINT
// ─────────────────────────────────────────────────────────────────────────────

export function startBackgroundSchedulers(delayMs = SCHEDULER_START_DELAY_MS) {
	if (process.env.RUN_BACKGROUND_SCHEDULERS === "false") {
		console.log(
			"[Schedulers] Background schedulers disabled by RUN_BACKGROUND_SCHEDULERS=false",
		);
		return undefined;
	}

	return setTimeout(async () => {
		console.log("🚀 [Schedulers] Initializing all background services...");

		// ── Phase 0: EOD Pricing Health Check ─────────────────────────────────────
		// Validates Upstox token, IndianAPI key, and canary price BEFORE data ops.
		// Non-blocking — errors are logged + alerted, never crash the scheduler.
		await runStartupTask("EOD Pricing Health Check", eodPricingHealthCheck);

		// ── Phase 1: Publish existing data so it's queryable ──────────────────────
		await runStartupTask(
			"Auto-Publish All Instruments",
			autoPublishAllInstruments,
		);

		// ── Phase 2: KYC & Compliance (high priority, before data ops) ────────────
		await runStartupTask("KYC Expiry Monitor", startKycExpiryMonitor);
		await runStartupTask("KYC LRS/TCS Monitor", startKycLrsMonitor);
		runStartupTask("Autonomous Regulatory Sync Scheduler (4h)", async () => {
			try {
				const { regulatoryIngestionService } = await import("../services/regulatory-ingestion-service");
				regulatoryIngestionService.pollAllRegulators().catch((err: any) => {
					console.warn("[RegulatorySync] Initial scan non-fatal error:", err?.message);
				});
				setInterval(() => {
					regulatoryIngestionService.pollAllRegulators().catch((err: any) => {
						console.warn("[RegulatorySync] Recurring scan error:", err?.message);
					});
				}, 4 * 60 * 60 * 1000);
				console.log("[RegulatorySync] 🕒 Autonomous 4-hour regulatory amendment sentinel scheduled.");
			} catch (err: any) {
				console.warn("[RegulatorySync] Scheduler failed to start:", err?.message);
			}
		});

		// ── Phase 3: Market Data Sync (runs async, feeds Phase 4) ────────────────
		// These are fire-and-forget — they schedule their own crons internally
		runStartupTask("Stock Sync Scheduler (NSE/BSE)", startStockSyncScheduler);
		runStartupTask("Mutual Fund Sync", startMutualFundSync);
		runStartupTask("Data Enrichment Scheduler", startDataEnrichment);
		runStartupTask("Financial Data Scheduler", startFinancialDataScheduler);
		runStartupTask("REIT/InvIT Data Refresh", startReitInvitRefresh);
		runStartupTask("IPO GMP Auto-Refresh (4h)", startIpoGmpRefresh);
		// Auto-normalize market_cap_category on every boot (no admin action needed)
		runStartupTask("Market Cap Category Normalization", normalizeMarketCapCategories);
		// Schedule daily re-normalization at 1:30 AM IST for newly added stocks
		scheduleDailyNormalization();

		// ── Phase 3b: FMP Priority Enrichment (production only) ──────────────────
		// Progressively fills T1-T4 FMP satellite tables (screener_growth_metrics,
		// screener_key_metrics, screener_dcf_valuations, etc.) using 200 API calls/day.
		// This is what drives the Screener Admin tab tier progress bars.
		// Only runs when NODE_ENV=production to avoid consuming API quota in dev.
		// Runs daily at 2:30 AM IST (21:00 UTC) — after NSE data sync completes.
		runStartupTask("FMP Priority Enrichment Scheduler", async () => {
			try {
				const { isProductionEnrichmentAllowed } = await import(
					"../services/screener/enrichment-service"
				);
				if (!isProductionEnrichmentAllowed()) {
					console.log("[FMPEnrich] Skipping auto-scheduler (non-production)");
					return;
				}

				const DAILY_MS = 24 * 60 * 60 * 1000;
				const nowMs   = Date.now();
				const nextRun  = new Date();
				// 2:30 AM IST = 21:00 UTC previous day
				nextRun.setUTCHours(21, 0, 0, 0);
				if (nextRun.getTime() <= nowMs) {
					nextRun.setTime(nextRun.getTime() + DAILY_MS);
				}

				const runBatch = async () => {
					try {
						console.log("[FMPEnrich] 🚀 Daily priority enrichment starting (budget: 200 calls)...");
						const { runPriorityEnrichmentBatch } = await import(
							"../services/screener/priority-enrichment-scheduler"
						);
						const result = await runPriorityEnrichmentBatch(undefined, 200);
						console.log(
							`[FMPEnrich] ✅ Priority enrichment complete: ` +
							`${result.totalApiCalls ?? 0} API calls, ` +
							`T1=${result.tiers?.[0]?.totalApiCalls ?? 0} ` +
							`T2=${result.tiers?.[1]?.totalApiCalls ?? 0} ` +
							`T3=${result.tiers?.[2]?.totalApiCalls ?? 0} ` +
							`T4=${result.tiers?.[3]?.totalApiCalls ?? 0} calls`
						);
					} catch (err) {
						console.error("[FMPEnrich] Daily batch failed:", err);
					}
				};

				setTimeout(async () => {
					await runWithClusterLock("cron:fmp-priority-enrichment", 1800, runBatch);
					setInterval(() => runWithClusterLock("cron:fmp-priority-enrichment", 1800, runBatch), DAILY_MS);
				}, Math.max(nextRun.getTime() - nowMs, 1000));

				console.log(`[FMPEnrich] 📅 Scheduled next run at ${nextRun.toISOString()}`);
			} catch (err) {
				console.warn("[FMPEnrich] Scheduler init failed:", err);
			}
		});

		// ── Phase 3c: Autonomous Screener Freshness Sentinel & Auto-Bootstrap ────
		// Fills screener_dcf_valuations, screener_analyst_consensus, forward_pe,
		// and screener_technical_indicators_latest locally with zero external API calls.
		// Runs on startup to guarantee zero blank ratios for all active listed stocks,
		// and schedules a recurring hourly sentinel to keep all metrics permanently fresh.
		runStartupTask("Autonomous Screener Freshness Sentinel", async () => {
			try {
				const { db } = await import("../db");
				const { sql } = await import("drizzle-orm");
				const { bootstrapScreenerMetrics } = await import(
					"../services/screener/screener-enrichment-engine"
				);

				const runSentinelPass = async () => {
					const t0 = Date.now();
					try {
						// 1. Check coverage
						const countRes = await db.execute(
							sql`SELECT count(*) as count FROM screener_analyst_consensus`
						);
						const existingCount = Number((countRes.rows?.[0] as any)?.count || 0);

						if (existingCount < 500) {
							console.log(`[FreshnessSentinel] Bootstrapping native metrics (current: ${existingCount} consensus rows)...`);
							const res = await bootstrapScreenerMetrics({ limit: 5000 });
							console.log(`[FreshnessSentinel] ✅ Initial bootstrap complete: DCF=${res.dcfInserted}, Analyst=${res.analystInserted}, FwdPE=${res.forwardPeUpdated}, Tech=${res.technicalsUpdated} (${Date.now() - t0}ms)`);
						} else {
							// Check for missing or stale (>36h) valuations among active stocks
							const staleCheck = await db.execute(sql`
								SELECT count(*) as count
								FROM listed_stocks ls
								LEFT JOIN screener_dcf_valuations dcf ON ls.symbol = dcf.symbol
								WHERE ls.is_active = true 
								  AND ls.current_price IS NOT NULL
								  AND (dcf.symbol IS NULL OR dcf.last_updated < NOW() - INTERVAL '36 hours')
							`);
							const staleCount = Number((staleCheck.rows?.[0] as any)?.count || 0);

							if (staleCount > 0) {
								console.log(`[FreshnessSentinel] Found ${staleCount} stocks needing refresh. Re-enriching batch...`);
								const res = await bootstrapScreenerMetrics({ limit: Math.min(staleCount, 500) });
								console.log(`[FreshnessSentinel] ✅ Refreshed ${staleCount} stocks: DCF=${res.dcfInserted}, Analyst=${res.analystInserted} (${Date.now() - t0}ms)`);
							} else {
								console.log(`[FreshnessSentinel] ✅ 100% data freshness verified across all listed stocks (${Date.now() - t0}ms).`);
							}
						}

						// 2. Materialize real-time sector performance into screener_sector_performance
						try {
							await db.execute(sql`
								INSERT INTO screener_sector_performance (id, sector, changes_percentage, date, last_updated)
								SELECT 
									gen_random_uuid(),
									sector,
									ROUND(AVG(CAST(day_change_percent AS DECIMAL)), 2) AS changes_percentage,
									TO_CHAR(NOW(), 'YYYY-MM-DD') AS date,
									NOW()
								FROM listed_stocks
								WHERE is_active = true 
								  AND sector IS NOT NULL 
								  AND TRIM(sector) != '' 
								  AND day_change_percent IS NOT NULL
								GROUP BY sector
								ON CONFLICT (sector, date) DO UPDATE SET
									changes_percentage = EXCLUDED.changes_percentage,
									last_updated = NOW();
							`);
							console.log("[FreshnessSentinel] 📊 Materialized sector performance metrics.");
						} catch (_secErr: any) {
							// Non-fatal if table or index constraint varies
						}

						// 3. Check and run OHLCV returns pass if returns are uncalculated
						const missingRetCheck = await db.execute(sql`
							SELECT count(*) as count FROM screener_derived_metrics WHERE return_1y IS NOT NULL
						`);
						const withReturns = Number((missingRetCheck.rows?.[0] as any)?.count || 0);
						if (withReturns < 100) {
							console.log("[FreshnessSentinel] Missing returns detected. Running OHLCV return derivation pass...");
							const { runOHLCVReturnPass } = await import("../services/screener/derived-metrics-engine");
							runOHLCVReturnPass().then(r => {
								console.log(`[FreshnessSentinel] ✅ Return derivation complete: ${r.processed} processed, ${r.errors} errors.`);
							}).catch(e => {
								console.warn("[FreshnessSentinel] Return pass async error:", e?.message);
							});
						}
					} catch (err: any) {
						console.warn("[FreshnessSentinel] Sentinel pass encountered non-fatal error:", err?.message);
					}
				};

				// Run immediately on boot (guarded by cluster lock)
				await runWithClusterLock("cron:screener-freshness-sentinel", 1800, runSentinelPass);

				// Re-run every 60 minutes to maintain permanent freshness without manual admin intervention
				const HOURLY_MS = 60 * 60 * 1000;
				setInterval(() => runWithClusterLock("cron:screener-freshness-sentinel", 1800, runSentinelPass), HOURLY_MS);
				console.log("[FreshnessSentinel] 🕒 Autonomous hourly freshness sentinel scheduled (every 60m).");
			} catch (err: any) {
				console.warn("[FreshnessSentinel] Sentinel initialization failed:", err?.message);
			}
		});

		// ── Phase 3d: Quarterly Shareholding Ingestion (BSE/NSE public filings) ───
		// Fetches quarterly Promoter, FII, DII, and Mutual Fund holding percentages.
		// Runs 45 seconds after boot for initial batch, then weekly.
		runStartupTask("Quarterly Shareholding Ingestion", async () => {
			try {
				const { runShareholdingBatchJob } = await import(
					"../services/screener/shareholding-service"
				);
				setTimeout(async () => {
					console.log("[ShareholdingSync] 🏛️ Ingesting public shareholding filings for top stocks...");
					try {
						const res = await runShareholdingBatchJob(50);
						console.log(`[ShareholdingSync] ✅ Completed: ${res.succeeded} OK, ${res.failed} failed.`);
					} catch (err: any) {
						console.warn("[ShareholdingSync] Batch job error:", err?.message);
					}
				}, 45_000);

				// Weekly recurrence
				const WEEKLY_MS = 7 * 24 * 60 * 60 * 1000;
				setInterval(async () => {
					try {
						await runShareholdingBatchJob(100);
					} catch (e: any) {
						console.warn("[ShareholdingSync] Recurring sync error:", e?.message);
					}
				}, WEEKLY_MS);
			} catch (err: any) {
				console.warn("[ShareholdingSync] Ingestion scheduler failed to start:", err?.message);
			}
		});

		// ── Phase 3e: Autonomous Data Sufficiency & Self-Healing Supervisor ──────
		// Monitors multi-domain data sufficiency (Piotroski, valuation ratios, technical indicators, prices)
		// and automatically initiates self-healing when deficits or staleness are detected.
		runStartupTask("Autonomous Data Sufficiency Supervisor", async () => {
			try {
				const { dataSufficiencyEngine } = await import(
					"../services/data-sufficiency-engine"
				);
				// Immediately reconcile multi-domain catalogs (REITs/InvITs, AIF/PMS, Unlisted, Commodities, Compliance) on boot
				void dataSufficiencyEngine.syncSufficiencyMetrics().catch((syncErr: any) => {
					console.warn("[SufficiencySupervisor] Initial boot sync notice:", syncErr?.message);
				});
				dataSufficiencyEngine.startAutonomousSupervisor(30 * 60 * 1000); // Check every 30m
			} catch (err: any) {
				console.warn("[SufficiencySupervisor] Startup failed (non-fatal):", err?.message);
			}
		});

		// ── Phase 4: Pick of the Day (needs Phase 3 data, runs at 9 AM IST) ──────
		await runStartupTask(
			"Pick of the Day Scheduler",
			startPickOfTheDayScheduler,
		);

		// ── Phase 4b: Boot-time live price refresh ────────────────────────────────
		// Runs refreshLivePicks immediately after service starts so current prices
		// and returns are populated right away (not waiting for scheduled 12:30/4PM IST).
		// Critical for global stocks where getLivePrice now calls FMP directly.
		runStartupTask("Boot-time Live Price Refresh", async () => {
			const { pickOfTheDayService } = await import(
				"../services/pick-of-the-day-service"
			);
			// 15s delay: let Phase 3 data (stock sync, financial data) settle first
			await new Promise((r) => setTimeout(r, 15_000));
			const result = await pickOfTheDayService.refreshLivePicks();
			console.log(
				`💹 [BootRefresh] Live prices updated: ${result.updated} picks refreshed, ${result.errors} errors`,
			);
		});

		// ── Phase 5: AI & Analytics ───────────────────────────────────────────────
		runStartupTask("AI Regulatory Monitoring", startActivityInsightsMonitoring);

		// ── Phase 5b: ML Model Auto-Training ─────────────────────────────────────
		// Trains scoring models on all closed picks (target_hit/stoploss_hit/expired).
		// Safe to run on every boot — skips asset classes with < 10 completed picks.
		// Re-trains weekly to incorporate new closed picks and improve accuracy.
		runStartupTask("ML Scoring Model Auto-Train", async () => {
			const { aiMLScoringEngine } = await import(
				"../services/ai-ml-scoring-engine"
			);
			// Small delay to let Phase 3/4 data settle
			await new Promise((r) => setTimeout(r, 10_000));
			const models = await aiMLScoringEngine.trainAllModels({
				maxStumps: 30,
				learningRate: 0.1,
				minSamples: 10,
				nFolds: 3,
			});
			console.log(
				`🤖 [MLAutoTrain] Boot training complete: ${models.length} models trained.`,
			);

			// Weekly re-training (every 7 days)
			const WEEKLY_MS = 7 * 24 * 60 * 60 * 1000;
			setInterval(async () => {
				try {
					const refreshed = await aiMLScoringEngine.trainAllModels({
						maxStumps: 50,
						learningRate: 0.1,
						minSamples: 10,
						nFolds: 5,
					});
					console.log(
						`🔄 [MLAutoTrain] Weekly re-train: ${refreshed.length} models updated.`,
					);
				} catch (err) {
					console.error("[MLAutoTrain] Weekly re-train failed:", err);
				}
			}, WEEKLY_MS);
		});

		// ── Phase 5c: Model Portfolio Metrics Scheduler (engine audit Fix #7 + #8) ─
		// Daily @ 6:00 AM IST — computes CAGR/Sharpe/MaxDrawdown via FintekAnalytics
		// + generates AI insights (Gemini, cached 24h) per portfolio.
		runStartupTask("Model Portfolio Metrics Scheduler", async () => {
			try {
				const { startModelPortfolioMetricsScheduler } = await import(
					"../services/model-portfolio-metrics-service"
				);
				startModelPortfolioMetricsScheduler();
			} catch {
				console.warn("[Scheduler] model-portfolio-metrics-service not available, skipping");
			}
		});

		// ── Phase 5d: Portfolio Intelligence Engine (FASP-AI v3.0) ───────────────
		// Autonomous model portfolio maintenance — detects market regime, momentum
		// signals, and alpha/risk breaches. Auto-rebalances MODEL TEMPLATES only.
		// Client account rebalancing is queued for 1-tap approval (SEBI IA compliant).
		runStartupTask("Portfolio Intelligence Engine", async () => {
			const DAILY_MS   = 24 * 60 * 60 * 1000;
			const WEEKLY_MS  = 7  * DAILY_MS;

			// ── Daily 6:30 AM IST (01:00 UTC) — regime + risk scan ────────────
			const scheduleDailyRegimeScan = () => {
				const now = new Date();
				const next = new Date();
				next.setUTCHours(1, 0, 0, 0);
				if (next <= now) next.setTime(next.getTime() + DAILY_MS);
				const delay = next.getTime() - now.getTime();

				setTimeout(async () => {
					try {
						const { detectRegime } = await import("../services/market-regime-detector");
						const { buildPortfolioRiskSummary } = await import("../services/portfolio-risk-guard");
						const { db } = await import("../db");
						const { modelPortfolios } = await import("../../shared/schema");

						const regime = await detectRegime(true); // force refresh
						console.log(`[PortfolioIntel] Market regime: ${regime.regime} (breadth=${regime.breadthScore})`);

						const allPortfolios = await db.select({
							id: modelPortfolios.id,
							riskProfile: modelPortfolios.riskProfile,
							holdings: modelPortfolios.holdings,
						}).from(modelPortfolios);

						const riskReports = await buildPortfolioRiskSummary(
							allPortfolios.map(p => ({
								id: p.id,
								riskProfile: p.riskProfile,
								holdings: Array.isArray(p.holdings) ? p.holdings : [],
							}))
						);

						const breaches = riskReports.filter(r => !r.approved);
						if (breaches.length > 0) {
							console.warn(`[PortfolioIntel] ⚠️  ${breaches.length} portfolios have hard risk breaches: ${breaches.map(b => b.portfolioId).join(", ")}`);
						}
					} catch (err) {
						console.error("[PortfolioIntel] Daily regime scan failed:", err);
					}
					setInterval(async () => {
						try {
							const { detectRegime } = await import("../services/market-regime-detector");
							await detectRegime(true);
						} catch { /* silent */ }
					}, DAILY_MS);
				}, delay);
			};
			scheduleDailyRegimeScan();

			// ── Weekly Sunday 11 PM IST (17:30 UTC) — momentum rescore + auto-rebalance ─
			const scheduleWeeklyRebalance = () => {
				const now = new Date();
				const next = new Date();
				// Next Sunday
				// L-E3: Fix Sunday off-by-one — when today IS Sunday and time hasn't passed, fire today (0 days); otherwise next Sunday (7 days)
				const nowDay = now.getUTCDay(); // 0=Sun
				const daysToSunday = nowDay === 0 ? 0 : 7 - nowDay;
				next.setTime(now.getTime() + daysToSunday * DAILY_MS);
				next.setUTCHours(17, 30, 0, 0);

				setTimeout(async () => {
					try {
						console.log("[PortfolioIntel] 🔄 Weekly rebalance scan starting...");
						const { autoApplyHighConfidenceSwaps } = await import(
							"../services/portfolio-rebalance-scheduler"
						);
						const results = await autoApplyHighConfidenceSwaps();
						const applied = results.filter(r => r.swapsApplied > 0);
						console.log(`[PortfolioIntel] ✅ Weekly rebalance: ${applied.length} portfolios updated, ${results.reduce((s, r) => s + r.swapsApplied, 0)} swaps applied`);

						// C-E3: Replace fragile localhost:5000 self-HTTP calls with direct service imports
						if (applied.length > 0) {
							try {
								const { enrichAndPersistAllHoldings } = await import("../services/model-portfolio-metrics-service");
								await enrichAndPersistAllHoldings();
							} catch (enrichErr: any) {
								console.warn("[PortfolioIntel] Post-rebalance enrichment failed (non-fatal):", enrichErr?.message);
							}
							try {
								const { computeAndPersistAllPortfolioCAGRs } = await import("../services/model-portfolio-metrics-service");
								await computeAndPersistAllPortfolioCAGRs();
							} catch (cagrErr: any) {
								console.warn("[PortfolioIntel] Post-rebalance CAGR recompute failed (non-fatal):", cagrErr?.message);
							}
						}
					} catch (err) {
						console.error("[PortfolioIntel] Weekly rebalance failed:", err);
					}
					setInterval(async () => {
						try {
							const { autoApplyHighConfidenceSwaps } = await import(
								"../services/portfolio-rebalance-scheduler"
							);
							await autoApplyHighConfidenceSwaps();
						} catch { /* silent */ }
					}, WEEKLY_MS);
				}, Math.max(next.getTime() - now.getTime(), 1000));
			};
			scheduleWeeklyRebalance();

			// ── Monthly: Calendar-triggered autonomous rebalancing ────────────────
			// Checks every published portfolio against its configured frequency
			// (weekly/monthly/quarterly/annually) and applies AI-driven swaps
			// automatically if guardrails pass. No human intervention required.
			// Runs Mon/Wed/Fri at 7 PM IST (13:30 UTC) — picks up all frequency tiers.
			const scheduleCalendarRebalance = () => {
				const DAILY_MS_CAL = 24 * 60 * 60 * 1000;
				const now = new Date();
				const next = new Date();
				next.setUTCHours(13, 30, 0, 0);
				if (next <= now) next.setTime(next.getTime() + DAILY_MS_CAL);

				setTimeout(async () => {
					const runCalendarRebalance = async () => {
						try {
							const day = new Date().getUTCDay(); // 0=Sun,1=Mon,...
							if (day === 1 || day === 3 || day === 5) { // Mon, Wed, Fri only
								console.log("[PortfolioIntel] 📅 Calendar rebalance check starting...");
								const { autoApplyCalendarRebalancing } = await import(
									"../services/portfolio-rebalance-scheduler"
								);
								const summary = await autoApplyCalendarRebalancing();
								console.log(
									`[PortfolioIntel] ✅ Calendar rebalance: ` +
									`${summary.portfoliosRebalanced} updated, ` +
									`${summary.portfoliosSkipped} already current, ` +
									`checked=${summary.portfoliosChecked}`
								);
							}
						} catch (err) {
							console.error("[PortfolioIntel] Calendar rebalance failed:", err);
						}
					};
					await runCalendarRebalance();
					setInterval(runCalendarRebalance, DAILY_MS_CAL);
				}, Math.max(next.getTime() - now.getTime(), 1000));
			};
			scheduleCalendarRebalance();

			// ── Daily: Drift score refresh (after calendar check) ─────────────────
			// Updates drift_score + drift_details on every published portfolio.
			// Powers the drift meter progress bar on the portfolio card.
			// Runs daily at 7:15 PM IST (13:45 UTC) — 15 min after calendar rebalance.
			const scheduleDriftRefresh = () => {
				const DAILY_MS_DRIFT = 24 * 60 * 60 * 1000;
				const nowD = new Date();
				const nextD = new Date();
				nextD.setUTCHours(13, 45, 0, 0);
				if (nextD <= nowD) nextD.setTime(nextD.getTime() + DAILY_MS_DRIFT);

				setTimeout(async () => {
					const runDriftRefresh = async () => {
						try {
							console.log("[DriftRefresh] 📊 Daily drift score refresh starting...");
							const { refreshDriftScores } = await import(
								"../services/portfolio-rebalance-scheduler"
							);
							const result = await refreshDriftScores();
							console.log(
								`[DriftRefresh] ✅ Drift scores refreshed: ` +
								`${result.refreshed} updated, ${result.errors} errors`
							);
						} catch (err) {
							console.error("[DriftRefresh] Daily refresh failed:", err);
						}
					};
					await runDriftRefresh();
					setInterval(runDriftRefresh, DAILY_MS_DRIFT);
				}, Math.max(nextD.getTime() - nowD.getTime(), 1000));
			};
			scheduleDriftRefresh();

			// ── Daily: Asset Returns Backfill — 22:30 IST = 17:00 UTC ─────────────
			// Pre-computes daily returns per ISIN from golden_prices + MF NAV history
			// into asset_returns_history (3yr+ lookback).
			// MUST run AFTER GPE nightly sync (21:00 IST) so today's prices are in DB.
			// Powers MVO engine covariance estimation with real market data.
			const scheduleAssetReturnsBackfill = () => {
				const DAILY_MS_ARB = 24 * 60 * 60 * 1000;
				const nowA = new Date();
				const nextA = new Date();
				nextA.setUTCHours(17, 0, 0, 0); // 22:30 IST = 17:00 UTC
				if (nextA <= nowA) nextA.setTime(nextA.getTime() + DAILY_MS_ARB);

				setTimeout(async () => {
					const runBackfill = async () => {
						try {
							console.log("[AssetReturnsBackfill] 📊 Nightly backfill starting...");
							const { runAssetReturnsBackfill } = await import(
								"../services/asset-returns-backfill-service"
							);
							const result = await runAssetReturnsBackfill();
							console.log(
								`[AssetReturnsBackfill] ✅ Complete: ` +
								`gpe_rows=${result.rowsFromGoldenPrices}, ` +
								`mf_rows=${result.rowsFromMfNav}, ` +
								`latency=${result.latencyMs}ms`,
							);
						} catch (err) {
							console.error("[AssetReturnsBackfill] Backfill failed:", err);
						}
					};
					await runBackfill();
					setInterval(runBackfill, DAILY_MS_ARB);
				}, Math.max(nextA.getTime() - nowA.getTime(), 1000));
			};
			scheduleAssetReturnsBackfill();

			// ── Daily: Global Portfolio Positions Value Refresh — 22:45 IST = 17:15 UTC ──
			// P2-B fix: Refreshes global_portfolio_positions.current_value and
			// current_value_inr from golden_prices SSOT. Runs 15 min after Asset Returns
			// Backfill so latest prices are guaranteed to be in golden_prices already.
			const scheduleGlobalPositionsRefresh = () => {
				const DAILY_MS_GPR = 24 * 60 * 60 * 1000;
				const nowG = new Date();
				const nextG = new Date();
				nextG.setUTCHours(17, 15, 0, 0); // 22:45 IST = 17:15 UTC
				if (nextG <= nowG) nextG.setTime(nextG.getTime() + DAILY_MS_GPR);

				setTimeout(async () => {
					const runRefresh = async () => {
						try {
							console.log("[GlobalPositionsRefresh] 🌐 Nightly global positions value refresh starting...");
							const { runGlobalPositionsValueRefresh } = await import(
								"../services/global-positions-value-refresh"
							);
							await runGlobalPositionsValueRefresh();
							console.log("[GlobalPositionsRefresh] ✅ Global positions current_value refreshed from golden_prices");
						} catch (err) {
							console.error("[GlobalPositionsRefresh] Refresh failed:", err);
						}
					};
					await runRefresh();
					setInterval(runRefresh, DAILY_MS_GPR);
				}, Math.max(nextG.getTime() - nowG.getTime(), 1000));
			};
			scheduleGlobalPositionsRefresh();

			// ── Daily: Balanced Portfolio Performance Monitor (SOP-BAL v1.0) ─────
			// Monitors all hybrid / multi-asset / goal_based portfolios for:
			//   - SEBI asset-allocation band compliance (equity %, debt %)
			//   - Blended benchmark deviation alerts (> 3pp on rolling 1Y)
			//   - Sharpe / drawdown hard-breach detection
			//   - Cash drag violation (uses max_cash_drag column)
			// Runs daily at 4:30 PM IST (11:00 UTC) — after market close.
			const scheduleBalancedMonitor = () => {
				const DAILY_MS_BAL = 24 * 60 * 60 * 1000;
				const nowB = new Date();
				const nextB = new Date();
				nextB.setUTCHours(11, 0, 0, 0);
				if (nextB <= nowB) nextB.setTime(nextB.getTime() + DAILY_MS_BAL);

				setTimeout(async () => {
					const runBalancedMonitor = async () => {
						try {
							console.log("[BalancedMonitor] 📊 SOP-BAL v1.0 daily balanced portfolio monitor starting...");
							const { monitorBalancedPortfolios } = await import(
								"../services/portfolio-rebalance-scheduler"
							);
							const result = await monitorBalancedPortfolios();
							console.log(
								`[BalancedMonitor] ✅ Balanced monitor complete: ` +
								`checked=${result.portfoliosChecked}, ` +
								`band_breaches=${result.bandBreaches}, ` +
								`benchmark_alerts=${result.benchmarkAlerts}, ` +
								`rebalances_queued=${result.rebalancesQueued}`
							);
						} catch (err) {
							console.error("[BalancedMonitor] SOP-BAL monitor failed:", err);
						}
					};
					await runBalancedMonitor();
					setInterval(runBalancedMonitor, DAILY_MS_BAL);
				}, Math.max(nextB.getTime() - nowB.getTime(), 1000));
			};
			scheduleBalancedMonitor();

			// ── Daily: Portfolio NAV History Refresh ──────────────────────────────
			// Computes monthly NAV time-series for all published portfolios.
			// Powers the rolling bar chart and cumulative benchmark line chart
			// on the portfolio card (brief §2 & §3).
			// Runs daily at 6:00 AM IST (00:30 UTC).
			const scheduleNavHistoryRefresh = () => {
				const DAILY_MS_NAV = 24 * 60 * 60 * 1000;
				const nowN = new Date();
				const nextN = new Date();
				nextN.setUTCHours(0, 30, 0, 0);
				if (nextN <= nowN) nextN.setTime(nextN.getTime() + DAILY_MS_NAV);

				setTimeout(async () => {
					const runNavRefresh = async () => {
						try {
							console.log("[NavHistory] 📅 Nightly portfolio NAV history refresh starting...");
							const { db: navDb } = await import("../db");
							const { refreshAllPortfolioNavHistory } = await import(
								"../services/model-portfolio-nav-service"
							);
							const summary = await refreshAllPortfolioNavHistory(navDb);
							console.log(
								`[NavHistory] ✅ NAV history refreshed: ` +
								`${summary.ok}/${summary.total} portfolios, ` +
								`${summary.errors} errors, ${summary.noData} no data`
							);

							// ── Fix A: Holdings enrichment (nightly) ──────────────────
							// Populates amfiSchemeCode + currentReturn so CAGR computation
							// achieves ≥50% coverage. Previously admin-only.
							try {
								console.log("[NavHistory] 🔄 Holdings enrichment starting...");
								const { enrichAndPersistAllHoldings } = await import(
									"../services/model-portfolio-metrics-service"
								);
								const enrichResult = await enrichAndPersistAllHoldings();
								console.log(`[NavHistory] ✅ Holdings enrichment: ${enrichResult.enriched} holdings across ${enrichResult.portfolios} portfolios`);
							} catch (enrichErr) {
								console.warn("[NavHistory] Holdings enrichment failed (non-fatal):", enrichErr);
							}

							// ── Fix B: TWRR period computation (nightly) ───────────────
							// Populates return_1m, return_3m, return_6m, return_ytd,
							// cagr_2y, return_since_inception. Previously admin-only.
							try {
								console.log("[NavHistory] 🔄 TWRR period computation starting...");
								const { computeAndPersistAllPortfolioTWRRPeriods } = await import(
									"../services/model-portfolio-metrics-service"
								);
								const twrrResult = await computeAndPersistAllPortfolioTWRRPeriods();
								console.log(`[NavHistory] ✅ TWRR periods: ${twrrResult.updated}/${twrrResult.processed} portfolios (${twrrResult.skipped} skipped, ${twrrResult.latencyMs}ms)`);
							} catch (twrrErr) {
								console.warn("[NavHistory] TWRR computation failed (non-fatal):", twrrErr);
							}

							// ── Fix C: CAGR/Sharpe/Drawdown computation (nightly) ──────
							// Populates cagr_1y, cagr_3y, cagr_5y, sharpe_ratio,
							// max_drawdown, alpha. Previously only via /admin/calibrate-metrics.
							try {
								console.log("[NavHistory] 🔄 CAGR/Sharpe/Drawdown computation starting...");
								const { computeAndPersistAllPortfolioCAGRs } = await import(
									"../services/model-portfolio-metrics-service"
								);
								const cagrResult = await computeAndPersistAllPortfolioCAGRs();
								console.log(`[NavHistory] ✅ CAGR: ${cagrResult.updated}/${cagrResult.processed} portfolios (${cagrResult.skipped} skipped)`);
							} catch (cagrErr) {
								console.warn("[NavHistory] CAGR computation failed (non-fatal):", cagrErr);
							}

						} catch (err) {
							console.error("[NavHistory] Nightly refresh failed:", err);
						}
					};
					await runNavRefresh();
					setInterval(runNavRefresh, DAILY_MS_NAV);
				}, Math.max(nextN.getTime() - nowN.getTime(), 1000));
			};
			scheduleNavHistoryRefresh();

			// ── Phase 5g: Nightly Quant Scorer + Drift-Triggered Rebalance ────────
			// BUG-1 FIX: runNightlyModelPortfolioRebalance() was only admin-triggerable.
			//   Now wired at 11:30 PM IST (18:00 UTC) — after NAV refresh (00:30 UTC),
			//   before next calendar rebalance slot (13:30 UTC the following day).
			//
			// BUG-3 FIX: After scoring, portfolios with drift_score > 15 (needs_rebalance)
			//   are passed to autoApplyHighConfidenceSwaps() — closing the feedback loop
			//   between quant drift detection and actual rebalancing execution.
			const scheduleNightlyQuantRun = () => {
				const DAILY_MS_QUANT = 24 * 60 * 60 * 1000;
				const nowQ = new Date();
				const nextQ = new Date();
				nextQ.setUTCHours(18, 0, 0, 0); // 11:30 PM IST = 18:00 UTC
				if (nextQ <= nowQ) nextQ.setTime(nextQ.getTime() + DAILY_MS_QUANT);

				setTimeout(async () => {
					const runQuantAndRebalance = async () => {
						const t0 = Date.now();
						try {
							console.log("[QuantEngine] 🔬 Nightly quant scorer starting...");
							const { runNightlyModelPortfolioRebalance } = await import(
								"../services/model-portfolio-quant-service"
							);
							const result = await runNightlyModelPortfolioRebalance();

							console.log(
								`[QuantEngine] ✅ Scored ${result.portfolios_scored} portfolios: ` +
								`${result.drifting} drifting, ${result.needing_rebalance} needing rebalance, ` +
								`${result.errors} errors (${Date.now() - t0}ms)`
							);

							// BUG-3: Chain drift-triggered portfolios to auto-apply
							if (result.needing_rebalance > 0 && result.drift_triggered_ids?.length > 0) {
								const driftIds = result.drift_triggered_ids.filter((id: string) => !id.startsWith("CIRCUIT_BREAKER:"));
								if (driftIds.length > 0) {
									console.log(`[QuantEngine] 🔄 Drift-triggered rebalance for ${driftIds.length} portfolios: ${driftIds.join(", ")}`);
									const { autoApplyHighConfidenceSwaps } = await import(
										"../services/portfolio-rebalance-scheduler"
									);
									const rebalanceResults = await autoApplyHighConfidenceSwaps(driftIds);
									const applied = rebalanceResults.filter(r => r.swapsApplied > 0);
									console.log(
										`[QuantEngine] ✅ Drift-triggered auto-rebalance: ` +
										`${applied.length} portfolios updated, ` +
										`${rebalanceResults.reduce((s, r) => s + r.swapsApplied, 0)} swaps applied`
									);
								}
							}
						} catch (err) {
							console.error("[QuantEngine] Nightly quant run failed:", err);
						}
					};
					await runQuantAndRebalance();
					setInterval(runQuantAndRebalance, DAILY_MS_QUANT);
				}, Math.max(nextQ.getTime() - nowQ.getTime(), 1000));
			};
			scheduleNightlyQuantRun();

			// ── Phase 5h: Periodic Algo Trading & Drift Rebalance Sweep ───────────
			// Sweeps all model portfolios with algo_trading_enabled = true.
			// Reconciles pending Upstox orders and executes systematic drift rebalances
			// per FASP-AI-v3.1-ALGO engine specifications.
			const scheduleAlgoTradingSweep = () => {
				const SWEEP_INTERVAL_MS = 15 * 60 * 1000; // Every 15 minutes
				const runAlgoSweep = async () => {
					try {
						const { modelPortfolioAlgoService } = await import(
							"../services/model-portfolio-algo-service"
						);
						const sweepRes = await modelPortfolioAlgoService.runAlgoTradingBatchSweep();
						if (sweepRes.swept > 0) {
							console.log(
								`[AlgoEngine] ⚡ Algo batch sweep complete: ${sweepRes.swept} swept, ` +
								`${sweepRes.executed} executed, ${sweepRes.reconciledPending} reconciled, ` +
								`${sweepRes.errors} errors`
							);
						}
					} catch (err: any) {
						console.warn("[AlgoEngine] Periodic algo sweep failed (non-fatal):", err?.message);
					}
				};

				// Initial run after 30s warmup, then repeat every 15 mins
				setTimeout(() => {
					runAlgoSweep();
					setInterval(runAlgoSweep, SWEEP_INTERVAL_MS);
				}, 30000);
			};
			scheduleAlgoTradingSweep();

			console.log("[PortfolioIntel] 🧠 Portfolio Intelligence Engine active (daily regime + weekly momentum + calendar rebalance + drift refresh + NAV history + nightly quant scorer + 15m algo sweep)");
		});

		// ── Phase 5e-2: Own-Account Monthly Profit Withdrawal Sweep (Option A) ───
		// Runs hourly; the service is idempotent per expiry cycle and only acts on/after the
		// withdrawal date (5th of the month after NSE monthly expiry, next trading day if holiday).
		// It only STAGES a Clara-EA bank_transfer_draft — Admin 2-step confirmation + bank OTP still required.
		runStartupTask("Own-Account Profit Withdrawal Sweep", async () => {
			const HOURLY_SWEEP_MS = 60 * 60 * 1000;
			const runProfitSweep = () =>
				runWithClusterLock("cron:own-account-profit-sweep", 900, async () => {
					try {
						const { monthlyProfitTargetService } = await import(
							"../services/own-account/monthly-profit-target-service"
						);
						const result = await monthlyProfitTargetService.runProfitSweep(new Date(), {
							triggeredBy: "cron",
						});
						if (result.status !== "NOT_DUE" && result.status !== "DISABLED") {
							console.log(
								`[ProfitSweep] 💸 Cycle ${result.cycleId}: ${result.status} — ₹${result.amountInr} (${result.message})`,
							);
						}
					} catch (err: any) {
						console.warn("[ProfitSweep] Sweep failed (non-fatal, will retry next hour):", err?.message);
					}
				});
			setTimeout(() => {
				void runProfitSweep();
				setInterval(() => void runProfitSweep(), HOURLY_SWEEP_MS);
			}, 60_000);
		});

		// ── Phase 5f: Autonomous Quant Retraining Pipeline (Self-Learning SOP) ───
		runStartupTask("Quant Retraining Scheduler", async () => {
			try {
				const { quantRetrainingScheduler } = await import(
					"../services/quant/quant-retraining-scheduler"
				);
				quantRetrainingScheduler.start();
				console.log(
					"[QuantRetrain] 🤖 Autonomous Quant Retraining Scheduler active (MVO + Covariance + Black-Litterman + Drift Model)",
				);
			} catch (qErr: any) {
				console.warn(
					"[QuantRetrain] Failed to start quant retraining scheduler (non-fatal):",
					qErr?.message,
				);
			}
		});

		// ── Phase 6: Audit & Compliance Cleanup ──────────────────────────────────
		runStartupTask(
			"Unlisted Regulatory Audit Cleanup",
			startUnlistedRegulatoryAuditCleanup,
		);
		runStartupTask(
			"Forensic Audit Integrity Check",
			verifyForensicAuditIntegrity,
		);

		// ── Phase 7: Supervisor Dashboard ────────────────────────────────────────
		runStartupTask("Data Health Monitor", startDataHealthMonitor);

		// ── Phase 5e: NSE India Beta + return_1m Enrichment ─────────────────────
		// Weekly Saturday midnight IST — fills null beta values in screener_derived_metrics
		// using NSE public API. Critical for RiskGuard accuracy (Audit #6 upgrade).
		runStartupTask("NSE India Data Enrichment", async () => {
			const WEEKLY_MS = 7 * 24 * 60 * 60 * 1000;
			const now = new Date();
			const next = new Date();
			const daysToSat = (6 - now.getUTCDay() + 7) % 7 || 7;
			next.setTime(now.getTime() + daysToSat * 24 * 60 * 60 * 1000);
			next.setUTCHours(18, 30, 0, 0); // midnight IST

			setTimeout(async () => {
				const run = async () => {
					try {
						console.log("[NSEEnrich] Starting beta + return_1m enrichment...");
						const { enrichScreenerWithNSEData } = await import("../services/screener/nse-india-provider");
						const { db } = await import("../db");
						const { sql } = await import("drizzle-orm");

						// Get symbols with null beta (top 200 most critical)
						const res = await db.execute(sql`
							SELECT DISTINCT symbol FROM screener_derived_metrics
							WHERE (beta IS NULL OR ABS(CAST(beta AS numeric) - 1.0) < 0.001)
							  AND return_1y IS NOT NULL
							ORDER BY return_1y DESC NULLS LAST
							LIMIT 200
						`).catch(() => ({ rows: [] }));

						const symbols = ((res as any).rows ?? []).map((r: any) => r.symbol as string);
						if (symbols.length > 0) {
							const { enriched, errors } = await enrichScreenerWithNSEData(db, sql, symbols);
							console.log(`[NSEEnrich] ✅ Enriched ${enriched} symbols, ${errors} errors`);
						}
					} catch (err) {
						console.error("[NSEEnrich] Weekly enrichment failed:", err);
					}
					setInterval(run, WEEKLY_MS);
				};
				await run();
			}, Math.max(next.getTime() - now.getTime(), 1000));

			console.log("[NSEEnrich] 📊 NSE beta enrichment scheduled (weekly Saturday midnight IST)");
		});

		// ── Phase 5g: Stock Financial Metrics Nightly Refresh ─────────────────────
		// Populates stock_financial_metrics table for all published listed stocks.
		// This is a CRITICAL Phase 2 quant-engine fix (BUG-3 root cause):
		//   stockFinancialMetrics was NEVER populated → Piotroski F-Score, Beneish
		//   M-Score, Interest Coverage, Quick Ratio (±75pts of the 120pt scoring scale)
		//   returned {} for every stock, leaving the engine at ~37% signal capacity.
		//
		// Schedule: 10:30 PM IST = 17:00 UTC — runs AFTER FMP enrichment batch
		//   (which populates companyFinancials at ~9 PM IST) and BEFORE next-day
		//   pick generation (7:30 AM IST). Window: 10 hours of stable data.
		//
		// Batch size: 100 stocks per run (100ms throttle per stock ≈ 10s total).
		// Increments to full universe as the table warms up over nightly runs.
		runStartupTask("Stock Financial Metrics Refresh", async () => {
			const msUntilNext1700UTC = (): number => {
				const now = new Date();
				const next = new Date();
				next.setUTCHours(17, 0, 0, 0); // 10:30 PM IST
				if (next <= now) next.setTime(next.getTime() + 24 * 60 * 60 * 1000);
				return next.getTime() - now.getTime();
			};

			const runRefresh = async (batch = 100) => {
				try {
					const { FinancialMetricsRefreshService } = await import(
						"../services/financial-metrics-refresh-service"
					);
					const svc = new FinancialMetricsRefreshService();
					console.log(`[MetricsRefresh] 🔄 Starting stockFinancialMetrics refresh (batch=${batch})...`);
					const result = await svc.refreshAllStockMetrics(batch);
					console.log(`[MetricsRefresh] ✅ Done: ${result.success} success, ${result.failed} failed`);
				} catch (err) {
					console.warn("[MetricsRefresh] ⚠️ Refresh failed (non-fatal):", err);
				}
			};

			// Startup check: if stock_financial_metrics is empty or minimally populated,
			// trigger warm-up for top stocks 15s after startup so AI & quant models have data immediately.
			setTimeout(async () => {
				try {
					const { db } = await import("../db");
					const { stockFinancialMetrics } = await import("../../shared/schema");
					const { sql } = await import("drizzle-orm");
					const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(stockFinancialMetrics);
					const count = Number(countRes[0]?.count ?? 0);
					if (count < 10) {
						console.log(`[MetricsRefresh] 🚀 Initial startup warmup: stockFinancialMetrics has ${count} records. Populating top 50 stocks...`);
						void runRefresh(50);
					} else {
						console.log(`[MetricsRefresh] ℹ️ stockFinancialMetrics table has ${count} records. Ready for AI & quant models.`);
					}

					// Startup check for stock_quarterly_financials (powers turnaround & profit-blasters screeners)
					try {
						const { stockQuarterlyFinancials } = await import("../../shared/schema");
						const qCountRes = await db.select({ count: sql<number>`count(*)::int` }).from(stockQuarterlyFinancials);
						const qCount = Number(qCountRes[0]?.count ?? 0);
						if (qCount < 50) {
							console.log(`[QuarterlyFinancials] 🚀 Initial startup warmup: stockQuarterlyFinancials has ${qCount} records. Populating from screener unpack...`);
							const { stockQuarterlyFinancialsService } = await import("../services/stock-quarterly-financials-service");
							void stockQuarterlyFinancialsService.syncAllFromScreener(300);
						} else {
							console.log(`[QuarterlyFinancials] ℹ️ stockQuarterlyFinancials has ${qCount} records.`);
						}
					} catch (qErr: any) {
						console.warn("[QuarterlyFinancials] ⚠️ Startup table check note:", qErr?.message?.slice(0, 120));
					}
				} catch (err: any) {
					console.warn("[MetricsRefresh] ⚠️ Startup table check failed (non-fatal):", err?.message);
				}
			}, 15_000);

			// First run: at next 10:30 PM IST
			setTimeout(() => {
				void runRefresh(100);
				// Then nightly thereafter
				setInterval(() => { void runRefresh(100); }, 24 * 60 * 60 * 1000);
			}, msUntilNext1700UTC());

			console.log(
				`[MetricsRefresh] 📊 Nightly stockFinancialMetrics refresh scheduled — ` +
				`next run in ${Math.round(msUntilNext1700UTC() / 60000)} min (10:30 PM IST)`,
			);
		});

		// ── Phase 5f: Redis Cache Warming ────────────────────────────────────────
		// Warms the top 5 expensive operations into Redis on boot + daily refresh.
		// Prevents cold-start latency spikes for regime/pick/screener data.
		runStartupTask("Redis Cache Warming", async () => {
			if (!process.env.REDIS_URL) {
				console.log("[CacheWarm] REDIS_URL not set — skipping Redis warming");

				return;
			}
			const warm = async () => {
				try {
					// 1. Market regime (consumed by portfolio intelligence engine)
					const { detectRegime } = await import("../services/market-regime-detector");
					await detectRegime(true); // force-refresh into Redis
					console.log("[CacheWarm] ✅ Market regime cached");
				} catch { /* non-fatal */ }

				try {
					// 2. screener_derived_metrics aggregate (consumed by optimizer + regime detector)
					const { getSharedRedis } = await import("../utils/redis-client");
					const redis = await getSharedRedis();
					const { db } = await import("../db");
					const { sql } = await import("drizzle-orm");
					const res = await db.execute(sql`
						SELECT
							COUNT(*) as total,
							AVG(return_1y) as avg_return_1y,
							AVG(CAST(beta AS numeric)) as avg_beta,
							COUNT(*) FILTER (WHERE return_1y > 20) as above_20pct
						FROM screener_derived_metrics
						WHERE return_1y IS NOT NULL
					`).catch(() => ({ rows: [] }));
					const row = (res as any).rows?.[0];
					if (row && redis?.isOpen) {
						await redis.setEx("screener:aggregate", 3600, JSON.stringify(row));
						console.log("[CacheWarm] ✅ Screener aggregate cached (1h TTL)");
					}
				} catch { /* non-fatal */ }
			};

			await warm();
			// Refresh daily at 7:30 AM IST (02:00 UTC)
			const now2 = new Date();
			const next2 = new Date();
			next2.setUTCHours(2, 0, 0, 0);
			if (next2 <= now2) next2.setTime(next2.getTime() + 24 * 60 * 60 * 1000);
			setTimeout(() => {
				warm();
				setInterval(warm, 24 * 60 * 60 * 1000);
			}, next2.getTime() - now2.getTime());

			console.log("[CacheWarm] 🔥 Redis cache warming active");
		});

		// ── Unlisted & Pre-IPO Lifecycle Sweep & 0-Price Picks Cleanup ────────────
		// Ensures:
		// 1. Any unlisted/pre-IPO company that has listed on NSE/BSE (e.g. Swiggy)
		//    is automatically transitioned to 'transitioned_to_listed' / 'inactive'.
		// 2. All stale unlisted/pre-IPO picks for listed companies are expired.
		// 3. All unlisted/pre-IPO picks with entry price <= 0 are expired immediately.
		runStartupTask("Unlisted Lifecycle & Zero-Price Cleanup", async () => {
			const { instrumentLifecycleManager } = await import(
				"../services/instrument-lifecycle-manager"
			);
			const { lifecycleCacheCoherencyService } = await import(
				"../services/lifecycle-cache-coherency-service"
			);
			await lifecycleCacheCoherencyService.initSubscription();

			const runSweep = async () => {
				try {
					console.log("[LifecycleSweep] 🔄 Running full P1 instrument lifecycle, cross-asset & outbox sweep...");
					const summary = await instrumentLifecycleManager.runFullSweep();
					console.log(
						`[LifecycleSweep] ✅ Lifecycle sweep completed (` +
						`${summary.nameChanges.length} renames, ` +
						`${summary.isinChanges.length} ISINs, ` +
						`${summary.fixedIncome.maturedCount} bonds matured, ` +
						`${summary.mutualFunds.renamesPropagated}/${summary.mutualFunds.staleRetired} MF syncs, ` +
						`${summary.delistings.quarantinedOrDelistedCount} delistings, ` +
						`${summary.outbox.succeeded} outbox cascades)`,
					);
				} catch (err: any) {
					console.warn("[LifecycleSweep] ⚠️ Sweep failed (non-fatal):", err?.message);
				}
			};

			// Run immediately on startup (guarded by cluster lock)
			await runWithClusterLock("cron:instrument-lifecycle-sweep", 7200, runSweep);

			// Run daily at 9:00 AM IST (03:30 UTC) — strictly AFTER 7:30 AM NSE CA Ingestion & 8:30 AM Adjustment Worker
			const msUntilNext0330UTC = (): number => {
				const now = new Date();
				const next = new Date();
				next.setUTCHours(3, 30, 0, 0); // 9:00 AM IST
				if (next <= now) next.setTime(next.getTime() + 24 * 60 * 60 * 1000);
				return next.getTime() - now.getTime();
			};

			setTimeout(() => {
				void runWithClusterLock("cron:instrument-lifecycle-sweep", 7200, runSweep);
				setInterval(() => {
					void runWithClusterLock("cron:instrument-lifecycle-sweep", 7200, runSweep);
				}, 24 * 60 * 60 * 1000);
			}, msUntilNext0330UTC());

			console.log(
				`[LifecycleSweep] ⏰ Daily lifecycle sweep scheduled — next run in ${Math.round(msUntilNext0330UTC() / 60000)} min (9:00 AM IST)`,
			);
		});

		// ─── IRIS SIP Renewal Trigger Scheduler ───────────────────────────────────
		runStartupTask("SIP Renewal Trigger Scheduler", async () => {
			const { sipRenewalScheduler } = await import(
				"../services/sip-renewal-scheduler"
			);
			sipRenewalScheduler.start();
		});

		// ─── Golden Source Pricing Engine Daily Run (9:00 PM IST / 15:30 UTC) ─────
		runStartupTask("Golden Source Pricing Engine Daily Run", async () => {
			const msUntilNext1530UTC = (): number => {
				const now = new Date();
				const next = new Date();
				next.setUTCHours(15, 30, 0, 0); // 9:00 PM IST
				if (next <= now) next.setTime(next.getTime() + 24 * 60 * 60 * 1000);
				return next.getTime() - now.getTime();
			};

			const runPricing = async () => {
				const dayOfWeek = new Date().getDay(); // 0 = Sun, 6 = Sat
				if (dayOfWeek === 0 || dayOfWeek === 6) {
					console.log("[GoldenPricingCron] 🏖️ Weekend — skipping EOD pricing run");
					return;
				}
				try {
					console.log("[GoldenPricingCron] 🔄 Starting daily Golden Pricing run (all asset classes)...");
					const { runDailyGoldenPricing } = await import(
						"../services/golden-pricing/GoldenPricingEngine"
					);
					const result = await runDailyGoldenPricing();
					console.log(
						`[GoldenPricingCron] ✅ Run complete: ${result.succeeded}/${result.processed} priced, ` +
							`${result.flagged} flagged, ${result.failed} failed in ${result.durationMs}ms`,
					);
				} catch (err: any) {
					console.error("[GoldenPricingCron] ⚠️ Daily run failed (non-fatal):", err?.message);
				}
			};

			setTimeout(() => {
				void runPricing();
				setInterval(() => { void runPricing(); }, 24 * 60 * 60 * 1000);
			}, msUntilNext1530UTC());

			console.log(
				`[GoldenPricingCron] 📊 Daily Golden Pricing scheduled — next run in ${Math.round(msUntilNext1530UTC() / 60000)} min (9:00 PM IST)`,
			);
		});

		// ─── Commodity Benchmark Price Sync Scheduler (Every 6 Hours) ────────────
		runStartupTask("Commodity Price Sync Scheduler", async () => {
			const { commodityPriceSyncScheduler } = await import(
				"../services/commodity-price-sync-scheduler"
			);
			commodityPriceSyncScheduler.start();
			console.log("[CommoditySync] 🔄 Commodity benchmark sync scheduler started (every 6h)");
		});

		// ─── AIF & PMS NAV Sync Schedulers ────────────────────────────────────────
		runStartupTask("AIF & PMS NAV Sync Schedulers", async () => {
			const { aifNavSyncScheduler } = await import("../services/aif-nav-sync-scheduler");
			const { pmsNavSyncScheduler } = await import("../services/pms-nav-sync-scheduler");
			aifNavSyncScheduler.start();
			pmsNavSyncScheduler.start();
			console.log("[AIF/PMS Sync] 📊 AIF and PMS NAV sync schedulers started");
		});

		// ─── Screener Master Snapshot Rebuild (Nightly 02:00 AM IST / 20:30 UTC) ──
		runStartupTask("Screener Master Snapshot Rebuilder", async () => {
			const msUntilNext2030UTC = (): number => {
				const now = new Date();
				const next = new Date();
				next.setUTCHours(20, 30, 0, 0); // 02:00 AM IST
				if (next <= now) next.setTime(next.getTime() + 24 * 60 * 60 * 1000);
				return next.getTime() - now.getTime();
			};

			const runRebuild = async () => {
				const t0 = Date.now();
				try {
					console.log("[ScreenerSnapshotCron] 🔄 Starting nightly screener_master_snapshots rebuild...");
					const { screenerMasterSnapshotService } = await import(
						"../services/screener/screener-master-snapshot-service"
					);
					const snapResult = await screenerMasterSnapshotService.rebuildFullSnapshot();
					console.log(`[ScreenerSnapshotCron] ✅ Rebuilt snapshots: ${snapResult.succeeded}/${snapResult.total} in ${Date.now() - t0}ms`);
				} catch (err: any) {
					console.warn("[ScreenerSnapshotCron] ⚠️ Snapshot rebuild failed (non-fatal):", err?.message);
				}
			};

			// Startup check: if screener_master_snapshots has 0 records, trigger initial rebuild after 30s
			setTimeout(async () => {
				try {
					const { db } = await import("../db");
					const { screenerMasterSnapshots } = await import("../../shared/schema");
					const { sql } = await import("drizzle-orm");
					const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(screenerMasterSnapshots);
					const count = Number(countRes[0]?.count ?? 0);
					if (count < 10) {
						console.log(`[ScreenerSnapshotCron] 🚀 Initial warmup: screener_master_snapshots has ${count} records. Populating snapshot...`);
						void runRebuild();
					} else {
						console.log(`[ScreenerSnapshotCron] ℹ️ screener_master_snapshots has ${count} records. Ready for AI & screener queries.`);
					}
				} catch (err: any) {
					console.warn("[ScreenerSnapshotCron] ⚠️ Startup table check failed (non-fatal):", err?.message);
				}
			}, 30_000);

			setTimeout(() => {
				void runRebuild();
				setInterval(() => { void runRebuild(); }, 24 * 60 * 60 * 1000);
			}, msUntilNext2030UTC());

			console.log(
				`[ScreenerSnapshotCron] 📊 Nightly screener snapshot rebuild scheduled — next run in ${Math.round(msUntilNext2030UTC() / 60000)} min (02:00 AM IST)`,
			);
		});

		// ─── Instrument Master Sync (Nightly 02:00 AM IST + Boot Check) ───────────
		runStartupTask("Instrument Master Nightly Sync", async () => {
			const { scheduleInstrumentMasterSync } = await import(
				"../jobs/instrument-master-sync"
			);
			await scheduleInstrumentMasterSync();
		});

		// ─── Domain Operations Crons (Orders, Compliance, Unlisted, IRIS CAS, Market Brief) ────
		runStartupTask("Domain Operations & Compliance Crons", async () => {
			const { initializeOrderOpsCrons } = await import("../cron-order-ops");
			const { initializeComplianceCrons } = await import("../cron-compliance");
			const { initializeIrisSyncCrons } = await import("../cron-iris-sync");
			const { initializeUnlistedCrons } = await import("../cron-unlisted");
			const { initializeMarketBriefEodCron } = await import("../cron/market-brief-eod-cron");
			initializeOrderOpsCrons();
			initializeComplianceCrons();
			initializeIrisSyncCrons();
			initializeUnlistedCrons();
			initializeMarketBriefEodCron();
			console.log("[DomainCrons] ✅ Order ops, compliance, IRIS CAS, unlisted, and Market Brief EOD crons active");
		});

		// ─── Macro & Sovereign Benchmarks Maintenance (Live Tracking + 10Y Backfill) ──
		runStartupTask("Daily Macro & Sovereign Benchmarks Tracking", async () => {
			const { syncMacroAndMarketBriefPrices } = await import(
				"../services/golden-pricing/GoldenPricingEngine"
			);
			const { fbilMarketService } = await import("../services/fbil-market-service");
			const { macroHistoricalBackfillService } = await import(
				"../services/macro/macro-historical-backfill-service"
			);

			// 1. Initial live sync on boot
			try {
				console.log("[MacroTracking] 🔄 Syncing live FBIL, CFD, MCX, CCIL, and macro benchmarks...");
				await syncMacroAndMarketBriefPrices();
				await fbilMarketService.getFbilBenchmarks(true);
				console.log("[MacroTracking] ✅ Live macro & commodity benchmarks verified in golden_prices");
			} catch (err: any) {
				console.warn("[MacroTracking] Initial sync warning:", err?.message);
			}

			// 2. 10-Year historical macro backfill check (GDP, CPI, Repo, G-Sec, USD/INR, Commodities)
			try {
				const { db } = await import("../db");
				const { sql } = await import("drizzle-orm");
				const check = await db.execute(sql`
					SELECT count(*)::int as cnt FROM golden_prices WHERE isin = 'MACRO_IN_GDP'
				`);
				const count = (check.rows?.[0] as any)?.cnt ?? 0;
				if (count < 10) {
					console.log(`[MacroTracking] 📜 Historical macro series sparse (${count} rows) — executing 10-year backfill...`);
					const res = await macroHistoricalBackfillService.runTenYearMacroBackfill();
					console.log(`[MacroTracking] ✅ 10-Year macro backfill complete: ${res.totalRecordsGenerated} records generated`);
				} else {
					console.log(`[MacroTracking] 📜 Historical macro series healthy (${count} anchor points present)`);
				}
			} catch (bErr: any) {
				console.debug("[MacroTracking] Historical check notice:", bErr?.message);
			}

			// 3. Ongoing daily maintenance schedule (runs every 6 hours)
			setInterval(async () => {
				try {
					console.log("[MacroTracking] 🔄 Running scheduled macro, FBIL, and commodity refresh...");
					await syncMacroAndMarketBriefPrices();
					await fbilMarketService.getFbilBenchmarks(true);
				} catch (e: any) {
					console.warn("[MacroTracking] Scheduled refresh warning:", e?.message);
				}
			}, 6 * 60 * 60 * 1000);
		});

		// ─── Phase 1: Intraday Golden Prices 5-Day Rolling Purge ─────────────────
		runStartupTask("Intraday Golden Prices Rolling Purge", async () => {
			const { intradayPurgeService } = await import(
				"../services/golden-pricing/intraday-purge-service"
			);
			intradayPurgeService.startPurgeScheduler();
			console.log("[IntradayPurge] 🧹 5-day rolling purge scheduler for golden_prices_intraday active");
		});

		// ─── Phase 2: MVO Weekly Benchmark Correlation Matrix Scheduler ──────────
		runStartupTask("Weekly Benchmark Correlation Matrix Scheduler", async () => {
			const { benchmarkCorrelationService } = await import(
				"../services/quant/benchmark-correlation-service"
			);
			benchmarkCorrelationService.startWeeklyScheduler();
			console.log("[BenchmarkCorrelation] 📊 Weekly multi-asset correlation scheduler active (MVO acceleration)");
		});

		// ─── Phase 3: Corporate Actions Backward Adjustment Worker ───────────────
		runStartupTask("Corporate Actions Backward Adjustment Worker", async () => {
			const { corporateActionsAdjustmentWorker } = await import(
				"../services/golden-pricing/corporate-actions-adjustment-worker"
			);
			corporateActionsAdjustmentWorker.startDailyScheduler();
			console.log("[CorpActionsWorker] 📈 Daily corporate action split/bonus adjustment worker active");
		});

		// ─── Automated NSE Corporate Actions Ingestion Crawler ───────────────────
		runStartupTask("NSE Automated Corporate Actions Ingestion", async () => {
			const { nseCorporateActionsIngestionService } = await import(
				"../services/golden-pricing/nse-corporate-actions-ingestion-service"
			);
			nseCorporateActionsIngestionService.startDailyScheduler();
			console.log("[NseCorpActions] 🚀 Automated daily NSE corporate actions crawler active (feeding adjustment worker)");
		});

		// ─── Automated Overnight Quant Factor Screening Scheduler ────────────────
		runStartupTask("Nightly Quant Factor Screening Scheduler", async () => {
			const { nightlyFactorScreeningScheduler } = await import(
				"../services/quant/nightly-factor-screening-scheduler"
			);
			nightlyFactorScreeningScheduler.start();
			console.log("[QuantFactorScreen] 🔬 Automated nightly VCP, Mansfield RS & Delivery screening scheduler active");
		});

		// ─── Autonomous Engine Learning & Self-Improvement Audit Scheduler ────────
		runStartupTask("Autonomous Engine Learning & Self-Improvement Audit Scheduler", async () => {
			const { engineLearningOrchestrator } = await import(
				"../services/engine-learning-orchestrator"
			);
			const { telemetryBus } = await import("../services/engine-telemetry-bus");
			const { modelPortfolioExecutionManager } = await import(
				"../services/model-portfolio-execution-manager"
			);

			const runAudit = async (trigger: "startup" | "scheduled_eod" | "weekend_audit") => {
				try {
					console.log(`🧠 [SelfImprovement] 🔄 Running autonomous performance audit & learning cycle (${trigger})...`);
					// Run empirical non-destructive live quality probes on fleet engines
					await engineLearningOrchestrator.probeFleetQualityLive();
					const cycleResult = await engineLearningOrchestrator.runSelfImprovementCycle();

					// Audit Algo & Model Portfolio Execution metrics
					const pilotMetrics = await modelPortfolioExecutionManager.getPilotExecutionMetrics("potd-tactical-alpha");

					// Report execution quality to Telemetry Bus
					telemetryBus.report({
						engineId: "model-portfolio-algo",
						engineName: "Model Portfolio Algo Execution Engine",
						category: "Execution & Rebalancing",
						reportedAt: new Date().toISOString(),
						latencyMs: cycleResult.durationMs,
						qualityScore: pilotMetrics.avgSlippageBps <= 30 ? 95 : 70,
						itemsProcessed: pilotMetrics.totalOrdersFilled,
						errorCount: pilotMetrics.circuitBreakerActive ? 1 : 0,
						meta: {
							executionMode: pilotMetrics.executionMode,
							avgSlippageBps: pilotMetrics.avgSlippageBps,
							turnover: pilotMetrics.dailyTurnover,
							trigger,
						},
					});

					console.log(`🧠 [SelfImprovement] ✅ Audit complete (${trigger}) | Cycle: ${cycleResult.cycleId} | Calibrations: ${cycleResult.calibrationResult?.action ?? "held"} | Algo Quality: ${pilotMetrics.avgSlippageBps <= 30 ? "Optimal" : "Slippage Warning"}`);
				} catch (err: any) {
					console.warn("[SelfImprovement] Audit non-fatal warning:", err?.message);
				}
			};

			// 1. Initial audit check on boot (delayed 15s, cluster-locked across pods)
			setTimeout(() => {
				void runWithClusterLock("cron:engine-learning-cycle", 1800, () =>
					runAudit("startup"),
				);
			}, 15000);

			// 2. Periodic post-market learning cycle (runs every 12 hours, cluster-locked)
			setInterval(() => {
				const now = new Date();
				const dayOfWeek = now.getDay(); // 0 = Sun, 6 = Sat
				const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
				void runWithClusterLock("cron:engine-learning-cycle", 1800, () =>
					runAudit(isWeekend ? "weekend_audit" : "scheduled_eod"),
				);
			}, 12 * 60 * 60 * 1000);

			console.log("[SelfImprovement] 🤖 Autonomous engine learning & performance audit scheduler active");
		});

		// ─── Central Macro Context Bus (CMCB v1.0) Live Refresh Scheduler ──────
		runStartupTask("Central Macro Context Bus Refresh Scheduler", async () => {
			const { centralMacroContextBus } = await import(
				"../services/macro/central-macro-context-bus"
			);
			const refreshMacroBus = async () => {
				try {
					await centralMacroContextBus.getLiveContext(true);
				} catch (err: any) {
					console.warn("[CMCB] Scheduled refresh warning (non-fatal):", err?.message);
				}
			};
			setTimeout(() => {
				void refreshMacroBus();
			}, 10_000);
			setInterval(() => {
				void refreshMacroBus();
			}, 5 * 60 * 1000);
			console.log("[CMCB] 🌐 Central Macro Context Bus scheduled refresh active (every 5m)");
		});

		// ─── Database & Market Data Guardrails (Automated Session Purge & F&O Sync) ────
		runStartupTask("Database & Market Data Guardrails", async () => {
			const { db } = await import("../db");
			const { sql } = await import("drizzle-orm");

			// 1. Session Table Auto-Purge: Clean expired sessions on startup and daily
			const purgeExpiredSessions = async () => {
				try {
					await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions (expire)`).catch(() => {});
					const res: any = await db.execute(sql`DELETE FROM sessions WHERE expire < NOW()`).catch(() => ({ rowCount: 0 }));
					console.log(`🧹 [SessionGuard] Cleaned ${res?.rowCount ?? 0} expired sessions from PostgreSQL`);
				} catch (err: any) {
					console.warn("[SessionGuard] Session purge error (non-fatal):", err?.message);
				}
			};

			// Run on boot (after 20s) and every 24 hours
			setTimeout(() => {
				void runWithClusterLock("cron:session-purge", 3600, purgeExpiredSessions);
			}, 20_000);
			setInterval(() => {
				void runWithClusterLock("cron:session-purge", 3600, purgeExpiredSessions);
			}, 24 * 60 * 60 * 1000);

			// 2. Pre-market Derivative Contracts Re-sync (keeps active strikes & expiries fresh)
			const syncFnoContracts = async () => {
				try {
					console.log("📈 [DerivativeGuard] Syncing active F&O derivative contracts...");
					const count = await upstoxMarketDataService.syncDerivativeContracts();
					const extResult = await upstoxMarketDataService.syncExtendedDerivativesMaster([
						"NSE_FO",
						"BSE_FO",
						"MCX_FO",
					]);
					console.log(
						`📈 [DerivativeGuard] Active derivative contracts synced: ${count} core + ${extResult.synced} extended F&O contracts`,
					);
				} catch (err: any) {
					console.warn("[DerivativeGuard] F&O sync error (non-fatal):", err?.message);
				}
			};

			// Run on boot (after 45s) and daily at 08:30 AM IST (03:00 UTC)
			setTimeout(() => {
				void runWithClusterLock("cron:fno-contracts-sync", 7200, syncFnoContracts);
			}, 45_000);

			const msUntil0300UTC = (): number => {
				const now = new Date();
				const target = new Date();
				target.setUTCHours(3, 0, 0, 0); // 8:30 AM IST
				if (target <= now) target.setTime(target.getTime() + 24 * 60 * 60 * 1000);
				return target.getTime() - now.getTime();
			};

			setTimeout(() => {
				void runWithClusterLock("cron:fno-contracts-sync", 7200, syncFnoContracts);
				setInterval(() => {
					void runWithClusterLock("cron:fno-contracts-sync", 7200, syncFnoContracts);
				}, 24 * 60 * 60 * 1000);
			}, msUntil0300UTC());

			// 3. Autonomous Exchange XBRL Results Ingestion Worker (Phase 3)
			try {
				const { xbrlEarningsIngestionWorker } = await import(
					"../services/corporate-filings/xbrl-ingestion-worker"
				);
				xbrlEarningsIngestionWorker.startScheduler();
				console.log("✅ [Schedulers] Autonomous Exchange XBRL Earnings Ingestion Worker started");
			} catch (xbrlErr: any) {
				console.warn("[Schedulers] XBRL ingestion scheduler initialization warning:", xbrlErr?.message);
			}
		});

		// ─── Autonomous Prop Algo Paper Trading Test Centre Scheduler (₹20L Desk) ────
		runStartupTask("Prop Algo Paper Trading Market-Hours Scheduler", async () => {
			const [{ evaluatePropMarketSessionUtc, propAlgoPaperEngine }, { marketHolidayService }] =
				await Promise.all([
					import("../services/prop-algo-paper-engine"),
					import("../services/market-holiday-service"),
				]);

			const runPaperTick = async () => {
				const now = new Date();
				const { active, session, marketFilter } = evaluatePropMarketSessionUtc(now);
				if (!active) return;

				if (session === "INDIA_NSE" || session === "US_ALPACA") {
					try {
						await marketHolidayService.hydrateFromDatabase().catch(() => {});
						const exchange = session === "INDIA_NSE" ? "NSE" : "NYSE";
						const dateKey =
							session === "INDIA_NSE"
								? new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().split("T")[0]
								: new Intl.DateTimeFormat("en-CA", {
										timeZone: "America/New_York",
										year: "numeric",
										month: "2-digit",
										day: "2-digit",
									}).format(now);
						const isOpen =
							marketHolidayService.isTradingDay(dateKey, exchange) ||
							(exchange === "NSE" && marketHolidayService.hasSpecialSession(dateKey, "NSE"));
						if (!isOpen) {
							const holiday = marketHolidayService.getHoliday(dateKey, exchange);
							console.log(
								`🏖️ [PropPaperCron] Skipping ${session} cycle — ${dateKey} is a ${exchange} holiday (${holiday?.name || "Closed"})`,
							);
							return;
						}
					} catch (holErr: unknown) {
						console.warn(
							"[PropPaperCron] Holiday check warning (non-fatal):",
							holErr instanceof Error ? holErr.message : String(holErr),
						);
					}
				}

				try {
					await propAlgoPaperEngine.refreshDeskAlgoSignalsIfStale(marketFilter);
					const res = await propAlgoPaperEngine.runPaperEvaluationCycle("cron", marketFilter);
					console.log(
						`🧪 [PropPaperCron] ${session} (${marketFilter}) cycle complete: ${res.executedTrades} fill(s), ${res.skippedNoPrice} no-price, ${res.noQualifiedSetup ?? 0} no-setup, ${res.rmsBlocked} RMS-halted`,
					);
				} catch (err: unknown) {
					console.warn(
						"[PropPaperCron] Paper evaluation warning (non-fatal):",
						err instanceof Error ? err.message : String(err),
					);
				}
			};

			// Ensure ₹20L virtual accounts are seeded on startup (after 30s)
			setTimeout(() => {
				void runWithClusterLock("cron:prop-algo-paper-init", 300, () =>
					propAlgoPaperEngine.ensureInitialized(),
				);
			}, 30_000);

			// Evaluate every 30 minutes during India NSE/BSE & US Alpaca market hours
			setInterval(() => {
				void runWithClusterLock("cron:prop-algo-paper-cycle", 600, runPaperTick);
			}, 30 * 60 * 1000);

			console.log(
				"[PropPaperCron] 🧪 Autonomous ₹20L paper trading scheduler active (every 30m during India NSE & US Alpaca sessions)",
			);
		});

		// ─── Exchange Holiday Calendar Hydration & Yearly Refresh Scheduler ───────────
		runStartupTask("Exchange Holiday Calendar Hydration & Yearly Refresh Scheduler", async () => {
			const { marketHolidayService } = await import("../services/market-holiday-service");

			const runPeriodicHolidayCheck = async () => {
				try {
					const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
					const istMonth = ist.getUTCMonth() + 1;
					const istDay = ist.getUTCDate();
					const audit = marketHolidayService.getCalendarAuditStatus();
					const shouldRefresh =
						istMonth === 12 ||
						(istMonth === 1 && istDay <= 15) ||
						(istMonth >= 11 && !audit.nextYearReady);
					if (!shouldRefresh) return;
					await marketHolidayService.runAnnualCalendarRefresh({ trigger: "annual_cron" });
				} catch (err: unknown) {
					console.warn(
						"[HolidayCalendarCron] Annual refresh warning (non-fatal):",
						err instanceof Error ? err.message : String(err),
					);
				}
			};

			// Hydrate persisted calendar from admin_settings shortly after boot
			setTimeout(() => {
				void marketHolidayService.hydrateFromDatabase().catch(() => {});
			}, 15_000);

			// Daily check under cluster lock (runs full sync automatically in Dec, early Jan, or if nextYear is missing in Nov/Dec)
			setInterval(() => {
				void runWithClusterLock("cron:annual-holiday-calendar-check", 1800, runPeriodicHolidayCheck);
			}, 24 * 60 * 60 * 1000);

			console.log(
				"[HolidayCalendarCron] 📅 Exchange holiday DB hydration & yearly refresh scheduler active",
			);
		});

		// Start Google Workspace Automated Sync Scheduler (Compliance Calendar + Gmail Watch Renewal)
		import("../services/workspace-sync-scheduler")
			.then(({ startWorkspaceSyncScheduler }) => startWorkspaceSyncScheduler())
			.catch((wsErr: unknown) => {
				console.warn(
					"[Schedulers] Google Workspace sync scheduler warning (non-fatal):",
					wsErr instanceof Error ? wsErr.message : String(wsErr),
				);
			});

		console.log(
			"✅ [Schedulers] All background services initialized. Portal is self-operating.",
		);
	}, delayMs);
}
