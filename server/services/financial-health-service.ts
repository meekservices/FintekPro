/**
 * @file server/services/financial-health-service.ts
 * @description Service layer for computing, caching, and persisting FintekPro's
 *              5-Pillar Financial Health Score (1–5) & 6-Model Sector-Aware Fair Value.
 *
 * Architecture Compliance (FintekPro GCR v1.0 + FASP-AI v1.0):
 *   - Delegates pure math to /core/finance/financial-health-and-fair-value.ts
 *   - Uses Drizzle ORM only; writes store created_at, updated_at, source
 *   - Self-healing: retries transient DB failures with exponential backoff and falls back cleanly
 */

import { eq, inArray } from "drizzle-orm";
import { db, readDb } from "../db";
import { logger } from "../logger";
import { retryWithBackoff } from "../utils/retry-with-backoff";
import {
  listedStocks,
  screenerDerivedMetrics,
  screenerFinancials,
  screenerStocks,
  stockFinancialHealthScores,
  stockFinancialMetrics,
} from "@shared/schema";
import {
  computeFinancialHealthAndFairValue,
  FIN_HEALTH_CORE_VERSION,
  type FinancialHealthAndFairValueOutput,
  type FinancialHealthInput,
} from "../core/finance/financial-health-and-fair-value";
import { intrinsicValueCalculator } from "./intrinsic-value-calculator";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalizes ratio fields that may be stored either as decimals (0.185) or percentages (18.5).
 *
 * Purpose: Prevent 100x scaling errors across heterogeneous upstream ingestion tables.
 * Inputs: raw numeric value, threshold above which value is already a percentage.
 * Outputs: Percentage number (e.g., 18.5) or null.
 * Edge cases: Preserves negative values and zeros accurately.
 */
function normalizePct(val: number | null, decimalCeiling = 1.5): number | null {
  if (val === null) return null;
  if (Math.abs(val) > 0 && Math.abs(val) <= decimalCeiling) {
    return Number((val * 100).toFixed(4));
  }
  return val;
}

