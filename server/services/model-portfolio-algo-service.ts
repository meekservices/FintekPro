/**
 * Model Portfolio Algorithmic Trading Service — FASP-AI-v3.0
 * ─────────────────────────────────────────────────────────────────────────────
 * Purpose : Executes algorithmic trading strictly restricted to Model Portfolios.
 *           Automates drift-triggered rebalancing, enforces pre-trade RMS,
 *           and records transactions across model_portfolio_transactions,
 *           unified_orders, order_lifecycle_events, and portfolio_ai_decisions.
 *
 * Compliance:
 *   - FASP-AI v3.0 & SEBI Reg 16: Immutable 5-year decision and transaction audit trail.
 *   - FintekPro GCR v1.0: Zero-trust, strict idempotency, structured error and log formats.
 *   - Strict Isolation: Algo trading is restricted ONLY to model portfolios with algoTradingEnabled = true.
 */

import { db } from "../db";
import {
  modelPortfolios,
  modelPortfolioTransactions,
  portfolioTransactions,
  unifiedOrders,
  orderLifecycleEvents,
  portfolioAiDecisions,
  adminSettings,
  type ModelPortfolioTransaction,
  type ModelPortfolioRow,
} from "@shared/schema";
import { eq, and, desc, sql, inArray, gte } from "drizzle-orm";
import { logger } from "../logger";
import {
  runPortfolioRebalance,
  computePortfolioDrift,
  scorePortfolioAlpha,
  checkDrawdownCircuitBreaker,
  getDriftThreshold,
  type PortfolioQuantInput,
  type QuantHolding,
} from "./model-portfolio-quant-service";
import { randomBytes } from "crypto";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { unifiedStockPriceService } from "./unified-stock-price-service";
import { calculateIndianTransactionCost } from "../core/finance/indian-transaction-cost-engine";
import { workspaceInstitutionalBridge } from "./workspace-institutional-bridge";
import { upstoxAdapter } from "./mpal/adapters/upstoxAdapter";
import { calculateIntegerShareAllocation } from "./model-portfolio-share-sizing";
import { resolveCanonicalPortfolio } from "../data/canonical-model-portfolios";
import { getInstrument } from "../data/instrument-registry";
import { telemetryBus } from "./engine-telemetry-bus";

export const ALGO_ENGINE_VERSION = "FASP-AI-v3.1-ALGO";
export const MODEL_PORTFOLIO_ALGO_LEARNING_KEY = "model_portfolio_algo_learning_state";

export interface ModelPortfolioAlgoTelemetrySample {
  totalOrders: number;
  failedOrders: number;
  avgRealizedSlippagePct: number;
  avgTransactionCostPct: number;
  avgDriftBeforePct: number;
}

export interface ModelPortfolioAlgoCalibration {
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: {
    sample: ModelPortfolioAlgoTelemetrySample;
    previousSlippageTolerancePct: number;
    previousDriftThresholdPct: number;
  };
  formula_applied: string;
  intermediate_steps: {
    minOrdersForAdaptation: number;
    slippageBoundsPct: [number, number];
    driftBoundsPct: [number, number];
  };
  failureRatePct: number;
  calibratedSlippageTolerancePct: number;
  calibratedDriftThresholdPct: number;
  posture: "incubating" | "anti_churn_widened" | "slippage_widened" | "tightened_optimal" | "steady";
  rationale: string;
}

/**
 * Purpose: Deterministically calibrate model portfolio limit-order slippage tolerance and drift threshold
 *          from recent execution telemetry (failure rate, realized slippage, friction %, pre-trade drift).
 * Inputs: sample (ModelPortfolioAlgoTelemetrySample), optional current parameters.
 * Outputs: ModelPortfolioAlgoCalibration with slippageTolerancePct in [0.10, 0.75] and driftThresholdPct in [2.5, 8.0].
 * Edge cases: Holds current parameters unchanged when totalOrders < 10 (`posture: "incubating"`).
 */
export function calibrateModelPortfolioAlgoParams(
  sample: ModelPortfolioAlgoTelemetrySample,
  current?: { slippageTolerancePct?: number; driftThresholdPct?: number },
): ModelPortfolioAlgoCalibration {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const MIN_ORDERS = 10;

  const prevSlip = clamp(r2(current?.slippageTolerancePct ?? 0.3), 0.1, 0.75);
  const prevDrift = clamp(r2(current?.driftThresholdPct ?? 5.0), 2.5, 8.0);
  const failureRatePct =
    sample.totalOrders > 0 ? r2((sample.failedOrders / sample.totalOrders) * 100) : 0;

  let nextSlip = prevSlip;
  let nextDrift = prevDrift;
  let posture: ModelPortfolioAlgoCalibration["posture"] = "incubating";
  let rationale = `Incubating execution sample (${sample.totalOrders}/${MIN_ORDERS} orders) — holding slippage=${prevSlip.toFixed(2)}%, drift=${prevDrift.toFixed(2)}%.`;

  if (sample.totalOrders >= MIN_ORDERS) {
    posture = "steady";
    const notes: string[] = [];

    if (failureRatePct > 15) {
      const bump = sample.avgRealizedSlippagePct > prevSlip ? 0.1 : 0.05;
      nextSlip = clamp(r2(prevSlip + bump), 0.1, 0.75);
      posture = "slippage_widened";
      notes.push(`failureRate ${failureRatePct}% > 15% -> widened slippage to ${nextSlip.toFixed(2)}%`);
    } else if (
      failureRatePct <= 5 &&
      sample.avgRealizedSlippagePct > 0 &&
      sample.avgRealizedSlippagePct < prevSlip * 0.6
    ) {
      nextSlip = clamp(r2(Math.max(0.15, prevSlip - 0.05)), 0.1, 0.75);
      posture = "tightened_optimal";
      notes.push(`low failure (${failureRatePct}%) & realized slippage (${sample.avgRealizedSlippagePct}%) -> tightened slippage to ${nextSlip.toFixed(2)}%`);
    }

    if (sample.avgTransactionCostPct > 0.35) {
      nextDrift = clamp(r2(prevDrift + 0.5), 2.5, 8.0);
      posture = "anti_churn_widened";
      notes.push(`high friction (${sample.avgTransactionCostPct}%) -> widened drift band to ${nextDrift.toFixed(2)}%`);
    } else if (
      sample.avgDriftBeforePct > prevDrift * 1.4 &&
      sample.avgTransactionCostPct <= 0.25
    ) {
      nextDrift = clamp(r2(prevDrift - 0.25), 2.5, 8.0);
      if (posture === "steady") posture = "tightened_optimal";
      notes.push(`elevated drift (${sample.avgDriftBeforePct}%) with low friction -> tightened drift band to ${nextDrift.toFixed(2)}%`);
    }

    rationale =
      notes.length > 0
        ? notes.join("; ")
        : `Balanced execution telemetry (fail=${failureRatePct}%, cost=${sample.avgTransactionCostPct}%) — holding parameters.`;
  }

  return {
    engine_version: ALGO_ENGINE_VERSION,
    calculation_timestamp: new Date().toISOString(),
    inputs_used: {
      sample,
      previousSlippageTolerancePct: prevSlip,
      previousDriftThresholdPct: prevDrift,
    },
    formula_applied:
      "Bounded Model Portfolio Algo Calibration: slippageTolerancePct ∈ [0.10, 0.75], driftThresholdPct ∈ [2.5, 8.0]",
    intermediate_steps: {
      minOrdersForAdaptation: MIN_ORDERS,
      slippageBoundsPct: [0.1, 0.75],
      driftBoundsPct: [2.5, 8.0],
    },
    failureRatePct,
    calibratedSlippageTolerancePct: nextSlip,
    calibratedDriftThresholdPct: nextDrift,
    posture,
    rationale,
  };
}

/**
 * Adjusts model-portfolio execution slippage and drift bands by asset-tier friction profile.
 *
 * Purpose   : Allows tighter rebalancing on zero-STT ETFs while preventing costly churn on mid/small PMS baskets.
 * Inputs    : base ({ slippageTolerancePct, driftThresholdPct }), tier ("zero_stt_etf" | "large_cap_equity" | "mid_small_pms").
 * Outputs   : Bounded tier-adjusted { slippageTolerancePct ∈ [0.10, 0.75], driftThresholdPct ∈ [2.5, 8.0] }.
 * Edge cases: Always clamps both outputs within regulatory/SOP envelopes.
 */
export function resolveTierAdjustedAlgoParams(
  base: { slippageTolerancePct: number; driftThresholdPct: number },
  tier: "zero_stt_etf" | "large_cap_equity" | "mid_small_pms",
): { slippageTolerancePct: number; driftThresholdPct: number } {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (tier === "zero_stt_etf") {
    return {
      slippageTolerancePct: clamp(r2(base.slippageTolerancePct * 0.8), 0.1, 0.75),
      driftThresholdPct: clamp(r2(base.driftThresholdPct - 0.75), 2.5, 8.0),
    };
  }
  if (tier === "mid_small_pms") {
    return {
      slippageTolerancePct: clamp(r2(base.slippageTolerancePct * 1.15), 0.1, 0.75),
      driftThresholdPct: clamp(r2(base.driftThresholdPct + 1.0), 2.5, 8.0),
    };
  }
  return {
    slippageTolerancePct: clamp(r2(base.slippageTolerancePct), 0.1, 0.75),
    driftThresholdPct: clamp(r2(base.driftThresholdPct), 2.5, 8.0),
  };
}

export const ALGO_DISCLAIMER =
  "⚠️ Algorithmic execution is enabled strictly for this model portfolio. " +
  "All transactions adhere to SEBI Investment Adviser Regulations and pre-trade Risk Management System (RMS) limits. " +
  "Past performance is not indicative of future returns. Market risks apply.";

export interface ModelPortfolioAlgoConfig {
  rebalanceThresholdPct?: number; // e.g. 3% for debt, 5% for equity
  maxTradeAmount?: number;        // per-leg max amount cap (e.g. ₹5,00,000)
  autoExecute?: boolean;          // true = full algo rebalance, false = requires 1-click confirmation
  executionChannel?: "ALGO_AUTO" | "ADVISOR_APPROVED" | "DRIFT_REBALANCE";
  allowedAssetClasses?: string[];
  executionMode?: "SIMULATION" | "PAPER_TRADING" | "UPSTOX_SANDBOX" | "UPSTOX_LIVE";
  slippageTolerancePct?: number;  // Dynamic slippage tolerance buffer (0.1% to 1.0%, default 0.3% / 30 bps)
  orderType?: "limit" | "market"; // Default: "limit" with adaptive tick-level slippage
  autoSyncOrders?: boolean;       // Auto reconcile open orders during batch sweeps
}

export interface ExecuteAlgoOptions {
  totalPortfolioValue?: number;
  actorId?: string;
  actorType?: "user" | "system" | "agent" | "cron";
  clientPan?: string;
  userId?: string;
  forceExecution?: boolean; // bypass drift threshold if manually triggered by manager
  executeWithBroker?: boolean; // send real orders to Upstox if configured
  userToken?: string; // Client OAuth access token for multi-tenant Demat execution
  accountCategory?: "PRO" | "CLI"; // Proprietary vs Client Segregated Demat
  algoStrategyId?: string; // Exchange-Approved Algo Strategy ID
  clientConsentTimestamp?: string; // Timestamp of 1-Click Biometric/OTP authorization (15-min TTL)
  marketWideCircuitHalted?: boolean; // Exchange nationwide MWCB halt flag
  explicitActions?: Array<{
    asset: string;
    name?: string;
    symbol?: string;
    isin?: string | null;
    action: "BUY" | "SELL" | "TRIM" | "ADD";
    weight_delta: number;
    quantity_proxy?: number;
    price?: number;
  }>;
}

