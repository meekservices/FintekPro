/**
 * @file domestic-market-intelligence-engine.ts
 * @description Institutional Domestic Market Intelligence Engine (DMIE v2.0) for FintekPro.
 *
 * Dedicated strictly to the Indian domestic market ecosystem:
 *
 * 1. Domestic Macro Factors:
 *    - RBI Monetary Policy Corridor: Repo Rate, SDF, MSF, Stance, Rate-Cycle Delta, Systemic Liquidity
 *    - Domestic CPI & Core Inflation vs. RBI 4% ± 2% Target Band & Real Policy Rate
 *    - CCIL 10Y Indian G-Sec Benchmark, Real Yields, Sovereign Yield Curve Slope (10Y-2Y)
 *    - TREPS Money Market Liquidity & FBIL Overnight MIBOR
 *    - Equity Valuation & Risk Premium: Nifty 50 P/E, Earnings Yield, Equity Risk Premium (EY - 10Y G-Sec)
 *    - Domestic Institutional Liquidity: AMFI Monthly Mutual Fund SIP Run-Rate, Isolated DII Cash & 5D Flows
 *
 * 2. Domestic Micro Factors (Market Structure & Technicals):
 *    - NSE/BSE Market Breadth: A/D Ratio, Upper/Lower Circuit Bands, 52W High/Low, % > 50/200-DMA, True 10D-EMA ZBT
 *    - Domestic Derivatives Structure: Nifty & Bank Nifty PCR, Max Pain, FPI Futures L/S, FII Options Call/Put Skew
 *    - Domestic Sector Rotation: Market-Cap-Weighted Relative Strength across Broad Sectors & Cyclical/Defensive Bias
 *    - Commodity & Food Inflation Pulse: MCX Gold/Silver/Crude/Copper & NCDEX Agri Pulse
 *    - Domestic Volatility Surface: India VIX Volatility Regime
 *
 * 3. Institutional Governance (GCR v1.0 & FASP-AI v1.0):
 *    - Exact 1-to-1 continuous 4-pillar formula:
 *      Domestic Score = 0.35 * MacroHealth + 0.35 * MarketBreadth + 0.15 * DomesticSIPBuffer + 0.15 * DerivativesHealth
 *    - Per-indicator provenance ledger distinguishing LIVE, EOD_SETTLED, and STATIC_FALLBACK (zero silent masking)
 *    - Automatic FASP-AI confidence downgrade & human-advisor escalation when live coverage drops below threshold
 *    - Stateless L1/L2 Distributed Cache + PostgreSQL snapshot persistence + DoD/WoW deltas + EventEmitter alerts
 *    - Deterministic historical regime-vs-forward-return backtest harness
 */

import { EventEmitter } from "events";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { telemetryBus } from "../engine-telemetry-bus";
import { distributedCache } from "../../utils/distributed-cache";
import { marketBreadthService, type MarketBreadthSummary } from "./market-breadth-service";
import { fiiFlowService, type FiiDiiSummary } from "./fii-flow-service";
import { ccilMarketService, type CcilMoneyMarketSnapshot } from "../ccil-market-service";
import { commodityMarketService, type CommodityMarketSnapshot } from "../commodity-market-service";
import { indianBondService, RBI_FALLBACK_RATES, type RbiPolicyStance } from "../indian-bond-service";
import { centralBankPolicyService } from "./central-bank-policy-service";
import {
  DEFAULT_AMFI_MONTHLY_SIP_CR,
  DEFAULT_INDIA_CORE_CPI_PCT,
  DEFAULT_RBI_POLICY_STANCE,
  DEFAULT_RBI_REPO_RATE_PCT,
  FPI_SHORT_SQUEEZE_THRESHOLD,
} from "../../config/market-assumptions";

export const DMIE_VERSION = "DMIE-v2.0.0";
export const DMIE_CONFIDENCE_THRESHOLD = 65;

const DMIE_CACHE_KEY = "market:dmie:report:v2";
const CACHE_TTL_SECONDS = 600; // 10 minutes distributed cache

// ── Types & Contracts ────────────────────────────────────────────────────────

export type FeedQualityTier = "LIVE" | "EOD_SETTLED" | "STATIC_FALLBACK";

export interface FeedProvenanceEntry {
  feedId: string;
  tier: FeedQualityTier;
  source: string;
  asOf: string;
  isStale: boolean;
}

export interface DmAdvisoryContext {
  userId?: string;
  riskProfile?: "CONSERVATIVE" | "MODERATE" | "AGGRESSIVE" | "INSTITUTIONAL" | string;
  investmentHorizon?: "SHORT_TERM" | "MEDIUM_TERM" | "LONG_TERM" | string;
  userSegment?: "RETAIL" | "HNI" | "UHNI" | "RIA_ADVISOR" | "INSTITUTIONAL" | string;
}

export interface DomesticMacroFactors {
  monetaryPolicy: {
    repoRate: number; // e.g. 6.00%
    sdfRate?: number; // Standing Deposit Facility rate, e.g. 5.75%
    msfRate?: number; // Marginal Standing Facility rate, e.g. 6.25%
    policyRateChangeBps?: number; // Delta vs prior persisted snapshot (e.g. +50 bps)
    stance: RbiPolicyStance;
    systemLiquidityStatus: "Surplus" | "Deficit" | "Neutral";
    systemicLiquidityCr: number; // Net RBI absorption (+) or injection (-)
    trepsOvernightRate: number; // CCIL TREPS weighted average rate
    fbilMiborOvernight: number; // FBIL Overnight MIBOR
    policyRateSource?: "central_bank_ssot" | "rbi_scrape" | "golden_prices_db" | "fallback_hardcoded";
    policyAsOf?: string;
  };
  inflation: {
    cpiInflationPct: number; // e.g. 6.09%
    coreInflationPct: number; // e.g. 4.10%
    rbiTargetBand: string; // "4.00% ± 2.00%"
    realPolicyRatePct: number; // repoRate - cpiInflation
    inflationStance: "WITHIN_TOLERANCE" | "ELEVATED_WATCH" | "BREACH_UPPER_BAND";
  };
  sovereignDebt: {
    gsec10YYield: number; // e.g. 7.35%
    real10YYield: number; // gsec10Y - cpiInflation
    yieldCurveSlope10Y2Y: number; // spread in bps between 10Y and 2Y
    curveStructure: "NORMAL_UPWARD" | "FLAT" | "INVERTED";
  };
  valuationAndRiskPremium?: {
    niftyPeRatio: number;
    earningsYieldPct: number; // 100 / niftyPeRatio
    equityRiskPremiumPct: number; // earningsYieldPct - gsec10YYield
    valuationRegime: "ATTRACTIVE" | "FAIR" | "STRETCHED";
  };
  domesticLiquidity: {
    monthlyMfSipInflowCr: number; // AMFI monthly SIP run-rate
    diiCashNetCr: number;
    diiCashBuyCr: number;
    diiCashSellCr: number;
    diiCumulative5DayNetCr: number; // Pure isolated 5D DII cash flow
    diiPosture: "STRONG_ACCUMULATION" | "MODERATE_ABSORPTION" | "NEUTRAL_DISTRIBUTION";
  };
}

export interface DomesticSectorPerformance {
  sector: string;
  dayChangePct: number;
  relativeStrengthScore: number;
  relativeToMarketPct?: number;
  constituentCount?: number;
  trend: "ACCUMULATION" | "OUTPERFORMING" | "NEUTRAL" | "DISTRIBUTION";
}

export interface DomesticMicroFactors {
  marketBreadth: MarketBreadthSummary;
  derivativesStructure: {
    niftyPcr: number;
    bankNiftyPcr: number;
    niftyMaxPainStrike?: number;
    fpiIndexFuturesLongShortRatio: number;
    fiiIndexCallNet?: number;
    fiiIndexPutNet?: number;
    shortSqueezeAlert: boolean;
    derivativesSentiment: "OVERSOLD_BULLISH_REVERSAL" | "HEALTHY_EXPANSION" | "NEUTRAL" | "OVERBOUGHT_CORRECTION_RISK";
  };
  sectorRotation: {
    topAccumulatedSectors: DomesticSectorPerformance[];
    topDistributedSectors: DomesticSectorPerformance[];
    defensiveVsCyclicalBias: "FAVORING_DOMESTIC_CYCLICALS" | "FAVORING_DEFENSIVES" | "BALANCED";
  };
  domesticCommodities: {
    mcxGoldPrice: number;
    mcxSilverPrice: number;
    mcxCrudeSpotPrice: number;
    copperSpotPrice: number;
    ncdexAgriPulse: "STABLE" | "FOOD_INFLATION_WATCH" | "COOLING";
  };
  volatility: {
    indiaVix: number;
    volatilityRegime: "BENIGN_STABILITY" | "CONTROLLED_NORMAL" | "ELEVATED_RISK" | "PANIC_SPIKE";
  };
}

export interface DomesticPillarBreakdown {
  macroHealthScore: number; // 0-100 (weight 0.35)
  marketBreadthScore: number; // 0-100 (weight 0.35)
  domesticSipBufferScore: number; // 0-100 (weight 0.15)
  derivativesHealthScore: number; // 0-100 (weight 0.15)
}

export interface DomesticCompositeSnapshot {
  domesticScore: number; // Exact weighted composite 0-100
  domesticRegime: "DOMESTIC_BULL_EXPANSION" | "DEFENSIVE_SIP_BALLAST" | "SELECTIVE_STOCK_PICKING" | "DOMESTIC_LIQUIDITY_STRESS";
  pillarBreakdown: DomesticPillarBreakdown;
  scoreDelta1D?: number | null;
  scoreDelta5D?: number | null;
  previousRegime?: string | null;
  keyStrengths: string[];
  keyVulnerabilities: string[];
  recommendedDomesticAction: string;
}

export interface DomesticMarketIntelligenceReport {
  engine_version: string;
  calculation_timestamp: string;
  domesticComposite: DomesticCompositeSnapshot;
  macroFactors: DomesticMacroFactors;
  microFactors: DomesticMicroFactors;
  dataQuality: {
    liveCount: number;
    eodSettledCount: number;
    staticFallbackCount: number;
    totalFeeds: number;
    effectiveCoverageRatio: number; // 0-1
    degradedMode: boolean;
    warnings: string[];
    provenanceLedger: FeedProvenanceEntry[];
  };
  faspAdvisorySummary: {
    recommendation: string;
    confidence_score: number;
    model_version: string;
    timestamp: string;
    degraded_mode: boolean;
    human_advisor_review_required: boolean;
    risk_profile: string;
    investment_horizon: string;
    user_segment: string;
    factors_considered: string[];
    formula_applied: string;
    intermediate_steps: string;
    regulatory_disclaimer: string;
  };
  meta: {
    dataSource: string;
    cacheExpiresAt: string;
    executionLatencyMs: number;
    cached?: boolean;
  };
}

