/**
 * @file server/services/sovereign-yield-curve-service.ts
 * @description Dynamic Sovereign G-Sec Yield Curve Service (2Y, 5Y, 10Y, T-Bills, Repo & Real Yield)
 *              backed by the `sovereign_yield_curve` PostgreSQL table and mirrored to `golden_prices`.
 *
 *Serves as the dynamic Single Source of Truth (SSOT) for:
 *  - Daily Market Brief Engine (2Y G-Sec, 5Y G-Sec, 10Y Benchmark G-Sec, 10Y–2Y slope in bps, Real Yield)
 *  - 6-Model Intrinsic Fair Value Engine (DCF WACC & Damodaran 2-Stage DDM cost of equity)
 *  - Model Portfolio Quant & Metrics Engines (Sharpe, Sortino, Black-Litterman equilibrium excess returns)
 *  - Bharat AlphaBaskets & POTD Derivative Black-Scholes Option Pricing
 *
 * GCR v1.0 Compliance:
 *  - Multi-provider live waterfall with retry + exponential backoff (max 3 retries)
 *  - Drizzle ORM persistence with `idempotency_key`, `created_at`, `updated_at`, `source`
 *  - Every output includes `engine_version`, `calculation_timestamp`, `inputs_used`, `formula_applied`,
 *    and `intermediate_steps`
 *  - Paginated history endpoint (`page`, `limit`, `total`)
 */

import { and, count, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  goldenPrices,
  governmentSecurities,
  sovereignYieldCurve,
} from "@shared/schema";
import {
  DEFAULT_INDIA_10Y_GSEC_YIELD_PCT,
  DEFAULT_INDIA_2Y_GSEC_YIELD_PCT,
  DEFAULT_INDIA_5Y_GSEC_YIELD_PCT,
  DEFAULT_RBI_REPO_RATE_PCT,
  setHydratedIndia10YGSecYield,
  setHydratedIndia2YGSecYield,
  setHydratedIndia5YGSecYield,
} from "../config/market-assumptions";
import { retryWithBackoff } from "../utils/retry-with-backoff";
import { telemetryBus } from "./engine-telemetry-bus";

export const SOVEREIGN_YIELD_CURVE_ENGINE_VERSION = "sovereign-curve@1.0.0";

const IN_MEMORY_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface SovereignYieldCurveSnapshot {
  curveDate: string;
  tbill91d: number;
  tbill182d: number;
  tbill364d: number;
  yield1y: number;
  yield2y: number;
  yield5y: number;
  yield10y: number;
  yield30y: number;
  repoRate: number;
  trepsWar: number;
  indiaCpiPct: number;
  realYield10y: number;
  spread10yMinus2yBps: number;
  curveSlope: "Normal Upward" | "Flat" | "Inverted";
  curveSlopeFormatted: string;
  benchmark2y: {
    isin: string;
    securityName: string;
    yieldPercent: number;
    cleanPrice: number;
  };
  benchmark10y: {
    isin: string;
    securityName: string;
    yieldPercent: number;
    cleanPrice: number;
  };
  sovereignYields: Array<{
    tenor: "10Y" | "5Y" | "2Y" | "1Y";
    securityName: string;
    isin?: string;
    yieldPercent: number;
    changeBps: number;
    cleanPrice: number;
  }>;
  isLive: boolean;
  dataProvider: string;
  confidenceScore: number;
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: Record<string, string | number | boolean>;
  formula_applied: string;
  intermediate_steps: Record<string, string | number>;
}

/**
 * Purpose: Validate whether a candidate Indian sovereign G-Sec yield (%) lies in a sane institutional band.
 * Inputs: val (unknown).
 * Outputs: Validated finite yield in [3.0, 15.0] or null.
 * Edge cases: Filters out 0, NaN, negative, or corrupted ticks (>15%).
 */
function parseValidYieldPct(val: unknown): number | null {
  const n = typeof val === "number" ? val : Number.parseFloat(String(val ?? ""));
  if (!Number.isFinite(n) || n < 3.0 || n > 15.0) return null;
  return Math.round(n * 10000) / 10000;
}

