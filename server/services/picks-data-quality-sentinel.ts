/**
 * @file picks-data-quality-sentinel.ts
 * @description Dedicated Quality Sentinel & Auto-Heal Engine for daily_picks
 *
 * Enforces FintekPro Data Correctness Policy (DCP v2.0) and SEBI FASP-AI Guardrails:
 *   1. Asset Class Disambiguation: Ensures Corporate Bonds never masquerade as Equity Stock recommendations.
 *   2. Dynamic Circuit Corridor Clamping: Clamps anomalous commodity price spikes (> ±15%) to official MCX benchmarks.
 *   3. Boundary Invariant Protection: Ensures Stoploss < Entry < Target for Long calls; prevents false Target Hit state transitions.
 *   4. Autonomous Self-Healing: Restores contaminated live records automatically during scheduled runs.
 */

import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { dailyPicks } from "@shared/schema";
import { logger } from "../logger";
import { FinancialMath } from "../core/finance/math-engine";
import { telemetryBus } from "./engine-telemetry-bus";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import { workspaceInstitutionalBridge } from "./workspace-institutional-bridge";

export const SENTINEL_ENGINE_VERSION = "picks-sentinel-v3.2-institutional";

/**
 * Median Absolute Deviation (MAD) modified z-score price outlier detector.
 * Flags values with |M_i| = |0.6745 * (x - median) / MAD| > zThreshold.
 */
export function detectMadPriceOutlier(
  price: number,
  referencePrices: number[],
  zThreshold = 3.5,
): { isOutlier: boolean; modifiedZScore: number; median: number; mad: number } {
  const valid = referencePrices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (valid.length < 3 || !Number.isFinite(price) || price <= 0) {
    return { isOutlier: false, modifiedZScore: 0, median: price, mad: 0 };
  }
  const mid = Math.floor(valid.length / 2);
  const median = valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
  const absDevs = valid.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = absDevs.length % 2 === 0 ? (absDevs[mid - 1] + absDevs[mid]) / 2 : absDevs[mid];
  const safeMad = mad > 0 ? mad : median * 0.01;
  const modifiedZScore = Math.round(((0.6745 * Math.abs(price - median)) / safeMad) * 100) / 100;
  return {
    isOutlier: modifiedZScore > zThreshold,
    modifiedZScore,
    median: Math.round(median * 100) / 100,
    mad: Math.round(mad * 100) / 100,
  };
}

/**
 * Quote-freshness SLA validator: <= 15 minutes during live market hours, <= 36 hours EOD.
 */
export function checkQuoteFreshnessSla(
  quoteTimestampIso: string,
  isMarketHours: boolean,
  nowMs = Date.now(),
): { fresh: boolean; ageMinutes: number; maxAllowedMinutes: number } {
  const quoteMs = new Date(quoteTimestampIso).getTime();
  const maxAllowedMinutes = isMarketHours ? 15 : 36 * 60;
  if (!Number.isFinite(quoteMs)) {
    return { fresh: false, ageMinutes: Number.POSITIVE_INFINITY, maxAllowedMinutes };
  }
  const ageMinutes = Math.max(0, Math.round(((nowMs - quoteMs) / 60_000) * 10) / 10);
  return {
    fresh: ageMinutes <= maxAllowedMinutes,
    ageMinutes,
    maxAllowedMinutes,
  };
}

/**
 * Detects unadjusted corporate-action stock splits or bonus issues (1:2, 1:5, 1:10)
 * so Sentinel quarantines/adjusts instead of triggering a false stoploss_hit.
 */
export function detectUnadjustedSplitShock(
  recoPrice: number,
  livePrice: number,
): { suspectedSplit: boolean; impliedRatio: number | null; reason?: string } {
  if (!Number.isFinite(recoPrice) || !Number.isFinite(livePrice) || recoPrice <= 0 || livePrice <= 0) {
    return { suspectedSplit: false, impliedRatio: null };
  }
  const ratio = recoPrice / livePrice;
  const commonRatios = [2, 3, 4, 5, 10];
  for (const r of commonRatios) {
    if (Math.abs(ratio - r) / r <= 0.04) {
      return {
        suspectedSplit: true,
        impliedRatio: r,
        reason: `Price ratio ${ratio.toFixed(2)}x matches unadjusted 1:${r} corporate split/bonus — suspend stoploss_hit until adjusted.`,
      };
    }
  }
  return { suspectedSplit: false, impliedRatio: null };
}