export class FinancialHealthService {
  /**
   * Evaluates and optionally persists the 5-Pillar Financial Health & Multi-Model Fair Value for a stock.
   *
   * Purpose: Provide single-symbol institutional health + intrinsic valuation for Screener, AlphaBaskets, and Copilot.
   * Inputs: symbol (NSE/BSE ticker), options ({ persist, source, userId }).
   * Outputs: FinancialHealthAndFairValueOutput or null if ticker does not exist in DB.
   * Edge cases: Gracefully degrades if intrinsicValueCalculator or derived metrics table has partial rows.
   */
  async evaluateStock(
    rawSymbol: string,
    options: { persist?: boolean; source?: "api" | "system" | "cron"; userId?: string } = {},
  ): Promise<FinancialHealthAndFairValueOutput | null> {
    const t0 = Date.now();
    const cleaned = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
    const migrated = resolveCanonicalEquityIdentity({ symbol: cleaned });
    const symbol = migrated?.symbol ?? cleaned;
    const userId = options.userId ?? "system";
    const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
    const dynamicCostOfEquityPct = Number(
      (macroCtx.india10YYield + 5.5 + (macroCtx.fleetDirectives?.modelHurdleRateBoost ?? 0)).toFixed(2),
    );

    try {
      const [[listed], [sStock], [sFin], [sDerived], [sMetrics], ivResult] =
        await Promise.all([
          db.select().from(listedStocks).where(eq(listedStocks.symbol, symbol)).limit(1),
          db.select().from(screenerStocks).where(eq(screenerStocks.symbol, symbol)).limit(1),
          db.select().from(screenerFinancials).where(eq(screenerFinancials.symbol, symbol)).limit(1),
          db
            .select()
            .from(screenerDerivedMetrics)
            .where(eq(screenerDerivedMetrics.symbol, symbol))
            .limit(1),
          db
            .select()
            .from(stockFinancialMetrics)
            .where(eq(stockFinancialMetrics.symbol, symbol))
            .limit(1),
          intrinsicValueCalculator.calculateListedStockValue(symbol).catch(() => null),
        ]);

      if (!listed && !sStock && !sFin) {
        return null;
      }

      const currentPrice =
        toNum(listed?.currentPrice) ??
        toNum(sStock?.currentPrice) ??
        ivResult?.currentPrice ??
        null;

      const input: FinancialHealthInput = {
        symbol,
        sector: listed?.sector ?? sStock?.sector ?? null,
        industry: listed?.industry ?? sStock?.industry ?? null,
        currentPrice,
        peRatio: toNum(sFin?.peRatio) ?? toNum(listed?.peRatio) ?? toNum((sMetrics as Record<string, unknown> | undefined)?.peRatio),
        pbRatio: toNum(sFin?.pbRatio) ?? toNum(listed?.pbRatio) ?? toNum((sMetrics as Record<string, unknown> | undefined)?.pbRatio),
        evToEbitda: toNum(sFin?.evToEbitda),
        pegRatio: toNum(sFin?.pegRatio),
        dividendYieldPct: normalizePct(
          toNum(sFin?.dividendYield) ?? toNum(listed?.dividendYield),
          0.35,
        ),
        roePct: normalizePct(toNum(sFin?.roe) ?? toNum(listed?.roe)),
        rocePct: normalizePct(toNum(sFin?.roce) ?? toNum(listed?.roce)),
        roaPct: normalizePct(toNum(sFin?.roa)),
        operatingMarginPct: normalizePct(toNum(sFin?.operatingMargin)),
        netProfitMarginPct: normalizePct(toNum(sFin?.netProfitMargin)),
        piotroskiFScore: toNum((sMetrics as Record<string, unknown> | undefined)?.piotroskiFScore),
        operatingCashFlow: toNum(sFin?.operatingCashFlow),
        freeCashFlow: toNum(sFin?.freeCashFlow),
        netIncome: toNum(sFin?.netIncome),
        marketCap: toNum(sStock?.marketCapValue) ?? toNum(listed?.marketCapValue),
        debtToEquity: toNum(sFin?.debtToEquity),
        interestCoverage: toNum(sFin?.interestCoverage),
        currentRatio: toNum(sFin?.currentRatio),
        revenueGrowthYoYPct: normalizePct(toNum(sFin?.revenueGrowth)),
        earningsGrowthYoYPct: normalizePct(toNum(sFin?.earningsGrowth)),
        revenueGrowth3YPct: normalizePct(toNum(sDerived?.revenueGrowth3Y)),
        earningsGrowth3YPct: normalizePct(toNum(sDerived?.earningsGrowth3Y)),
        return1MPct: normalizePct(toNum(sDerived?.return1M)),
        return3MPct: normalizePct(toNum(sDerived?.return3M)),
        return6MPct: normalizePct(toNum(sDerived?.return6M)),
        return1YPct: normalizePct(toNum(sDerived?.return1Y) ?? toNum(listed?.returns1Y)),
        returnVsNifty1YPct: normalizePct(toNum(sDerived?.returnVsNifty1Y)),
        existingDcfPerShare: ivResult?.valuations.dcf?.intrinsicValuePerShare ?? null,
        existingGrahamPerShare: ivResult?.valuations.graham?.intrinsicValue ?? null,
        existingRelativePerShare: ivResult?.valuations.relative?.intrinsicValue ?? null,
        existingBookValuePerShare: ivResult?.valuations.bookValue?.intrinsicValue ?? null,
        bookValuePerShareRaw: toNum(sFin?.bookValue),
        eps: toNum(sFin?.eps) ?? toNum(listed?.eps),
        costOfEquityPct: dynamicCostOfEquityPct,
      };

      const computed = computeFinancialHealthAndFairValue(input);

      // Adverse Signal Quarantine Bus (UICS) sync: if Financial Health is RISKY (< 1.75/5), notify consensus bus
      if (computed.overallScore1To5 < 1.75) {
        void unifiedInstrumentConsensusService
          .evaluateConsensus({
            symbol: computed.symbol,
            isin: listed?.isin ?? sStock?.isin ?? undefined,
            instrumentName: listed?.companyName ?? sStock?.companyName ?? computed.symbol,
            source: "financial-health-engine",
            signals: {
              research: {
                rating: "SELL",
                score: computed.overallPercentile,
                rationale: `5-Pillar Financial Health critically weak (${computed.overallScore1To5}/5 · RISKY)`,
                updatedAt: computed.calculation_timestamp,
              },
            },
          })
          .catch(() => {});
      }

      telemetryBus.report({
        engineId: "financial-health-engine",
        engineName: "5-Pillar Financial Health & 6-Model Fair Value Engine",
        category: "Alpha Generation",
        reportedAt: computed.calculation_timestamp,
        latencyMs: Date.now() - t0,
        qualityScore: computed.fairValue.compositeFairValue !== null ? 94 : 78,
        itemsProcessed: 1,
        errorCount: 0,
        meta: {
          symbol: computed.symbol,
          score1To5: computed.overallScore1To5,
          macroRegime: macroCtx.macroRegime,
          costOfEquityPct: dynamicCostOfEquityPct,
        },
      });

      if (options.persist !== false) {
        await retryWithBackoff(
          async () => {
            const now = new Date();
            await db
              .insert(stockFinancialHealthScores)
              .values({
                symbol: computed.symbol,
                sector: input.sector ?? null,
                overallScore1To5: computed.overallScore1To5.toFixed(2),
                overallPercentile: computed.overallPercentile.toFixed(2),
                healthLabel: computed.healthLabel,
                relativeValueScore: computed.pillars.relativeValue.toFixed(2),
                priceMomentumScore: computed.pillars.priceMomentum.toFixed(2),
                cashFlowHealthScore: computed.pillars.cashFlowHealth.toFixed(2),
                profitabilityHealthScore: computed.pillars.profitabilityHealth.toFixed(2),
                growthHealthScore: computed.pillars.growthHealth.toFixed(2),
                compositeFairValue:
                  computed.fairValue.compositeFairValue !== null
                    ? computed.fairValue.compositeFairValue.toFixed(2)
                    : null,
                currentPrice:
                  computed.fairValue.currentPrice !== null
                    ? computed.fairValue.currentPrice.toFixed(2)
                    : null,
                fairValueUpsidePct:
                  computed.fairValue.upsidePct !== null
                    ? computed.fairValue.upsidePct.toFixed(2)
                    : null,
                valuationLabel: computed.fairValue.valuationLabel,
                modelsUsed: computed.fairValue.models.map((m) => m.model),
                explainability: computed.explainability as Record<string, unknown>,
                engineVersion: FIN_HEALTH_CORE_VERSION,
                calculationTimestamp: now,
                source: options.source ?? "system",
                createdAt: now,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: stockFinancialHealthScores.symbol,
                set: {
                  sector: input.sector ?? null,
                  overallScore1To5: computed.overallScore1To5.toFixed(2),
                  overallPercentile: computed.overallPercentile.toFixed(2),
                  healthLabel: computed.healthLabel,
                  relativeValueScore: computed.pillars.relativeValue.toFixed(2),
                  priceMomentumScore: computed.pillars.priceMomentum.toFixed(2),
                  cashFlowHealthScore: computed.pillars.cashFlowHealth.toFixed(2),
                  profitabilityHealthScore: computed.pillars.profitabilityHealth.toFixed(2),
                  growthHealthScore: computed.pillars.growthHealth.toFixed(2),
                  compositeFairValue:
                    computed.fairValue.compositeFairValue !== null
                      ? computed.fairValue.compositeFairValue.toFixed(2)
                      : null,
                  currentPrice:
                    computed.fairValue.currentPrice !== null
                      ? computed.fairValue.currentPrice.toFixed(2)
                      : null,
                  fairValueUpsidePct:
                    computed.fairValue.upsidePct !== null
                      ? computed.fairValue.upsidePct.toFixed(2)
                      : null,
                  valuationLabel: computed.fairValue.valuationLabel,
                  modelsUsed: computed.fairValue.models.map((m) => m.model),
                  explainability: computed.explainability as Record<string, unknown>,
                  engineVersion: FIN_HEALTH_CORE_VERSION,
                  calculationTimestamp: now,
                  source: options.source ?? "system",
                  updatedAt: now,
                },
              });
          },
          { maxRetries: 2, baseDelayMs: 150 },
        ).catch((persistErr: unknown) => {
          logger.warn("[FinancialHealthService] Non-fatal persistence skip", {
            event: "FIN_HEALTH_PERSIST_SKIP",
            user_id: userId,
            symbol,
            error: persistErr instanceof Error ? persistErr.message : String(persistErr),
            latency_ms: Date.now() - t0,
            status: "degraded",
          });
        });
      }

      logger.info("[FinancialHealthService] Evaluated stock health & fair value", {
        event: "FIN_HEALTH_EVALUATED",
        user_id: userId,
        symbol,
        score_1_to_5: computed.overallScore1To5,
        fair_value: computed.fairValue.compositeFairValue,
        latency_ms: Date.now() - t0,
        status: "success",
      });

      return computed;
    } catch (error: unknown) {
      logger.error("[FinancialHealthService] Evaluation error", {
        event: "FIN_HEALTH_ERROR",
        user_id: userId,
        symbol,
        error: error instanceof Error ? error.message : String(error),
        latency_ms: Date.now() - t0,
        status: "error",
      });
      return null;
    }
  }

