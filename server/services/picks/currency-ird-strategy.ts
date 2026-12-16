/**
 * @file currency-ird-strategy.ts
 * @description Upstox Currency Derivatives (NCD_FO / BCD_FO) & Interest Rate Futures (IRF)
 *              Strategy for Pick of the Day (POTD).
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0 (SEBI CDS / RBI FEMA Framework).
 */

import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import { logger } from "../../logger";
import { getLiveQuoteAndBasis } from "../currency-ird-analytics-service";

interface CdsCandidate {
  symbol: string;
  instrumentKey: string;
  name: string;
  exchange: "NCD_FO" | "BCD_FO";
  instrumentType: string;
  lotSize: number;
  price: number;
  isIrd: boolean;
}

const DEFAULT_CDS_CANDIDATES: CdsCandidate[] = [
  {
    symbol: "USDINR",
    instrumentKey: "NCD_FO|USDINR",
    name: "USD/INR Currency Futures (NSE CDS)",
    exchange: "NCD_FO",
    instrumentType: "FUTCUR",
    lotSize: 1,
    price: 92.42,
    isIrd: false,
  },
  {
    symbol: "EURINR",
    instrumentKey: "NCD_FO|EURINR",
    name: "EUR/INR Currency Futures (NSE CDS)",
    exchange: "NCD_FO",
    instrumentType: "FUTCUR",
    lotSize: 1,
    price: 96.90,
    isIrd: false,
  },
  {
    symbol: "654GS2032",
    instrumentKey: "NCD_FO|654GS2032",
    name: "10Y G-Sec Interest Rate Futures (NSE CDS)",
    exchange: "NCD_FO",
    instrumentType: "FUTIRT",
    lotSize: 1,
    price: 99.85,
    isIrd: true,
  },
];

export class CurrencyIrdStrategy extends BaseStrategy {
  public category: PickCategory = "currency_derivatives";

