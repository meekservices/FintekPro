/**
 * @file algo-execution-optimizer-service.ts
 * @description Deterministic Algo Execution Alpha, Margin-Optimized Leg Sequencing,
 *              Freeze-Limit Auto-Slicing, SEBI 10 OPS & White-Box/Black-Box Governance,
 *              and T-2 Expiry Rollover / Trailing Stop-Loss Engine.
 *
 * Compliance: SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013, FintekPro GCR v1.0
 */

export const ALGO_OPTIMIZER_VERSION = "ALGO_EXEC_OPTIMIZER_v1.0.0";

export interface BasketLeg {
  symbol: string;
  assetClass: "EQUITY" | "FNO" | "CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES";
  side: "buy" | "sell";
  qty: number;
  isOption?: boolean;
  price: number;
}

export interface SequencedBasketResult {
  sequencedLegs: Array<BasketLeg & { executionPhase: 1 | 2; reason: string }>;
  estimatedSpanSavingsPct: number;
  engine_version: string;
  calculation_timestamp: string;
  formula_applied: string;
}

/**
 * Sequences multi-leg baskets for optimal margin & collateral efficiency:
 * - Multi-leg F&O / Currency Options: BUY (hedge) legs execute in Phase 1 BEFORE SELL (short) legs
 *   to unlock 60–75% SPAN margin reduction.
 * - Equity cash rebalancing: SELL/TRIM legs execute in Phase 1 BEFORE BUY/ADD legs to release collateral.
 */
export function sequenceOptionBasketLegs(legs: BasketLeg[]): SequencedBasketResult {
  const hasDerivativeOptions = legs.some(
    (l) =>
      l.assetClass === "FNO" ||
      l.assetClass === "CURRENCY_DERIVATIVES" ||
      l.assetClass === "INTEREST_RATE_DERIVATIVES" ||
      l.isOption
  );

  const sequencedLegs = [...legs]
    .map((leg) => {
      if (hasDerivativeOptions) {
        const phase: 1 | 2 = leg.side === "buy" ? 1 : 2;
        return {
          ...leg,
          executionPhase: phase,
          reason:
            phase === 1
              ? "Phase 1: Execute BUY hedge leg first for SPAN margin benefit"
              : "Phase 2: Execute SELL short leg after hedge leg fill",
        };
      }
      const phase: 1 | 2 = leg.side === "sell" ? 1 : 2;
      return {
        ...leg,
        executionPhase: phase,
        reason:
          phase === 1
            ? "Phase 1: Execute SELL/TRIM leg first to release collateral"
            : "Phase 2: Execute BUY/ADD leg with released collateral",
      };
    })
    .sort((a, b) => a.executionPhase - b.executionPhase);

  const hasBuy = legs.some((l) => l.side === "buy");
  const hasSell = legs.some((l) => l.side === "sell");
  const estimatedSpanSavingsPct = hasDerivativeOptions && hasBuy && hasSell ? 65 : 0;

  return {
    sequencedLegs,
    estimatedSpanSavingsPct,
    engine_version: ALGO_OPTIMIZER_VERSION,
    calculation_timestamp: new Date().toISOString(),
    formula_applied: hasDerivativeOptions
      ? "Derivatives Basket: BUY_HEDGE (Phase 1) -> SELL_SHORT (Phase 2)"
      : "Equity Rebalance: SELL_TRIM (Phase 1) -> BUY_ADD (Phase 2)",
  };
}

export interface CanonicalFnoContractSpec {
  symbol: string;
  lotSize: number;
  strikeStep: number;
  freezeLimit: number;
}

/**
 * Single Source of Truth (SSOT) for NSE Equity F&O, Currency Derivatives (CDS),
 * and Interest Rate Derivatives (IRD) contract specifications (lot sizes, strike intervals, freeze limits).
 */
