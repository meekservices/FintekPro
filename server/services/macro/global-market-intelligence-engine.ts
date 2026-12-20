/**
 * @file global-market-intelligence-engine.ts
 * @description Global Market Intelligence Engine (GMIE) for FintekPro.
 *
 * Core Capabilities:
 *   1. Cross-Border Capital Flow Tracking (FII Cash & F&O, DII Absorption, FDI Run-Rate, Fed Net Liquidity)
 *   2. Multi-Horizon Cross-Market Correlation Matrix vs Indian Benchmarks (Nifty 50, Bank Nifty, Nifty IT)
 *   3. India Decoupling Metric & Early Morning Lead-Lag Transmission (GIFT Nifty, Nasdaq, Brent, USD/INR)
 *   4. Inter-Engine Feeds for:
 *      - AIRegimeDetectionEngine (Global Macro Risk Regime)
 *      - BlackLittermanEngine / MVO (Global Asset Views & Uncertainty Matrix)
 *      - TailRiskStressEngine (Cross-border contagion & liquidity drain scenarios)
 *      - RebalancingEngine (Domestic vs US Equities vs Gold target weights)
 *      - FIISectorSignal & Screener (Sectoral institutional accumulation)
 *      - FASP-AI v1.0 Wealth Advisory (Explainability & Decision Support)
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 *   - Strict layered architecture (/services -> /db -> /telemetry)
 *   - Deterministic mathematical outputs with engine_version & calculation_timestamp
 *   - Telemetry bus integration for real-time operational health
 */

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { distributedCache } from "../../utils/distributed-cache";
import { telemetryBus } from "../engine-telemetry-bus";
import { fiiFlowService, FiiDiiSummary } from "./fii-flow-service";
import { multiExchangeMarketService } from "../multi-exchange-market-service";
import {
  msciFactorService,
  type MsciGlobalCountryReport,
  type IndianAdrPerformance,
} from "./msci-factor-service";

export const GMIE_VERSION = "GMIE-v1.0.0";
const GMIE_CACHE_KEY = "market:gmie:report:v2";
const GMIE_CACHE_TTL_SEC = 600; // 10 minutes
const GMIE_SEBI_DISCLAIMER =
  "SEBI / FASP-AI Disclosure: Global macro regimes, decoupling indices, asset tilts, and stress projections are decision-support research only — not investment advice, trade execution recommendations, or return guarantees. Markets are subject to macro, currency, and geopolitical volatility.";

// ── Types & Contracts ────────────────────────────────────────────────────────

export interface CapitalFlowsSnapshot {
  date: string;
  fiiCashNetCr: number;
  diiCashNetCr: number;
  effectiveFlowCr: number; // FII + 0.3 * DII
  diiAbsorptionRatio: number; // |DII| / |FII| when FII < 0
  fpiIndexFuturesLongShortRatio: number; // Long Contracts / Short Contracts
  fdiQuarterlyRunRateCr: number;
  fdiRetentionRatePct: number;
  fedNetLiquidityUsdBn: number;
  institutionalSentiment: "STRONG_ACCUMULATION" | "DISTRIBUTION" | "NEUTRAL";
  fiiFavoredSectors: string[];
  fiiPrunedSectors: string[];
  // ── Dynamic Derivatives & Squeeze Alert (Upgrade) ──────────────────────────
  fpiLongContracts?: number;
  fpiShortContracts?: number;
  shortSqueezeAlert?: boolean;
}

export interface MarketCorrelationItem {
  domesticSymbol: string;
  globalSymbol: string;
  assetClass: "EQUITY_INDEX" | "COMMODITY" | "SOVEREIGN_YIELD" | "CURRENCY";
  correlation30D: number;
  correlation90D: number;
  correlation365D: number;
  rollingBeta90D: number;
  leadLagRelationship: "GLOBAL_LEADS_DOMESTIC" | "CO_INTEGRATED" | "INDEPENDENT";
  significance: "HIGH_POSITIVE" | "HIGH_INVERSE" | "MODERATE" | "DECOUPLED";
}

export interface OvernightTransmission {
  overnightBias: "GAP_UP" | "GAP_DOWN" | "FLAT";
  giftNiftySpreadBps: number;
  nasdaqChangePct: number;
  brentCrudeChangePct: number;
  us10YChangeBps: number;
  dxyChangePct: number;
  openingProbabilityScore: number; // 0-100 confidence
}

export interface DownstreamEngineFeeds {
  aiRegimeFeed: {
    macroRegime: "GLOBAL_RISK_ON" | "GLOBAL_RISK_OFF" | "DOMESTIC_DECOUPLING" | "LIQUIDITY_CONTRACTION";
    indiaDecouplingScore: number;
    globalVolatilityRatio: number; // Cboe VIX / India VIX
    cboeVix?: number;
    indiaVix?: number;
    foreignFlowSentiment: string;
  };
  blackLittermanFeed: {
    viewsVectorQ: Array<{ asset: string; expectedExcessReturnPct: number; confidence: number }>;
    recommendedAssetTilts: Record<string, number>;
  };
  tailRiskStressFeed: {
    scenarios: Array<{
      name: string;
      parameters: { crudePriceUsd: number; fiiOutflowCr: number; us10YYieldPct: number };
      projectedNiftyImpactPct: number;
    }>;
  };
  screenerSectorSignalFeed: {
    overweightSectors: string[];
    underweightSectors: string[];
    topInflowDriver: string;
  };
  faspAdvisoryFeed: {
    engine_version: string;
    calculation_timestamp: string;
    confidence_score: number;
    macroSummary: string;
    factorsConsidered: string[];
    formulaApplied: string;
    intermediateSteps: string;
    disclaimer: string;
  };
}

export interface CountryMarketIntelligence {
  countryCode: string;
  countryName: string;
  region: "NORTH_AMERICA" | "EMERGING_MARKETS" | "ASIA_PACIFIC" | "EUROPE" | "MIDDLE_EAST";
  tier: "TIER_1_GLOBAL_ANCHOR" | "TIER_2_TECH_EM_PEER" | "TIER_3_EUROPE_EXPORT" | "TIER_4_ENERGY_REMITTANCE";
  dataProvenance?: "LIVE" | "PARTIAL_LIVE" | "STATIC_PROXY";
  macro: {
    centralBankPolicyRate: number;
    sovereignYield10Y: number;
    yieldSpreadVsIndiaBps: number;
    macroStatus: "EXPANSION" | "DECELERATION" | "STIMULUS_PIVOT" | "DEFENSIVE";
    inflationTrend: string;
  };
  markets: {
    benchmarkIndex: string;
    lastClose: number;
    changePct1D: number;
    changePctYtd: number;
    peRatio: number;
    correlationWithNifty90D: number;
    rollingBetaVsNifty: number;
    fiiAllocationStance: "STRONG_OVERWEIGHT" | "MODERATE_OVERWEIGHT" | "NEUTRAL" | "UNDERWEIGHT" | "TACTICAL_AVOID";
  };
  indiaImpactTransmission: {
    transmissionType: "COST_OF_CAPITAL_ANCHOR" | "COMPETITIVE_FLOW_ROTATION" | "YEN_CARRY_LIQUIDITY_BUFFER" | "TECH_CYCLE_LEAD" | "EXPORT_DEMAND" | "COMMODITY_INFLATION_REMITTANCE";
    impactOnIndia: "TAILWIND" | "HEADWIND" | "NEUTRAL";
    keyRationale: string;
  };
}

export interface GmieDataProvenance {
  overall: "LIVE" | "PARTIAL_LIVE" | "STATIC_FALLBACK";
  liveFeedRatio: number;
  liveFeeds: string[];
  fallbackFields: string[];
  correlationSource: "EMPIRICAL_DB" | "COMPUTED_LIVE" | "BASELINE_PROXY";
  disclaimer: string;
}

export interface GmieHistoricalSnapshot {
  snapshotDate: string;
  engineVersion: string;
  macroRegime: string;
  indiaDecouplingScore: number;
  diiAbsorptionRatio: number;
  globalVolatilityRatio: number;
  overnightBias: string;
  correlationSource: string;
  liveFeedRatio: number;
  dataProvenance: string;
  createdAt: string;
}

export interface ComprehensiveIntelligenceReport {
  engine_version: string;
  calculation_timestamp: string;
  macroRegime: "GLOBAL_RISK_ON" | "GLOBAL_RISK_OFF" | "DOMESTIC_DECOUPLING" | "LIQUIDITY_CONTRACTION";
  indiaDecouplingScore: number;
  capitalFlows: CapitalFlowsSnapshot;
  overnightTransmission: OvernightTransmission;
  correlationMatrix: MarketCorrelationItem[];
  msciAnalysis?: MsciGlobalCountryReport;
  indianAdrs?: IndianAdrPerformance[];
  countryProfiles?: CountryMarketIntelligence[];
  engineFeeds: DownstreamEngineFeeds;
  dataProvenance: GmieDataProvenance;
  meta: {
    dataSource: string;
    cacheExpiresAt: string;
    executionLatencyMs: number;
  };
}

// ── Stateless Distributed Cache TTL & PIT Schema Ensure Flag ─────────────────
const CACHE_TTL_MS = GMIE_CACHE_TTL_SEC * 1000;
let gmieTablesEnsured = false;

export class GlobalMarketIntelligenceEngine {
  private readonly engineVersion = GMIE_VERSION;
  private inFlightGpeSnapshot: Promise<Awaited<ReturnType<typeof import("../golden-pricing/GoldenPricingEngine").goldenPricingEngine.getDailyMarketBriefLiveSnapshot>> | null> | null = null;
  private lastGpeSnapshot: {
    value: Awaited<ReturnType<typeof import("../golden-pricing/GoldenPricingEngine").goldenPricingEngine.getDailyMarketBriefLiveSnapshot>> | null;
    expiresAt: number;
  } | null = null;

