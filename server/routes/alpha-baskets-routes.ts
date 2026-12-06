/**
 * @file server/routes/alpha-baskets-routes.ts
 * @description Thin Express controller routes for:
 *              - FintekPro Bharat AlphaBaskets (/api/alpha-baskets/*)
 *              - 5-Pillar Financial Health & 6-Model Fair Value (/api/financial-health/:symbol)
 *
 * Architecture Compliance (FintekPro GCR v1.0 + FASP-AI v1.0):
 *   - Zero business logic or direct DB access inside route handlers
 *   - Standard response envelope: { success, data, meta: { timestamp, version } }
 *   - Paginated list endpoints expose page, limit, total
 *   - Write operations accept Idempotency-Key header / body key
 */

import { Router, type Request, type Response } from "express";
import {
  alphaStrategyBasketsService,
  ALPHA_BASKETS_ENGINE_VERSION,
} from "../services/alpha-strategy-baskets-service";
import { financialHealthService } from "../services/financial-health-service";
import { portfolioAlphaBasketSynergyService, PORTFOLIO_ALPHA_SYNERGY_VERSION } from "../services/portfolio-alpha-basket-synergy-service";
import { sovereignYieldCurveService, SOVEREIGN_YIELD_CURVE_ENGINE_VERSION } from "../services/sovereign-yield-curve-service";
import { FIN_HEALTH_CORE_VERSION } from "../core/finance/financial-health-and-fair-value";
import { SEBI_AI_DISCLAIMER } from "../utils/fasp-ai-response";

export const alphaBasketsRouter = Router();
export const financialHealthRouter = Router();
export const sovereignYieldRouter = Router();

function getUserId(req: Request): string {
  return String(req.user?.id ?? "anonymous");
}

// ── GET /api/alpha-baskets ───────────────────────────────────────────────────
alphaBasketsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
    const limit = Number.parseInt(String(req.query.limit ?? "10"), 10) || 10;
    const result = await alphaStrategyBasketsService.listStrategies({
      page,
      limit,
      userId: getUserId(req),
    });

    res.json({
      success: true,
      data: result.items,
      page: result.page,
      limit: result.limit,
      total: result.total,
      meta: {
        timestamp: result.calculation_timestamp,
        version: result.engine_version,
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
        error_code: "ALPHA_BASKETS_LIST_ERROR",
        message: error instanceof Error ? error.message : "Failed to list Bharat AlphaBaskets",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
    });
  }
});

// ── GET /api/alpha-baskets/:slug ─────────────────────────────────────────────
alphaBasketsRouter.get("/:slug", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug ?? "").trim().toLowerCase();
    const cohortMonth = req.query.cohortMonth ? String(req.query.cohortMonth) : undefined;
    const detail = await alphaStrategyBasketsService.getOrMaterializeStrategy(slug, {
      cohortMonth,
      source: "api",
      userId: getUserId(req),
    });

    if (!detail) {
      res.status(404).json({
        success: false,
        error: {
          error_code: "STRATEGY_NOT_FOUND",
          message: `Unknown Bharat AlphaBasket strategy '${slug}'`,
          retryable: false,
        },
        meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
      });
      return;
    }

    res.json({
      success: true,
      data: detail,
      meta: {
        timestamp: detail.faspAdvisory.calculation_timestamp,
        version: detail.faspAdvisory.engine_version,
        fasp_ai: detail.faspAdvisory,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "ALPHA_BASKET_DETAIL_ERROR",
        message: error instanceof Error ? error.message : "Failed to load Bharat AlphaBasket",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
    });
  }
});

// ── GET /api/alpha-baskets/:slug/rotations ───────────────────────────────────
alphaBasketsRouter.get("/:slug/rotations", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug ?? "").trim().toLowerCase();
    const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
    const limit = Number.parseInt(String(req.query.limit ?? "30"), 10) || 30;
    const cohortMonth = req.query.cohortMonth ? String(req.query.cohortMonth) : undefined;

    const result = await alphaStrategyBasketsService.listStrategyRotations(slug, {
      cohortMonth,
      page,
      limit,
      userId: getUserId(req),
    });

    if (!result) {
      res.status(404).json({
        success: false,
        error: {
          error_code: "STRATEGY_NOT_FOUND",
          message: `Unknown Bharat AlphaBasket strategy '${slug}'`,
          retryable: false,
        },
        meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
      });
      return;
    }

    res.json({
      success: true,
      data: result.rotations,
      page: result.page,
      limit: result.limit,
      total: result.total,
      meta: {
        timestamp: new Date().toISOString(),
        version: ALPHA_BASKETS_ENGINE_VERSION,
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
        error_code: "ROTATIONS_FETCH_ERROR",
        message: error instanceof Error ? error.message : "Failed to fetch rotation ledger",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
    });
  }
});