export const CANONICAL_FNO_CONTRACT_SPECS: Readonly<Record<string, CanonicalFnoContractSpec>> = {
  NIFTY: { symbol: "NIFTY", lotSize: 75, strikeStep: 50, freezeLimit: 1800 },
  BANKNIFTY: { symbol: "BANKNIFTY", lotSize: 30, strikeStep: 100, freezeLimit: 900 },
  FINNIFTY: { symbol: "FINNIFTY", lotSize: 65, strikeStep: 50, freezeLimit: 1800 },
  MIDCPNIFTY: { symbol: "MIDCPNIFTY", lotSize: 120, strikeStep: 25, freezeLimit: 2800 },
  SENSEX: { symbol: "SENSEX", lotSize: 20, strikeStep: 100, freezeLimit: 1000 },
  USDINR: { symbol: "USDINR", lotSize: 1000, strikeStep: 0.25, freezeLimit: 10000 },
  EURINR: { symbol: "EURINR", lotSize: 1000, strikeStep: 0.25, freezeLimit: 10000 },
  GBPINR: { symbol: "GBPINR", lotSize: 1000, strikeStep: 0.25, freezeLimit: 10000 },
  JPYINR: { symbol: "JPYINR", lotSize: 1000, strikeStep: 0.25, freezeLimit: 10000 },
  "654GS2032": { symbol: "654GS2032", lotSize: 2000, strikeStep: 0.25, freezeLimit: 5000 },
  "91DTB": { symbol: "91DTB", lotSize: 2000, strikeStep: 0.25, freezeLimit: 5000 },
};

/**
 * Resolves the canonical NSE/BSE F&O contract specification for a symbol or option contract string.
 * Inputs: symbol (e.g. "NIFTY", "NIFTY261224500CE", "BANKNIFTY")
 * Outputs: CanonicalFnoContractSpec
 */
export function getCanonicalFnoContractSpec(symbol: string): CanonicalFnoContractSpec {
  const upper = symbol.toUpperCase().trim();
  // Match exact or longest prefix (so BANKNIFTY matches before NIFTY)
  const sortedKeys = Object.keys(CANONICAL_FNO_CONTRACT_SPECS).sort((a, b) => b.length - a.length);
  const matched = sortedKeys.find((k) => upper === k || upper.startsWith(k));
  if (matched) return CANONICAL_FNO_CONTRACT_SPECS[matched];
  return { symbol: upper, lotSize: 100, strikeStep: 20, freezeLimit: 5000 };
}

const EXCHANGE_FREEZE_LIMITS: Record<string, number> = Object.fromEntries(
  Object.entries(CANONICAL_FNO_CONTRACT_SPECS).map(([k, v]) => [k, v.freezeLimit]),
);

export interface SlicedOrder {
  sliceIndex: number;
  totalSlices: number;
  qty: number;
  slice: boolean;
}

/**
 * Splits an oversized order into exchange-compliant child slices based on freeze limits.
 */
export function sliceOrderByFreezeLimit(params: {
  symbol: string;
  totalQty: number;
  lotSize?: number;
}): {
  slices: SlicedOrder[];
  freezeLimit: number;
  wasSliced: boolean;
  engine_version: string;
  calculation_timestamp: string;
} {
  const upper = params.symbol.toUpperCase();
  const matchedKey = Object.keys(EXCHANGE_FREEZE_LIMITS).find((k) => upper.includes(k));
  const freezeLimit = matchedKey ? EXCHANGE_FREEZE_LIMITS[matchedKey] : 5000;
  const lotSize = Math.max(1, params.lotSize || 1);
  const maxSliceQty = Math.max(lotSize, Math.floor(freezeLimit / lotSize) * lotSize);

  const slices: SlicedOrder[] = [];
  let remaining = Math.max(1, params.totalQty);
  while (remaining > 0) {
    const chunk = Math.min(remaining, maxSliceQty);
    slices.push({
      sliceIndex: slices.length + 1,
      totalSlices: 0, // filled below
      qty: chunk,
      slice: params.totalQty > maxSliceQty,
    });
    remaining -= chunk;
  }

  for (const s of slices) {
    s.totalSlices = slices.length;
  }

  return {
    slices,
    freezeLimit,
    wasSliced: slices.length > 1,
    engine_version: ALGO_OPTIMIZER_VERSION,
    calculation_timestamp: new Date().toISOString(),
  };
}

export interface AlgoDispatchGovernanceInput {
  strategyType: "WHITE_BOX" | "BLACK_BOX";
  ordersInCurrentSecond: number;
  exchangeAlgoId?: string;
  sebiRaRegistrationNo?: string;
  staticIpWhitelisted: boolean;
}

export interface AlgoDispatchGovernanceResult {
  allowed: boolean;
  errorCode?: string;
  message?: string;
  requiresExchangeRegistration: boolean;
  algoTag: string;
}

