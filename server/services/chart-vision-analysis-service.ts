/**
 * @file server/services/chart-vision-analysis-service.ts
 * @description Multimodal Vision + Deterministic Technical/Fundamental Chart Analysis Service.
 *              Combines exact OHLCV indicator math (RSI-14, MACD, 20/50/200 SMA, Bollinger Bands,
 *              Minervini VCP, Support/Resistance pivots, and 6-Model Fair Value overlay) with
 *              Gemini 2.5 Flash Vision inspection of chart images when provided.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0/v3.0):
 *   - Deterministic indicator backbone: indicator numbers are NEVER guessed by an LLM
 *   - Decision Support System only: structured risk/reward scenarios, zero trade execution
 *   - Full FASP-AI envelope, SEBI volatility disclosure, and AI_ADVICE_GENERATED audit log
 */

import { GoogleGenAI } from "@google/genai";
import { desc, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { screenerPriceHistory } from "@shared/schema";
import { calculateVcpPattern } from "./quant/advanced-quant-factors";
import { financialHealthService } from "./financial-health-service";
import { SEBI_AI_DISCLAIMER } from "../utils/fasp-ai-response";
import { telemetryBus } from "./engine-telemetry-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";

export const CHART_VISION_ENGINE_VERSION = "chart-vision@1.0.0";

export interface OhlcvBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ChartVisionInput {
  symbol: string;
  timeframe?: "1D" | "1W" | "1M" | "3M" | "1Y";
  chartImageBase64?: string;
  chartImageMimeType?: "image/png" | "image/jpeg" | "image/webp";
  ohlcv?: OhlcvBar[];
  userId?: string;
  userSegment?: "retail" | "hni" | "institutional";
}

export interface DeterministicChartIndicators {
  latestClose: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  bollingerUpper: number | null;
  bollingerLower: number | null;
  supportZone: [number, number];
  resistanceZone: [number, number];
  vcpStage: string;
  vcpScore: number;
  isVcpSetup: boolean;
}

export interface ChartVisionAnalysisResult {
  symbol: string;
  timeframe: string;
  visionImageInspected: boolean;
  setupBias: "BULLISH_CONFLUENCE" | "BEARISH_PRESSURE" | "RANGE_CONSOLIDATION";
  detectedPatterns: string[];
  summaryNarrative: string;
  indicators: DeterministicChartIndicators;
  fundamentalOverlay: {
    financialHealth1To5: number | null;
    compositeFairValue: number | null;
    fairValueUpsidePct: number | null;
    valuationLabel: string;
  };
  scenarioLevels: {
    referenceSpot: number;
    supportBand: [number, number];
    resistanceBand: [number, number];
    invalidationLevel: number;
    upsideObjectiveZone: number;
    impliedRiskRewardRatio: number;
  };
  faspAdvisory: {
    recommendation: "SUITABLE_FOR_TECHNICAL_REVIEW" | "DOWNGRADED_HUMAN_ADVISOR_REQUIRED";
    confidence_score: number;
    factors_considered: string[];
    risk_profile: string;
    investment_horizon: string;
    user_segment: string;
    model_version: string;
    engine_version: string;
    calculation_timestamp: string;
    disclaimer: string;
  };
}

function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  return Number((slice.reduce((a, b) => a + b, 0) / period).toFixed(2));
}

function emaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  const recent = closes.slice(-15);
  for (let i = 1; i < recent.length; i++) {
    const diff = recent[i] - recent[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 95;
  const rs = gains / 14 / (losses / 14);
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

/**
 * Pure deterministic computation of technical indicators & support/resistance zones from OHLCV bars.
 *
 * Purpose: Guarantee 100% reproducible indicator math prior to optional multimodal Vision interpretation.
 * Inputs: symbol, chronological OhlcvBar[].
 * Outputs: DeterministicChartIndicators.
 * Edge cases: Handles short bar arrays (< 20 bars) without NaN or division-by-zero errors.
 */
export function computeDeterministicChartIndicators(
  symbol: string,
  bars: OhlcvBar[],
): DeterministicChartIndicators {
  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const volumes = bars.map((b) => b.volume ?? 0);
  const latestClose = closes[closes.length - 1] ?? 100;

  const sma20Val = sma(closes, 20);
  const sma50Val = sma(closes, 50);
  const sma200Val = sma(closes, 200);
  const rsi14 = computeRsi14(closes);

  let macdLine: number | null = null;
  let macdSignal: number | null = null;
  let macdHistogram: number | null = null;
  if (closes.length >= 26) {
    const ema12 = emaSeries(closes, 12);
    const ema26 = emaSeries(closes, 26);
    const macdArr = closes.map((_, i) => ema12[i] - ema26[i]);
    const sigArr = emaSeries(macdArr, 9);
    macdLine = Number(macdArr[macdArr.length - 1].toFixed(2));
    macdSignal = Number(sigArr[sigArr.length - 1].toFixed(2));
    macdHistogram = Number((macdLine - macdSignal).toFixed(2));
  }

  let bollingerUpper: number | null = null;
  let bollingerLower: number | null = null;
  if (closes.length >= 20 && sma20Val !== null) {
    const slice = closes.slice(-20);
    const variance = slice.reduce((acc, v) => acc + Math.pow(v - sma20Val, 2), 0) / 20;
    const sd = Math.sqrt(variance);
    bollingerUpper = Number((sma20Val + 2 * sd).toFixed(2));
    bollingerLower = Number((sma20Val - 2 * sd).toFixed(2));
  }

  const lookbackLows = lows.slice(-30);
  const lookbackHighs = highs.slice(-30);
  const recentLow = lookbackLows.length > 0 ? Math.min(...lookbackLows) : latestClose * 0.94;
  const recentHigh = lookbackHighs.length > 0 ? Math.max(...lookbackHighs) : latestClose * 1.08;

  const vcp = calculateVcpPattern({
    symbol,
    highs,
    lows,
    closes,
    volumes,
    weekHigh52: highs.length > 0 ? Math.max(...highs) : null,
  });

  return {
    latestClose: Number(latestClose.toFixed(2)),
    sma20: sma20Val,
    sma50: sma50Val,
    sma200: sma200Val,
    rsi14,
    macdLine,
    macdSignal,
    macdHistogram,
    bollingerUpper,
    bollingerLower,
    supportZone: [Number((recentLow * 0.995).toFixed(2)), Number((recentLow * 1.015).toFixed(2))],
    resistanceZone: [Number((recentHigh * 0.985).toFixed(2)), Number((recentHigh * 1.005).toFixed(2))],
    vcpStage: vcp.stage,
    vcpScore: vcp.vcpScore,
    isVcpSetup: vcp.isVcpSetup,
  };
}

export class ChartVisionAnalysisService {
  private aiClient: GoogleGenAI | null = null;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      this.aiClient = new GoogleGenAI({ apiKey });
    }
  }

  /**
   * Analyzes a financial chart combining deterministic OHLCV indicators, 5-Pillar Financial Health
   * & Fair Value overlays, and optional Gemini 2.5 Flash multimodal Vision inspection.
   *
   * Purpose: Deliver WarrenAI-grade "Analyze Chart" visual & quantitative confluence in seconds.
   * Inputs: ChartVisionInput.
   * Outputs: ChartVisionAnalysisResult wrapped with FASP-AI guardrails.
   * Edge cases: Loads OHLCV automatically from screener_price_history when caller omits bars.
   */
  async analyzeChart(input: ChartVisionInput): Promise<ChartVisionAnalysisResult> {
    const t0 = Date.now();
    const timestamp = new Date().toISOString();
    const cleaned = input.symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
    const symbol = resolveCanonicalEquityIdentity({ symbol: cleaned })?.symbol ?? cleaned;
    const timeframe = input.timeframe ?? "3M";
    const userId = input.userId ?? "system";
    const userSegment = input.userSegment ?? "retail";

    let bars: OhlcvBar[] = input.ohlcv ?? [];
    if (bars.length === 0) {
      bars = await this.loadRecentBarsFromDb(symbol);
    }

    const health = await financialHealthService
      .evaluateStock(symbol, { persist: false, userId })
      .catch(() => null);

    // If DB has no historical candles yet, anchor single synthetic bar to current known price
    if (bars.length === 0) {
      const anchor = health?.fairValue.currentPrice ?? 100;
      bars = [{ date: timestamp.split("T")[0], open: anchor, high: anchor * 1.01, low: anchor * 0.99, close: anchor }];
    }

    const indicators = computeDeterministicChartIndicators(symbol, bars);

    // Rule-based deterministic pattern & bias baseline
    const detectedPatterns: string[] = [];
    if (indicators.isVcpSetup) detectedPatterns.push(`Volatility Contraction (${indicators.vcpStage})`);
    if (indicators.sma50 && indicators.sma200) {
      if (indicators.sma50 > indicators.sma200) detectedPatterns.push("50/200 SMA Golden Trend Alignment");
      else detectedPatterns.push("Below 50/200 SMA Long-Term Trend");
    }
    if (indicators.rsi14 !== null) {
      if (indicators.rsi14 > 72) detectedPatterns.push("RSI Overbought Momentum (>72)");
      else if (indicators.rsi14 < 34) detectedPatterns.push("RSI Oversold Mean-Reversion Zone (<34)");
      else if (indicators.rsi14 >= 52 && indicators.rsi14 <= 68) detectedPatterns.push("Bullish RSI Sweet-Spot (52–68)");
    }
    if (indicators.macdHistogram !== null) {
      detectedPatterns.push(
        indicators.macdHistogram >= 0 ? "Positive MACD Histogram Expansion" : "Negative MACD Momentum Divergence",
      );
    }

    let setupBias: ChartVisionAnalysisResult["setupBias"] = "RANGE_CONSOLIDATION";
    const bullishPoints =
      (indicators.sma50 && indicators.latestClose > indicators.sma50 ? 1 : 0) +
      (indicators.macdHistogram !== null && indicators.macdHistogram > 0 ? 1 : 0) +
      (indicators.rsi14 !== null && indicators.rsi14 >= 50 && indicators.rsi14 <= 72 ? 1 : 0);
    const bearishPoints =
      (indicators.sma50 && indicators.latestClose < indicators.sma50 ? 1 : 0) +
      (indicators.macdHistogram !== null && indicators.macdHistogram < 0 ? 1 : 0) +
      (indicators.rsi14 !== null && indicators.rsi14 < 44 ? 1 : 0);

    if (bullishPoints >= 2) setupBias = "BULLISH_CONFLUENCE";
    else if (bearishPoints >= 2) setupBias = "BEARISH_PRESSURE";

    const spot = indicators.latestClose;
    const invalidationLevel = Number((indicators.supportZone[0] * 0.985).toFixed(2));
    const upsideObjectiveZone = Number(
      Math.max(
        indicators.resistanceZone[1],
        health?.fairValue.compositeFairValue && health.fairValue.compositeFairValue > spot
          ? Math.min(spot * 1.18, health.fairValue.compositeFairValue)
          : spot * 1.09,
      ).toFixed(2),
    );
    const riskPerShare = Math.max(0.5, spot - invalidationLevel);
    const rewardPerShare = Math.max(0.5, upsideObjectiveZone - spot);
    const impliedRiskRewardRatio = Number((rewardPerShare / riskPerShare).toFixed(2));

    let visionImageInspected = false;
    let summaryNarrative = `Deterministic technical & fundamental scan on ${symbol} (${timeframe}): Spot ₹${spot}, Support ₹${indicators.supportZone[0]}–₹${indicators.supportZone[1]}, Resistance ₹${indicators.resistanceZone[0]}–₹${indicators.resistanceZone[1]}${indicators.rsi14 !== null ? `, RSI(14) ${indicators.rsi14}` : ""}.`;

    // Multimodal Gemini Vision enhancement when chart screenshot/canvas base64 is supplied
    const cleanBase64 = input.chartImageBase64
      ? input.chartImageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, "").trim()
      : "";

    if (this.aiClient && cleanBase64.length > 64) {
      try {
        const mimeType = input.chartImageMimeType ?? "image/png";
        const response = await this.aiClient.models.generateContent({
          model: "gemini-2.5-flash",
          config: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
          contents: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text: `You are FintekPro's Senior Technical & Fundamental Chart Analyst (FASP-AI v3.0).
Inspect the attached chart image alongside the EXACT deterministic indicators for ${symbol}:
${JSON.stringify({ indicators, fairValue: health?.fairValue ?? null })}

Rules:
- NEVER contradict the deterministic indicator numbers above.
- NEVER guarantee profits or instruct autonomous trade execution.
- Return JSON with keys:
  - visualPatterns: string[] (up to 3 visual candle/chart structures observed, e.g. "Ascending Triangle", "Cup & Handle Base", "EMA Pullback")
  - narrative: string (3-4 sentences synthesizing visual chart structure + RSI/MACD + Fair Value confluence)`,
            },
          ],
        });

        if (response.text) {
          const parsed = JSON.parse(response.text) as {
            visualPatterns?: string[];
            narrative?: string;
          };
          visionImageInspected = true;
          if (Array.isArray(parsed.visualPatterns)) {
            for (const vp of parsed.visualPatterns.slice(0, 3)) {
              if (vp && !detectedPatterns.includes(vp)) detectedPatterns.unshift(vp);
            }
          }
          if (parsed.narrative) {
            summaryNarrative = parsed.narrative;
          }
        }
      } catch (err: unknown) {
        logger.warn("[ChartVision] Multimodal image pass failed, preserving deterministic chart setup", {
          event: "CHART_VISION_FALLBACK",
          user_id: userId,
          symbol,
          error: err instanceof Error ? err.message : String(err),
          latency_ms: Date.now() - t0,
          status: "degraded",
        });
      }
    }

    const confidenceScore = Math.min(
      91,
      (bars.length >= 50 ? 72 : 55) + (visionImageInspected ? 10 : 0) + (health ? 6 : 0),
    );

    const result: ChartVisionAnalysisResult = {
      symbol,
      timeframe,
      visionImageInspected,
      setupBias,
      detectedPatterns,
      summaryNarrative,
      indicators,
      fundamentalOverlay: {
        financialHealth1To5: health?.overallScore1To5 ?? null,
        compositeFairValue: health?.fairValue.compositeFairValue ?? null,
        fairValueUpsidePct: health?.fairValue.upsidePct ?? null,
        valuationLabel: health?.fairValue.valuationLabel ?? "INSUFFICIENT_DATA",
      },
      scenarioLevels: {
        referenceSpot: spot,
        supportBand: indicators.supportZone,
        resistanceBand: indicators.resistanceZone,
        invalidationLevel,
        upsideObjectiveZone,
        impliedRiskRewardRatio,
      },
      faspAdvisory: {
        recommendation:
          confidenceScore >= 60
            ? "SUITABLE_FOR_TECHNICAL_REVIEW"
            : "DOWNGRADED_HUMAN_ADVISOR_REQUIRED",
        confidence_score: confidenceScore,
        factors_considered: [
          "ohlcv_sma_rsi_macd_bollinger",
          "minervini_vcp_compression",
          "5_pillar_financial_health_overlay",
          ...(visionImageInspected ? ["gemini_multimodal_chart_vision"] : []),
        ],
        risk_profile: "aggressive",
        investment_horizon: timeframe,
        user_segment: userSegment,
        model_version: visionImageInspected ? "FASP-AI-v3.0/gemini-2.5-flash-vision" : "FASP-AI-v3.0/deterministic-ta",
        engine_version: CHART_VISION_ENGINE_VERSION,
        calculation_timestamp: timestamp,
        disclaimer: `${SEBI_AI_DISCLAIMER} Technical pattern setups carry high market volatility risk.`,
      },
    };

    telemetryBus.report({
      engineId: "chart-vision-engine",
      engineName: "Multimodal Chart Vision & Technical Setup Engine",
      category: "AI Orchestration",
      reportedAt: timestamp,
      latencyMs: Date.now() - t0,
      qualityScore: confidenceScore,
      itemsProcessed: bars.length,
      errorCount: 0,
      meta: { symbol, setupBias, visionImageInspected },
    });

    logger.info("[ChartVision] Completed chart analysis", {
      event: "AI_ADVICE_GENERATED",
      user_id: userId,
      input_context: { symbol, timeframe, bars_count: bars.length, vision_used: visionImageInspected },
      output_summary: { bias: setupBias, patterns: detectedPatterns.length, confidence: confidenceScore },
      model_version: result.faspAdvisory.model_version,
      timestamp,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return result;
  }

  private async loadRecentBarsFromDb(symbol: string): Promise<OhlcvBar[]> {
    try {
      const rows = await db
        .select()
        .from(screenerPriceHistory)
        .where(eq(screenerPriceHistory.symbol, symbol))
        .orderBy(desc(screenerPriceHistory.date))
        .limit(220);

      return rows
        .reverse()
        .map((r) => ({
          date: String(r.date),
          open: Number(r.open ?? r.close ?? 0),
          high: Number(r.high ?? r.close ?? 0),
          low: Number(r.low ?? r.close ?? 0),
          close: Number(r.close ?? 0),
          volume: Number(r.volume ?? 0),
        }))
        .filter((b) => b.close > 0);
    } catch {
      return [];
    }
  }
}

export const chartVisionAnalysisService = new ChartVisionAnalysisService();