export interface HistoricalBacktestObservation {
  date: string;
  macro: DomesticMacroFactors;
  micro: DomesticMicroFactors;
  forwardNifty20dReturnPct: number;
  forwardNifty60dReturnPct?: number;
}

export interface RegimeBacktestMetrics {
  regime: DomesticCompositeSnapshot["domesticRegime"];
  observations: number;
  meanScore: number;
  meanForward20dReturnPct: number;
  positive20dHitRatePct: number;
  sharpeProxy20d: number;
}

export interface HistoricalBacktestReport {
  engine_version: string;
  totalObservations: number;
  byRegime: RegimeBacktestMetrics[];
  bullMinusStressSpreadPct: number;
  scoreForwardCorrelation: number;
  isMonotonicBullOverStress: boolean;
}

// ── Helper Math Utilities ────────────────────────────────────────────────────

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

const CYCLICAL_SECTOR_KEYWORDS = [
  "bank",
  "financial",
  "bfsi",
  "capital goods",
  "defense",
  "defence",
  "industrial",
  "metal",
  "mining",
  "auto",
  "realty",
  "real estate",
  "infra",
  "energy",
  "oil",
  "power",
  "material",
  "construction",
  "cement",
  "chemical",
  "logistics",
];

const DEFENSIVE_SECTOR_KEYWORDS = [
  "pharma",
  "health",
  "fmcg",
  "consumer staples",
  "consumer defensive",
  "it ",
  "it software",
  "software",
  "technology",
  "utilities",
  "telecom",
  "insurance",
];

function classifySectorStyle(sectorName: string): "CYCLICAL" | "DEFENSIVE" | "NEUTRAL" {
  const lower = sectorName.toLowerCase();
  if (DEFENSIVE_SECTOR_KEYWORDS.some((kw) => lower.includes(kw))) return "DEFENSIVE";
  if (CYCLICAL_SECTOR_KEYWORDS.some((kw) => lower.includes(kw))) return "CYCLICAL";
  return "NEUTRAL";
}

let _snapshotTableEnsured = false;