/**
 * Enforces SEBI Retail Algo Circular (SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013):
 * - Whitelisted static IP required
 * - 10 OPS/exchange threshold (requires exchangeAlgoId above 10 OPS)
 * - BLACK_BOX strategies require valid SEBI RA registration
 */
export function validateAlgoDispatchGovernance(
  input: AlgoDispatchGovernanceInput
): AlgoDispatchGovernanceResult {
  if (!input.staticIpWhitelisted) {
    return {
      allowed: false,
      errorCode: "STATIC_IP_NOT_WHITELISTED",
      message: "Algo order blocked: originating static IP is not whitelisted with broker/exchange.",
      requiresExchangeRegistration: false,
      algoTag: "",
    };
  }

  if (input.strategyType === "BLACK_BOX" && !input.sebiRaRegistrationNo?.trim()) {
    return {
      allowed: false,
      errorCode: "BLACK_BOX_RA_REQUIRED",
      message: "Black-box proprietary algorithms require a valid SEBI Research Analyst (RA) registration.",
      requiresExchangeRegistration: true,
      algoTag: "",
    };
  }

  const exceeds10Ops = input.ordersInCurrentSecond > 10;
  if (exceeds10Ops && !input.exchangeAlgoId?.trim()) {
    return {
      allowed: false,
      errorCode: "ALGO_OPS_LIMIT_EXCEEDED",
      message: "Order rate exceeds 10 OPS/exchange; formal Exchange Algo ID registration is required.",
      requiresExchangeRegistration: true,
      algoTag: "",
    };
  }

  return {
    allowed: true,
    requiresExchangeRegistration: exceeds10Ops || input.strategyType === "BLACK_BOX",
    algoTag: input.exchangeAlgoId?.trim() || "FP_WHITEBOX_RETAIL",
  };
}

/**
 * Evaluates T-2 expiry rollover and volatility-adjusted trailing stop-loss for profit locking.
 */
export function evaluateRolloverAndTrailingStop(params: {
  symbol: string;
  side: "buy" | "sell";
  entryPrice: number;
  currentPrice: number;
  highWatermarkPrice: number;
  atr: number;
  atrMultiplier?: number;
  daysToExpiry: number;
}): {
  shouldRollover: boolean;
  rolloverReason: string;
  trailingStopPrice: number;
  isTrailingStopTriggered: boolean;
  unrealizedPnlPct: number;
  engine_version: string;
  calculation_timestamp: string;
} {
  const mult = params.atrMultiplier ?? 1.5;
  const shouldRollover = params.daysToExpiry <= 2;
  const rolloverReason = shouldRollover
    ? `Contract ${params.symbol} is T-${Math.max(0, params.daysToExpiry)} to expiry; roll to next-month series to avoid FBIL/expiry pin risk.`
    : "No rollover required (> 2 days to expiry).";

  const trailingStopPrice =
    params.side === "buy"
      ? Number((params.highWatermarkPrice - params.atr * mult).toFixed(4))
      : Number((params.highWatermarkPrice + params.atr * mult).toFixed(4));

  const isTrailingStopTriggered =
    params.side === "buy"
      ? params.currentPrice <= trailingStopPrice
      : params.currentPrice >= trailingStopPrice;

  const rawReturn =
    params.side === "buy"
      ? (params.currentPrice - params.entryPrice) / params.entryPrice
      : (params.entryPrice - params.currentPrice) / params.entryPrice;

  return {
    shouldRollover,
    rolloverReason,
    trailingStopPrice,
    isTrailingStopTriggered,
    unrealizedPnlPct: Number((rawReturn * 100).toFixed(2)),
    engine_version: ALGO_OPTIMIZER_VERSION,
    calculation_timestamp: new Date().toISOString(),
  };
}

export interface MultiLegRecoveryInput {
  basketId: string;
  phase1Status: "FILLED" | "PARTIAL" | "REJECTED" | "TIMEOUT";
  phase2Status: "FILLED" | "PARTIAL" | "REJECTED" | "TIMEOUT" | "PENDING";
  phase2Side: "buy" | "sell";
  phase2TargetPrice: number;
  phase2CurrentMarketPrice: number;
  retryAttempt: number;
  maxRetries?: number;
  /** Max allowed adverse slippage (bps) to chase Phase 2 before unwinding Phase 1 (default 25 bps) */
  maxChaseSlippageBps?: number;
  tickSize?: number;
}

