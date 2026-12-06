/**
 * @file server/services/concall-filing-ai-service.ts
 * @description Earnings Call (Concall), Corporate Announcement, and Annual Report AI Synthesis Service.
 *              Bridges FintekPro's licensed IndianAPI corporate filing endpoints with Gemini 2.5 Flash
 *              structured extraction + deterministic fallback when upstream LLM is unavailable.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0/v3.0):
 *   - Decision Support System only — zero autonomous execution or return guarantees
 *   - Retries transient upstream failures with exponential backoff
 *   - Full FASP-AI advisory envelope & structured AI_ADVICE_GENERATED audit logging
 */

import { GoogleGenAI } from "@google/genai";
import { indianApiService } from "./indian-api-service";
import { logger } from "../logger";
import { retryWithBackoff } from "../utils/retry-with-backoff";
import { SEBI_AI_DISCLAIMER } from "../utils/fasp-ai-response";
import { telemetryBus } from "./engine-telemetry-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";

export const CONCALL_AI_ENGINE_VERSION = "concall-filing-ai@1.0.0";
export const CONCALL_AI_MODEL_VERSION = "FASP-AI-v3.0";

export interface ConcallFilingSynthesis {
  symbol: string;
  managementTone: "CONSTRUCTIVE" | "CAUTIOUSLY_OPTIMISTIC" | "NEUTRAL" | "DEFENSIVE";
  executiveSummary: string;
  guidanceHighlights: string[];
  marginAndCapexDrivers: string[];
  keyRisksFlagged: string[];
  recentAnnouncements: Array<{
    title: string;
    date: string | null;
    category: string;
  }>;
  sourcesAnalyzed: {
    concallsCount: number;
    announcementsCount: number;
    annualReportsCount: number;
  };
  faspAdvisory: {
    recommendation: "SUITABLE_FOR_RESEARCH" | "DOWNGRADED_INSUFFICIENT_FILINGS";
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

export class ConcallFilingAiService {
  private aiClient: GoogleGenAI | null = null;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      this.aiClient = new GoogleGenAI({ apiKey });
    }
  }