async function ensureSnapshotTable(): Promise<void> {
  if (_snapshotTableEnsured) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS domestic_market_intelligence_snapshots (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        snapshot_date DATE NOT NULL,
        engine_version VARCHAR(32) NOT NULL,
        domestic_score NUMERIC(6, 2) NOT NULL,
        domestic_regime VARCHAR(50) NOT NULL,
        macro_health_score NUMERIC(6, 2) NOT NULL,
        market_breadth_score NUMERIC(6, 2) NOT NULL,
        domestic_sip_buffer_score NUMERIC(6, 2) NOT NULL,
        derivatives_health_score NUMERIC(6, 2) NOT NULL,
        rbi_repo_rate NUMERIC(6, 2) NOT NULL,
        rbi_stance VARCHAR(40) NOT NULL,
        cpi_inflation_pct NUMERIC(6, 2) NOT NULL,
        gsec_10y_yield NUMERIC(6, 2) NOT NULL,
        equity_risk_premium_pct NUMERIC(6, 2),
        india_vix NUMERIC(6, 2) NOT NULL,
        advance_decline_ratio NUMERIC(8, 2) NOT NULL,
        confidence_score INTEGER NOT NULL,
        live_feed_ratio NUMERIC(5, 4) NOT NULL,
        degraded_mode BOOLEAN NOT NULL DEFAULT FALSE,
        report_payload JSONB NOT NULL,
        source VARCHAR(20) NOT NULL DEFAULT 'system',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_dmie_snapshots_date_unique
        ON domestic_market_intelligence_snapshots (snapshot_date);
      CREATE INDEX IF NOT EXISTS idx_dmie_snapshots_regime
        ON domestic_market_intelligence_snapshots (domestic_regime);
    `);
    _snapshotTableEnsured = true;
  } catch (err: any) {
    logger.debug("[DMIE] Snapshot table ensure skipped:", { error: err?.message });
  }
}

// ── Engine Class ─────────────────────────────────────────────────────────────

export class DomesticMarketIntelligenceEngine extends EventEmitter {
  private readonly engineVersion = DMIE_VERSION;

  /**
   * Main orchestrator: generates the complete Institutional Domestic Market Intelligence Report.
   *
   * Purpose: Synthesizes Indian domestic macro & micro feeds with full provenance, deterministic
   *          4-pillar scoring, stateless L1/L2 caching, and FASP-AI governance.
   * Inputs:  forceRefresh (bypass cache), advisoryContext (optional user/advisor risk framing),
   *          persistSource ('api' | 'system' | 'cron').
   * Outputs: DomesticMarketIntelligenceReport with pillar breakdown, provenance ledger & FASP summary.
   * Edge cases: Degraded or offline feeds reduce confidence_score and automatically downgrade
   *             actionable recommendations to human-advisor caution without crashing.
   */
  async getDomesticIntelligenceReport(
    forceRefresh = false,
    advisoryContext?: DmAdvisoryContext,
    persistSource: "api" | "system" | "cron" = "system"
  ): Promise<DomesticMarketIntelligenceReport> {
    const t0 = Date.now();
    const userId = advisoryContext?.userId ?? "SYSTEM";

    if (!forceRefresh) {
      try {
        const cached = await distributedCache.getJson<DomesticMarketIntelligenceReport>(DMIE_CACHE_KEY);
        if (cached && cached.engine_version === this.engineVersion) {
          return {
            ...cached,
            meta: {
              ...cached.meta,
              cached: true,
            },
          };
        }
      } catch (cacheErr: any) {
        logger.debug("[DMIE] Distributed cache read notice:", { error: cacheErr?.message });
      }
    }

    try {
      logger.info("[DMIE] Generating Domestic Market Intelligence Report...", {
        event: "DMIE_REPORT_START",
        user_id: userId,
        force_refresh: forceRefresh,
        status: "started",
      });

      const provenanceLedger: FeedProvenanceEntry[] = [];

      // Run Macro & Micro evaluations + historical prior snapshot lookup concurrently
      const [macroFactors, microFactors, historyDelta] = await Promise.all([
        this.evaluateDomesticMacro(provenanceLedger, forceRefresh),
        this.evaluateDomesticMicro(provenanceLedger),
        this.getRecentSnapshotDeltas(),
      ]);

      // Populate policyRateChangeBps if prior snapshot had a different RBI repo rate
      if (historyDelta.previousRepoRate !== null) {
        macroFactors.monetaryPolicy.policyRateChangeBps = Math.round(
          (macroFactors.monetaryPolicy.repoRate - historyDelta.previousRepoRate) * 100
        );
      }

      // Compute honest data quality metrics (never inflate static fallbacks as live)
      const liveCount = provenanceLedger.filter((p) => p.tier === "LIVE").length;
      const eodSettledCount = provenanceLedger.filter((p) => p.tier === "EOD_SETTLED").length;
      const staticFallbackCount = provenanceLedger.filter((p) => p.tier === "STATIC_FALLBACK").length;
      const totalFeeds = provenanceLedger.length;

      const weightedCoverage =
        totalFeeds > 0 ? (liveCount * 1.0 + eodSettledCount * 0.85) / totalFeeds : 0;
      const effectiveCoverageRatio = Math.round(weightedCoverage * 10000) / 10000;
      const confidenceScore = clamp(Math.round(35 + effectiveCoverageRatio * 61), 35, 96);
      const degradedMode = confidenceScore < DMIE_CONFIDENCE_THRESHOLD;

      const warnings: string[] = [];
      if (staticFallbackCount > 0) {
        const fallbackIds = provenanceLedger
          .filter((p) => p.tier === "STATIC_FALLBACK")
          .map((p) => p.feedId)
          .join(", ");
        warnings.push(`Static fallback active on ${staticFallbackCount}/${totalFeeds} feed(s): ${fallbackIds}`);
      }
      if (degradedMode) {
        warnings.push(
          `Confidence (${confidenceScore}%) below FASP-AI threshold (${DMIE_CONFIDENCE_THRESHOLD}%): advisory downgraded to human advisor review.`
        );
      }

      // Compute exact 4-pillar deterministic composite
      const domesticComposite = this.computeDomesticComposite(macroFactors, microFactors, {
        degradedMode,
        confidenceScore,
        previousScore1D: historyDelta.score1D,
        previousScore5D: historyDelta.score5D,
        previousRegime: historyDelta.previousRegime,
      });

      const latencyMs = Date.now() - t0;
      const timestamp = new Date().toISOString();
      const pb = domesticComposite.pillarBreakdown;

      const riskProfile = advisoryContext?.riskProfile ?? "MODERATE";
      const investmentHorizon = advisoryContext?.investmentHorizon ?? "MEDIUM_TERM";
      const userSegment = advisoryContext?.userSegment ?? "RIA_ADVISOR";

      const report: DomesticMarketIntelligenceReport = {
        engine_version: this.engineVersion,
        calculation_timestamp: timestamp,
        domesticComposite,
        macroFactors,
        microFactors,
        dataQuality: {
          liveCount,
          eodSettledCount,
          staticFallbackCount,
          totalFeeds,
          effectiveCoverageRatio,
          degradedMode,
          warnings,
          provenanceLedger,
        },
        faspAdvisorySummary: {
          recommendation: domesticComposite.recommendedDomesticAction,
          confidence_score: confidenceScore,
          model_version: this.engineVersion,
          timestamp,
          degraded_mode: degradedMode,
          human_advisor_review_required: degradedMode,
          risk_profile: riskProfile,
          investment_horizon: investmentHorizon,
          user_segment: userSegment,
          factors_considered: [
            "RBI Policy Repo Rate, Corridor (SDF/MSF), Stance & Systemic Liquidity",
            "India Headline & Core CPI Inflation vs. 4% ± 2% Target Band",
            "CCIL 10Y Indian G-Sec Yield, Real Sovereign Carry & 10Y-2Y Curve Slope",
            "Nifty 50 Earnings Yield & Equity Risk Premium (EY - 10Y G-Sec)",
            "AMFI Monthly SIP Inflows & Isolated DII Cash / 5-Day Cumulative Flows",
            "NSE/BSE Breadth (A/D, Circuits, 52W H/L, % > 50/200-DMA, 10D-EMA ZBT)",
            "NSE F&O PCR, FPI Index Futures L/S, FII Options Skew & India VIX",
          ],
          formula_applied:
            "Domestic Score = 0.35 * MacroHealth + 0.35 * MarketBreadth + 0.15 * DomesticSIPBuffer + 0.15 * DerivativesHealth",
          intermediate_steps:
            `0.35 * ${pb.macroHealthScore} (Macro) + 0.35 * ${pb.marketBreadthScore} (Breadth) + 0.15 * ${pb.domesticSipBufferScore} (SIP/DII) + 0.15 * ${pb.derivativesHealthScore} (Derivatives) = ${domesticComposite.domesticScore} | ` +
            `Coverage: ${liveCount} LIVE, ${eodSettledCount} EOD, ${staticFallbackCount} FALLBACK (${Math.round(effectiveCoverageRatio * 100)}%) | ` +
            `RBI Repo: ${macroFactors.monetaryPolicy.repoRate}% (${macroFactors.monetaryPolicy.stance}); CPI: ${macroFactors.inflation.cpiInflationPct}%; 10Y G-Sec: ${macroFactors.sovereignDebt.gsec10YYield}%; VIX: ${microFactors.volatility.indiaVix}.`,
          regulatory_disclaimer:
            "SEBI Compliance & Market Risk Disclosure: Quantitative decision-support analytics only — not autonomous trade execution, investment solicitation, or assurance of returns. Equity and fixed-income markets are subject to volatility and interest-rate risk; consult a SEBI-registered Investment Adviser (RIA) before acting.",
        },
        meta: {
          dataSource: "Domestic Indian Primary (RBI, CCIL, MoSPI, NSE, BSE, AMFI, MCX, NCDEX)",
          cacheExpiresAt: new Date(Date.now() + CACHE_TTL_SECONDS * 1000).toISOString(),
          executionLatencyMs: latencyMs,
          cached: false,
        },
      };

      // Emit institutional risk/regime events on state transitions
      this.emitStateShiftEvents(report, historyDelta);

      // Write through to stateless distributed cache (L1 + L2 DB/Redis)
      await distributedCache.setJson(DMIE_CACHE_KEY, report, CACHE_TTL_SECONDS).catch(() => {});

      // Non-blocking audit snapshot persistence in production / non-test runs
      if (process.env.NODE_ENV !== "test") {
        this.persistSnapshot(report, persistSource).catch((err) => {
          logger.debug("[DMIE] Async snapshot persistence skipped:", { error: err?.message });
        });
      }

      // FASP-AI mandatory structured advisory log
      logger.info("[DMIE] Domestic Market Intelligence advisory generated", {
        event: "AI_ADVICE_GENERATED",
        user_id: userId,
        input_context: {
          repoRate: macroFactors.monetaryPolicy.repoRate,
          stance: macroFactors.monetaryPolicy.stance,
          cpi: macroFactors.inflation.cpiInflationPct,
          gsec10Y: macroFactors.sovereignDebt.gsec10YYield,
          vix: microFactors.volatility.indiaVix,
          riskProfile,
          investmentHorizon,
          userSegment,
        },
        output_summary: {
          domesticScore: domesticComposite.domesticScore,
          domesticRegime: domesticComposite.domesticRegime,
          confidenceScore,
          degradedMode,
        },
        model_version: this.engineVersion,
        latency_ms: latencyMs,
        status: degradedMode ? "degraded" : "success",
        timestamp,
      });

      const telemetryQuality = Math.min(confidenceScore, Math.round(45 + effectiveCoverageRatio * 55));
      this.reportTelemetry(latencyMs, telemetryQuality, 0, staticFallbackCount);

      return report;
    } catch (err: any) {
      const latencyMs = Date.now() - t0;
      logger.error("[DMIE] Failed to generate domestic intelligence report", {
        event: "DMIE_REPORT_FAILED",
        user_id: userId,
        error: err?.message,
        latency_ms: latencyMs,
        status: "error",
      });
      this.reportTelemetry(latencyMs, 40, 1);
      throw err;
    }
  }

  /**
   * Evaluates all domestic Indian macro-economic and sovereign liquidity indicators in parallel.
   *
   * Purpose: Aggregates RBI policy rates, CCIL sovereign curve, MoSPI CPI, AMFI SIPs, DII cash flows,
   *          and Nifty 50 Equity Risk Premium with honest provenance tracking.
   * Inputs:  provenanceLedger (optional accumulator), forceRefresh (bypass caches).
   * Outputs: DomesticMacroFactors.
   * Edge cases: Individual feed timeouts/failures degrade gracefully to authoritative fallbacks
   *             and are explicitly marked STATIC_FALLBACK in provenanceLedger.
   */
  async evaluateDomesticMacro(
    provenanceLedger?: FeedProvenanceEntry[],
    forceRefresh = false
  ): Promise<DomesticMacroFactors> {
    const today = new Date().toISOString().split("T")[0];
    const recordFeed = (entry: FeedProvenanceEntry) => {
      if (provenanceLedger) provenanceLedger.push(entry);
    };

    const withTimeout = <T>(p: Promise<T>, ms = 2500): Promise<T | null> =>
      Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

    // Execute independent macro fetches concurrently
    const [ccilRes, cbprRes, rbiRatesRes, fiiDiiRes, macroDbRes, niftyPeRes] = await Promise.allSettled([
      withTimeout(ccilMarketService.getSovereignBenchmarks(), 2500),
      withTimeout(centralBankPolicyService.getActiveRate("RBI", forceRefresh), 1000),
      withTimeout(indianBondService.getRBIPolicyRates(forceRefresh), 2500),
      withTimeout(fiiFlowService.getLatestFlow(), 2500),
      withTimeout(
        db.execute(sql`
          SELECT isin, price, price_date, source, metadata
          FROM golden_prices
          WHERE isin IN ('MACRO_IN_REPO', 'MACRO_RBI_REPO', 'MACRO_AMFI_SIP', 'MACRO_IN_CORE_CPI')
          ORDER BY price_date DESC, updated_at DESC
          LIMIT 20
        `),
        600
      ),
      withTimeout(
        db.execute(sql`
          SELECT
            SUM(pe_ratio::numeric * COALESCE(market_cap_value::numeric, 1)) /
              NULLIF(SUM(COALESCE(market_cap_value::numeric, 1)), 0) AS weighted_pe,
            COUNT(*) AS cnt
          FROM listed_stocks
          WHERE is_active = true
            AND pe_ratio IS NOT NULL
            AND pe_ratio::numeric > 3
            AND pe_ratio::numeric < 120
            AND index_membership @> '["NIFTY50"]'::jsonb
        `),
        600
      ),
    ]);

    // 1. CCIL Sovereign Debt & Money Market
    let ccilData: CcilMoneyMarketSnapshot | null = null;
    if (ccilRes.status === "fulfilled" && ccilRes.value?.success && ccilRes.value.data) {
      ccilData = ccilRes.value.data;
      const metaSrc = ccilRes.value.meta?.source ?? ccilData.source ?? "";
      const tier: FeedQualityTier =
        metaSrc === "CCIL_INSTITUTIONAL_BENCHMARK"
          ? "STATIC_FALLBACK"
          : metaSrc === "GOLDEN_PRICES_EOD"
            ? "EOD_SETTLED"
            : "LIVE";
      recordFeed({
        feedId: "ccil_sovereign_curve",
        tier,
        source: metaSrc || "CCIL",
        asOf: ccilData.asOfDate || today,
        isStale: tier === "STATIC_FALLBACK",
      });
    } else {
      recordFeed({
        feedId: "ccil_sovereign_curve",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    // Parse golden_prices macro lookup map
    const macroDbMap = new Map<string, any>();
    if (macroDbRes.status === "fulfilled" && macroDbRes.value && (macroDbRes.value as any).rows) {
      for (const r of (macroDbRes.value as any).rows) {
        if (!macroDbMap.has(r.isin)) macroDbMap.set(r.isin, r);
      }
    }

    // 2. RBI Monetary Policy Corridor (Central Bank SSOT DB/Admin -> Live RBI scrape -> Fresh golden_prices -> Fallback)
    let repoRate = DEFAULT_RBI_REPO_RATE_PCT;
    let sdfRate = RBI_FALLBACK_RATES.sdfRate ?? round2(repoRate - 0.25);
    let msfRate = RBI_FALLBACK_RATES.msfRate;
    let policyRateChangeBps: number | undefined;
    let policyStance: RbiPolicyStance = DEFAULT_RBI_POLICY_STANCE;
    let policyRateSource: "central_bank_ssot" | "rbi_scrape" | "golden_prices_db" | "fallback_hardcoded" =
      "fallback_hardcoded";
    let policyAsOf = RBI_FALLBACK_RATES.asOf;

    const cbprSnap = cbprRes.status === "fulfilled" ? cbprRes.value : null;
    const rbiRates = rbiRatesRes.status === "fulfilled" ? rbiRatesRes.value : null;

    // Priority 1: Live RBI scrape (unless an admin recorded a newer manual decision in SSOT)
    const adminManualOverride =
      cbprSnap &&
      cbprSnap.source === "admin_manual" &&
      cbprSnap.effectiveDate >= (rbiRates?.asOf ?? RBI_FALLBACK_RATES.asOf);

    if (adminManualOverride && cbprSnap) {
      repoRate = cbprSnap.policyRatePct;
      sdfRate = cbprSnap.corridorLowerPct ?? round2(repoRate - 0.25);
      msfRate = cbprSnap.corridorUpperPct ?? round2(repoRate + 0.25);
      policyRateChangeBps = cbprSnap.changeBps;
      policyStance = cbprSnap.policyStance;
      policyAsOf = cbprSnap.effectiveDate;
      policyRateSource = "central_bank_ssot";
    } else if (rbiRates && rbiRates.source === "rbi_scrape" && rbiRates.repoRate >= 3.0 && rbiRates.repoRate <= 15.0) {
      repoRate = rbiRates.repoRate;
      sdfRate = rbiRates.sdfRate ?? round2(repoRate - 0.25);
      msfRate = rbiRates.msfRate;
      policyStance = rbiRates.stance ?? cbprSnap?.policyStance ?? DEFAULT_RBI_POLICY_STANCE;
      policyAsOf = rbiRates.asOf;
      policyRateSource = "rbi_scrape";
      if (cbprSnap && Math.abs(repoRate - cbprSnap.policyRatePct) < 0.01) {
        policyRateChangeBps = cbprSnap.changeBps;
      }
    } else if (cbprSnap && cbprSnap.source !== "system" && cbprSnap.policyRatePct >= 3.0 && cbprSnap.policyRatePct <= 15.0) {
      repoRate = cbprSnap.policyRatePct;
      sdfRate = cbprSnap.corridorLowerPct ?? round2(repoRate - 0.25);
      msfRate = cbprSnap.corridorUpperPct ?? round2(repoRate + 0.25);
      policyRateChangeBps = cbprSnap.changeBps;
      policyStance = cbprSnap.policyStance;
      policyAsOf = cbprSnap.effectiveDate;
      policyRateSource = "central_bank_ssot";
    } else if (rbiRates && rbiRates.repoRate >= 3.0 && rbiRates.repoRate <= 15.0) {
      repoRate = rbiRates.repoRate;
      sdfRate = rbiRates.sdfRate ?? round2(repoRate - 0.25);
      msfRate = rbiRates.msfRate;
      policyStance = rbiRates.stance ?? DEFAULT_RBI_POLICY_STANCE;
      policyAsOf = rbiRates.asOf;
      policyRateSource = rbiRates.source;
    }

    if (policyRateSource === "fallback_hardcoded") {
      const repoRow = macroDbMap.get("MACRO_IN_REPO") || macroDbMap.get("MACRO_RBI_REPO");
      if (repoRow && Number(repoRow.price) >= 3.0 && Number(repoRow.price) <= 15.0) {
        const rowDate = repoRow.price_date ? String(repoRow.price_date).slice(0, 10) : "";
        const rowOrigin = String(repoRow.metadata?.origin ?? repoRow.source ?? "");
        const isFreshAuthoritative =
          rowDate >= RBI_FALLBACK_RATES.asOf &&
          (rowOrigin === "rbi_scrape" ||
            rowOrigin === "admin_manual" ||
            repoRow.source === "RBI_LIVE_SCRAPE" ||
            repoRow.source === "RBI_MPC_POLICY" ||
            Boolean(repoRow.metadata?.asOf && String(repoRow.metadata.asOf) >= RBI_FALLBACK_RATES.asOf));
        if (isFreshAuthoritative) {
          repoRate = round2(Number(repoRow.price));
          sdfRate =
            typeof repoRow.metadata?.sdfRate === "number" ? repoRow.metadata.sdfRate : round2(repoRate - 0.25);
          msfRate =
            typeof repoRow.metadata?.msfRate === "number" ? repoRow.metadata.msfRate : round2(repoRate + 0.25);
          if (
            repoRow.metadata?.stance &&
            ["ACCOMMODATIVE", "NEUTRAL", "WITHDRAWAL_OF_ACCOMMODATION", "CALIBRATED_TIGHTENING"].includes(
              String(repoRow.metadata.stance)
            )
          ) {
            policyStance = repoRow.metadata.stance as RbiPolicyStance;
          }
          policyAsOf = String(repoRow.metadata?.asOf ?? rowDate);
          policyRateSource = "golden_prices_db";
        }
      }
    }

    recordFeed({
      feedId: "rbi_policy_rates",
      tier:
        policyRateSource === "rbi_scrape"
          ? "LIVE"
          : policyRateSource === "central_bank_ssot" || policyRateSource === "golden_prices_db"
            ? "EOD_SETTLED"
            : "STATIC_FALLBACK",
      source: policyRateSource,
      asOf: policyAsOf,
      isStale: policyRateSource === "fallback_hardcoded",
    });

    // 3. India Headline & Core CPI Inflation (depends on resolved repoRate + 10Y G-Sec)
    const gsec10YYield = ccilData?.sovereignYields?.find((y) => y.tenor === "10Y")?.yieldPercent ?? 7.35;
    const gsec2YYield = ccilData?.sovereignYields?.find((y) => y.tenor === "2Y")?.yieldPercent ?? 6.55;
    let cpiInflation = 6.09;
    try {
      const { indiaCpiService } = await import("./india-cpi-service");
      const cpiReport = await indiaCpiService.getLatestCpiReport(gsec10YYield, repoRate);
      if (cpiReport?.headlineCpi && cpiReport.headlineCpi > 0) {
        cpiInflation = cpiReport.headlineCpi;
        recordFeed({
          feedId: "india_cpi",
          tier: "EOD_SETTLED",
          source: cpiReport.source,
          asOf: cpiReport.releaseDate,
          isStale: false,
        });
      } else {
        recordFeed({ feedId: "india_cpi", tier: "STATIC_FALLBACK", source: "fallback", asOf: today, isStale: true });
      }
    } catch {
      recordFeed({ feedId: "india_cpi", tier: "STATIC_FALLBACK", source: "fallback", asOf: today, isStale: true });
    }

    const coreCpiRow = macroDbMap.get("MACRO_IN_CORE_CPI");
    const coreInflation =
      coreCpiRow && Number(coreCpiRow.price) >= 1.0 && Number(coreCpiRow.price) <= 12.0
        ? round2(Number(coreCpiRow.price))
        : DEFAULT_INDIA_CORE_CPI_PCT;

    const trepsRate = ccilData?.treps?.weightedAverageRate ?? round2(repoRate - 0.08);
    const miborRate = ccilData?.fbilMiborOvernight ?? repoRate;
    const systemicLiquidityCr = ccilData?.systemicLiquidityCr ?? -35000;
    const liquidityStatus = ccilData?.liquidityStatus ?? "Deficit";

    const realPolicyRatePct = round2(repoRate - cpiInflation);
    const real10YYield = round2(gsec10YYield - cpiInflation);
    const yieldCurveSlope10Y2Y = Math.round((gsec10YYield - gsec2YYield) * 100);

    // 4. Nifty 50 Valuation & Equity Risk Premium (EY - 10Y G-Sec)
    let niftyPeRatio = 21.8;
    if (niftyPeRes.status === "fulfilled" && niftyPeRes.value && (niftyPeRes.value as any).rows?.[0]) {
      const row = (niftyPeRes.value as any).rows[0];
      const pe = parseFloat(row.weighted_pe || "0");
      const cnt = Number(row.cnt || 0);
      if (cnt >= 15 && pe >= 8 && pe <= 60) {
        niftyPeRatio = round2(pe);
        recordFeed({
          feedId: "nifty_erp_valuation",
          tier: "EOD_SETTLED",
          source: "listed_stocks_nifty50",
          asOf: today,
          isStale: false,
        });
      } else {
        recordFeed({
          feedId: "nifty_erp_valuation",
          tier: "STATIC_FALLBACK",
          source: "consensus_baseline",
          asOf: today,
          isStale: true,
        });
      }
    } else {
      recordFeed({
        feedId: "nifty_erp_valuation",
        tier: "STATIC_FALLBACK",
        source: "consensus_baseline",
        asOf: today,
        isStale: true,
      });
    }

    const earningsYieldPct = round2(100 / niftyPeRatio);
    const equityRiskPremiumPct = round2(earningsYieldPct - gsec10YYield);
    const valuationRegime: "ATTRACTIVE" | "FAIR" | "STRETCHED" =
      equityRiskPremiumPct >= -1.0 ? "ATTRACTIVE" : equityRiskPremiumPct >= -2.75 ? "FAIR" : "STRETCHED";

    // 5. Domestic Institutional Flows (Isolated DII + AMFI SIP)
    const fiiDii: FiiDiiSummary | null = fiiDiiRes.status === "fulfilled" ? fiiDiiRes.value : null;
    if (fiiDii) {
      const diiTier: FeedQualityTier =
        fiiDii.dataSource === "upstox_live" || fiiDii.dataSource === "indian_api"
          ? "LIVE"
          : fiiDii.dataSource === "fallback_static"
            ? "STATIC_FALLBACK"
            : "EOD_SETTLED";
      recordFeed({
        feedId: "dii_cash_flows",
        tier: diiTier,
        source: fiiDii.dataSource ?? "fii_flow_service",
        asOf: fiiDii.date || today,
        isStale: diiTier === "STATIC_FALLBACK",
      });
    } else {
      recordFeed({
        feedId: "dii_cash_flows",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    const sipRow = macroDbMap.get("MACRO_AMFI_SIP");
    let monthlyMfSipInflowCr = DEFAULT_AMFI_MONTHLY_SIP_CR;
    if (sipRow && Number(sipRow.price) >= 10000 && Number(sipRow.price) <= 100000) {
      monthlyMfSipInflowCr = round2(Number(sipRow.price));
      recordFeed({
        feedId: "amfi_sip_flow",
        tier: "EOD_SETTLED",
        source: String(sipRow.source || "AMFI_DB"),
        asOf: String(sipRow.price_date || today).slice(0, 10),
        isStale: false,
      });
    } else {
      recordFeed({
        feedId: "amfi_sip_flow",
        tier: "STATIC_FALLBACK",
        source: "amfi_default_runrate",
        asOf: today,
        isStale: true,
      });
    }

    const diiCashNetCr = fiiDii?.diiNetCr ?? 2840.0;
    const diiCashBuyCr = fiiDii?.diiBuyCr ?? 11250.0;
    const diiCashSellCr = fiiDii?.diiSellCr ?? 8410.0;
    // Use isolated 5-day DII cumulative flow (fixes prior bug where combined FII+DII was read)
    const diiCumulative5DayNetCr = fiiDii?.diiCumulative5DayNetCr ?? 12500.0;

    let diiPosture: DomesticMacroFactors["domesticLiquidity"]["diiPosture"] = "MODERATE_ABSORPTION";
    if (diiCashNetCr > 2500 || diiCumulative5DayNetCr > 10000) {
      diiPosture = "STRONG_ACCUMULATION";
    } else if (diiCashNetCr < -500 || diiCumulative5DayNetCr < -2500) {
      diiPosture = "NEUTRAL_DISTRIBUTION";
    }

    return {
      monetaryPolicy: {
        repoRate,
        sdfRate,
        msfRate,
        policyRateChangeBps,
        stance: policyStance,
        systemLiquidityStatus: liquidityStatus,
        systemicLiquidityCr,
        trepsOvernightRate: trepsRate,
        fbilMiborOvernight: miborRate,
        policyRateSource,
        policyAsOf,
      },
      inflation: {
        cpiInflationPct: cpiInflation,
        coreInflationPct: coreInflation,
        rbiTargetBand: "4.00% ± 2.00%",
        realPolicyRatePct,
        inflationStance:
          cpiInflation > 6.0
            ? "BREACH_UPPER_BAND"
            : cpiInflation >= 5.0
              ? "ELEVATED_WATCH"
              : "WITHIN_TOLERANCE",
      },
      sovereignDebt: {
        gsec10YYield,
        real10YYield,
        yieldCurveSlope10Y2Y,
        curveStructure: yieldCurveSlope10Y2Y > 15 ? "NORMAL_UPWARD" : yieldCurveSlope10Y2Y < 0 ? "INVERTED" : "FLAT",
      },
      valuationAndRiskPremium: {
        niftyPeRatio,
        earningsYieldPct,
        equityRiskPremiumPct,
        valuationRegime,
      },
      domesticLiquidity: {
        monthlyMfSipInflowCr,
        diiCashNetCr,
        diiCashBuyCr,
        diiCashSellCr,
        diiCumulative5DayNetCr,
        diiPosture,
      },
    };
  }

  /**
   * Evaluates domestic micro indicators concurrently: market breadth, derivatives structure,
   * cap-weighted sector rotation, MCX/NCDEX commodities, and India VIX.
   *
   * Purpose: Builds domestic equity microstructure and derivatives regime with full provenance.
   * Inputs:  provenanceLedger (optional accumulator).
   * Outputs: DomesticMicroFactors.
   * Edge cases: Offline/timeout feeds fall back gracefully and register STATIC_FALLBACK.
   */
  async evaluateDomesticMicro(provenanceLedger?: FeedProvenanceEntry[]): Promise<DomesticMicroFactors> {
    const today = new Date().toISOString().split("T")[0];
    const recordFeed = (entry: FeedProvenanceEntry) => {
      if (provenanceLedger) provenanceLedger.push(entry);
    };

    const withTimeout = <T>(p: Promise<T>, ms = 2500): Promise<T | null> =>
      Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

    // Run all independent micro feeds in parallel
    const [
      breadthRes,
      foRes,
      optionChainRes,
      sectorRes,
      commodityRes,
      ncdexRes,
      vixRes,
    ] = await Promise.allSettled([
      withTimeout(marketBreadthService.getLatestBreadth(), 2000),
      withTimeout(
        (async () => {
          const { nseFoParticipantService } = await import("../nse-fo-participant-service");
          return nseFoParticipantService.getLatestSnapshot();
        })(),
        2500
      ),
      withTimeout(
        (async () => {
          const { upstoxMarketDataService } = await import("../upstox-market-data-service");
          if (!upstoxMarketDataService.isReady() || process.env.NODE_ENV === "test") return null;
          const [niftyOpt, bnfOpt] = await Promise.allSettled([
            upstoxMarketDataService.getIndexOptionChainMetrics("NIFTY"),
            upstoxMarketDataService.getIndexOptionChainMetrics("BANKNIFTY"),
          ]);
          return {
            nifty: niftyOpt.status === "fulfilled" && niftyOpt.value?.success ? niftyOpt.value.data : null,
            bankNifty: bnfOpt.status === "fulfilled" && bnfOpt.value?.success ? bnfOpt.value.data : null,
          };
        })(),
        2200
      ),
      withTimeout(
        db.execute(sql`
          WITH market_avg AS (
            SELECT
              COALESCE(
                SUM(day_change_percent::numeric * COALESCE(market_cap_value::numeric, 1)) /
                  NULLIF(SUM(COALESCE(market_cap_value::numeric, 1)), 0),
                0
              ) AS mkt_weighted_chg
            FROM listed_stocks
            WHERE is_active = true AND day_change_percent IS NOT NULL
          )
          SELECT
            COALESCE(NULLIF(broad_sector, ''), sector) AS sector_name,
            SUM(day_change_percent::numeric * COALESCE(market_cap_value::numeric, 1)) /
              NULLIF(SUM(COALESCE(market_cap_value::numeric, 1)), 0) AS cap_weighted_change,
            (SELECT mkt_weighted_chg FROM market_avg) AS mkt_weighted_chg,
            COUNT(*) AS count
          FROM listed_stocks
          WHERE is_active = true
            AND COALESCE(NULLIF(broad_sector, ''), sector) IS NOT NULL
            AND day_change_percent IS NOT NULL
          GROUP BY COALESCE(NULLIF(broad_sector, ''), sector)
          HAVING COUNT(*) >= 3
          ORDER BY cap_weighted_change DESC
        `),
        800
      ),
      withTimeout(commodityMarketService.getCommodityBenchmarks(), 2500),
      withTimeout(
        (async () => {
          const { ncdexMarketService } = await import("../ncdex-market-service");
          return ncdexMarketService.getAgriculturalBenchmarks({ persistToDb: false });
        })(),
        2000
      ),
      withTimeout(
        db.execute(sql`
          SELECT price, price_date, source
          FROM golden_prices
          WHERE isin = 'IDX_INDIA_VIX' OR symbol = 'INDIAVIX'
          ORDER BY price_date DESC, updated_at DESC
          LIMIT 1
        `),
        500
      ),
    ]);

    // 1. Market Breadth & Technicals
    let breadth: MarketBreadthSummary;
    if (breadthRes.status === "fulfilled" && breadthRes.value) {
      breadth = breadthRes.value;
      const bTier: FeedQualityTier =
        breadth.dataSource === "db_live" || breadth.dataSource === "nse_live"
          ? "LIVE"
          : breadth.dataSource === "db_history"
            ? "EOD_SETTLED"
            : "STATIC_FALLBACK";
      recordFeed({
        feedId: "market_breadth",
        tier: bTier,
        source: breadth.dataSource ?? "market_breadth_service",
        asOf: breadth.date || today,
        isStale: bTier === "STATIC_FALLBACK",
      });
    } else {
      breadth = {
        date: today,
        advances: 1350,
        declines: 980,
        unchanged: 110,
        advanceDeclineRatio: 1.38,
        pctAbove50Dma: 56.5,
        pctAbove200Dma: 52.0,
        breadthThrustSignal: false,
        zweigBreadthEma10: 0.58,
        upperCircuitCount: 0,
        lowerCircuitCount: 0,
        week52HighCount: 0,
        week52LowCount: 0,
        breadthRegime: "SELECTIVE_CHOP",
        totalMarketCapLakhCr: 468.5,
        dataSource: "fallback_static",
        updatedAt: new Date().toISOString(),
      };
      recordFeed({
        feedId: "market_breadth",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    // 2. F&O Derivatives Micro-Structure (Official NSE Participant OI + Options Skew + Upstox PCR)
    let fpiLsRatio = 0.38;
    let shortSqueezeAlert = false;
    let fiiIndexCallNet: number | undefined;
    let fiiIndexPutNet: number | undefined;

    const foSnap = foRes.status === "fulfilled" ? foRes.value : null;
    if (foSnap && foSnap.fiiIndexFuturesLongShortRatio) {
      fpiLsRatio = foSnap.fiiIndexFuturesLongShortRatio;
      shortSqueezeAlert = fpiLsRatio <= FPI_SHORT_SQUEEZE_THRESHOLD;
      fiiIndexCallNet = foSnap.fiiIndexCallNet;
      fiiIndexPutNet = foSnap.fiiIndexPutNet;
      const isLiveFo = foSnap.sourceUrl !== "fallback";
      recordFeed({
        feedId: "fo_participant_oi",
        tier: isLiveFo ? "EOD_SETTLED" : "STATIC_FALLBACK",
        source: isLiveFo ? "nse_participant_oi_csv" : "fallback_static",
        asOf: foSnap.tradeDate || today,
        isStale: !isLiveFo,
      });
    } else {
      recordFeed({
        feedId: "fo_participant_oi",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    let niftyPcr = 1.12;
    let bankNiftyPcr = 0.94;
    let niftyMaxPainStrike: number | undefined;
    const optData = optionChainRes.status === "fulfilled" ? optionChainRes.value : null;
    if (optData?.nifty) {
      niftyPcr = optData.nifty.pcr;
      niftyMaxPainStrike = optData.nifty.maxPainStrike;
      if (optData.bankNifty) bankNiftyPcr = optData.bankNifty.pcr;
      recordFeed({
        feedId: "index_option_chain_pcr",
        tier: "LIVE",
        source: "upstox_option_chain",
        asOf: today,
        isStale: false,
      });
    } else {
      recordFeed({
        feedId: "index_option_chain_pcr",
        tier: "STATIC_FALLBACK",
        source: "baseline_pcr",
        asOf: today,
        isStale: true,
      });
    }

    let derivativesSentiment: DomesticMicroFactors["derivativesStructure"]["derivativesSentiment"] = "HEALTHY_EXPANSION";
    if (shortSqueezeAlert || niftyPcr >= 1.30) {
      derivativesSentiment = "OVERSOLD_BULLISH_REVERSAL";
    } else if (niftyPcr <= 0.65) {
      derivativesSentiment = "OVERBOUGHT_CORRECTION_RISK";
    } else if (niftyPcr < 0.90) {
      derivativesSentiment = "NEUTRAL";
    }

    // 3. Cap-Weighted Domestic Sector Rotation & Proper Cyclical/Defensive Bias
    let sectorPerformances: DomesticSectorPerformance[] = [];
    if (sectorRes.status === "fulfilled" && sectorRes.value && (sectorRes.value as any).rows?.length >= 4) {
      sectorPerformances = (sectorRes.value as any).rows.map((r: any) => {
        const change = parseFloat(r.cap_weighted_change || "0");
        const mktChg = parseFloat(r.mkt_weighted_chg || "0");
        const relPct = round2(change - mktChg);
        return {
          sector: String(r.sector_name),
          dayChangePct: round2(change),
          relativeToMarketPct: relPct,
          constituentCount: Number(r.count || 0),
          relativeStrengthScore: Math.round(clamp(50 + relPct * 18, 5, 95) * 10) / 10,
          trend:
            relPct > 0.6 && change > 0.3
              ? "ACCUMULATION"
              : relPct > 0
                ? "OUTPERFORMING"
                : relPct < -0.6 && change < -0.3
                  ? "DISTRIBUTION"
                  : "NEUTRAL",
        };
      });
      recordFeed({
        feedId: "sector_rotation",
        tier: "LIVE",
        source: "listed_stocks_cap_weighted",
        asOf: today,
        isStale: false,
      });
    } else {
      sectorPerformances = [
        { sector: "Healthcare & Pharma", dayChangePct: 1.15, relativeToMarketPct: 0.75, relativeStrengthScore: 63.5, trend: "ACCUMULATION" },
        { sector: "Capital Goods & Defense", dayChangePct: 0.95, relativeToMarketPct: 0.55, relativeStrengthScore: 59.9, trend: "ACCUMULATION" },
        { sector: "Power & Utilities", dayChangePct: 0.65, relativeToMarketPct: 0.25, relativeStrengthScore: 54.5, trend: "OUTPERFORMING" },
        { sector: "Automobile & Ancillaries", dayChangePct: 0.20, relativeToMarketPct: -0.20, relativeStrengthScore: 46.4, trend: "NEUTRAL" },
        { sector: "Banking & Financials", dayChangePct: -0.35, relativeToMarketPct: -0.75, relativeStrengthScore: 36.5, trend: "DISTRIBUTION" },
        { sector: "IT Software", dayChangePct: -0.85, relativeToMarketPct: -1.25, relativeStrengthScore: 27.5, trend: "DISTRIBUTION" },
      ];
      recordFeed({
        feedId: "sector_rotation",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    const topAccumulated = sectorPerformances.slice(0, 3);
    const topDistributed = sectorPerformances.slice(-3).reverse();

    // Proper style scoring across top 3 accumulated sectors -> supports BALANCED cleanly
    let cyclicalHits = 0;
    let defensiveHits = 0;
    for (const s of topAccumulated) {
      const style = classifySectorStyle(s.sector);
      if (style === "CYCLICAL") cyclicalHits += 1;
      else if (style === "DEFENSIVE") defensiveHits += 1;
    }
    const defensiveVsCyclicalBias: DomesticMicroFactors["sectorRotation"]["defensiveVsCyclicalBias"] =
      cyclicalHits >= 2 && cyclicalHits > defensiveHits
        ? "FAVORING_DOMESTIC_CYCLICALS"
        : defensiveHits >= 2 && defensiveHits > cyclicalHits
          ? "FAVORING_DEFENSIVES"
          : "BALANCED";

    // 4. MCX / NCDEX Commodities
    let commoditySnap: CommodityMarketSnapshot | null = null;
    if (commodityRes.status === "fulfilled" && commodityRes.value?.success && commodityRes.value.data) {
      commoditySnap = commodityRes.value.data;
      const commSrc = String(commodityRes.value.meta?.source ?? commoditySnap.source ?? "");
      const commTier: FeedQualityTier = /fallback|baseline|institutional_benchmark/i.test(commSrc)
        ? "STATIC_FALLBACK"
        : /eod|db|golden/i.test(commSrc)
          ? "EOD_SETTLED"
          : "LIVE";
      recordFeed({
        feedId: "mcx_commodities",
        tier: commTier,
        source: commSrc || "commodity_market_service",
        asOf: commoditySnap.asOfDate || today,
        isStale: commTier === "STATIC_FALLBACK",
      });
    } else {
      recordFeed({
        feedId: "mcx_commodities",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    const goldItem = commoditySnap?.commodities.find((c) => c.id === "GOLD");
    const silverItem = commoditySnap?.commodities.find((c) => c.id === "SILVER");
    const crudeItem = commoditySnap?.commodities.find((c) => c.id === "CRUDE_OIL");
    const copperItem = commoditySnap?.commodities.find((c) => c.id === "COPPER");

    const mcxGoldPrice = goldItem?.mcxPrice ?? 76850;
    const mcxSilverPrice = silverItem?.mcxPrice ?? 91400;
    const mcxCrudeSpotPrice = crudeItem?.mcxPrice ?? 5850;
    const copperSpotPrice = copperItem?.mcxPrice ?? 845;

    let ncdexAgriPulse: DomesticMicroFactors["domesticCommodities"]["ncdexAgriPulse"] = "STABLE";
    const ncdexVal = ncdexRes.status === "fulfilled" ? ncdexRes.value : null;
    const avgAgri = ncdexVal?.data?.agriInflationIndex?.averageChangePercent;
    if (typeof avgAgri === "number") {
      if (avgAgri > 1.5) ncdexAgriPulse = "FOOD_INFLATION_WATCH";
      else if (avgAgri < -1.0) ncdexAgriPulse = "COOLING";
      const ncdexSrc = String(ncdexVal?.meta?.source ?? "ncdex");
      const ncdexTier: FeedQualityTier = /fallback|baseline/i.test(ncdexSrc) ? "STATIC_FALLBACK" : "EOD_SETTLED";
      recordFeed({
        feedId: "ncdex_agri_pulse",
        tier: ncdexTier,
        source: ncdexSrc,
        asOf: today,
        isStale: ncdexTier === "STATIC_FALLBACK",
      });
    } else {
      recordFeed({
        feedId: "ncdex_agri_pulse",
        tier: "STATIC_FALLBACK",
        source: "fallback_static",
        asOf: today,
        isStale: true,
      });
    }

    // 5. Volatility (India VIX)
    let indiaVix = 14.25;
    if (vixRes.status === "fulfilled" && vixRes.value && (vixRes.value as any).rows?.[0]?.price) {
      const row = (vixRes.value as any).rows[0];
      const p = parseFloat(row.price);
      if (p > 5 && p < 80) {
        indiaVix = round2(p);
        recordFeed({
          feedId: "india_vix",
          tier: "EOD_SETTLED",
          source: String(row.source || "golden_prices"),
          asOf: String(row.price_date || today).slice(0, 10),
          isStale: false,
        });
      } else {
        recordFeed({ feedId: "india_vix", tier: "STATIC_FALLBACK", source: "fallback_static", asOf: today, isStale: true });
      }
    } else {
      recordFeed({ feedId: "india_vix", tier: "STATIC_FALLBACK", source: "fallback_static", asOf: today, isStale: true });
    }

    let volatilityRegime: DomesticMicroFactors["volatility"]["volatilityRegime"] = "CONTROLLED_NORMAL";
    if (indiaVix < 13.0) volatilityRegime = "BENIGN_STABILITY";
    else if (indiaVix > 21.0) volatilityRegime = "PANIC_SPIKE";
    else if (indiaVix > 17.0) volatilityRegime = "ELEVATED_RISK";

    return {
      marketBreadth: breadth,
      derivativesStructure: {
        niftyPcr,
        bankNiftyPcr,
        niftyMaxPainStrike,
        fpiIndexFuturesLongShortRatio: fpiLsRatio,
        fiiIndexCallNet,
        fiiIndexPutNet,
        shortSqueezeAlert,
        derivativesSentiment,
      },
      sectorRotation: {
        topAccumulatedSectors: topAccumulated,
        topDistributedSectors: topDistributed,
        defensiveVsCyclicalBias,
      },
      domesticCommodities: {
        mcxGoldPrice,
        mcxSilverPrice,
        mcxCrudeSpotPrice,
        copperSpotPrice,
        ncdexAgriPulse,
      },
      volatility: {
        indiaVix,
        volatilityRegime,
      },
    };
  }

  /**
   * Computes the exact, transparent, continuous 4-pillar Domestic Composite Health Score (0-100).
   *
   * Formula (1-to-1 match with FASP-AI explainability layer):
   *   Domestic Score = 0.35 * MacroHealth + 0.35 * MarketBreadth + 0.15 * DomesticSIPBuffer + 0.15 * DerivativesHealth
   *
   * Purpose: Translates domestic macro & micro indicators into a bounded composite score and regime.
   * Inputs:  macro, micro, optional governance/delta context.
   * Outputs: DomesticCompositeSnapshot with full pillarBreakdown.
   * Edge cases: Degraded feed coverage automatically downgrades actionable directive to human advisor review.
   */
  computeDomesticComposite(
    macro: DomesticMacroFactors,
    micro: DomesticMicroFactors,
    opts?: {
      degradedMode?: boolean;
      confidenceScore?: number;
      previousScore1D?: number | null;
      previousScore5D?: number | null;
      previousRegime?: string | null;
    }
  ): DomesticCompositeSnapshot {
    // ── Pillar 1: Macro Health (0-100, Weight 35%) ──────────────────────────
    let macroScore = 52;

    // 1a. RBI Monetary Policy Stance (-12 to +12)
    switch (macro.monetaryPolicy.stance) {
      case "ACCOMMODATIVE":
        macroScore += 12;
        break;
      case "NEUTRAL":
        macroScore += 5;
        break;
      case "WITHDRAWAL_OF_ACCOMMODATION":
        macroScore -= 6;
        break;
      case "CALIBRATED_TIGHTENING":
        macroScore -= 12;
        break;
    }

    // 1b. Real Policy Rate & Rate-Cycle Shock (-14 to +8)
    const realPolicy = macro.inflation.realPolicyRatePct;
    if (realPolicy >= 0.5 && realPolicy <= 2.2) {
      macroScore += 6;
    } else if (realPolicy >= 0 && realPolicy < 0.5) {
      macroScore += 1;
    } else if (realPolicy < 0) {
      // Negative real policy rate (inflation exceeding repo rate -> tightening risk)
      macroScore -= clamp(Math.abs(realPolicy) * 6 + 3, 3, 10);
    } else if (realPolicy > 2.8) {
      // Overly restrictive real policy rate
      macroScore -= clamp((realPolicy - 2.8) * 4, 0, 8);
    }

    if (typeof macro.monetaryPolicy.policyRateChangeBps === "number" && macro.monetaryPolicy.policyRateChangeBps !== 0) {
      // Surprise hikes weigh on near-term liquidity/duration; cuts provide tailwind
      macroScore += clamp((-macro.monetaryPolicy.policyRateChangeBps / 25) * 3, -10, 10);
    }

    // 1c. Inflation vs RBI 4% ± 2% Target Band (-14 to +12)
    const cpi = macro.inflation.cpiInflationPct;
    if (cpi <= 4.5) {
      macroScore += 12;
    } else if (cpi <= 6.0) {
      macroScore += 12 - ((cpi - 4.5) / 1.5) * 14; // +12 at 4.5% -> -2 at 6.0%
    } else {
      macroScore -= clamp(6 + (cpi - 6.0) * 8, 6, 14);
    }

    // 1d. Sovereign Real Yield & Curve Structure (-12 to +12)
    if (macro.sovereignDebt.real10YYield >= 1.0) macroScore += 6;
    else if (macro.sovereignDebt.real10YYield >= 0.25) macroScore += 2;
    else macroScore -= 6;

    if (macro.sovereignDebt.yieldCurveSlope10Y2Y >= 20) macroScore += 6;
    else if (macro.sovereignDebt.yieldCurveSlope10Y2Y >= 0) macroScore += 1;
    else macroScore -= 8; // Inverted curve

    // 1e. Systemic Liquidity (-8 to +8)
    if (macro.monetaryPolicy.systemLiquidityStatus === "Surplus") macroScore += 8;
    else if (macro.monetaryPolicy.systemLiquidityStatus === "Deficit") macroScore -= 8;

    // 1f. Equity Risk Premium (if available, -6 to +6)
    const erp = macro.valuationAndRiskPremium?.equityRiskPremiumPct;
    if (typeof erp === "number") {
      if (erp >= -0.75) macroScore += 6;
      else if (erp >= -2.5) macroScore += 1;
      else macroScore -= 6;
    }

    const macroHealthScore = round2(clamp(macroScore, 0, 100));

    // ── Pillar 2: Market Breadth & Technicals (0-100, Weight 35%) ───────────
    const adr = micro.marketBreadth.advanceDeclineRatio;
    const pct50 = micro.marketBreadth.pctAbove50Dma;
    const pct200 = micro.marketBreadth.pctAbove200Dma;

    const adrPts = clamp(((adr - 0.5) / 1.5) * 35, 0, 35);
    const dma50Pts = clamp((pct50 / 75) * 35, 0, 35);
    const dma200Pts = clamp((pct200 / 75) * 20, 0, 20);
    const zbtBonus = micro.marketBreadth.breadthThrustSignal ? 10 : 0;

    let hlBonus = 0;
    const highs = micro.marketBreadth.week52HighCount ?? 0;
    const lows = micro.marketBreadth.week52LowCount ?? 0;
    if (highs + lows >= 20) {
      hlBonus = clamp(((highs - lows) / (highs + lows)) * 5, -5, 5);
    }

    const marketBreadthScore = round2(clamp(adrPts + dma50Pts + dma200Pts + zbtBonus + hlBonus, 0, 100));

    // ── Pillar 3: Domestic Institutional / SIP Buffer (0-100, Weight 15%) ──
    const sipPts = clamp(((macro.domesticLiquidity.monthlyMfSipInflowCr - 10000) / 18000) * 40, 0, 40);
    const diiDayPts = clamp(((macro.domesticLiquidity.diiCashNetCr + 1500) / 5000) * 30, 0, 30);
    const dii5dPts = clamp(((macro.domesticLiquidity.diiCumulative5DayNetCr + 5000) / 20000) * 30, 0, 30);
    const domesticSipBufferScore = round2(clamp(sipPts + diiDayPts + dii5dPts, 0, 100));

    // ── Pillar 4: Derivatives & Volatility Health (0-100, Weight 15%) ───────
    const vix = micro.volatility.indiaVix;
    let vixPts: number;
    if (vix <= 12) vixPts = 50;
    else if (vix <= 17) vixPts = 50 - ((vix - 12) / 5) * 18; // 50 -> 32
    else if (vix <= 22) vixPts = 32 - ((vix - 17) / 5) * 20; // 32 -> 12
    else vixPts = clamp(12 - (vix - 22) * 2, 0, 12);

    const pcr = micro.derivativesStructure.niftyPcr;
    let pcrPts = 20;
    if (pcr >= 0.95 && pcr <= 1.35) pcrPts = 28;
    else if (pcr > 1.35) pcrPts = 25; // Oversold contrarian cushion
    else if (pcr < 0.70) pcrPts = 8; // Complacent / overbought correction risk
    else pcrPts = 18;

    let fpiPts = 12;
    if (micro.derivativesStructure.shortSqueezeAlert) {
      fpiPts = 20; // Extreme FPI short positioning with domestic absorption -> squeeze tailwind
    } else if (micro.derivativesStructure.fpiIndexFuturesLongShortRatio >= 0.45 && micro.derivativesStructure.fpiIndexFuturesLongShortRatio <= 0.70) {
      fpiPts = 17;
    } else if (micro.derivativesStructure.fpiIndexFuturesLongShortRatio < 0.30) {
      fpiPts = 10;
    }

    const derivativesHealthScore = round2(clamp(vixPts + pcrPts + fpiPts, 0, 100));

    // ── Exact Weighted Composite (1-to-1 with formula_applied) ──────────────
    const domesticScore = Math.round(
      clamp(
        0.35 * macroHealthScore +
          0.35 * marketBreadthScore +
          0.15 * domesticSipBufferScore +
          0.15 * derivativesHealthScore,
        0,
        100
      )
    );

    let regime: DomesticCompositeSnapshot["domesticRegime"] = "SELECTIVE_STOCK_PICKING";
    let action = "Maintain balanced domestic allocation; focus on quality balance sheets and disciplined position sizing.";

    if (domesticScore >= 72) {
      regime = "DOMESTIC_BULL_EXPANSION";
      action = "Constructive domestic backdrop; prioritize staggered equity deployment in quality domestic leaders while monitoring rate volatility.";
    } else if (domesticScore >= 58) {
      regime = "DEFENSIVE_SIP_BALLAST";
      action = "Continue disciplined systematic investments (SIPs); tilt toward high-ROCE domestic compounders and quality short-to-medium duration debt.";
    } else if (domesticScore < 45) {
      regime = "DOMESTIC_LIQUIDITY_STRESS";
      action = "Elevated macro/liquidity stress; prioritize capital preservation, liquid/sovereign debt buffers, and avoid high-beta mid/small-cap leverage.";
    }

    // FASP-AI Mandatory Low-Confidence Downgrade
    if (opts?.degradedMode) {
      action =
        `Advisory downgraded (confidence ${opts.confidenceScore ?? "low"}% < ${DMIE_CONFIDENCE_THRESHOLD}% threshold due to partial live feed coverage). ` +
        "Avoid tactical allocation shifts until live feeds recover; consult a SEBI-registered Investment Adviser (RIA).";
    }

    const strengths: string[] = [];
    if (macro.domesticLiquidity.monthlyMfSipInflowCr >= 20000) {
      strengths.push(`Structural domestic SIP ballast at ₹${macro.domesticLiquidity.monthlyMfSipInflowCr.toLocaleString("en-IN")} Cr/month`);
    }
    if (micro.marketBreadth.advanceDeclineRatio >= 1.25) {
      strengths.push(`Constructive domestic advance/decline breadth (${micro.marketBreadth.advanceDeclineRatio}x ADR)`);
    }
    if (macro.sovereignDebt.real10YYield >= 1.0) {
      strengths.push(`Positive real sovereign 10Y carry of +${macro.sovereignDebt.real10YYield}% over CPI`);
    }
    if (micro.marketBreadth.breadthThrustSignal) {
      strengths.push(`Confirmed 10-day EMA Zweig Breadth Thrust signal`);
    }

    const vulnerabilities: string[] = [];
    if (macro.monetaryPolicy.stance === "CALIBRATED_TIGHTENING" || macro.monetaryPolicy.stance === "WITHDRAWAL_OF_ACCOMMODATION") {
      vulnerabilities.push(
        `Hawkish RBI MPC stance (${macro.monetaryPolicy.stance}) with policy repo at ${macro.monetaryPolicy.repoRate}%`
      );
    }
    if (macro.inflation.cpiInflationPct > 6.0) {
      vulnerabilities.push(
        `Headline CPI (${macro.inflation.cpiInflationPct}%) breaching RBI's 6.00% upper tolerance band`
      );
    }
    if (macro.inflation.realPolicyRatePct < 0) {
      vulnerabilities.push(`Negative real policy rate (${macro.inflation.realPolicyRatePct}%) signals persistent tightening pressure`);
    }
    if (micro.volatility.indiaVix > 17) {
      vulnerabilities.push(`Elevated India VIX (${micro.volatility.indiaVix}) signalling heightened domestic chop`);
    }
    if (micro.marketBreadth.pctAbove50Dma < 45) {
      vulnerabilities.push(`Narrowing market participation with only ${micro.marketBreadth.pctAbove50Dma}% stocks above 50-DMA`);
    }
    if (opts?.degradedMode) {
      vulnerabilities.push("Degraded live feed coverage — partial results returned with reduced confidence");
    }

    return {
      domesticScore,
      domesticRegime: regime,
      pillarBreakdown: {
        macroHealthScore,
        marketBreadthScore,
        domesticSipBufferScore,
        derivativesHealthScore,
      },
      scoreDelta1D:
        typeof opts?.previousScore1D === "number" ? round2(domesticScore - opts.previousScore1D) : null,
      scoreDelta5D:
        typeof opts?.previousScore5D === "number" ? round2(domesticScore - opts.previousScore5D) : null,
      previousRegime: opts?.previousRegime ?? null,
      keyStrengths: strengths,
      keyVulnerabilities: vulnerabilities,
      recommendedDomesticAction: action,
    };
  }

  /**
   * Persists a daily DMIE snapshot into domestic_market_intelligence_snapshots (idempotent per date).
   */
  async persistSnapshot(
    report: DomesticMarketIntelligenceReport,
    source: "api" | "system" | "cron" = "system"
  ): Promise<{ success: boolean; snapshotDate: string; error?: string }> {
    const snapshotDate = report.calculation_timestamp.slice(0, 10);
    try {
      await ensureSnapshotTable();
      const pb = report.domesticComposite.pillarBreakdown;
      await db.execute(sql`
        INSERT INTO domestic_market_intelligence_snapshots (
          snapshot_date, engine_version,
          domestic_score, domestic_regime,
          macro_health_score, market_breadth_score,
          domestic_sip_buffer_score, derivatives_health_score,
          rbi_repo_rate, rbi_stance, cpi_inflation_pct,
          gsec_10y_yield, equity_risk_premium_pct,
          india_vix, advance_decline_ratio,
          confidence_score, live_feed_ratio, degraded_mode,
          report_payload, source, created_at, updated_at
        ) VALUES (
          ${snapshotDate}::date, ${report.engine_version},
          ${report.domesticComposite.domesticScore}, ${report.domesticComposite.domesticRegime},
          ${pb.macroHealthScore}, ${pb.marketBreadthScore},
          ${pb.domesticSipBufferScore}, ${pb.derivativesHealthScore},
          ${report.macroFactors.monetaryPolicy.repoRate}, ${report.macroFactors.monetaryPolicy.stance},
          ${report.macroFactors.inflation.cpiInflationPct},
          ${report.macroFactors.sovereignDebt.gsec10YYield},
          ${report.macroFactors.valuationAndRiskPremium?.equityRiskPremiumPct ?? null},
          ${report.microFactors.volatility.indiaVix},
          ${report.microFactors.marketBreadth.advanceDeclineRatio},
          ${report.faspAdvisorySummary.confidence_score},
          ${report.dataQuality.effectiveCoverageRatio},
          ${report.dataQuality.degradedMode},
          ${JSON.stringify(report)}::jsonb,
          ${source}, NOW(), NOW()
        )
        ON CONFLICT (snapshot_date) DO UPDATE SET
          engine_version = EXCLUDED.engine_version,
          domestic_score = EXCLUDED.domestic_score,
          domestic_regime = EXCLUDED.domestic_regime,
          macro_health_score = EXCLUDED.macro_health_score,
          market_breadth_score = EXCLUDED.market_breadth_score,
          domestic_sip_buffer_score = EXCLUDED.domestic_sip_buffer_score,
          derivatives_health_score = EXCLUDED.derivatives_health_score,
          rbi_repo_rate = EXCLUDED.rbi_repo_rate,
          rbi_stance = EXCLUDED.rbi_stance,
          cpi_inflation_pct = EXCLUDED.cpi_inflation_pct,
          gsec_10y_yield = EXCLUDED.gsec_10y_yield,
          equity_risk_premium_pct = EXCLUDED.equity_risk_premium_pct,
          india_vix = EXCLUDED.india_vix,
          advance_decline_ratio = EXCLUDED.advance_decline_ratio,
          confidence_score = EXCLUDED.confidence_score,
          live_feed_ratio = EXCLUDED.live_feed_ratio,
          degraded_mode = EXCLUDED.degraded_mode,
          report_payload = EXCLUDED.report_payload,
          source = EXCLUDED.source,
          updated_at = NOW();
      `);
      return { success: true, snapshotDate };
    } catch (err: any) {
      return { success: false, snapshotDate, error: err?.message };
    }
  }

  /**
   * Returns paginated historical DMIE snapshots for SEBI audit trail & time-series visualization.
   */
  async getHistoricalSnapshots(page = 1, limit = 30): Promise<{
    items: Array<{
      snapshotDate: string;
      engineVersion: string;
      domesticScore: number;
      domesticRegime: string;
      macroHealthScore: number;
      marketBreadthScore: number;
      domesticSipBufferScore: number;
      derivativesHealthScore: number;
      rbiRepoRate: number;
      rbiStance: string;
      cpiInflationPct: number;
      gsec10YYield: number;
      indiaVix: number;
      confidenceScore: number;
      degradedMode: boolean;
    }>;
    page: number;
    limit: number;
    total: number;
  }> {
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = clamp(Math.floor(limit), 1, 100);
    const offset = (safePage - 1) * safeLimit;

    try {
      await ensureSnapshotTable();
      const [rowsRes, countRes] = await Promise.all([
        db.execute(sql`
          SELECT
            snapshot_date, engine_version, domestic_score, domestic_regime,
            macro_health_score, market_breadth_score, domestic_sip_buffer_score,
            derivatives_health_score, rbi_repo_rate, rbi_stance, cpi_inflation_pct,
            gsec_10y_yield, india_vix, confidence_score, degraded_mode
          FROM domestic_market_intelligence_snapshots
          ORDER BY snapshot_date DESC
          LIMIT ${safeLimit} OFFSET ${offset}
        `),
        db.execute(sql`SELECT COUNT(*)::int AS total FROM domestic_market_intelligence_snapshots`),
      ]);

      const total = Number((countRes.rows[0] as any)?.total || 0);
      const items = (rowsRes.rows as any[]).map((r) => ({
        snapshotDate: String(r.snapshot_date).slice(0, 10),
        engineVersion: String(r.engine_version),
        domesticScore: parseFloat(r.domestic_score),
        domesticRegime: String(r.domestic_regime),
        macroHealthScore: parseFloat(r.macro_health_score),
        marketBreadthScore: parseFloat(r.market_breadth_score),
        domesticSipBufferScore: parseFloat(r.domestic_sip_buffer_score),
        derivativesHealthScore: parseFloat(r.derivatives_health_score),
        rbiRepoRate: parseFloat(r.rbi_repo_rate),
        rbiStance: String(r.rbi_stance),
        cpiInflationPct: parseFloat(r.cpi_inflation_pct),
        gsec10YYield: parseFloat(r.gsec_10y_yield),
        indiaVix: parseFloat(r.india_vix),
        confidenceScore: Number(r.confidence_score),
        degradedMode: Boolean(r.degraded_mode),
      }));

      return { items, page: safePage, limit: safeLimit, total };
    } catch {
      return { items: [], page: safePage, limit: safeLimit, total: 0 };
    }
  }

  /**
   * Deterministic quantitative backtest evaluator: scores historical macro/micro observations
   * and measures regime separation, forward 20D return monotonicity, and score-return correlation.
   */
  runHistoricalRegimeBacktest(observations: HistoricalBacktestObservation[]): HistoricalBacktestReport {
    const scored = observations.map((obs) => {
      const comp = this.computeDomesticComposite(obs.macro, obs.micro);
      return {
        date: obs.date,
        score: comp.domesticScore,
        regime: comp.domesticRegime,
        fwd20d: obs.forwardNifty20dReturnPct,
      };
    });

    const regimes: DomesticCompositeSnapshot["domesticRegime"][] = [
      "DOMESTIC_BULL_EXPANSION",
      "DEFENSIVE_SIP_BALLAST",
      "SELECTIVE_STOCK_PICKING",
      "DOMESTIC_LIQUIDITY_STRESS",
    ];

    const byRegime: RegimeBacktestMetrics[] = regimes.map((regime) => {
      const bucket = scored.filter((s) => s.regime === regime);
      const n = bucket.length;
      if (n === 0) {
        return {
          regime,
          observations: 0,
          meanScore: 0,
          meanForward20dReturnPct: 0,
          positive20dHitRatePct: 0,
          sharpeProxy20d: 0,
        };
      }
      const meanScore = round2(bucket.reduce((a, b) => a + b.score, 0) / n);
      const meanRet = bucket.reduce((a, b) => a + b.fwd20d, 0) / n;
      const variance = bucket.reduce((a, b) => a + (b.fwd20d - meanRet) ** 2, 0) / Math.max(1, n);
      const stdDev = Math.sqrt(variance);
      const hitRate = (bucket.filter((b) => b.fwd20d > 0).length / n) * 100;

      return {
        regime,
        observations: n,
        meanScore,
        meanForward20dReturnPct: round2(meanRet),
        positive20dHitRatePct: round2(hitRate),
        sharpeProxy20d: stdDev > 0 ? round2((meanRet / stdDev) * Math.sqrt(12)) : 0,
      };
    });

    const bullBucket = byRegime.find((r) => r.regime === "DOMESTIC_BULL_EXPANSION");
    const stressBucket = byRegime.find((r) => r.regime === "DOMESTIC_LIQUIDITY_STRESS");
    const bullMinusStressSpreadPct = round2(
      (bullBucket?.meanForward20dReturnPct ?? 0) - (stressBucket?.meanForward20dReturnPct ?? 0)
    );

    // Pearson correlation between DMIE score and forward 20D Nifty return
    let scoreForwardCorrelation = 0;
    if (scored.length >= 2) {
      const meanX = scored.reduce((a, b) => a + b.score, 0) / scored.length;
      const meanY = scored.reduce((a, b) => a + b.fwd20d, 0) / scored.length;
      let cov = 0;
      let varX = 0;
      let varY = 0;
      for (const s of scored) {
        const dx = s.score - meanX;
        const dy = s.fwd20d - meanY;
        cov += dx * dy;
        varX += dx * dx;
        varY += dy * dy;
      }
      if (varX > 0 && varY > 0) {
        scoreForwardCorrelation = Math.round((cov / Math.sqrt(varX * varY)) * 1000) / 1000;
      }
    }

    return {
      engine_version: this.engineVersion,
      totalObservations: scored.length,
      byRegime,
      bullMinusStressSpreadPct,
      scoreForwardCorrelation,
      isMonotonicBullOverStress: bullMinusStressSpreadPct > 0,
    };
  }

  private async getRecentSnapshotDeltas(): Promise<{
    score1D: number | null;
    score5D: number | null;
    previousRegime: string | null;
    previousRepoRate: number | null;
  }> {
    if (process.env.NODE_ENV === "test") {
      return { score1D: null, score5D: null, previousRegime: null, previousRepoRate: null };
    }
    try {
      const res = await Promise.race([
        db.execute(sql`
          SELECT snapshot_date, domestic_score, domestic_regime, rbi_repo_rate
          FROM domestic_market_intelligence_snapshots
          WHERE snapshot_date < CURRENT_DATE
          ORDER BY snapshot_date DESC
          LIMIT 5
        `),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 400)),
      ]);
      const rows = (res as any)?.rows ?? [];
      if (rows.length === 0) {
        return { score1D: null, score5D: null, previousRegime: null, previousRepoRate: null };
      }
      const prev1 = rows[0];
      const prev5 = rows[rows.length - 1];
      return {
        score1D: prev1?.domestic_score != null ? parseFloat(prev1.domestic_score) : null,
        score5D: prev5?.domestic_score != null ? parseFloat(prev5.domestic_score) : null,
        previousRegime: prev1?.domestic_regime ? String(prev1.domestic_regime) : null,
        previousRepoRate: prev1?.rbi_repo_rate != null ? parseFloat(prev1.rbi_repo_rate) : null,
      };
    } catch {
      return { score1D: null, score5D: null, previousRegime: null, previousRepoRate: null };
    }
  }

  private emitStateShiftEvents(
    report: DomesticMarketIntelligenceReport,
    history: { previousRegime: string | null; previousRepoRate: number | null }
  ): void {
    const { domesticRegime, domesticScore } = report.domesticComposite;
    const { repoRate, stance, policyRateChangeBps } = report.macroFactors.monetaryPolicy;

    if (history.previousRegime && history.previousRegime !== domesticRegime) {
      logger.info("[DMIE] Domestic regime transition detected", {
        event: "DMIE_REGIME_SHIFT",
        from: history.previousRegime,
        to: domesticRegime,
        score: domesticScore,
      });
      this.emit("DMIE_REGIME_SHIFT", {
        from: history.previousRegime,
        to: domesticRegime,
        score: domesticScore,
        timestamp: report.calculation_timestamp,
      });
    }

    if (typeof policyRateChangeBps === "number" && policyRateChangeBps !== 0) {
      logger.info("[DMIE] RBI policy repo rate shift detected", {
        event: "DMIE_RBI_RATE_CHANGE",
        previousRepoRate: history.previousRepoRate,
        newRepoRate: repoRate,
        deltaBps: policyRateChangeBps,
        stance,
      });
      this.emit("DMIE_RBI_RATE_CHANGE", {
        previousRepoRate: history.previousRepoRate,
        newRepoRate: repoRate,
        deltaBps: policyRateChangeBps,
        stance,
        timestamp: report.calculation_timestamp,
      });
    }

    if (report.macroFactors.inflation.cpiInflationPct > 6.0) {
      this.emit("DMIE_INFLATION_BREACH", {
        cpiInflationPct: report.macroFactors.inflation.cpiInflationPct,
        rbiUpperBand: 6.0,
        timestamp: report.calculation_timestamp,
      });
    }

    if (report.microFactors.volatility.indiaVix > 21.0) {
      this.emit("DMIE_VIX_SPIKE", {
        indiaVix: report.microFactors.volatility.indiaVix,
        regime: report.microFactors.volatility.volatilityRegime,
        timestamp: report.calculation_timestamp,
      });
    }
  }

  private reportTelemetry(
    latencyMs: number,
    score: number,
    errors: number,
    staticFallbackCount = 0,
  ): void {
    telemetryBus.report({
      engineId: "domestic-market-intelligence",
      engineName: "Domestic Market Intelligence Engine",
      category: "Risk & Regime",
      reportedAt: new Date().toISOString(),
      latencyMs,
      qualityScore: score,
      itemsProcessed: 12,
      errorCount: errors,
      meta: {
        engineVersion: this.engineVersion,
        staticFallbackCount,
        timestamp: new Date().toISOString(),
      },
    });
  }
}

export const domesticMarketIntelligenceEngine = new DomesticMarketIntelligenceEngine();
export {
  sectorOutlookHeatmapService,
  scoreSectorOutlookHeatmap,
  SECTOR_HEATMAP_VERSION,
  type SectorOutlookHeatmapReport,
  type SectorHeatmapEntry,
} from "./sector-outlook-heatmap-service";