// ── POST /api/alpha-baskets/:slug/rebalance ──────────────────────────────────
alphaBasketsRouter.post("/:slug/rebalance", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug ?? "").trim().toLowerCase();
    const cohortMonth = req.body?.cohortMonth ? String(req.body.cohortMonth) : undefined;
    const idempotencyKey =
      (req.headers["idempotency-key"] as string | undefined) ||
      (req.body?.idempotencyKey as string | undefined) ||
      `rebal:${slug}:${cohortMonth ?? "current"}`;

    const detail = await alphaStrategyBasketsService.getOrMaterializeStrategy(slug, {
      cohortMonth,
      forceRebalance: true,
      idempotencyKey,
      source: "api",
      userId: getUserId(req),
    });

    if (!detail) {
      res.status(404).json({
        success: false,
        error: {
          error_code: "STRATEGY_NOT_FOUND",
          message: `Unknown Bharat AlphaBasket strategy '${slug}'`,
          retryable: false,
        },
        meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
      });
      return;
    }

    res.json({
      success: true,
      data: detail,
      meta: {
        timestamp: detail.faspAdvisory.calculation_timestamp,
        version: detail.faspAdvisory.engine_version,
        idempotencyKey,
        fasp_ai: detail.faspAdvisory,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "ALPHA_REBALANCE_ERROR",
        message: error instanceof Error ? error.message : "Failed to rebalance Bharat AlphaBasket",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: ALPHA_BASKETS_ENGINE_VERSION },
    });
  }
});

// ── GET /api/alpha-baskets/correlation/:portfolioId ──────────────────────────
alphaBasketsRouter.get("/correlation/:portfolioId", async (req: Request, res: Response) => {
  try {
    const portfolioId = String(req.params.portfolioId ?? "").trim();
    const strategySlug = req.query.strategy ? String(req.query.strategy).toLowerCase() : undefined;
    const satelliteWeight =
      req.query.satelliteWeight !== undefined ? Number(req.query.satelliteWeight) : undefined;
    if (satelliteWeight !== undefined && (!Number.isFinite(satelliteWeight) || satelliteWeight < 0 || satelliteWeight > 0.45)) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_SATELLITE_WEIGHT", message: "satelliteWeight must be a fraction between 0 and 0.45", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
      });
      return;
    }
    const report = await portfolioAlphaBasketSynergyService.evaluatePortfolioCorrelation(portfolioId, {
      strategySlug,
      satelliteWeight,
      userId: getUserId(req),
    });
    if (!report) {
      res.status(404).json({
        success: false,
        error: { error_code: "PORTFOLIO_NOT_FOUND", message: `Unknown model portfolio '${portfolioId}'`, retryable: false },
        meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
      });
      return;
    }
    res.json({
      success: true,
      data: report,
      meta: {
        timestamp: report.calculation_timestamp,
        version: report.engine_version,
        fasp_ai: report.faspAdvisory,
        disclaimer: report.disclaimer,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "PORTFOLIO_ALPHA_CORRELATION_ERROR",
        message: error instanceof Error ? error.message : "Failed to compute Core-Satellite correlation",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
    });
  }
});