  /**
   * Fetches live concalls, corporate announcements, and annual report metadata for an NSE/BSE ticker
   * and synthesizes an institutional earnings & filing brief.
   *
   * Purpose: Automate time-consuming quarterly earnings call and BSE/NSE filing review.
   * Inputs: rawSymbol, options ({ userId, userSegment }).
   * Outputs: ConcallFilingSynthesis with FASP-AI metadata and SEBI risk disclosures.
   * Edge cases: Degrades cleanly to deterministic headline synthesis when transcripts are sparse or LLM fails.
   */
  async synthesizeCompanyFilings(
    rawSymbol: string,
    options: { userId?: string; userSegment?: "retail" | "hni" | "institutional" } = {},
  ): Promise<ConcallFilingSynthesis> {
    const t0 = Date.now();
    const cleaned = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
    const symbol = resolveCanonicalEquityIdentity({ symbol: cleaned })?.symbol ?? cleaned;
    const userId = options.userId ?? "system";
    const userSegment = options.userSegment ?? "retail";
    const timestamp = new Date().toISOString();

    const [concallsRes, announcementsRes, annualReportsRes] = await Promise.all([
      retryWithBackoff(() => indianApiService.getConcalls(symbol), { maxRetries: 2, baseDelayMs: 200 }).catch(
        () => ({ success: false, data: null }),
      ),
      retryWithBackoff(() => indianApiService.getRecentAnnouncements(symbol), { maxRetries: 2, baseDelayMs: 200 }).catch(
        () => ({ success: false, data: null }),
      ),
      retryWithBackoff(() => indianApiService.getAnnualReports(symbol), { maxRetries: 2, baseDelayMs: 200 }).catch(
        () => ({ success: false, data: null }),
      ),
    ]);

    const toArray = (payload: unknown): Record<string, unknown>[] => {
      if (Array.isArray(payload)) return payload as Record<string, unknown>[];
      if (payload && typeof payload === "object") {
        const rec = payload as Record<string, unknown>;
        for (const k of ["items", "concalls", "announcements", "reports", "data", "results"]) {
          if (Array.isArray(rec[k])) return rec[k] as Record<string, unknown>[];
        }
      }
      return [];
    };

    const concalls = toArray(concallsRes.data);
    const announcements = toArray(announcementsRes.data);
    const annualReports = toArray(annualReportsRes.data);

    const normalizedAnnouncements = announcements.slice(0, 8).map((a) => ({
      title: String(a.title ?? a.subject ?? a.headline ?? a.description ?? "Exchange Filing"),
      date: a.date ? String(a.date) : a.publishedAt ? String(a.publishedAt) : null,
      category: String(a.category ?? a.type ?? "Corporate Disclosure"),
    }));

    const totalSources = concalls.length + announcements.length + annualReports.length;

    // Attempt Gemini structured synthesis when filings exist and API key is configured
    if (this.aiClient && totalSources > 0) {
      try {
        const contextSnippet = JSON.stringify({
          symbol,
          concalls: concalls.slice(0, 4),
          announcements: normalizedAnnouncements,
          annualReports: annualReports.slice(0, 3),
        }).slice(0, 14000);

        const response = await this.aiClient.models.generateContent({
          model: "gemini-2.5-flash",
          config: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
          contents: `You are FintekPro's SEBI-compliant Senior Equity Research Analyst.
Synthesize the following earnings concall metadata, exchange announcements, and annual report filings for ${symbol}.
NEVER promise returns or issue direct buy/sell execution commands.
Return strict JSON with keys:
- managementTone: "CONSTRUCTIVE" | "CAUTIOUSLY_OPTIMISTIC" | "NEUTRAL" | "DEFENSIVE"
- executiveSummary: string (2-3 concise sentences)
- guidanceHighlights: string[] (up to 4 bullet strings)
- marginAndCapexDrivers: string[] (up to 4 bullet strings)
- keyRisksFlagged: string[] (up to 3 bullet strings)

FILING DATA:
${contextSnippet}`,
        });

        if (response.text) {
          const parsed = JSON.parse(response.text) as Partial<ConcallFilingSynthesis>;
          const confidenceScore = Math.min(90, 58 + Math.min(30, totalSources * 4));
          const output: ConcallFilingSynthesis = {
            symbol,
            managementTone: parsed.managementTone ?? "NEUTRAL",
            executiveSummary:
              parsed.executiveSummary ??
              `Synthesized ${totalSources} recent regulatory disclosures and concall records for ${symbol}.`,
            guidanceHighlights: Array.isArray(parsed.guidanceHighlights)
              ? parsed.guidanceHighlights.slice(0, 4)
              : [],
            marginAndCapexDrivers: Array.isArray(parsed.marginAndCapexDrivers)
              ? parsed.marginAndCapexDrivers.slice(0, 4)
              : [],
            keyRisksFlagged: Array.isArray(parsed.keyRisksFlagged)
              ? parsed.keyRisksFlagged.slice(0, 4)
              : ["Monitor quarterly margin sensitivity and sector demand cyclicality."],
            recentAnnouncements: normalizedAnnouncements,
            sourcesAnalyzed: {
              concallsCount: concalls.length,
              announcementsCount: announcements.length,
              annualReportsCount: annualReports.length,
            },
            faspAdvisory: {
              recommendation: "SUITABLE_FOR_RESEARCH",
              confidence_score: confidenceScore,
              factors_considered: [
                "quarterly_concall_transcripts",
                "exchange_corporate_announcements",
                "annual_report_disclosures",
              ],
              risk_profile: "moderate",
              investment_horizon: "medium_to_long_term",
              user_segment: userSegment,
              model_version: CONCALL_AI_MODEL_VERSION,
              engine_version: CONCALL_AI_ENGINE_VERSION,
              calculation_timestamp: timestamp,
              disclaimer: SEBI_AI_DISCLAIMER,
            },
          };

          logger.info("[ConcallFilingAI] Generated concall & filing synthesis", {
            event: "AI_ADVICE_GENERATED",
            user_id: userId,
            input_context: { symbol, total_sources: totalSources },
            output_summary: { tone: output.managementTone, confidence: confidenceScore },
            model_version: CONCALL_AI_MODEL_VERSION,
            timestamp,
            latency_ms: Date.now() - t0,
            status: "success",
          });

          telemetryBus.report({
            engineId: "concall-filing-ai",
            engineName: "Earnings Concall & Exchange Filing AI Engine",
            category: "AI Orchestration",
            reportedAt: timestamp,
            latencyMs: Date.now() - t0,
            qualityScore: confidenceScore,
            itemsProcessed: totalSources,
            errorCount: 0,
            meta: { symbol, tone: output.managementTone },
          });

          return output;
        }
      } catch (err: unknown) {
        logger.warn("[ConcallFilingAI] Gemini synthesis failed, using deterministic filing extractor", {
          event: "CONCALL_AI_FALLBACK",
          user_id: userId,
          symbol,
          error: err instanceof Error ? err.message : String(err),
          latency_ms: Date.now() - t0,
          status: "degraded",
        });
      }
    }

    // Deterministic self-healing fallback
    const hasFilings = totalSources > 0;
    const confidenceScore = hasFilings ? Math.min(76, 50 + totalSources * 3) : 38;
    const fallbackOutput: ConcallFilingSynthesis = {
      symbol,
      managementTone: "NEUTRAL",
      executiveSummary: hasFilings
        ? `Retrieved ${concalls.length} earnings concall records, ${announcements.length} exchange announcements, and ${annualReports.length} annual reports for ${symbol}. Review the key corporate disclosures below alongside deterministic financial health metrics.`
        : `No recent concall transcripts or exchange announcements were returned by upstream feeds for ${symbol}. Please consult BSE/NSE exchange filings or a SEBI-registered advisor.`,
      guidanceHighlights:
        normalizedAnnouncements.length > 0
          ? normalizedAnnouncements.slice(0, 3).map((a) => `${a.category}: ${a.title}`)
          : ["Awaiting latest quarterly earnings call transcript ingestion."],
      marginAndCapexDrivers: [
        `Annual reports indexed: ${annualReports.length}`,
        `Earnings call transcripts indexed: ${concalls.length}`,
      ],
      keyRisksFlagged: [
        "Verify management forward guidance against audited quarterly cash flow conversion.",
        "Subject to macroeconomic, raw-material, and regulatory policy shifts.",
      ],
      recentAnnouncements: normalizedAnnouncements,
      sourcesAnalyzed: {
        concallsCount: concalls.length,
        announcementsCount: announcements.length,
        annualReportsCount: annualReports.length,
      },
      faspAdvisory: {
        recommendation: hasFilings
          ? "SUITABLE_FOR_RESEARCH"
          : "DOWNGRADED_INSUFFICIENT_FILINGS",
        confidence_score: confidenceScore,
        factors_considered: ["exchange_corporate_announcements", "concall_availability_check"],
        risk_profile: "moderate",
        investment_horizon: "medium_to_long_term",
        user_segment: userSegment,
        model_version: CONCALL_AI_MODEL_VERSION,
        engine_version: CONCALL_AI_ENGINE_VERSION,
        calculation_timestamp: timestamp,
        disclaimer: SEBI_AI_DISCLAIMER,
      },
    };

    logger.info("[ConcallFilingAI] Returned deterministic filing brief", {
      event: "AI_ADVICE_GENERATED",
      user_id: userId,
      input_context: { symbol, total_sources: totalSources },
      output_summary: { recommendation: fallbackOutput.faspAdvisory.recommendation, confidence: confidenceScore },
      model_version: CONCALL_AI_MODEL_VERSION,
      timestamp,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    telemetryBus.report({
      engineId: "concall-filing-ai",
      engineName: "Earnings Concall & Exchange Filing AI Engine",
      category: "AI Orchestration",
      reportedAt: timestamp,
      latencyMs: Date.now() - t0,
      qualityScore: confidenceScore,
      itemsProcessed: totalSources,
      errorCount: 0,
      meta: { symbol, mode: "deterministic_fallback" },
    });

    return fallbackOutput;
  }
}

export const concallFilingAiService = new ConcallFilingAiService();
