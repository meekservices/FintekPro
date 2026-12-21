/**
 * pro-thematic-screener-service.ts
 *
 * FintekPro Dynamic Curated PRO Thematic Screener Engine.
 *
 * Replaces static seed cohorts with real, relational PostgreSQL queries across
 * `listed_stocks` (active only), `screener_master_snapshots`, and specialist domain tables
 * for all 12 distinct institutional screens:
 *   1. High Potential Upside    - Live consensus analyst / Graham valuation target upside
 *   2. Most Followed Analysts   - Institutional analyst coverage & FII+DII ownership
 *   3. Top Buy Rating           - Consensus Buy % & high-conviction Fintek rating leaders
 *   4. Green Energy             - Thematic assignments + renewable/solar/wind/hydro power
 *   5. EV Leaders               - Thematic assignments + EV/battery/auto mobility ecosystem
 *   6. Defence Guardians        - Thematic assignments + defence/aerospace/shipbuilding
 *   7. High Piotroski F-Score   - Audited 7-9 point Piotroski fundamental strength score
 *   8. Turnaround Stocks        - Loss-to-profit swings augmented by earnings turnaround leaders
 *   9. Profit Blasters          - Explosive YoY PAT growth (>35-40%) leaders
 *  10. Top Deal Makers          - Institutional bulk/block deals + FII/delivery accumulation
 *  11. Turning Bullish          - Technical bullish shifts & RSI/SMA50 momentum breakouts
 *  12. Turning Bearish          - Technical bearish shifts & RSI/SMA200 breakdowns
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 *
 * @module pro-thematic-screener-service
 * @version 2.3.0
 */

import { db, readDb } from "../db";
import { logger } from "../logger";
import {
  stockThematicAssignments,
  stockQuarterlyFinancials,
  marketBulkBlockDeals,
  stockAnalystConsensus,
  stockTechnicalSignals,
  proThematicConstituents,
  listedStocks,
  stockFinancialMetrics,
  screenerMasterSnapshots,
  type ProThematicConstituent,
} from "@shared/schema";
import { eq, desc, asc, and, or, gte, gt, sql, inArray, isNull, lte, between } from "drizzle-orm";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";

export interface ScreenerRunResult {
  categorySlug: string;
  constituentsCount: number;
  engineVersion: string;
  calculationTimestamp: string;
}

export interface ThematicSynergyInfo {
  symbol: string;
  categorySlugs: string[];
  themeBadges: string[];
  bestFScore: number | null;
  bestRank: number;
  isTopDeal: boolean;
  isBullish: boolean;
  isBearish: boolean;
  scoreBonus: number;
  highlightText: string;
}

interface CandidateRow {
  symbol: string;
  isin?: string | null;
  companyName: string;
  sector?: string | null;
  marketCapCategory?: string | null;
  marketCap?: string | null;
  currentPrice?: string | number | null;
  primaryMetricLabel: string;
  primaryMetricValue: string;
  secondaryMetricLabel?: string | null;
  secondaryMetricValue?: string | null;
  targetPrice?: number | null;
  upsidePercent?: number | null;
  fScore?: number | null;
  themeBadge?: string | null;
  technicalSignal?: string | null;
}

export const PRO_SCREENER_ENGINE_VERSION = "pro-screener@2.3.0";
const ALL_SLUGS = [
  "high-potential-upside",
  "analysts",
  "top-buy-rating",
  "green-energy",
  "ev-leaders",
  "defence-guardians",
  "fscore",
  "turnaround",
  "profit-blasters",
  "top-deals",
  "turning-bullish",
  "turning-bearish",
] as const;

const MATERIALIZED_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Purpose: Normalize DB market cap strings to standardized institutional buckets, falling back to `marketCapValue` when labels are empty or `'Unknown'`.
 * Inputs: `category` (optional market_cap_category), `cap` (optional market_cap), `marketCapValue` (optional market cap in INR).
 * Outputs: `'Large Cap' | 'Mid Cap' | 'Small Cap'`.
 * Edge cases: Treats `'mega'` as `'Large Cap'` and `'micro'` as `'Small Cap'`; defaults unknown rows with no valid market cap value to `'Small Cap'` instead of `'Large Cap'`.
 */
export function normalizeMarketCap(
  category?: string | null,
  cap?: string | null,
  marketCapValue?: number | string | null,
): "Large Cap" | "Mid Cap" | "Small Cap" {
  const cat = (category || "").toLowerCase().trim();
  const raw = (cap || "").toLowerCase().trim();
  if (cat === "mega" || cat === "large" || cat.includes("large") || raw.includes("large") || raw === "mega") return "Large Cap";
  if (cat === "mid" || cat.includes("mid") || raw.includes("mid")) return "Mid Cap";
  if (cat === "small" || cat.includes("small") || raw.includes("small") || cat === "micro" || raw.includes("micro")) return "Small Cap";

  const val = marketCapValue != null ? Number(marketCapValue) : 0;
  if (Number.isFinite(val) && val > 0 && val <= 2.5e13) {
    if (val >= 2e11) return "Large Cap";
    if (val >= 5e10) return "Mid Cap";
    return "Small Cap";
  }
  return "Small Cap";
}

function normalizeGrowthPct(raw: unknown): number {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n)) return 0;
  // Some upstream rows store growth as decimal fraction (e.g., 0.65 for 65%)
  if (Math.abs(n) > 0 && Math.abs(n) <= 5) return n * 100;
  return n;
}

export class ProThematicScreenerService {
  private readonly ENGINE_VERSION = PRO_SCREENER_ENGINE_VERSION;
  private _refreshAllInFlight: Promise<ScreenerRunResult[]> | null = null;