  /**
   * Ensures append-only Point-in-Time (PIT) audit snapshot tables exist (idempotent).
   */
  private async ensureHistoryTables(): Promise<void> {
    if (gmieTablesEnsured) return;
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS global_market_intelligence_snapshots (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          snapshot_date DATE NOT NULL,
          engine_version VARCHAR(32) NOT NULL,
          macro_regime VARCHAR(50) NOT NULL,
          india_decoupling_score NUMERIC(6, 3) NOT NULL,
          dii_absorption_ratio NUMERIC(6, 2) NOT NULL,
          global_volatility_ratio NUMERIC(6, 3) NOT NULL,
          overnight_bias VARCHAR(30) NOT NULL,
          correlation_source VARCHAR(30) NOT NULL,
          live_feed_ratio NUMERIC(5, 4) NOT NULL,
          data_provenance VARCHAR(30) NOT NULL,
          report_payload JSONB NOT NULL,
          source VARCHAR(20) NOT NULL DEFAULT 'system',
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_gmie_snapshots_date_unique
          ON global_market_intelligence_snapshots (snapshot_date);
        CREATE INDEX IF NOT EXISTS idx_gmie_snapshots_regime
          ON global_market_intelligence_snapshots (macro_regime);

        CREATE TABLE IF NOT EXISTS country_market_profile_history (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          snapshot_date DATE NOT NULL,
          country_code VARCHAR(10) NOT NULL,
          benchmark_index VARCHAR(100) NOT NULL,
          last_close NUMERIC(18, 4) NOT NULL,
          change_pct_1d NUMERIC(8, 4),
          sovereign_yield_10y NUMERIC(6, 3) NOT NULL,
          yield_spread_vs_india_bps INTEGER NOT NULL,
          central_bank_policy_rate NUMERIC(6, 3) NOT NULL,
          correlation_with_nifty_90d NUMERIC(6, 4),
          rolling_beta_vs_nifty NUMERIC(6, 4),
          fii_allocation_stance VARCHAR(50) NOT NULL,
          data_provenance VARCHAR(30) NOT NULL DEFAULT 'PARTIAL_LIVE',
          source VARCHAR(20) NOT NULL DEFAULT 'system',
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_cmph_date_country
          ON country_market_profile_history (snapshot_date, country_code);
        CREATE INDEX IF NOT EXISTS idx_cmph_country
          ON country_market_profile_history (country_code);
      `);
      gmieTablesEnsured = true;
    } catch (err: unknown) {
      logger.debug("[GMIE] PIT history table ensure skipped", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Bounded resilience timeout wrapper ensuring slow external APIs never block GMIE execution.
   * Cleans up timers immediately when the inner promise settles.
   */
  private withTimeout<T>(promise: Promise<T>, ms = 1500): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
      timer.unref?.();
    });
    return Promise.race([
      promise.catch(() => null),
      timeoutPromise,
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  /**
   * Fetches GoldenPricingEngine snapshot once with in-flight deduplication, 30s micro-cache,
   * and a strict circuit timeout so concurrent/sequential calls never stampede GPE.
   */
  private async fetchGpeSnapshotSafe(timeoutMs = 1500) {
    if (this.lastGpeSnapshot && Date.now() < this.lastGpeSnapshot.expiresAt) {
      return this.lastGpeSnapshot.value;
    }
    if (!this.inFlightGpeSnapshot) {
      this.inFlightGpeSnapshot = (async () => {
        try {
          const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
          const snap = await goldenPricingEngine.getDailyMarketBriefLiveSnapshot("india");
          this.lastGpeSnapshot = { value: snap, expiresAt: Date.now() + 30_000 };
          return snap;
        } catch {
          return null;
        } finally {
          this.inFlightGpeSnapshot = null;
        }
      })();
    }
    return this.withTimeout(this.inFlightGpeSnapshot, timeoutMs);
  }

  /**
   * Purges cached GMIE intelligence report across L1/L2/Redis distributed cache
   * so the next fetch pulls fresh Live/DB EOD feeds.
   */
  purgeCache(): void {
    distributedCache.del(GMIE_CACHE_KEY).catch(() => {});
  }

  /**
   * Main orchestrator: generates the complete Global Market Intelligence Report.
   * Purpose: Synthesizes live/EOD capital flows, overnight transmission, rolling correlations,
   *          country profiles, and regime-dynamic downstream engine feeds with full provenance.
   * Inputs:  forceRefresh (bypass stateless distributed cache), source ('api' | 'system' | 'cron')
   * Outputs: ComprehensiveIntelligenceReport
   * Edge cases: Gracefully degrades per feed without crashing; tags exact provenance per field.
   */
  async getIntelligenceReport(
    forceRefresh = false,
    source: "api" | "system" | "cron" = "system"
  ): Promise<ComprehensiveIntelligenceReport> {
    const t0 = Date.now();

    if (!forceRefresh) {
      try {
        const cached = await distributedCache.getJson<ComprehensiveIntelligenceReport>(GMIE_CACHE_KEY);
        if (cached) {
          return cached;
        }
      } catch {
        // Proceed to fresh computation
      }
    }

    try {
      logger.info("[GMIE] Generating Global Market Intelligence Snapshot...");

      const feedStats = { live: 0, total: 0, liveFeeds: [] as string[], fallbackFields: [] as string[] };

      // Fetch live GPE snapshot ONCE with 1.5s resilience timeout to share across all stages
      const gpeSnapshot = await this.fetchGpeSnapshotSafe(1500);

      // 1. Gather Capital Flows + 60D empirical flow baseline for Z-score
      const [flows, flowBaseline] = await Promise.all([
        this.evaluateCapitalFlows(feedStats, gpeSnapshot),
        this.getHistoricalFlowBaseline(),
      ]);

      // 2. Gather Overnight Transmission & GIFT Nifty Cues
      const transmission = await this.evaluateOvernightTransmission(feedStats, gpeSnapshot);

      // 3. Compute Multi-Asset Correlation Matrix (DB -> live golden_prices OLS -> calibrated fallback)
      const corrResult = await this.computeCorrelationMatrixWithSource();
      const correlationMatrix = corrResult.items;
      feedStats.total += 1;
      if (corrResult.source !== "BASELINE_PROXY") {
        feedStats.live += 1;
        feedStats.liveFeeds.push(`CORRELATION_MATRIX_${corrResult.source}`);
      } else {
        feedStats.fallbackFields.push("correlation_matrix");
      }

      // 4. Calculate India Decoupling Index (Z-score + correlation decay + absorption + GIFT spread)
      const decoupling = this.calculateDecouplingScore(flows, transmission, correlationMatrix, flowBaseline);

      // 5. Synthesize Macro Regime
      const macroRegime = this.classifyMacroRegime(flows, transmission, decoupling);

      // Extract live market context for dynamic quant feeds
      const cboeVix = gpeSnapshot?.indices?.global?.find((i) => i.symbol === "VIX" || i.isin === "IDX_CBOE_VIX")?.price;
      const indiaVix = gpeSnapshot?.indices?.indian?.find((i) => i.symbol === "INDIAVIX" || i.isin === "IDX_INDIA_VIX")?.price;
      const brentPriceUsd = gpeSnapshot?.commodities?.brentCrude?.cfdPriceUsd;
      const india10YYield = gpeSnapshot?.fixedIncome?.sovereignYields?.find((y) => y.tenor === "10Y")?.yieldPercent;
      const rawUs10Y = gpeSnapshot?.fixedIncome?.us10YTreasury;
      const us10YYield =
        typeof rawUs10Y === "number"
          ? rawUs10Y
          : (rawUs10Y as { yieldPercent?: number } | undefined)?.yieldPercent;

      feedStats.total += 1;
      if (cboeVix && indiaVix) {
        feedStats.live += 1;
        feedStats.liveFeeds.push("VIX_VOLATILITY_RATIO_LIVE");
      } else {
        feedStats.fallbackFields.push("global_volatility_ratio");
      }

      const liveRatio = feedStats.total > 0 ? Number((feedStats.live / feedStats.total).toFixed(4)) : 0;
      const confidenceScore = Math.max(50, Math.min(99, Math.round(52 + liveRatio * 46)));

      // 6. Generate Regime-Dynamic Downstream Engine Feeds
      const engineFeeds = this.buildEngineFeeds(macroRegime, decoupling, flows, correlationMatrix, {
        cboeVix,
        indiaVix,
        india10YYield,
        us10YYield,
        brentPriceUsd,
        confidenceScore,
        flowBaseline,
      });

      // 7. Ingest MSCI Factor Attribution & Country Market Report
      let msciReport: MsciGlobalCountryReport | undefined;
      feedStats.total += 1;
      try {
        msciReport = await msciFactorService.getGlobalCountryReport(forceRefresh);
        if (msciReport) {
          feedStats.live += 1;
          feedStats.liveFeeds.push(`MSCI_${msciReport.meta?.provenance ?? "PARTIAL_LIVE"}`);
        }
      } catch (msciErr: unknown) {
        feedStats.fallbackFields.push("msci_analysis");
        logger.warn("[GMIE] MSCI Factor report fetch skipped", {
          error: msciErr instanceof Error ? msciErr.message : String(msciErr),
        });
      }

      // 8. Ingest Country-Wise Market Intelligence Profiles (overlaid with live indices, yields, and betas)
      const countryProfiles = await this.evaluateCountryIntelligence(correlationMatrix, gpeSnapshot);

      const finalLiveRatio = feedStats.total > 0 ? Number((feedStats.live / feedStats.total).toFixed(4)) : 0;
      const overallProvenance: GmieDataProvenance["overall"] =
        finalLiveRatio >= 0.8 ? "LIVE" : finalLiveRatio > 0 ? "PARTIAL_LIVE" : "STATIC_FALLBACK";

      const latencyMs = Date.now() - t0;
      const timestamp = new Date().toISOString();

      const dataProvenance: GmieDataProvenance = {
        overall: overallProvenance,
        liveFeedRatio: finalLiveRatio,
        liveFeeds: feedStats.liveFeeds,
        fallbackFields: feedStats.fallbackFields,
        correlationSource: corrResult.source,
        disclaimer: GMIE_SEBI_DISCLAIMER,
      };

      const report: ComprehensiveIntelligenceReport = {
        engine_version: this.engineVersion,
        calculation_timestamp: timestamp,
        macroRegime,
        indiaDecouplingScore: decoupling,
        capitalFlows: flows,
        overnightTransmission: transmission,
        correlationMatrix,
        msciAnalysis: msciReport,
        indianAdrs: msciReport?.indianAdrs,
        countryProfiles,
        engineFeeds,
        dataProvenance,
        meta: {
          dataSource:
            overallProvenance === "LIVE"
              ? "FintekPro Live SSOT (NSE/Upstox, CCIL, CBPR, FRED, GPE, Empirical Correlations)"
              : overallProvenance === "PARTIAL_LIVE"
                ? `FintekPro Hybrid PARTIAL_LIVE (${feedStats.liveFeeds.join(", ")}; fallbacks: ${feedStats.fallbackFields.join(", ") || "none"})`
                : "FintekPro Resilient Baseline Proxy (DB/External feeds temporarily unavailable)",
          cacheExpiresAt: new Date(Date.now() + CACHE_TTL_MS).toISOString(),
          executionLatencyMs: latencyMs,
        },
      };

      // Stateless multi-pod distributed cache update (L1 LRU + L2 PG + Optional Redis)
      await distributedCache.setJson(GMIE_CACHE_KEY, report, GMIE_CACHE_TTL_SEC);

      // Dynamic quality score from live feed ratio
      const dynamicQualityScore = Math.max(50, Math.min(100, Math.round(50 + finalLiveRatio * 50)));
      this.reportTelemetry(latencyMs, dynamicQualityScore, Math.max(0, feedStats.total - feedStats.live));

      logger.info("[GMIE] Global intelligence report computed", {
        event: "GMIE_REPORT_GENERATED",
        user_id: "SYSTEM",
        latency_ms: latencyMs,
        status: "success",
        macroRegime,
        decouplingScore: decoupling,
        provenance: overallProvenance,
        correlationSource: corrResult.source,
      });

      // Non-blocking persistent audit write-back (signals + immutable daily PIT snapshot)
      Promise.allSettled([
        this.persistSignalAudit(report),
        this.persistGmieSnapshot(report, source),
      ]).catch((err) => {
        logger.warn("[GMIE] Audit persistence skipped", { error: String(err) });
      });

      return report;
    } catch (err: unknown) {
      const latencyMs = Date.now() - t0;
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error("[GMIE] Failed to generate intelligence report", {
        event: "GMIE_REPORT_FAILED",
        user_id: "SYSTEM",
        latency_ms: latencyMs,
        status: "error",
        error: errMsg,
      });
      this.reportTelemetry(latencyMs, 50, 1);
      throw err;
    }
  }

  /**
   * Evaluates comprehensive capital flows (FII Cash, DII Absorption, FDI, Fed Net Liquidity).
   * Purpose: Consolidates live/DB FII/DII flows, FDI run-rate, Fed Net Liquidity, and volume-weighted sectoral momentum.
   * Inputs:  Optional feedStats accumulator for honest provenance tracking.
   * Outputs: CapitalFlowsSnapshot
   * Edge cases: Falls back deterministically to DB EOD or baseline priors if external feeds are unavailable.
   */
  async evaluateCapitalFlows(
    feedStats?: {
      live: number;
      total: number;
      liveFeeds?: string[];
      fallbackFields?: string[];
    },
    sharedGpeSnapshot?: Awaited<ReturnType<GlobalMarketIntelligenceEngine["fetchGpeSnapshotSafe"]>>
  ): Promise<CapitalFlowsSnapshot> {
    const today = new Date().toISOString().split("T")[0];

    // Fetch domestic daily FII/DII summary (Live during open market, settled DB EOD when closed)
    let fiiDii: FiiDiiSummary | null = null;
    if (feedStats) feedStats.total += 1;
    try {
      const { marketHolidayService } = await import("../market-holiday-service");
      if (marketHolidayService.getMarketStatus("NSE").isOpen) {
        fiiDii = await fiiFlowService.syncAndPersistDailyFlow();
      } else {
        fiiDii = await fiiFlowService.getLatestFromDb();
      }
      if (fiiDii && feedStats) {
        feedStats.live += 1;
        feedStats.liveFeeds?.push("FII_DII_FLOWS");
      }
    } catch (err: unknown) {
      logger.warn("[GMIE] Primary FII lookup failed; falling back to DB EOD", {
        error: err instanceof Error ? err.message : String(err),
      });
      fiiDii = await fiiFlowService.getLatestFromDb().catch(() => null);
      if (fiiDii && feedStats) {
        feedStats.live += 1;
        feedStats.liveFeeds?.push("FII_DII_FLOWS_DB_EOD");
      } else if (feedStats) {
        feedStats.fallbackFields?.push("fii_dii_flows");
      }
    }

    const fiiCashNet = fiiDii?.fiiNetCr ?? -1250.0;
    const diiCashNet = fiiDii?.diiNetCr ?? 2840.0;
    const effectiveFlow = fiiDii?.effectiveFlowCr ?? (fiiCashNet + 0.3 * diiCashNet);

    // DII Absorption Ratio: |DII Net| / |FII Net| when FII is selling
    let diiAbsorptionRatio = 1.0;
    if (fiiCashNet < 0) {
      diiAbsorptionRatio = Number((Math.abs(diiCashNet) / Math.abs(fiiCashNet)).toFixed(2));
    } else {
      diiAbsorptionRatio = Number(((diiCashNet + fiiCashNet) / Math.max(1, Math.abs(fiiCashNet))).toFixed(2));
    }

    // FPI Index Futures Long/Short ratio (Deterministic institutional derivatives positioning)
    const fpiLongShortRatio = fiiDii?.fpiIndexFuturesLongShortRatio ?? 0.38;
    const fpiLongContracts = fiiDii?.fpiIndexFuturesLongContracts ?? 45000;
    const fpiShortContracts = fiiDii?.fpiIndexFuturesShortContracts ?? 115000;
    const shortSqueezeAlert = fiiDii?.shortSqueezeAlert ?? (fpiLongShortRatio <= 0.22);

    // FDI quarterly run rate & retention from golden_prices if present, else RBI Bulletin latest print
    let fdiQuarterlyRunRateCr = 105000.0;
    let fdiRetentionRatePct = 78.4;
    try {
      const fdiRes = await db.execute(sql`
        SELECT isin, price FROM golden_prices
        WHERE isin IN ('MACRO_IN_FDI_QTR', 'MACRO_IN_FDI_RETENTION')
        ORDER BY price_date DESC, updated_at DESC
      `);
      for (const row of fdiRes.rows as Array<{ isin: string; price: string | null }>) {
        const parsed = row.price ? Number.parseFloat(row.price) : NaN;
        if (!Number.isNaN(parsed) && parsed > 0) {
          if (row.isin === "MACRO_IN_FDI_QTR" && fdiQuarterlyRunRateCr === 105000.0) {
            fdiQuarterlyRunRateCr = parsed;
          } else if (row.isin === "MACRO_IN_FDI_RETENTION" && fdiRetentionRatePct === 78.4) {
            fdiRetentionRatePct = parsed;
          }
        }
      }
    } catch {
      // Retain RBI Bulletin baseline
    }

    // US Fed Net Liquidity (Assets - TGA - RRP in USD Billions) from FRED / GPE SSOT / DB EOD
    let fedNetLiquidityUsdBn = 6380.5;
    let fedLiquidityLive = false;
    if (feedStats) feedStats.total += 1;
    const gpeForLiq = sharedGpeSnapshot !== undefined ? sharedGpeSnapshot : await this.fetchGpeSnapshotSafe(1200);
    if (gpeForLiq?.fixedIncome?.fedNetLiquidityUsdBn) {
      fedNetLiquidityUsdBn = gpeForLiq.fixedIncome.fedNetLiquidityUsdBn;
      fedLiquidityLive = true;
    } else {
      const fredSnap = await this.withTimeout(
        (async () => {
          const { fredCommodityService } = await import("../fred-commodity-service");
          return fredCommodityService.getCommodityAndMacroSnapshot();
        })(),
        1200
      );
      if (fredSnap?.fedNetLiquidity?.valueUsdBn) {
        fedNetLiquidityUsdBn = fredSnap.fedNetLiquidity.valueUsdBn;
        fedLiquidityLive = true;
      }
    }
    if (feedStats) {
      if (fedLiquidityLive) {
        feedStats.live += 1;
        feedStats.liveFeeds?.push("FED_NET_LIQUIDITY");
      } else {
        feedStats.fallbackFields?.push("fed_net_liquidity");
      }
    }

    let sentiment: "STRONG_ACCUMULATION" | "DISTRIBUTION" | "NEUTRAL" = "NEUTRAL";
    if (effectiveFlow > 1000 || diiAbsorptionRatio > 1.8 || shortSqueezeAlert) {
      sentiment = "STRONG_ACCUMULATION";
    } else if (effectiveFlow < -1500 && diiAbsorptionRatio < 0.8) {
      sentiment = "DISTRIBUTION";
    }

    // Dynamic Sectoral Volume-Weighted RS-RVOL Momentum Evaluation across domestic sectors
    let fiiFavoredSectors = ["Healthcare & Pharma", "Capital Goods & Defense", "Power & Utilities"];
    let fiiPrunedSectors = ["IT Software", "Oil Marketing & Paints", "Private Banks"];

    try {
      const sectorRes = await db.execute(sql`
        SELECT sector,
               SUM(day_change_percent::numeric * GREATEST(COALESCE(volume::numeric, 1), 1))
                 / NULLIF(SUM(GREATEST(COALESCE(volume::numeric, 1), 1)), 0) AS vw_change
        FROM listed_stocks
        WHERE is_active = true AND sector IS NOT NULL AND day_change_percent IS NOT NULL
        GROUP BY sector
        HAVING COUNT(*) >= 3
        ORDER BY vw_change DESC
      `);
      if (sectorRes.rows.length >= 4) {
        fiiFavoredSectors = sectorRes.rows.slice(0, 3).map((r) => String((r as Record<string, unknown>).sector));
        fiiPrunedSectors = sectorRes.rows.slice(-3).reverse().map((r) => String((r as Record<string, unknown>).sector));
      }
    } catch {
      // Fallback to simple average if volume column is unavailable, else structural baseline
      try {
        const fallbackSectorRes = await db.execute(sql`
          SELECT sector, AVG(day_change_percent::numeric) AS avg_change
          FROM listed_stocks
          WHERE is_active = true AND sector IS NOT NULL AND day_change_percent IS NOT NULL
          GROUP BY sector
          HAVING COUNT(*) >= 3
          ORDER BY avg_change DESC
        `);
        if (fallbackSectorRes.rows.length >= 4) {
          fiiFavoredSectors = fallbackSectorRes.rows.slice(0, 3).map((r) => String((r as Record<string, unknown>).sector));
          fiiPrunedSectors = fallbackSectorRes.rows.slice(-3).reverse().map((r) => String((r as Record<string, unknown>).sector));
        }
      } catch {
        // Graceful fallback to structural sector leadership
      }
    }

    const snapshot: CapitalFlowsSnapshot = {
      date: fiiDii?.date || today,
      fiiCashNetCr: fiiCashNet,
      diiCashNetCr: diiCashNet,
      effectiveFlowCr: effectiveFlow,
      diiAbsorptionRatio,
      fpiIndexFuturesLongShortRatio: fpiLongShortRatio,
      fpiLongContracts,
      fpiShortContracts,
      shortSqueezeAlert,
      fdiQuarterlyRunRateCr,
      fdiRetentionRatePct,
      fedNetLiquidityUsdBn,
      institutionalSentiment: sentiment,
      fiiFavoredSectors,
      fiiPrunedSectors,
    };

    // Non-blocking persistence to global_capital_flows for historical time-series auditability
    this.persistCapitalFlows(snapshot).catch(() => {});

    return snapshot;
  }

  /**
   * Computes rolling 60-day empirical mean & standard deviation of effective FII/DII flows
   * from fii_dii_daily_flows for true Z-score standardization in calculateDecouplingScore().
   */
  private async getHistoricalFlowBaseline(): Promise<{ meanCr: number; stdDevCr: number; sampleSize: number }> {
    try {
      const res = await db.execute(sql`
        SELECT
          AVG(effective_flow_cr::numeric) AS mean_flow,
          STDDEV_POP(effective_flow_cr::numeric) AS std_flow,
          COUNT(*)::int AS cnt
        FROM (
          SELECT effective_flow_cr
          FROM fii_dii_daily_flows
          WHERE effective_flow_cr IS NOT NULL
          ORDER BY date DESC
          LIMIT 60
        ) recent
      `);
      const row = res.rows[0] as { mean_flow?: string; std_flow?: string; cnt?: number } | undefined;
      const cnt = Number(row?.cnt ?? 0);
      if (cnt >= 10) {
        const meanCr = Number.parseFloat(row?.mean_flow ?? "0");
        const stdDevCr = Math.max(250, Number.parseFloat(row?.std_flow ?? "1800"));
        if (!Number.isNaN(meanCr) && !Number.isNaN(stdDevCr)) {
          return { meanCr, stdDevCr, sampleSize: cnt };
        }
      }
    } catch {
      // Fallback to calibrated institutional flow dispersion
    }
    return { meanCr: 0, stdDevCr: 1800, sampleSize: 0 };
  }

  /**
   * Persists daily capital flow vectors into global_capital_flows (idempotent per flow_date + flow_type).
   */
  private async persistCapitalFlows(snapshot: CapitalFlowsSnapshot): Promise<void> {
    try {
      const flowRows = [
        { flowType: "FII_CASH", netFlowCr: snapshot.fiiCashNetCr, source: "NSE" },
        { flowType: "DII_CASH", netFlowCr: snapshot.diiCashNetCr, source: "NSE" },
        { flowType: "FII_INDEX_FUTURES", netFlowCr: snapshot.effectiveFlowCr, source: "NSE" },
        { flowType: "FED_NET_LIQUIDITY", netFlowCr: snapshot.fedNetLiquidityUsdBn, source: "FRED" },
      ];
      const flowValues = sql.join(
        flowRows.map(
          (r) => sql`(
            ${snapshot.date}, ${r.flowType}, ${r.netFlowCr},
            ${snapshot.fpiIndexFuturesLongShortRatio}, ${snapshot.diiAbsorptionRatio}, ${r.source}
          )`,
        ),
        sql`, `,
      );
      await db.execute(sql`
        INSERT INTO global_capital_flows (
          flow_date, flow_type, net_flow_cr, fpi_long_short_ratio, dii_absorption_ratio, source
        ) VALUES ${flowValues}
        ON CONFLICT (flow_date, flow_type) DO UPDATE SET
          net_flow_cr = EXCLUDED.net_flow_cr,
          fpi_long_short_ratio = EXCLUDED.fpi_long_short_ratio,
          dii_absorption_ratio = EXCLUDED.dii_absorption_ratio;
      `);
    } catch {
      // Non-fatal
    }
  }

  /**
   * Evaluates early morning overnight lead-lag transmission indicators from GPE SSOT & Multi-Exchange feeds.
   */
  async evaluateOvernightTransmission(
    feedStats?: {
      live: number;
      total: number;
      liveFeeds?: string[];
      fallbackFields?: string[];
    },
    sharedGpeSnapshot?: Awaited<ReturnType<GlobalMarketIntelligenceEngine["fetchGpeSnapshotSafe"]>>
  ): Promise<OvernightTransmission> {
    let giftSpread = 0; // bps
    let nasdaqChangePct = 0;
    let brentChangePct = 0;
    let us10YChangeBps = 0;
    let dxyChangePct = 0;
    let liveCueHits = 0;

    if (feedStats) feedStats.total += 1;

    const gpe = sharedGpeSnapshot !== undefined ? sharedGpeSnapshot : await this.fetchGpeSnapshotSafe(1200);
    if (gpe) {
      const ndx = gpe.indices?.global?.find((i) => i.symbol === "NDX");
      if (typeof ndx?.changePercent === "number") {
        nasdaqChangePct = Number(ndx.changePercent.toFixed(2));
        liveCueHits += 1;
      }
      if (typeof gpe.commodities?.brentCrude?.changePercent === "number") {
        brentChangePct = Number(gpe.commodities.brentCrude.changePercent.toFixed(2));
        liveCueHits += 1;
      }
      if (typeof gpe.currencies?.dxyChangePercent === "number") {
        dxyChangePct = Number(gpe.currencies.dxyChangePercent.toFixed(2));
        liveCueHits += 1;
      }
      const us10YEntry = gpe.fixedIncome?.sovereignYields?.find((y) => y.tenor === "10Y");
      if (typeof us10YEntry?.changeBps === "number") {
        us10YChangeBps = us10YEntry.changeBps;
      }
    }

    // Non-blocking fetch with 1.5s resilience timeout
    const multi = (await this.withTimeout(multiExchangeMarketService.getMultiExchangeSnapshot(), 1500)) as {
      giftNifty?: { spreadOverNiftyBps?: number };
    } | null;
    if (multi?.giftNifty && typeof multi.giftNifty.spreadOverNiftyBps === "number") {
      giftSpread = multi.giftNifty.spreadOverNiftyBps;
      liveCueHits += 1;
    }

    if (feedStats) {
      if (liveCueHits > 0) {
        feedStats.live += 1;
        feedStats.liveFeeds?.push("OVERNIGHT_TRANSMISSION_CUES");
      } else {
        feedStats.fallbackFields?.push("overnight_transmission");
      }
    }

    let bias: "GAP_UP" | "GAP_DOWN" | "FLAT" = "FLAT";
    let adrBonus = 0;

    try {
      const adrs = msciFactorService.getIndianAdrPerformances();
      const adrComposite = msciFactorService.computeAdrComposite(adrs);
      if (adrComposite.compositeSentiment === "STRONG_FOREIGN_DEMAND") {
        adrBonus = 12;
      } else if (adrComposite.compositeSentiment === "FOREIGN_SELLING") {
        adrBonus = -12;
      }
    } catch {
      // Graceful fallback
    }

    // Primary drivers are live GIFT Nifty spread & global overnight futures; ADR acts only as tie-breaker
    // (prevents static ADR fixtures from permanently locking overnightBias to GAP_UP during crashes)
    if (giftSpread > 20 || (nasdaqChangePct > 0.5 && brentChangePct < 0)) {
      bias = "GAP_UP";
    } else if (giftSpread < -20 || (brentChangePct > 1.5 && dxyChangePct > 0.4)) {
      bias = "GAP_DOWN";
    } else if (Math.abs(giftSpread) <= 20 && adrBonus !== 0) {
      bias = adrBonus > 0 ? "GAP_UP" : "GAP_DOWN";
    }

    const probabilityScore = Math.min(
      95,
      Math.max(
        55,
        Math.round(60 + Math.abs(giftSpread) * 0.8 + Math.abs(nasdaqChangePct) * 10 + Math.abs(adrBonus) * 0.5)
      )
    );

    return {
      overnightBias: bias,
      giftNiftySpreadBps: giftSpread,
      nasdaqChangePct,
      brentCrudeChangePct: brentChangePct,
      us10YChangeBps,
      dxyChangePct,
      openingProbabilityScore: probabilityScore,
    };
  }

  /**
   * Computes Pearson product-moment correlation coefficient between two numeric return series.
   * Purpose: Core deterministic statistical correlation engine.
   * Inputs:  x, y equal-length return vectors (min length 5).
   * Outputs: Correlation bounded in [-1.0, 1.0], rounded to 4 decimals.
   * Edge cases: Returns 0 if arrays mismatch, too short, or zero variance.
   */
  calculatePearsonCorrelation(x: number[], y: number[]): number {
    if (!x || !y || x.length !== y.length || x.length < 5) return 0;
    const n = x.length;
    const meanX = x.reduce((a, b) => a + b, 0) / n;
    const meanY = y.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    const den = Math.sqrt(denX * denY);
    if (den === 0) return 0;
    return Math.max(-1.0, Math.min(1.0, Math.round((num / den) * 10000) / 10000));
  }

  /**
   * Computes OLS rolling beta of domestic return series against a global factor return series:
   *   beta = Cov(domestic, global) / Var(global)
   * Purpose: Quantifies directional sensitivity of Indian benchmarks to global risk factors.
   * Inputs:  domesticReturns, globalReturns equal-length numeric arrays (min length 5).
   * Outputs: Bounded beta in [-3.0, 3.0], rounded to 2 decimals.
   * Edge cases: Returns 0 if arrays mismatch, too short, or global variance is 0.
   */
  calculateRollingBeta(domesticReturns: number[], globalReturns: number[]): number {
    if (!domesticReturns || !globalReturns || domesticReturns.length !== globalReturns.length || domesticReturns.length < 5) {
      return 0;
    }
    const n = domesticReturns.length;
    const meanD = domesticReturns.reduce((a, b) => a + b, 0) / n;
    const meanG = globalReturns.reduce((a, b) => a + b, 0) / n;
    let cov = 0;
    let varG = 0;
    for (let i = 0; i < n; i++) {
      const dd = domesticReturns[i] - meanD;
      const dg = globalReturns[i] - meanG;
      cov += dd * dg;
      varG += dg * dg;
    }
    if (varG === 0) return 0;
    return Math.max(-3.0, Math.min(3.0, Number((cov / varG).toFixed(2))));
  }

  /**
   * Computes empirical 30D/90D/365D rolling correlations, 90D OLS beta, and 1-day lead-lag
   * classification directly from historical `golden_prices` series and persists into `market_correlation_matrix`.
   * Purpose: Eliminates stale static correlation matrices by computing real multi-horizon statistics at EOD.
   * Inputs:  Optional calculationDate (YYYY-MM-DD, defaults to today).
   * Outputs: { items: MarketCorrelationItem[], source: 'COMPUTED_LIVE' | 'BASELINE_PROXY', persistedCount: number }
   * Edge cases: Pairs with <10 aligned observations gracefully retain calibrated baseline priors.
   */
  async computeAndPersistCorrelationMatrix(
    calculationDate?: string
  ): Promise<{
    items: MarketCorrelationItem[];
    source: "COMPUTED_LIVE" | "BASELINE_PROXY";
    persistedCount: number;
  }> {
    const asOfDate = calculationDate || new Date().toISOString().split("T")[0];
    const baseline = this.getBaselineCorrelationMatrix();

    const pairSpecs: Array<{
      domesticSymbol: string;
      domesticIsins: string[];
      globalSymbol: string;
      globalIsins: string[];
      assetClass: MarketCorrelationItem["assetClass"];
      isYield?: boolean;
    }> = [
      { domesticSymbol: "NIFTY_50", domesticIsins: ["IDX_NIFTY_50"], globalSymbol: "^SPX", globalIsins: ["IDX_SP500"], assetClass: "EQUITY_INDEX" },
      { domesticSymbol: "NIFTY_IT", domesticIsins: ["IDX_NIFTY_IT"], globalSymbol: "^IXIC", globalIsins: ["IDX_NASDAQ"], assetClass: "EQUITY_INDEX" },
      { domesticSymbol: "NIFTY_50", domesticIsins: ["IDX_NIFTY_50"], globalSymbol: "BRENT_CRUDE", globalIsins: ["COMM_BRENT", "ICE_BRENT_USD"], assetClass: "COMMODITY" },
      { domesticSymbol: "NIFTY_50", domesticIsins: ["IDX_NIFTY_50"], globalSymbol: "DXY", globalIsins: ["DXY_INDEX", "FX_DXY"], assetClass: "CURRENCY" },
      { domesticSymbol: "NIFTY_BANK", domesticIsins: ["IDX_BANKNIFTY"], globalSymbol: "US10Y", globalIsins: ["YIELD_US_10Y"], assetClass: "SOVEREIGN_YIELD", isYield: true },
      { domesticSymbol: "NIFTY_SMALLCAP_100", domesticIsins: ["IDX_NIFTY_SMALLCAP_100", "IDX_NIFTY_50"], globalSymbol: "MSCI_EM", globalIsins: ["IDX_HANGSENG"], assetClass: "EQUITY_INDEX" },
      { domesticSymbol: "NIFTY_50", domesticIsins: ["IDX_NIFTY_50"], globalSymbol: "GOLD_USD", globalIsins: ["COMM_GOLD_USD", "COMEX_GOLD_USD"], assetClass: "COMMODITY" },
    ];

    try {
      const allIsins = Array.from(new Set(pairSpecs.flatMap((p) => [...p.domesticIsins, ...p.globalIsins])));
      const priceRes = await db.execute(sql`
        SELECT isin, price_date::text AS dt, price::numeric AS px
        FROM golden_prices
        WHERE isin IN (${sql.join(allIsins.map((i) => sql`${i}`), sql`, `)})
          AND price_date >= CURRENT_DATE - INTERVAL '400 days'
          AND price IS NOT NULL AND price::numeric > 0
        ORDER BY price_date ASC
      `);

      // Build ISIN -> Map<date, price>
      const seriesByIsin = new Map<string, Map<string, number>>();
      for (const r of priceRes.rows as Array<{ isin: string; dt: string; px: string }>) {
        const dt = String(r.dt).slice(0, 10);
        const px = Number.parseFloat(String(r.px));
        if (Number.isNaN(px) || px <= 0) continue;
        let map = seriesByIsin.get(r.isin);
        if (!map) {
          map = new Map<string, number>();
          seriesByIsin.set(r.isin, map);
        }
        map.set(dt, px);
      }

      const mergeSeries = (isins: string[]): Map<string, number> => {
        const merged = new Map<string, number>();
        for (const isin of isins) {
          const m = seriesByIsin.get(isin);
          if (!m) continue;
          for (const [d, v] of m) {
            if (!merged.has(d)) merged.set(d, v);
          }
        }
        return merged;
      };

      let empiricalPairsCount = 0;
      const computedItems: MarketCorrelationItem[] = [];

      for (const spec of pairSpecs) {
        const fallbackItem = baseline.find(
          (b) => b.domesticSymbol === spec.domesticSymbol && b.globalSymbol === spec.globalSymbol
        )!;
        const domMap = mergeSeries(spec.domesticIsins);
        const globMap = mergeSeries(spec.globalIsins);

        const commonDates = Array.from(domMap.keys())
          .filter((d) => globMap.has(d))
          .sort();

        if (commonDates.length < 11) {
          computedItems.push(fallbackItem);
          continue;
        }

        // Daily returns (or first-difference bps for sovereign yields)
        const domReturns: number[] = [];
        const globReturns: number[] = [];
        for (let i = 1; i < commonDates.length; i++) {
          const dPrev = domMap.get(commonDates[i - 1])!;
          const dCurr = domMap.get(commonDates[i])!;
          const gPrev = globMap.get(commonDates[i - 1])!;
          const gCurr = globMap.get(commonDates[i])!;
          const rDom = (dCurr - dPrev) / dPrev;
          const rGlob = spec.isYield ? (gCurr - gPrev) / 100 : (gCurr - gPrev) / gPrev;
          if (Number.isFinite(rDom) && Number.isFinite(rGlob)) {
            domReturns.push(rDom);
            globReturns.push(rGlob);
          }
        }

        if (domReturns.length < 10) {
          computedItems.push(fallbackItem);
          continue;
        }

        const sliceTail = (arr: number[], window: number) => arr.slice(Math.max(0, arr.length - window));
        const c30 = this.calculatePearsonCorrelation(sliceTail(domReturns, 30), sliceTail(globReturns, 30));
        const c90 = this.calculatePearsonCorrelation(sliceTail(domReturns, 90), sliceTail(globReturns, 90));
        const c365 = this.calculatePearsonCorrelation(sliceTail(domReturns, 365), sliceTail(globReturns, 365));
        const beta90 = this.calculateRollingBeta(sliceTail(domReturns, 90), sliceTail(globReturns, 90));

        // 1-day lead-lag test: compare |corr(dom_t, glob_{t-1})| vs |corr(dom_t, glob_t)|
        const domLeadSlice = sliceTail(domReturns, 90);
        const globLeadSlice = sliceTail(globReturns, 90);
        let leadLag: MarketCorrelationItem["leadLagRelationship"] = "CO_INTEGRATED";
        if (Math.abs(c90) < 0.25) {
          leadLag = "INDEPENDENT";
        } else if (domLeadSlice.length >= 10) {
          const laggedCorr = this.calculatePearsonCorrelation(
            domLeadSlice.slice(1),
            globLeadSlice.slice(0, globLeadSlice.length - 1)
          );
          if (Math.abs(laggedCorr) > Math.abs(c90) + 0.05) {
            leadLag = "GLOBAL_LEADS_DOMESTIC";
          }
        }

        let significance: MarketCorrelationItem["significance"] = "MODERATE";
        if (Math.abs(c90) < 0.3) significance = "DECOUPLED";
        else if (c90 >= 0.65) significance = "HIGH_POSITIVE";
        else if (c90 <= -0.55) significance = "HIGH_INVERSE";

        empiricalPairsCount += 1;
        computedItems.push({
          domesticSymbol: spec.domesticSymbol,
          globalSymbol: spec.globalSymbol,
          assetClass: spec.assetClass,
          correlation30D: c30,
          correlation90D: c90,
          correlation365D: c365,
          rollingBeta90D: beta90,
          leadLagRelationship: leadLag,
          significance,
        });
      }

      if (empiricalPairsCount >= 3) {
        const uniquePairs = Array.from(
          new Map(
            computedItems.map((item) => [
              `${item.domesticSymbol}:${item.globalSymbol}`,
              item,
            ]),
          ).values(),
        );
        let persistedCount = 0;
        if (uniquePairs.length > 0) {
          try {
            const pairValues = sql.join(
              uniquePairs.map(
                (item) => sql`(
                  ${asOfDate}, ${item.domesticSymbol}, ${item.globalSymbol},
                  ${item.correlation30D}, ${item.correlation90D}, ${item.correlation365D},
                  ${item.rollingBeta90D}, ${item.leadLagRelationship}, NOW(), ${this.engineVersion}
                )`,
              ),
              sql`, `,
            );
            await db.execute(sql`
              INSERT INTO market_correlation_matrix (
                calculation_date, domestic_symbol, global_symbol,
                correlation_30d, correlation_90d, correlation_365d,
                rolling_beta_90d, lead_lag_relationship, calculation_timestamp, engine_version
              ) VALUES ${pairValues}
              ON CONFLICT (calculation_date, domestic_symbol, global_symbol) DO UPDATE SET
                correlation_30d = EXCLUDED.correlation_30d,
                correlation_90d = EXCLUDED.correlation_90d,
                correlation_365d = EXCLUDED.correlation_365d,
                rolling_beta_90d = EXCLUDED.rolling_beta_90d,
                lead_lag_relationship = EXCLUDED.lead_lag_relationship,
                calculation_timestamp = NOW(),
                engine_version = EXCLUDED.engine_version;
            `);
            persistedCount = uniquePairs.length;
          } catch {
            // Non-fatal batch persistence warning
          }
        }
        return { items: computedItems, source: "COMPUTED_LIVE", persistedCount };
      }
    } catch (err: unknown) {
      logger.warn("[GMIE] Empirical correlation computation skipped; using calibrated baseline", {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return { items: baseline, source: "BASELINE_PROXY", persistedCount: 0 };
  }

  /**
   * Computes multi-horizon rolling correlations & beta vs Indian Benchmarks with explicit source provenance.
   */
  async computeCorrelationMatrixWithSource(): Promise<{
    items: MarketCorrelationItem[];
    source: "EMPIRICAL_DB" | "COMPUTED_LIVE" | "BASELINE_PROXY";
  }> {
    // 1. Attempt reading latest persisted empirical correlation matrix from DB (<= 7 days)
    try {
      const dbMatrix = await db.execute(sql`
        SELECT DISTINCT ON (domestic_symbol, global_symbol)
               domestic_symbol, global_symbol, correlation_30d, correlation_90d, correlation_365d,
               rolling_beta_90d, lead_lag_relationship
        FROM market_correlation_matrix
        WHERE calculation_date >= CURRENT_DATE - INTERVAL '7 days'
        ORDER BY domestic_symbol, global_symbol, calculation_date DESC
        LIMIT 10
      `);

      if (dbMatrix.rows.length >= 5) {
        const items = dbMatrix.rows.map((row) => {
          const r = row as Record<string, string | null>;
          const c30 = Number.parseFloat(r.correlation_30d || "0");
          const c90 = Number.parseFloat(r.correlation_90d || "0");
          const c365 = Number.parseFloat(r.correlation_365d || "0");
          const beta = Number.parseFloat(r.rolling_beta_90d || "1.0");

          let significance: MarketCorrelationItem["significance"] = "MODERATE";
          if (Math.abs(c90) < 0.3) significance = "DECOUPLED";
          else if (c90 >= 0.65) significance = "HIGH_POSITIVE";
          else if (c90 <= -0.55) significance = "HIGH_INVERSE";

          const domesticSymbol = String(r.domestic_symbol);
          const globalSymbol = String(r.global_symbol);
          let assetClass: MarketCorrelationItem["assetClass"] = "EQUITY_INDEX";
          if (globalSymbol.includes("CRUDE") || globalSymbol.includes("GOLD")) assetClass = "COMMODITY";
          else if (globalSymbol.includes("DXY")) assetClass = "CURRENCY";
          else if (globalSymbol.includes("10Y")) assetClass = "SOVEREIGN_YIELD";

          return {
            domesticSymbol,
            globalSymbol,
            assetClass,
            correlation30D: Math.max(-1.0, Math.min(1.0, c30)),
            correlation90D: Math.max(-1.0, Math.min(1.0, c90)),
            correlation365D: Math.max(-1.0, Math.min(1.0, c365)),
            rollingBeta90D: Math.round(beta * 100) / 100,
            leadLagRelationship: (r.lead_lag_relationship as MarketCorrelationItem["leadLagRelationship"]) || "GLOBAL_LEADS_DOMESTIC",
            significance,
          };
        });
        return { items, source: "EMPIRICAL_DB" };
      }
    } catch {
      // Fall through to live golden_prices computation
    }

    // 2. Compute live from golden_prices history and persist
    const liveComputed = await this.computeAndPersistCorrelationMatrix();
    return { items: liveComputed.items, source: liveComputed.source };
  }

  /**
   * Computes multi-horizon rolling correlations & beta vs Indian Benchmarks.
   * Leverages persisted statistical records from market_correlation_matrix where available,
   * computes live Pearson & OLS beta from golden_prices when absent, and falls back to calibrated priors.
   */
  async computeCorrelationMatrix(): Promise<MarketCorrelationItem[]> {
    const result = await this.computeCorrelationMatrixWithSource();
    return result.items;
  }

  /**
   * Calibrated empirical baseline correlation priors (used only when < 10 aligned DB price dates exist).
   */
  private getBaselineCorrelationMatrix(): MarketCorrelationItem[] {
    return [
      {
        domesticSymbol: "NIFTY_50",
        globalSymbol: "^SPX",
        assetClass: "EQUITY_INDEX",
        correlation30D: 0.38,
        correlation90D: 0.44,
        correlation365D: 0.62,
        rollingBeta90D: 0.68,
        leadLagRelationship: "GLOBAL_LEADS_DOMESTIC",
        significance: "MODERATE",
      },
      {
        domesticSymbol: "NIFTY_IT",
        globalSymbol: "^IXIC",
        assetClass: "EQUITY_INDEX",
        correlation30D: 0.72,
        correlation90D: 0.78,
        correlation365D: 0.84,
        rollingBeta90D: 1.12,
        leadLagRelationship: "GLOBAL_LEADS_DOMESTIC",
        significance: "HIGH_POSITIVE",
      },
      {
        domesticSymbol: "NIFTY_50",
        globalSymbol: "BRENT_CRUDE",
        assetClass: "COMMODITY",
        correlation30D: -0.62,
        correlation90D: -0.58,
        correlation365D: -0.66,
        rollingBeta90D: -0.42,
        leadLagRelationship: "CO_INTEGRATED",
        significance: "HIGH_INVERSE",
      },
      {
        domesticSymbol: "NIFTY_50",
        globalSymbol: "DXY",
        assetClass: "CURRENCY",
        correlation30D: -0.68,
        correlation90D: -0.71,
        correlation365D: -0.74,
        rollingBeta90D: -0.55,
        leadLagRelationship: "GLOBAL_LEADS_DOMESTIC",
        significance: "HIGH_INVERSE",
      },
      {
        domesticSymbol: "NIFTY_BANK",
        globalSymbol: "US10Y",
        assetClass: "SOVEREIGN_YIELD",
        correlation30D: -0.42,
        correlation90D: -0.48,
        correlation365D: -0.52,
        rollingBeta90D: -0.38,
        leadLagRelationship: "CO_INTEGRATED",
        significance: "MODERATE",
      },
      {
        domesticSymbol: "NIFTY_SMALLCAP_100",
        globalSymbol: "MSCI_EM",
        assetClass: "EQUITY_INDEX",
        correlation30D: 0.22,
        correlation90D: 0.28,
        correlation365D: 0.41,
        rollingBeta90D: 0.45,
        leadLagRelationship: "INDEPENDENT",
        significance: "DECOUPLED",
      },
      {
        domesticSymbol: "NIFTY_50",
        globalSymbol: "GOLD_USD",
        assetClass: "COMMODITY",
        correlation30D: 0.12,
        correlation90D: -0.15,
        correlation365D: 0.08,
        rollingBeta90D: 0.05,
        leadLagRelationship: "INDEPENDENT",
        significance: "DECOUPLED",
      },
    ];
  }

  /**
   * Calculates the India Decoupling Score (IDI, bounded [-2.0, +3.5] standard deviations).
   * Purpose: Quantifies domestic liquidity resilience and empirical correlation decay vs global risk anchors.
   * Inputs:  flows, transmission, correlation matrix, optional 60D empirical flow baseline { meanCr, stdDevCr }.
   * Outputs: Deterministic IDI score rounded to 2 decimals.
   * Edge cases: Uses calibrated default dispersion (mean=0, std=1800 Cr) when historical DB baseline is absent.
   */
  calculateDecouplingScore(
    flows: CapitalFlowsSnapshot,
    transmission: OvernightTransmission,
    matrix: MarketCorrelationItem[],
    flowBaseline?: { meanCr: number; stdDevCr: number; sampleSize?: number }
  ): number {
    const meanCr = flowBaseline?.meanCr ?? 0;
    const stdDevCr = Math.max(250, flowBaseline?.stdDevCr ?? 1800);

    // 1. Domestic Institutional Absorption (IAR) contribution
    const absorptionContribution = Math.min(1.8, Math.max(-1.0, (flows.diiAbsorptionRatio - 1.0) * 0.75));

    // 2. Standardized Effective Flow Z-Score contribution: Z = (Flow - mean) / std
    const flowZScore = Math.max(-1.5, Math.min(1.5, (flows.effectiveFlowCr - meanCr) / stdDevCr));
    const flowZContribution = flowZScore * 0.35;

    // 3. Empirical Correlation Decay (Nifty 50 vs ^SPX: 365D norm minus 30D short-term correlation)
    const spxPair = matrix.find((m) => m.domesticSymbol === "NIFTY_50" && m.globalSymbol === "^SPX");
    const corrDecay = spxPair ? spxPair.correlation365D - spxPair.correlation30D : 0;
    const corrDecayContribution = Math.max(-0.5, Math.min(0.6, corrDecay * 1.5));

    // 4. Overnight GIFT Nifty pre-market spread contribution
    const spreadContribution =
      transmission.giftNiftySpreadBps > 0
        ? Math.min(0.5, 0.25 + transmission.giftNiftySpreadBps / 150)
        : Math.max(-0.5, -0.25 + transmission.giftNiftySpreadBps / 150);

    // 5. Structural FDI retention ballast
    const fdiContribution = flows.fdiRetentionRatePct > 70 ? 0.25 : 0.0;

    const rawScore = 1.0 + absorptionContribution + flowZContribution + corrDecayContribution + spreadContribution + fdiContribution;
    return Number(Math.max(-2.0, Math.min(3.5, rawScore)).toFixed(2));
  }

  /**
   * Classifies the overall macroeconomic regime.
   */
  classifyMacroRegime(
    flows: CapitalFlowsSnapshot,
    transmission: OvernightTransmission,
    decouplingScore: number
  ): "GLOBAL_RISK_ON" | "GLOBAL_RISK_OFF" | "DOMESTIC_DECOUPLING" | "LIQUIDITY_CONTRACTION" {
    if (decouplingScore >= 1.5 && flows.diiAbsorptionRatio >= 1.2) {
      return "DOMESTIC_DECOUPLING";
    }
    if (transmission.nasdaqChangePct > 0.7 && flows.effectiveFlowCr > 500) {
      return "GLOBAL_RISK_ON";
    }
    if (flows.fedNetLiquidityUsdBn < 6000 || transmission.dxyChangePct > 0.5) {
      return "LIQUIDITY_CONTRACTION";
    }
    return "GLOBAL_RISK_OFF";
  }

  /**
   * Builds regime-dynamic, beta-parameterized payloads for FintekPro's downstream quantitative engines.
   * Purpose: Eliminates static quant views by tying Black-Litterman views, VIX ratios, and tail-risk stress
   *          impacts directly to live macro regimes, sovereign yields, and empirical rolling betas.
   * Inputs:  macroRegime, decouplingScore, flows, correlation matrix, optional live market context.
   * Outputs: DownstreamEngineFeeds (deterministic for identical inputs).
   */
  buildEngineFeeds(
    macroRegime: "GLOBAL_RISK_ON" | "GLOBAL_RISK_OFF" | "DOMESTIC_DECOUPLING" | "LIQUIDITY_CONTRACTION",
    decouplingScore: number,
    flows: CapitalFlowsSnapshot,
    matrix: MarketCorrelationItem[],
    liveContext?: {
      cboeVix?: number;
      indiaVix?: number;
      india10YYield?: number;
      us10YYield?: number;
      brentPriceUsd?: number;
      confidenceScore?: number;
      flowBaseline?: { meanCr: number; stdDevCr: number; sampleSize?: number };
    }
  ): DownstreamEngineFeeds {
    const cboeVix = liveContext?.cboeVix && liveContext.cboeVix > 0 ? liveContext.cboeVix : 15.2;
    const indiaVix = liveContext?.indiaVix && liveContext.indiaVix > 0 ? liveContext.indiaVix : 12.8;
    const globalVolatilityRatio = Number((cboeVix / Math.max(5, indiaVix)).toFixed(2));
    const india10Y = liveContext?.india10YYield && liveContext.india10YYield > 0 ? liveContext.india10YYield : 6.79;
    const us10Y = liveContext?.us10YYield && liveContext.us10YYield > 0 ? liveContext.us10YYield : 4.45;
    const currentBrent = liveContext?.brentPriceUsd && liveContext.brentPriceUsd > 0 ? liveContext.brentPriceUsd : 76.0;
    const confidenceScore = liveContext?.confidenceScore ?? 84;

    // 1. AIRegimeDetectionEngine feed (live Cboe VIX / India VIX ratio)
    const aiRegimeFeed = {
      macroRegime,
      indiaDecouplingScore: decouplingScore,
      globalVolatilityRatio,
      cboeVix: Number(cboeVix.toFixed(2)),
      indiaVix: Number(indiaVix.toFixed(2)),
      foreignFlowSentiment: flows.institutionalSentiment,
    };

    // 2. Regime-Dynamic BlackLittermanEngine views vector Q
    const regimeDelta: Record<
      typeof macroRegime,
      { largeCap: number; midCap: number; usTech: number; gold: number; debt: number; confShift: number }
    > = {
      DOMESTIC_DECOUPLING: { largeCap: +1.4, midCap: +2.0, usTech: -0.8, gold: +0.6, debt: -0.2, confShift: +0.04 },
      GLOBAL_RISK_ON: { largeCap: +1.8, midCap: +2.4, usTech: +2.2, gold: -1.4, debt: -0.4, confShift: +0.06 },
      LIQUIDITY_CONTRACTION: { largeCap: -2.8, midCap: -4.0, usTech: -2.5, gold: +2.4, debt: +0.9, confShift: -0.06 },
      GLOBAL_RISK_OFF: { largeCap: -3.5, midCap: -5.2, usTech: -3.0, gold: +3.2, debt: +1.2, confShift: -0.08 },
    };
    const d = regimeDelta[macroRegime];
    const decouplingLift = Number((Math.max(-1.0, Math.min(1.5, decouplingScore * 0.35))).toFixed(2));
    const clampConf = (c: number) => Number(Math.max(0.45, Math.min(0.95, c)).toFixed(2));
    const round1 = (v: number) => Number(v.toFixed(1));

    const blackLittermanFeed = {
      viewsVectorQ: [
        {
          asset: "DOMESTIC_EQUITY_LARGE_CAP",
          expectedExcessReturnPct: round1(10.0 + d.largeCap + decouplingLift),
          confidence: clampConf(0.78 + d.confShift),
        },
        {
          asset: "DOMESTIC_EQUITY_MIDCAP",
          expectedExcessReturnPct: round1(11.8 + d.midCap + decouplingLift * 1.2),
          confidence: clampConf(0.70 + d.confShift),
        },
        {
          asset: "US_TECH_EQUITY",
          expectedExcessReturnPct: round1(10.2 + d.usTech - Math.max(0, (us10Y - 4.25) * 1.5)),
          confidence: clampConf(0.66 + d.confShift * 0.5),
        },
        {
          asset: "SOVEREIGN_GOLD_BONDS",
          expectedExcessReturnPct: round1(6.8 + d.gold),
          confidence: clampConf(0.84 - d.confShift * 0.5),
        },
        {
          asset: "SHORT_TERM_CORPORATE_DEBT",
          expectedExcessReturnPct: round1(india10Y + 0.6 + d.debt),
          confidence: clampConf(0.92),
        },
      ],
      recommendedAssetTilts:
        macroRegime === "DOMESTIC_DECOUPLING"
          ? { Domestic_Equities: 5, US_Equities: -2, Sovereign_Gold: 2, Fixed_Income: -5 }
          : macroRegime === "GLOBAL_RISK_ON"
            ? { Domestic_Equities: 4, US_Equities: 4, Sovereign_Gold: -3, Fixed_Income: -5 }
            : { Domestic_Equities: -4, US_Equities: -3, Sovereign_Gold: 5, Fixed_Income: 2 },
    };

    // 3. Empirical Beta-Parameterized TailRiskStressEngine feed
    const brentBeta = Math.abs(
      matrix.find((m) => m.domesticSymbol === "NIFTY_50" && m.globalSymbol === "BRENT_CRUDE")?.rollingBeta90D ?? -0.42
    );
    const us10YBeta = Math.abs(
      matrix.find((m) => m.domesticSymbol === "NIFTY_BANK" && m.globalSymbol === "US10Y")?.rollingBeta90D ?? -0.38
    );
    const absorptionBuffer = Math.min(0.35, Math.max(0, (flows.diiAbsorptionRatio - 1.0) * 0.15));

    const crudeShockTarget = Math.max(105, Math.round(currentBrent * 1.45));
    const crudePctJump = (crudeShockTarget - currentBrent) / Math.max(40, currentBrent);
    const crudeShockImpact = Number(
      (-Math.min(18, Math.max(4.5, crudePctJump * brentBeta * 36 * (1 - absorptionBuffer)))).toFixed(1)
    );

    const yieldShockTarget = Number(Math.max(5.15, us10Y + 0.75).toFixed(2));
    const yieldShockDeltaPct = yieldShockTarget - us10Y;
    const fedDeleverageImpact = Number(
      (-Math.min(14, Math.max(3.5, yieldShockDeltaPct * us10YBeta * 19 * (1 - absorptionBuffer)))).toFixed(1)
    );

    const deepeningTargetCrude = Math.min(72, Math.round(currentBrent * 0.9));
    const deepeningUpside = Number(
      Math.min(14, Math.max(5.5, 6.8 + Math.max(0, decouplingScore) * 0.9)).toFixed(1)
    );

    const tailRiskStressFeed = {
      scenarios: [
        {
          name: `Global Crude Oil Shock ($${crudeShockTarget} Brent + INR Stress)`,
          parameters: { crudePriceUsd: crudeShockTarget, fiiOutflowCr: 45000, us10YYieldPct: Number((us10Y + 0.4).toFixed(2)) },
          projectedNiftyImpactPct: crudeShockImpact,
        },
        {
          name: "US Federal Reserve Rapid Balance Sheet De-leveraging",
          parameters: { crudePriceUsd: Math.round(currentBrent), fiiOutflowCr: 28000, us10YYieldPct: yieldShockTarget },
          projectedNiftyImpactPct: fedDeleverageImpact,
        },
        {
          name: "Domestic Capital Deepening Super-Cycle",
          parameters: { crudePriceUsd: deepeningTargetCrude, fiiOutflowCr: -15000, us10YYieldPct: Number(Math.max(3.5, us10Y - 0.35).toFixed(2)) },
          projectedNiftyImpactPct: deepeningUpside,
        },
      ],
    };

    // 4. FIISectorSignal & Screener feed
    const screenerSectorSignalFeed = {
      overweightSectors: flows.fiiFavoredSectors,
      underweightSectors: flows.fiiPrunedSectors,
      topInflowDriver: `Domestic Institutional Flows (DII Net: ₹${flows.diiCashNetCr.toFixed(0)} Cr, Absorption: ${flows.diiAbsorptionRatio}x, AMFI Structural SIP Base)`,
    };

    // 5. FASP-AI Decision Support explainability (with confidence score & SEBI disclosure)
    const spxPair = matrix.find((m) => m.domesticSymbol === "NIFTY_50" && m.globalSymbol === "^SPX");
    const corrDecayStr = spxPair
      ? `SPX Corr Decay: ${(spxPair.correlation365D - spxPair.correlation30D).toFixed(2)} (365D=${spxPair.correlation365D} -> 30D=${spxPair.correlation30D})`
      : "SPX Corr Decay: Baseline";
    const flowStatsStr = liveContext?.flowBaseline?.sampleSize
      ? `60D Flow μ=₹${liveContext.flowBaseline.meanCr.toFixed(0)} Cr, σ=₹${liveContext.flowBaseline.stdDevCr.toFixed(0)} Cr (n=${liveContext.flowBaseline.sampleSize})`
      : "Flow Dispersion: Calibrated σ=₹1800 Cr";

    const faspAdvisoryFeed = {
      engine_version: this.engineVersion,
      calculation_timestamp: new Date().toISOString(),
      confidence_score: confidenceScore,
      macroSummary: `Indian markets are operating under ${macroRegime} conditions with an India Decoupling Score of ${decouplingScore}σ and Cboe/India VIX ratio of ${globalVolatilityRatio}x. Domestic institutional absorption ratio stands at ${flows.diiAbsorptionRatio}x.`,
      factorsConsidered: [
        "FII cash net vs DII absorption ratio (IAR)",
        "Standardized 60D Effective Flow Z-Score",
        "Empirical 30D vs 365D Nifty-SPX rolling correlation decay",
        "Live Cboe VIX / India VIX volatility surface ratio",
        "GIFT Nifty pre-market spread & US Fed Net Liquidity",
      ],
      formulaApplied: "Effective Flow = FII + 0.3*DII; IDI = 1.0 + f(IAR) + 0.35*Z_Flow + 1.5*(ρ_365D - ρ_30D) + f(GIFT_Spread) + f(FDI)",
      intermediateSteps: `FII: ₹${flows.fiiCashNetCr} Cr, DII: ₹${flows.diiCashNetCr} Cr -> Effective Flow: ₹${flows.effectiveFlowCr.toFixed(2)} Cr (${flowStatsStr}); Absorption: ${flows.diiAbsorptionRatio}x; ${corrDecayStr}; VIX Ratio: ${cboeVix.toFixed(1)}/${indiaVix.toFixed(1)}=${globalVolatilityRatio}x.`,
      disclaimer: GMIE_SEBI_DISCLAIMER,
    };

    return {
      aiRegimeFeed,
      blackLittermanFeed,
      tailRiskStressFeed,
      screenerSectorSignalFeed,
      faspAdvisoryFeed,
    };
  }

  /**
   * Persists the generated intelligence signal to the database for full regulatory auditability.
   */
  private async persistSignalAudit(report: ComprehensiveIntelligenceReport): Promise<void> {
    try {
      const today = report.calculation_timestamp.split("T")[0];
      await db.execute(sql`
        INSERT INTO global_intelligence_signals (
          signal_date,
          macro_regime,
          india_decoupling_score,
          institutional_sentiment,
          overnight_bias,
          recommended_asset_tilts,
          explainability
        ) VALUES (
          ${today},
          ${report.macroRegime},
          ${report.indiaDecouplingScore},
          ${report.capitalFlows.institutionalSentiment},
          ${report.overnightTransmission.overnightBias},
          ${JSON.stringify(report.engineFeeds.blackLittermanFeed.recommendedAssetTilts)},
          ${JSON.stringify(report.engineFeeds.faspAdvisoryFeed)}
        )
        ON CONFLICT DO NOTHING;
      `);
    } catch (err: unknown) {
      logger.warn("[GMIE] Database write-back skipped", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Persists an immutable daily GMIE snapshot into global_market_intelligence_snapshots
   * for point-in-time backtesting and SEBI RIA audit replay.
   */
  private async persistGmieSnapshot(
    report: ComprehensiveIntelligenceReport,
    source: "api" | "system" | "cron" = "system"
  ): Promise<void> {
    try {
      await this.ensureHistoryTables();
      const snapshotDate = report.calculation_timestamp.split("T")[0];
      await db.execute(sql`
        INSERT INTO global_market_intelligence_snapshots (
          snapshot_date, engine_version, macro_regime, india_decoupling_score,
          dii_absorption_ratio, global_volatility_ratio, overnight_bias,
          correlation_source, live_feed_ratio, data_provenance, report_payload, source, updated_at
        ) VALUES (
          ${snapshotDate}, ${report.engine_version}, ${report.macroRegime}, ${report.indiaDecouplingScore},
          ${report.capitalFlows.diiAbsorptionRatio}, ${report.engineFeeds.aiRegimeFeed.globalVolatilityRatio},
          ${report.overnightTransmission.overnightBias}, ${report.dataProvenance.correlationSource},
          ${report.dataProvenance.liveFeedRatio}, ${report.dataProvenance.overall},
          ${JSON.stringify(report)}::jsonb, ${source}, NOW()
        )
        ON CONFLICT (snapshot_date) DO UPDATE SET
          macro_regime = EXCLUDED.macro_regime,
          india_decoupling_score = EXCLUDED.india_decoupling_score,
          dii_absorption_ratio = EXCLUDED.dii_absorption_ratio,
          global_volatility_ratio = EXCLUDED.global_volatility_ratio,
          overnight_bias = EXCLUDED.overnight_bias,
          correlation_source = EXCLUDED.correlation_source,
          live_feed_ratio = EXCLUDED.live_feed_ratio,
          data_provenance = EXCLUDED.data_provenance,
          report_payload = EXCLUDED.report_payload,
          source = EXCLUDED.source,
          updated_at = NOW();
      `);
    } catch (err: unknown) {
      logger.debug("[GMIE] PIT snapshot persistence skipped", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Retrieves point-in-time historical GMIE snapshots for trend analysis and lookahead-free backtesting.
   * Inputs:  days (lookback window, clamped 1..365), page (1-based), limit (1..100).
   * Outputs: { snapshots: GmieHistoricalSnapshot[], total: number, page: number, limit: number }
   */
  async getHistoricalSnapshots(
    days = 30,
    page = 1,
    limit = 30
  ): Promise<{ snapshots: GmieHistoricalSnapshot[]; total: number; page: number; limit: number }> {
    const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const safePage = Math.max(1, Math.floor(page));
    const offset = (safePage - 1) * safeLimit;

    try {
      await this.ensureHistoryTables();
      const [rowsRes, countRes] = await Promise.all([
        db.execute(sql`
          SELECT snapshot_date::text AS snapshot_date, engine_version, macro_regime,
                 india_decoupling_score, dii_absorption_ratio, global_volatility_ratio,
                 overnight_bias, correlation_source, live_feed_ratio, data_provenance, created_at
          FROM global_market_intelligence_snapshots
          WHERE snapshot_date >= CURRENT_DATE - (${safeDays} || ' days')::INTERVAL
          ORDER BY snapshot_date DESC
          LIMIT ${safeLimit} OFFSET ${offset}
        `),
        db.execute(sql`
          SELECT COUNT(*)::int AS total
          FROM global_market_intelligence_snapshots
          WHERE snapshot_date >= CURRENT_DATE - (${safeDays} || ' days')::INTERVAL
        `),
      ]);

      const snapshots: GmieHistoricalSnapshot[] = (rowsRes.rows as Array<Record<string, unknown>>).map((r) => ({
        snapshotDate: String(r.snapshot_date).slice(0, 10),
        engineVersion: String(r.engine_version),
        macroRegime: String(r.macro_regime),
        indiaDecouplingScore: Number.parseFloat(String(r.india_decoupling_score ?? "0")),
        diiAbsorptionRatio: Number.parseFloat(String(r.dii_absorption_ratio ?? "1")),
        globalVolatilityRatio: Number.parseFloat(String(r.global_volatility_ratio ?? "1.18")),
        overnightBias: String(r.overnight_bias),
        correlationSource: String(r.correlation_source),
        liveFeedRatio: Number.parseFloat(String(r.live_feed_ratio ?? "0")),
        dataProvenance: String(r.data_provenance),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));

      const total = Number((countRes.rows[0] as { total?: number } | undefined)?.total ?? snapshots.length);
      return { snapshots, total, page: safePage, limit: safeLimit };
    } catch {
      return { snapshots: [], total: 0, page: safePage, limit: safeLimit };
    }
  }

  /**
   * Evaluates granular, country-by-country global market intelligence across 4 systemic tiers:
   * Tier 1: Global Anchors (US, China, Japan)
   * Tier 2: Emerging Market & Tech Hardware Peers (Taiwan, South Korea, Brazil)
   * Tier 3: European Export & Demand Markets (Germany, UK)
   * Tier 4: Energy & Inward Remittance Hubs (Saudi Arabia / GCC)
   * Overlays live GPE global indices, live CCIL/FRED/golden_prices 10Y yields, canonical CBPR rates,
   * and empirical rolling correlations/betas; persists to global_market_indices + PIT country history.
   */
  async evaluateCountryIntelligence(
    correlationMatrix?: MarketCorrelationItem[],
    sharedGpeSnapshot?: Awaited<ReturnType<GlobalMarketIntelligenceEngine["fetchGpeSnapshotSafe"]>>
  ): Promise<CountryMarketIntelligence[]> {
    // Dynamically retrieve live Indian/US/DE/GB/JP sovereign yields, CBPR rates, and GPE global equity indices
    let liveIndia10Y = 7.35;
    let liveUs10Y = 4.45;
    let liveJp10Y = 1.45;
    let liveDe10Y = 2.35;
    let liveGb10Y = 4.42;
    let fedRate = 3.875;
    let bojRate = 1.25;
    let ecbRate = 2.50;
    let boeRate = 4.00;

    const liveIndices = new Map<string, { price: number; changePct1D: number }>();

    const [ccilRes, cbRatesRes, fredRes, gpeRes, yieldsDbRes] = await Promise.allSettled([
      this.withTimeout(
        (async () => {
          const { ccilMarketService } = await import("../ccil-market-service");
          return ccilMarketService.getSovereignBenchmarks();
        })(),
        1200
      ),
      this.withTimeout(
        (async () => {
          const { centralBankPolicyService } = await import("./central-bank-policy-service");
          return centralBankPolicyService.getAllActiveRates();
        })(),
        1200
      ),
      this.withTimeout(
        (async () => {
          const { fredCommodityService } = await import("../fred-commodity-service");
          return fredCommodityService.getCommodityAndMacroSnapshot(false);
        })(),
        1200
      ),
      sharedGpeSnapshot !== undefined ? Promise.resolve(sharedGpeSnapshot) : this.fetchGpeSnapshotSafe(1200),
      this.withTimeout(
        db.execute(sql`
          SELECT DISTINCT ON (isin) isin, price::numeric AS px
          FROM golden_prices
          WHERE isin IN ('YIELD_JP_10Y', 'YIELD_DE_10Y', 'YIELD_GB_10Y', 'YIELD_US_10Y')
            AND price IS NOT NULL AND price::numeric > 0
          ORDER BY isin, price_date DESC, updated_at DESC
        `),
        1200
      ),
    ]);

    if (ccilRes.status === "fulfilled" && ccilRes.value) {
      const tenYearYield = ccilRes.value.data?.sovereignYields?.find((y) => y.tenor === "10Y")?.yieldPercent;
      if (tenYearYield && tenYearYield > 0) liveIndia10Y = tenYearYield;
    }
    if (cbRatesRes.status === "fulfilled" && cbRatesRes.value) {
      if (cbRatesRes.value.FED?.policyRatePct) fedRate = cbRatesRes.value.FED.policyRatePct;
      if (cbRatesRes.value.BOJ?.policyRatePct) bojRate = cbRatesRes.value.BOJ.policyRatePct;
      if (cbRatesRes.value.ECB?.policyRatePct) ecbRate = cbRatesRes.value.ECB.policyRatePct;
      if (cbRatesRes.value.BOE?.policyRatePct) boeRate = cbRatesRes.value.BOE.policyRatePct;
    }
    if (fredRes.status === "fulfilled" && fredRes.value?.us10YTreasury?.yieldPercent && fredRes.value.us10YTreasury.yieldPercent > 0) {
      liveUs10Y = fredRes.value.us10YTreasury.yieldPercent;
    }
    if (yieldsDbRes.status === "fulfilled" && yieldsDbRes.value) {
      for (const row of yieldsDbRes.value.rows as Array<{ isin: string; px: string }>) {
        const v = Number.parseFloat(String(row.px));
        if (Number.isNaN(v) || v <= 0) continue;
        if (row.isin === "YIELD_JP_10Y") liveJp10Y = v;
        if (row.isin === "YIELD_DE_10Y") liveDe10Y = v;
        if (row.isin === "YIELD_GB_10Y") liveGb10Y = v;
        if (row.isin === "YIELD_US_10Y" && liveUs10Y === 4.45) liveUs10Y = v;
      }
    }
    if (gpeRes.status === "fulfilled" && gpeRes.value?.indices?.global) {
      for (const idx of gpeRes.value.indices.global) {
        if (idx.isin && idx.price > 0) {
          liveIndices.set(idx.isin, {
            price: Number(idx.price.toFixed(2)),
            changePct1D: Number((idx.changePercent ?? 0).toFixed(2)),
          });
        }
      }
    }

    const spxLive = liveIndices.get("IDX_SP500");
    const n225Live = liveIndices.get("IDX_NIKKEI225");
    const daxLive = liveIndices.get("IDX_DAX40");
    const ftseLive = liveIndices.get("IDX_FTSE100");
    const hsiLive = liveIndices.get("IDX_HANGSENG");

    const spxCorr = correlationMatrix?.find((m) => m.domesticSymbol === "NIFTY_50" && m.globalSymbol === "^SPX");
    const spreadVsIndiaBps = (foreignYield: number) => Math.round((liveIndia10Y - foreignYield) * 100);

    const countryProfiles: CountryMarketIntelligence[] = [
      {
        countryCode: "US",
        countryName: "United States",
        region: "NORTH_AMERICA",
        tier: "TIER_1_GLOBAL_ANCHOR",
        dataProvenance: spxLive ? "LIVE" : "PARTIAL_LIVE",
        macro: {
          centralBankPolicyRate: fedRate,
          sovereignYield10Y: liveUs10Y,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(liveUs10Y),
          macroStatus: "EXPANSION",
          inflationTrend: "Moderating toward 2.4% core PCE",
        },
        markets: {
          benchmarkIndex: "S&P 500 (^SPX)",
          lastClose: spxLive?.price ?? 5880.2,
          changePct1D: spxLive?.changePct1D ?? 0.42,
          changePctYtd: 24.8,
          peRatio: 26.8,
          correlationWithNifty90D: spxCorr?.correlation90D ?? 0.44,
          rollingBetaVsNifty: spxCorr?.rollingBeta90D ?? 0.68,
          fiiAllocationStance: "STRONG_OVERWEIGHT",
        },
        indiaImpactTransmission: {
          transmissionType: "COST_OF_CAPITAL_ANCHOR",
          impactOnIndia: "TAILWIND",
          keyRationale: "Fed monetary policy and US 10Y yield anchor the global cost of capital. Stable US growth supports discretionary demand for Indian IT outsourcing titan earnings.",
        },
      },
      {
        countryCode: "CN",
        countryName: "China",
        region: "EMERGING_MARKETS",
        tier: "TIER_1_GLOBAL_ANCHOR",
        dataProvenance: hsiLive ? "PARTIAL_LIVE" : "STATIC_PROXY",
        macro: {
          centralBankPolicyRate: 3.10,
          sovereignYield10Y: 2.12,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(2.12),
          macroStatus: "STIMULUS_PIVOT",
          inflationTrend: "Deflationary pressure near 0.4% CPI",
        },
        markets: {
          benchmarkIndex: hsiLive ? "Hang Seng / China Proxy (HSI)" : "Shanghai Composite (SHCOMP)",
          lastClose: hsiLive?.price ?? 3380.5,
          changePct1D: hsiLive?.changePct1D ?? -0.28,
          changePctYtd: 12.4,
          peRatio: 12.8,
          correlationWithNifty90D: 0.18,
          rollingBetaVsNifty: 0.25,
          fiiAllocationStance: "NEUTRAL",
        },
        indiaImpactTransmission: {
          transmissionType: "COMPETITIVE_FLOW_ROTATION",
          impactOnIndia: "HEADWIND",
          keyRationale: "Primary competitor for foreign emerging market ETF allocations. Aggressive fiscal/monetary stimulus in Beijing prompts short-term tactical 'Sell India, Buy China' reallocation.",
        },
      },
      {
        countryCode: "JP",
        countryName: "Japan",
        region: "ASIA_PACIFIC",
        tier: "TIER_1_GLOBAL_ANCHOR",
        dataProvenance: n225Live ? "LIVE" : "PARTIAL_LIVE",
        macro: {
          centralBankPolicyRate: bojRate,
          sovereignYield10Y: liveJp10Y,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(liveJp10Y),
          macroStatus: "EXPANSION",
          inflationTrend: "Sustained above 2.5% BOJ target",
        },
        markets: {
          benchmarkIndex: "Nikkei 225 (^N225)",
          lastClose: n225Live?.price ?? 39400.0,
          changePct1D: n225Live?.changePct1D ?? 0.15,
          changePctYtd: 18.2,
          peRatio: 16.4,
          correlationWithNifty90D: 0.35,
          rollingBetaVsNifty: 0.48,
          fiiAllocationStance: "MODERATE_OVERWEIGHT",
        },
        indiaImpactTransmission: {
          transmissionType: "YEN_CARRY_LIQUIDITY_BUFFER",
          impactOnIndia: "NEUTRAL",
          keyRationale: "BOJ interest rate normalization tripwire. Sharp Yen appreciation triggers global leveraged carry-trade unwinding, impacting emerging market liquidity.",
        },
      },
      {
        countryCode: "TW",
        countryName: "Taiwan",
        region: "ASIA_PACIFIC",
        tier: "TIER_2_TECH_EM_PEER",
        dataProvenance: "STATIC_PROXY",
        macro: {
          centralBankPolicyRate: 2.00,
          sovereignYield10Y: 1.55,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(1.55),
          macroStatus: "EXPANSION",
          inflationTrend: "Controlled near 2.1% CPI",
        },
        markets: {
          benchmarkIndex: "Taiwan Weighted (TWII)",
          lastClose: 23200.0,
          changePct1D: 0.65,
          changePctYtd: 29.5,
          peRatio: 21.2,
          correlationWithNifty90D: 0.52,
          rollingBetaVsNifty: 0.85,
          fiiAllocationStance: "STRONG_OVERWEIGHT",
        },
        indiaImpactTransmission: {
          transmissionType: "TECH_CYCLE_LEAD",
          impactOnIndia: "TAILWIND",
          keyRationale: "Taiwan semiconductor foundry capacity (TSMC) leads the global AI hardware cycle by 3-6 months, validating positive capex momentum for Indian technology supply chains.",
        },
      },
      {
        countryCode: "KR",
        countryName: "South Korea",
        region: "ASIA_PACIFIC",
        tier: "TIER_2_TECH_EM_PEER",
        dataProvenance: "STATIC_PROXY",
        macro: {
          centralBankPolicyRate: 3.25,
          sovereignYield10Y: 3.05,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(3.05),
          macroStatus: "EXPANSION",
          inflationTrend: "Cooling to 1.8% CPI",
        },
        markets: {
          benchmarkIndex: "KOSPI (^KS11)",
          lastClose: 2580.0,
          changePct1D: -0.12,
          changePctYtd: -2.8,
          peRatio: 14.2,
          correlationWithNifty90D: 0.45,
          rollingBetaVsNifty: 0.62,
          fiiAllocationStance: "NEUTRAL",
        },
        indiaImpactTransmission: {
          transmissionType: "TECH_CYCLE_LEAD",
          impactOnIndia: "NEUTRAL",
          keyRationale: "Memory chip and automotive export pulse serves as a cyclical indicator for Asian manufacturing and electronics demand.",
        },
      },
      {
        countryCode: "BR",
        countryName: "Brazil",
        region: "EMERGING_MARKETS",
        tier: "TIER_2_TECH_EM_PEER",
        dataProvenance: "STATIC_PROXY",
        macro: {
          centralBankPolicyRate: 11.25,
          sovereignYield10Y: 12.45,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(12.45),
          macroStatus: "DEFENSIVE",
          inflationTrend: "Sticky near 4.8% Selic cycle",
        },
        markets: {
          benchmarkIndex: "Bovespa (^BVSP)",
          lastClose: 129000.0,
          changePct1D: 0.35,
          changePctYtd: -4.1,
          peRatio: 9.8,
          correlationWithNifty90D: 0.28,
          rollingBetaVsNifty: 0.42,
          fiiAllocationStance: "UNDERWEIGHT",
        },
        indiaImpactTransmission: {
          transmissionType: "COMPETITIVE_FLOW_ROTATION",
          impactOnIndia: "NEUTRAL",
          keyRationale: "Commodity-driven EM peer. High domestic double-digit real interest rates attract sovereign yield-seeking debt capital away from equity markets.",
        },
      },
      {
        countryCode: "DE",
        countryName: "Germany",
        region: "EUROPE",
        tier: "TIER_3_EUROPE_EXPORT",
        dataProvenance: daxLive ? "LIVE" : "PARTIAL_LIVE",
        macro: {
          centralBankPolicyRate: ecbRate,
          sovereignYield10Y: liveDe10Y,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(liveDe10Y),
          macroStatus: "DECELERATION",
          inflationTrend: "Easing toward 2.0% HICP",
        },
        markets: {
          benchmarkIndex: "DAX (^GDAXI)",
          lastClose: daxLive?.price ?? 19400.0,
          changePct1D: daxLive?.changePct1D ?? 0.18,
          changePctYtd: 15.8,
          peRatio: 14.5,
          correlationWithNifty90D: 0.48,
          rollingBetaVsNifty: 0.65,
          fiiAllocationStance: "UNDERWEIGHT",
        },
        indiaImpactTransmission: {
          transmissionType: "EXPORT_DEMAND",
          impactOnIndia: "HEADWIND",
          keyRationale: "European industrial engine. Sluggish manufacturing orders and energy transition costs dampen external order books for Indian auto ancillaries and specialty chemicals.",
        },
      },
      {
        countryCode: "GB",
        countryName: "United Kingdom",
        region: "EUROPE",
        tier: "TIER_3_EUROPE_EXPORT",
        dataProvenance: ftseLive ? "LIVE" : "PARTIAL_LIVE",
        macro: {
          centralBankPolicyRate: boeRate,
          sovereignYield10Y: liveGb10Y,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(liveGb10Y),
          macroStatus: "DECELERATION",
          inflationTrend: "Core inflation sticky near 3.3%",
        },
        markets: {
          benchmarkIndex: "FTSE 100 (^FTSE)",
          lastClose: ftseLive?.price ?? 8150.0,
          changePct1D: ftseLive?.changePct1D ?? 0.05,
          changePctYtd: 5.6,
          peRatio: 12.2,
          correlationWithNifty90D: 0.42,
          rollingBetaVsNifty: 0.58,
          fiiAllocationStance: "NEUTRAL",
        },
        indiaImpactTransmission: {
          transmissionType: "EXPORT_DEMAND",
          impactOnIndia: "NEUTRAL",
          keyRationale: "Crucial market for Indian IT outsourcing revenue (15-18% of Indian Tier-1 IT billing). BoE rate-cut trajectory helps stabilize UK banking and enterprise IT spending.",
        },
      },
      {
        countryCode: "SA",
        countryName: "Saudi Arabia / GCC",
        region: "MIDDLE_EAST",
        tier: "TIER_4_ENERGY_REMITTANCE",
        dataProvenance: "PARTIAL_LIVE",
        macro: {
          centralBankPolicyRate: Number((fedRate + 0.5).toFixed(3)),
          sovereignYield10Y: 4.85,
          yieldSpreadVsIndiaBps: spreadVsIndiaBps(4.85),
          macroStatus: "EXPANSION",
          inflationTrend: "Benign near 1.7% CPI",
        },
        markets: {
          benchmarkIndex: "Tadawul (TASI)",
          lastClose: 12100.0,
          changePct1D: 0.22,
          changePctYtd: 1.5,
          peRatio: 18.5,
          correlationWithNifty90D: 0.22,
          rollingBetaVsNifty: 0.30,
          fiiAllocationStance: "NEUTRAL",
        },
        indiaImpactTransmission: {
          transmissionType: "COMMODITY_INFLATION_REMITTANCE",
          impactOnIndia: "TAILWIND",
          keyRationale: "OPEC+ swing producer corridor and source of $120B+ annual Indian expatriate remittances. Crude range of $70-$80 provides optimal stability for Indian CAD.",
        },
      },
    ];

    // Non-blocking persistent audit write-back to country_market_profiles, global_market_indices & PIT history
    this.persistCountryProfiles(countryProfiles).catch((err) => {
      logger.warn("[GMIE] Failed persisting country_market_profiles", {
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return countryProfiles;
  }

  /**
   * Persists evaluated country intelligence profiles into:
   *  1. country_market_profiles (latest snapshot)
   *  2. global_market_indices (canonical global benchmark tickers)
   *  3. country_market_profile_history (append-only daily PIT history)
   */
  private async persistCountryProfiles(profiles: CountryMarketIntelligence[]): Promise<void> {
    try {
      await this.ensureHistoryTables();
      const today = new Date().toISOString().split("T")[0];
      const symbolByCountry: Record<string, { symbol: string; currency: string }> = {
        US: { symbol: "^SPX", currency: "USD" },
        CN: { symbol: "SHCOMP", currency: "CNY" },
        JP: { symbol: "^N225", currency: "JPY" },
        TW: { symbol: "^TWII", currency: "TWD" },
        KR: { symbol: "^KS11", currency: "KRW" },
        BR: { symbol: "^BVSP", currency: "BRL" },
        DE: { symbol: "^GDAXI", currency: "EUR" },
        GB: { symbol: "^FTSE", currency: "GBP" },
        SA: { symbol: "TASI", currency: "SAR" },
      };

      const uniqueProfiles = Array.from(
        new Map(profiles.map((p) => [p.countryCode, p])).values(),
      );
      if (uniqueProfiles.length > 0) {
        const profileValues = sql.join(
          uniqueProfiles.map(
            (p) => sql`(
              ${p.countryCode}, ${p.countryName}, ${p.region}, ${p.markets.benchmarkIndex}, ${p.markets.lastClose},
              ${p.markets.changePct1D}, ${p.markets.changePctYtd}, ${p.markets.peRatio}, ${p.macro.sovereignYield10Y},
              ${p.macro.centralBankPolicyRate}, ${p.markets.correlationWithNifty90D}, ${p.markets.rollingBetaVsNifty},
              ${p.macro.macroStatus}, ${p.markets.fiiAllocationStance}, NOW()
            )`,
          ),
          sql`, `,
        );
        await db.execute(sql`
          INSERT INTO country_market_profiles (
            country_code, country_name, region, benchmark_index, last_close,
            change_pct_1d, change_pct_ytd, pe_ratio, sovereign_yield_10y,
            central_bank_policy_rate, correlation_with_nifty_90d, rolling_beta_vs_nifty,
            macro_status, capital_flow_sentiment, updated_at
          ) VALUES ${profileValues}
          ON CONFLICT (country_code) DO UPDATE SET
            last_close = EXCLUDED.last_close,
            change_pct_1d = EXCLUDED.change_pct_1d,
            change_pct_ytd = EXCLUDED.change_pct_ytd,
            pe_ratio = EXCLUDED.pe_ratio,
            sovereign_yield_10y = EXCLUDED.sovereign_yield_10y,
            central_bank_policy_rate = EXCLUDED.central_bank_policy_rate,
            correlation_with_nifty_90d = EXCLUDED.correlation_with_nifty_90d,
            rolling_beta_vs_nifty = EXCLUDED.rolling_beta_vs_nifty,
            macro_status = EXCLUDED.macro_status,
            capital_flow_sentiment = EXCLUDED.capital_flow_sentiment,
            updated_at = NOW();
        `);

        const indexRowsMap = new Map<
          string,
          { symbol: string; name: string; region: string; lastClose: number; changePct1D: number; currency: string }
        >();
        for (const p of uniqueProfiles) {
          const idxMeta = symbolByCountry[p.countryCode];
          if (idxMeta) {
            indexRowsMap.set(idxMeta.symbol, {
              symbol: idxMeta.symbol,
              name: p.markets.benchmarkIndex,
              region: p.region,
              lastClose: p.markets.lastClose,
              changePct1D: p.markets.changePct1D,
              currency: idxMeta.currency,
            });
          }
        }
        const indexRows = Array.from(indexRowsMap.values());
        if (indexRows.length > 0) {
          const idxValues = sql.join(
            indexRows.map(
              (idx) => sql`(
                ${idx.symbol}, ${idx.name}, 'EQUITY_INDEX', ${idx.region},
                ${idx.lastClose}, ${idx.changePct1D}, ${idx.currency}, NOW()
              )`,
            ),
            sql`, `,
          );
          await db.execute(sql`
            INSERT INTO global_market_indices (
              symbol, name, asset_class, region, last_price, change_pct_1d, currency, updated_at
            ) VALUES ${idxValues}
            ON CONFLICT (symbol) DO UPDATE SET
              last_price = EXCLUDED.last_price,
              change_pct_1d = EXCLUDED.change_pct_1d,
              updated_at = NOW();
          `);
        }

        const profileHistValues = sql.join(
          uniqueProfiles.map(
            (p) => sql`(
              ${today}, ${p.countryCode}, ${p.markets.benchmarkIndex}, ${p.markets.lastClose}, ${p.markets.changePct1D},
              ${p.macro.sovereignYield10Y}, ${p.macro.yieldSpreadVsIndiaBps}, ${p.macro.centralBankPolicyRate},
              ${p.markets.correlationWithNifty90D}, ${p.markets.rollingBetaVsNifty}, ${p.markets.fiiAllocationStance},
              ${p.dataProvenance ?? "PARTIAL_LIVE"}, 'system'
            )`,
          ),
          sql`, `,
        );
        await db.execute(sql`
          INSERT INTO country_market_profile_history (
            snapshot_date, country_code, benchmark_index, last_close, change_pct_1d,
            sovereign_yield_10y, yield_spread_vs_india_bps, central_bank_policy_rate,
            correlation_with_nifty_90d, rolling_beta_vs_nifty, fii_allocation_stance,
            data_provenance, source
          ) VALUES ${profileHistValues}
          ON CONFLICT (snapshot_date, country_code) DO UPDATE SET
            last_close = EXCLUDED.last_close,
            change_pct_1d = EXCLUDED.change_pct_1d,
            sovereign_yield_10y = EXCLUDED.sovereign_yield_10y,
            yield_spread_vs_india_bps = EXCLUDED.yield_spread_vs_india_bps,
            central_bank_policy_rate = EXCLUDED.central_bank_policy_rate,
            correlation_with_nifty_90d = EXCLUDED.correlation_with_nifty_90d,
            rolling_beta_vs_nifty = EXCLUDED.rolling_beta_vs_nifty,
            fii_allocation_stance = EXCLUDED.fii_allocation_stance,
            data_provenance = EXCLUDED.data_provenance;
        `);
      }
    } catch (err: unknown) {
      logger.warn("[GMIE] Failed persisting country_market_profiles", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Retrieves countrywise market intelligence with optional country code filtering.
   */
  async getCountryIntelligence(countryCode?: string): Promise<CountryMarketIntelligence[] | CountryMarketIntelligence | null> {
    const profiles = await this.evaluateCountryIntelligence();
    if (!countryCode) return profiles;
    const match = profiles.find((p) => p.countryCode.toUpperCase() === countryCode.toUpperCase());
    return match ?? null;
  }

  /**
   * Reports health and execution latency to FintekPro central telemetry bus.
   */
  private reportTelemetry(latencyMs: number, qualityScore: number, errorCount: number): void {
    try {
      telemetryBus.report({
        engineId: "global-market-intelligence",
        engineName: "Global Market Intelligence Engine",
        category: "Risk & Regime",
        reportedAt: new Date().toISOString(),
        latencyMs,
        qualityScore,
        itemsProcessed: 1,
        errorCount,
        meta: {
          version: this.engineVersion,
        },
      });
    } catch (err: unknown) {
      logger.warn("[GMIE] Failed to send telemetry report", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export const globalMarketIntelligenceEngine = new GlobalMarketIntelligenceEngine();