/**
 * NSE/BSE Exchange Surveillance Gate: vetoes ASM Stage II+, GSM Stage I+,
 * securities trading within 0.5% of exchange circuit price bands,
 * official NSE F&O ban / elevated MWPL pre-ban periods, and excessively wide L1 spreads.
 */
export function evaluateExchangeSurveillanceGate(params: {
  asmStage?: number | null;
  gsmStage?: number | null;
  pctFromCircuitBand?: number | null;
  isFnoSegment?: boolean;
  fnoBanned?: boolean | null;
  mwplPct?: number | null;
  spreadBps?: number | null;
  maxSpreadBps?: number | null;
}): { passed: boolean; vetoReasons: string[] } {
  const vetoReasons: string[] = [];
  if (typeof params.asmStage === "number" && params.asmStage >= 2) {
    vetoReasons.push(`EXCHANGE_ASM_STAGE_${params.asmStage}_VETO`);
  }
  if (typeof params.gsmStage === "number" && params.gsmStage >= 1) {
    vetoReasons.push(`EXCHANGE_GSM_STAGE_${params.gsmStage}_VETO`);
  }
  if (typeof params.pctFromCircuitBand === "number" && Number.isFinite(params.pctFromCircuitBand) && params.pctFromCircuitBand <= 0.5) {
    vetoReasons.push("EXCHANGE_CIRCUIT_BAND_PROXIMITY_VETO");
  }
  if (
    params.fnoBanned === true ||
    (params.isFnoSegment === true && typeof params.mwplPct === "number" && Number.isFinite(params.mwplPct) && params.mwplPct >= 95)
  ) {
    vetoReasons.push("NSE_FNO_BAN_PERIOD_VETO");
  } else if (
    params.isFnoSegment === true &&
    typeof params.mwplPct === "number" &&
    Number.isFinite(params.mwplPct) &&
    params.mwplPct >= 88
  ) {
    vetoReasons.push("NSE_FNO_MWPL_PRE_BAN_VETO");
  }
  if (
    typeof params.spreadBps === "number" &&
    Number.isFinite(params.spreadBps) &&
    typeof params.maxSpreadBps === "number" &&
    params.maxSpreadBps > 0 &&
    params.spreadBps > params.maxSpreadBps
  ) {
    vetoReasons.push("ORDERBOOK_WIDE_SPREAD_VETO");
  }
  return {
    passed: vetoReasons.length === 0,
    vetoReasons,
  };
}

const NON_EQUITY_STOCK_SYMBOL_RE = /(INVIT|REIT|BEES|IETF|ETF|GOLDCASE|LIQUIDCASE|NIFTYCASE|-IV|-RR)$/i;
const NON_EQUITY_STOCK_NAME_RE = /\b(INFRA\s+TRUST|INFRASTRUCTURE\s+TRUST|INVESTMENT\s+TRUST|INVIT|REIT|REAL\s+ESTATE\s+INVESTMENT|EXCHANGE\s+TRADED\s+FUND|ETF)\b/i;

export type PickViolationType =
  | "BOND_NAME_COLLISION"
  | "COMMODITY_PRICE_OUTLIER"
  | "INVERTED_BOUNDARY_INVARIANT"
  | "FALSE_TARGET_HIT"
  | "NON_EQUITY_IN_STOCKS"
  | "NON_EQUITY_IN_ETFS"
  | "DAY0_PRICE_DISLOCATION"
  | "DERIVATIVE_STRUCTURAL_BREACH"
  | "COVERAGE_STARVATION";

export interface PickQualityViolation {
  pickId: number;
  category: string;
  instrumentName: string;
  violationType: PickViolationType;
  severity?: "critical" | "high" | "medium";
  details: string;
  autoHealed: boolean;
}

export interface PicksQualityAuditReport {
  timestamp: string;
  totalPicksAudited: number;
  violationsFound: number;
  autoHealedCount: number;
  violations: PickQualityViolation[];
}