  /**
   * Purpose: Refresh all 12 PRO Research List categories dynamically and materialize active cohorts.
   * Inputs: `limitPerCategory` (default 35).
   * Outputs: Array of `ScreenerRunResult` per category.
   * Edge cases: Coalesces concurrent full-refresh calls to avoid redundant DB write amplification.
   */
  async refreshAllCategories(limitPerCategory = 35): Promise<ScreenerRunResult[]> {
    if (this._refreshAllInFlight) return this._refreshAllInFlight;
    this._refreshAllInFlight = this._runRefreshAll(limitPerCategory).finally(() => {
      this._refreshAllInFlight = null;
    });
    return this._refreshAllInFlight;
  }

  private async _runRefreshAll(limitPerCategory: number): Promise<ScreenerRunResult[]> {
    const t0 = Date.now();
    logger.info("[ProThematicScreener] Initiating dynamic screening pipeline refresh", {
      event: "PRO_SCREENER_START",
      user_id: "SYSTEM",
      latency_ms: 0,
      status: "started",
      engineVersion: this.ENGINE_VERSION,
    });

    const results: ScreenerRunResult[] = [];
    for (const slug of ALL_SLUGS) {
      try {
        const count = await this.screenAndMaterializeCategory(slug, limitPerCategory);
        results.push({
          categorySlug: slug,
          constituentsCount: count,
          engineVersion: this.ENGINE_VERSION,
          calculationTimestamp: new Date().toISOString(),
        });
      } catch (err: unknown) {
        logger.error("[ProThematicScreener] Failed to screen category", {
          event: "PRO_SCREENER_CATEGORY_ERROR",
          user_id: "SYSTEM",
          slug,
          latency_ms: Date.now() - t0,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const totalConstituents = results.reduce((acc, r) => acc + r.constituentsCount, 0);
    const latencyMs = Date.now() - t0;
    const macroCtx = centralMacroContextBus.getSynchronousSnapshot();

    logger.info("[ProThematicScreener] Screening pipeline completed", {
      event: "PRO_SCREENER_COMPLETE",
      user_id: "SYSTEM",
      totalCategories: results.length,
      totalConstituents,
      macroRegime: macroCtx.macroRegime,
      latency_ms: latencyMs,
      status: "success",
    });

    telemetryBus.report({
      engineId: "pro-thematic-screener",
      engineName: "Pro Thematic Screener",
      category: "Alpha Generation",
      reportedAt: new Date().toISOString(),
      latencyMs,
      qualityScore: totalConstituents >= 200 ? 96 : totalConstituents >= 80 ? 88 : 65,
      itemsProcessed: totalConstituents,
      errorCount: ALL_SLUGS.length - results.length,
      meta: {
        totalCategories: results.length,
        engineVersion: this.ENGINE_VERSION,
        macroRegime: macroCtx.macroRegime,
        screenerSectorFilter: macroCtx.fleetDirectives?.screenerSectorFilter ?? [],
        activeSlugs: results.map((r) => r.categorySlug),
      },
    });

    this.synergyCache = null;
    return results;
  }

  /**
   * Purpose: Screen and atomically replace materialized constituents for one category.
   * Inputs: `slug` (category slug), `limit` (max rows, default 35).
   * Outputs: Number of active canonical constituents persisted.
   * Edge cases: Deletes old stale/retired rows (e.g. `ZOMATO`) for `slug` before inserting fresh ranked rows.
   */
  async screenAndMaterializeCategory(slug: string, limit = 35): Promise<number> {
    const rawCandidates = await this.queryCategoryCandidates(slug, limit);
    if (!rawCandidates || rawCandidates.length === 0) {
      logger.warn("[ProThematicScreener] No candidates found for category", {
        event: "PRO_SCREENER_EMPTY_CATEGORY",
        user_id: "SYSTEM",
        slug,
        latency_ms: 0,
        status: "warning",
      });
      return 0;
    }

    // Deduplicate canonically and drop any inactive/retired ticker
    const candidateSyms = Array.from(
      new Set(
        rawCandidates
          .map((c) => {
            const canonical = resolveCanonicalEquityIdentity({
              symbol: c.symbol,
              isin: c.isin ?? undefined,
              name: c.companyName,
            });
            return (canonical?.symbol || c.symbol || "").trim().toUpperCase();
          })
          .filter(Boolean),
      ),
    );

    const reader = readDb ?? db;
    const activeRows =
      candidateSyms.length > 0
        ? await reader
            .select({ symbol: listedStocks.symbol })
            .from(listedStocks)
            .where(and(inArray(listedStocks.symbol, candidateSyms), eq(listedStocks.isActive, true)))
        : [];
    const activeSet = new Set(activeRows.map((r) => r.symbol.toUpperCase()));

    const deduped = new Set<string>();
    const timestamp = new Date();
    const rowsToInsert: Array<typeof proThematicConstituents.$inferInsert> = [];

    for (const c of rawCandidates) {
      const canonical = resolveCanonicalEquityIdentity({
        symbol: c.symbol,
        isin: c.isin ?? undefined,
        name: c.companyName,
      });
      const sym = (canonical?.symbol || c.symbol || "").trim().toUpperCase();
      if (!sym || deduped.has(sym)) continue;
      if (activeSet.size > 0 && !activeSet.has(sym)) continue;

      deduped.add(sym);
      rowsToInsert.push({
        categorySlug: slug,
        symbol: sym,
        isin: canonical?.isin || c.isin || null,
        companyName: canonical?.name || c.companyName,
        sector: c.sector || "Equities",
        marketCapCategory: normalizeMarketCap(c.marketCapCategory, c.marketCap),
        rank: rowsToInsert.length + 1,
        primaryMetricLabel: c.primaryMetricLabel,
        primaryMetricValue: c.primaryMetricValue,
        secondaryMetricLabel: c.secondaryMetricLabel || null,
        secondaryMetricValue: c.secondaryMetricValue || null,
        targetPrice: c.targetPrice != null ? String(c.targetPrice) : null,
        upsidePercent: c.upsidePercent != null ? String(c.upsidePercent) : null,
        fScore: c.fScore ?? null,
        themeBadge: c.themeBadge || null,
        technicalSignal: c.technicalSignal || null,
        engineVersion: this.ENGINE_VERSION,
        calculationTimestamp: timestamp,
      });
      if (rowsToInsert.length >= limit) break;
    }

    if (rowsToInsert.length > 0) {
      await db.delete(proThematicConstituents).where(eq(proThematicConstituents.categorySlug, slug));
      await db.insert(proThematicConstituents).values(rowsToInsert);
    }

    return rowsToInsert.length;
  }

  /**
   * Purpose: Execute the live relational query for any of the 12 PRO Research List screens.
   * Inputs: `slug` (category slug), `limit` (max candidates, default 35).
   * Outputs: Ranked list of active `CandidateRow` records from PostgreSQL.
   * Edge cases: Filters out inactive stocks and prices <= ₹5; augments sparse specialist tables from `screener_master_snapshots` without duplicates.
   */
  async queryCategoryCandidates(slug: string, limit = 35): Promise<CandidateRow[]> {
    const reader = readDb ?? db;
    // Exclude SME Emerge / trade-to-trade / suspended series and impossible > ₹25 Lakh Cr outliers
    const baseActive = and(
      eq(listedStocks.isActive, true),
      gt(listedStocks.currentPrice, "10"),
      sql`UPPER(COALESCE(${listedStocks.series}, 'EQ')) NOT IN ('SM', 'ST', 'BZ')`,
      sql`COALESCE(${listedStocks.marketCapValue}, 0) <= 25000000000000`,
    );

    const mergeUnique = (primary: CandidateRow[], extra: CandidateRow[]): CandidateRow[] => {
      const seen = new Set<string>();
      const out: CandidateRow[] = [];
      for (const item of [...primary, ...extra]) {
        const canonical = resolveCanonicalEquityIdentity({
          symbol: item.symbol,
          isin: item.isin ?? undefined,
          name: item.companyName,
        });
        const key = (canonical?.symbol || item.symbol || "").trim().toUpperCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({
          ...item,
          symbol: key,
          isin: canonical?.isin || item.isin || null,
          companyName: canonical?.name || item.companyName,
        });
        if (out.length >= limit) break;
      }
      return out;
    };

    switch (slug) {
      case "high-potential-upside": {
        const analystCountExpr = sql<number>`COALESCE(${stockAnalystConsensus.totalAnalysts}, ${screenerMasterSnapshots.analystCount}, ${listedStocks.numberOfAnalysts}, 0)`;
        const verifiedAnalystTargetExpr = sql<number>`COALESCE(
          ${stockAnalystConsensus.targetPriceMean},
          ${screenerMasterSnapshots.analystAvgTarget},
          CASE
            WHEN (${analystCountExpr} >= 3 OR COALESCE(${listedStocks.marketCapValue}, 0) >= 50000000000)
              AND ${listedStocks.targetPrice} IS NOT NULL
              AND ABS(${listedStocks.targetPrice} - ${listedStocks.currentPrice} * 2.2) > ${listedStocks.currentPrice} * 0.01
            THEN ${listedStocks.targetPrice}
            ELSE NULL
          END
        )`;
        const targetExpr = sql<number>`COALESCE(${verifiedAnalystTargetExpr}, CASE WHEN COALESCE(${listedStocks.marketCapValue}, 0) >= 50000000000 THEN ${screenerMasterSnapshots.grahamNumber} ELSE NULL END)`;
        const upsideExpr = sql<number>`ROUND(((${targetExpr} - NULLIF(${listedStocks.currentPrice}, 0)) / NULLIF(${listedStocks.currentPrice}, 0)) * 100, 2)`;
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            marketCapValue: listedStocks.marketCapValue,
            currentPrice: listedStocks.currentPrice,
            targetPrice: targetExpr.as("target_price"),
            hasConsensus: sql<number>`CASE WHEN ${verifiedAnalystTargetExpr} IS NOT NULL THEN 1 ELSE 0 END`.as("has_consensus"),
            isLargeOrMid: sql<number>`CASE WHEN COALESCE(${listedStocks.marketCapValue}, 0) >= 50000000000 THEN 1 ELSE 0 END`.as("is_large_or_mid"),
            upsidePercent: upsideExpr.as("upside_percent"),
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockAnalystConsensus, eq(listedStocks.symbol, stockAnalystConsensus.symbol))
          .where(
            and(
              baseActive,
              sql`${targetExpr} > ${listedStocks.currentPrice} * 1.08`,
              sql`${targetExpr} <= ${listedStocks.currentPrice} * 1.85`,
              sql`(COALESCE(${listedStocks.marketCapValue}, 0) >= 15000000000 OR ${analystCountExpr} >= 3)`,
            ),
          )
          .orderBy(desc(sql`has_consensus`), desc(sql`is_large_or_mid`), desc(sql`upside_percent`))
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => ({
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: normalizeMarketCap(r.marketCapCategory, r.marketCap, r.marketCapValue),
            currentPrice: r.currentPrice,
            primaryMetricLabel: "Price Forecast Upside %",
            primaryMetricValue: `+${Number(r.upsidePercent || 0).toFixed(2)}%`,
            secondaryMetricLabel: "Target Price",
            secondaryMetricValue: `₹ ${Number(r.targetPrice || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
            targetPrice: Number(r.targetPrice),
            upsidePercent: Number(r.upsidePercent),
            themeBadge: r.hasConsensus === 1 ? "Analyst Target" : "Intrinsic Value",
          })),
          [],
        );
      }

      case "analysts": {
        const analystExpr = sql<number>`COALESCE(${stockAnalystConsensus.totalAnalysts}, ${screenerMasterSnapshots.analystCount}, ${listedStocks.numberOfAnalysts}, 0)`;
        const instHoldingExpr = sql<number>`(COALESCE(${screenerMasterSnapshots.fiiHolding}, 0) + COALESCE(${screenerMasterSnapshots.diiHolding}, 0))`;
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            totalAnalysts: analystExpr.as("total_analysts"),
            instHolding: instHoldingExpr.as("inst_holding"),
            buyRatingPercent: stockAnalystConsensus.buyRatingPercent,
            consensusRating: screenerMasterSnapshots.analystConsensusRating,
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockAnalystConsensus, eq(listedStocks.symbol, stockAnalystConsensus.symbol))
          .where(and(baseActive, or(sql`${analystExpr} >= 3`, sql`${instHoldingExpr} >= 15`)))
          .orderBy(
            desc(sql`total_analysts`),
            desc(sql`inst_holding`),
            desc(sql`COALESCE(${listedStocks.marketCapValue}, 0)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const analysts = Number(r.totalAnalysts || 0);
            const inst = Number(r.instHolding || 0);
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: analysts >= 3 ? "Analyst Coverage" : "Institutional Holding",
              primaryMetricValue: analysts >= 3 ? `${analysts} Analysts` : `${inst.toFixed(1)}% FII+DII`,
              secondaryMetricLabel: "Consensus Rating",
              secondaryMetricValue: r.buyRatingPercent
                ? `${Math.round(Number(r.buyRatingPercent))}% Buy`
                : r.consensusRating || (inst >= 25 ? "High Inst. Interest" : "Coverage Active"),
              themeBadge: analysts >= 10 ? "Heavy Coverage" : "Institutional Pick",
            };
          }),
          [],
        );
      }

      case "top-buy-rating": {
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            buyRatingPercent: stockAnalystConsensus.buyRatingPercent,
            totalAnalysts: sql<number>`COALESCE(${stockAnalystConsensus.totalAnalysts}, ${screenerMasterSnapshots.analystCount}, 0)`.as("total_analysts"),
            consensusRating: screenerMasterSnapshots.analystConsensusRating,
            fintekRating: screenerMasterSnapshots.fintekRating,
            compositeScore: screenerMasterSnapshots.compositeScore,
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockAnalystConsensus, eq(listedStocks.symbol, stockAnalystConsensus.symbol))
          .where(
            and(
              baseActive,
              or(
                gte(stockAnalystConsensus.buyRatingPercent, "65.0"),
                sql`${screenerMasterSnapshots.analystConsensusRating} ILIKE '%buy%'`,
                and(
                  gte(screenerMasterSnapshots.fintekRating, 4),
                  gte(screenerMasterSnapshots.compositeScore, "60"),
                ),
              ),
            ),
          )
          .orderBy(
            desc(sql`COALESCE(${stockAnalystConsensus.buyRatingPercent}, ${screenerMasterSnapshots.compositeScore}, 0)`),
            desc(sql`COALESCE(${listedStocks.marketCapValue}, 0)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const buyPct = r.buyRatingPercent != null ? Number(r.buyRatingPercent) : null;
            const score = Number(r.compositeScore ?? 0);
            const analysts = Number(r.totalAnalysts ?? 0);
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: buyPct != null ? "Buy Rating %" : "Fintek Score",
              primaryMetricValue: buyPct != null ? `${buyPct.toFixed(1)}% Buys` : `${score.toFixed(1)} / 100`,
              secondaryMetricLabel: analysts > 0 ? "Analyst Count" : "Rating",
              secondaryMetricValue: analysts > 0 ? `${analysts} Analysts` : r.consensusRating || `${r.fintekRating ?? 4}★ Strong Buy`,
              themeBadge: "High Conviction",
            };
          }),
          [],
        );
      }

      case "green-energy":
      case "ev-leaders":
      case "defence-guardians": {
        const keywordSql =
          slug === "green-energy"
            ? sql`(
                LOWER(COALESCE(${listedStocks.sector}, '')) ~ '(renewable|solar|wind|green energy|clean energy|hydro|power)'
                OR LOWER(COALESCE(${listedStocks.industry}, '')) ~ '(renewable|solar|wind|green energy|clean energy|hydro|power)'
                OR LOWER(COALESCE(${listedStocks.companyName}, '')) ~ '(solar|wind|renewable|green|hydro|energy|power)'
              )`
            : slug === "ev-leaders"
              ? sql`(
                  LOWER(COALESCE(${listedStocks.sector}, '')) ~ '(electric vehicle|ev |auto|battery|mobility)'
                  OR LOWER(COALESCE(${listedStocks.industry}, '')) ~ '(electric vehicle|auto|battery|2/3 wheeler|passenger cars|mobility)'
                  OR LOWER(COALESCE(${listedStocks.companyName}, '')) ~ '(electric|battery|motors|auto|mobility)'
                )`
              : sql`(
                  LOWER(COALESCE(${listedStocks.sector}, '')) ~ '(defence|defense|aerospace|shipbuild|shipyard|explosives|electronics)'
                  OR LOWER(COALESCE(${listedStocks.industry}, '')) ~ '(defence|defense|aerospace|shipbuild|shipyard|explosives|strategic electronics)'
                  OR LOWER(COALESCE(${listedStocks.companyName}, '')) ~ '(defence|defense|aerospace|shipyard|shipbuilders|dynamics|explosives|electronics|radar|drone)'
                )`;

        const labelMeta =
          slug === "green-energy"
            ? { primary: "1Y Return %", secondary: "Clean Energy Focus", fallbackBadge: "Green Transition" }
            : slug === "ev-leaders"
              ? { primary: "1Y Return %", secondary: "EV Sub-Sector", fallbackBadge: "EV Supply Chain" }
              : { primary: "1Y Return %", secondary: "Defence Domain", fallbackBadge: "Aatmanirbhar" };

        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            industry: listedStocks.industry,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            returns1Y: sql<number>`COALESCE(${screenerMasterSnapshots.return1Y}, ${listedStocks.returns1Y}, 0)`.as("ret_1y"),
            compositeScore: sql<number>`COALESCE(${screenerMasterSnapshots.compositeScore}, 50)`.as("comp_score"),
            themeBadge: stockThematicAssignments.themeBadge,
            isAssigned: sql<number>`CASE WHEN ${stockThematicAssignments.symbol} IS NOT NULL THEN 1 ELSE 0 END`.as("is_assigned"),
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(
            stockThematicAssignments,
            and(
              eq(listedStocks.symbol, stockThematicAssignments.symbol),
              eq(stockThematicAssignments.categorySlug, slug),
            ),
          )
          .where(and(baseActive, or(sql`${stockThematicAssignments.symbol} IS NOT NULL`, keywordSql)))
          .orderBy(
            desc(sql`is_assigned`),
            desc(sql`comp_score`),
            desc(sql`COALESCE(${listedStocks.marketCapValue}, 0)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const ret1y = normalizeGrowthPct(r.returns1Y);
            const badge = r.themeBadge || r.industry || labelMeta.fallbackBadge;
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: labelMeta.primary,
              primaryMetricValue: `${ret1y >= 0 ? "+" : ""}${ret1y.toFixed(2)}%`,
              secondaryMetricLabel: labelMeta.secondary,
              secondaryMetricValue: badge,
              themeBadge: r.themeBadge || labelMeta.fallbackBadge,
            };
          }),
          [],
        );
      }