/**
 * Purpose: Classify India sovereign yield curve shape from 10Y minus 2Y spread in bps.
 * Inputs: spreadBps (integer).
 * Outputs: "Normal Upward" | "Flat" | "Inverted".
 * Edge cases: 0..15 bps is classified as "Flat"; < 0 bps is "Inverted".
 */
export function classifySovereignSlope(
  spreadBps: number,
): "Normal Upward" | "Flat" | "Inverted" {
  if (spreadBps < 0) return "Inverted";
  if (spreadBps <= 15) return "Flat";
  return "Normal Upward";
}

/**
 * Purpose: Fetch live traded sovereign bond yield (%) from Yahoo Finance chart feed (`IN10Y.NS` / `IN02Y.NS`)
 *          with bounded timeout and retry-with-backoff.
 * Inputs: ticker (string).
 * Outputs: Yield percentage (e.g. 6.84) or null when unreachable/offline.
 * Edge cases: Skips network call automatically in unit-test environments (`VITEST=true` or `NODE_ENV=test`).
 */
async function fetchYahooSovereignYieldPct(ticker: string): Promise<number | null> {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return null;
  try {
    return await retryWithBackoff(
      async () => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=2d&interval=1d`;
        const res = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as any;
        const metaPrice = parseValidYieldPct(
          json?.chart?.result?.[0]?.meta?.regularMarketPrice,
        );
        if (metaPrice !== null) return metaPrice;
        const closes: unknown[] =
          json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
        for (let i = closes.length - 1; i >= 0; i--) {
          const parsed = parseValidYieldPct(closes[i]);
          if (parsed !== null) return parsed;
        }
        return null;
      },
      { maxRetries: 2, baseDelayMs: 250 },
    );
  } catch {
    return null;
  }
}

class SovereignYieldCurveService {
  private _memCache: { expiresAt: number; snapshot: SovereignYieldCurveSnapshot } | null =
    null;

  /**
   * Purpose: Hydrate the global `market-assumptions.ts` synchronous 10Y, 5Y, and 2Y caches
   *          whenever a curve snapshot is loaded or refreshed.
   * Inputs: snap (SovereignYieldCurveSnapshot).
   * Outputs: void.
   * Edge cases: Safe even if optional tenors are equal to baseline.
   */
  private hydrateGlobalAssumptions(snap: SovereignYieldCurveSnapshot): void {
    setHydratedIndia10YGSecYield(
      snap.yield10y / 100,
      snap.dataProvider,
      snap.isLive,
      IN_MEMORY_TTL_MS,
    );
    setHydratedIndia2YGSecYield(
      snap.yield2y / 100,
      snap.dataProvider,
      snap.isLive,
      IN_MEMORY_TTL_MS,
    );
    setHydratedIndia5YGSecYield(
      snap.yield5y / 100,
      snap.dataProvider,
      snap.isLive,
      IN_MEMORY_TTL_MS,
    );
  }

  /**
   * Purpose: Retrieve the latest dynamic India Sovereign Yield Curve (including 2Y, 5Y, and 10Y G-Sec),
   *          resolving live feeds -> `sovereign_yield_curve` DB -> `golden_prices` EOD -> canonical SSOT.
   * Inputs: options ({ forceRefresh?, persist?, source?, idempotencyKey?, userId? }).
   * Outputs: SovereignYieldCurveSnapshot.
   * Edge cases: Never throws; if DB and network are unreachable, returns deterministic canonical curve.
   */
  async getLatestCurve(
    options: {
      forceRefresh?: boolean;
      persist?: boolean;
      source?: "api" | "system" | "cron";
      idempotencyKey?: string;
      userId?: string;
    } = {},
  ): Promise<SovereignYieldCurveSnapshot> {
    const startedAt = Date.now();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    if (
      !options.forceRefresh &&
      this._memCache &&
      this._memCache.expiresAt > startedAt
    ) {
      return this._memCache.snapshot;
    }

    // 1. Check persisted `sovereign_yield_curve` table first when not forcing a live refresh
    if (!options.forceRefresh) {
      try {
        const rows = await db
          .select()
          .from(sovereignYieldCurve)
          .orderBy(desc(sovereignYieldCurve.curveDate), desc(sovereignYieldCurve.updatedAt))
          .limit(1);

        const latestRow = rows[0];
        if (latestRow) {
          const y10 = parseValidYieldPct(latestRow.yield10y);
          const y2 = parseValidYieldPct(latestRow.yield2y);
          const ageMs = startedAt - new Date(latestRow.updatedAt).getTime();
          if (y10 !== null && y2 !== null && ageMs < 6 * 60 * 60 * 1000) {
            const snap = this.rowToSnapshot(latestRow, y10, y2);
            this._memCache = { expiresAt: startedAt + IN_MEMORY_TTL_MS, snapshot: snap };
            this.hydrateGlobalAssumptions(snap);
            return snap;
          }
        }
      } catch {
        // Table may not exist yet in unit test / pre-migration env — continue to live/fallback resolution
      }
    }

    // 2. Dynamic Multi-Source Resolution for 2Y, 5Y, and 10Y G-Sec
    let yield10y: number | null = null;
    let yield5y: number | null = null;
    let yield2y: number | null = null;
    let tbill91d = 6.05;
    let tbill182d = 6.18;
    let tbill364d = 6.28;
    let repoRate = DEFAULT_RBI_REPO_RATE_PCT;
    let trepsWar = Number((repoRate - 0.08).toFixed(2));
    let indiaCpiPct = 5.21;
    let isLive = false;
    const providersUsed: string[] = [];

    let benchmarkIsin10y = "IN0020240019";
    let benchmarkName10y = "7.10% GS 2034 (10-Year Benchmark)";
    let cleanPrice10y = 99.65;

    let benchmarkIsin2y = "IN0020240068";
    let benchmarkName2y = "6.85% GS 2028 (2-Year Sovereign)";
    let cleanPrice2y = 100.55;

    // Source A: Active traded NSE NCB `government_securities` benchmarks (2Y, 5Y, 10Y)
    try {
      const gsecRows = await db
        .select({
          isin: governmentSecurities.isin,
          securityName: governmentSecurities.securityName,
          tenorYears: governmentSecurities.tenorYears,
          yieldToMaturity: governmentSecurities.yieldToMaturity,
          currentPrice: governmentSecurities.currentPrice,
        })
        .from(governmentSecurities)
        .where(
          and(
            eq(governmentSecurities.tradingStatus, "active"),
            gte(sql`CAST(${governmentSecurities.tenorYears} AS DECIMAL)`, 1.5),
            lte(sql`CAST(${governmentSecurities.tenorYears} AS DECIMAL)`, 12.0),
          ),
        )
        .orderBy(desc(governmentSecurities.lastUpdated))
        .limit(30);

      for (const row of gsecRows) {
        const tenor = Number(row.tenorYears ?? 0);
        const ytm = parseValidYieldPct(row.yieldToMaturity);
        if (ytm === null) continue;
        if (yield2y === null && tenor >= 1.5 && tenor <= 2.8) {
          yield2y = ytm;
          benchmarkIsin2y = row.isin || benchmarkIsin2y;
          benchmarkName2y = row.securityName || benchmarkName2y;
          if (row.currentPrice && Number(row.currentPrice) > 70) {
            cleanPrice2y = Number(Number(row.currentPrice).toFixed(2));
          }
          providersUsed.push("NSE_NCB_2Y");
          isLive = true;
        } else if (yield5y === null && tenor >= 4.2 && tenor <= 5.8) {
          yield5y = ytm;
          providersUsed.push("NSE_NCB_5Y");
        } else if (yield10y === null && tenor >= 8.5 && tenor <= 11.5) {
          yield10y = ytm;
          benchmarkIsin10y = row.isin || benchmarkIsin10y;
          benchmarkName10y = row.securityName || benchmarkName10y;
          if (row.currentPrice && Number(row.currentPrice) > 70) {
            cleanPrice10y = Number(Number(row.currentPrice).toFixed(2));
          }
          providersUsed.push("NSE_NCB_10Y");
          isLive = true;
        }
      }
    } catch {
      // Non-fatal
    }

    // Source B: Live market quotes (`IN10Y.NS` & `IN02Y.NS` + Upstox NSE CDS IRD)
    if (yield10y === null || yield2y === null) {
      const [yahoo10y, yahoo2y] = await Promise.all([
        yield10y === null ? fetchYahooSovereignYieldPct("IN10Y.NS") : Promise.resolve(null),
        yield2y === null ? fetchYahooSovereignYieldPct("IN02Y.NS") : Promise.resolve(null),
      ]);
      if (yield10y === null && yahoo10y !== null) {
        yield10y = yahoo10y;
        providersUsed.push("MARKET_FEED_IN10Y");
        isLive = true;
      }
      if (yield2y === null && yahoo2y !== null) {
        yield2y = yahoo2y;
        providersUsed.push("MARKET_FEED_IN02Y");
        isLive = true;
      }
    }

    // Source C: Settled `golden_prices` EOD rows (`YIELD_IN_10Y`, `YIELD_IN_5Y`, `YIELD_IN_2Y`, Repo, CPI, TREPS)
    try {
      const gpIsins = [
        "YIELD_IN_10Y",
        "YIELD_IN_5Y",
        "YIELD_IN_2Y",
        "TBILL_IN_91D",
        "TBILL_IN_182D",
        "TBILL_IN_364D",
        "RATE_TREPS_WAR",
        "MACRO_IN_REPO",
        "MACRO_IN_CPI",
      ];
      const gpRes = await db.execute(sql`
        SELECT isin, price
        FROM golden_prices
        WHERE isin = ANY(${sql.raw(`ARRAY[${gpIsins.map((k) => `'${k}'`).join(",")}]`)})
        ORDER BY price_date DESC, updated_at DESC
      `);
      const gpMap = new Map<string, number>();
      for (const r of (gpRes.rows ?? []) as Array<{ isin: string; price: string }>) {
        if (!gpMap.has(r.isin) && r.price != null) {
          const v = Number.parseFloat(String(r.price));
          if (Number.isFinite(v)) gpMap.set(r.isin, v);
        }
      }
      if (yield10y === null) {
        const gp10 = parseValidYieldPct(gpMap.get("YIELD_IN_10Y"));
        if (gp10 !== null) {
          yield10y = gp10;
          providersUsed.push("GOLDEN_PRICES_10Y");
        }
      }
      if (yield5y === null) {
        const gp5 = parseValidYieldPct(gpMap.get("YIELD_IN_5Y"));
        if (gp5 !== null) yield5y = gp5;
      }
      if (yield2y === null) {
        const gp2 = parseValidYieldPct(gpMap.get("YIELD_IN_2Y"));
        if (gp2 !== null) {
          yield2y = gp2;
          providersUsed.push("GOLDEN_PRICES_2Y");
        }
      }
      const gp91 = parseValidYieldPct(gpMap.get("TBILL_IN_91D"));
      if (gp91 !== null) tbill91d = gp91;
      const gp182 = parseValidYieldPct(gpMap.get("TBILL_IN_182D"));
      if (gp182 !== null) tbill182d = gp182;
      const gp364 = parseValidYieldPct(gpMap.get("TBILL_IN_364D"));
      if (gp364 !== null) tbill364d = gp364;
      const gpRepo = parseValidYieldPct(gpMap.get("MACRO_IN_REPO"));
      if (gpRepo !== null) repoRate = gpRepo;
      const gpTreps = parseValidYieldPct(gpMap.get("RATE_TREPS_WAR"));
      if (gpTreps !== null) trepsWar = gpTreps;
      const gpCpi = gpMap.get("MACRO_IN_CPI");
      if (gpCpi !== undefined && gpCpi > 1 && gpCpi < 15) indiaCpiPct = gpCpi;
    } catch {
      // Non-fatal
    }

    // Source D: Canonical SSOT fallback (never drifts across services)
    const final10y = yield10y ?? DEFAULT_INDIA_10Y_GSEC_YIELD_PCT;
    const final2y = yield2y ?? DEFAULT_INDIA_2Y_GSEC_YIELD_PCT;
    const final5y =
      yield5y ??
      Number(
        (final2y + 0.52 * (final10y - final2y)).toFixed(4) ||
          DEFAULT_INDIA_5Y_GSEC_YIELD_PCT,
      );
    const final1y = Number(Math.max(3.0, final2y - 0.18).toFixed(4));
    const final30y = Number((final10y + 0.22).toFixed(4));

    const spreadBps = Math.round((final10y - final2y) * 100);
    const curveSlope = classifySovereignSlope(spreadBps);
    const realYield10y = Number((final10y - indiaCpiPct).toFixed(2));
    const dataProvider =
      providersUsed.length > 0 ? providersUsed.join("+") : "CANONICAL_SSOT_BASELINE";
    const confidenceScore = isLive ? 98 : providersUsed.length > 0 ? 92 : 85;
    const calcTs = now.toISOString();

    const snapshot: SovereignYieldCurveSnapshot = {
      curveDate: today,
      tbill91d,
      tbill182d,
      tbill364d,
      yield1y: final1y,
      yield2y: final2y,
      yield5y: final5y,
      yield10y: final10y,
      yield30y: final30y,
      repoRate,
      trepsWar,
      indiaCpiPct,
      realYield10y,
      spread10yMinus2yBps: spreadBps,
      curveSlope,
      curveSlopeFormatted: `${curveSlope} (${spreadBps >= 0 ? "+" : ""}${spreadBps} bps)`,
      benchmark2y: {
        isin: benchmarkIsin2y,
        securityName: benchmarkName2y,
        yieldPercent: final2y,
        cleanPrice: cleanPrice2y,
      },
      benchmark10y: {
        isin: benchmarkIsin10y,
        securityName: benchmarkName10y,
        yieldPercent: final10y,
        cleanPrice: cleanPrice10y,
      },
      sovereignYields: [
        {
          tenor: "10Y",
          securityName: benchmarkName10y,
          isin: benchmarkIsin10y,
          yieldPercent: final10y,
          changeBps: 0,
          cleanPrice: cleanPrice10y,
        },
        {
          tenor: "5Y",
          securityName: "7.04% GS 2029 (5-Year Benchmark)",
          isin: "IN0020240035",
          yieldPercent: final5y,
          changeBps: 0,
          cleanPrice: 100.32,
        },
        {
          tenor: "2Y",
          securityName: benchmarkName2y,
          isin: benchmarkIsin2y,
          yieldPercent: final2y,
          changeBps: 0,
          cleanPrice: cleanPrice2y,
        },
        {
          tenor: "1Y",
          securityName: "Short-Tenor Sovereign Gilt",
          yieldPercent: final1y,
          changeBps: 0,
          cleanPrice: 100.15,
        },
      ],
      isLive,
      dataProvider,
      confidenceScore,
      engine_version: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION,
      calculation_timestamp: calcTs,
      inputs_used: {
        curveDate: today,
        dataProvider,
        isLive,
        indiaCpiPct,
        repoRate,
      },
      formula_applied:
        "spread_10y_2y_bps = round((yield_10y - yield_2y) * 100); real_yield_10y = yield_10y - india_cpi_pct",
      intermediate_steps: {
        raw10yPct: final10y,
        raw5yPct: final5y,
        raw2yPct: final2y,
        spread10yMinus2yBps: spreadBps,
      },
    };

    this._memCache = { expiresAt: startedAt + IN_MEMORY_TTL_MS, snapshot };
    this.hydrateGlobalAssumptions(snapshot);

    if (options.persist !== false) {
      await this.persistCurveSnapshot(snapshot, {
        source: options.source ?? "system",
        idempotencyKey: options.idempotencyKey ?? `sovereign-curve:${today}`,
      });
    }

    const latencyMs = Date.now() - startedAt;
    telemetryBus.report({
      engineId: "sovereign-yield-curve",
      engineName: "India Sovereign Yield Curve (2Y/5Y/10Y) Dynamic SSOT Engine",
      category: "Data Quality",
      reportedAt: calcTs,
      latencyMs,
      qualityScore: confidenceScore,
      itemsProcessed: 4,
      errorCount: 0,
      meta: {
        yield2y: final2y,
        yield5y: final5y,
        yield10y: final10y,
        spread10yMinus2yBps: spreadBps,
        dataProvider,
      },
    });

    logger.info(
      JSON.stringify({
        event: "SOVEREIGN_YIELD_CURVE_RESOLVED",
        user_id: options.userId ?? "system",
        yield_2y: final2y,
        yield_10y: final10y,
        spread_10y_2y_bps: spreadBps,
        provider: dataProvider,
        latency_ms: latencyMs,
        status: "ok",
      }),
    );

    return snapshot;
  }

  /**
   * Purpose: Persist a resolved SovereignYieldCurveSnapshot idempotently to BOTH
   *          `sovereign_yield_curve` and `golden_prices` (`YIELD_IN_10Y`, `YIELD_IN_5Y`, `YIELD_IN_2Y`).
   * Inputs: snap (SovereignYieldCurveSnapshot), opts ({ source, idempotencyKey }).
   * Outputs: Promise<void>.
   * Edge cases: Swallows DB errors gracefully in sandbox/offline unit tests.
   */
  async persistCurveSnapshot(
    snap: SovereignYieldCurveSnapshot,
    opts: { source: "api" | "system" | "cron"; idempotencyKey: string },
  ): Promise<void> {
    if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
    const now = new Date();
    try {
      await db
        .insert(sovereignYieldCurve)
        .values({
          curveDate: snap.curveDate,
          tbill91d: snap.tbill91d.toFixed(4),
          tbill182d: snap.tbill182d.toFixed(4),
          tbill364d: snap.tbill364d.toFixed(4),
          yield1y: snap.yield1y.toFixed(4),
          yield2y: snap.yield2y.toFixed(4),
          yield5y: snap.yield5y.toFixed(4),
          yield10y: snap.yield10y.toFixed(4),
          yield30y: snap.yield30y.toFixed(4),
          repoRate: snap.repoRate.toFixed(4),
          trepsWar: snap.trepsWar.toFixed(4),
          indiaCpiPct: snap.indiaCpiPct.toFixed(4),
          realYield10y: snap.realYield10y.toFixed(4),
          spread10yMinus2yBps: snap.spread10yMinus2yBps,
          curveSlope: snap.curveSlope,
          benchmarkIsin2y: snap.benchmark2y.isin,
          benchmarkSecurityName2y: snap.benchmark2y.securityName,
          cleanPrice2y: snap.benchmark2y.cleanPrice.toFixed(4),
          benchmarkIsin: snap.benchmark10y.isin,
          benchmarkSecurityName: snap.benchmark10y.securityName,
          cleanPrice10y: snap.benchmark10y.cleanPrice.toFixed(4),
          isLive: snap.isLive,
          dataProvider: snap.dataProvider,
          confidenceScore: snap.confidenceScore,
          idempotencyKey: opts.idempotencyKey,
          engineVersion: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION,
          calculationTimestamp: now,
          source: opts.source,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: sovereignYieldCurve.curveDate,
          set: {
            tbill91d: snap.tbill91d.toFixed(4),
            tbill182d: snap.tbill182d.toFixed(4),
            tbill364d: snap.tbill364d.toFixed(4),
            yield1y: snap.yield1y.toFixed(4),
            yield2y: snap.yield2y.toFixed(4),
            yield5y: snap.yield5y.toFixed(4),
            yield10y: snap.yield10y.toFixed(4),
            yield30y: snap.yield30y.toFixed(4),
            repoRate: snap.repoRate.toFixed(4),
            trepsWar: snap.trepsWar.toFixed(4),
            indiaCpiPct: snap.indiaCpiPct.toFixed(4),
            realYield10y: snap.realYield10y.toFixed(4),
            spread10yMinus2yBps: snap.spread10yMinus2yBps,
            curveSlope: snap.curveSlope,
            benchmarkIsin2y: snap.benchmark2y.isin,
            benchmarkSecurityName2y: snap.benchmark2y.securityName,
            cleanPrice2y: snap.benchmark2y.cleanPrice.toFixed(4),
            benchmarkIsin: snap.benchmark10y.isin,
            benchmarkSecurityName: snap.benchmark10y.securityName,
            cleanPrice10y: snap.benchmark10y.cleanPrice.toFixed(4),
            isLive: snap.isLive,
            dataProvider: snap.dataProvider,
            confidenceScore: snap.confidenceScore,
            calculationTimestamp: now,
            source: opts.source,
            updatedAt: now,
          },
        });

      // Mirror 10Y, 5Y, and 2Y into golden_prices so Daily Market Brief & CCIL EOD readers stay aligned
      const mirrorRows = [
        {
          isin: "YIELD_IN_10Y",
          symbol: "IN10Y",
          price: snap.yield10y.toFixed(4),
          metadata: {
            tenor: "10Y",
            securityName: snap.benchmark10y.securityName,
            isin: snap.benchmark10y.isin,
            realYield: snap.realYield10y,
          },
        },
        {
          isin: "YIELD_IN_5Y",
          symbol: "IN05Y",
          price: snap.yield5y.toFixed(4),
          metadata: {
            tenor: "5Y",
            securityName: "7.04% GS 2029 (5-Year Benchmark)",
          },
        },
        {
          isin: "YIELD_IN_2Y",
          symbol: "IN02Y",
          price: snap.yield2y.toFixed(4),
          metadata: {
            tenor: "2Y",
            securityName: snap.benchmark2y.securityName,
            isin: snap.benchmark2y.isin,
            spread10yMinus2yBps: snap.spread10yMinus2yBps,
          },
        },
      ];

      for (const m of mirrorRows) {
        await db
          .insert(goldenPrices)
          .values({
            isin: m.isin,
            symbol: m.symbol,
            priceDate: snap.curveDate,
            assetClass: "bond",
            price: m.price,
            changePercent: "0",
            source: "SOVEREIGN_CURVE_SSOT",
            confidenceScore: String(snap.confidenceScore),
            isValidated: true,
            currency: "INR",
            metadata: m.metadata,
          } as any)
          .onConflictDoUpdate({
            target: [goldenPrices.isin, goldenPrices.priceDate],
            set: {
              price: m.price,
              source: "SOVEREIGN_CURVE_SSOT",
              metadata: m.metadata,
              updatedAt: now,
            } as any,
          });
      }
    } catch {
      // Non-fatal in read-only or unmigrated DB environments
    }
  }

  /**
   * Purpose: Paginated historical query over `sovereign_yield_curve` rows (2Y, 5Y, 10Y, 10Y–2Y spread).
   * Inputs: { page, limit, userId }.
   * Outputs: { items, page, limit, total, engine_version, calculation_timestamp }.
   * Edge cases: Falls back to `[await getLatestCurve()]` when history table has 0 rows.
   */
  async listCurveHistory(params: {
    page?: number;
    limit?: number;
    userId?: string;
  } = {}): Promise<{
    items: SovereignYieldCurveSnapshot[];
    page: number;
    limit: number;
    total: number;
    engine_version: string;
    calculation_timestamp: string;
  }> {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 30));
    const offset = (page - 1) * limit;

    try {
      const [totalRes, rows] = await Promise.all([
        db.select({ total: count() }).from(sovereignYieldCurve),
        db
          .select()
          .from(sovereignYieldCurve)
          .orderBy(desc(sovereignYieldCurve.curveDate))
          .limit(limit)
          .offset(offset),
      ]);
      const total = Number(totalRes[0]?.total ?? 0);
      if (rows.length > 0) {
        const items = rows.map((r) =>
          this.rowToSnapshot(
            r,
            parseValidYieldPct(r.yield10y) ?? DEFAULT_INDIA_10Y_GSEC_YIELD_PCT,
            parseValidYieldPct(r.yield2y) ?? DEFAULT_INDIA_2Y_GSEC_YIELD_PCT,
          ),
        );
        return {
          items,
          page,
          limit,
          total,
          engine_version: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION,
          calculation_timestamp: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback below
    }

    const latest = await this.getLatestCurve({ persist: false, userId: params.userId });
    return {
      items: [latest],
      page: 1,
      limit,
      total: 1,
      engine_version: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION,
      calculation_timestamp: latest.calculation_timestamp,
    };
  }

  /**
   * Purpose: Convert a `sovereign_yield_curve` DB row into a typed `SovereignYieldCurveSnapshot`.
   * Inputs: row, y10 (number), y2 (number).
   * Outputs: SovereignYieldCurveSnapshot.
   * Edge cases: Fills optional columns with mathematically consistent curve values.
   */
  private rowToSnapshot(
    row: typeof sovereignYieldCurve.$inferSelect,
    y10: number,
    y2: number,
  ): SovereignYieldCurveSnapshot {
    const y5 =
      parseValidYieldPct(row.yield5y) ??
      Number((y2 + 0.52 * (y10 - y2)).toFixed(4));
    const y1 = parseValidYieldPct(row.yield1y) ?? Number(Math.max(3.0, y2 - 0.18).toFixed(4));
    const y30 = parseValidYieldPct(row.yield30y) ?? Number((y10 + 0.22).toFixed(4));
    const spreadBps =
      row.spread10yMinus2yBps != null
        ? Number(row.spread10yMinus2yBps)
        : Math.round((y10 - y2) * 100);
    const slope = classifySovereignSlope(spreadBps);
    const cpi = Number(row.indiaCpiPct ?? 5.21);
    const realYield =
      row.realYield10y != null
        ? Number(row.realYield10y)
        : Number((y10 - cpi).toFixed(2));
    const b2Isin = row.benchmarkIsin2y || "IN0020240068";
    const b2Name = row.benchmarkSecurityName2y || "6.85% GS 2028 (2-Year Sovereign)";
    const b2Price = Number(row.cleanPrice2y ?? 100.55);
    const b10Isin = row.benchmarkIsin || "IN0020240019";
    const b10Name = row.benchmarkSecurityName || "7.10% GS 2034 (10-Year Benchmark)";
    const b10Price = Number(row.cleanPrice10y ?? 99.65);

    return {
      curveDate: String(row.curveDate).slice(0, 10),
      tbill91d: parseValidYieldPct(row.tbill91d) ?? 6.05,
      tbill182d: parseValidYieldPct(row.tbill182d) ?? 6.18,
      tbill364d: parseValidYieldPct(row.tbill364d) ?? 6.28,
      yield1y: y1,
      yield2y: y2,
      yield5y: y5,
      yield10y: y10,
      yield30y: y30,
      repoRate: parseValidYieldPct(row.repoRate) ?? DEFAULT_RBI_REPO_RATE_PCT,
      trepsWar: parseValidYieldPct(row.trepsWar) ?? 5.92,
      indiaCpiPct: cpi,
      realYield10y: realYield,
      spread10yMinus2yBps: spreadBps,
      curveSlope: slope,
      curveSlopeFormatted: `${slope} (${spreadBps >= 0 ? "+" : ""}${spreadBps} bps)`,
      benchmark2y: {
        isin: b2Isin,
        securityName: b2Name,
        yieldPercent: y2,
        cleanPrice: b2Price,
      },
      benchmark10y: {
        isin: b10Isin,
        securityName: b10Name,
        yieldPercent: y10,
        cleanPrice: b10Price,
      },
      sovereignYields: [
        {
          tenor: "10Y",
          securityName: b10Name,
          isin: b10Isin,
          yieldPercent: y10,
          changeBps: 0,
          cleanPrice: b10Price,
        },
        {
          tenor: "5Y",
          securityName: "7.04% GS 2029 (5-Year Benchmark)",
          isin: "IN0020240035",
          yieldPercent: y5,
          changeBps: 0,
          cleanPrice: 100.32,
        },
        {
          tenor: "2Y",
          securityName: b2Name,
          isin: b2Isin,
          yieldPercent: y2,
          changeBps: 0,
          cleanPrice: b2Price,
        },
        {
          tenor: "1Y",
          securityName: "Short-Tenor Sovereign Gilt",
          yieldPercent: y1,
          changeBps: 0,
          cleanPrice: 100.15,
        },
      ],
      isLive: Boolean(row.isLive),
      dataProvider: row.dataProvider || "SOVEREIGN_YIELD_CURVE_DB",
      confidenceScore: Number(row.confidenceScore ?? 95),
      engine_version: row.engineVersion || SOVEREIGN_YIELD_CURVE_ENGINE_VERSION,
      calculation_timestamp: new Date(row.calculationTimestamp).toISOString(),
      inputs_used: {
        curveDate: String(row.curveDate).slice(0, 10),
        dataProvider: row.dataProvider || "SOVEREIGN_YIELD_CURVE_DB",
      },
      formula_applied:
        "spread_10y_2y_bps = round((yield_10y - yield_2y) * 100); real_yield_10y = yield_10y - india_cpi_pct",
      intermediate_steps: {
        raw10yPct: y10,
        raw5yPct: y5,
        raw2yPct: y2,
        spread10yMinus2yBps: spreadBps,
      },
    };
  }
}

export const sovereignYieldCurveService = new SovereignYieldCurveService();
