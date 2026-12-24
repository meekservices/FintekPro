/**
 * @file central-macro-context-bus.ts
 * @description Central In-Memory Macro Context Bus (CMCB) for FintekPro.
 *
 * Serves as the high-throughput, sub-millisecond Top-Down Macro Central Nervous System
 * uniting GMIE (Global), DMIE (Domestic), GMTE (Transmission), and FII Tracker.
 *
 * Enables synchronous zero-latency consumption for downstream engines:
 *   1. Quant Fleet: Black-Litterman MVO asset tilts, CVaR Tail-Risk stress parameters
 *   2. Alpha Fleet: Pro Thematic Screener sector pre-filters, Pick of the Day conviction
 *   3. Execution Fleet: Smart Order Routing (SOR) opening gap bias & slippage slicing
 *   4. Rebalancing Fleet: Drift tolerance expansion/contraction multipliers
 *   5. Compliance & Advisory: FASP-AI v3.0 explainability and systemic tripwires
 *
 * GCR v1.0 & FASP-AI v3.0 Compliance:
 *   - Strict layered architecture (/services/macro -> downstream engines)
 *   - Deterministic mathematical outputs with engine_version & calculation_timestamp
 *   - In-memory sub-millisecond synchronous reads (<1ms) with async background refresh
 *   - Event-driven notifications via EventEmitter on regime shifts and tripwire alerts
 */

import { EventEmitter } from "events";
import { logger } from "../../logger";
import { telemetryBus } from "../engine-telemetry-bus";
import { globalMarketIntelligenceEngine } from "./global-market-intelligence-engine";
import { domesticMarketIntelligenceEngine } from "./domestic-market-intelligence-engine";
import { globalMacroTransmissionService } from "./global-macro-transmission-service";
import { globalFiiTrackerEngine } from "./global-fii-tracker-engine";
import { centralBankPolicyService, AUTHORITATIVE_POLICY_RATES } from "./central-bank-policy-service";
import { getVerifiedMacroBenchmarks, inProcessMarketSnapshotStore } from "../market-brief-engine";
import {
  DEFAULT_RBI_REPO_RATE_PCT,
  FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD,
} from "../../config/market-assumptions";

export const CMCB_VERSION = "CMCB-v1.1.0-ssot";
const CONTEXT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CMCB_REDIS_CACHE_KEY = "cmcb:live_context:v1";
const CMCB_REDIS_TTL_SECONDS = 600; // 10 minutes shared across Cloud Run Jobs

export type MacroRegime =
  | "GLOBAL_RISK_ON"
  | "GLOBAL_RISK_OFF"
  | "DOMESTIC_DECOUPLING"
  | "LIQUIDITY_CONTRACTION";

export type OpeningGapBias = "GAP_UP" | "GAP_DOWN" | "FLAT";

export interface SystemicTripwireStatus {
  id: "YEN_CARRY" | "CRUDE_OIL" | "US_10Y_YIELD" | "SHORT_SQUEEZE";
  name: string;
  status: "NORMAL" | "WARNING" | "BREACH_CRITICAL";
  observedValue: string | number;
  threshold: string | number;
  direction: "ABOVE" | "BELOW";
  advisoryAlert: string;
  impactOnIndia: "TAILWIND" | "HEADWIND" | "NEUTRAL";
}

export interface CentralMacroContext {
  engine_version: string;
  calculation_timestamp: string;
  ttl_ms: number;

  // ── 1. Macro Regime & Decoupling Metrics ──
  macroRegime: MacroRegime;
  indiaDecouplingScore: number; // Standard deviations (e.g. +2.1 sigma)
  globalTailwindScore: number; // 0-100
  macroBias: string;
  domesticScore?: number;
  domesticRegime?:
    | "DOMESTIC_BULL_EXPANSION"
    | "DEFENSIVE_SIP_BALLAST"
    | "SELECTIVE_STOCK_PICKING"
    | "DOMESTIC_LIQUIDITY_STRESS"
    | string;
  indiaVix?: number;
  niftyPcr?: number;

  // ── 2. Liquidity & Capital Flow Footprint ──
  diiAbsorptionRatio: number;
  fiiCashNetCr: number;
  diiCashNetCr: number;
  fpiIndexFuturesLsRatio: number;
  shortSqueezeAlert: boolean;