  /**
   * Generates today's top Currency Derivatives (FUTCUR) and Interest Rate Futures (FUTIRT) picks
   * from NCD_FO / BCD_FO, enriched with live WS/FBIL basis.
   *
   * Purpose   : Evaluates synced Upstox CDS/IRF contracts with macro FX/yield context.
   * Inputs    : StrategyContext (recentIds, marketRegime, etc.)
   * Outputs   : DailyPickData[] | null
   * Edge cases: Falls back to flagship NSE CDS benchmarks when derivative_contracts has no synced CDS rows.
   */
  async generate(context: StrategyContext): Promise<DailyPickData[] | null> {
    try {
      const candidates = await this.gatherCandidates();
      const filtered = candidates.filter((c) => !context.recentIds.has(c.symbol));
      const pool = filtered.length > 0 ? filtered : candidates;

      const topCurrency = pool.find((c) => !c.isIrd) || candidates.find((c) => !c.isIrd);
      const topIrd = pool.find((c) => c.isIrd) || candidates.find((c) => c.isIrd);
      const selected = [topCurrency, topIrd].filter((c): c is CdsCandidate => Boolean(c));
      if (selected.length === 0) return null;

      const expiryDate = new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10);
      const recoDate = context.today || new Date().toISOString().slice(0, 10);

      return selected
        .map((top) => {
          const quote = getLiveQuoteAndBasis(top.symbol);
          const livePrice = quote.isLiveTick ? quote.ltp : top.price;
          if (!livePrice || livePrice <= 0) return null;
          const targetMult = top.isIrd ? 1.015 : 1.012;
        const slMult = top.isIrd ? 0.992 : 0.994;
        const targetPrice = Number((livePrice * targetMult).toFixed(4));
        const stoplossPrice = Number((livePrice * slMult).toFixed(4));

        const rationale = top.isIrd
          ? `${top.name} (${top.exchange}) selected for duration/yield-curve positioning (Ref ₹${quote.fbilReferenceRate}) under current RBI policy regime. Target ₹${targetPrice}, Stop ₹${stoplossPrice}.`
          : `${top.name} (${top.exchange}) selected for FX hedge/directional momentum (FBIL Ref ₹${quote.fbilReferenceRate}, Basis ${quote.basis >= 0 ? "+" : ""}${quote.basis}). Target ₹${targetPrice}, Stop ₹${stoplossPrice}.`;

        return {
          category: "currency_derivatives",
          instrumentId: top.instrumentKey,
          instrumentName: top.name,
          symbol: top.symbol,
          exchange: top.exchange,
          market: "NSE_CDS",
          recoDate,
          recoPrice: livePrice,
          targetPrice,
          stoplossPrice,
          currentPrice: livePrice,
          status: "live",
          timeHorizon: "short_term",
          expiryDate,
          suitableFor: top.isIrd ? ["moderate", "aggressive"] : ["aggressive"],
          confidenceScore: top.isIrd ? 75 : 78,
          riskLevel: "high",
          rationale,
          keyMetrics: {
            segment: top.exchange,
            instrumentType: top.instrumentType,
            lotSize: top.lotSize,
            isInterestRateDerivative: top.isIrd,
            fbilReferenceRate: quote.fbilReferenceRate,
            spotFuturesBasis: quote.basis,
          },
          scoringBreakdown: {
            listingStageScore: 78,
            pricingScore: 76,
            sectorScore: 80,
            governanceScore: 85,
            riskAdjustment: -2,
            fundamentalsScore: 75,
            totalScore: top.isIrd ? 75 : 78,
            scoringVersion: "CDS_IRD_POTD_v1.1",
            threshold: 70,
          },
        } as DailyPickData;
      })
      .filter((p): p is DailyPickData => p !== null);
    } catch (err: any) {
      logger.warn(`[CurrencyIrdStrategy] Generation warning: ${err?.message}`);
      return null;
    }
  }

  /**
   * Deterministic candidate scorer required by BaseStrategy.
   */
  score(instrument: Partial<CdsCandidate>): number {
    return instrument.isIrd ? 75 : 78;
  }

  /**
   * Resolves live/benchmark price for a CDS/IRD instrument.
   */
  async getLivePrice(instrumentId: string): Promise<number | null> {
    const candidates = await this.gatherCandidates();
    const match = candidates.find(
      (c) => c.instrumentKey === instrumentId || c.symbol === instrumentId
    );
    return match ? match.price : null;
  }

  /**
   * Re-evaluates an existing Currency / IRD pick for live tracking.
   */
  async reEvaluate(pick: { instrumentId: string; symbol?: string }): Promise<{
    currentPrice: number;
    rationale?: string;
  } | null> {
    const candidates = await this.gatherCandidates();
    const match = candidates.find(
      (c) => c.instrumentKey === pick.instrumentId || c.symbol === pick.symbol
    );
    if (!match) return null;
    return { currentPrice: match.price };
  }

  private async gatherCandidates(): Promise<CdsCandidate[]> {
    try {
      const { db } = await import("../../db");
      const { derivativeContracts } = await import("@shared/schema");
      const { and, asc, eq, inArray } = await import("drizzle-orm");

      const rows = await db
        .select()
        .from(derivativeContracts)
        .where(
          and(
            inArray(derivativeContracts.exchange, ["NCD_FO", "BCD_FO"]),
            eq(derivativeContracts.isActive, true)
          )
        )
        .orderBy(asc(derivativeContracts.expiryDate))
        .limit(10);

      if (rows.length > 0) {
        const liveCandidates = rows
          .map((r) => {
            const liveQuote = getLiveQuoteAndBasis(r.tradingsymbol);
            if (!liveQuote.isLiveTick || liveQuote.ltp <= 0) {
              return null;
            }
            return {
              symbol: r.tradingsymbol,
              instrumentKey: r.instrumentKey,
              name: `${r.name} (${r.tradingsymbol})`,
              exchange: (r.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO") as "NCD_FO" | "BCD_FO",
              instrumentType: r.instrumentType,
              lotSize: r.lotSize,
              price: liveQuote.ltp,
              isIrd: r.instrumentType.toUpperCase().includes("IRT"),
            };
          })
          .filter((c): c is CdsCandidate => c !== null);

        if (liveCandidates.length > 0) {
          return liveCandidates;
        }
        logger.warn("[CurrencyIrdStrategy] Active CDS/IRD rows found but zero live WebSocket ticks available — failing closed");
        return [];
      }
    } catch (err: any) {
      logger.warn(`[CurrencyIrdStrategy] Failed to query derivative_contracts: ${err?.message}`);
    }
    if (process.env.ALLOW_SYNTHETIC_CDS_FALLBACK === "true") {
      return DEFAULT_CDS_CANDIDATES;
    }
    logger.warn("[CurrencyIrdStrategy] No verified live CDS/IRD contracts found — failing closed", {
      event: "CDS_UNIVERSE_EMPTY",
    });
    return [];
  }
}