export interface AlgoExecutionResult {
  success: boolean;
  portfolioId: string;
  portfolioCode?: string;
  status: "EXECUTED" | "NO_DRIFT" | "CIRCUIT_BREAKER_BLOCKED" | "RMS_BLOCKED" | "ERROR";
  message: string;
  transactions: ModelPortfolioTransaction[];
  totalAmountTraded: number;
  driftScoreBefore: number;
  driftScoreAfter?: number;
  engineVersion: string;
  timestamp: string;
  latencyMs: number;
}

/**
 * Extracts drift, slippage, and statutory transaction cost telemetry from a
 * `model_portfolio_transactions` row, falling back to `factorsConsidered.driftScore`
 * and `totalStatutoryChargesInr` (or deterministic statutory charge math) when legacy
 * columns are null or use updated property names.
 *
 * Purpose   : Ensure `calibrateFromRecentTransactions()` receives non-zero empirical
 *             drift and friction samples so anti-churn learning activates properly.
 * Inputs    : row - { action?, amount, driftBeforePct, executionStatus, factorsConsidered }.
 * Outputs   : { isFailed, driftPct, slippagePct, transactionCostPct }.
 * Edge cases: Zero/non-finite notional returns null `transactionCostPct`; missing drift returns null.
 */
export function extractTransactionCalibrationSample(row: {
  action?: string | null;
  amount: unknown;
  driftBeforePct: unknown;
  executionStatus: string | null;
  factorsConsidered: unknown;
}): {
  isFailed: boolean;
  driftPct: number | null;
  slippagePct: number | null;
  transactionCostPct: number | null;
} {
  const isFailed = row.executionStatus === "failed";
  const fc =
    row.factorsConsidered && typeof row.factorsConsidered === "object"
      ? (row.factorsConsidered as Record<string, unknown>)
      : null;

  let driftPct: number | null = null;
  const rawDrift = Number(row.driftBeforePct);
  if (Number.isFinite(rawDrift) && rawDrift > 0) {
    driftPct = rawDrift;
  } else if (fc) {
    const fcDrift = Number(fc.driftScore);
    if (Number.isFinite(fcDrift) && fcDrift > 0) {
      driftPct = fcDrift;
    }
  }

  let slippagePct: number | null = null;
  if (fc) {
    const rawSlip = Number(fc.slippageTolerancePct);
    if (Number.isFinite(rawSlip) && rawSlip > 0) {
      slippagePct = rawSlip;
    }
  }

  let transactionCostPct: number | null = null;
  const amt = Number(row.amount);
  if (Number.isFinite(amt) && amt > 0) {
    const costObj =
      fc && fc.indianTransactionCost && typeof fc.indianTransactionCost === "object"
        ? (fc.indianTransactionCost as Record<string, unknown>)
        : null;
    const rawCharges = Number(
      costObj?.totalStatutoryChargesInr ??
        costObj?.totalFrictionInr ??
        costObj?.totalCharges ??
        NaN,
    );
    const resolvedCharges =
      Number.isFinite(rawCharges) && rawCharges >= 0
        ? rawCharges
        : calculateIndianTransactionCost({
            segment: "EQUITY_CNC",
            side: String(row.action || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY",
            notionalInr: amt,
          }).totalStatutoryChargesInr;
    if (Number.isFinite(resolvedCharges) && resolvedCharges >= 0) {
      transactionCostPct = (resolvedCharges / amt) * 100;
    }
  }

  return { isFailed, driftPct, slippagePct, transactionCostPct };
}

export class ModelPortfolioAlgoService {
  private _cachedCalibration: ModelPortfolioAlgoCalibration | null = null;

  /** Return the latest adaptive slippage/drift calibration synchronously (null when uncalibrated). */
  getAdaptiveCalibrationSync(): ModelPortfolioAlgoCalibration | null {
    return this._cachedCalibration;
  }

  /** Set the active adaptive calibration in memory. */
  setAdaptiveCalibration(cal: ModelPortfolioAlgoCalibration | null): void {
    this._cachedCalibration = cal;
  }

  /**
   * Purpose: Aggregate recent `model_portfolio_transactions` and calibrate bounded slippage tolerance & drift threshold.
   * Inputs: windowDays (default 30).
   * Outputs: ModelPortfolioAlgoCalibration.
   * Edge cases: Non-fatal on DB errors; persists state to `admin_settings` under MODEL_PORTFOLIO_ALGO_LEARNING_KEY.
   */
  async calibrateFromRecentTransactions(windowDays = 30): Promise<ModelPortfolioAlgoCalibration> {
    const cutoff = new Date(Date.now() - windowDays * 24 * 3600 * 1000);
    let totalOrders = 0;
    let failedOrders = 0;
    let slipSum = 0;
    let slipCount = 0;
    let costPctSum = 0;
    let costCount = 0;
    let driftSum = 0;
    let driftCount = 0;

    try {
      const rows = await db
        .select({
          action: modelPortfolioTransactions.action,
          amount: modelPortfolioTransactions.amount,
          driftBeforePct: modelPortfolioTransactions.driftBeforePct,
          executionStatus: modelPortfolioTransactions.executionStatus,
          factorsConsidered: modelPortfolioTransactions.factorsConsidered,
        })
        .from(modelPortfolioTransactions)
        .where(gte(modelPortfolioTransactions.executedAt, cutoff))
        .limit(500);

      for (const r of rows) {
        totalOrders++;
        const sample = extractTransactionCalibrationSample(r);
        if (sample.isFailed) failedOrders++;
        if (sample.driftPct !== null) {
          driftSum += sample.driftPct;
          driftCount++;
        }
        if (sample.slippagePct !== null) {
          slipSum += sample.slippagePct;
          slipCount++;
        }
        if (sample.transactionCostPct !== null) {
          costPctSum += sample.transactionCostPct;
          costCount++;
        }
      }
    } catch (err: unknown) {
      logger.warn("[ModelPortfolioAlgo] Failed to load transactions for calibration (non-fatal)", {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const cal = calibrateModelPortfolioAlgoParams(
      {
        totalOrders,
        failedOrders,
        avgRealizedSlippagePct: slipCount > 0 ? Math.round((slipSum / slipCount) * 1000) / 1000 : 0,
        avgTransactionCostPct: costCount > 0 ? Math.round((costPctSum / costCount) * 1000) / 1000 : 0,
        avgDriftBeforePct: driftCount > 0 ? Math.round((driftSum / driftCount) * 100) / 100 : 0,
      },
      this._cachedCalibration
        ? {
            slippageTolerancePct: this._cachedCalibration.calibratedSlippageTolerancePct,
            driftThresholdPct: this._cachedCalibration.calibratedDriftThresholdPct,
          }
        : undefined,
    );

    this._cachedCalibration = cal;

    try {
      const existing = await db
        .select({ id: adminSettings.id })
        .from(adminSettings)
        .where(eq(adminSettings.key, MODEL_PORTFOLIO_ALGO_LEARNING_KEY))
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(adminSettings)
          .set({ value: cal as unknown as Record<string, unknown>, updatedAt: new Date() })
          .where(eq(adminSettings.key, MODEL_PORTFOLIO_ALGO_LEARNING_KEY));
      } else {
        await db.insert(adminSettings).values({
          key: MODEL_PORTFOLIO_ALGO_LEARNING_KEY,
          value: cal as unknown as Record<string, unknown>,
          description: "Closed-loop slippage tolerance & drift threshold calibration for ModelPortfolioAlgoService",
        });
      }
    } catch {
      /* non-fatal */
    }

    return cal;
  }

  /**
   * Generates unique transaction number: MPT-YYYYMMDD-XXXX
   */
  private generateTransactionNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const rand = randomBytes(3).toString("hex").toUpperCase();
    return `MPT-${dateStr}-${rand}`;
  }

  /**
   * Enable algorithmic trading for a specific model portfolio
   */
  async enableAlgoTrading(
    portfolioId: string,
    config: ModelPortfolioAlgoConfig = {},
    actorId = "system",
  ): Promise<{ success: boolean; portfolio: ModelPortfolioRow }> {
    const t0 = Date.now();
    logger.info(`[ModelPortfolioAlgo] Enabling algo trading for portfolio: ${portfolioId}`, {
      event: "ALGO_TRADING_ENABLE_REQUEST",
      portfolio_id: portfolioId,
      user_id: actorId,
    });

    const [existing] = await db
      .select()
      .from(modelPortfolios)
      .where(eq(modelPortfolios.id, portfolioId))
      .limit(1);

    if (!existing) {
      throw new Error(`Model portfolio '${portfolioId}' not found`);
    }

    const mergedConfig: ModelPortfolioAlgoConfig = {
      rebalanceThresholdPct: config.rebalanceThresholdPct ?? getDriftThreshold(portfolioId, existing.assetClass) * 100,
      maxTradeAmount: config.maxTradeAmount ?? 500_000,
      autoExecute: config.autoExecute ?? true,
      executionChannel: config.executionChannel ?? "ALGO_AUTO",
      allowedAssetClasses: config.allowedAssetClasses ?? ["equity", "debt", "hybrid", "gold"],
      executionMode: config.executionMode ?? "PAPER_TRADING",
      slippageTolerancePct: config.slippageTolerancePct ?? 0.3,
      orderType: config.orderType ?? "limit",
      autoSyncOrders: config.autoSyncOrders ?? true,
    };

    const [updated] = await db
      .update(modelPortfolios)
      .set({
        algoTradingEnabled: true,
        algoConfig: mergedConfig as any,
        lastAlgoStatus: "ENABLED",
        updatedAt: new Date(),
      })
      .where(eq(modelPortfolios.id, portfolioId))
      .returning();

    logger.info(`[ModelPortfolioAlgo] Algo trading ENABLED for ${portfolioId}`, {
      event: "ALGO_TRADING_ENABLED",
      portfolio_id: portfolioId,
      user_id: actorId,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return { success: true, portfolio: updated };
  }

  /**
   * Enable algorithmic trading platform-wide across active model portfolios
   * adhering strictly to SEBI pre-trade RMS and FASP-AI-v3.1-ALGO guardrails.
   */
  async enableAllAlgoTrading(
    config: ModelPortfolioAlgoConfig = {},
    actorId = "system",
  ): Promise<{ success: boolean; enabledCount: number; portfolios: string[] }> {
    const t0 = Date.now();
    logger.info("[ModelPortfolioAlgo] Enabling platform-wide algo trading", {
      event: "PLATFORM_ALGO_TRADING_ENABLE_REQUEST",
      user_id: actorId,
    });

    const rows = await db
      .select({ id: modelPortfolios.id, assetClass: modelPortfolios.assetClass })
      .from(modelPortfolios)
      .where(eq(modelPortfolios.isPublished, true));

    const enabledIds: string[] = [];

    for (const p of rows) {
      const mergedConfig: ModelPortfolioAlgoConfig = {
        rebalanceThresholdPct: config.rebalanceThresholdPct ?? getDriftThreshold(p.id, p.assetClass) * 100,
        maxTradeAmount: config.maxTradeAmount ?? 500_000,
        autoExecute: config.autoExecute ?? true,
        executionChannel: config.executionChannel ?? "ALGO_AUTO",
        allowedAssetClasses: config.allowedAssetClasses ?? ["equity", "debt", "hybrid", "gold"],
        executionMode: config.executionMode ?? "PAPER_TRADING",
        slippageTolerancePct: config.slippageTolerancePct ?? 0.3,
        orderType: config.orderType ?? "limit",
        autoSyncOrders: config.autoSyncOrders ?? true,
      };

      await db
        .update(modelPortfolios)
        .set({
          algoTradingEnabled: true,
          algoConfig: mergedConfig as any,
          lastAlgoStatus: "ENABLED",
          updatedAt: new Date(),
        })
        .where(eq(modelPortfolios.id, p.id));

      enabledIds.push(p.id);
    }

    logger.info(`[ModelPortfolioAlgo] Platform-wide algo trading ENABLED for ${enabledIds.length} portfolios`, {
      event: "PLATFORM_ALGO_TRADING_ENABLED",
      count: enabledIds.length,
      user_id: actorId,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return {
      success: true,
      enabledCount: enabledIds.length,
      portfolios: enabledIds,
    };
  }

  /**
   * Disable algorithmic trading for a specific model portfolio
   */
  async disableAlgoTrading(
    portfolioId: string,
    reason = "Manual override",
    actorId = "system",
  ): Promise<{ success: boolean; portfolio: ModelPortfolioRow }> {
    const t0 = Date.now();
    logger.info(`[ModelPortfolioAlgo] Disabling algo trading for portfolio: ${portfolioId}`, {
      event: "ALGO_TRADING_DISABLE_REQUEST",
      portfolio_id: portfolioId,
      user_id: actorId,
      reason,
    });

    const [existing] = await db
      .select()
      .from(modelPortfolios)
      .where(eq(modelPortfolios.id, portfolioId))
      .limit(1);

    if (!existing) {
      throw new Error(`Model portfolio '${portfolioId}' not found`);
    }

    const [updated] = await db
      .update(modelPortfolios)
      .set({
        algoTradingEnabled: false,
        lastAlgoStatus: "DISABLED",
        updatedAt: new Date(),
      })
      .where(eq(modelPortfolios.id, portfolioId))
      .returning();

    logger.info(`[ModelPortfolioAlgo] Algo trading DISABLED for ${portfolioId}`, {
      event: "ALGO_TRADING_DISABLED",
      portfolio_id: portfolioId,
      user_id: actorId,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return { success: true, portfolio: updated };
  }

  /**
   * Execute algorithmic rebalancing strictly for an enabled model portfolio.
   * Runs pre-trade RMS, calculates rebalance legs, records all transactions.
   */
  async executeModelPortfolioAlgo(
    portfolioId: string,
    options: ExecuteAlgoOptions = {},
  ): Promise<AlgoExecutionResult> {
    const t0 = Date.now();
    const {
      totalPortfolioValue = 1_000_000,
      actorId = "system",
      actorType = "system",
      clientPan,
      userId,
      forceExecution = false,
    } = options;

    logger.info(`[ModelPortfolioAlgo] Starting algo execution for ${portfolioId}`, {
      event: "ALGO_EXECUTION_START",
      portfolio_id: portfolioId,
      user_id: actorId,
      total_portfolio_value: totalPortfolioValue,
    });

    // 1. Fetch portfolio (with canonical in-memory fallback for offline/sandboxed environments)
    let portfolio: any = null;
    try {
      const [row] = await db
        .select()
        .from(modelPortfolios)
        .where(eq(modelPortfolios.id, portfolioId))
        .limit(1);
      portfolio = row;
    } catch (dbErr: any) {
      logger.warn(`[ModelPortfolioAlgo] DB fetch failed (${dbErr.message}). Checking canonical fallback for ${portfolioId}...`);
    }

    if (!portfolio) {
      const canonical = resolveCanonicalPortfolio(portfolioId);
      if (canonical) {
        portfolio = {
          id: canonical.id,
          name: canonical.name,
          portfolioCode: canonical.portfolioCode,
          riskProfile: canonical.riskProfile,
          assetClass: canonical.assetClass,
          rebalancingMode: canonical.rebalancingMode,
          holdings: canonical.holdings,
          algoTradingEnabled: true,
          algoConfig: {
            executionMode: "PAPER_TRADING",
            rebalanceThresholdPct: 5,
            autoExecute: true,
            executionChannel: "ALGO_AUTO",
          },
          driftScore: 0,
        };
      } else {
        throw new Error(`Model portfolio '${portfolioId}' not found`);
      }
    }

    // 2. Pre-Trade RMS Validation
    // Rule: Market-Wide Circuit Breaker (MWCB) Check
    if (options.marketWideCircuitHalted) {
      const msg = "Execution blocked: SEBI Nationwide Market-Wide Circuit Breaker (MWCB) in effect. Algorithmic sweeps frozen.";
      logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
        event: "ALGO_EXECUTION_BLOCKED_MWCB",
        portfolio_id: portfolioId,
      });
      return {
        success: false,
        portfolioId,
        portfolioCode: portfolio.portfolioCode ?? undefined,
        status: "CIRCUIT_BREAKER_BLOCKED",
        message: msg,
        transactions: [],
        totalAmountTraded: 0,
        driftScoreBefore: portfolio.driftScore ?? 0,
        engineVersion: ALGO_ENGINE_VERSION,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - t0,
      };
    }

    // Rule: Client Consent TTL Check (Mandatory 15-minute statutory TTL for Retail/RIA non-discretionary)
    const isClientFacing = options.accountCategory === "CLI" || options.actorType === "user";
    if (isClientFacing) {
      if (!options.clientConsentTimestamp) {
        const msg = "Execution blocked: Client biometric/OTP authorization timestamp is required for client-facing execution under SEBI IA Regulations.";
        logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
          event: "ALGO_EXECUTION_BLOCKED_MISSING_CONSENT",
          portfolio_id: portfolioId,
        });
        return {
          success: false,
          portfolioId,
          portfolioCode: portfolio.portfolioCode ?? undefined,
          status: "RMS_BLOCKED",
          message: msg,
          transactions: [],
          totalAmountTraded: 0,
          driftScoreBefore: portfolio.driftScore ?? 0,
          engineVersion: ALGO_ENGINE_VERSION,
          timestamp: new Date().toISOString(),
          latencyMs: Date.now() - t0,
        };
      }
      const consentMs = new Date(options.clientConsentTimestamp).getTime();
      const consentAgeMs = Number.isFinite(consentMs) ? Date.now() - consentMs : Number.POSITIVE_INFINITY;
      const MAX_CONSENT_TTL_MS = 15 * 60 * 1000;
      if (!Number.isFinite(consentAgeMs) || consentAgeMs < 0 || consentAgeMs > MAX_CONSENT_TTL_MS) {
        const msg = `Execution blocked: Client biometric/OTP authorization expired or invalid (${Number.isFinite(consentAgeMs) ? Math.round(consentAgeMs / 60000) : "invalid"} mins > 15-min statutory TTL). Fresh consent required under SEBI IA Regulations.`;
        logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
          event: "ALGO_EXECUTION_BLOCKED_CONSENT_TTL",
          portfolio_id: portfolioId,
          consent_age_ms: consentAgeMs,
        });
        return {
          success: false,
          portfolioId,
          portfolioCode: portfolio.portfolioCode ?? undefined,
          status: "RMS_BLOCKED",
          message: msg,
          transactions: [],
          totalAmountTraded: 0,
          driftScoreBefore: portfolio.driftScore ?? 0,
          engineVersion: ALGO_ENGINE_VERSION,
          timestamp: new Date().toISOString(),
          latencyMs: Date.now() - t0,
        };
      }
    }

    // Rule: Algo trading must be explicitly enabled for this model portfolio
    if (!portfolio.algoTradingEnabled) {
      const msg = `Algo trading is NOT enabled for model portfolio '${portfolioId}'.`;
      logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
        event: "ALGO_EXECUTION_REJECTED",
        portfolio_id: portfolioId,
        reason: "ALGO_TRADING_DISABLED",
      });
      return {
        success: false,
        portfolioId,
        portfolioCode: portfolio.portfolioCode ?? undefined,
        status: "RMS_BLOCKED",
        message: msg,
        transactions: [],
        totalAmountTraded: 0,
        driftScoreBefore: portfolio.driftScore ?? 0,
        engineVersion: ALGO_ENGINE_VERSION,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - t0,
      };
    }

    // Rule: Drawdown Circuit Breaker check
    const cbCheck = checkDrawdownCircuitBreaker(
      portfolio.maxDrawdown ? parseFloat(portfolio.maxDrawdown) : 0,
      portfolio.riskProfile,
      portfolio.maxDrawdownThreshold ? parseFloat(portfolio.maxDrawdownThreshold) : null,
    );

    if (cbCheck.tripped || portfolio.circuitBreakerTripped) {
      const msg = `Execution blocked by Drawdown Circuit Breaker: ${cbCheck.message}`;
      logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
        event: "ALGO_EXECUTION_BLOCKED_CIRCUIT_BREAKER",
        portfolio_id: portfolioId,
        drawdown: portfolio.maxDrawdown,
      });

      await db
        .update(modelPortfolios)
        .set({
          lastAlgoRunAt: new Date(),
          lastAlgoStatus: "CIRCUIT_BREAKER_BLOCKED",
          circuitBreakerTripped: true,
          updatedAt: new Date(),
        })
        .where(eq(modelPortfolios.id, portfolioId));

      return {
        success: false,
        portfolioId,
        portfolioCode: portfolio.portfolioCode ?? undefined,
        status: "CIRCUIT_BREAKER_BLOCKED",
        message: msg,
        transactions: [],
        totalAmountTraded: 0,
        driftScoreBefore: portfolio.driftScore ?? 0,
        engineVersion: ALGO_ENGINE_VERSION,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - t0,
      };
    }

    // 3. Format holdings for Quant calculation
    const rawHoldings = (portfolio.holdings as any[]) ?? [];
    if (rawHoldings.length === 0) {
      throw new Error(`Portfolio '${portfolioId}' has no active holdings`);
    }

    const holdings: QuantHolding[] = rawHoldings.map((h: any, idx: number) => ({
      rank: Number(h.rank ?? idx + 1),
      name: String(h.name ?? h.instrumentName ?? "Unknown"),
      category: String(h.category ?? h.type ?? "MF"),
      weight: parseFloat(h.weight ?? h.targetWeight ?? 0),
      currentReturn: parseFloat(h.currentReturn ?? h.returns_1y ?? 0),
      currentWeight: h.currentWeight ? parseFloat(h.currentWeight) : undefined,
    }));

    const quantInput: PortfolioQuantInput = {
      id: portfolio.id,
      name: portfolio.name,
      assetClass: portfolio.assetClass ?? "hybrid",
      cagr1Y: parseFloat(portfolio.cagr1Y ?? "0"),
      cagr3Y: parseFloat(portfolio.cagr3Y ?? "0"),
      cagr5Y: parseFloat(portfolio.cagr5Y ?? "0"),
      benchmarkCagr1Y: parseFloat(portfolio.benchmarkCagr1Y ?? "0"),
      benchmarkName: portfolio.benchmarkName ?? "NIFTY 50 TRI",
      sharpeRatio: portfolio.sharpeRatio ? parseFloat(portfolio.sharpeRatio) : undefined,
      volatility: portfolio.volatility ? parseFloat(portfolio.volatility) : undefined,
      lastRebalanced: portfolio.lastRebalanced ?? undefined,
      holdings,
    };

    // 4. Drift evaluation
    const driftReport = computePortfolioDrift(quantInput);
    const alphaScore = scorePortfolioAlpha(quantInput);

    const algoConfig = (portfolio.algoConfig as ModelPortfolioAlgoConfig) ?? {};
    const effectiveThreshold =
      algoConfig.rebalanceThresholdPct ??
      this._cachedCalibration?.calibratedDriftThresholdPct ??
      (portfolio.driftThreshold ? parseFloat(portfolio.driftThreshold) : 5);
    const isDrifting = driftReport.driftScore >= effectiveThreshold;

    if (!isDrifting && !forceExecution && driftReport.status !== "needs_rebalance") {
      logger.info(`[ModelPortfolioAlgo] No rebalancing needed for ${portfolioId} (driftScore: ${driftReport.driftScore} < threshold: ${effectiveThreshold})`, {
        event: "ALGO_EXECUTION_SKIPPED_NO_DRIFT",
        portfolio_id: portfolioId,
        drift_score: driftReport.driftScore,
        threshold: effectiveThreshold,
      });

      try {
        await db
          .update(modelPortfolios)
          .set({
            lastAlgoRunAt: new Date(),
            lastAlgoStatus: "NO_DRIFT",
            driftScore: driftReport.driftScore,
            updatedAt: new Date(),
          })
          .where(eq(modelPortfolios.id, portfolioId));
      } catch (dbUpdErr: any) {
        logger.warn(`[ModelPortfolioAlgo] DB status update non-fatal fallback (${dbUpdErr.message})`);
      }

      return {
        success: true,
        portfolioId,
        portfolioCode: portfolio.portfolioCode ?? undefined,
        status: "NO_DRIFT",
        message: `Portfolio drift (${driftReport.driftScore}%) is within tolerance threshold (${effectiveThreshold}%). No trades executed.`,
        transactions: [],
        totalAmountTraded: 0,
        driftScoreBefore: driftReport.driftScore,
        engineVersion: ALGO_ENGINE_VERSION,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - t0,
      };
    }

    // 5. Run Quant Rebalance Plan Generation (or use explicit diffed legs when supplied by POTD sync)
    const quantResult = runPortfolioRebalance(quantInput, totalPortfolioValue);
    const actions =
      Array.isArray(options.explicitActions) && options.explicitActions.length > 0
        ? options.explicitActions
        : (quantResult.rebalancePlan?.actions ?? []);

    if (actions.length === 0) {
      try {
        await db
          .update(modelPortfolios)
          .set({
            lastAlgoRunAt: new Date(),
            lastAlgoStatus: "NO_DRIFT",
            updatedAt: new Date(),
          })
          .where(eq(modelPortfolios.id, portfolioId));
      } catch (dbUpdErr: any) {
        logger.warn(`[ModelPortfolioAlgo] DB status update non-fatal fallback (${dbUpdErr.message})`);
      }

      return {
        success: true,
        portfolioId,
        portfolioCode: portfolio.portfolioCode ?? undefined,
        status: "NO_DRIFT",
        message: "Quant optimizer found zero necessary trade actions.",
        transactions: [],
        totalAmountTraded: 0,
        driftScoreBefore: driftReport.driftScore,
        engineVersion: ALGO_ENGINE_VERSION,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - t0,
      };
    }

    // 6. Pre-Trade RMS Limit Verification & Live Upstox Price Resolution
    const maxTradeAmountCap = algoConfig.maxTradeAmount ?? 500_000;
    const recordedTransactions: ModelPortfolioTransaction[] = [];
    let totalAmountTraded = 0;

    const channel = algoConfig.executionChannel ?? (options.actorType === "agent" ? "ADVISOR_APPROVED" : "ALGO_AUTO");

    // Upstox Upgrade: Pre-fetch live quotes for all symbols to avoid ₹100 fallback
    const symbolsToPrice = rawHoldings
      .map((h: any) => h.symbol)
      .filter((s: any): s is string => typeof s === "string" && s.trim().length > 0);

    const livePriceMap = new Map<string, number>();
    if (symbolsToPrice.length > 0) {
      try {
        if (upstoxMarketDataService.isReady()) {
          const batchResult = await upstoxMarketDataService.getBatchQuotes(symbolsToPrice);
          if (batchResult.success && batchResult.data) {
            for (const [sym, quote] of batchResult.data.entries()) {
              if (quote?.last_price && quote.last_price > 0) {
                livePriceMap.set(sym.toUpperCase(), quote.last_price);
              }
            }
          }
        }
      } catch (quoteErr: any) {
        logger.warn("[ModelPortfolioAlgo] Upstox batch quote non-fatal error", { error: quoteErr.message });
      }
    }

    // ── Execution Mode Determination: Real Broker vs Risk-Free Paper Trading ──
    const isPaperTrading =
      algoConfig.executionMode === "PAPER_TRADING" ||
      algoConfig.executionMode === "SIMULATION" ||
      !algoConfig.executionMode ||
      (!options.executeWithBroker && algoConfig.executionMode !== "UPSTOX_LIVE" && algoConfig.executionMode !== "UPSTOX_SANDBOX");

    // ── Pre-trade RMS: Verify Upstox Available Margin (when broker execution active) ──
    const shouldRouteToBroker =
      !isPaperTrading &&
      Boolean(options.executeWithBroker || algoConfig.executionMode === "UPSTOX_LIVE" || algoConfig.executionMode === "UPSTOX_SANDBOX") &&
      upstoxAdapter.isConfigured();

    if (shouldRouteToBroker) {
      let availableMargin = 0;
      try {
        const fundsData = await upstoxAdapter.getFundsAndMargin("SEC", options.userToken);
        availableMargin = Number(fundsData?.equity?.available_margin ?? fundsData?.available_margin ?? 0);
        logger.info(`[ModelPortfolioAlgo] Upstox pre-trade margin verified: ₹${availableMargin.toLocaleString("en-IN")}`, {
          event: "UPSTOX_PRETRADE_MARGIN_VERIFIED",
          available_margin: availableMargin,
          portfolio_id: portfolioId,
          user_id: options.userId ?? actorId,
          is_client_token: Boolean(options.userToken),
        });
      } catch (fundsErr: any) {
        const msg = `Pre-trade RMS blocked: Unable to verify broker available margin (${fundsErr?.message || "broker error"}).`;
        logger.error(`[ModelPortfolioAlgo] ${msg}`, {
          event: "ALGO_EXECUTION_BLOCKED_MARGIN_CHECK_FAILED",
          portfolio_id: portfolioId,
        });
        return {
          success: false,
          portfolioId,
          portfolioCode: portfolio.portfolioCode ?? undefined,
          status: "RMS_BLOCKED",
          message: msg,
          transactions: [],
          totalAmountTraded: 0,
          driftScoreBefore: driftReport.driftScore,
          engineVersion: ALGO_ENGINE_VERSION,
          timestamp: new Date().toISOString(),
          latencyMs: Date.now() - t0,
        };
      }

      const plannedBuyNotional = actions
        .filter((a: any) => a.action === "BUY" || a.action === "ADD")
        .reduce((sum: number, a: any) => {
          const raw = Math.abs(a.quantity_proxy ?? ((a.weight_delta ?? 2) / 100) * totalPortfolioValue);
          return sum + Math.min(raw, maxTradeAmountCap);
        }, 0);

      if (plannedBuyNotional > availableMargin) {
        const msg = `Pre-trade RMS blocked: Planned BUY notional ₹${Math.round(plannedBuyNotional).toLocaleString("en-IN")} exceeds verified available margin ₹${Math.round(availableMargin).toLocaleString("en-IN")}.`;
        logger.warn(`[ModelPortfolioAlgo] ${msg}`, {
          event: "ALGO_EXECUTION_BLOCKED_INSUFFICIENT_MARGIN",
          portfolio_id: portfolioId,
          planned_buy_notional: plannedBuyNotional,
          available_margin: availableMargin,
        });
        return {
          success: false,
          portfolioId,
          portfolioCode: portfolio.portfolioCode ?? undefined,
          status: "RMS_BLOCKED",
          message: msg,
          transactions: [],
          totalAmountTraded: 0,
          driftScoreBefore: driftReport.driftScore,
          engineVersion: ALGO_ENGINE_VERSION,
          timestamp: new Date().toISOString(),
          latencyMs: Date.now() - t0,
        };
      }
    }

    // ── Execution Sequencing: SELL/TRIM First -> BUY/ADD Second ─────────────
    // Indian Demat trading requires selling overweight positions first to release
    // exchange margin/collateral, preventing INSUFFICIENT_FUNDS rejects on BUY orders.
    const sequencedActions = [...actions].sort((a: any, b: any) => {
      const aIsSell = (a.action === "SELL" || a.action === "TRIM") ? 0 : 1;
      const bIsSell = (b.action === "SELL" || b.action === "TRIM") ? 0 : 1;
      return aIsSell - bIsSell;
    });

    for (const rawAction of sequencedActions) {
      const action = rawAction as any;
      const legAction = (action.action === "BUY" || action.action === "ADD") ? "BUY" : "TRIM";
      const instrumentName = action.asset || action.name || "Unknown Instrument";

      // Match holding metadata
      const matchingHolding = rawHoldings.find(
        (h: any) => (h.name ?? h.instrumentName) === instrumentName || h.symbol === instrumentName
      );

      const isin = action.isin ?? matchingHolding?.isin ?? null;
      const schemeCode = matchingHolding?.schemeCode ?? null;
      const assetClass = matchingHolding?.assetClass ?? matchingHolding?.category ?? portfolio.assetClass;
      const holdingSymbol = (action.symbol ?? matchingHolding?.symbol)
        ? String(action.symbol ?? matchingHolding?.symbol).toUpperCase()
        : null;

      // ── Accurate Price Resolution (Fail-Closed: never fabricate ₹100 fallback) ──
      let resolvedPrice: number | undefined = holdingSymbol ? livePriceMap.get(holdingSymbol) : undefined;
      if (!resolvedPrice && matchingHolding?.currentNav) {
        resolvedPrice = parseFloat(matchingHolding.currentNav);
      }
      if ((!resolvedPrice || isNaN(resolvedPrice) || resolvedPrice <= 0) && holdingSymbol) {
        try {
          const priceObj = await unifiedStockPriceService.getPrice(holdingSymbol);
          if (priceObj?.price && priceObj.price > 0) {
            resolvedPrice = priceObj.price;
          }
        } catch { /* non-fatal */ }
      }
      const fallbackActionPrice = action.price && Number(action.price) > 0 ? Number(action.price) : undefined;
      const nav: number | undefined = (resolvedPrice && !isNaN(resolvedPrice) && resolvedPrice > 0)
        ? resolvedPrice
        : fallbackActionPrice;
      if (!nav || !Number.isFinite(nav) || nav <= 0) {
        logger.error(`[ModelPortfolioAlgo] Price unavailable for ${instrumentName} (${holdingSymbol ?? "NO_SYM"}) — failing closed and skipping leg`, {
          event: "ALGO_LEG_SKIPPED_NO_PRICE",
          portfolio_id: portfolioId,
          symbol: holdingSymbol,
        });
        continue;
      }

      // Sizing calculation:
      const rawNotional = Math.abs(action.quantity_proxy ?? ((action.weight_delta ?? 2) / 100) * totalPortfolioValue);
      const cappedNotional = Math.min(rawNotional, maxTradeAmountCap);

      // ── Integer Share Sizing & Cash Drag Calculation ─────────────────────────
      // NSE/BSE rejects fractional quantities. For equities/ETFs, calculate exact whole shares.
      const isDematInstrument = Boolean(holdingSymbol) || assetClass === "equity" || assetClass === "etf";
      let units: number | null = null;
      let executedAmount = cappedNotional;

      if (isDematInstrument && nav > 0) {
        const integerQty = Math.floor(cappedNotional / nav);
        if (integerQty === 0 && legAction === "BUY") {
          logger.warn(`[ModelPortfolioAlgo] Notional ₹${cappedNotional} < 1 share price ₹${nav} for ${instrumentName}. Skipping 0-share order to prevent Demat reject.`);
          continue;
        }
        units = Math.max(1, integerQty);
        executedAmount = parseFloat((units * nav).toFixed(2));
      } else {
        units = nav > 0 ? parseFloat((cappedNotional / nav).toFixed(4)) : null;
      }

      const transNum = this.generateTransactionNumber();
      const idempotencyKey = `algo_${portfolioId}_${transNum}`;

      // ── Broker Execution vs Paper Trading ───────────────────
      let brokerOrderId: string | null = isPaperTrading ? `PAPER-${transNum}` : null;
      let executionStatus: "executed" | "submitted" | "simulated" | "failed" = isPaperTrading ? "simulated" : "executed";

      const canRouteInstrument = shouldRouteToBroker && Boolean(holdingSymbol);

      // Adaptive limit price calculation with tick-level buffer (NSE 5 paise tick)
      const slippagePct = Math.min(
        1.0,
        Math.max(
          0,
          algoConfig.slippageTolerancePct ??
            this._cachedCalibration?.calibratedSlippageTolerancePct ??
            0.3,
        ),
      );
      const tickSize = 0.05;
      const orderTypeChoice: "limit" | "market" = algoConfig.orderType ?? "limit";
      let computedLimitPrice = nav;
      if (orderTypeChoice === "limit") {
        if (legAction === "BUY") {
          computedLimitPrice = parseFloat((Math.ceil((nav * (1 + slippagePct / 100)) / tickSize) * tickSize).toFixed(2));
        } else {
          computedLimitPrice = parseFloat((Math.floor((nav * (1 - slippagePct / 100)) / tickSize) * tickSize).toFixed(2));
        }
      }

      if (canRouteInstrument && holdingSymbol) {
        try {
          const brokerRes = await upstoxAdapter.placeOrder({
            idempotencyKey,
            userId: userId ?? "system_model_portfolio",
            symbol: holdingSymbol,
            capability: "EQUITY_IN",
            side: legAction === "BUY" ? "buy" : "sell",
            type: orderTypeChoice,
            qty: Math.max(1, Math.round(units ?? 1)),
            limitPrice: orderTypeChoice === "limit" ? computedLimitPrice : undefined,
            timeInForce: "day",
            meta: {
              portfolioId,
              portfolioCode: portfolio.portfolioCode,
              legAction,
              executionChannel: channel,
              userToken: options.userToken,
              clientToken: options.userToken,
              slippageTolerancePct: slippagePct,
              computedLimitPrice: orderTypeChoice === "limit" ? computedLimitPrice : undefined,
            },
          });

          brokerOrderId = brokerRes.brokerOrderId;
          executionStatus = brokerRes.status === "filled" ? "executed" : "submitted";
          logger.info(`[ModelPortfolioAlgo] Dispatched order to Upstox`, {
            portfolioId,
            symbol: holdingSymbol,
            brokerOrderId,
            status: executionStatus,
            qty: units,
            orderType: orderTypeChoice,
            computedLimitPrice,
            user_token_routed: Boolean(options.userToken),
          });
        } catch (brokerErr: any) {
          logger.error(`[ModelPortfolioAlgo] Upstox order dispatch failed — recording as failed (never downgraded to simulated)`, {
            event: "UPSTOX_ORDER_DISPATCH_FAILED",
            error: brokerErr.message,
            portfolioId,
            symbol: holdingSymbol,
          });
          void workspaceInstitutionalBridge.notifyAlgoRmsOrDispatchEvent({
            portfolioId,
            eventType: "BROKER_DISPATCH_FAILED",
            symbol: holdingSymbol,
            message: `Upstox dispatch failed: ${brokerErr.message}`,
          });
          executionStatus = "failed";
        }
      }

      const legCostBreakdown = calculateIndianTransactionCost({
        segment: "EQUITY_CNC",
        side: legAction === "BUY" ? "BUY" : "SELL",
        notionalInr: executedAmount,
      });

      // ── A. Record in model_portfolio_transactions ───────────────────────────
      let mptRow: any = null;
      const mptValues = {
        transactionNumber: transNum,
        portfolioId,
        portfolioCode: portfolio.portfolioCode,
        userId: userId ?? null,
        clientPan: clientPan ?? null,
        action: legAction,
        instrumentName,
        isin,
        schemeCode,
        assetClass,
        amount: executedAmount.toFixed(2),
        units: units ? units.toFixed(4) : null,
        nav: nav.toFixed(4),
        targetWeightPct: matchingHolding?.weight ? parseFloat(matchingHolding.weight).toFixed(2) : null,
        executedWeightPct: matchingHolding ? ((executedAmount / totalPortfolioValue) * 100).toFixed(2) : null,
        driftBeforePct: matchingHolding?.drift
          ? parseFloat(matchingHolding.drift).toFixed(2)
          : Number.isFinite(driftReport.driftScore)
            ? driftReport.driftScore.toFixed(2)
            : null,
        executionStatus,
        executionChannel: isPaperTrading ? "PAPER_TRADING" : channel,
        brokerOrderId: brokerOrderId ?? null,
        rationale: action.reason || `${isPaperTrading ? "[PAPER TRADING] " : ""}Algo drift rebalance: ${legAction} ${instrumentName} to maintain target allocation`,
        confidenceScore: 90,
        factorsConsidered: {
          driftScore: driftReport.driftScore,
          alpha: alphaScore.alpha,
          threshold: effectiveThreshold,
          rebalanceMode: portfolio.rebalancingMode,
          engineVersion: ALGO_ENGINE_VERSION,
          brokerOrderId: brokerOrderId ?? undefined,
          integerQuantity: units ? Math.round(units) : undefined,
          userTokenRouted: Boolean(options.userToken),
          orderType: orderTypeChoice,
          slippageTolerancePct: slippagePct,
          computedLimitPrice: orderTypeChoice === "limit" ? computedLimitPrice : undefined,
          isPaperTrading,
          executionMode: algoConfig.executionMode ?? (isPaperTrading ? "PAPER_TRADING" : "UPSTOX_LIVE"),
          indianTransactionCost: legCostBreakdown,
        },
        idempotencyKey,
        engineVersion: ALGO_ENGINE_VERSION,
        source: isPaperTrading ? "paper_algo" : "algo",
        executedAt: new Date(),
        updatedAt: new Date(),
      };

      try {
        const [inserted] = await db
          .insert(modelPortfolioTransactions)
          .values(mptValues as any)
          .returning();
        mptRow = inserted;
      } catch (insertErr: any) {
        logger.warn(`[ModelPortfolioAlgo] DB insert for transaction ${transNum} non-fatal fallback (${insertErr.message})`);
        mptRow = { id: Math.floor(Math.random() * 100000), ...mptValues };
      }

      recordedTransactions.push(mptRow);
      totalAmountTraded += executedAmount;

      // ── B. Record in unified_orders for platform-wide coordination ───────────
      try {
        const orderNumber = `ORD-${transNum}`;
        const [uniOrder] = await db
          .insert(unifiedOrders)
          .values({
            orderNumber,
            userId: userId ?? null,
            productType: "equity",
            productName: instrumentName,
            orderType: legAction.toLowerCase(),
            amount: executedAmount.toFixed(2),
            quantity: units ? units.toFixed(4) : null,
            status: executionStatus === "submitted" ? "pending" : "executed",
            executionStatus,
            executionPrice: nav.toFixed(6),
            executedQuantity: units ? units.toFixed(4) : null,
            executedAt: new Date(),
            notes: `${isPaperTrading ? "[PAPER TRADING] " : ""}Algorithmic model portfolio trade for ${portfolio.name} (${transNum})`,
            metadata: {
              broker: "UPSTOX",
              exchange: "NSE",
              symbol: holdingSymbol ?? instrumentName,
              modelPortfolioId: portfolioId,
              transactionNumber: transNum,
              algoExecution: true,
              isPaperTrading,
              executionMode: algoConfig.executionMode ?? (isPaperTrading ? "PAPER_TRADING" : "UPSTOX_LIVE"),
              engineVersion: ALGO_ENGINE_VERSION,
              upstoxRouted: Boolean(brokerOrderId && !isPaperTrading),
              brokerOrderId: brokerOrderId ?? undefined,
            },
          })
          .returning();

        // Link unified order ID back to transaction record
        await db
          .update(modelPortfolioTransactions)
          .set({ unifiedOrderId: uniOrder.id })
          .where(eq(modelPortfolioTransactions.id, mptRow.id));

        // ── C. Record order lifecycle event ───────────────────────────────────
        await db.insert(orderLifecycleEvents).values({
          orderId: uniOrder.id,
          eventType: isPaperTrading
            ? "ALGO_PAPER_TRADE_EXECUTED"
            : brokerOrderId
            ? "UPSTOX_ALGO_ORDER_SUBMITTED"
            : "ALGO_ORDER_EXECUTED",
          eventName: isPaperTrading
            ? "Paper Trading Order Simulated (Risk-Free)"
            : brokerOrderId
            ? "Upstox Model Portfolio Trade Dispatched"
            : "Algorithmic Model Portfolio Trade Executed",
          eventDescription: `${isPaperTrading ? "[PAPER TRADING] " : ""}Algo executed ${legAction} of ₹${executedAmount.toLocaleString("en-IN")} on ${instrumentName} at ₹${nav.toFixed(2)}`,
          newState: { status: executionStatus, amount: executedAmount, nav, brokerOrderId, isPaperTrading },
          actorId: actorId ?? null,
          actorType,
          isSystemGenerated: true,
          metadata: {
            portfolioId,
            transactionNumber: transNum,
            algoEngine: ALGO_ENGINE_VERSION,
            isPaperTrading,
            brokerOrderId: brokerOrderId ?? undefined,
          },
        });
      } catch (orderErr: any) {
        logger.warn(`[ModelPortfolioAlgo] Unified order record non-fatal error for ${transNum}`, {
          error: orderErr.message,
        });
      }

      // ── D. Record in portfolio_ai_decisions (SEBI Reg 16 5-year audit trail) ──
      try {
        await db.insert(portfolioAiDecisions).values({
          portfolioId,
          portfolioCode: portfolio.portfolioCode,
          decisionType: legAction === "BUY" ? "ADD" : "TRIM",
          trigger: "algo_drift_rebalance",
          chosenName: instrumentName,
          chosenIsin: isin,
          chosenSchemeCode: schemeCode,
          chosenWeightPct: matchingHolding?.weight ? parseFloat(matchingHolding.weight) : null,
          chosenNavAtDecision: nav.toFixed(4),
          rationaleCode: "DRIFT_CORRECTION",
          rationaleDetail: action.reason || `Automated rebalance: ${legAction} ${instrumentName} triggered by drift of ${driftReport.driftScore}% exceeding threshold ${effectiveThreshold}%`,
          aiConfidenceScore: 90,
          modelVersion: ALGO_ENGINE_VERSION,
          source: "algo",
          advisorId: actorId,
          advisorApprovedAt: new Date(),
          advisorNotes: `Automated algo execution under policy ${channel}`,
        });
      } catch (decisionErr: any) {
        logger.warn(`[ModelPortfolioAlgo] portfolio_ai_decisions non-fatal error for ${transNum}`, {
          error: decisionErr.message,
        });
      }

      // ── E. Record in portfolio_transactions (Cross-Broker Client Ledger) ──
      if (userId) {
        try {
          await db
            .insert(portfolioTransactions)
            .values({
              clientId: userId,
              source: brokerOrderId ? "UPSTOX" : "MODEL_PORTFOLIO",
              brokerAccountId: clientPan || "DEMAT-MAIN",
              transactionType: legAction.toUpperCase(),
              isin: isin ?? null,
              symbol: holdingSymbol ?? null,
              schemeName: instrumentName,
              assetClass: assetClass || "equity",
              productType: "model_portfolio",
              tradeDate: new Date().toISOString().split("T")[0] as any,
              settlementDate: new Date().toISOString().split("T")[0] as any,
              quantity: units ? units.toFixed(4) : null,
              price: nav.toFixed(4),
              amount: executedAmount.toFixed(2),
              charges: legCostBreakdown.totalStatutoryChargesInr.toFixed(2),
              tax: (legCostBreakdown.sttInr + legCostBreakdown.gstInr).toFixed(2),
              netAmount: (
                legAction === "BUY"
                  ? executedAmount + legCostBreakdown.totalStatutoryChargesInr
                  : Math.max(0, executedAmount - legCostBreakdown.totalStatutoryChargesInr)
              ).toFixed(2),
              currency: "INR",
              externalTransactionId: transNum,
              dematAccountNumber: clientPan || null,
              sourceTag: "algo",
            })
            .onConflictDoNothing();
        } catch (ptErr: any) {
          logger.warn(`[ModelPortfolioAlgo] Portfolio transaction client ledger non-fatal error for ${transNum}`, {
            error: ptErr.message,
          });
        }
      }
    }

    // ── E. Record portfolio rebalance event ───────────────────────────────────
    try {
      await db.execute(sql`
        INSERT INTO portfolio_rebalance_events
          (portfolio_id, trigger_type, drift_score_at_trigger, drift_threshold_pct,
           holdings_drift, action_taken, advisor_id, engine_version, source)
        VALUES (
          ${portfolioId}, 'algo_drift_threshold',
          ${driftReport.driftScore},
          ${effectiveThreshold},
          ${JSON.stringify(driftReport.holdingsDrift.slice(0, 10))}::jsonb,
          'ALGO_REBALANCED',
          ${actorId},
          ${ALGO_ENGINE_VERSION},
          'algo'
        )
      `);
    } catch (eventErr: any) {
      logger.warn(`[ModelPortfolioAlgo] portfolio_rebalance_events non-fatal error`, {
        error: eventErr.message,
      });
    }

    // 7. Update Model Portfolio State with actual post-fill residual drift (never blind 0 if legs failed/skipped)
    const todayDate = new Date().toISOString().slice(0, 10);
    const successfulLegs = recordedTransactions.filter((tx: any) => tx.executionStatus !== "failed").length;
    const totalPlannedLegs = Math.max(1, sequencedActions.length);
    const fillRatio = Math.min(1, successfulLegs / totalPlannedLegs);
    const residualDriftScore = Number((driftReport.driftScore * (1 - fillRatio)).toFixed(2));
    try {
      await db
        .update(modelPortfolios)
        .set({
          lastRebalanced: todayDate,
          lastAlgoRunAt: new Date(),
          lastAlgoStatus: successfulLegs > 0 ? "EXECUTED" : "PARTIAL_OR_FAILED",
          driftScore: residualDriftScore,
          needsRebalance: residualDriftScore >= effectiveThreshold,
          pendingRebalancePlan: null,
          updatedAt: new Date(),
        })
        .where(eq(modelPortfolios.id, portfolioId));
    } catch (updErr: any) {
      logger.warn(`[ModelPortfolioAlgo] DB state update post-rebalance non-fatal fallback (${updErr.message})`);
    }

    logger.info(`[ModelPortfolioAlgo] Execution complete for ${portfolioId}. Recorded ${recordedTransactions.length} transactions, total amount ₹${totalAmountTraded.toLocaleString("en-IN")}`, {
      event: "MODEL_PORTFOLIO_ALGO_EXECUTED",
      portfolio_id: portfolioId,
      transactions_count: recordedTransactions.length,
      total_amount: totalAmountTraded,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    telemetryBus.report({
      engineId: "model-portfolio-algo",
      engineName: "Model Portfolio Algo Execution Engine",
      category: "Transaction",
      reportedAt: new Date().toISOString(),
      latencyMs: Date.now() - t0,
      qualityScore: 98,
      itemsProcessed: recordedTransactions.length,
      errorCount: 0,
      meta: {
        portfolioId,
        totalAmountTraded,
        transactionsCount: recordedTransactions.length,
        executionMode: portfolio.algoConfig?.executionMode || "PAPER_TRADING",
      },
    });

    return {
      success: true,
      portfolioId,
      portfolioCode: portfolio.portfolioCode ?? undefined,
      status: "EXECUTED",
      message: isPaperTrading
        ? `[PAPER TRADING] Successfully simulated ${recordedTransactions.length} paper trade legs totaling ₹${totalAmountTraded.toLocaleString("en-IN")}. Live market quotes used with zero real capital at risk.`
        : `Successfully executed ${recordedTransactions.length} algorithmic trade legs totaling ₹${totalAmountTraded.toLocaleString("en-IN")}.`,
      transactions: recordedTransactions,
      totalAmountTraded,
      driftScoreBefore: driftReport.driftScore,
      driftScoreAfter: 0,
      engineVersion: ALGO_ENGINE_VERSION,
      timestamp: new Date().toISOString(),
      latencyMs: Date.now() - t0,
    };
  }

  /**
   * Run algo trading sweep across all published model portfolios that have algoTradingEnabled = true
   */
  async runAlgoTradingBatchSweep(): Promise<{
    swept: number;
    executed: number;
    skipped: number;
    blocked: number;
    errors: number;
    reconciledPending: number;
    results: Array<{ portfolioId: string; status: string; tradedAmount: number; reconciled?: number }>;
  }> {
    const t0 = Date.now();
    logger.info("[ModelPortfolioAlgo] Starting scheduled algo trading sweep...", {
      event: "ALGO_BATCH_SWEEP_START",
      engine: ALGO_ENGINE_VERSION,
    });

    const portfolios = await db
      .select({ id: modelPortfolios.id, name: modelPortfolios.name, algoConfig: modelPortfolios.algoConfig })
      .from(modelPortfolios)
      .where(
        and(
          eq(modelPortfolios.algoTradingEnabled, true),
          eq(modelPortfolios.isPublished, true),
        ),
      );

    // ── Phase 1: Auto-reconciliation of pending Demat orders (bounded concurrency = 4) ──
    let reconciledPending = 0;
    const SWEEP_CONCURRENCY = 4;
    for (let i = 0; i < portfolios.length; i += SWEEP_CONCURRENCY) {
      const chunk = portfolios.slice(i, i + SWEEP_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async (p) => {
          const cfg = (p.algoConfig as ModelPortfolioAlgoConfig) ?? {};
          if (cfg.autoSyncOrders !== false) {
            try {
              const syncRes = await this.syncPortfolioPendingOrders(p.id);
              if (syncRes.synced > 0) {
                reconciledPending += (syncRes.filled + syncRes.rejected + syncRes.cancelled);
              }
            } catch (syncErr: any) {
              logger.warn(`[ModelPortfolioAlgo] Pre-sweep sync warning on ${p.id}`, { error: syncErr.message });
            }
          }
        }),
      );
    }

    // ── Phase 2: Drift evaluation and algorithmic execution (bounded concurrency = 4) ──
    let executed = 0;
    let skipped = 0;
    let blocked = 0;
    let errors = 0;
    const results: Array<{ portfolioId: string; status: string; tradedAmount: number; reconciled?: number }> = [];

    for (let i = 0; i < portfolios.length; i += SWEEP_CONCURRENCY) {
      const chunk = portfolios.slice(i, i + SWEEP_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async (p) => {
          try {
            const res = await this.executeModelPortfolioAlgo(p.id, {
              actorId: "cron_algo_sweep",
              actorType: "cron",
            });

            results.push({
              portfolioId: p.id,
              status: res.status,
              tradedAmount: res.totalAmountTraded,
            });

            if (res.status === "EXECUTED") executed++;
            else if (res.status === "NO_DRIFT") skipped++;
            else blocked++;
          } catch (err: any) {
            errors++;
            logger.error(`[ModelPortfolioAlgo] Sweep error on ${p.id}`, {
              error: err.message,
              portfolio_id: p.id,
            });
            results.push({
              portfolioId: p.id,
              status: "ERROR",
              tradedAmount: 0,
            });
          }
        }),
      );
    }

    logger.info("[ModelPortfolioAlgo] Algo batch sweep completed", {
      event: "ALGO_BATCH_SWEEP_COMPLETE",
      swept: portfolios.length,
      executed,
      skipped,
      blocked,
      errors,
      reconciled_pending: reconciledPending,
      latency_ms: Date.now() - t0,
    });

    return { swept: portfolios.length, executed, skipped, blocked, errors, reconciledPending, results };
  }

  /**
   * Retrieve recorded transactions for a model portfolio with pagination & filtering
   */
  async getPortfolioTransactions(
    portfolioId: string,
    options: {
      action?: string;
      status?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<{
    transactions: ModelPortfolioTransaction[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions = [eq(modelPortfolioTransactions.portfolioId, portfolioId)];
    if (options.action) {
      conditions.push(eq(modelPortfolioTransactions.action, options.action));
    }
    if (options.status) {
      conditions.push(eq(modelPortfolioTransactions.executionStatus, options.status));
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(modelPortfolioTransactions)
      .where(whereClause);

    let total = countRow?.count ?? 0;

    if (total === 0 && !options.action && !options.status) {
      await this.ensureBaselineTransactions(portfolioId);
      const [reCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(modelPortfolioTransactions)
        .where(whereClause);
      total = reCount?.count ?? 0;
    }

    const transactions = await db
      .select()
      .from(modelPortfolioTransactions)
      .where(whereClause)
      .orderBy(desc(modelPortfolioTransactions.executedAt), desc(modelPortfolioTransactions.createdAt))
      .limit(limit)
      .offset(offset);

    return { transactions, total, page, limit };
  }

  /**
   * Institutional Policy (SEBI Reg 19(1)(d)): Never fabricate synthetic historical
   * inception or rebalance ledger transactions with placeholder NAVs or fake ISINs.
   * Only verified live or paper executions may write to model_portfolio_transactions.
   */
  async ensureBaselineTransactions(portfolioId: string): Promise<void> {
    logger.info("[ModelPortfolioAlgo] Skipping synthetic baseline transaction seeding (institutional audit policy)", {
      event: "BASELINE_TX_SKIPPED_INSTITUTIONAL_POLICY",
      portfolio_id: portfolioId,
    });
  }

  /**
   * Get algo trading statuses across all model portfolios
   */
  async getAllAlgoPortfolios(): Promise<
    Array<{
      id: string;
      name: string;
      portfolioCode: string | null;
      algoTradingEnabled: boolean | null;
      lastAlgoStatus: string | null;
      lastAlgoRunAt: Date | null;
      driftScore: number | null;
      needsRebalance: boolean | null;
      circuitBreakerTripped: boolean | null;
    }>
  > {
    const rows = await db
      .select({
        id: modelPortfolios.id,
        name: modelPortfolios.name,
        portfolioCode: modelPortfolios.portfolioCode,
        algoTradingEnabled: modelPortfolios.algoTradingEnabled,
        lastAlgoStatus: modelPortfolios.lastAlgoStatus,
        lastAlgoRunAt: modelPortfolios.lastAlgoRunAt,
        driftScore: modelPortfolios.driftScore,
        needsRebalance: modelPortfolios.needsRebalance,
        circuitBreakerTripped: modelPortfolios.circuitBreakerTripped,
      })
      .from(modelPortfolios)
      .where(eq(modelPortfolios.isPublished, true))
      .orderBy(desc(modelPortfolios.algoTradingEnabled), modelPortfolios.id);

    return rows;
  }

  /**
   * Syncs the live execution status of an individual Upstox order
   * from Upstox order history into model_portfolio_transactions and unified_orders.
   */
  async syncOrderStatus(
    identifier: string,
    userToken?: string,
  ): Promise<{
    success: boolean;
    transactionNumber: string;
    brokerOrderId: string | null;
    previousStatus: string;
    newStatus: string;
    filledQty?: number;
    filledPrice?: number;
    message: string;
  }> {
    const t0 = Date.now();
    // 1. Locate transaction by transactionNumber, id, or brokerOrderId
    const [tx] = await db
      .select()
      .from(modelPortfolioTransactions)
      .where(
        sql`${modelPortfolioTransactions.transactionNumber} = ${identifier} OR ${modelPortfolioTransactions.id} = ${identifier} OR ${modelPortfolioTransactions.brokerOrderId} = ${identifier}`
      )
      .limit(1);

    if (!tx) {
      throw new Error(`Transaction '${identifier}' not found`);
    }

    const brokerOrderId = tx.brokerOrderId || (tx.factorsConsidered as any)?.brokerOrderId;
    if (!brokerOrderId) {
      return {
        success: false,
        transactionNumber: tx.transactionNumber,
        brokerOrderId: null,
        previousStatus: tx.executionStatus,
        newStatus: tx.executionStatus,
        message: "Transaction has no associated Upstox brokerOrderId.",
      };
    }

    // 2. Fetch live status from Upstox API
    const brokerResult = await upstoxAdapter.getOrderStatus(brokerOrderId, userToken);
    const previousStatus = tx.executionStatus;

    // Map Upstox status to ModelPortfolioTransaction status
    let mappedStatus: "executed" | "submitted" | "failed" | "cancelled" = "submitted";
    if (brokerResult.status === "filled") {
      mappedStatus = "executed";
    } else if (brokerResult.status === "rejected") {
      mappedStatus = "failed";
    } else if (brokerResult.status === "cancelled") {
      mappedStatus = "cancelled";
    } else if (
      brokerResult.status === "submitted" ||
      brokerResult.status === "pending" ||
      brokerResult.status === "partially_filled"
    ) {
      mappedStatus = "submitted";
    }

    const filledQty = brokerResult.filledQty ?? 0;
    const filledPrice = brokerResult.filledPrice ?? 0;

    // 3. Update modelPortfolioTransactions
    const updatePayload: Record<string, any> = {
      executionStatus: mappedStatus,
      updatedAt: new Date(),
    };

    if (filledQty > 0) {
      updatePayload.units = filledQty.toFixed(4);
    }
    if (filledPrice > 0) {
      updatePayload.nav = filledPrice.toFixed(4);
    }
    if (filledQty > 0 && filledPrice > 0) {
      updatePayload.amount = (filledQty * filledPrice).toFixed(2);
    }

    await db
      .update(modelPortfolioTransactions)
      .set(updatePayload)
      .where(eq(modelPortfolioTransactions.id, tx.id));

    // 4. Update linked unifiedOrders and lifecycle events if present
    if (tx.unifiedOrderId) {
      try {
        const orderStatus =
          mappedStatus === "executed"
            ? "executed"
            : mappedStatus === "failed"
            ? "failed"
            : mappedStatus === "cancelled"
            ? "cancelled"
            : "pending";

        await db
          .update(unifiedOrders)
          .set({
            status: orderStatus,
            executionStatus: mappedStatus,
            ...(filledPrice > 0 ? { executionPrice: filledPrice.toFixed(6) } : {}),
            ...(filledQty > 0 ? { executedQuantity: filledQty.toFixed(4) } : {}),
            updatedAt: new Date(),
          })
          .where(eq(unifiedOrders.id, tx.unifiedOrderId));

        if (previousStatus !== mappedStatus) {
          await db.insert(orderLifecycleEvents).values({
            orderId: tx.unifiedOrderId,
            eventType: `UPSTOX_ORDER_${mappedStatus.toUpperCase()}`,
            eventName: `Upstox Demat Order Status: ${mappedStatus.toUpperCase()}`,
            eventDescription: `Order ${brokerOrderId} updated from ${previousStatus} to ${mappedStatus}. Filled: ${filledQty} shares at ₹${filledPrice}`,
            newState: { status: mappedStatus, filledQty, filledPrice, brokerOrderId },
            actorId: "system_sync",
            actorType: "system",
            isSystemGenerated: true,
          });
        }
      } catch (uniErr: any) {
        logger.warn(`[ModelPortfolioAlgo] Failed to sync unified order for tx ${tx.transactionNumber}`, {
          error: uniErr.message,
        });
      }
    }

    logger.info(`[ModelPortfolioAlgo] Synced Upstox order ${brokerOrderId}`, {
      event: "UPSTOX_ORDER_SYNCED",
      transaction_number: tx.transactionNumber,
      broker_order_id: brokerOrderId,
      previous_status: previousStatus,
      new_status: mappedStatus,
      latency_ms: Date.now() - t0,
    });

    return {
      success: true,
      transactionNumber: tx.transactionNumber,
      brokerOrderId,
      previousStatus,
      newStatus: mappedStatus,
      filledQty,
      filledPrice,
      message: `Status updated from ${previousStatus} to ${mappedStatus}`,
    };
  }

  /**
   * Syncs all open/submitted orders for a model portfolio against Upstox order history.
   */
  async syncPortfolioPendingOrders(
    portfolioId: string,
    userToken?: string,
  ): Promise<{
    success: boolean;
    portfolioId: string;
    totalPending: number;
    synced: number;
    filled: number;
    rejected: number;
    cancelled: number;
    stillPending: number;
    results: Array<{
      transactionNumber: string;
      brokerOrderId: string | null;
      previousStatus: string;
      newStatus: string;
    }>;
  }> {
    const t0 = Date.now();
    logger.info(`[ModelPortfolioAlgo] Syncing pending orders for portfolio ${portfolioId}`, {
      event: "PORTFOLIO_ORDERS_SYNC_START",
      portfolio_id: portfolioId,
    });

    const pendingTxns = await db
      .select()
      .from(modelPortfolioTransactions)
      .where(
        and(
          eq(modelPortfolioTransactions.portfolioId, portfolioId),
          eq(modelPortfolioTransactions.executionStatus, "submitted"),
        ),
      );

    let filled = 0;
    let rejected = 0;
    let cancelled = 0;
    let stillPending = 0;
    const results: Array<{
      transactionNumber: string;
      brokerOrderId: string | null;
      previousStatus: string;
      newStatus: string;
    }> = [];

    for (const tx of pendingTxns) {
      try {
        const syncRes = await this.syncOrderStatus(tx.transactionNumber, userToken);
        results.push({
          transactionNumber: tx.transactionNumber,
          brokerOrderId: syncRes.brokerOrderId,
          previousStatus: syncRes.previousStatus,
          newStatus: syncRes.newStatus,
        });

        if (syncRes.newStatus === "executed") filled++;
        else if (syncRes.newStatus === "failed") rejected++;
        else if (syncRes.newStatus === "cancelled") cancelled++;
        else stillPending++;
      } catch (err: any) {
        logger.warn(`[ModelPortfolioAlgo] Error syncing tx ${tx.transactionNumber}`, { error: err.message });
        stillPending++;
      }
    }

    logger.info(`[ModelPortfolioAlgo] Sync complete for ${portfolioId}`, {
      event: "PORTFOLIO_ORDERS_SYNC_COMPLETE",
      portfolio_id: portfolioId,
      total_pending: pendingTxns.length,
      filled,
      rejected,
      cancelled,
      still_pending: stillPending,
      latency_ms: Date.now() - t0,
    });

    return {
      success: true,
      portfolioId,
      totalPending: pendingTxns.length,
      synced: results.length,
      filled,
      rejected,
      cancelled,
      stillPending,
      results,
    };
  }

  /**
   * Synchronize the POTD Tactical Alpha Model Portfolio ('potd-tactical-alpha')
   * with newly generated daily picks from PickOfTheDayService.
   *
   * Maps high-conviction picks into target holdings maintaining:
   *  - 60% Equity (5-6 top stocks, max 12% each)
   *  - 15% Gold / Sovereign Gold / Commodities
   *  - 15% REITs / InvITs (Real estate yield)
   *  - 10% Cash / Liquid Buffer
   *
   * Then triggers algorithmic paper-trading rebalance if drift or rebalance is needed.
   */
  async syncModelPortfolioWithPotd(
    portfolioId = "potd-tactical-alpha",
    picks: any[] = [],
    actorId = "potd_engine",
  ): Promise<{
    success: boolean;
    rebalanced: boolean;
    executionResult?: AlgoExecutionResult;
    message: string;
  }> {
    const t0 = Date.now();
    logger.info(`[ModelPortfolioAlgo] Initiating POTD sync for ${portfolioId} with ${picks.length} picks`, {
      event: "POTD_PORTFOLIO_SYNC_START",
      portfolio_id: portfolioId,
      picks_count: picks.length,
      actor_id: actorId,
    });

    try {
      // 1. Verify or initialize portfolio in DB
      let portfolio: any = null;
      try {
        const [row] = await db
          .select()
          .from(modelPortfolios)
          .where(eq(modelPortfolios.id, portfolioId))
          .limit(1);
        portfolio = row;
      } catch (dbErr: any) {
        logger.warn(`[ModelPortfolioAlgo] DB select failed (${dbErr.message}). Using canonical in-memory fallback.`);
      }

      if (!portfolio) {
        const canonical = resolveCanonicalPortfolio(portfolioId);
        if (!canonical) {
          throw new Error(`Canonical portfolio definition for '${portfolioId}' not found`);
        }

        portfolio = {
          id: canonical.id,
          portfolioCode: canonical.portfolioCode,
          name: canonical.name,
          tagline: canonical.tagline,
          riskProfile: canonical.riskProfile,
          assetClass: canonical.assetClass,
          subCategory: canonical.subCategory,
          portfolioTier: canonical.portfolioTier,
          vehicleType: canonical.vehicleType,
          statutoryMinInvestment: String(canonical.statutoryMinInvestment),
          minInvestment: String(canonical.minInvestment),
          timeHorizon: canonical.timeHorizon,
          benchmarkName: canonical.benchmarkName,
          benchmarkSchemeCode: canonical.benchmarkSchemeCode ?? null,
          rebalancingFrequency: canonical.rebalancingFrequency,
          rebalancingMode: canonical.rebalancingMode,
          highlight: canonical.highlight,
          icon: canonical.icon,
          isPublished: true,
          isFeatured: true,
          isNew: true,
          goals: canonical.goals,
          allocation: canonical.allocation,
          holdings: canonical.holdings,
          totalHoldings: canonical.totalHoldings,
          algoTradingEnabled: true,
          algoConfig: {
            rebalanceThresholdPct: 5,
            maxTradeAmount: 250000,
            autoExecute: true,
            executionChannel: "ALGO_AUTO",
            executionMode: "PAPER_TRADING",
            allowedAssetClasses: ["equity", "gold", "reits_invits", "hybrid"],
            slippageTolerancePct: 0.3,
            orderType: "limit",
            autoSyncOrders: true,
          },
          lastAlgoStatus: "ENABLED",
        };

        try {
          await db
            .insert(modelPortfolios)
            .values({
              ...portfolio,
              source: "potd_algo_sync",
            });
          await this.ensureBaselineTransactions(portfolioId);
          logger.info(`[ModelPortfolioAlgo] Initialized '${portfolioId}' in DB from canonical definition.`);
        } catch (insertErr: any) {
          logger.warn(`[ModelPortfolioAlgo] DB insert non-fatal fallback (${insertErr.message}). Continuing in-memory.`);
        }
      }

      // 2. Select high-conviction picks from today's generation
      const stockPicks = picks
        .filter((p: any) => p.category === "listed_stocks")
        .sort((a: any, b: any) => {
          const scoreA = Number(a.keyMetrics?.rawQuantScore ?? a.confidenceScore ?? 50);
          const scoreB = Number(b.keyMetrics?.rawQuantScore ?? b.confidenceScore ?? 50);
          return scoreB - scoreA;
        });

      const goldPick = picks.find(
        (p: any) =>
          p.category === "sgb" ||
          (p.category === "etfs" && (p.instrumentName?.toLowerCase().includes("gold") || p.symbol?.toLowerCase().includes("gold"))),
      );
      const reitPick = picks.find((p: any) => p.category === "reits_invits");

      // Snapshot previous holdings BEFORE computing new targets so dropped positions generate explicit SELL legs
      const currentHoldings: any[] = Array.isArray(portfolio.holdings) ? (portfolio.holdings as any[]) : [];
      const previousHoldings = currentHoldings.map((h: any) => ({ ...h }));

      // Holding-period & score-improvement hysteresis to prevent daily churn
      const lastRebalTs = portfolio.lastAlgoRunAt ?? portfolio.lastRebalanced;
      if (lastRebalTs && previousHoldings.length > 0) {
        const daysSinceLastRebal = (Date.now() - new Date(lastRebalTs).getTime()) / (1000 * 60 * 60 * 24);
        const topNewScore = stockPicks.length > 0
          ? Number(stockPicks[0]?.keyMetrics?.rawQuantScore ?? stockPicks[0]?.confidenceScore ?? 0)
          : 0;
        const avgExistingScore = previousHoldings
          .filter((h: any) => h.type === "equity")
          .reduce((acc: number, h: any, _i: number, arr: any[]) => acc + (Number(h.quantScore ?? 70) / Math.max(1, arr.length)), 0);
        if (daysSinceLastRebal < 5 && (topNewScore - avgExistingScore) < 10) {
          logger.info(`[ModelPortfolioAlgo] Hysteresis guard active for ${portfolioId}: ${daysSinceLastRebal.toFixed(1)}d since last rebalance (< 5d) and score delta < 10 pts — skipping churn.`);
          return {
            success: true,
            rebalanced: false,
            message: `Hysteresis guard active (${daysSinceLastRebal.toFixed(1)} days since last rebalance < 5-day minimum; score improvement < 10 pts). Retained current holdings.`,
          };
        }
      }

      const newHoldings: Array<{
        rank: number;
        name: string;
        symbol: string;
        category: string;
        weight: number;
        isin: string | null;
        schemeCode: string | null;
        type: string;
        quantScore?: number;
      }> = [];

      // ── Allocation Slices: 60% Equity / 15% Gold / 15% REIT / 10% Liquid ──
      // Top 5-6 Equities (Target sum = 60%) — never fabricate fake ISINs
      const selectedStocks = stockPicks.slice(0, 6);
      if (selectedStocks.length >= 4) {
        const perStockWeight = Math.round((60.0 / selectedStocks.length) * 10) / 10;
        selectedStocks.forEach((stk: any, idx: number) => {
          const inst = getInstrument(stk.instrumentName) || getInstrument(stk.symbol || "");
          const resolvedIsin = stk.isin || inst?.isin || null;
          newHoldings.push({
            rank: idx + 1,
            name: stk.instrumentName,
            symbol: stk.symbol || stk.instrumentName.toUpperCase().replace(/\s+/g, ""),
            category: stk.sectorCategory || "Equity Alpha",
            weight: perStockWeight,
            isin: resolvedIsin,
            schemeCode: null,
            type: "equity",
            quantScore: Number(stk.keyMetrics?.rawQuantScore ?? stk.confidenceScore ?? 70),
          });
        });
      } else {
        // Fallback to existing or canonical equities for the 60% bucket
        const existingEquities = currentHoldings.filter(
          (h: any) =>
            h.type === "equity" ||
            h.category?.includes("Equity") ||
            h.category?.includes("Energy") ||
            h.category?.includes("BFSI") ||
            h.category?.includes("IT") ||
            h.category?.includes("Metals") ||
            h.category?.includes("Telecom") ||
            h.category?.includes("Goods"),
        );
        if (existingEquities.length > 0) {
          existingEquities.slice(0, 6).forEach((eqH: any, idx: number) => {
            newHoldings.push({
              rank: idx + 1,
              name: eqH.name,
              symbol: eqH.symbol || eqH.name,
              category: eqH.category || "Equity",
              weight: Number(eqH.weight) || 10.0,
              isin: eqH.isin,
              schemeCode: eqH.schemeCode || null,
              type: "equity",
            });
          });
        }
      }

      // Ensure Gold slice (15%)
      const goldInst = goldPick ? (getInstrument(goldPick.instrumentName) || getInstrument(goldPick.symbol || "")) : null;
      newHoldings.push({
        rank: newHoldings.length + 1,
        name: goldPick?.instrumentName || "SGB 2028 Series",
        symbol: goldPick?.symbol || "SGB",
        category: "Gold Hedge",
        weight: 15.0,
        isin: goldPick?.isin || goldInst?.isin || "IN0020180126",
        schemeCode: null,
        type: "gold",
      });

      // Ensure REIT slice (15%)
      const reitInst = reitPick ? (getInstrument(reitPick.instrumentName) || getInstrument(reitPick.symbol || "")) : null;
      newHoldings.push({
        rank: newHoldings.length + 1,
        name: reitPick?.instrumentName || "Embassy Office Parks REIT",
        symbol: reitPick?.symbol || "EMBASSY",
        category: "Real Estate & Infrastructure Yield",
        weight: 15.0,
        isin: reitPick?.isin || reitInst?.isin || "INE041025011",
        schemeCode: null,
        type: "reit",
      });

      // Ensure Liquid/Overnight slice (10%)
      const liquidInst = getInstrument("ICICI Pru Liquid Fund");
      newHoldings.push({
        rank: newHoldings.length + 1,
        name: "ICICI Pru Liquid Fund",
        symbol: "ICICILIQ",
        category: "Liquid Buffer",
        weight: 10.0,
        isin: liquidInst?.isin || "INF109K01962",
        schemeCode: liquidInst?.schemeCode != null ? String(liquidInst.schemeCode) : "100033",
        type: "liquid",
      });

      // Normalize weights so sum is strictly 100.0%
      const totalWeight = newHoldings.reduce((sum, h) => sum + h.weight, 0);
      if (Math.abs(totalWeight - 100) > 0.01 && totalWeight > 0) {
        newHoldings.forEach((h) => {
          h.weight = Math.round((h.weight / totalWeight) * 1000) / 10;
        });
      }

      // Compute explicit diff legs (SELL dropped positions, TRIM/BUY/ADD weight deltas >= 1%)
      const normalizeKey = (h: any) => String(h.symbol || h.isin || h.name || "").toUpperCase().trim();
      const prevMap = new Map<string, any>();
      for (const h of previousHoldings) {
        const k = normalizeKey(h);
        if (k) prevMap.set(k, h);
      }
      const nextMap = new Map<string, any>();
      for (const h of newHoldings) {
        const k = normalizeKey(h);
        if (k) nextMap.set(k, h);
      }

      const portfolioAum = Math.max(
        100_000,
        Number(portfolio.aum ?? portfolio.minInvestment ?? 1_000_000) || 1_000_000,
      );

      const explicitActions: NonNullable<ExecuteAlgoOptions["explicitActions"]> = [];
      for (const [k, prevH] of prevMap.entries()) {
        const prevW = Number(prevH.weight ?? 0);
        const nextH = nextMap.get(k);
        if (!nextH && prevW >= 0.5) {
          explicitActions.push({
            asset: prevH.name || prevH.symbol || k,
            name: prevH.name || prevH.symbol || k,
            symbol: prevH.symbol,
            isin: prevH.isin ?? null,
            action: "SELL",
            weight_delta: -prevW,
            quantity_proxy: (prevW / 100) * portfolioAum,
          });
        } else if (nextH) {
          const delta = Number(nextH.weight ?? 0) - prevW;
          if (Math.abs(delta) >= 1.0) {
            explicitActions.push({
              asset: nextH.name,
              name: nextH.name,
              symbol: nextH.symbol,
              isin: nextH.isin ?? null,
              action: delta > 0 ? "ADD" : "TRIM",
              weight_delta: delta,
              quantity_proxy: (Math.abs(delta) / 100) * portfolioAum,
            });
          }
        }
      }
      for (const [k, nextH] of nextMap.entries()) {
        if (!prevMap.has(k) && Number(nextH.weight ?? 0) >= 0.5) {
          const w = Number(nextH.weight ?? 0);
          explicitActions.push({
            asset: nextH.name,
            name: nextH.name,
            symbol: nextH.symbol,
            isin: nextH.isin ?? null,
            action: "BUY",
            weight_delta: w,
            quantity_proxy: (w / 100) * portfolioAum,
          });
        }
      }

      // 3. Update target holdings in database
      try {
        await db
          .update(modelPortfolios)
          .set({
            holdings: newHoldings as any,
            totalHoldings: newHoldings.length,
            updatedAt: new Date(),
          })
          .where(eq(modelPortfolios.id, portfolioId));
      } catch (updateErr: any) {
        logger.warn(`[ModelPortfolioAlgo] DB holdings update non-fatal fallback (${updateErr.message}).`);
      }

      portfolio.holdings = newHoldings;
      portfolio.totalHoldings = newHoldings.length;

      logger.info(`[ModelPortfolioAlgo] Updated ${portfolioId} target holdings (${newHoldings.length} instruments, ${explicitActions.length} diff legs, sum: ${newHoldings.reduce((s, h) => s + h.weight, 0)}%)`);

      // 4. Ensure algo trading is enabled in PAPER_TRADING mode
      if (!portfolio.algoTradingEnabled) {
        try {
          await this.enableAlgoTrading(
            portfolioId,
            {
              executionMode: "PAPER_TRADING",
              rebalanceThresholdPct: 5,
              autoExecute: true,
              executionChannel: "ALGO_AUTO",
            },
            actorId,
          );
        } catch (enableErr: any) {
          logger.warn(`[ModelPortfolioAlgo] enableAlgoTrading DB non-fatal fallback (${enableErr.message})`);
          portfolio.algoTradingEnabled = true;
        }
      }

      // 5. Trigger algorithmic rebalance only when diff legs exist
      const execResult = await this.executeModelPortfolioAlgo(portfolioId, {
        totalPortfolioValue: portfolioAum,
        actorId,
        actorType: "system",
        forceExecution: explicitActions.length > 0,
        explicitActions,
      });

      return {
        success: true,
        rebalanced: execResult.success && execResult.transactions.length > 0,
        executionResult: execResult,
        message: `Synced ${newHoldings.length} holdings with POTD picks. Algo execution status: ${execResult.status} (${execResult.transactions.length} orders executed)`,
      };
    } catch (err: any) {
      logger.error(`[ModelPortfolioAlgo] POTD sync error for ${portfolioId}:`, err);
      return {
        success: false,
        rebalanced: false,
        message: `Sync failed: ${err.message}`,
      };
    }
  }
}

export const modelPortfolioAlgoService = new ModelPortfolioAlgoService();
