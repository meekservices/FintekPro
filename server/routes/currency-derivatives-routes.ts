import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "../db";
import { derivativeContracts } from "@shared/schema";
import { isAuthenticated } from "../auth-setup";
import { requireAdmin } from "../middleware/roleMiddleware";
import { requireLevel2 } from "../middleware/kyc-level-gate";
import { investmentRouter } from "../services/mpal/core/investmentRouter";
import { upstoxAdapter } from "../services/mpal/adapters/upstoxAdapter";
import { upstoxMarketDataService } from "../services/upstox-market-data-service";
import { BrokerError } from "../services/mpal/interfaces/IBroker";
import { logger } from "../logger";
import {
  buildOptionChain,
  calculateIrdHedge,
  estimateMarginAndCharges,
  getExposureDeclaration,
  getLiveQuoteAndBasis,
  saveExposureDeclaration,
  validateCdsIrdComplianceRules,
} from "../services/currency-ird-analytics-service";

const API_VERSION = "1.0.0";

function buildMeta() {
  return {
    timestamp: new Date().toISOString(),
    version: API_VERSION,
  };
}

const placeCdsOrderSchema = z.object({
  symbol: z.string().min(1).max(100),
  exchange: z.enum(["NCD_FO", "BCD_FO"]).default("NCD_FO"),
  assetClass: z
    .enum(["CURRENCY_DERIVATIVES", "INTEREST_RATE_DERIVATIVES"])
    .default("CURRENCY_DERIVATIVES"),
  side: z.enum(["buy", "sell"]),
  qty: z.number().int().positive().max(1_000_000),
  orderType: z.enum(["market", "limit", "stop", "stop_limit"]).default("limit"),
  limitPrice: z.number().nonnegative().optional(),
  stopPrice: z.number().nonnegative().optional(),
  product: z.enum(["D", "I"]).default("D"),
  timeInForce: z.enum(["day", "ioc"]).default("day"),
  idempotencyKey: z.string().min(4).max(128).optional(),
  userToken: z.string().optional(),
  skipExposureCheck: z.boolean().optional(),
});

const marginEstimateSchema = z.object({
  symbol: z.string().min(1).max(100),
  exchange: z.enum(["NCD_FO", "BCD_FO"]).default("NCD_FO"),
  assetClass: z
    .enum(["CURRENCY_DERIVATIVES", "INTEREST_RATE_DERIVATIVES"])
    .default("CURRENCY_DERIVATIVES"),
  instrumentType: z.string().optional(),
  side: z.enum(["buy", "sell"]).default("buy"),
  lots: z.number().int().positive().max(10_000).default(1),
  lotSize: z.number().int().positive().max(100_000).default(1),
  price: z.number().positive(),
  product: z.enum(["D", "I"]).default("D"),
});

const irdHedgeSchema = z.object({
  irfSymbol: z.string().min(1).max(60).default("654GS2032"),
  irfPrice: z.number().positive().default(99.85),
  couponPct: z.number().nonnegative().max(25).default(6.54),
  maturityYears: z.number().positive().max(50).default(6.5),
  portfolioValueInr: z.number().positive(),
  portfolioModifiedDuration: z.number().positive().max(30),
});

const exposureDeclarationSchema = z.object({
  exposureType: z.enum(["CONTRACTED", "PROSPECTIVE", "HEDGING_EXEMPT"]),
  purpose: z.string().min(5).max(300),
  declaredLimitUsd: z.number().positive().max(100_000_000),
});

const squareOffSchema = z.object({
  symbol: z.string().min(1).max(100),
  exchange: z.enum(["NCD_FO", "BCD_FO"]).default("NCD_FO"),
  assetClass: z
    .enum(["CURRENCY_DERIVATIVES", "INTEREST_RATE_DERIVATIVES"])
    .default("CURRENCY_DERIVATIVES"),
  currentQty: z.number().int().refine((n) => n !== 0, "Position quantity cannot be zero"),
  product: z.enum(["D", "I"]).default("D"),
  idempotencyKey: z.string().min(4).max(128).optional(),
  userToken: z.string().optional(),
});

const syncCdsSchema = z.object({
  segments: z.array(z.enum(["NCD_FO", "BCD_FO"])).optional(),
  underlyings: z.array(z.string().min(1).max(30)).optional(),
});

