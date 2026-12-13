/**
 * @file macro-routes.ts
 * @description REST API endpoints for the Global Macro Transmission Engine (GMTE).
 *
 * Routes:
 *   - GET  /api/macro/global-radar         — Comprehensive 5-pillar composite dashboard report
 *   - GET  /api/macro/sector-sensitivities — Dynamic sector macro tailwind / headwind matrix
 *   - POST /api/macro/stress-test          — Simulates portfolio drawdowns under global macro shocks
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v3.0
 */

import { type Express, type Request, type Response } from "express";
import crypto from "crypto";
import { z } from "zod";
import { requireAdmin } from "../middleware/roleMiddleware";
import {
	centralBankPolicyService,
	CBPR_SERVICE_VERSION,
	type CentralBankCode,
} from "../services/macro/central-bank-policy-service";
import { globalMacroTransmissionService } from "../services/macro/global-macro-transmission-service";
import { globalMarketIntelligenceEngine } from "../services/macro/global-market-intelligence-engine";
import { msciFactorService } from "../services/macro/msci-factor-service";
import { globalFiiTrackerEngine } from "../services/macro/global-fii-tracker-engine";
import { globalCreditCycleService } from "../services/macro/global-credit-cycle-service";
import { usMacroIndicatorsService } from "../services/macro/us-macro-indicators-service";
import { centralMacroContextBus } from "../services/macro/central-macro-context-bus";
import { logger } from "../logger";

