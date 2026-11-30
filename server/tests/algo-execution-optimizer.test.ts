import { describe, it, expect } from "vitest";
import {
  evaluateRolloverAndTrailingStop,
  sequenceOptionBasketLegs,
  sliceOrderByFreezeLimit,
  validateAlgoDispatchGovernance,
} from "../services/algo-execution-optimizer-service";

describe("Algo Execution Optimizer & SEBI Retail Algo Governance", () => {
  it("sequences BUY hedge legs before SELL short legs for F&O and Currency option spreads", () => {
    const result = sequenceOptionBasketLegs([
      { symbol: "USDINR84.5CE", assetClass: "CURRENCY_DERIVATIVES", side: "sell", qty: 10, isOption: true, price: 0.35 },
      { symbol: "USDINR85.0CE", assetClass: "CURRENCY_DERIVATIVES", side: "buy", qty: 10, isOption: true, price: 0.15 },
    ]);

    expect(result.sequencedLegs[0].side).toBe("buy");
    expect(result.sequencedLegs[0].executionPhase).toBe(1);
    expect(result.sequencedLegs[1].side).toBe("sell");
    expect(result.sequencedLegs[1].executionPhase).toBe(2);
    expect(result.estimatedSpanSavingsPct).toBe(65);
  });

  it("sequences SELL legs before BUY legs for Equity cash rebalancing", () => {
    const result = sequenceOptionBasketLegs([
      { symbol: "RELIANCE", assetClass: "EQUITY", side: "buy", qty: 10, price: 2900 },
      { symbol: "INFY", assetClass: "EQUITY", side: "sell", qty: 20, price: 1800 },
    ]);

    expect(result.sequencedLegs[0].side).toBe("sell");
    expect(result.sequencedLegs[1].side).toBe("buy");
    expect(result.estimatedSpanSavingsPct).toBe(0);
  });

  it("auto-slices oversized orders according to exchange freeze limits", () => {
    const sliced = sliceOrderByFreezeLimit({
      symbol: "NIFTY26DECFUT",
      totalQty: 4000,
      lotSize: 75,
    });
    expect(sliced.wasSliced).toBe(true);
    expect(sliced.freezeLimit).toBe(1800);
    expect(sliced.slices.reduce((sum, s) => sum + s.qty, 0)).toBe(4000);
    expect(sliced.slices.every((s) => s.qty <= 1800)).toBe(true);
  });

  it("enforces SEBI 10 OPS threshold, static IP, and RA registration for Black-Box algos", () => {
    const noIp = validateAlgoDispatchGovernance({
      strategyType: "WHITE_BOX",
      ordersInCurrentSecond: 2,
      staticIpWhitelisted: false,
    });
    expect(noIp.allowed).toBe(false);
    expect(noIp.errorCode).toBe("STATIC_IP_NOT_WHITELISTED");

    const blackBoxNoRa = validateAlgoDispatchGovernance({
      strategyType: "BLACK_BOX",
      ordersInCurrentSecond: 1,
      staticIpWhitelisted: true,
    });
    expect(blackBoxNoRa.allowed).toBe(false);
    expect(blackBoxNoRa.errorCode).toBe("BLACK_BOX_RA_REQUIRED");

    const over10OpsNoId = validateAlgoDispatchGovernance({
      strategyType: "WHITE_BOX",
      ordersInCurrentSecond: 12,
      staticIpWhitelisted: true,
    });
    expect(over10OpsNoId.allowed).toBe(false);
    expect(over10OpsNoId.errorCode).toBe("ALGO_OPS_LIMIT_EXCEEDED");

    const valid = validateAlgoDispatchGovernance({
      strategyType: "WHITE_BOX",
      ordersInCurrentSecond: 5,
      staticIpWhitelisted: true,
    });
    expect(valid.allowed).toBe(true);
    expect(valid.algoTag).toBe("FP_WHITEBOX_RETAIL");
  });

  it("flags T-2 expiry rollover and evaluates volatility-adjusted trailing stop-loss", () => {
    const evalRes = evaluateRolloverAndTrailingStop({
      symbol: "USDINR26DECFUT",
      side: "buy",
      entryPrice: 84.1,
      currentPrice: 84.35,
      highWatermarkPrice: 84.6,
      atr: 0.15,
      atrMultiplier: 1.5,
      daysToExpiry: 2,
    });

    expect(evalRes.shouldRollover).toBe(true);
    expect(evalRes.trailingStopPrice).toBeCloseTo(84.375, 3);
    expect(evalRes.isTrailingStopTriggered).toBe(true);
    expect(evalRes.unrealizedPnlPct).toBeGreaterThan(0);
  });
});