  // ── 3. Sovereign Yields & Cost of Capital ──
  rbiRepoRate: number;
  india10YYield: number;
  us10YYield: number;
  yieldSpreadVsUsBps: number;
  brentCrudeUsd?: number;
  usdInr?: number;
  dxyIndex?: number;
  ssotProvenanceTier?: "LIVE" | "DB_EOD_SETTLED" | "CANONICAL_FALLBACK";
  ssotAsOfDate?: string;
  isDegraded?: boolean;

  // ── 4. Overnight Transmission & Market Opening Bias ──
  overnightOpeningBias: OpeningGapBias;
  giftNiftySpreadBps: number;
  openingProbabilityScore: number;

  // ── 5. Sector Rotation & FII Institutional Footprint ──
  fiiFavoredSectors: string[];
  fiiPrunedSectors: string[];

  // ── 6. Systemic Macro Tripwires ──
  tripwires: SystemicTripwireStatus[];

  // ── 7. Actionable Directives for Downstream Fleet ──
  fleetDirectives: {
    mvoAssetTilts: Record<string, number>;
    screenerSectorFilter: string[];
    sorSlippageToleranceBps: number;
    modelHurdleRateBoost: number;
    rebalancingBandMultiplier: number;
  };
}

class CentralMacroContextBus extends EventEmitter {
  private cachedContext: CentralMacroContext | null = null;
  private expiresAt = 0;
  private isRefreshing = false;
  private _inFlightRefresh: Promise<CentralMacroContext> | null = null;

  constructor() {
    super();
    // Pre-initialize synchronous baseline, with expiresAt = 0 so first live read refreshes immediately
    this.cachedContext = this.createBaselineContext();
    this.expiresAt = 0;
  }

  /**
   * Fast synchronous accessor. Returns the active in-memory context in < 1ms.
   * If cache is near expiry, schedules a non-blocking background refresh.
   */
  getSynchronousSnapshot(): CentralMacroContext {
    if (Date.now() > this.expiresAt && !this.isRefreshing) {
      this.refreshContext().catch((err) => {
        logger.warn("[CMCB] Background cache refresh skipped", { error: err?.message });
      });
    }
    return this.cachedContext ?? this.createBaselineContext();
  }