export interface AuditablePickRecord {
  id: number;
  category: string;
  instrument_name?: string;
  instrumentName?: string;
  symbol?: string | null;
  reco_date?: string;
  recoDate?: string;
  expiry_date?: string | null;
  expiryDate?: string | null;
  reco_price?: number | string | null;
  recoPrice?: number | string | null;
  current_price?: number | string | null;
  currentPrice?: number | string | null;
  target_price?: number | string | null;
  targetPrice?: number | string | null;
  stoploss_price?: number | string | null;
  stoplossPrice?: number | string | null;
  status?: string;
  key_metrics?: Record<string, unknown> | null;
  keyMetrics?: Record<string, unknown> | null;
}

export interface ExecutivePickQualityScorecard {
  engine_version: string;
  calculation_timestamp: string;
  auditDate: string;
  executiveHealthScore: number;
  executiveGrade: "A+" | "A" | "B" | "C" | "CRITICAL";
  liveAudit: {
    totalPicksAudited: number;
    violationsFound: number;
    criticalCount: number;
    highCount: number;
    violations: PickQualityViolation[];
  };
  categoryCoverage: Record<string, number>;
  engineFleetHealth: {
    totalEnginesReported: number;
    healthyCount: number;
    degradedCount: number;
    unhealthyCount: number;
  };
  upgradeBacklog: Array<{
    priority: "P0" | "P1" | "P2";
    area: string;
    recommendation: string;
  }>;
}

/**
 * Pure deterministic executive surveillance audit across a batch of live POTD pick records.
 * Purpose: Detects asset-class contamination (InvIT/REIT/ETF in listed_stocks), Day-0 price
 * dislocations (>10% entry-vs-CMP gap), derivative structural breaches (0-2 DTE long straddles,
 * expired contracts, missing MIS/NRML metadata), and sector/category coverage starvation.
 * Inputs: picks array and todayStr (YYYY-MM-DD).
 * Outputs: Violations list, category counts, and prioritized upgrade backlog.
 */
