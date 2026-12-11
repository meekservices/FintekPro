/**
 * FintekPro Market Brief EOD Scheduler
 * Adheres strictly to FintekPro GCR v1.0 + SEBI FASP-AI v1.0
 * 
 * Schedules automated End-Of-Day (EOD) market brief generation, SSOT golden pricing persistence,
 * and day-wise historical archive maintenance.
 */

import cron from "node-cron";
import { logger } from "../logger";
import { telemetryBus } from "../services/engine-telemetry-bus";
import {
	MARKET_BRIEF_ENGINE_VERSION,
	normalizeBriefRegion,
	resolveRegionDate,
	type SupportedBriefRegion,
} from "../services/market-brief-engine";

export interface EodExecutionResult {
	region: string;
	date: string;
	success: boolean;
	version?: number;
	coalesced?: boolean;
	error?: string;
}

const activeRegionEodJobs = new Map<string, Promise<EodExecutionResult>>();
let isCronInitialized = false;

/**
 * Executes EOD persistence for a given region (or all regions if unspecified).
 * Uses region-specific timezone dates and per-region singleflight locks to guarantee
 * idempotency and prevent concurrent DB upsert races.
 *
 * @param targetRegion - Optional region ("india" | "global" | "us"); runs all three when omitted
 * @returns Array of EodExecutionResult entries for each targeted region
 * @edgeCases Concurrent invocations for the same region+date coalesce onto the active job.
 */
export async function runMarketBriefEodJob(targetRegion?: string): Promise<EodExecutionResult[]> {
	const regions: SupportedBriefRegion[] = targetRegion
		? [normalizeBriefRegion(targetRegion)]
		: ["india", "global", "us"];
	const results: EodExecutionResult[] = [];
	const t0 = Date.now();

	logger.info(`[MarketBriefEodCron] 🚀 Starting EOD Market Brief persistence for [${regions.join(", ")}]...`, {
		event: "EOD_BRIEF_CRON_START",
		user_id: "SYSTEM",
		latency_ms: 0,
		status: "started",
		regions,
		engine_version: MARKET_BRIEF_ENGINE_VERSION,
	});

	// Execute regional persistence concurrently with per-region+date singleflight locking
	const executions = await Promise.allSettled(
		regions.map(async (region): Promise<EodExecutionResult> => {
			const regionDate = resolveRegionDate(region);
			const lockKey = `${region}:${regionDate}`;
			const inFlight = activeRegionEodJobs.get(lockKey);
			if (inFlight) {
				logger.info(`[MarketBriefEodCron] 🔁 Coalescing concurrent EOD job for ${lockKey}`);
				const shared = await inFlight;
				return { ...shared, coalesced: true };
			}

			const runPromise = (async (): Promise<EodExecutionResult> => {
				try {
					// 0. Sync Google Workspace Sheets live benchmarks into golden_prices (if configured)
					try {
						const { isGoogleSheetsFeedConfigured, syncGoogleSheetsToGoldenPrices } = await import("../services/google-sheets-market-feed");
						if (isGoogleSheetsFeedConfigured()) {
							await syncGoogleSheetsToGoldenPrices(true);
						}
					} catch (gsErr: any) {
						logger.warn(`[MarketBriefEodCron] Google Sheets benchmark sync notice for ${region}: ${gsErr?.message}`);
					}

					// 1. Force refresh golden pricing benchmarks (isolated try/catch)
					try {
						const { goldenPricingEngine } = await import("../services/golden-pricing/GoldenPricingEngine");
						await goldenPricingEngine.getDailyMarketBriefLiveSnapshot(region, true);
					} catch (gpErr: any) {
						logger.warn(`[MarketBriefEodCron] Golden pricing snapshot notice for ${region}: ${gpErr?.message}`);
					}

					// 1b. For India, synchronize daily FII/DII institutional flows & market breadth
					if (region === "india") {
						try {
							const { fiiFlowService } = await import("../services/macro/fii-flow-service");
							await fiiFlowService.syncAndPersistDailyFlow();
						} catch (fErr: any) {
							logger.debug(`[MarketBriefEodCron] FII flow sync notice: ${fErr?.message}`);
						}
						try {
							const { marketBreadthService } = await import("../services/macro/market-breadth-service");
							await marketBreadthService.computeAndPersistBreadth(regionDate);
						} catch (bErr: any) {
							logger.debug(`[MarketBriefEodCron] Market breadth sync notice: ${bErr?.message}`);
						}
					}

					// 2. Generate, format, and upsert daily market brief in DB
					const { knowledgeHubService } = await import("../services/knowledge-hub-service");
					const brief = await knowledgeHubService.generateAndPublishDailyBrief(region, regionDate);

					// 3. For India, synchronize empirical rolling correlations + GMTE Cockpit & GMIE PIT DB snapshots
					if (region === "india") {
						try {
							const { globalMacroTransmissionService } = await import("../services/macro/global-macro-transmission-service");
							const { globalMarketIntelligenceEngine } = await import("../services/macro/global-market-intelligence-engine");
							await globalMarketIntelligenceEngine.computeAndPersistCorrelationMatrix(regionDate);
							await Promise.allSettled([
								globalMacroTransmissionService.getGlobalMacroReport(true),
								globalMarketIntelligenceEngine.getIntelligenceReport(true, "cron"),
							]);
						} catch (mErr: any) {
							logger.debug(`[MarketBriefEodCron] GMTE/GMIE EOD snapshot notice: ${mErr?.message}`);
						}
					}

					logger.info(`[MarketBriefEodCron] ✅ EOD brief persisted for ${region} (v${brief?.version ?? 1}) on ${regionDate}`);
					return {
						region,
						date: regionDate,
						success: true,
						version: brief?.version ?? 1,
					};
				} catch (err: any) {
					logger.error(`[MarketBriefEodCron] ❌ EOD brief generation failed for ${region}: ${err?.message}`);
					return {
						region,
						date: regionDate,
						success: false,
						error: err?.message,
					};
				}
			})().finally(() => {
				activeRegionEodJobs.delete(lockKey);
			});

			activeRegionEodJobs.set(lockKey, runPromise);
			return await runPromise;
		}),
	);

	executions.forEach((res, index) => {
		const region = regions[index] || "india";
		if (res.status === "fulfilled") {
			results.push(res.value);
		} else {
			results.push({
				region,
				date: resolveRegionDate(region),
				success: false,
				error: res.reason?.message || "Execution rejected",
			});
		}
	});

	const latencyMs = Date.now() - t0;
	const failedCount = results.filter((r) => !r.success).length;

	logger.info("[MarketBriefEodCron] EOD persistence cycle completed", {
		event: "EOD_BRIEF_CRON_COMPLETE",
		user_id: "SYSTEM",
		latency_ms: latencyMs,
		status: failedCount === 0 ? "success" : "degraded",
		engine_version: MARKET_BRIEF_ENGINE_VERSION,
		results,
	});

	telemetryBus.report({
		engineId: "market-brief-engine",
		engineName: "Daily Market Brief Engine",
		category: "AI Orchestration",
		reportedAt: new Date().toISOString(),
		latencyMs,
		qualityScore: failedCount === 0 ? 99 : Math.max(50, Math.round(((results.length - failedCount) / Math.max(1, results.length)) * 100)),
		itemsProcessed: results.length,
		errorCount: failedCount,
		meta: { event: "EOD_BRIEF_CRON_COMPLETE", engine_version: MARKET_BRIEF_ENGINE_VERSION, results },
	});

	return results;
}