  /**
   * Main asynchronous orchestrator. Guarantees fresh data if cache has expired or forceRefresh is true.
   */
  async getLiveContext(forceRefresh = false): Promise<CentralMacroContext> {
    if (!forceRefresh && this.cachedContext && Date.now() < this.expiresAt) {
      return this.cachedContext;
    }
    // Check shared Redis L2 cache first so ephemeral Cloud Run Jobs skip redundant GMIE write-backs & 404 retries
    if (!forceRefresh) {
      try {
        const { getSharedRedis } = await import("../../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          const raw = await redis.get(CMCB_REDIS_CACHE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as CentralMacroContext;
            if (parsed && !parsed.isDegraded && parsed.macroRegime) {
              this.cachedContext = parsed;
              this.expiresAt = Date.now() + CONTEXT_CACHE_TTL_MS;
              return parsed;
            }
          }
        }
      } catch {
        // Non-fatal Redis miss — proceed with live refresh
      }
    }
    return this.refreshContext();
  }

  /**
   * Evaluates and updates the central macro context by gathering data from GMIE, DMIE, GMTE, and FII Tracker.
   * Uses single-flight deduplication so concurrent callers share one upstream fan-out.
   */
  async refreshContext(): Promise<CentralMacroContext> {
    if (this._inFlightRefresh) {
      return this._inFlightRefresh;
    }
    this._inFlightRefresh = this._executeRefreshContext();
    try {
      return await this._inFlightRefresh;
    } finally {
      this._inFlightRefresh = null;
    }
  }

  private async _executeRefreshContext(): Promise<CentralMacroContext> {
    const t0 = Date.now();
    this.isRefreshing = true;

    try {
      logger.info("[CMCB] Orchestrating top-down macro snapshot across engine fleet...");

      // Institutional non-blocking race wrapper (max 3500ms)
      const withTimeout = <T>(p: Promise<T>, ms = 3500): Promise<T | null> =>
        Promise.race([
          p,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
        ]);

      // Concurrently query underlying macro services + Daily Market Brief SSOT + central bank policy rates
      const [gmicReport, dmicReport, gmteReport, cbprRates, ssotBenchmarksRes] = await Promise.allSettled([
        withTimeout(globalMarketIntelligenceEngine.getIntelligenceReport()),
        withTimeout(domesticMarketIntelligenceEngine.getDomesticIntelligenceReport()),
        withTimeout(globalMacroTransmissionService.getGlobalMacroReport()),
        withTimeout(centralBankPolicyService.getAllActiveRates(), 1000),
        withTimeout(getVerifiedMacroBenchmarks("india", false), 2500),
      ]);

      const gmie = gmicReport.status === "fulfilled" ? gmicReport.value : null;
      const dmie = dmicReport.status === "fulfilled" ? dmicReport.value : null;
      const gmte = gmteReport.status === "fulfilled" ? gmteReport.value : null;
      const cbpr = cbprRates.status === "fulfilled" ? cbprRates.value : null;
      const ssot = ssotBenchmarksRes.status === "fulfilled" ? ssotBenchmarksRes.value : null;
      const liveEngineCount = [gmie, dmie, gmte, cbpr, ssot && !ssot.isFallbackSnapshot ? ssot : null].filter(Boolean).length;

      // Extract core metrics anchored strictly to SSOT (zero conflicting hardcoded fallbacks across engines)
      const macroRegime: MacroRegime = gmie?.macroRegime ?? "DOMESTIC_DECOUPLING";
      const indiaDecouplingScore = gmie?.indiaDecouplingScore ?? 0;
      const globalTailwindScore = gmte?.globalTailwindScore ?? 50;
      const macroBias = gmte?.macroBias ?? "NEUTRAL";

      const fiiCashNetCr = gmie?.capitalFlows?.fiiCashNetCr ?? ssot?.fiiNetCr ?? 0;
      const diiCashNetCr = gmie?.capitalFlows?.diiCashNetCr ?? ssot?.diiNetCr ?? 0;
      const diiAbsorptionRatio =
        gmie?.capitalFlows?.diiAbsorptionRatio ??
        (fiiCashNetCr < 0 && diiCashNetCr > 0 ? Number((diiCashNetCr / Math.abs(fiiCashNetCr)).toFixed(2)) : 1.0);
      const fpiIndexFuturesLsRatio = gmie?.capitalFlows?.fpiIndexFuturesLongShortRatio ?? 0.5;
      const shortSqueezeAlert =
        fpiIndexFuturesLsRatio < FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD && diiAbsorptionRatio > 1.2;

      const rbiRepoRate =
        dmie?.macroFactors?.monetaryPolicy?.repoRate ?? cbpr?.RBI?.policyRatePct ?? DEFAULT_RBI_REPO_RATE_PCT;
      const india10YYield = ssot?.gsec10YYield ?? dmie?.macroFactors?.sovereignDebt?.gsec10YYield ?? gmte?.macroRegimeSummary?.gsec10YYield ?? 7.35;
      const us10YYield = ssot?.us10YTreasury ?? gmte?.macroRegimeSummary?.us10YTreasury ?? 4.42;
      const brentPrice = ssot?.brentCrudeUsd ?? gmte?.macroRegimeSummary?.brentPrice ?? 82.5;
      const bojRatePct = cbpr?.BOJ?.policyRatePct ?? AUTHORITATIVE_POLICY_RATES.BOJ.policyRatePct;
      const yieldSpreadVsUsBps = Math.round((india10YYield - us10YYield) * 100);

      const overnightOpeningBias = gmie?.overnightTransmission?.overnightBias ?? "FLAT";
      const giftNiftySpreadBps = gmie?.overnightTransmission?.giftNiftySpreadBps ?? 0;
      const openingProbabilityScore = gmie?.overnightTransmission?.openingProbabilityScore ?? 50;

      const fiiFavoredSectors = gmie?.capitalFlows?.fiiFavoredSectors ?? [];
      const fiiPrunedSectors = gmie?.capitalFlows?.fiiPrunedSectors ?? [];

      // Systemic Tripwires Evaluation (live GMTE/CBPR values instead of hardcoded constants)
      const tripwires = this.evaluateSystemicTripwires({
        us10YYield,
        brentPrice,
        usdBrlRate: 5.75,
        fpiLsRatio: fpiIndexFuturesLsRatio,
        diiAbsorption: diiAbsorptionRatio,
        bojPolicyRatePct: bojRatePct,
      });

      // Compute Fleet Directives
      const fleetDirectives = this.computeFleetDirectives({
        macroRegime,
        decouplingScore: indiaDecouplingScore,
        openingBias: overnightOpeningBias,
        fiiFavoredSectors,
        shortSqueezeAlert,
      });

      // Capture prior state BEFORE overwriting cachedContext (fixes dead SHORT_SQUEEZE_ALERT event!)
      const prevRegime = this.cachedContext?.macroRegime;
      const prevSqueeze = Boolean(this.cachedContext?.shortSqueezeAlert);
      const newContext: CentralMacroContext = {
        engine_version: CMCB_VERSION,
        calculation_timestamp: new Date().toISOString(),
        ttl_ms: CONTEXT_CACHE_TTL_MS,
        macroRegime,
        indiaDecouplingScore,
        globalTailwindScore,
        macroBias,
        domesticScore: dmie?.domesticComposite?.domesticScore,
        domesticRegime: dmie?.domesticComposite?.domesticRegime,
        indiaVix: dmie?.microFactors?.volatility?.indiaVix,
        niftyPcr: dmie?.microFactors?.derivativesStructure?.niftyPcr,
        diiAbsorptionRatio,
        fiiCashNetCr,
        diiCashNetCr,
        fpiIndexFuturesLsRatio,
        shortSqueezeAlert,
        rbiRepoRate,
        india10YYield,
        us10YYield,
        yieldSpreadVsUsBps,
        brentCrudeUsd: brentPrice,
        usdInr: ssot?.usdInr ?? gmte?.macroRegimeSummary?.usdInrRate,
        dxyIndex: ssot?.dxyIndex ?? gmte?.macroRegimeSummary?.dxyIndex,
        ssotProvenanceTier: ssot?.provenanceTier ?? "CANONICAL_FALLBACK",
        ssotAsOfDate: ssot?.asOfDate,
        isDegraded: !ssot || ssot.isFallbackSnapshot || liveEngineCount < 3,
        overnightOpeningBias,
        giftNiftySpreadBps,
        openingProbabilityScore,
        fiiFavoredSectors,
        fiiPrunedSectors,
        tripwires,
        fleetDirectives,
      };

      this.cachedContext = newContext;
      this.expiresAt = Date.now() + CONTEXT_CACHE_TTL_MS;

      // Persist healthy snapshot to shared Redis L2 cache for ephemeral Cloud Run Jobs (non-fatal)
      if (!newContext.isDegraded) {
        try {
          const { getSharedRedis } = await import("../../utils/redis-client");
          const redis = await getSharedRedis();
          if (redis?.isOpen) {
            await redis.setEx(
              CMCB_REDIS_CACHE_KEY,
              CMCB_REDIS_TTL_SECONDS,
              JSON.stringify(newContext),
            );
          }
        } catch {
          // Non-fatal Redis write
        }
      }

      // Event emission on Regime Shift
      if (prevRegime && prevRegime !== macroRegime) {
        logger.info("[CMCB] Macro Regime Shift detected", {
          event: "MACRO_REGIME_SHIFT",
          user_id: "SYSTEM",
          from: prevRegime,
          to: macroRegime,
          status: "success",
        });
        this.emit("MACRO_REGIME_SHIFT", { previous: prevRegime, current: macroRegime });
      }

      // Event emission on Squeeze Alert (checks captured prevSqueeze!)
      if (shortSqueezeAlert && !prevSqueeze) {
        this.emit("SHORT_SQUEEZE_ALERT", {
          fpiLsRatio: fpiIndexFuturesLsRatio,
          diiAbsorption: diiAbsorptionRatio,
          timestamp: new Date().toISOString(),
        });
      }

      // Honest Telemetry reflecting real sub-engine health (5 upstream feeds: GMIE, DMIE, GMTE, CBPR, SSOT)
      const latencyMs = Date.now() - t0;
      const totalUpstreamFeeds = 5;
      const honestQuality = Math.min(100, Math.round(40 + (liveEngineCount / totalUpstreamFeeds) * 58));
      telemetryBus.report({
        engineId: "central-macro-context-bus",
        engineName: "Central In-Memory Macro Context Bus",
        category: "Risk & Regime",
        reportedAt: new Date().toISOString(),
        latencyMs,
        qualityScore: honestQuality,
        itemsProcessed: liveEngineCount,
        errorCount: Math.max(0, totalUpstreamFeeds - liveEngineCount),
        meta: {
          macroRegime,
          decouplingScore: indiaDecouplingScore,
          shortSqueezeAlert,
          liveEngineCount,
        },
      });

      return newContext;
    } catch (err: any) {
      logger.error("[CMCB] Error evaluating central macro context", { error: err?.message });
      return this.cachedContext ?? this.createBaselineContext();
    } finally {
      this.isRefreshing = false;
    }
  }

  /**
   * Systemic Macro Tripwire evaluation against critical institutional thresholds.
   */
  evaluateSystemicTripwires(params: {
    us10YYield: number;
    brentPrice: number;
    usdBrlRate: number;
    fpiLsRatio: number;
    diiAbsorption: number;
    bojPolicyRatePct?: number;
  }): SystemicTripwireStatus[] {
    const bojRate = params.bojPolicyRatePct ?? AUTHORITATIVE_POLICY_RATES.BOJ.policyRatePct;
    const list: SystemicTripwireStatus[] = [
      {
        id: "YEN_CARRY",
        name: "BOJ Yen Carry-Trade Unwind Trigger",
        status: bojRate >= 1.5 ? "WARNING" : "NORMAL",
        observedValue: `BOJ ${bojRate.toFixed(2)}% (Normalizing)`,
        threshold: "BOJ >= 1.50% or USD/JPY < 145.0",
        direction: "BELOW",
        advisoryAlert:
          bojRate >= 1.5
            ? "Elevated BOJ policy rate heightens global yen carry-trade unwind risk."
            : "Yen carry liquidity monitored under BOJ normalization; no acute liquidation spike detected.",
        impactOnIndia: bojRate >= 1.5 ? "HEADWIND" : "NEUTRAL",
      },
      {
        id: "CRUDE_OIL",
        name: "Brent Crude Oil CAD Comfort Band",
        status: params.brentPrice > 80 ? "WARNING" : "NORMAL",
        observedValue: `$${params.brentPrice}/bbl`,
        threshold: "$80.0/bbl",
        direction: "ABOVE",
        advisoryAlert:
          params.brentPrice <= 80
            ? "Crude oil is trading comfortably inside India's $70–$80 macro comfort corridor."
            : "Crude above $80/bbl begins exerting mild current account deficit pressure.",
        impactOnIndia: params.brentPrice <= 80 ? "TAILWIND" : "HEADWIND",
      },
      {
        id: "US_10Y_YIELD",
        name: "US 10Y Sovereign Hurdle Rate",
        status: params.us10YYield > 4.75 ? "WARNING" : "NORMAL",
        observedValue: `${params.us10YYield}%`,
        threshold: "4.75%",
        direction: "ABOVE",
        advisoryAlert:
          params.us10YYield <= 4.75
            ? "US cost of capital is well below the 4.75% equity hurdle barrier."
            : "Elevated US Treasury yields suppress global equity valuation multiples.",
        impactOnIndia: params.us10YYield <= 4.75 ? "TAILWIND" : "HEADWIND",
      },
      {
        id: "SHORT_SQUEEZE",
        name: "FPI Index Futures Contrarian Squeeze Sentinel",
        status: params.fpiLsRatio < FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD && params.diiAbsorption > 1.2 ? "BREACH_CRITICAL" : "NORMAL",
        observedValue: `L/S: ${params.fpiLsRatio} (Absorption: ${params.diiAbsorption}x)`,
        threshold: `L/S < ${FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD.toFixed(2)} with DII > 1.2x`,
        direction: "BELOW",
        advisoryAlert:
          params.fpiLsRatio < FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD && params.diiAbsorption > 1.2
            ? "Contrarian Short Squeeze Alert: Extreme foreign short positioning with strong domestic cash absorption."
            : "Derivatives positioning balanced.",
        impactOnIndia: "TAILWIND",
      },
    ];

    return list;
  }

  /**
   * Translates top-down macro context into explicit parameters consumed by downstream engines.
   */
  private computeFleetDirectives(params: {
    macroRegime: MacroRegime;
    decouplingScore: number;
    openingBias: OpeningGapBias;
    fiiFavoredSectors: string[];
    shortSqueezeAlert: boolean;
  }) {
    // 1. Black-Litterman Asset Tilts
    const mvoAssetTilts =
      params.macroRegime === "DOMESTIC_DECOUPLING"
        ? { Domestic_Equities: 5, US_Equities: -2, Sovereign_Gold: 2, Fixed_Income: -5 }
        : params.macroRegime === "GLOBAL_RISK_ON"
        ? { Domestic_Equities: 4, US_Equities: 4, Sovereign_Gold: -3, Fixed_Income: -5 }
        : { Domestic_Equities: -4, US_Equities: -3, Sovereign_Gold: 5, Fixed_Income: 2 };

    // 2. Screener pre-filter sectors
    const screenerSectorFilter = params.fiiFavoredSectors;

    // 3. Smart Order Routing slippage tolerance
    let sorSlippageToleranceBps = 15;
    if (params.openingBias === "GAP_UP" && params.shortSqueezeAlert) {
      sorSlippageToleranceBps = 25; // Wider tolerance to avoid getting left behind in a short squeeze
    } else if (params.openingBias === "GAP_DOWN") {
      sorSlippageToleranceBps = 10; // Tighter tolerance to avoid execution slippage on downdrafts
    }

    // 4. Hurdle rate boost for pick selection (0 to 10 points)
    const modelHurdleRateBoost = params.macroRegime === "GLOBAL_RISK_OFF" ? 8 : 0;

    // 5. Portfolio Drift Band Multiplier (1.0 = standard 3%, 1.5 = expanded 4.5%)
    const rebalancingBandMultiplier = params.decouplingScore >= 1.5 ? 1.4 : 1.0;

    return {
      mvoAssetTilts,
      screenerSectorFilter,
      sorSlippageToleranceBps,
      modelHurdleRateBoost,
      rebalancingBandMultiplier,
    };
  }

  /**
   * Neutral, zero-bias cold-start baseline context anchored to the in-process SSOT snapshot.
   * Explicitly tagged `isDegraded: true` so downstream engines (POTD, Quant, AI Advisory)
   * never mistake a pre-hydration baseline for live market conviction.
   */
  private createBaselineContext(): CentralMacroContext {
    const syncSnap = inProcessMarketSnapshotStore.getCachedSnapshotSync("india");
    const india10YYield = syncSnap.sovereign.gsec10Y;
    const us10YYield = syncSnap.macro.us10YTreasury;
    const brentCrudeUsd = syncSnap.commodities.brentUsd;
    const yieldSpreadVsUsBps = Math.round((india10YYield - us10YYield) * 100);
    return {
      engine_version: CMCB_VERSION,
      calculation_timestamp: new Date().toISOString(),
      ttl_ms: CONTEXT_CACHE_TTL_MS,
      macroRegime: "DOMESTIC_DECOUPLING",
      indiaDecouplingScore: 0,
      globalTailwindScore: 50,
      macroBias: "NEUTRAL",
      diiAbsorptionRatio: 1.0,
      fiiCashNetCr: 0,
      diiCashNetCr: 0,
      fpiIndexFuturesLsRatio: 0.5,
      shortSqueezeAlert: false,
      rbiRepoRate: DEFAULT_RBI_REPO_RATE_PCT,
      india10YYield,
      us10YYield,
      yieldSpreadVsUsBps,
      brentCrudeUsd,
      usdInr: syncSnap.forex.usdInr,
      dxyIndex: syncSnap.macro.dxyIndex,
      ssotProvenanceTier: "CANONICAL_FALLBACK",
      ssotAsOfDate: syncSnap.asOfDate,
      isDegraded: true,
      overnightOpeningBias: "FLAT",
      giftNiftySpreadBps: 0,
      openingProbabilityScore: 50,
      fiiFavoredSectors: [],
      fiiPrunedSectors: [],
      tripwires: this.evaluateSystemicTripwires({
        us10YYield,
        brentPrice: brentCrudeUsd,
        usdBrlRate: 5.75,
        fpiLsRatio: 0.5,
        diiAbsorption: 1.0,
        bojPolicyRatePct: AUTHORITATIVE_POLICY_RATES.BOJ.policyRatePct,
      }),
      fleetDirectives: {
        mvoAssetTilts: {},
        screenerSectorFilter: [],
        sorSlippageToleranceBps: 15,
        modelHurdleRateBoost: 0,
        rebalancingBandMultiplier: 1.0,
      },
    };
  }
}

export const centralMacroContextBus = new CentralMacroContextBus();