      case "fscore": {
        const fScoreExpr = sql<number>`COALESCE(${screenerMasterSnapshots.piotroskiScore}, ${screenerMasterSnapshots.piotroskiFScore}, ${listedStocks.piotroskiFScore}, ${stockFinancialMetrics.piotroskiFScore})`;
        const roeExpr = sql<number>`COALESCE(${screenerMasterSnapshots.roe}, ${listedStocks.roe}, ${stockFinancialMetrics.roe}, 0)`;
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            fScore: fScoreExpr.as("f_score"),
            roe: roeExpr.as("roe"),
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockFinancialMetrics, eq(listedStocks.symbol, stockFinancialMetrics.symbol))
          .where(and(baseActive, sql`${fScoreExpr} >= 7`))
          .orderBy(
            desc(sql`f_score`),
            desc(sql`COALESCE(${screenerMasterSnapshots.marketCapValue}, ${listedStocks.marketCapValue}, 0)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const score = Number(r.fScore || 7);
            const roePct = normalizeGrowthPct(r.roe);
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: "Piotroski F-Score",
              primaryMetricValue: `${score} / 9`,
              secondaryMetricLabel: "Return on Equity",
              secondaryMetricValue: `ROE ${roePct.toFixed(1)}%`,
              fScore: score,
              themeBadge: score >= 9 ? "Pristine Balance Sheet" : "High Quality",
            };
          }),
          [],
        );
      }

      case "turnaround": {
        const primaryRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            netProfitCr: stockQuarterlyFinancials.netProfitCr,
            prevYearPatCr: stockQuarterlyFinancials.previousYearNetProfitCr,
            quarterLabel: stockQuarterlyFinancials.quarterLabel,
          })
          .from(listedStocks)
          .innerJoin(stockQuarterlyFinancials, eq(listedStocks.symbol, stockQuarterlyFinancials.symbol))
          .where(
            and(
              baseActive,
              eq(stockQuarterlyFinancials.isLossToProfitTurnaround, true),
              or(
                eq(stockQuarterlyFinancials.statementNature, "CONSOLIDATED"),
                isNull(stockQuarterlyFinancials.statementNature),
              ),
            ),
          )
          .orderBy(desc(stockQuarterlyFinancials.quarterEnd), desc(stockQuarterlyFinancials.netProfitCr))
          .limit(limit * 2);

        const primary: CandidateRow[] = primaryRows.map((r) => {
          const pat = Number(r.netProfitCr || 0);
          const prevYearPat = Number(r.prevYearPatCr || 0);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "Turnaround PAT",
            primaryMetricValue: `₹ ${pat.toLocaleString("en-IN")} Cr (${r.quarterLabel})`,
            secondaryMetricLabel: "YoY Baseline",
            secondaryMetricValue: prevYearPat < 0 ? `Swung from -₹ ${Math.abs(prevYearPat)} Cr` : `Prior: ₹ ${prevYearPat} Cr`,
            themeBadge: "Operational Pivot",
          };
        });

        const augRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            earningsGrowth: screenerMasterSnapshots.earningsGrowth,
            return6M: screenerMasterSnapshots.return6M,
            roe: screenerMasterSnapshots.roe,
          })
          .from(listedStocks)
          .innerJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .where(
            and(
              baseActive,
              or(gte(screenerMasterSnapshots.earningsGrowth, "50"), and(gte(screenerMasterSnapshots.earningsGrowth, "0.5"), lte(screenerMasterSnapshots.earningsGrowth, "5"))),
              gt(screenerMasterSnapshots.return6M, "8"),
              gt(screenerMasterSnapshots.roe, "0"),
            ),
          )
          .orderBy(desc(screenerMasterSnapshots.return6M), desc(sql`COALESCE(${listedStocks.marketCapValue}, 0)`))
          .limit(limit * 2);

        const extra: CandidateRow[] = augRows.map((r) => {
          const egPct = normalizeGrowthPct(r.earningsGrowth);
          const r6m = normalizeGrowthPct(r.return6M);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "Earnings Rebound",
            primaryMetricValue: `+${egPct.toFixed(1)}% YoY EPS`,
            secondaryMetricLabel: "6M Momentum",
            secondaryMetricValue: `+${r6m.toFixed(1)}% (6M)`,
            themeBadge: "Earnings Inflection",
          };
        });

        return mergeUnique(primary, extra);
      }

      case "profit-blasters": {
        const primaryRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            patGrowthYoy: stockQuarterlyFinancials.patGrowthYoyPercent,
            ebitdaMargin: stockQuarterlyFinancials.ebitdaMarginPercent,
            quarterLabel: stockQuarterlyFinancials.quarterLabel,
          })
          .from(listedStocks)
          .innerJoin(stockQuarterlyFinancials, eq(listedStocks.symbol, stockQuarterlyFinancials.symbol))
          .where(
            and(
              baseActive,
              gte(stockQuarterlyFinancials.patGrowthYoyPercent, "40.0"),
              or(
                eq(stockQuarterlyFinancials.statementNature, "CONSOLIDATED"),
                isNull(stockQuarterlyFinancials.statementNature),
              ),
            ),
          )
          .orderBy(desc(stockQuarterlyFinancials.quarterEnd), desc(stockQuarterlyFinancials.patGrowthYoyPercent))
          .limit(limit * 2);

        const primary: CandidateRow[] = primaryRows.map((r) => {
          const growth = Number(r.patGrowthYoy || 0);
          const margin = Number(r.ebitdaMargin || 0);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "YoY Profit Growth %",
            primaryMetricValue: `+${growth.toFixed(1)}% YoY (${r.quarterLabel})`,
            secondaryMetricLabel: "Operating Margin",
            secondaryMetricValue: margin > 0 ? `EBITDA Margin ${margin.toFixed(1)}%` : undefined,
            themeBadge: growth >= 150 ? "Multi-Fold PAT" : "Profit Surge",
          };
        });

        const augRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            earningsGrowth: screenerMasterSnapshots.earningsGrowth,
            roe: screenerMasterSnapshots.roe,
          })
          .from(listedStocks)
          .innerJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .where(
            and(
              baseActive,
              or(
                gte(screenerMasterSnapshots.earningsGrowth, "35"),
                and(gt(screenerMasterSnapshots.earningsGrowth, "0.35"), lte(screenerMasterSnapshots.earningsGrowth, "5")),
              ),
              or(gte(screenerMasterSnapshots.roe, "12"), gte(screenerMasterSnapshots.roe, "0.12")),
            ),
          )
          .orderBy(desc(sql`CASE WHEN ${screenerMasterSnapshots.earningsGrowth} > 5 THEN ${screenerMasterSnapshots.earningsGrowth} ELSE ${screenerMasterSnapshots.earningsGrowth} * 100 END`))
          .limit(limit * 2);

        const extra: CandidateRow[] = augRows.map((r) => {
          const growth = normalizeGrowthPct(r.earningsGrowth);
          const roePct = normalizeGrowthPct(r.roe);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "YoY Profit Growth %",
            primaryMetricValue: `+${growth.toFixed(1)}% YoY`,
            secondaryMetricLabel: "Return on Equity",
            secondaryMetricValue: `ROE ${roePct.toFixed(1)}%`,
            themeBadge: growth >= 100 ? "Multi-Fold PAT" : "Profit Surge",
          };
        });

        return mergeUnique(primary, extra);
      }

      case "top-deals": {
        const primaryRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            totalDealValueCr: sql<number>`SUM(${marketBulkBlockDeals.dealValueCr})`.as("total_deal_val"),
            dealType: sql<string>`MAX(${marketBulkBlockDeals.dealType})`.as("deal_type"),
            clientName: sql<string>`MAX(${marketBulkBlockDeals.clientName})`.as("client_name"),
            txnType: sql<string>`MAX(${marketBulkBlockDeals.transactionType})`.as("txn_type"),
          })
          .from(listedStocks)
          .innerJoin(marketBulkBlockDeals, eq(listedStocks.symbol, marketBulkBlockDeals.symbol))
          .where(baseActive)
          .groupBy(listedStocks.symbol, listedStocks.isin, listedStocks.companyName, listedStocks.sector, listedStocks.marketCap, listedStocks.marketCapCategory, listedStocks.currentPrice)
          .orderBy(desc(sql`total_deal_val`))
          .limit(limit);

        const primary: CandidateRow[] = primaryRows.map((r) => {
          const valCr = Number(r.totalDealValueCr || 0);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "Deal Value (₹ Cr)",
            primaryMetricValue: `₹ ${valCr.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`,
            secondaryMetricLabel: "Deal Participant",
            secondaryMetricValue: r.clientName ? `${r.txnType}: ${r.clientName.substring(0, 24)}` : `${r.dealType} Transaction`,
            themeBadge: r.txnType === "BUY" ? "Institutional Inflow" : "Block Rebalance",
          };
        });

        const augRows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            fiiHolding: screenerMasterSnapshots.fiiHolding,
            diiHolding: screenerMasterSnapshots.diiHolding,
            fiiChange: screenerMasterSnapshots.fiiHoldingChange,
            deliveryRatio: screenerMasterSnapshots.deliveryVolumeRatio,
          })
          .from(listedStocks)
          .innerJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .where(
            and(
              baseActive,
              or(
                gt(screenerMasterSnapshots.fiiHoldingChange, "0.25"),
                gt(screenerMasterSnapshots.deliveryVolumeRatio, "1.25"),
                sql`(COALESCE(${screenerMasterSnapshots.fiiHolding}, 0) + COALESCE(${screenerMasterSnapshots.diiHolding}, 0)) >= 25`,
              ),
            ),
          )
          .orderBy(
            desc(sql`COALESCE(${screenerMasterSnapshots.fiiHoldingChange}, 0)`),
            desc(sql`COALESCE(${listedStocks.marketCapValue}, 0)`),
          )
          .limit(limit * 2);

        const extra: CandidateRow[] = augRows.map((r) => {
          const instTotal = Number(r.fiiHolding || 0) + Number(r.diiHolding || 0);
          const fiiChg = Number(r.fiiChange || 0);
          const delRatio = Number(r.deliveryRatio || 0);
          return {
            symbol: r.symbol,
            isin: r.isin,
            companyName: r.companyName,
            sector: r.sector || "Equities",
            marketCap: r.marketCap,
            marketCapCategory: r.marketCapCategory,
            currentPrice: r.currentPrice,
            primaryMetricLabel: "Institutional Flow",
            primaryMetricValue: instTotal > 0 ? `${instTotal.toFixed(1)}% FII+DII` : `${delRatio.toFixed(2)}x Delivery`,
            secondaryMetricLabel: "Flow Signal",
            secondaryMetricValue: fiiChg > 0 ? `FII +${fiiChg.toFixed(2)}% QoQ` : delRatio > 1 ? `Delivery Spike ${delRatio.toFixed(2)}x` : "Active Inst. Interest",
            themeBadge: fiiChg > 0 ? "FII Accumulation" : "Institutional Flow",
          };
        });

        return mergeUnique(primary, extra);
      }

      case "turning-bullish": {
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            dayChange: listedStocks.dayChangePercent,
            signalType: stockTechnicalSignals.signalType,
            trendDirection: stockTechnicalSignals.trendDirection,
            sigRsi: stockTechnicalSignals.rsi14,
            snapRsi: screenerMasterSnapshots.rsi14,
            techRating: screenerMasterSnapshots.technicalRating,
            momentumScore: screenerMasterSnapshots.momentumScore,
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockTechnicalSignals, eq(listedStocks.symbol, stockTechnicalSignals.symbol))
          .where(
            and(
              baseActive,
              or(
                eq(stockTechnicalSignals.trendDirection, "bullish"),
                inArray(screenerMasterSnapshots.technicalRating, ["Strong Buy", "Buy", "STRONG_BUY", "BUY"]),
                and(
                  between(screenerMasterSnapshots.rsi14, "55", "74"),
                  sql`${screenerMasterSnapshots.currentPrice} > ${screenerMasterSnapshots.sma50}`,
                ),
              ),
            ),
          )
          .orderBy(
            desc(sql`CASE WHEN COALESCE(${listedStocks.marketCapValue}, 0) >= 5000000000 THEN 1 ELSE 0 END`),
            desc(sql`CASE WHEN ${stockTechnicalSignals.trendDirection} = 'bullish' THEN 1 ELSE 0 END`),
            desc(sql`COALESCE(${screenerMasterSnapshots.momentumScore}, ${stockTechnicalSignals.rsi14}, ${screenerMasterSnapshots.rsi14}, 55)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const rsi = Number(r.sigRsi ?? r.snapRsi ?? 58);
            const chg = Number(r.dayChange ?? 0);
            const trigger = r.signalType || r.techRating || "Above SMA50 Breakout";
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: "Technical Trigger",
              primaryMetricValue: trigger,
              secondaryMetricLabel: "Momentum Metric",
              secondaryMetricValue: `RSI ${rsi.toFixed(1)} (${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%)`,
              technicalSignal: trigger,
              themeBadge: "Bullish Trend",
            };
          }),
          [],
        );
      }

      case "turning-bearish": {
        const rows = await reader
          .select({
            symbol: listedStocks.symbol,
            isin: listedStocks.isin,
            companyName: listedStocks.companyName,
            sector: listedStocks.sector,
            marketCap: listedStocks.marketCap,
            marketCapCategory: listedStocks.marketCapCategory,
            currentPrice: listedStocks.currentPrice,
            dayChange: listedStocks.dayChangePercent,
            signalType: stockTechnicalSignals.signalType,
            trendDirection: stockTechnicalSignals.trendDirection,
            sigRsi: stockTechnicalSignals.rsi14,
            snapRsi: screenerMasterSnapshots.rsi14,
            techRating: screenerMasterSnapshots.technicalRating,
          })
          .from(listedStocks)
          .leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
          .leftJoin(stockTechnicalSignals, eq(listedStocks.symbol, stockTechnicalSignals.symbol))
          .where(
            and(
              baseActive,
              or(
                eq(stockTechnicalSignals.trendDirection, "bearish"),
                inArray(screenerMasterSnapshots.technicalRating, ["Strong Sell", "Sell", "STRONG_SELL", "SELL"]),
                and(
                  between(screenerMasterSnapshots.rsi14, "18", "42"),
                  sql`${screenerMasterSnapshots.currentPrice} < ${screenerMasterSnapshots.sma200}`,
                ),
              ),
            ),
          )
          .orderBy(
            desc(sql`CASE WHEN COALESCE(${listedStocks.marketCapValue}, 0) >= 5000000000 THEN 1 ELSE 0 END`),
            desc(sql`CASE WHEN ${stockTechnicalSignals.trendDirection} = 'bearish' THEN 1 ELSE 0 END`),
            asc(sql`COALESCE(${stockTechnicalSignals.rsi14}, ${screenerMasterSnapshots.rsi14}, 38)`),
          )
          .limit(limit * 2);

        return mergeUnique(
          rows.map((r) => {
            const rsi = Number(r.sigRsi ?? r.snapRsi ?? 35);
            const chg = Number(r.dayChange ?? 0);
            const trigger = r.signalType || r.techRating || "Below SMA200 Breakdown";
            return {
              symbol: r.symbol,
              isin: r.isin,
              companyName: r.companyName,
              sector: r.sector || "Equities",
              marketCap: r.marketCap,
              marketCapCategory: r.marketCapCategory,
              currentPrice: r.currentPrice,
              primaryMetricLabel: "Technical Breakdown",
              primaryMetricValue: trigger,
              secondaryMetricLabel: "Momentum Metric",
              secondaryMetricValue: `RSI ${rsi.toFixed(1)} (${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%)`,
              technicalSignal: trigger,
              themeBadge: "Under Pressure",
            };
          }),
          [],
        );
      }

      default:
        return [];
    }
  }

  /**
   * Purpose: Fetch materialized constituents, auto-refreshing when stale, below target size, or from an older engine version.
   * Inputs: `slug`, `limit` (default 35).
   * Outputs: Fresh ranked `ProThematicConstituent[]`.
   * Edge cases: Immediately refreshes legacy `pro-screener@2.0.0` cohorts or cohorts with `< min(12, limit)` rows.
   */
  async getMaterializedConstituents(slug: string, limit = 35): Promise<ProThematicConstituent[]> {
    const reader = readDb ?? db;
    const constituents = await reader
      .select()
      .from(proThematicConstituents)
      .where(eq(proThematicConstituents.categorySlug, slug))
      .orderBy(asc(proThematicConstituents.rank))
      .limit(limit);

    const latestTs = constituents[0]?.calculationTimestamp
      ? new Date(constituents[0].calculationTimestamp).getTime()
      : 0;
    const isFresh =
      constituents.length >= Math.min(12, limit) &&
      constituents[0]?.engineVersion === this.ENGINE_VERSION &&
      Date.now() - latestTs < MATERIALIZED_TTL_MS;

    if (isFresh) {
      return constituents;
    }

    await this.screenAndMaterializeCategory(slug, limit);

    return reader
      .select()
      .from(proThematicConstituents)
      .where(eq(proThematicConstituents.categorySlug, slug))
      .orderBy(asc(proThematicConstituents.rank))
      .limit(limit);
  }

  // ── Cross-Engine Synergy Methods (FASP-AI v3.0 / GCR v1.0) ──────────────
  private synergyCache: { map: Map<string, ThematicSynergyInfo>; ts: number } | null = null;
  private readonly SYNERGY_CACHE_TTL_MS = 15 * 60 * 1000; // 15 mins

  /**
   * Builds or returns cached cross-engine synergy map from pro_thematic_constituents.
   * Feeds quantitative scores, institutional flow badges, and theme tags to
   * Pick of the Day (POTD) and Model Portfolio Optimizer engines.
   */
  async getThematicSynergyMap(): Promise<Map<string, ThematicSynergyInfo>> {
    const now = Date.now();
    if (this.synergyCache && now - this.synergyCache.ts < this.SYNERGY_CACHE_TTL_MS) {
      return this.synergyCache.map;
    }

    let rows: ProThematicConstituent[] = [];
    try {
      const reader = readDb ?? db;
      rows = await Promise.race([
        reader
          .select()
          .from(proThematicConstituents)
          .orderBy(asc(proThematicConstituents.rank)),
        new Promise<ProThematicConstituent[]>((_, reject) =>
          setTimeout(() => reject(new Error("DB timeout")), 800),
        ),
      ]);
    } catch {
      rows = [];
    }

    const map = new Map<string, ThematicSynergyInfo>();

    for (const r of rows) {
      const sym = r.symbol.toUpperCase();
      let existing = map.get(sym);
      if (!existing) {
        existing = {
          symbol: sym,
          categorySlugs: [],
          themeBadges: [],
          bestFScore: null,
          bestRank: r.rank,
          isTopDeal: false,
          isBullish: false,
          isBearish: false,
          scoreBonus: 0,
          highlightText: "",
        };
        map.set(sym, existing);
      }

      existing.categorySlugs.push(r.categorySlug);
      if (r.themeBadge && !existing.themeBadges.includes(r.themeBadge)) {
        existing.themeBadges.push(r.themeBadge);
      }
      if (r.fScore !== null) {
        existing.bestFScore = Math.max(existing.bestFScore ?? 0, r.fScore);
      }
      if (r.rank < existing.bestRank) {
        existing.bestRank = r.rank;
      }
      if (r.categorySlug === "top-deals") {
        existing.isTopDeal = true;
      }
      if (r.categorySlug === "turning-bullish") {
        existing.isBullish = true;
      }
      if (r.categorySlug === "turning-bearish") {
        existing.isBearish = true;
      }
    }

    // Compute synergistic quantitative score bonus
    for (const info of map.values()) {
      let bonus = 0;
      const highlights: string[] = [];

      // 1. Piotroski F-Score audited institutional health
      if (info.bestFScore !== null) {
        if (info.bestFScore >= 8) {
          bonus += 10;
          highlights.push(`Piotroski F-Score ${info.bestFScore}/9`);
        } else if (info.bestFScore === 7) {
          bonus += 6;
          highlights.push(`Piotroski F-Score 7/9`);
        }
      }

      // 2. Institutional Bulk/Block Deals (smart money accumulation)
      if (info.isTopDeal) {
        bonus += 12;
        highlights.push("Institutional Bulk/Block Deals");
      }

      // 3. High-Conviction Macro Thematic Leader (Rank <= 3)
      const macroThematicSlugs = ["defence-guardians", "green-energy", "ev-leaders", "profit-blasters", "turnaround"];
      const hasMacroTheme = info.categorySlugs.some((s) => macroThematicSlugs.includes(s));
      if (hasMacroTheme) {
        if (info.bestRank <= 3) {
          bonus += 8;
          highlights.push(`Thematic Leader (#${info.bestRank})`);
        } else if (info.bestRank <= 10) {
          bonus += 4;
          highlights.push(`Thematic Constituent (#${info.bestRank})`);
        }
      }

      // 4. Momentum shifts
      if (info.isBullish) {
        bonus += 6;
        highlights.push("Technical Breakout / Turning Bullish");
      }
      if (info.isBearish) {
        bonus -= 12;
        highlights.push("Technical Breakdown / Turning Bearish");
      }

      // Bound bonus to [-15, 25] to prevent runaway distortion
      info.scoreBonus = Math.max(-15, Math.min(25, bonus));
      info.highlightText = highlights.join(" • ");
    }

    this.synergyCache = { map, ts: now };
    return map;
  }

  /**
   * Single-symbol lookup for thematic synergy.
   */
  async getThematicSynergyForSymbol(symbol: string): Promise<ThematicSynergyInfo | null> {
    if (!symbol) return null;
    const map = await this.getThematicSynergyMap();
    return map.get(symbol.toUpperCase()) ?? null;
  }

  /**
   * Fetches top-ranked constituents across given theme slugs for candidate injection.
   */
  async getConstituentsForThemes(themeSlugs: string[], limit = 5): Promise<ProThematicConstituent[]> {
    if (!themeSlugs.length) return [];
    const reader = readDb ?? db;
    return reader
      .select()
      .from(proThematicConstituents)
      .where(inArray(proThematicConstituents.categorySlug, themeSlugs))
      .orderBy(asc(proThematicConstituents.rank))
      .limit(limit);
  }
}

export const proThematicScreenerService = new ProThematicScreenerService();