// ── POST /api/alpha-baskets/core-satellite-blend ─────────────────────────────
alphaBasketsRouter.post("/core-satellite-blend", async (req: Request, res: Response) => {
  try {
    const portfolioId = String(req.body?.portfolioId ?? "").trim();
    if (!portfolioId) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_PORTFOLIO_ID", message: "portfolioId is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
      });
      return;
    }
    const satelliteWeight = req.body?.satelliteWeight !== undefined ? Number(req.body.satelliteWeight) : undefined;
    if (satelliteWeight !== undefined && (!Number.isFinite(satelliteWeight) || satelliteWeight < 0 || satelliteWeight > 0.45)) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_SATELLITE_WEIGHT", message: "satelliteWeight must be a fraction between 0 and 0.45", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
      });
      return;
    }
    const report = await portfolioAlphaBasketSynergyService.evaluatePortfolioCorrelation(portfolioId, {
      strategySlug: req.body?.strategySlug ? String(req.body.strategySlug).toLowerCase() : undefined,
      satelliteWeight,
      userId: getUserId(req),
    });
    if (!report) {
      res.status(404).json({
        success: false,
        error: { error_code: "PORTFOLIO_NOT_FOUND", message: `Unknown model portfolio '${portfolioId}'`, retryable: false },
        meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
      });
      return;
    }
    res.json({
      success: true,
      data: { recommendedSatellite: report.recommendedSatellite, evaluations: report.strategyEvaluations, portfolio: report.portfolio },
      meta: { timestamp: report.calculation_timestamp, version: report.engine_version, fasp_ai: report.faspAdvisory, disclaimer: report.disclaimer },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "CORE_SATELLITE_BLEND_ERROR",
        message: error instanceof Error ? error.message : "Failed to compute Core-Satellite blend",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: PORTFOLIO_ALPHA_SYNERGY_VERSION },
    });
  }
});

// ── GET /api/sovereign-yields ────────────────────────────────────────────────
sovereignYieldRouter.get("/", async (req: Request, res: Response) => {
  try {
    const forceRefresh = String(req.query.refresh ?? "") === "true";
    const curve = await sovereignYieldCurveService.getLatestCurve({ forceRefresh, source: "api", userId: getUserId(req) });
    res.json({
      success: true,
      data: curve,
      meta: { timestamp: curve.calculation_timestamp, version: curve.engine_version },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: { error_code: "SOVEREIGN_YIELD_ERROR", message: error instanceof Error ? error.message : "Failed to load sovereign yield curve", retryable: true },
      meta: { timestamp: new Date().toISOString(), version: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION },
    });
  }
});

// ── GET /api/sovereign-yields/history ────────────────────────────────────────
sovereignYieldRouter.get("/history", async (req: Request, res: Response) => {
  try {
    const page = Number.parseInt(String(req.query.page ?? "1"), 10) || 1;
    const limit = Number.parseInt(String(req.query.limit ?? "30"), 10) || 30;
    const result = await sovereignYieldCurveService.listCurveHistory({ page, limit, userId: getUserId(req) });
    res.json({
      success: true,
      data: result.items,
      page: result.page,
      limit: result.limit,
      total: result.total,
      meta: { timestamp: result.calculation_timestamp, version: result.engine_version, page: result.page, limit: result.limit, total: result.total },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: { error_code: "SOVEREIGN_YIELD_HISTORY_ERROR", message: error instanceof Error ? error.message : "Failed to load yield history", retryable: true },
      meta: { timestamp: new Date().toISOString(), version: SOVEREIGN_YIELD_CURVE_ENGINE_VERSION },
    });
  }
});

// ── GET /api/financial-health/:symbol ────────────────────────────────────────
financialHealthRouter.get("/:symbol", async (req: Request, res: Response) => {
  try {
    const symbol = String(req.params.symbol ?? "").trim().toUpperCase();
    if (!symbol) {
      res.status(400).json({
        success: false,
        error: { error_code: "INVALID_SYMBOL", message: "Stock symbol is required", retryable: false },
        meta: { timestamp: new Date().toISOString(), version: FIN_HEALTH_CORE_VERSION },
      });
      return;
    }

    const result = await financialHealthService.evaluateStock(symbol, {
      persist: true,
      source: "api",
      userId: getUserId(req),
    });

    if (!result) {
      res.status(404).json({
        success: false,
        error: {
          error_code: "SYMBOL_NOT_FOUND",
          message: `No equity financial records found for '${symbol}'`,
          retryable: false,
        },
        meta: { timestamp: new Date().toISOString(), version: FIN_HEALTH_CORE_VERSION },
      });
      return;
    }

    res.json({
      success: true,
      data: result,
      meta: {
        timestamp: result.calculation_timestamp,
        version: result.engine_version,
        disclaimer: SEBI_AI_DISCLAIMER,
      },
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: {
        error_code: "FIN_HEALTH_EVAL_ERROR",
        message: error instanceof Error ? error.message : "Failed to compute Financial Health & Fair Value",
        retryable: true,
      },
      meta: { timestamp: new Date().toISOString(), version: FIN_HEALTH_CORE_VERSION },
    });
  }
});
