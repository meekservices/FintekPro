/**
 * @file server/routes/research-copilot-routes.ts
 * @description Thin Express controller routes for FintekPro Research Copilot:
 *              - POST /api/research-copilot/query (Fast vs Senior Analyst multi-tool research)
 *              - POST /api/research-copilot/nl-screener (Natural-Language-to-Screener compiler)
 *              - GET  /api/research-copilot/concall-summary/:symbol (Earnings Concall & Filing AI)
 *              - POST /api/research-copilot/analyze-chart (Multimodal Vision + Technical Chart AI)
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0):
 *   - Zero business logic or direct DB access in controllers
 *   - Standard response envelope: { success, data, meta: { timestamp, version } }
 */

import { Router, type Request, type Response } from "express";
import {
  researchCopilotService,
  RESEARCH_COPILOT_ENGINE_VERSION,
  type AnalystMode,
} from "../services/research-copilot-service";
import {
  executeNaturalLanguageScreen,
  NL_SCREENER_COMPILER_VERSION,
} from "../services/screener/nl-screener-compiler";
import {
  concallFilingAiService,
  CONCALL_AI_ENGINE_VERSION,
} from "../services/concall-filing-ai-service";
import {
  chartVisionAnalysisService,
  CHART_VISION_ENGINE_VERSION,
} from "../services/chart-vision-analysis-service";
import { SEBI_AI_DISCLAIMER } from "../utils/fasp-ai-response";

export const researchCopilotRouter = Router();

// ── POST /api/research-copilot/query ─────────────────────────────────────────
researchCopilotRouter.post("/query", async (req: Request, res: Response) => {
  try {
    const prompt = String(req.body?.prompt ?? "").trim();
    if (!prompt) {
      res.status(400).json({
        success: false,
        error: { error_code: "EMPTY_PROMPT", message: "Research prompt is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: RESEARCH_COPILOT_ENGINE_VERSION },
      });
      return;
    }

    const mode: AnalystMode = req.body?.mode === "senior_analyst" ? "senior_analyst" : "fast";
    const reqUser = req.user;
    const result = await researchCopilotService.query({
      prompt,
      mode,
      symbolContext: req.body?.symbolContext ? String(req.body.symbolContext) : undefined,
      history: Array.isArray(req.body?.history) ? req.body.history : undefined,
      user: reqUser?.id ? { id: String(reqUser.id), roles: reqUser.roles } : undefined,
      userSegment: req.body?.userSegment ?? "retail",
      riskProfile: req.body?.riskProfile ?? "moderate",
      investmentHorizon: req.body?.investmentHorizon ?? "3-5 years",
    });

    res.json({
      success: true,
      data: result,
      meta: {
        timestamp: result.faspAdvisory.calculation_timestamp,
        version: result.faspAdvisory.engine_version,
        fasp_ai: result.faspAdvisory,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "COPILOT_QUERY_ERROR",
        message: error instanceof Error ? error.message : "Failed to process Research Copilot query",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: RESEARCH_COPILOT_ENGINE_VERSION },
    });
  }
});

// ── POST /api/research-copilot/nl-screener ───────────────────────────────────
researchCopilotRouter.post("/nl-screener", async (req: Request, res: Response) => {
  try {
    const prompt = String(req.body?.prompt ?? "").trim();
    if (!prompt) {
      res.status(400).json({
        success: false,
        error: { error_code: "EMPTY_PROMPT", message: "Screening prompt is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: NL_SCREENER_COMPILER_VERSION },
      });
      return;
    }

    const page = Number.parseInt(String(req.body?.page ?? req.query.page ?? "1"), 10) || 1;
    const limit = Number.parseInt(String(req.body?.limit ?? req.query.limit ?? "20"), 10) || 20;
    const userId = String(req.user?.id ?? "anonymous");

    const result = await executeNaturalLanguageScreen(prompt, { page, limit, userId });

    res.json({
      success: true,
      data: result,
      page: result.page,
      limit: result.limit,
      total: result.total,
      meta: {
        timestamp: result.spec.calculation_timestamp,
        version: result.spec.engine_version,
        page: result.page,
        limit: result.limit,
        total: result.total,
        disclaimer: SEBI_AI_DISCLAIMER,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "NL_SCREENER_ERROR",
        message: error instanceof Error ? error.message : "Failed to execute natural-language screen",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: NL_SCREENER_COMPILER_VERSION },
    });
  }
});

// ── GET /api/research-copilot/concall-summary/:symbol ────────────────────────
researchCopilotRouter.get("/concall-summary/:symbol", async (req: Request, res: Response) => {
  try {
    const symbol = String(req.params.symbol ?? "").trim().toUpperCase();
    if (!symbol) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_SYMBOL", message: "Symbol is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: CONCALL_AI_ENGINE_VERSION },
      });
      return;
    }

    const userId = String(req.user?.id ?? "anonymous");
    const synthesis = await concallFilingAiService.synthesizeCompanyFilings(symbol, { userId });

    res.json({
      success: true,
      data: synthesis,
      meta: {
        timestamp: synthesis.faspAdvisory.calculation_timestamp,
        version: synthesis.faspAdvisory.engine_version,
        fasp_ai: synthesis.faspAdvisory,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "CONCALL_SYNTHESIS_ERROR",
        message: error instanceof Error ? error.message : "Failed to synthesize concalls and filings",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: CONCALL_AI_ENGINE_VERSION },
    });
  }
});

// ── POST /api/research-copilot/analyze-chart ─────────────────────────────────
researchCopilotRouter.post("/analyze-chart", async (req: Request, res: Response) => {
  try {
    const symbol = String(req.body?.symbol ?? "").trim().toUpperCase();
    if (!symbol) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_SYMBOL", message: "Stock symbol is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: CHART_VISION_ENGINE_VERSION },
      });
      return;
    }

    const userId = String(req.user?.id ?? "anonymous");
    const analysis = await chartVisionAnalysisService.analyzeChart({
      symbol,
      timeframe: req.body?.timeframe,
      chartImageBase64: req.body?.chartImageBase64,
      chartImageMimeType: req.body?.chartImageMimeType,
      ohlcv: Array.isArray(req.body?.ohlcv) ? req.body.ohlcv : undefined,
      userId,
      userSegment: req.body?.userSegment ?? "retail",
    });

    res.json({
      success: true,
      data: analysis,
      meta: {
        timestamp: analysis.faspAdvisory.calculation_timestamp,
        version: analysis.faspAdvisory.engine_version,
        fasp_ai: analysis.faspAdvisory,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "CHART_VISION_ERROR",
        message: error instanceof Error ? error.message : "Failed to analyze chart",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: CHART_VISION_ENGINE_VERSION },
    });
  }
});