export interface MultiLegRecoveryDecision {
  basketId: string;
  action: "COMPLETE" | "CHASE_PHASE_2_LIMIT" | "UNWIND_PHASE_1_HEDGE" | "ABORT_BASKET_CLEAN";
  revisedLimitPrice?: number;
  chaseSlippageBps: number;
  reason: string;
  engine_version: string;
  calculation_timestamp: string;
}

/**
 * Deterministic Multi-Leg Partial-Fill Recovery State Machine (IMC / Quadeye Atomic Basket Standard).
 * Purpose: Eliminates unhedged "legged-in" exposure when Phase 1 (BUY hedge) fills but Phase 2 (SELL leg)
 * fails, rejects, or times out — either chasing Phase 2 within a strict slippage cap or unwinding Phase 1.
 * Inputs: Phase 1 & Phase 2 fill statuses, market price vs target, retry counter, and maxChaseSlippageBps.
 * Outputs: MultiLegRecoveryDecision specifying exact recovery action and tick-aligned limit price.
 */
export function evaluateMultiLegFillRecovery(
  input: MultiLegRecoveryInput,
): MultiLegRecoveryDecision {
  const maxRetries = input.maxRetries ?? 2;
  const maxChaseSlippageBps = input.maxChaseSlippageBps ?? 25;
  const tick = input.tickSize ?? 0.05;
  const nowStr = new Date().toISOString();

  // If Phase 1 hedge failed, abort cleanly — NEVER dispatch Phase 2 naked short leg
  if (input.phase1Status === "REJECTED" || input.phase1Status === "TIMEOUT") {
    return {
      basketId: input.basketId,
      action: "ABORT_BASKET_CLEAN",
      chaseSlippageBps: 0,
      reason: `Phase 1 hedge leg ${input.phase1Status}; aborted basket cleanly without exposing naked Phase 2 leg.`,
      engine_version: ALGO_OPTIMIZER_VERSION,
      calculation_timestamp: nowStr,
    };
  }

  // Both phases filled cleanly
  if (input.phase1Status === "FILLED" && input.phase2Status === "FILLED") {
    return {
      basketId: input.basketId,
      action: "COMPLETE",
      chaseSlippageBps: 0,
      reason: "Both Phase 1 and Phase 2 legs filled cleanly.",
      engine_version: ALGO_OPTIMIZER_VERSION,
      calculation_timestamp: nowStr,
    };
  }

  // Phase 1 filled/partial, Phase 2 failed/timed-out -> evaluate slippage-capped chase vs immediate unwind
  const adverseMove =
    input.phase2TargetPrice > 0
      ? input.phase2Side === "sell"
        ? (input.phase2TargetPrice - input.phase2CurrentMarketPrice) / input.phase2TargetPrice
        : (input.phase2CurrentMarketPrice - input.phase2TargetPrice) / input.phase2TargetPrice
      : 0;
  const chaseSlippageBps = +Math.max(0, adverseMove * 10_000).toFixed(2);

  if (input.retryAttempt < maxRetries && chaseSlippageBps <= maxChaseSlippageBps) {
    const rawLimit =
      input.phase2Side === "sell"
        ? Math.max(tick, input.phase2CurrentMarketPrice - tick)
        : input.phase2CurrentMarketPrice + tick;
    const revisedLimitPrice = +(Math.round(rawLimit / tick) * tick).toFixed(2);
    return {
      basketId: input.basketId,
      action: "CHASE_PHASE_2_LIMIT",
      revisedLimitPrice,
      chaseSlippageBps,
      reason: `Phase 2 ${input.phase2Status} (attempt ${input.retryAttempt + 1}/${maxRetries}); chasing at ₹${revisedLimitPrice} within ${maxChaseSlippageBps} bps cap.`,
      engine_version: ALGO_OPTIMIZER_VERSION,
      calculation_timestamp: nowStr,
    };
  }

  return {
    basketId: input.basketId,
    action: "UNWIND_PHASE_1_HEDGE",
    chaseSlippageBps,
    reason: `Phase 2 ${input.phase2Status} exceeded chase cap (${chaseSlippageBps} bps > ${maxChaseSlippageBps} bps or retries exhausted); unwinding Phase 1 to eliminate legged exposure.`,
    engine_version: ALGO_OPTIMIZER_VERSION,
    calculation_timestamp: nowStr,
  };
}