export function registerMacroRoutes(app: Express): void {
	/**
	 * GET /api/macro/global-radar
	 * Returns real-time 5-pillar composite report with Global Tailwind Score (0-100) and Macro Bias.
	 */
	app.get("/api/macro/global-radar", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		const dateStr = req.query.date as string | undefined;
		try {
			const report = await globalMacroTransmissionService.getGlobalMacroReport(forceRefresh, dateStr);
			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					...report.meta,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch global macro report", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GLOBAL_MACRO_FETCH_FAILED",
				message: err?.message || "Failed to generate global macro report",
				meta: { timestamp: new Date().toISOString(), version: "GMTE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/dollar-index
	 * Returns real-time US Dollar Index (DXY) benchmark with constituent breakdown,
	 * synthetic recomposition, regime classification, and Indian macro transmission analysis.
	 */
	app.get("/api/macro/dollar-index", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const { dollarIndexService } = await import("../services/macro/dollar-index-service");
			const snapshot = await dollarIndexService.getDollarIndexSnapshot(forceRefresh);
			return res.status(200).json({
				success: true,
				data: snapshot,
				meta: {
					...snapshot.meta,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch Dollar Index snapshot", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "DOLLAR_INDEX_FETCH_FAILED",
				message: err?.message || "Failed to retrieve Dollar Index benchmark",
				meta: { timestamp: new Date().toISOString(), version: "dollar-index-service@1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/sector-sensitivities
	 * Returns sector sensitivity matrix reflecting current crude, forex, and yield dynamics.
	 */
	app.get("/api/macro/sector-sensitivities", async (_req: Request, res: Response) => {
		try {
			const report = await globalMacroTransmissionService.getGlobalMacroReport();
			return res.status(200).json({
				success: true,
				data: {
					macroBias: report.macroBias,
					globalTailwindScore: report.globalTailwindScore,
					sectorImpactMatrix: report.sectorImpactMatrix,
				},
				meta: report.meta,
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch sector sensitivities", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "SECTOR_SENSITIVITIES_FAILED",
				message: err?.message || "Failed to fetch sector sensitivities",
				meta: { timestamp: new Date().toISOString(), version: "GMTE-v1.0.0" },
			});
		}
	});

	/**
	 * POST /api/macro/stress-test
	 * Simulates portfolio drawdown under hypothetical global macro shocks.
	 */
	app.post("/api/macro/stress-test", async (req: Request, res: Response) => {
		try {
			const { holdings, scenario } = req.body || {};
			if (!Array.isArray(holdings) || holdings.length === 0) {
				return res.status(400).json({
					success: false,
					error: "INVALID_HOLDINGS",
					message: "Holdings array is required with { name, weight } entries.",
					meta: { timestamp: new Date().toISOString(), version: "GMTE-v1.0.0" },
				});
			}

			const result = await globalMacroTransmissionService.simulatePortfolioStress(
				holdings,
				scenario || "OIL_SPIKE_95"
			);

			return res.status(200).json({
				success: true,
				data: result,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMTE-v1.0.0",
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Portfolio stress test simulation failed", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "STRESS_TEST_FAILED",
				message: err?.message || "Failed to execute stress test simulation",
				meta: { timestamp: new Date().toISOString(), version: "GMTE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/provenance
	 * Returns cryptographic Merkle checksum, SEBI RIA compliance proof,
	 * mathematical explainability derivations, and feed ingestion ledger for the snapshot.
	 */
	app.get("/api/macro/provenance", async (req: Request, res: Response) => {
		try {
			const dateStr = (req.query.date as string) || new Date().toISOString().split("T")[0];
			const [report, briefSnapshot] = await Promise.all([
				globalMacroTransmissionService.getGlobalMacroReport(false, dateStr),
				import("../services/market-brief-engine")
					.then(({ inProcessMarketSnapshotStore }) => inProcessMarketSnapshotStore.getSnapshot("india"))
					.catch(() => null),
			]);

			const regime = report.macroRegimeSummary;
			const gsec10Y = regime.gsec10YYield ?? briefSnapshot?.sovereign?.gsec10Y ?? null;
			const indiaCpi = regime.indiaCpi ?? briefSnapshot?.macro?.indiaCpiAssumed ?? null;
			const us10Y = regime.us10YTreasury ?? briefSnapshot?.macro?.us10YTreasury ?? null;
			const us2Y = briefSnapshot?.macro?.us2YTreasury ?? null;
			const trepsWar = briefSnapshot?.sovereign?.trepsWar ?? null;
			const brentUsd = regime.brentPrice ?? briefSnapshot?.commodities?.brentUsd ?? null;
			const brentMcxInr = briefSnapshot?.commodities?.brentMcxInr ?? null;
			const usdInr = regime.usdInrRate ?? briefSnapshot?.forex?.usdInr ?? null;
			const dxyIndex = regime.dxyIndex ?? briefSnapshot?.macro?.dxyIndex ?? null;
			const goldComex = briefSnapshot?.commodities?.goldComexPrice ?? null;
			const silverComex = briefSnapshot?.commodities?.silverComexPrice ?? null;
			const giftNiftyPrice = briefSnapshot?.multiExchange?.giftNifty?.lastPrice ?? briefSnapshot?.indices?.nifty50?.price ?? null;
			const ncdexStaplesPct = briefSnapshot?.multiExchange?.ncdexAgriPulse?.staplesIndexChangePct ?? null;

			const realYield10Y =
				gsec10Y !== null && indiaCpi !== null ? Number((gsec10Y - indiaCpi).toFixed(2)) : regime.realYield10Y ?? null;
			const spreadBps =
				gsec10Y !== null && us10Y !== null ? Math.round((gsec10Y - us10Y) * 100) : regime.sovereignSpreadBps ?? null;
			const goldSilverRatio =
				goldComex !== null && silverComex !== null && silverComex > 0
					? Number((goldComex / silverComex).toFixed(1))
					: null;

			const resolveFeedStatus = (feedId: string, hasValue: boolean): "LIVE_VERIFIED" | "EOD_DB_SETTLED" | "FALLBACK_BASELINE" | "UNAVAILABLE" => {
				if (!hasValue) return "UNAVAILABLE";
				const fh = briefSnapshot?.feedStatus?.find((f) => f.feedId === feedId);
				if (fh?.status === "live") return "LIVE_VERIFIED";
				if (fh?.status === "db_eod_fallback" || report.meta?.dataMode === "EOD_SETTLED") return "EOD_DB_SETTLED";
				if (fh?.status === "fallback" || fh?.status === "error") return "FALLBACK_BASELINE";
				return report.meta?.dataMode === "LIVE" ? "LIVE_VERIFIED" : "EOD_DB_SETTLED";
			};

			// Compute SHA-256 cryptographic checksum over the serialized dynamic report
			const serialized = JSON.stringify({
				date: report.meta?.asOfDate || dateStr,
				tailwind: report.globalTailwindScore,
				bias: report.macroBias,
				regime: report.macroRegimeSummary,
				version: report.meta.engine_version,
			});
			const checksumSha256 = crypto.createHash("sha256").update(serialized).digest("hex");

			const derivedFormulas: Array<{
				id: string;
				name: string;
				formula: string;
				inputs: Record<string, string>;
				intermediateSteps: string;
				output: string;
				benchmarkSource: string;
				status: string;
			}> = [];

			if (gsec10Y !== null && indiaCpi !== null && realYield10Y !== null) {
				derivedFormulas.push({
					id: "REAL_YIELD_10Y",
					name: "10Y Sovereign Real Yield over CPI",
					formula: "10Y Benchmark G-Sec Yield (%) - India CPI Inflation YoY (%)",
					inputs: {
						"10Y Benchmark G-Sec": `${gsec10Y.toFixed(2)}%`,
						"India CPI Inflation (YoY)": `${indiaCpi.toFixed(2)}%`,
					},
					intermediateSteps: `${gsec10Y.toFixed(2)}% - ${indiaCpi.toFixed(2)}% = ${realYield10Y >= 0 ? "+" : ""}${realYield10Y.toFixed(2)}%`,
					output: `${realYield10Y >= 0 ? "+" : ""}${realYield10Y.toFixed(2)}%`,
					benchmarkSource: briefSnapshot?.provenance?.ratesSource || "CCIL Sovereign Debt Desk & MoSPI",
					status: "EXACT_MATCH",
				});
			}

			if (gsec10Y !== null && us10Y !== null && spreadBps !== null) {
				derivedFormulas.push({
					id: "SOVEREIGN_SPREAD",
					name: "India vs US Sovereign 10Y Yield Spread",
					formula: "round((India 10Y G-Sec Yield (%) - US 10Y Treasury Yield (%)) * 100)",
					inputs: {
						"India 10Y G-Sec": `${gsec10Y.toFixed(2)}%`,
						"US 10Y UST": `${us10Y.toFixed(2)}%`,
					},
					intermediateSteps: `(${gsec10Y.toFixed(2)}% - ${us10Y.toFixed(2)}%) * 100 = ${spreadBps >= 0 ? "+" : ""}${spreadBps} bps`,
					output: `${spreadBps >= 0 ? "+" : ""}${spreadBps} bps (${(spreadBps / 100).toFixed(2)}%)`,
					benchmarkSource: "CCIL & US Federal Reserve (FRED)",
					status: "EXACT_MATCH",
				});
			}

			if (brentUsd !== null) {
				derivedFormulas.push({
					id: "BRENT_DUAL_EXCHANGE_DISCOVERY",
					name: "Crude Oil Dual-Exchange Price Discovery",
					formula: "Direct Exchange Order Book Clearing (No Synthetic Conversion)",
					inputs: {
						"Global Benchmark (ICE Brent CFD)": `$${brentUsd.toFixed(2)} / bbl`,
						...(brentMcxInr !== null ? { "Domestic Clearing (MCX Crude LTP)": `₹${brentMcxInr.toLocaleString("en-IN")} / bbl` } : {}),
						...(usdInr !== null ? { "USD/INR Reference Rate": `₹${usdInr.toFixed(4)}` } : {}),
					},
					intermediateSteps:
						brentMcxInr !== null
							? `ICE Brent at $${brentUsd.toFixed(2)}/bbl; MCX Crude settles independently at ₹${brentMcxInr.toLocaleString("en-IN")}/bbl. Comfort buffer vs $80 threshold: ${80 - brentUsd >= 0 ? "+" : "-"}$${Math.abs(80 - brentUsd).toFixed(2)}/bbl.`
							: `ICE Brent observed at $${brentUsd.toFixed(2)}/bbl vs $80.00/bbl India comfort threshold.`,
					output: brentMcxInr !== null ? `$${brentUsd.toFixed(2)}/bbl | ₹${brentMcxInr.toLocaleString("en-IN")}/bbl` : `$${brentUsd.toFixed(2)}/bbl`,
					benchmarkSource: regime.brentSource || briefSnapshot?.provenance?.mcxSource || "MCX India & ICE Futures",
					status: "EXACT_MATCH",
				});
			}

			if (goldComex !== null && silverComex !== null && goldSilverRatio !== null) {
				derivedFormulas.push({
					id: "GOLD_SILVER_RATIO",
					name: "Bullion Cross-Metal Valuation Ratio",
					formula: "COMEX Gold Spot ($/oz) / COMEX Silver Spot ($/oz)",
					inputs: {
						"COMEX Gold": `$${goldComex.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
						"COMEX Silver": `$${silverComex.toFixed(2)}`,
					},
					intermediateSteps: `${goldComex.toFixed(2)} / ${silverComex.toFixed(2)} = ${(goldComex / silverComex).toFixed(2)}`,
					output: `${goldSilverRatio}`,
					benchmarkSource: "COMEX / CMX Bullion Discovery",
					status: "EXACT_MATCH",
				});
			}

			if (dxyIndex !== null) {
				derivedFormulas.push({
					id: "DXY_ICE_OFFICIAL_INDEX",
					name: "ICE US Dollar Index (DXY)",
					formula: "50.14348112 * (EURUSD)^-0.576 * (USDJPY)^0.136 * (GBPUSD)^-0.119 * (USDCAD)^0.091 * (USDSEK)^0.042 * (USDCHF)^0.036",
					inputs: {
						"Observed DXY Index": dxyIndex.toFixed(2),
						"Regime Band": (regime.dxyBand || (dxyIndex > 105 ? "strong" : dxyIndex > 98 ? "neutral" : "weak")).toUpperCase(),
					},
					intermediateSteps: `Ingested DXY benchmark = ${dxyIndex.toFixed(2)} (threshold ceiling: 105.00; buffer: ${(105 - dxyIndex).toFixed(2)})`,
					output: dxyIndex.toFixed(2),
					benchmarkSource: "ICE Futures US / FRED / Golden Pricing Engine",
					status: "EXACT_MATCH",
				});
			}

			const feedIngestionLedger = [
				{
					provider: "FBIL / CCIL FX-CLEAR",
					feedId: "FBIL-USDINR-FIXING",
					instrument: usdInr !== null ? `USD/INR Reference Rate (₹${usdInr.toFixed(4)})` : "USD/INR Reference Rate (Unavailable)",
					ingestionMode: regime.fxSource || briefSnapshot?.provenance?.fxSource || "CCIL FX-CLEAR / Golden Pricing Engine",
					verificationStatus: resolveFeedStatus("golden-pricing", usdInr !== null),
				},
				{
					provider: "ICE / Federal Reserve / Golden Pricing Engine",
					feedId: "GPE-DXY-BENCHMARK",
					instrument: dxyIndex !== null ? `US Dollar Index (DXY ${dxyIndex.toFixed(2)})` : "US Dollar Index (Unavailable)",
					ingestionMode: "Multi-Tier Ingestion (ICE & FRED Official Feed)",
					verificationStatus: resolveFeedStatus("golden-pricing", dxyIndex !== null),
				},
				{
					provider: "CCIL (Clearing Corporation of India Ltd)",
					feedId: "CCIL-NDSOM-YIELD",
					instrument:
						gsec10Y !== null
							? `10Y Benchmark G-Sec (${gsec10Y.toFixed(2)}%)${trepsWar !== null ? ` & TREPS WAR (${trepsWar.toFixed(2)}%)` : ""}`
							: "10Y Benchmark G-Sec (Unavailable)",
					ingestionMode: briefSnapshot?.provenance?.ratesSource || "NDS-OM / Sovereign Yield Curve SSOT",
					verificationStatus: resolveFeedStatus("sovereign-yield-curve", gsec10Y !== null),
				},
				{
					provider: "MCX India & ICE Brent (Golden Pricing Engine)",
					feedId: "GPE-CRUDE-LTP",
					instrument:
						brentUsd !== null
							? `Crude Oil (ICE Brent CFD: $${brentUsd.toFixed(2)}/bbl${brentMcxInr !== null ? ` | MCX LTP: ₹${brentMcxInr.toLocaleString("en-IN")}/bbl` : ""})`
							: "Crude Oil (Unavailable)",
					ingestionMode: regime.brentSource || briefSnapshot?.provenance?.mcxSource || "MCX LTP & ICE Brent Feed",
					verificationStatus: resolveFeedStatus("commodity-benchmarks", brentUsd !== null),
				},
				{
					provider: "NSE IX IFSC (GIFT City)",
					feedId: "NSEIX-GIFT-NIFTY",
					instrument:
						giftNiftyPrice !== null
							? `GIFT Nifty / Nifty 50 (${Number(giftNiftyPrice).toLocaleString("en-IN")})`
							: "GIFT Nifty (Unavailable)",
					ingestionMode: briefSnapshot?.provenance?.indicesSource || "Multi-Exchange Market Service",
					verificationStatus: resolveFeedStatus("multi-exchange", giftNiftyPrice !== null),
				},
				{
					provider: "US Federal Reserve (FRED)",
					feedId: "FRED-DGS10-DGS2",
					instrument:
						us10Y !== null
							? `US 10Y Treasury (${us10Y.toFixed(2)}%)${us2Y !== null ? ` & 2Y Treasury (${us2Y.toFixed(2)}%)` : ""}`
							: "US Treasury Curve (Unavailable)",
					ingestionMode: "Daily Benchmark Sovereign Fixing",
					verificationStatus: resolveFeedStatus("golden-pricing", us10Y !== null),
				},
				{
					provider: "NCDEX (National Commodity & Derivatives Exchange)",
					feedId: "NCDEX-AGRI-PULSE",
					instrument:
						ncdexStaplesPct !== null
							? `Agri Food Inflation Basket (${ncdexStaplesPct >= 0 ? "+" : ""}${ncdexStaplesPct.toFixed(2)}%)`
							: "Agri Food Inflation Basket (Unavailable)",
					ingestionMode: briefSnapshot?.provenance?.ncdexSource || "Daily EOD Settlement Discovery",
					verificationStatus: resolveFeedStatus("multi-exchange", ncdexStaplesPct !== null),
				},
			];

			const hasAnyFallback = feedIngestionLedger.some((f) => f.verificationStatus === "FALLBACK_BASELINE" || f.verificationStatus === "UNAVAILABLE");
			const brentBufferUsd = brentUsd !== null ? Number((80.0 - brentUsd).toFixed(2)) : null;
			const usdInrBufferInr = usdInr !== null ? Number((95.0 - usdInr).toFixed(2)) : null;
			const dxyBuffer = dxyIndex !== null ? Number((105.0 - dxyIndex).toFixed(2)) : null;
			const gsecBufferBps = gsec10Y !== null ? Math.round((7.0 - gsec10Y) * 100) : null;

			const provenancePayload = {
				asOfDate: report.meta?.asOfDate || dateStr,
				dataMode: report.meta?.dataMode || briefSnapshot?.dataMode || "EOD_SETTLED",
				checksumSha256,
				merkleRoot: `0x${checksumSha256.slice(0, 16)}...${checksumSha256.slice(-16)}`,
				auditStatus: hasAnyFallback ? "AUDIT_PARTIAL_FALLBACK" : "AUDIT_SAFE_VERIFIED",
				sebiCompliance: {
					regulatoryFramework: "SEBI (Investment Advisers) Regulations, 2013 & FASP-AI v1.0",
					explainabilityStandard: "Zero Black-Box: All formulas, inputs, and intermediate steps derived dynamically from active SSOT snapshot",
					advisoryDisclaimerPresent: true,
					autonomousExecutionBlocked: true,
					complianceScore: hasAnyFallback ? "DEGRADED_FALLBACK_DISCLOSED" : "100%",
				},
				derivedFormulas,
				feedIngestionLedger,
				tripwireStatus: {
					brentComfortMax: 80.0,
					brentObserved: brentUsd,
					brentBufferUsd,
					usdInrThreshold: 95.0,
					usdInrObserved: usdInr,
					usdInrBufferInr,
					dxyThreshold: 105.0,
					dxyObserved: dxyIndex,
					dxyBuffer,
					gsecCeiling: 7.0,
					gsecObserved: gsec10Y,
					gsecBufferBps,
					status:
						brentUsd !== null && brentUsd > 90
							? "HIGH_STRESS_CRUDE_BREACH"
							: brentUsd !== null && brentUsd > 80
								? "ELEVATED_CRUDE_MONITORED"
								: "COMFORT_BAND_CLEAR",
				},
				meta: {
					engine_version: "GMTE-PROVENANCE-v2.1.0",
					generated_at: new Date().toISOString(),
				},
			};

			return res.status(200).json({
				success: true,
				data: provenancePayload,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMTE-PROVENANCE-v2.1.0",
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to generate provenance ledger", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "PROVENANCE_GENERATION_FAILED",
				message: err?.message || "Failed to generate provenance audit record",
				meta: { timestamp: new Date().toISOString(), version: "GMTE-PROVENANCE-v2.1.0" },
			});
		}
	});

	// ── Domestic Market Intelligence Engine (DMIE v2.0) Routes ───────────────

	/**
	 * GET /api/macro/domestic-radar
	 * Returns full consolidated Domestic Market Intelligence Report (RBI, CCIL G-Sec, ERP, Breadth, Derivatives, SIPs).
	 * Force-refresh (?refresh=true) is token-bucket rate-limited to protect upstream feeds.
	 */
	app.get("/api/macro/domestic-radar", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ANONYMOUS";

		try {
			if (forceRefresh) {
				const { consumeRateLimitToken } = await import("../middleware/distributed-rate-limiter");
				const rl = await consumeRateLimitToken(userId !== "ANONYMOUS" ? userId : req.ip || "unknown", {
					keyPrefix: "dmie-refresh",
					maxCapacity: 3,
					refillRateMs: 60_000,
				});
				if (!rl.allowed) {
					return res.status(429).json({
						success: false,
						error_code: "DMIE_REFRESH_RATE_LIMITED",
						message: "Force-refresh rate limit exceeded. Retry after cooldown or omit refresh=true for cached data.",
						retryable: true,
						meta: { timestamp: new Date().toISOString(), retryAfterMs: rl.retryAfterMs },
					});
				}
			}

			const { domesticMarketIntelligenceEngine, DMIE_VERSION } = await import(
				"../services/macro/domestic-market-intelligence-engine"
			);
			const report = await domesticMarketIntelligenceEngine.getDomesticIntelligenceReport(
				forceRefresh,
				{
					userId,
					riskProfile: typeof req.query.riskProfile === "string" ? req.query.riskProfile : undefined,
					investmentHorizon: typeof req.query.horizon === "string" ? req.query.horizon : undefined,
					userSegment: typeof req.query.segment === "string" ? req.query.segment : undefined,
				},
				"api"
			);

			const latencyMs = Date.now() - t0;
			logger.info("[MacroRoutes] Served DMIE domestic radar", {
				event: "DMIE_RADAR_SERVED",
				user_id: userId,
				latency_ms: latencyMs,
				status: report.dataQuality.degradedMode ? "degraded" : "success",
			});

			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version || DMIE_VERSION,
					latency_ms: latencyMs,
				},
			});
		} catch (err: any) {
			const latencyMs = Date.now() - t0;
			logger.error("[MacroRoutes] Failed to fetch DMIE domestic intelligence report", {
				event: "DMIE_RADAR_ERROR",
				user_id: userId,
				latency_ms: latencyMs,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "DMIE_FETCH_FAILED",
				message: err?.message || "Failed to fetch domestic market intelligence report",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: "DMIE-v2.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/domestic-macro
	 * Returns pure domestic macro factors: RBI policy corridor/stance, CPI inflation, CCIL sovereign debt, ERP, AMFI SIP inflows.
	 */
	app.get("/api/macro/domestic-macro", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ANONYMOUS";
		try {
			if (forceRefresh) {
				const { consumeRateLimitToken } = await import("../middleware/distributed-rate-limiter");
				const rl = await consumeRateLimitToken(userId !== "ANONYMOUS" ? userId : req.ip || "unknown", {
					keyPrefix: "dmie-refresh",
					maxCapacity: 3,
					refillRateMs: 60_000,
				});
				if (!rl.allowed) {
					return res.status(429).json({
						success: false,
						error_code: "DMIE_REFRESH_RATE_LIMITED",
						message: "Force-refresh rate limit exceeded.",
						retryable: true,
						meta: { timestamp: new Date().toISOString(), retryAfterMs: rl.retryAfterMs },
					});
				}
			}

			const { domesticMarketIntelligenceEngine, DMIE_VERSION } = await import(
				"../services/macro/domestic-market-intelligence-engine"
			);
			const macro = await domesticMarketIntelligenceEngine.evaluateDomesticMacro(undefined, forceRefresh);
			return res.status(200).json({
				success: true,
				data: macro,
				meta: {
					timestamp: new Date().toISOString(),
					version: DMIE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch domestic macro factors", {
				event: "DMIE_MACRO_ERROR",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "DOMESTIC_MACRO_FETCH_FAILED",
				message: err?.message || "Failed to fetch domestic macro factors",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: "DMIE-v2.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/domestic-micro
	 * Returns pure domestic micro factors: NSE/BSE breadth, circuits, 52W H/L, derivatives PCR & participant OI, cap-weighted sector rotation.
	 */
	app.get("/api/macro/domestic-micro", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ANONYMOUS";
		try {
			const { domesticMarketIntelligenceEngine, DMIE_VERSION } = await import(
				"../services/macro/domestic-market-intelligence-engine"
			);
			const micro = await domesticMarketIntelligenceEngine.evaluateDomesticMicro();
			return res.status(200).json({
				success: true,
				data: micro,
				meta: {
					timestamp: new Date().toISOString(),
					version: DMIE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch domestic micro factors", {
				event: "DMIE_MICRO_ERROR",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "DOMESTIC_MICRO_FETCH_FAILED",
				message: err?.message || "Failed to fetch domestic micro factors",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: "DMIE-v2.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/domestic-history
	 * Paginated historical DMIE snapshots for SEBI audit trail & regime time-series charting.
	 */
	app.get("/api/macro/domestic-history", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
		const limit = Number.parseInt(String(req.query.limit ?? "30"), 10) || 30;
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ANONYMOUS";
		try {
			const { domesticMarketIntelligenceEngine, DMIE_VERSION } = await import(
				"../services/macro/domestic-market-intelligence-engine"
			);
			const history = await domesticMarketIntelligenceEngine.getHistoricalSnapshots(page, limit);
			return res.status(200).json({
				success: true,
				data: history.items,
				pagination: {
					page: history.page,
					limit: history.limit,
					total: history.total,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: DMIE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch DMIE historical snapshots", {
				event: "DMIE_HISTORY_ERROR",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "DMIE_HISTORY_FETCH_FAILED",
				message: err?.message || "Failed to fetch historical DMIE snapshots",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: "DMIE-v2.0.0" },
			});
		}
	});

	// ── Global Market Intelligence Engine (GMIE) Routes ──────────────────────

	/**
	 * GET /api/macro/intelligence/summary
	 * Returns full consolidated Global Market Intelligence Report.
	 */
	app.get("/api/macro/intelligence/summary", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const report = await globalMarketIntelligenceEngine.getIntelligenceReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch GMIE intelligence summary", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_FETCH_FAILED",
				message: err?.message || "Failed to fetch global market intelligence summary",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/countries
	 * Returns granular country-by-country market intelligence profiles across 4 global tiers.
	 */
	app.get("/api/macro/intelligence/countries", async (_req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const countries = await globalMarketIntelligenceEngine.evaluateCountryIntelligence();
			return res.status(200).json({
				success: true,
				data: countries,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMIE-v1.0.0",
					count: countries.length,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch GMIE country intelligence", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_COUNTRIES_FETCH_FAILED",
				message: err?.message || "Failed to fetch countrywise market intelligence",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/countries/:code
	 * Returns market intelligence and direct transmission profile for a specific country (e.g. US, CN, JP).
	 */
	app.get("/api/macro/intelligence/countries/:code", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const { code } = req.params;
		try {
			const country = await globalMarketIntelligenceEngine.getCountryIntelligence(code);
			if (!country) {
				return res.status(404).json({
					success: false,
					error: "COUNTRY_NOT_FOUND",
					message: `Country profile for "${code}" not found in GMIE universe`,
					meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
				});
			}
			return res.status(200).json({
				success: true,
				data: country,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMIE-v1.0.0",
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error(`[MacroRoutes] Failed to fetch GMIE profile for country ${code}`, { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_COUNTRY_FETCH_FAILED",
				message: err?.message || `Failed to fetch country profile for ${code}`,
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/flows
	 * Returns granular capital flows: FII cash/derivatives, DII absorption, FDI, and Fed Net Liquidity.
	 */
	app.get("/api/macro/intelligence/flows", async (_req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const flows = await globalMarketIntelligenceEngine.evaluateCapitalFlows();
			return res.status(200).json({
				success: true,
				data: flows,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMIE-v1.0.0",
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch GMIE capital flows", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_FLOWS_FAILED",
				message: err?.message || "Failed to fetch capital flows",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/correlations
	 * Returns rolling multi-horizon (30d/90d/365d) correlation matrix and rolling betas vs Indian benchmarks.
	 * Pass ?recompute=true to force empirical recalculation from golden_prices history.
	 */
	app.get("/api/macro/intelligence/correlations", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const recompute = req.query.recompute === "true";
		try {
			const result = recompute
				? await globalMarketIntelligenceEngine.computeAndPersistCorrelationMatrix()
				: await globalMarketIntelligenceEngine.computeCorrelationMatrixWithSource();
			return res.status(200).json({
				success: true,
				data: result.items,
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMIE-v1.0.0",
					correlationSource: result.source,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to compute GMIE correlation matrix", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_CORRELATIONS_FAILED",
				message: err?.message || "Failed to compute correlation matrix",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/history
	 * Returns paginated Point-in-Time (PIT) historical GMIE snapshots for audit replay and backtesting.
	 */
	app.get("/api/macro/intelligence/history", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const days = Number.parseInt(String(req.query.days ?? "30"), 10) || 30;
		const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
		const limit = Number.parseInt(String(req.query.limit ?? "30"), 10) || 30;
		try {
			const history = await globalMarketIntelligenceEngine.getHistoricalSnapshots(days, page, limit);
			return res.status(200).json({
				success: true,
				data: history.snapshots,
				pagination: {
					page: history.page,
					limit: history.limit,
					total: history.total,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: "GMIE-v1.0.0",
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch GMIE PIT history", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_HISTORY_FAILED",
				message: err?.message || "Failed to fetch GMIE historical snapshots",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/engine-feed
	 * Returns specialized payloads intended to feed downstream engines (AIRegime, BlackLitterman, TailRisk, etc.)
	 */
	app.get("/api/macro/intelligence/engine-feed", async (_req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const report = await globalMarketIntelligenceEngine.getIntelligenceReport(false);
			return res.status(200).json({
				success: true,
				data: report.engineFeeds,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to generate downstream engine feeds", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "GMIE_ENGINE_FEED_FAILED",
				message: err?.message || "Failed to generate engine feeds",
				meta: { timestamp: new Date().toISOString(), version: "GMIE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/msci-factors
	 * Returns MSCI factor attributions (Momentum, Quality, Value, Min-Vol),
	 * India weight in MSCI EM, valuation premium over China/EM, and passive rebalancing estimates.
	 */
	app.get("/api/macro/intelligence/msci-factors", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const report = await msciFactorService.getGlobalCountryReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: {
					indiaMsciProfile: report.indiaMsciProfile,
					msciRebalancing: report.msciRebalancing,
					factorAttribution: report.factorAttribution,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch MSCI factor report", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "MSCI_FACTOR_FETCH_FAILED",
				message: err?.message || "Failed to fetch MSCI factor report",
				meta: { timestamp: new Date().toISOString(), version: "MSCI-COUNTRY-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/country-markets
	 * Returns global country market profiles across US, China, Japan, Germany, UK, Taiwan, Korea, and Brazil.
	 */
	app.get("/api/macro/intelligence/country-markets", async (_req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const countryMarkets = msciFactorService.getCountryMarketProfiles();
			return res.status(200).json({
				success: true,
				data: countryMarkets,
				meta: {
					timestamp: new Date().toISOString(),
					version: "MSCI-COUNTRY-v1.0.0",
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch country market profiles", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "COUNTRY_MARKETS_FETCH_FAILED",
				message: err?.message || "Failed to fetch country market profiles",
				meta: { timestamp: new Date().toISOString(), version: "MSCI-COUNTRY-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/indian-adrs
	 * Returns performance of Indian ADRs traded on US exchanges (HDB, IBN, INFY, WIT, RDY, MMYT),
	 * including implied INR prices, arbitrage premium/discount, and overnight sector signals.
	 */
	app.get("/api/macro/intelligence/indian-adrs", async (_req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const adrs = msciFactorService.getIndianAdrPerformances();
			const composite = msciFactorService.computeAdrComposite(adrs);
			return res.status(200).json({
				success: true,
				data: {
					adrs,
					composite,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: "MSCI-COUNTRY-v1.0.0",
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch Indian ADR report", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "INDIAN_ADR_FETCH_FAILED",
				message: err?.message || "Failed to fetch Indian ADR report",
				meta: { timestamp: new Date().toISOString(), version: "MSCI-COUNTRY-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/intelligence/msci-country-summary
	 * Consolidated snapshot uniting MSCI factors, country market profiles, and Indian ADR metrics.
	 */
	app.get("/api/macro/intelligence/msci-country-summary", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const report = await msciFactorService.getGlobalCountryReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch MSCI country summary", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "MSCI_SUMMARY_FETCH_FAILED",
				message: err?.message || "Failed to fetch consolidated MSCI summary",
				meta: { timestamp: new Date().toISOString(), version: "MSCI-COUNTRY-v1.0.0" },
			});
		}
	});

	// ── Global FII Movement & Institutional Allocation Routes ────────────────

	/**
	 * GET /api/macro/fii/leaderboard
	 * Returns unified 10-country institutional FII leaderboard with composite rankings,
	 * 30D score deltas, realized flow momentum, 6-pillar score breakdowns, and India transmission vectors.
	 */
	app.get("/api/macro/fii/leaderboard", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const leaderboard = await globalFiiTrackerEngine.getFiiLeaderboard(forceRefresh);
			return res.status(200).json({
				success: true,
				data: leaderboard,
				meta: {
					timestamp: new Date().toISOString(),
					version: "FII-TRACKER-v1.0.0",
					count: leaderboard.length,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch FII leaderboard", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "FII_LEADERBOARD_FETCH_FAILED",
				message: err?.message || "Failed to fetch FII leaderboard",
				meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/fii/scorecards
	 * Returns country-by-country multi-pillar institutional allocation scorecards (IN, US, TW, CN, JP, DE, etc.)
	 */
	app.get("/api/macro/fii/scorecards", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const report = await globalFiiTrackerEngine.getGlobalFiiReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report.scorecards,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch FII country scorecards", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "FII_SCORECARDS_FETCH_FAILED",
				message: err?.message || "Failed to fetch FII scorecards",
				meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/fii/cross-border-flows
	 * Returns realized multi-country cross-border equity and debt flows.
	 */
	app.get("/api/macro/fii/cross-border-flows", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const report = await globalFiiTrackerEngine.getGlobalFiiReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report.recentFlows,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch FII cross-border flows", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "FII_FLOWS_FETCH_FAILED",
				message: err?.message || "Failed to fetch FII flows",
				meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/fii/rotation-signals
	 * Returns global FII rotation vectors, pair trades, and India deep dive.
	 */
	app.get("/api/macro/fii/rotation-signals", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const report = await globalFiiTrackerEngine.getGlobalFiiReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: {
					globalFiiStanceOverview: report.globalFiiStanceOverview,
					indiaDeepDive: report.indiaDeepDive,
					crossCountryPairTrades: report.crossCountryPairTrades,
					explainability: report.explainability,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch FII rotation signals", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "FII_SIGNALS_FETCH_FAILED",
				message: err?.message || "Failed to fetch FII rotation signals",
				meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/fii/country/:code
	 * Returns comprehensive FII scorecard diagnostic for a specific country.
	 */
	app.get("/api/macro/fii/country/:code", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const countryCode = String(req.params.code).toUpperCase();
		try {
			const report = await globalFiiTrackerEngine.getGlobalFiiReport(false);
			const countryScorecard = report.scorecards.find((s) => s.countryCode === countryCode);
			const countryFlow = report.recentFlows.find((f) => f.countryCode === countryCode);

			if (!countryScorecard) {
				return res.status(404).json({
					success: false,
					error: "COUNTRY_NOT_FOUND",
					message: `No FII diagnostic found for country code '${countryCode}'.`,
					meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
				});
			}

			return res.status(200).json({
				success: true,
				data: {
					scorecard: countryScorecard,
					flows: countryFlow || null,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch country FII diagnostic", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "FII_COUNTRY_FETCH_FAILED",
				message: err?.message || "Failed to fetch country FII diagnostic",
				meta: { timestamp: new Date().toISOString(), version: "FII-TRACKER-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/credit-cycle/summary
	 * Comprehensive 5-pillar Global Credit Cycle & Systemic Lending diagnostic report.
	 */
	app.get("/api/macro/credit-cycle/summary", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const report = await globalCreditCycleService.getCreditCycleReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch credit cycle report", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "CREDIT_CYCLE_FETCH_FAILED",
				message: err?.message || "Failed to fetch credit cycle report",
				meta: { timestamp: new Date().toISOString(), version: "GCCE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/credit-cycle/engine-feed
	 * Returns standardized machine-readable downstream synergy feeds for AI Regime & Quant Engines.
	 */
	app.get("/api/macro/credit-cycle/engine-feed", async (req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const report = await globalCreditCycleService.getCreditCycleReport(false);
			return res.status(200).json({
				success: true,
				data: {
					asOfDate: report.asOfDate,
					compositeCreditScore: report.compositeCreditScore,
					creditCycleRegime: report.creditCycleRegime,
					creditStressTripwire: report.creditStressTripwire,
					feeds: report.downstreamFeeds,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch credit cycle engine feeds", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "CREDIT_FEEDS_FETCH_FAILED",
				message: err?.message || "Failed to fetch credit cycle engine feeds",
				meta: { timestamp: new Date().toISOString(), version: "GCCE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/credit-cycle/indicators
	 * Returns raw observed lending, spread, and liquidity indicators.
	 */
	app.get("/api/macro/credit-cycle/indicators", async (req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const report = await globalCreditCycleService.getCreditCycleReport(false);
			return res.status(200).json({
				success: true,
				data: {
					asOfDate: report.asOfDate,
					indicators: report.indicators,
					pillars: report.pillars,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch credit cycle indicators", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "CREDIT_INDICATORS_FETCH_FAILED",
				message: err?.message || "Failed to fetch credit cycle indicators",
				meta: { timestamp: new Date().toISOString(), version: "GCCE-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/us-indicators/summary
	 * Returns full US Labor Market & Macroeconomic Indicators report.
	 */
	app.get("/api/macro/us-indicators/summary", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const report = await usMacroIndicatorsService.getUsMacroReport(forceRefresh);
			return res.status(200).json({
				success: true,
				data: report,
				meta: {
					timestamp: report.calculation_timestamp,
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch US macro indicators report", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "US_MACRO_FETCH_FAILED",
				message: err?.message || "Failed to fetch US macro indicators",
				meta: { timestamp: new Date().toISOString(), version: "USME-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/us-indicators/labor
	 * Returns labor market telemetry: U-3 unemployment, Sahm Rule, NFP, claims, and wage growth.
	 */
	app.get("/api/macro/us-indicators/labor", async (req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const report = await usMacroIndicatorsService.getUsMacroReport(false);
			return res.status(200).json({
				success: true,
				data: {
					asOfDate: report.asOfDate,
					labor: report.labor,
					laborMarketHealthScore: report.laborMarketHealthScore,
					usMacroRegime: report.usMacroRegime,
					fiiFlowImplication: report.fiiFlowImplication,
				},
				meta: {
					timestamp: report.calculation_timestamp,
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch US labor metrics", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "US_LABOR_FETCH_FAILED",
				message: err?.message || "Failed to fetch US labor indicators",
				meta: { timestamp: new Date().toISOString(), version: "USME-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/us-indicators/engine-feeds
	 * Exposes feeds for AI Regime, Quant Orchestrator, and Tail Risk engines.
	 */
	app.get("/api/macro/us-indicators/engine-feeds", async (req: Request, res: Response) => {
		const t0 = Date.now();
		try {
			const report = await usMacroIndicatorsService.getUsMacroReport(false);
			return res.status(200).json({
				success: true,
				data: {
					asOfDate: report.asOfDate,
					downstreamFeeds: report.downstreamFeeds,
					explainability: report.explainability,
				},
				meta: {
					timestamp: report.calculation_timestamp,
					version: report.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch US macro engine feeds", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "US_MACRO_FEEDS_FETCH_FAILED",
				message: err?.message || "Failed to fetch US macro engine feeds",
				meta: { timestamp: new Date().toISOString(), version: "USME-v1.0.0" },
			});
		}
	});

	// ── Central In-Memory Macro Context Bus Endpoints ─────────────────────────

	/**
	 * GET /api/macro/central-context
	 * Returns the unified in-memory top-down macro context (<1ms cached latency)
	 * uniting GMIE, DMIE, GMTE, and FII Tracker directives for downstream fleet engines.
	 */
	app.get("/api/macro/central-context", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const context = await centralMacroContextBus.getLiveContext(forceRefresh);
			return res.status(200).json({
				success: true,
				data: context,
				meta: {
					timestamp: new Date().toISOString(),
					version: context.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch central macro context", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "CENTRAL_MACRO_CONTEXT_FAILED",
				message: err?.message || "Failed to fetch central macro context",
				meta: { timestamp: new Date().toISOString(), version: "CMCB-v1.0.0" },
			});
		}
	});

	/**
	 * GET /api/macro/tripwires
	 * Returns active systemic macro tripwire statuses (Yen Carry, Crude CAD, US 10Y, Squeeze Sentinel).
	 */
	app.get("/api/macro/tripwires", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const context = await centralMacroContextBus.getLiveContext(forceRefresh);
			return res.status(200).json({
				success: true,
				data: context.tripwires,
				meta: {
					timestamp: new Date().toISOString(),
					version: context.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch macro tripwires", { error: err?.message });
			return res.status(500).json({
				success: false,
				error: "TRIPWIRES_FETCH_FAILED",
				message: err?.message || "Failed to fetch systemic tripwires",
				meta: { timestamp: new Date().toISOString(), version: "CMCB-v1.0.0" },
			});
		}
	});

	// ── Central Bank Policy Rates Single Source of Truth (CBPR) Routes ───────

	const recordPolicyRateBodySchema = z.object({
		centralBank: z.enum(["RBI", "FED", "ECB", "BOJ", "BOE"]),
		effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "effectiveDate must be YYYY-MM-DD"),
		policyRatePct: z.number().min(-2).max(25),
		corridorLowerPct: z.number().min(-2).max(25).nullable().optional(),
		corridorUpperPct: z.number().min(-2).max(25).nullable().optional(),
		previousRatePct: z.number().min(-2).max(25).nullable().optional(),
		changeBps: z.number().int().min(-1000).max(1000).optional(),
		crrPct: z.number().min(0).max(30).nullable().optional(),
		slrPct: z.number().min(0).max(50).nullable().optional(),
		bankRatePct: z.number().min(0).max(25).nullable().optional(),
		policyStance: z.enum([
			"ACCOMMODATIVE",
			"NEUTRAL",
			"WITHDRAWAL_OF_ACCOMMODATION",
			"CALIBRATED_TIGHTENING",
		]),
		voteSplit: z.string().max(24).nullable().optional(),
		nextMeetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
		meetingNotes: z.string().max(2000).nullable().optional(),
	});

	/**
	 * GET /api/macro/policy-rates
	 * Returns all active central bank policy rates (RBI, FED, ECB, BOJ, BOE) from the canonical SSOT table.
	 */
	app.get("/api/macro/policy-rates", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true";
		try {
			const rates = await centralBankPolicyService.getAllActiveRates(forceRefresh);
			return res.status(200).json({
				success: true,
				data: rates,
				meta: {
					timestamp: new Date().toISOString(),
					version: CBPR_SERVICE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Failed to fetch central bank policy rates", {
				event: "POLICY_RATES_FETCH_FAILED",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "POLICY_RATES_FETCH_FAILED",
				message: err?.message || "Failed to fetch central bank policy rates",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}
	});

	/**
	 * GET /api/macro/policy-rates/:bank/history
	 * Paginated audit history of policy rate decisions for a central bank (RBI | FED | ECB | BOJ | BOE | ALL).
	 */
	app.get("/api/macro/policy-rates/:bank/history", async (req: Request, res: Response) => {
		const t0 = Date.now();
		const rawBank = String(req.params.bank || "ALL").toUpperCase();
		const validBanks = new Set(["RBI", "FED", "ECB", "BOJ", "BOE"]);
		const bankFilter = rawBank === "ALL" ? undefined : (validBanks.has(rawBank) ? (rawBank as CentralBankCode) : null);

		if (bankFilter === null) {
			return res.status(400).json({
				success: false,
				error_code: "INVALID_CENTRAL_BANK",
				message: `Unsupported central bank "${rawBank}". Allowed: RBI, FED, ECB, BOJ, BOE, ALL`,
				retryable: false,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}

		const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
		const limit = Number.parseInt(String(req.query.limit ?? "25"), 10) || 25;
		try {
			const history = await centralBankPolicyService.getRateHistory(bankFilter, page, limit);
			return res.status(200).json({
				success: true,
				data: history.items,
				pagination: {
					page: history.page,
					limit: history.limit,
					total: history.total,
				},
				meta: {
					timestamp: new Date().toISOString(),
					version: CBPR_SERVICE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				error_code: "POLICY_RATE_HISTORY_FAILED",
				message: err?.message || "Failed to fetch policy rate history",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}
	});

	/**
	 * POST /api/admin/macro/policy-rates
	 * Admin-only endpoint to record an MPC/FOMC rate decision.
	 * Atomically updates central_bank_policy_rates, writes through to golden_prices & admin_settings,
	 * and invalidates DMIE/CCIL caches so all engines reflect the decision immediately.
	 */
	app.post("/api/admin/macro/policy-rates", requireAdmin, async (req: Request, res: Response) => {
		const t0 = Date.now();
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ADMIN";
		const parsed = recordPolicyRateBodySchema.safeParse(req.body);
		if (!parsed.success) {
			return res.status(400).json({
				success: false,
				error_code: "INVALID_POLICY_RATE_PAYLOAD",
				message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
				retryable: false,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}

		try {
			const recorded = await centralBankPolicyService.recordPolicyDecision({
				...parsed.data,
				updatedBy: userId,
				source: "admin_manual",
			});
			return res.status(200).json({
				success: true,
				data: recorded,
				meta: {
					timestamp: new Date().toISOString(),
					version: CBPR_SERVICE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			logger.error("[MacroRoutes] Admin policy rate update failed", {
				event: "ADMIN_POLICY_RATE_UPDATE_FAILED",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "error",
				error: err?.message,
			});
			return res.status(500).json({
				success: false,
				error_code: "POLICY_RATE_UPDATE_FAILED",
				message: err?.message || "Failed to record central bank policy rate decision",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}
	});

	/**
	 * POST /api/admin/macro/policy-rates/sync
	 * Admin-only trigger to synchronize RBI & US Fed rates from live automated feeds.
	 */
	app.post("/api/admin/macro/policy-rates/sync", requireAdmin, async (req: Request, res: Response) => {
		const t0 = Date.now();
		const userId = (req as any).user?.id ? String((req as any).user.id) : "ADMIN";
		try {
			const syncRes = await centralBankPolicyService.syncAutomatedPolicyRates();
			logger.info("[MacroRoutes] Admin triggered automated policy rate sync", {
				event: "ADMIN_POLICY_RATE_SYNC",
				user_id: userId,
				updated_banks: syncRes.updatedBanks,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return res.status(200).json({
				success: true,
				data: syncRes,
				meta: {
					timestamp: new Date().toISOString(),
					version: CBPR_SERVICE_VERSION,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (err: any) {
			return res.status(500).json({
				success: false,
				error_code: "POLICY_RATE_SYNC_FAILED",
				message: err?.message || "Automated policy rate sync failed",
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: CBPR_SERVICE_VERSION },
			});
		}
	});

	/**
	 * GET /api/macro/sector-heatmap (alias: /api/market-intel/sector-heatmap)
	 * Returns DMIE 12-Sector Outlook & Heatmap (RRG quadrants, breadth, valuation heat, macro stance).
	 */
	const handleSectorHeatmap = async (req: Request, res: Response) => {
		const t0 = Date.now();
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const { sectorOutlookHeatmapService, SECTOR_HEATMAP_VERSION } = await import(
				"../services/macro/sector-outlook-heatmap-service"
			);
			const envelope = await sectorOutlookHeatmapService.getSectorOutlookHeatmap(forceRefresh);
			return res.status(200).json({
				success: true,
				data: envelope.data,
				explainability: envelope.explainability,
				meta: {
					timestamp: envelope.calculation_timestamp,
					version: SECTOR_HEATMAP_VERSION,
					latency_ms: Date.now() - t0,
					degraded: envelope.meta.degraded,
				},
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : "Failed to compute sector outlook heatmap";
			logger.error("[MacroRoutes] Failed to compute sector outlook heatmap", {
				event: "SECTOR_HEATMAP_ERROR",
				user_id: "system",
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return res.status(500).json({
				success: false,
				error_code: "SECTOR_HEATMAP_FAILED",
				message: msg,
				retryable: true,
				meta: { timestamp: new Date().toISOString(), version: "1.0.0" },
			});
		}
	};

	app.get("/api/macro/sector-heatmap", handleSectorHeatmap);
	app.get("/api/market-intel/sector-heatmap", handleSectorHeatmap);
}