/**
 * Registers Upstox Currency Derivatives (NCD_FO / BCD_FO) and Interest Rate Derivatives (IRF) routes.
 *
 * Purpose   : Exposes status, contract discovery, admin sync, order execution, and positions.
 * Inputs    : Express app instance
 * Outputs   : void
 * Edge cases: Enforces Enhanced KYC (requireLevel2) and Upstox CDS profile activation before order routing.
 */
export function registerCurrencyDerivativesRoutes(app: Express): void {
  /**
   * GET /api/currency-derivatives/status
   * Checks Upstox adapter configuration and whether NCD_FO / BCD_FO are enabled on the user's Upstox profile.
   */
  app.get("/api/currency-derivatives/status", isAuthenticated, async (req: Request, res: Response) => {
    const t0 = Date.now();
    const userId = (req as any).user?.id || "unknown";
    const segment = req.query.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO";
    const customToken = typeof req.headers["x-upstox-token"] === "string" ? req.headers["x-upstox-token"] : undefined;

    try {
      const configured = upstoxAdapter.isConfigured();
      const segmentStatus = configured || customToken
        ? await upstoxAdapter.verifyCdsSegmentEnabled(segment, customToken)
        : { enabled: false, enabledExchanges: [] };

      logger.info("[CurrencyDerivatives] Status checked", {
        event: "CDS_STATUS_CHECK",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "ok",
      });

      return res.json({
        success: true,
        data: {
          broker: "UPSTOX",
          configured,
          targetSegment: segment,
          cdsEnabled: segmentStatus.enabled,
          enabledExchanges: segmentStatus.enabledExchanges,
          supportedSegments: ["NCD_FO", "BCD_FO"],
        },
        meta: buildMeta(),
      });
    } catch (err: any) {
      logger.error(`[CurrencyDerivatives] Status check failed: ${err?.message}`, {
        event: "CDS_STATUS_ERROR",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "error",
      });
      return res.status(500).json({
        error_code: "CDS_STATUS_FAILED",
        message: "Failed to check Upstox CDS segment status",
        retryable: true,
      });
    }
  });

  /**
   * GET /api/currency-derivatives/contracts
   * Lists synced NCD_FO / BCD_FO currency and interest rate derivative contracts with pagination.
   */
  app.get("/api/currency-derivatives/contracts", isAuthenticated, async (req: Request, res: Response) => {
    const t0 = Date.now();
    const userId = (req as any).user?.id || "unknown";
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const offset = (page - 1) * limit;

    const exchange = typeof req.query.exchange === "string" ? req.query.exchange.toUpperCase() : undefined;
    const underlying = typeof req.query.underlying === "string" ? req.query.underlying.toUpperCase() : undefined;
    const instrumentType = typeof req.query.instrumentType === "string" ? req.query.instrumentType.toUpperCase() : undefined;
    const assetClass = typeof req.query.assetClass === "string" ? req.query.assetClass.toUpperCase() : undefined;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

    try {
      const conditions = [
        inArray(
          derivativeContracts.exchange,
          exchange === "NCD_FO" || exchange === "BCD_FO" ? [exchange] : ["NCD_FO", "BCD_FO"]
        ),
        eq(derivativeContracts.isActive, true),
      ];

      if (underlying) {
        conditions.push(eq(derivativeContracts.underlyingSymbol, underlying));
      }
      if (instrumentType) {
        conditions.push(eq(derivativeContracts.instrumentType, instrumentType));
      } else if (assetClass === "INTEREST_RATE_DERIVATIVES") {
        conditions.push(inArray(derivativeContracts.instrumentType, ["FUTIRT", "OPTIRT", "IRF"]));
      } else if (assetClass === "CURRENCY_DERIVATIVES") {
        conditions.push(inArray(derivativeContracts.instrumentType, ["FUTCUR", "OPTCUR"]));
      }
      if (search) {
        conditions.push(
          or(
            ilike(derivativeContracts.tradingsymbol, `%${search}%`),
            ilike(derivativeContracts.underlyingSymbol, `%${search}%`)
          )!
        );
      }

      const whereClause = and(...conditions);

      const [contracts, countRows] = await Promise.all([
        db
          .select()
          .from(derivativeContracts)
          .where(whereClause)
          .orderBy(asc(derivativeContracts.expiryDate), asc(derivativeContracts.tradingsymbol))
          .limit(limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(derivativeContracts)
          .where(whereClause),
      ]);

      const total = countRows[0]?.count ?? 0;

      logger.info("[CurrencyDerivatives] Contracts listed", {
        event: "CDS_CONTRACTS_LIST",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "ok",
      });

      return res.json({
        success: true,
        data: {
          contracts,
          pagination: { page, limit, total },
        },
        meta: buildMeta(),
      });
    } catch (err: any) {
      logger.error(`[CurrencyDerivatives] Contracts query failed: ${err?.message}`, {
        event: "CDS_CONTRACTS_ERROR",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "error",
      });
      return res.status(500).json({
        error_code: "CDS_CONTRACTS_QUERY_FAILED",
        message: "Failed to fetch currency & interest rate derivative contracts",
        retryable: true,
      });
    }
  });

  /**
   * POST /api/currency-derivatives/sync
   * Admin trigger to sync Upstox NCD_FO and BCD_FO contracts into derivative_contracts.
   */
  app.post("/api/currency-derivatives/sync", requireAdmin, async (req: Request, res: Response) => {
    const t0 = Date.now();
    const userId = (req as any).user?.id || "admin";
    const parsed = syncCdsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error_code: "INVALID_SYNC_PARAMS",
        message: "Invalid sync parameters",
        retryable: false,
      });
    }

    try {
      const result = await upstoxMarketDataService.syncCurrencyAndIrdContracts(
        parsed.data.segments || ["NCD_FO", "BCD_FO"],
        parsed.data.underlyings
      );

      logger.info("[CurrencyDerivatives] Master sync triggered", {
        event: "CDS_MASTER_SYNC",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "ok",
      });

      return res.json({
        success: true,
        data: result,
        meta: buildMeta(),
      });
    } catch (err: any) {
      return res.status(500).json({
        error_code: "CDS_SYNC_FAILED",
        message: err?.message || "Failed to sync Upstox CDS contracts",
        retryable: true,
      });
    }
  });

  /**
   * POST /api/currency-derivatives/orders
   * Places a Currency Derivatives or Interest Rate Futures order via Upstox (requires Enhanced KYC).
   */
  app.post(
    "/api/currency-derivatives/orders",
    isAuthenticated,
    requireLevel2,
    async (req: Request, res: Response) => {
      const t0 = Date.now();
      const user = (req as any).user;
      const userId = user?.id;

      if (!userId) {
        return res.status(401).json({
          error_code: "UNAUTHORIZED",
          message: "Authentication required",
          retryable: false,
        });
      }

      const parsed = placeCdsOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error_code: "INVALID_ORDER_INPUT",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          retryable: false,
        });
      }

      const v = parsed.data;
      if ((v.orderType === "limit" || v.orderType === "stop_limit") && (!v.limitPrice || v.limitPrice <= 0)) {
        return res.status(400).json({
          error_code: "INVALID_LIMIT_PRICE",
          message: "Limit price must be greater than 0 for limit orders",
          retryable: false,
        });
      }

      if ((v.orderType === "stop" || v.orderType === "stop_limit") && (!v.stopPrice || v.stopPrice <= 0)) {
        return res.status(400).json({
          error_code: "INVALID_STOP_PRICE",
          message: "Trigger price must be greater than 0 for stop-loss orders",
          retryable: false,
        });
      }

      const complianceCheck = await validateCdsIrdComplianceRules({
        userId,
        symbol: v.symbol,
        assetClass: v.assetClass,
        qty: v.qty,
        price: v.limitPrice,
        skipExposureCheck: v.skipExposureCheck,
      });

      if (!complianceCheck.allowed) {
        return res.status(400).json({
          error_code: complianceCheck.errorCode || "CDS_IRD_COMPLIANCE_BLOCKED",
          message: complianceCheck.message || "Order blocked by Currency/IRD regulatory SOP",
          retryable: false,
        });
      }

      try {
        const result = await investmentRouter.executeOrder(
          v.assetClass,
          {
            symbol: v.symbol,
            side: v.side,
            qty: v.qty,
            type: v.orderType,
            limitPrice: v.limitPrice,
            stopPrice: v.stopPrice,
            timeInForce: v.timeInForce,
            idempotencyKey: v.idempotencyKey,
            currency: "INR",
            meta: {
              exchange: v.exchange,
              product: v.product,
              userToken: v.userToken,
              channel: "web",
            },
          },
          user,
          "UPSTOX"
        );

        logger.info("[CurrencyDerivatives] Order executed", {
          event: "CDS_ORDER_EXECUTED",
          user_id: userId,
          latency_ms: Date.now() - t0,
          status: "ok",
        });

        return res.json({
          success: true,
          data: result,
          meta: buildMeta(),
        });
      } catch (err: any) {
        const errorCode = err instanceof BrokerError ? err.error_code : "CDS_ORDER_FAILED";
        const statusCode = errorCode === "CDS_SEGMENT_NOT_ENABLED" || errorCode === "INVALID_LOT_SIZE" ? 400 : 502;
        logger.warn(`[CurrencyDerivatives] Order failed: ${err?.message}`, {
          event: "CDS_ORDER_FAILED",
          user_id: userId,
          latency_ms: Date.now() - t0,
          status: "error",
        });
        return res.status(statusCode).json({
          error_code: errorCode,
          message: err?.message || "Failed to place currency/IRD order",
          retryable: err instanceof BrokerError ? err.retryable : false,
        });
      }
    }
  );

  /**
   * GET /api/currency-derivatives/positions
   * Returns open Currency Derivatives & Interest Rate Derivatives positions from Upstox.
   */
  app.get("/api/currency-derivatives/positions", isAuthenticated, async (req: Request, res: Response) => {
    const t0 = Date.now();
    const userId = (req as any).user?.id || "unknown";
    const customToken = typeof req.headers["x-upstox-token"] === "string" ? req.headers["x-upstox-token"] : undefined;

    try {
      const allPositions = await upstoxAdapter.getPositions(userId, customToken);
      const cdsPositions = allPositions.filter(
        (p) => p.assetClass === "CURRENCY_DERIVATIVES" || p.assetClass === "INTEREST_RATE_DERIVATIVES"
      );

      logger.info("[CurrencyDerivatives] Positions fetched", {
        event: "CDS_POSITIONS_FETCH",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "ok",
      });

      return res.json({
        success: true,
        data: { positions: cdsPositions },
        meta: buildMeta(),
      });
    } catch (err: any) {
      return res.status(500).json({
        error_code: "CDS_POSITIONS_FAILED",
        message: "Failed to fetch currency derivative positions",
        retryable: true,
      });
    }
  });

  /**
   * GET /api/currency-derivatives/quotes
   * Returns live LTP/tick + FBIL reference rate and Spot-Futures basis for a CDS/IRD symbol.
   */
  app.get("/api/currency-derivatives/quotes", isAuthenticated, async (req: Request, res: Response) => {
    const symbol = typeof req.query.symbol === "string" && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : "USDINR";
    const quote = getLiveQuoteAndBasis(symbol);
    return res.json({
      success: true,
      data: quote,
      meta: buildMeta(),
    });
  });

  /**
   * GET /api/currency-derivatives/option-chain
   * Returns Currency/IRD Option Chain (CE/PE strikes, OI, IV, Black-76 Greeks, PCR).
   */
  app.get("/api/currency-derivatives/option-chain", isAuthenticated, async (req: Request, res: Response) => {
    const t0 = Date.now();
    const userId = (req as any).user?.id || "unknown";
    const underlying = typeof req.query.underlying === "string" && req.query.underlying.trim()
      ? req.query.underlying.trim().toUpperCase()
      : "USDINR";
    const exchange = req.query.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO";
    const expiryDate = typeof req.query.expiryDate === "string" ? req.query.expiryDate : undefined;

    try {
      const chain = await buildOptionChain({ underlying, exchange, expiryDate });
      logger.info("[CurrencyDerivatives] Option chain fetched", {
        event: "CDS_OPTION_CHAIN",
        user_id: userId,
        latency_ms: Date.now() - t0,
        status: "ok",
      });
      return res.json({
        success: true,
        data: chain,
        meta: buildMeta(),
      });
    } catch (err: any) {
      return res.status(500).json({
        error_code: "CDS_OPTION_CHAIN_FAILED",
        message: "Failed to build currency option chain",
        retryable: true,
      });
    }
  });

  /**
   * POST /api/currency-derivatives/margin
   * Deterministic pre-trade SPAN + Exposure Margin and statutory charges estimator.
   */
  app.post("/api/currency-derivatives/margin", isAuthenticated, async (req: Request, res: Response) => {
    const parsed = marginEstimateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error_code: "INVALID_MARGIN_INPUT",
        message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        retryable: false,
      });
    }
    const estimate = estimateMarginAndCharges(parsed.data);
    return res.json({
      success: true,
      data: estimate,
      meta: buildMeta(),
    });
  });

  /**
   * POST /api/currency-derivatives/ird-hedge-calc
   * Deterministic IRD Implied Yield (YTM) & DV01 portfolio duration hedge calculator.
   */
  app.post("/api/currency-derivatives/ird-hedge-calc", isAuthenticated, async (req: Request, res: Response) => {
    const parsed = irdHedgeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error_code: "INVALID_IRD_HEDGE_INPUT",
        message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        retryable: false,
      });
    }
    const result = calculateIrdHedge(parsed.data);
    return res.json({
      success: true,
      data: result,
      meta: buildMeta(),
    });
  });

  /**
   * GET /api/currency-derivatives/exposure-declaration
   * Returns the user's RBI/FEMA Underlying FX Exposure Declaration status.
   */
  app.get(
    "/api/currency-derivatives/exposure-declaration",
    isAuthenticated,
    async (req: Request, res: Response) => {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ error_code: "UNAUTHORIZED", message: "Authentication required", retryable: false });
      }
      const record = await getExposureDeclaration(userId);
      return res.json({
        success: true,
        data: record || {
          userId,
          declared: false,
          exposureType: null,
          purpose: "",
          declaredLimitUsd: 0,
          attestedAt: null,
          validUntil: null,
        },
        meta: buildMeta(),
      });
    }
  );

  /**
   * POST /api/currency-derivatives/exposure-declaration
   * Records a regulator-auditable RBI/FEMA Underlying FX Exposure Declaration.
   */
  app.post(
    "/api/currency-derivatives/exposure-declaration",
    isAuthenticated,
    async (req: Request, res: Response) => {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ error_code: "UNAUTHORIZED", message: "Authentication required", retryable: false });
      }
      const parsed = exposureDeclarationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error_code: "INVALID_EXPOSURE_DECLARATION",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          retryable: false,
        });
      }
      const record = await saveExposureDeclaration({
        userId,
        exposureType: parsed.data.exposureType,
        purpose: parsed.data.purpose,
        declaredLimitUsd: parsed.data.declaredLimitUsd,
        ipAddress: req.ip,
      });
      return res.json({
        success: true,
        data: record,
        meta: buildMeta(),
      });
    }
  );

  /**
   * POST /api/currency-derivatives/positions/square-off
   * One-click square-off of an open CDS/IRD position via opposite market order.
   */
  app.post(
    "/api/currency-derivatives/positions/square-off",
    isAuthenticated,
    requireLevel2,
    async (req: Request, res: Response) => {
      const user = (req as any).user;
      const userId = user?.id;
      if (!userId) {
        return res.status(401).json({ error_code: "UNAUTHORIZED", message: "Authentication required", retryable: false });
      }
      const parsed = squareOffSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error_code: "INVALID_SQUARE_OFF_INPUT",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          retryable: false,
        });
      }
      const v = parsed.data;
      const side = v.currentQty > 0 ? "sell" : "buy";
      const qty = Math.abs(v.currentQty);
      try {
        const result = await investmentRouter.executeOrder(
          v.assetClass,
          {
            symbol: v.symbol,
            side,
            qty,
            type: "market",
            timeInForce: "day",
            idempotencyKey: v.idempotencyKey || `fp-sqoff-${Date.now()}`,
            currency: "INR",
            meta: {
              exchange: v.exchange,
              product: v.product,
              userToken: v.userToken,
              channel: "web",
              isSquareOff: true,
            },
          },
          user,
          "UPSTOX"
        );
        return res.json({
          success: true,
          data: result,
          meta: buildMeta(),
        });
      } catch (err: any) {
        const errorCode = err instanceof BrokerError ? err.error_code : "CDS_SQUARE_OFF_FAILED";
        return res.status(502).json({
          error_code: errorCode,
          message: err?.message || "Failed to square off position",
          retryable: err instanceof BrokerError ? err.retryable : false,
        });
      }
    }
  );
}