  /**
   * Batch fetches persisted health scores for a list of symbols, computing on-the-fly for misses.
   *
   * Purpose: Fast multi-symbol enrichment for Screener tables and AlphaBasket cohorts.
   * Inputs: symbols array, userId.
   * Outputs: Map of symbol -> FinancialHealthAndFairValueOutput | StockFinancialHealthScore summary.
   * Edge cases: Empty symbol list returns empty Record immediately.
   */
  async getBatchHealthSummaries(
    symbols: string[],
    userId = "system",
    options?: { persist?: boolean },
  ): Promise<
    Record<
      string,
      {
        overallScore1To5: number;
        healthLabel: string;
        compositeFairValue: number | null;
        fairValueUpsidePct: number | null;
        valuationLabel: string;
        pillars: {
          relativeValue: number;
          priceMomentum: number;
          cashFlowHealth: number;
          profitabilityHealth: number;
          growthHealth: number;
        };
      }
    >
  > {
    const clean = Array.from(
      new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
    );
    if (clean.length === 0) return {};

    const out: Record<string, any> = {};
    try {
      const existing = await readDb
        .select()
        .from(stockFinancialHealthScores)
        .where(inArray(stockFinancialHealthScores.symbol, clean));

      for (const row of existing) {
        out[row.symbol] = {
          overallScore1To5: Number(row.overallScore1To5),
          healthLabel: row.healthLabel,
          compositeFairValue: row.compositeFairValue ? Number(row.compositeFairValue) : null,
          fairValueUpsidePct: row.fairValueUpsidePct ? Number(row.fairValueUpsidePct) : null,
          valuationLabel: row.valuationLabel ?? "INSUFFICIENT_DATA",
          pillars: {
            relativeValue: Number(row.relativeValueScore),
            priceMomentum: Number(row.priceMomentumScore),
            cashFlowHealth: Number(row.cashFlowHealthScore),
            profitabilityHealth: Number(row.profitabilityHealthScore),
            growthHealth: Number(row.growthHealthScore),
          },
        };
      }
    } catch {
      // Table may not yet exist before migration; fall through to live compute
    }

    const shouldPersist = options?.persist ?? true;
    const missing = clean.filter((s) => !out[s]).slice(0, 25);
    for (const sym of missing) {
      const live = await this.evaluateStock(sym, { persist: shouldPersist, source: "system", userId });
      if (live) {
        out[sym] = {
          overallScore1To5: live.overallScore1To5,
          healthLabel: live.healthLabel,
          compositeFairValue: live.fairValue.compositeFairValue,
          fairValueUpsidePct: live.fairValue.upsidePct,
          valuationLabel: live.fairValue.valuationLabel,
          pillars: live.pillars,
        };
      }
    }

    return out;
  }
}

export const financialHealthService = new FinancialHealthService();