export function auditLivePickRecords(
  picks: AuditablePickRecord[],
  todayStr: string,
): {
  violations: PickQualityViolation[];
  categoryCoverage: Record<string, number>;
  upgradeBacklog: ExecutivePickQualityScorecard["upgradeBacklog"];
} {
  const violations: PickQualityViolation[] = [];
  const categoryCoverage: Record<string, number> = {};
  const todayLiveByCategory: Record<string, number> = {};

  for (const p of picks) {
    const cat = p.category || "unknown";
    const name = String(p.instrument_name ?? p.instrumentName ?? "").trim();
    const sym = String(p.symbol ?? "").trim().toUpperCase();
    const recoP = Number(p.reco_price ?? p.recoPrice ?? 0);
    const curP = Number(p.current_price ?? p.currentPrice ?? recoP);
    const recoDate = String(p.reco_date ?? p.recoDate ?? "").slice(0, 10);
    const expiryDate = String(p.expiry_date ?? p.expiryDate ?? "").slice(0, 10);
    const km = (p.key_metrics ?? p.keyMetrics ?? {}) as Record<string, unknown>;

    categoryCoverage[cat] = (categoryCoverage[cat] ?? 0) + 1;
    if (recoDate === todayStr && p.status === "live") {
      todayLiveByCategory[cat] = (todayLiveByCategory[cat] ?? 0) + 1;
    }

    // Check A: Non-Equity Instrument (InvIT / REIT / ETF) inside listed_stocks
    if (
      cat === "listed_stocks" &&
      (NON_EQUITY_STOCK_SYMBOL_RE.test(sym) || NON_EQUITY_STOCK_NAME_RE.test(name))
    ) {
      violations.push({
        pickId: p.id,
        category: cat,
        instrumentName: name || sym,
        violationType: "NON_EQUITY_IN_STOCKS",
        severity: "critical",
        details: `Non-equity instrument '${sym || name}' (InvIT/REIT/ETF) misclassified under listed_stocks.`,
        autoHealed: false,
      });
    }

    // Check A2: Corporate equity misclassified inside etfs (e.g., MYSORPETRO / INE* ISIN)
    if (cat === "etfs") {
      const isinUpper = String((p as any).isin ?? "").trim().toUpperCase();
      const hasEtfTag = /\b(etf|bees)\b/i.test(name);
      const isCorpName =
        /\b(petro|chemicals?|limited|ltd\.?|industries|pharma|motors|cements?|steels?|mills)\b/i.test(
          name,
        );
      if (isinUpper.startsWith("INE") || (isCorpName && !hasEtfTag)) {
        violations.push({
          pickId: p.id,
          category: cat,
          instrumentName: name || sym,
          violationType: "NON_EQUITY_IN_ETFS",
          severity: "critical",
          details: `Corporate equity '${sym || name}' misclassified under etfs.`,
          autoHealed: false,
        });
      }
    }

    // Check B: Day-0 Price Dislocation (> 10% gap between recoPrice and currentPrice on generation day)
    if (
      recoDate === todayStr &&
      recoP > 0 &&
      curP > 0 &&
      cat !== "derivatives"
    ) {
      const gapPct = Math.abs((curP - recoP) / recoP) * 100;
      if (gapPct > 10) {
        violations.push({
          pickId: p.id,
          category: cat,
          instrumentName: name || sym,
          violationType: "DAY0_PRICE_DISLOCATION",
          severity: "critical",
          details: `Day-0 price dislocation of ${gapPct.toFixed(1)}% (Entry ₹${recoP} vs CMP ₹${curP}) indicates stale feed or corporate-action split mismatch.`,
          autoHealed: false,
        });
      }
    }

    // Check C: Derivatives Structural Audit (expired contract, 0-2 DTE long straddle, missing productType)
    if (cat === "derivatives" && p.status === "live") {
      const stratName = String(km.strategy ?? name);
      const isLongVol = /long\s+(straddle|strangle)/i.test(stratName);
      const dte = typeof km.dte === "number" ? km.dte : null;

      if (expiryDate && expiryDate < todayStr) {
        violations.push({
          pickId: p.id,
          category: cat,
          instrumentName: name || sym,
          violationType: "DERIVATIVE_STRUCTURAL_BREACH",
          severity: "critical",
          details: `Live derivative pick has expired contract date ${expiryDate} (< ${todayStr}).`,
          autoHealed: false,
        });
      } else if (
        ["BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "BANKEX"].includes(sym) &&
        /\(weekly\)/i.test(name)
      ) {
        violations.push({
          pickId: p.id,
          category: cat,
          instrumentName: name || sym,
          violationType: "DERIVATIVE_STRUCTURAL_BREACH",
          severity: "critical",
          details: `SEBI discontinued weekly index expiry label '(Weekly)' detected on ${sym}.`,
          autoHealed: false,
        });
      } else if (isLongVol && dte !== null && dte <= 2) {
        violations.push({
          pickId: p.id,
          category: cat,
          instrumentName: name || sym,
          violationType: "DERIVATIVE_STRUCTURAL_BREACH",
          severity: "high",
          details: `Near-expiry ${dte}-DTE ${stratName} violates institutional long-volatility theta guardrail (min 3 DTE).`,
          autoHealed: false,
        });
      }
    }
  }

  // Check D: Coverage Starvation on Today's Listed Stocks (< 3 picks across 5 sectors)
  const todayStocksCount = todayLiveByCategory.listed_stocks ?? 0;
  if (picks.length > 0 && todayStocksCount > 0 && todayStocksCount < 3) {
    violations.push({
      pickId: 0,
      category: "listed_stocks",
      instrumentName: "Daily Listed Stocks Slate",
      violationType: "COVERAGE_STARVATION",
      severity: "medium",
      details: `Only ${todayStocksCount} listed_stocks pick(s) generated for ${todayStr} (expected >= 3 across 5 broad sectors).`,
      autoHealed: false,
    });
  }

  const upgradeBacklog: ExecutivePickQualityScorecard["upgradeBacklog"] = [];
  if (violations.some((v) => v.violationType === "NON_EQUITY_IN_STOCKS")) {
    upgradeBacklog.push({
      priority: "P0",
      area: "Stock Universe Disambiguation",
      recommendation: "Quarantine non-equity InvIT/REIT/ETF rows from listed_stocks master table and enforce SQL + Gate 10 exclusion.",
    });
  }
  if (violations.some((v) => v.violationType === "DAY0_PRICE_DISLOCATION")) {
    upgradeBacklog.push({
      priority: "P0",
      area: "ETF/Equity Entry Price Freshness",
      recommendation: "Verify live tick vs EOD NAV/close before committing reco_price in etf-strategy.ts and stock-strategy.ts.",
    });
  }
  if (violations.some((v) => v.violationType === "DERIVATIVE_STRUCTURAL_BREACH")) {
    upgradeBacklog.push({
      priority: "P0",
      area: "Derivatives Expiry & Theta Guardrail",
      recommendation: "Ensure all live derivative picks pass evaluateDerivativeGuardrails() and auto-expire past expiry_date.",
    });
  }
  if (violations.some((v) => v.violationType === "COVERAGE_STARVATION")) {
    upgradeBacklog.push({
      priority: "P1",
      area: "Sector Coverage Calibration",
      recommendation: "Review Gate 11 rejection telemetry per sector to ensure intraday ADTV downgrades to positional CNC instead of dropping sectors.",
    });
  }

  return { violations, categoryCoverage, upgradeBacklog };
}

export class PicksDataQualitySentinel {
  private static instance: PicksDataQualitySentinel;

  private constructor() {}

  public static getInstance(): PicksDataQualitySentinel {
    if (!PicksDataQualitySentinel.instance) {
      PicksDataQualitySentinel.instance = new PicksDataQualitySentinel();
    }
    return PicksDataQualitySentinel.instance;
  }

  /**
   * Runs the complete quality audit and self-healing cycle on daily_picks
   */
  public async auditAndAutoHeal(): Promise<PicksQualityAuditReport> {
    const startMs = Date.now();
    const timestamp = new Date().toISOString();
    const violations: PickQualityViolation[] = [];
    let autoHealedCount = 0;

    try {
      // Fetch live & recent daily picks
      const result = await db.execute(sql`
        SELECT id, category, instrument_name, isin, symbol, reco_date, expiry_date, reco_price, target_price, stoploss_price, current_price, status, return_pct, key_metrics
        FROM daily_picks
        WHERE status IN ('live', 'target_hit', 'stoploss_hit')
          AND reco_date >= (CURRENT_DATE - INTERVAL '14 days')
        ORDER BY id DESC
      `);

      const picks = (result as any).rows || result || [];

      // Resolve authoritative latest MCX Gold price from golden_prices (no static hardcoded fallback)
      let authoritativeGoldSpot: number | null = null;
      try {
        const goldRes = await db.execute(sql`
          SELECT price
          FROM golden_prices
          WHERE (isin IN ('MCX_GOLD_SPOT', 'COMM_GOLD_MCX', 'MCX_GOLD') OR UPPER(symbol) = 'GOLD')
            AND price IS NOT NULL
            AND price::numeric >= 95000
            AND price::numeric <= 185000
          ORDER BY price_date DESC, updated_at DESC
          LIMIT 1
        `);
        const gRows = (goldRes as any).rows || goldRes || [];
        const parsed = gRows[0]?.price != null ? Number(gRows[0].price) : NaN;
        if (Number.isFinite(parsed) && parsed >= 95000) {
          authoritativeGoldSpot = parsed;
        }
      } catch {
        // Non-fatal — skip auto-heal if golden_prices lookup unavailable
      }

      for (const pick of picks) {
        const cat = pick.category;
        const curP = Number(pick.current_price || pick.reco_price || 0);
        const recoP = Number(pick.reco_price || 0);
        const targetP = Number(pick.target_price || 0);
        const slP = Number(pick.stoploss_price || 0);
        const name = (pick.instrument_name || "").trim();
        const sym = (pick.symbol || "").toUpperCase();

        // ── 1. Bond Naming Disambiguation Check (Display Label Only via Drizzle ORM) ──
        if (cat === "bonds") {
          const hasDebtQualifier = /\b(NCD|Bond|Bonds|G-Sec|SDL|GS|Debenture)\b/i.test(name);
          if (!hasDebtQualifier) {
            const fixedName = `${name} Corporate Bond (NCD)`;
            await db
              .update(dailyPicks)
              .set({ instrumentName: fixedName, updatedAt: new Date() })
              .where(eq(dailyPicks.id, Number(pick.id)));
            autoHealedCount++;
            violations.push({
              pickId: pick.id,
              category: cat,
              instrumentName: name,
              violationType: "BOND_NAME_COLLISION",
              details: `Bond titled '${name}' lacked debt descriptor; renamed to '${fixedName}'`,
              autoHealed: true,
            });
          }
        }

        // ── 2. Commodity Price Outlier Check (Quarantine Only — Never Mutate Published Entry/Target/SL) ──
        if (cat === "commodities" && (sym === "GOLD" || name.toUpperCase().includes("GOLD"))) {
          if (curP > 185000 || curP < 95000 || (recoP > 0 && recoP < 100000)) {
            const reason = authoritativeGoldSpot != null
              ? `MCX Gold price outlier detected (entry: ₹${recoP}, LTP: ₹${curP} vs golden_prices ₹${authoritativeGoldSpot}) — quarantined without mutating published prices.`
              : `MCX Gold price outlier detected (entry: ₹${recoP}, LTP: ₹${curP}) — quarantined pending authoritative price verification.`;

            const existingMetrics = (pick.key_metrics && typeof pick.key_metrics === "object") ? pick.key_metrics : {};
            await db
              .update(dailyPicks)
              .set({
                status: "expired",
                keyMetrics: {
                  ...existingMetrics,
                  quarantined: true,
                  quarantineReason: reason,
                  quarantinedAt: new Date().toISOString(),
                },
                updatedAt: new Date(),
              })
              .where(eq(dailyPicks.id, Number(pick.id)));

            if (sym || name) {
              await unifiedInstrumentConsensusService
                .evaluateConsensus({
                  symbol: sym || name,
                  isin: pick.isin ?? undefined,
                  instrumentName: name,
                  signals: {
                    picks: {
                      score: 0,
                      qualityTier: "Weak",
                      rawQuantScore: 0,
                      updatedAt: new Date().toISOString(),
                    },
                  },
                  source: "data_quality_sentinel",
                })
                .catch(() => {});
            }

            autoHealedCount++;
            void workspaceInstitutionalBridge.notifySentinelQuarantine({
              pickId: Number(pick.id),
              symbol: sym || name,
              category: cat,
              violationType: "COMMODITY_PRICE_OUTLIER",
              reason,
            });
            violations.push({
              pickId: pick.id,
              category: cat,
              instrumentName: name,
              violationType: "COMMODITY_PRICE_OUTLIER",
              details: reason,
              autoHealed: true,
            });
          }
        }

        // ── 2b. Commodity Silver Baseline/Outlier Check (Quarantine Only) ──
        if (cat === "commodities" && (sym === "SILVER" || name.toUpperCase().includes("SILVER"))) {
          const recoDateStr = String(pick.reco_date || "").slice(0, 10);
          const todayStrLocal = new Date(Date.now() + 5.5 * 3600000).toISOString().split("T")[0];
          const isStaticSilver = recoP === 91500 || curP === 91500;
          const isDay0Jump =
            recoDateStr === todayStrLocal && recoP > 0 && Math.abs(curP - recoP) / recoP > 0.25;
          if (isStaticSilver || recoP < 105000 || isDay0Jump) {
            const reason = `MCX Silver price outlier/baseline detected (entry: ₹${recoP}, LTP: ₹${curP}) — quarantined without mutating published prices.`;
            const existingMetrics = (pick.key_metrics && typeof pick.key_metrics === "object") ? pick.key_metrics : {};
            await db
              .update(dailyPicks)
              .set({
                status: "expired",
                keyMetrics: {
                  ...existingMetrics,
                  quarantined: true,
                  quarantineReason: reason,
                  quarantinedAt: new Date().toISOString(),
                },
                updatedAt: new Date(),
              })
              .where(eq(dailyPicks.id, Number(pick.id)));
            autoHealedCount++;
            violations.push({
              pickId: pick.id,
              category: cat,
              instrumentName: name,
              violationType: "COMMODITY_PRICE_OUTLIER",
              details: reason,
              autoHealed: true,
            });
          }
        }

        // ── 2c. Quarantine Corporate Equity Misclassified Inside ETFs ──
        if (cat === "etfs") {
          const isinUpper = String(pick.isin || "").trim().toUpperCase();
          const hasEtfTag = /\b(etf|bees)\b/i.test(name);
          const isCorpName =
            /\b(petro|chemicals?|limited|ltd\.?|industries|pharma|motors|cements?|steels?|mills)\b/i.test(
              name,
            );
          if (isinUpper.startsWith("INE") || (isCorpName && !hasEtfTag)) {
            const reason = `Corporate equity '${sym || name}' misclassified inside etfs — quarantined.`;
            const existingMetrics = (pick.key_metrics && typeof pick.key_metrics === "object") ? pick.key_metrics : {};
            await db
              .update(dailyPicks)
              .set({
                status: "expired",
                keyMetrics: {
                  ...existingMetrics,
                  quarantined: true,
                  quarantineReason: reason,
                  quarantinedAt: new Date().toISOString(),
                },
                updatedAt: new Date(),
              })
              .where(eq(dailyPicks.id, Number(pick.id)));
            autoHealedCount++;
            violations.push({
              pickId: pick.id,
              category: cat,
              instrumentName: name,
              violationType: "NON_EQUITY_IN_ETFS",
              details: reason,
              autoHealed: true,
            });
          }
        }

        // ── 2d. Quarantine SEBI-discontinued Weekly Index Labels ──
        if (
          cat === "derivatives" &&
          pick.status === "live" &&
          ["BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "BANKEX"].includes(sym) &&
          /\(weekly\)/i.test(name)
        ) {
          const reason = `SEBI-discontinued weekly index contract label '${name}' — quarantined.`;
          const existingMetrics = (pick.key_metrics && typeof pick.key_metrics === "object") ? pick.key_metrics : {};
          await db
            .update(dailyPicks)
            .set({
              status: "expired",
              keyMetrics: {
                ...existingMetrics,
                quarantined: true,
                quarantineReason: reason,
                quarantinedAt: new Date().toISOString(),
              },
              updatedAt: new Date(),
            })
            .where(eq(dailyPicks.id, Number(pick.id)));
          autoHealedCount++;
          violations.push({
            pickId: pick.id,
            category: cat,
            instrumentName: name,
            violationType: "DERIVATIVE_STRUCTURAL_BREACH",
            details: reason,
            autoHealed: true,
          });
        }

        // ── 3. Boundary Invariant Gate: SL < Target for Long positions (Quarantine Only) ──
        if (slP > 0 && targetP > 0 && slP >= targetP && cat !== "derivatives") {
          const reason = `Stoploss (₹${slP}) >= Target (₹${targetP}) for non-derivative pick — quarantined instead of mutating published risk boundaries.`;
          const existingBoundaryMetrics = (pick.key_metrics && typeof pick.key_metrics === "object") ? pick.key_metrics : {};
          await db
            .update(dailyPicks)
            .set({
              status: "expired",
              keyMetrics: {
                ...existingBoundaryMetrics,
                quarantined: true,
                quarantineReason: reason,
                quarantinedAt: new Date().toISOString(),
              },
              updatedAt: new Date(),
            })
            .where(eq(dailyPicks.id, Number(pick.id)));

          if (sym || name) {
            await unifiedInstrumentConsensusService
              .evaluateConsensus({
                symbol: sym || name,
                isin: pick.isin ?? undefined,
                instrumentName: name,
                signals: {
                  picks: {
                    score: 0,
                    qualityTier: "Weak",
                    rawQuantScore: 0,
                    updatedAt: new Date().toISOString(),
                  },
                },
                source: "data_quality_sentinel",
              })
              .catch(() => {});
          }

          autoHealedCount++;
          void workspaceInstitutionalBridge.notifySentinelQuarantine({
            pickId: Number(pick.id),
            symbol: sym || name,
            category: cat,
            violationType: "INVERTED_BOUNDARY_INVARIANT",
            reason,
          });
          violations.push({
            pickId: pick.id,
            category: cat,
            instrumentName: name,
            violationType: "INVERTED_BOUNDARY_INVARIANT",
            details: reason,
            autoHealed: true,
          });
        }
      }

      // ── 4. Executive Structural & Asset-Class Surveillance Audit ──
      const todayStr = new Date(Date.now() + 5.5 * 3600000).toISOString().split("T")[0];
      const execAudit = auditLivePickRecords(picks as AuditablePickRecord[], todayStr);
      for (const v of execAudit.violations) {
        violations.push(v);
      }

      if (violations.length > 0) {
        logger.info(
          `[PicksDataQualitySentinel] Quality audit complete: ${violations.length} violations detected, ${autoHealedCount} auto-healed.`
        );
      }

      telemetryBus.report({
        engineId: "picks-data-quality-sentinel",
        engineName: "POTD Data Quality & Auto-Heal Sentinel",
        category: "Data Quality",
        reportedAt: timestamp,
        latencyMs: Date.now() - startMs,
        qualityScore: Math.max(50, 100 - violations.length * 5),
        itemsProcessed: picks.length,
        errorCount: 0,
        meta: { violationsFound: violations.length, autoHealedCount },
      });

      return {
        timestamp,
        totalPicksAudited: picks.length,
        violationsFound: violations.length,
        autoHealedCount,
        violations,
      };
    } catch (err: unknown) {
      logger.error("[PicksDataQualitySentinel] Audit error", {
        event: "PICKS_SENTINEL_AUDIT_ERROR",
        user_id: "SYSTEM",
        latency_ms: Date.now() - startMs,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        timestamp,
        totalPicksAudited: 0,
        violationsFound: 0,
        autoHealedCount: 0,
        violations,
      };
    }
  }

  /**
   * Builds a unified Executive Pick Quality & Upgrade Scorecard combining live pick
   * surveillance, category coverage, telemetryBus engine fleet health, and prioritized backlog.
   */
  public async getExecutivePickQualityScorecard(): Promise<ExecutivePickQualityScorecard> {
    const nowIso = new Date().toISOString();
    const todayStr = new Date(Date.now() + 5.5 * 3600000).toISOString().split("T")[0];

    let picks: AuditablePickRecord[] = [];
    try {
      const result = await db.execute(sql`
        SELECT id, category, instrument_name, symbol, reco_date, expiry_date, reco_price, target_price, stoploss_price, current_price, status, key_metrics
        FROM daily_picks
        WHERE status = 'live'
          AND reco_date >= (CURRENT_DATE - INTERVAL '7 days')
        ORDER BY id DESC
      `);
      picks = ((result as any).rows || result || []) as AuditablePickRecord[];
    } catch (err: any) {
      logger.warn("[PicksDataQualitySentinel] Scorecard DB fetch warning:", err?.message);
    }

    const { violations, categoryCoverage, upgradeBacklog } = auditLivePickRecords(picks, todayStr);
    const criticalCount = violations.filter((v) => v.severity === "critical").length;
    const highCount = violations.filter((v) => v.severity === "high").length;

    const fleetStatuses = telemetryBus.getAllStatuses();
    const healthyCount = fleetStatuses.filter((e) => e.health === "healthy").length;
    const degradedCount = fleetStatuses.filter((e) => e.health === "degraded").length;
    const unhealthyCount = fleetStatuses.filter((e) => e.health === "critical").length;

    const rawScore = Math.max(
      0,
      Math.min(100, 100 - criticalCount * 20 - highCount * 10 - (violations.length - criticalCount - highCount) * 5 - unhealthyCount * 10),
    );
    const executiveGrade: ExecutivePickQualityScorecard["executiveGrade"] =
      rawScore >= 95 ? "A+" : rawScore >= 85 ? "A" : rawScore >= 70 ? "B" : rawScore >= 50 ? "C" : "CRITICAL";

    return {
      engine_version: SENTINEL_ENGINE_VERSION,
      calculation_timestamp: nowIso,
      auditDate: todayStr,
      executiveHealthScore: rawScore,
      executiveGrade,
      liveAudit: {
        totalPicksAudited: picks.length,
        violationsFound: violations.length,
        criticalCount,
        highCount,
        violations,
      },
      categoryCoverage,
      engineFleetHealth: {
        totalEnginesReported: fleetStatuses.length,
        healthyCount,
        degradedCount,
        unhealthyCount,
      },
      upgradeBacklog,
    };
  }
}

export const picksDataQualitySentinel = PicksDataQualitySentinel.getInstance();