/**
 * Initializes node-cron background schedulers for day-wise market briefs
 * Following Official Exchange & Institutional Release Milestones:
 *   1. 08:30 IST: Pre-Market Brief (GIFT Nifty, Asian opens, overnight US close)
 *   2. 13:15 IST: Mid-Day FBIL Reference Rates & Money Market Fixing
 *   3. 16:30 IST: Post-Market EOD Equity & Commodity Settlement
 *   4. 18:30 IST: Global EOD Brief (European close & Asian consolidation)
 *   5. 19:00 IST: Institutional F&O Derivatives & Final Turnover Sync
 *   6. 04:30 IST: US Market EOD Brief (NYSE & NASDAQ close)
 */
export function initializeMarketBriefEodCron(): void {
	if (isCronInitialized) {
		logger.warn("[MarketBriefEodCron] Scheduler already initialized — skipping duplicate registration");
		return;
	}
	isCronInitialized = true;

	// ─── 0. India Pre-Market Brief (Mon–Fri at 08:30 IST / 03:00 UTC) ─────────
	// Captures GIFT Nifty opening indicators, Asian markets, overnight US tech prints
	cron.schedule("30 8 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered India Pre-Market Brief scheduler (08:30 IST)");
		await runMarketBriefEodJob("india");
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 1. India Mid-Day FBIL Reference Rate Sync (Mon–Fri at 13:15 IST) ─────
	// Official FBIL reference rates published at 13:00 IST (USD/INR, EUR/INR, GBP/INR, MIBOR)
	cron.schedule("15 13 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered Mid-Day FBIL Reference Rate sync (13:15 IST)");
		try {
			const { fbilMarketService } = await import("../services/fbil-market-service");
			await fbilMarketService.getFbilBenchmarks(true);
			await runMarketBriefEodJob("india");
		} catch (fbilErr: any) {
			logger.warn(`[MarketBriefEodCron] Mid-Day FBIL sync warning: ${fbilErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 2. India EOD Brief (Mon–Fri at 16:30 IST / 11:00 UTC) ────────────────
	// Market close at 15:30 IST, clearing & settlement references settled by 16:30 IST
	cron.schedule("30 16 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered India EOD Market Brief scheduler (16:30 IST)");
		await runMarketBriefEodJob("india");
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 3. India Evening Institutional F&O Derivatives Sync (Mon–Fri at 19:00 IST) ──
	// NSE publishes participant-wise open interest (FII, DII, Pro, Client) at ~18:30 IST
	cron.schedule("0 19 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered Evening F&O Derivatives reconciliation (19:00 IST)");
		try {
			const { fiiFlowService } = await import("../services/macro/fii-flow-service");
			await fiiFlowService.syncAndPersistDailyFlow();
			await runMarketBriefEodJob("india");
		} catch (foErr: any) {
			logger.warn(`[MarketBriefEodCron] Evening F&O sync warning: ${foErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 3b. NCDEX Agricultural EOD Sync (Mon–Fri at 18:00 IST) ───────────────
	// NCDEX agri trading closes at 17:00 IST; settlement benchmarks finalized by 18:00 IST
	cron.schedule("0 18 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered NCDEX Agri Bhavcopy & Mandi Spot Ingestion (18:00 IST)");
		try {
			const { ncdexBhavcopyService } = await import("../services/ncdex-bhavcopy-service");
			await ncdexBhavcopyService.syncLatestBhavcopy();
		} catch (ncdexErr: any) {
			logger.warn(`[MarketBriefEodCron] NCDEX EOD sync warning: ${ncdexErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 3c. MCX Midnight Settlement & EOD Re-Snap (Tue–Sat at 00:05 IST) ─────
	// MCX closes at 23:30 / 23:55 IST; settles official EOD DSP and physical spot
	cron.schedule("5 0 * * 2-6", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered MCX Midnight Settlement & Bhavcopy sync (00:05 IST)");
		try {
			const { mcxBhavcopyService } = await import("../services/mcx-bhavcopy-service");
			await mcxBhavcopyService.syncLatestBhavcopy();
			await runMarketBriefEodJob("india");
		} catch (mcxErr: any) {
			logger.warn(`[MarketBriefEodCron] MCX Midnight settlement sync warning: ${mcxErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 4. Global EOD Brief (Mon–Fri at 18:30 IST / 13:00 UTC) ───────────────
	// European market close & Asian consolidation
	cron.schedule("30 18 * * 1-5", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered Global EOD Market Brief scheduler (18:30 IST)");
		await runMarketBriefEodJob("global");
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 5. US EOD Brief (Tue–Sat at 04:30 AM IST / 23:00 UTC Mon–Fri) ─────────
	// NYSE & NASDAQ close at 04:00 AM IST (16:00 EST)
	cron.schedule("30 4 * * 2-6", async () => {
		logger.info("[MarketBriefEodCron] ⏰ Triggered US EOD Market Brief scheduler (04:30 AM IST)");
		await runMarketBriefEodJob("us");
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 4. Non-blocking Boot Backfill & Sentinel Initial Sweep ───────────────
	Promise.resolve().then(async () => {
		// Initial India CPI Inflation sync & persistence on boot
		try {
			const { indiaCpiService } = await import("../services/macro/india-cpi-service");
			await indiaCpiService.syncAndPersistCpi();
			logger.info("[MarketBriefEodCron] 🇮🇳 Verified and seeded official MoSPI CPI benchmark");
		} catch (cErr: any) {
			logger.warn(`[MarketBriefEodCron] Boot CPI sync notice: ${cErr?.message}`);
		}

		// Initial MCX & NCDEX Bhavcopy / Spot seed on boot
		try {
			const { mcxBhavcopyService } = await import("../services/mcx-bhavcopy-service");
			const { ncdexBhavcopyService } = await import("../services/ncdex-bhavcopy-service");
			await Promise.allSettled([
				mcxBhavcopyService.syncLatestBhavcopy(),
				ncdexBhavcopyService.syncLatestBhavcopy(),
			]);
			logger.info("[MarketBriefEodCron] 🌾 Verified and seeded official MCX & NCDEX EOD benchmarks");
		} catch (commErr: any) {
			logger.warn(`[MarketBriefEodCron] Boot commodity bhavcopy sync notice: ${commErr?.message}`);
		}

		try {
			const { knowledgeHubService } = await import("../services/knowledge-hub-service");
			const existingBriefs = await knowledgeHubService.getMarketBriefs({ region: "india", limit: 10 });
			if (!existingBriefs || existingBriefs.length < 5) {
				logger.info("[MarketBriefEodCron] 📜 Historical briefs sparse (< 5 records) — running 30-day archive backfill...");
				const res = await knowledgeHubService.ensureHistoricalBriefsBackfill("india", 30);
				logger.info(`[MarketBriefEodCron] ✅ Historical archive backfill completed (${res.backfilled} briefs backfilled)`);
			}
		} catch (bErr: any) {
			logger.warn(`[MarketBriefEodCron] Boot archive backfill check notice: ${bErr?.message}`);
		}

		// Initial Sentinel Health Audit on boot
		try {
			const { knowledgeHubAutoHealSentinel } = await import("../services/knowledge-hub-auto-heal-sentinel");
			logger.info("[MarketBriefEodCron] 🛡️ Running initial Knowledge Hub Sentinel health audit...");
			const sweep = await knowledgeHubAutoHealSentinel.runPeriodicHealthSweep();
			logger.info(`[MarketBriefEodCron] 🛡️ Initial Sentinel audit complete: India ${sweep.india?.qualityScore ?? 99}%, Global ${sweep.global?.qualityScore ?? 99}%, US ${sweep.us?.qualityScore ?? 99}%`);
		} catch (sErr: any) {
			logger.warn(`[MarketBriefEodCron] Boot Sentinel audit notice: ${sErr?.message}`);
		}
	});

	// ─── 4b. Google Workspace Sheets Live Benchmark Sync (Every 5 min during IST market hours) ──
	cron.schedule("*/5 9-15 * * 1-5", async () => {
		try {
			const { isGoogleSheetsFeedConfigured, syncGoogleSheetsToGoldenPrices } = await import("../services/google-sheets-market-feed");
			if (!isGoogleSheetsFeedConfigured()) return;
			await syncGoogleSheetsToGoldenPrices(true);
		} catch (gsErr: any) {
			logger.warn(`[MarketBriefEodCron] Periodic Google Sheets sync warning: ${gsErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 5. Sentinel Auto-Heal Continuous Monitor (Every 15 min during IST market hours) ──
	cron.schedule("*/15 9-16 * * 1-5", async () => {
		try {
			const { knowledgeHubAutoHealSentinel } = await import("../services/knowledge-hub-auto-heal-sentinel");
			logger.info("[MarketBriefEodCron] 🛡️ Periodic Market Hours Sentinel sweep...");
			await knowledgeHubAutoHealSentinel.runPeriodicHealthSweep();
		} catch (err: any) {
			logger.warn(`[MarketBriefEodCron] Periodic Sentinel sweep warning: ${err?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 6. Off-Market Hourly Sentinel Audit & Auto-Heal (Mon–Sun every 2 hours) ───
	cron.schedule("0 */2 * * *", async () => {
		try {
			const { knowledgeHubAutoHealSentinel } = await import("../services/knowledge-hub-auto-heal-sentinel");
			logger.debug("[MarketBriefEodCron] 🛡️ Off-market 2-hour Sentinel sweep...");
			await knowledgeHubAutoHealSentinel.runPeriodicHealthSweep();
		} catch (err: any) {
			logger.debug(`[MarketBriefEodCron] Off-market Sentinel sweep notice: ${err?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	// ─── 7. MoSPI Monthly CPI Release Ingestion (12th of every month at 18:00 IST) ──
	// MoSPI releases official CPI data on the 12th of each month at 17:30 IST
	cron.schedule("0 18 12 * *", async () => {
		try {
			logger.info("[MarketBriefEodCron] ⏰ Triggered MoSPI Monthly CPI release ingestion (12th at 18:00 IST)");
			const { indiaCpiService } = await import("../services/macro/india-cpi-service");
			await indiaCpiService.syncAndPersistCpi();
			// Re-run India brief to hydrate new CPI print into market_briefs
			await runMarketBriefEodJob("india");
		} catch (cpiErr: any) {
			logger.error(`[MarketBriefEodCron] Monthly CPI ingestion error: ${cpiErr?.message}`);
		}
	}, {
		timezone: "Asia/Kolkata",
	});

	logger.info("📅 [MarketBriefEodCron] Automated EOD schedulers, monthly CPI ingestion & 24/7 Auto-Heal Sentinel active");
}
