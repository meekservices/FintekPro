/**
 * @file server/services/research-copilot-service.ts
 * @description FintekPro Unified Research Copilot Service (FASP-AI v3.0).
 *              Unifies global portfolio chat, single-instrument copilot, peer comparison,
 *              NL-to-Screener execution, Earnings Concall synthesis, and Bharat AlphaBaskets
 *              into a single omniscient research engine with Fast vs. Senior Analyst modes.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0/v3.0):
 *   - Strict Decision Support System: NEVER executes trades autonomously or guarantees returns
 *   - Every output exposes recommendation, confidence_score, factors_considered, risk_profile,
 *     investment_horizon, user_segment, model_version, timestamp, and SEBI disclaimers
 *   - Downgrades recommendation and suggests human RIA/CA when confidence < segment threshold
 *   - Emits structured AI_ADVICE_GENERATED audit telemetry
 */

import { GoogleGenAI } from "@google/genai";
import { logger } from "../logger";
import { financialHealthService } from "./financial-health-service";
import { executeNaturalLanguageScreen, type NlScreenerExecutionResult } from "./screener/nl-screener-compiler";
import { concallFilingAiService, type ConcallFilingSynthesis } from "./concall-filing-ai-service";
import { alphaStrategyBasketsService } from "./alpha-strategy-baskets-service";
import { functionRegistry } from "../chat-function-registry";
import { SEBI_AI_DISCLAIMER } from "../utils/fasp-ai-response";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import type { User } from "@shared/schema";

export const RESEARCH_COPILOT_ENGINE_VERSION = "research-copilot@1.0.0";

export type AnalystMode = "fast" | "senior_analyst";

export interface CopilotQueryInput {
  prompt: string;
  mode?: AnalystMode;
  symbolContext?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  user?: Partial<User> & { id: string };
  userSegment?: "retail" | "hni" | "institutional";
  riskProfile?: "conservative" | "moderate" | "aggressive";
  investmentHorizon?: string;
}

export interface CopilotWidgetCard {
  type: "peer_comparison" | "nl_screener" | "financial_health" | "concall_brief" | "alpha_baskets";
  title: string;
  payload: unknown;
}

export interface CopilotResponse {
  reply: string;
  mode: AnalystMode;
  toolsInvoked: string[];
  widgets: CopilotWidgetCard[];
  suggestedFollowUps: string[];
  faspAdvisory: {
    recommendation:
      | "SUITABLE_FOR_RESEARCH"
      | "REVIEW_WITH_ADVISOR"
      | "DOWNGRADED_HUMAN_ADVISOR_REQUIRED";
    confidence_score: number;
    confidence_threshold: number;
    human_advisor_suggested: boolean;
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

const SEGMENT_THRESHOLDS: Record<"retail" | "hni" | "institutional", number> = {
  retail: 60,
  hni: 72,
  institutional: 80,
};

const STOPWORD_TICKERS = new Set([
  "AND", "FOR", "THE", "WITH", "FROM", "THAT", "THIS", "SHOW", "FIND", "TOP",
  "BEST", "HIGH", "LOW", "ROE", "ROCE", "PE", "PB", "DCF", "RSI", "MACD", "EMA",
  "NSE", "BSE", "INR", "SIP", "ETF", "IPO", "NRI", "HNI", "TAX", "CAP", "MID",
  "SMALL", "LARGE", "FREE", "DEBT", "THAN", "OVER", "UNDER", "BELOW", "ABOVE",
  "WHAT", "WHY", "HOW", "ARE", "ALL", "COMPARE", "VERSUS", "STOCK", "STOCKS",
]);

/**
 * Extracts explicit uppercase ticker mentions (e.g. "TCS", "HDFCBANK", "RELIANCE") from a prompt.
 *
 * Purpose: Deterministically pre-fetch live fundamentals, health scores, or peer tables before LLM synthesis.
 * Inputs: prompt string, optional symbolContext.
 * Outputs: Array of up to 5 uppercase ticker candidates.
 * Edge cases: Filters common English & financial acronym stopwords so "ROE" or "PE" are never mistaken for tickers.
 */
export function extractCandidateTickers(prompt: string, symbolContext?: string): string[] {
  const found: string[] = [];
  if (symbolContext) {
    const cleanedCtx = symbolContext.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
    const canonicalCtx = resolveCanonicalEquityIdentity({ symbol: cleanedCtx })?.symbol ?? cleanedCtx;
    found.push(canonicalCtx);
  }
  const matches = prompt.match(/\b[A-Z][A-Z0-9&]{1,14}\b/g) ?? [];
  for (const m of matches) {
    const rawUpper = m.toUpperCase();
    if (STOPWORD_TICKERS.has(rawUpper)) continue;
    const clean = resolveCanonicalEquityIdentity({ symbol: rawUpper })?.symbol ?? rawUpper;
    if (!found.includes(clean)) {
      found.push(clean);
    }
    if (found.length >= 5) break;
  }
  return found;
}

export class ResearchCopilotService {
  private aiClient: GoogleGenAI | null = null;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      this.aiClient = new GoogleGenAI({ apiKey });
    }
  }

  /**
   * Executes a multi-tool financial research query in Fast or Senior Analyst mode.
   *
   * Purpose: Provide WarrenAI-grade synthesis across screening, concalls, fair value, peers, and AlphaBaskets.
   * Inputs: CopilotQueryInput.
   * Outputs: CopilotResponse with grounded markdown reply, rich inline widgets, and FASP-AI envelope.
   * Edge cases: Works deterministically even when GEMINI_API_KEY is absent or rate-limited.
   */
  async query(input: CopilotQueryInput): Promise<CopilotResponse> {
    const t0 = Date.now();
    const timestamp = new Date().toISOString();
    const mode: AnalystMode = input.mode ?? "fast";
    const userSegment = input.userSegment ?? "retail";
    const riskProfile = input.riskProfile ?? "moderate";
    const investmentHorizon = input.investmentHorizon ?? "3-5 years";
    const userId = input.user?.id ?? "anonymous";
    const macroCtx = centralMacroContextBus.getSynchronousSnapshot();

    // Global AI Advisory Kill-Switch check (FAIL Orchestrator)
    const { failOrchestrator } = await import("./fail-orchestrator");
    const sysState = await failOrchestrator.getSystemState().catch(() => null);
    if (sysState?.statusOverride === "KILL_SWITCH_ENGAGED") {
      return {
        reply: `FintekPro Global AI Advisory Kill-Switch is currently ENGAGED (${sysState.lastTriggerReason ?? "compliance hold"}). Automated research synthesis is paused; please consult your SEBI-registered Investment Advisor directly.`,
        mode,
        toolsInvoked: [],
        widgets: [],
        suggestedFollowUps: [],
        faspAdvisory: {
          recommendation: "DOWNGRADED_HUMAN_ADVISOR_REQUIRED",
          confidence_score: 0,
          confidence_threshold: SEGMENT_THRESHOLDS[userSegment],
          human_advisor_suggested: true,
          factors_considered: ["fail_orchestrator_kill_switch_engaged"],
          risk_profile: riskProfile,
          investment_horizon: investmentHorizon,
          user_segment: userSegment,
          model_version: "FASP-AI-v3.0/kill-switch",
          engine_version: RESEARCH_COPILOT_ENGINE_VERSION,
          calculation_timestamp: timestamp,
          disclaimer: SEBI_AI_DISCLAIMER,
        },
      };
    }

    // Sanitize inbound user prompt for PII & prompt-injection (DPDP Act 2023 + FASP-AI)
    const sanitizedPrompt = String(faspAiGuardrailService.sanitizeInbound(input.prompt).sanitized);
    const lower = sanitizedPrompt.toLowerCase();
    const tickers = extractCandidateTickers(sanitizedPrompt, input.symbolContext);
    const toolsInvoked: string[] = [];
    const widgets: CopilotWidgetCard[] = [];
    const groundedContext: Record<string, unknown> = {
      macroContext: {
        macroRegime: macroCtx.macroRegime,
        rbiRepoRate: macroCtx.rbiRepoRate,
        india10YYield: macroCtx.india10YYield,
        fiiFavoredSectors: macroCtx.fiiFavoredSectors,
      },
    };

    // 1. Deterministic Intent Routing -> Tool Grounding
    const isScreenIntent =
      /\b(screen|find stocks|show me .*stocks|filter stocks|which stocks|mid[\s-]?cap|small[\s-]?cap|debt[\s-]?free|undervalued stocks)\b/i.test(
        lower,
      );
    const isConcallIntent =
      /\b(concall|earnings call|transcript|guidance|management commentary|announcement|annual report|filing)\b/i.test(
        lower,
      );
    const isAlphaBasketIntent =
      /\b(alpha\s*basket|bharat|monthly strategy|monthly rebalance|outperformers|bargains|compounders|infra titans)\b/i.test(
        lower,
      );
    const isCompareIntent =
      tickers.length >= 2 && /\b(compare|vs\.?|versus|better|peer|between)\b/i.test(lower);

    if (isScreenIntent) {
      toolsInvoked.push("runNaturalLanguageStockScreen");
      const screenRes: NlScreenerExecutionResult = await executeNaturalLanguageScreen(input.prompt, {
        limit: 12,
        userId,
      });
      groundedContext.screenResult = screenRes;
      widgets.push({
        type: "nl_screener",
        title: `Screened Equities (${screenRes.spec.compiledDsl})`,
        payload: screenRes,
      });
    }

    if (isCompareIntent) {
      toolsInvoked.push("comparePeerStocks");
      const stubUser = (input.user ?? { id: userId }) as User;
      const peerRes = await functionRegistry
        .executeFunction("comparePeerStocks", { symbols: tickers.join(",") }, stubUser)
        .catch(() => ({ peers: [] }));
      groundedContext.peerComparison = peerRes;
      widgets.push({
        type: "peer_comparison",
        title: `Peer Comparison: ${tickers.join(" vs ")}`,
        payload: peerRes,
      });
    } else if (tickers.length >= 1) {
      toolsInvoked.push("getStockFinancialHealthAndFairValue");
      const health = await financialHealthService.evaluateStock(tickers[0], {
        persist: true,
        source: "api",
        userId,
      });
      if (health) {
        groundedContext.financialHealth = health;
        widgets.push({
          type: "financial_health",
          title: `${health.symbol} — 5-Pillar Financial Health (${health.overallScore1To5.toFixed(1)}/5) & Fair Value`,
          payload: health,
        });
      }
    }

    if (isConcallIntent && tickers.length >= 1) {
      toolsInvoked.push("summarizeEarningsConcallAndFilings");
      const concall: ConcallFilingSynthesis = await concallFilingAiService.synthesizeCompanyFilings(
        tickers[0],
        { userId, userSegment },
      );
      groundedContext.concallSynthesis = concall;
      widgets.push({
        type: "concall_brief",
        title: `${tickers[0]} — Earnings Concall & Exchange Filings Synthesis`,
        payload: concall,
      });
    }

    if (isAlphaBasketIntent) {
      toolsInvoked.push("getBharatAlphaBaskets");
      const baskets = await alphaStrategyBasketsService.listStrategies({ userId });
      groundedContext.alphaBaskets = baskets;
      widgets.push({
        type: "alpha_baskets",
        title: "FintekPro Bharat AlphaBaskets (Monthly Equal-Weight Strategies)",
        payload: baskets.items,
      });
    }

    // 2. LLM Synthesis (Fast: gemini-2.5-flash | Senior Analyst: gemini-2.5-pro with deep reasoning)
    const targetModel = mode === "senior_analyst" ? "gemini-2.5-pro" : "gemini-2.5-flash";
    let reply = "";
    let confidenceScore = toolsInvoked.length > 0 ? 82 : 68;

    if (this.aiClient) {
      try {
        const personaInstruction =
          mode === "senior_analyst"
            ? "Operate in SENIOR ANALYST MODE: perform multi-layered institutional reasoning across valuation margin-of-safety, cash-flow conversion quality, sector cyclicality, bull vs bear scenarios, and STCG/LTCG tax efficiency."
            : "Operate in FAST ANALYST MODE: deliver a crisp, high-signal, metric-backed institutional summary.";

        const response = await this.aiClient.models.generateContent({
          model: targetModel,
          config: {
            temperature: 0.15,
          },
          contents: `You are FintekPro Research Copilot (FASP-AI v3.0), a SEBI-compliant Decision Support System for Indian wealth advisors and investors.
${personaInstruction}

STRICT FASP-AI RULES:
1. NEVER promise deterministic returns or use words like "guaranteed profit".
2. NEVER claim to execute trades autonomously; state that execution requires investor/RIA confirmation.
3. Anchor every claim strictly in the GROUNDED TOOL DATA below when present.
4. Explicitly note suitability for Risk Profile="${riskProfile}", Horizon="${investmentHorizon}", Segment="${userSegment}".

GROUNDED TOOL DATA:
${JSON.stringify(groundedContext).slice(0, 18000)}

USER QUERY:
${input.prompt}`,
        });

        if (response.text) {
          reply = response.text.trim();
          if (mode === "senior_analyst") confidenceScore = Math.min(93, confidenceScore + 6);
        }
      } catch (err: unknown) {
        logger.warn("[ResearchCopilot] LLM call failed, falling back to deterministic synthesis", {
          event: "COPILOT_LLM_FALLBACK",
          user_id: userId,
          mode,
          error: err instanceof Error ? err.message : String(err),
          latency_ms: Date.now() - t0,
          status: "degraded",
        });
      }
    }

    if (!reply) {
      reply = this.buildDeterministicSynthesis(input.prompt, mode, groundedContext);
      if (toolsInvoked.length === 0) confidenceScore = 54;
    }

    const threshold = SEGMENT_THRESHOLDS[userSegment];
    const meetsThreshold = confidenceScore >= threshold;
    if (!meetsThreshold) {
      reply +=
        "\n\n*Advisory Note: Signal confidence is below the segment threshold for automated synthesis. We recommend reviewing this analysis with a SEBI-registered Investment Advisor (RIA) or Chartered Accountant.*";
    }

    const factorsConsidered = [
      ...(toolsInvoked.length > 0 ? toolsInvoked : ["general_market_framework"]),
      `analyst_mode:${mode}`,
      `risk_profile:${riskProfile}`,
      `horizon:${investmentHorizon}`,
    ];

    // Outbound FASP-AI deterministic-profit-promise scrubber
    const outboundAudit = faspAiGuardrailService.auditOutbound(reply, {
      userId,
      riskProfile,
      investmentHorizon,
      confidenceScore,
      factorsConsidered: toolsInvoked,
      modelVersion: `FASP-AI-v3.0/${targetModel}`,
      inputContext: sanitizedPrompt.slice(0, 200),
    });
    reply = outboundAudit.scrubbedText;

    telemetryBus.report({
      engineId: "research-copilot-engine",
      engineName: "Unified FASP-AI Research Copilot Engine",
      category: "AI Orchestration",
      reportedAt: timestamp,
      latencyMs: Date.now() - t0,
      qualityScore: confidenceScore,
      itemsProcessed: toolsInvoked.length + 1,
      errorCount: 0,
      meta: { mode, toolsInvoked, macroRegime: macroCtx.macroRegime },
    });

    const result: CopilotResponse = {
      reply,
      mode,
      toolsInvoked,
      widgets,
      suggestedFollowUps: this.buildFollowUpPrompts(tickers, isScreenIntent, isAlphaBasketIntent),
      faspAdvisory: {
        recommendation: meetsThreshold
          ? mode === "senior_analyst"
            ? "REVIEW_WITH_ADVISOR"
            : "SUITABLE_FOR_RESEARCH"
          : "DOWNGRADED_HUMAN_ADVISOR_REQUIRED",
        confidence_score: confidenceScore,
        confidence_threshold: threshold,
        human_advisor_suggested: !meetsThreshold,
        factors_considered: factorsConsidered,
        risk_profile: riskProfile,
        investment_horizon: investmentHorizon,
        user_segment: userSegment,
        model_version: `FASP-AI-v3.0/${targetModel}`,
        engine_version: RESEARCH_COPILOT_ENGINE_VERSION,
        calculation_timestamp: timestamp,
        disclaimer: SEBI_AI_DISCLAIMER,
      },
    };

    logger.info("[ResearchCopilot] Generated copilot research response", {
      event: "AI_ADVICE_GENERATED",
      user_id: userId,
      input_context: {
        mode,
        tickers,
        tools_invoked: toolsInvoked,
        user_segment: userSegment,
      },
      output_summary: {
        widgets_count: widgets.length,
        confidence_score: confidenceScore,
        recommendation: result.faspAdvisory.recommendation,
      },
      model_version: result.faspAdvisory.model_version,
      timestamp,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return result;
  }

  private buildDeterministicSynthesis(
    prompt: string,
    mode: AnalystMode,
    ctx: Record<string, unknown>,
  ): string {
    const lines: string[] = [
      `### FintekPro ${mode === "senior_analyst" ? "Senior Analyst" : "Fast"} Research Brief`,
    ];

    if (ctx.financialHealth) {
      const h = ctx.financialHealth as {
        symbol: string;
        overallScore1To5: number;
        healthLabel: string;
        fairValue: { compositeFairValue: number | null; upsidePct: number | null; valuationLabel: string };
      };
      lines.push(
        `- **${h.symbol} Financial Health:** **${h.overallScore1To5.toFixed(1)} / 5.0 (${h.healthLabel})** across Relative Value, Momentum, Cash Flow, Profitability, and Growth.`,
      );
      if (h.fairValue.compositeFairValue !== null) {
        lines.push(
          `- **6-Model Intrinsic Fair Value:** **₹${h.fairValue.compositeFairValue.toLocaleString("en-IN")}** (${h.fairValue.upsidePct !== null && h.fairValue.upsidePct >= 0 ? "+" : ""}${h.fairValue.upsidePct ?? 0}% · ${h.fairValue.valuationLabel}).`,
        );
      }
    }

    if (ctx.screenResult) {
      const sr = ctx.screenResult as NlScreenerExecutionResult;
      lines.push(
        `- **Compiled Screener DSL:** \`${sr.spec.compiledDsl}\` — matched **${sr.total}** NSE/BSE stocks (showing top ${sr.stocks.length} in the interactive table below).`,
      );
    }

    if (ctx.concallSynthesis) {
      const cc = ctx.concallSynthesis as ConcallFilingSynthesis;
      lines.push(`- **Earnings & Filings (${cc.symbol}):** Tone **${cc.managementTone}** — ${cc.executiveSummary}`);
    }

    if (ctx.alphaBaskets) {
      lines.push(
        `- **Bharat AlphaBaskets:** Loaded **6 monthly-rebalanced equal-weight strategies** with audited TWRR and Added/Removed rationale ledgers.`,
      );
    }

    if (lines.length === 1) {
      lines.push(
        `Processed research query: *"${prompt}"*. Try referencing NSE tickers (e.g., \`TCS\`, \`HDFCBANK\`), asking for a natural-language stock screen, or inspecting a Bharat AlphaBasket strategy.`,
      );
    }

    return lines.join("\n\n");
  }

  private buildFollowUpPrompts(
    tickers: string[],
    wasScreen: boolean,
    wasBasket: boolean,
  ): string[] {
    if (tickers.length >= 1) {
      const sym = tickers[0];
      return [
        `Summarize ${sym} latest earnings concall & guidance risks`,
        `Check ${sym} 5-Pillar Financial Health & 6-Model Fair Value`,
        `Compare ${sym} against its top 2 sector peers`,
      ];
    }
    if (wasScreen) {
      return [
        "Filter these further to ROE > 20% and Debt to equity < 0.3",
        "Which Bharat AlphaBasket holds high-conviction mid-cap movers?",
      ];
    }
    if (wasBasket) {
      return [
        "Show Added and Removed stocks in Bharat Bargains this month",
        "Screen debt-free mid-cap infra stocks with ROCE > 18%",
      ];
    }
    return [
      "Find debt-free mid-cap IT or defence stocks with ROE > 18% and P/E below 30",
      "Show FintekPro Bharat AlphaBaskets monthly strategies",
      "Compare TCS vs INFY vs HCLTECH on Fair Value and Financial Health",
    ];
  }
}

export const researchCopilotService = new ResearchCopilotService();
