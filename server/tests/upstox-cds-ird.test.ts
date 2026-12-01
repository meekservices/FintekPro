import { describe, it, expect, vi, beforeEach } from "vitest";
import { upstoxAdapter } from "../services/mpal/adapters/upstoxAdapter";
import { upstoxMarketDataService } from "../services/upstox-market-data-service";
import { upstoxWsStreamingService } from "../services/upstox-ws-streaming-service";
import { investmentRouter } from "../services/mpal/core/investmentRouter";
import { CurrencyIrdStrategy } from "../services/picks/currency-ird-strategy";
import {
  buildOptionChain,
  calculateIrdHedge,
  computeBlack76Greeks,
  estimateMarginAndCharges,
  getInstitutionalDerivativesBriefPulse,
  getLiveQuoteAndBasis,
  saveExposureDeclaration,
  validateCdsIrdComplianceRules,
} from "../services/currency-ird-analytics-service";

describe("Upstox Currency & Interest Rate Derivatives (NCD_FO / BCD_FO)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("declares CURRENCY_DERIVATIVES and INTEREST_RATE_DERIVATIVES capabilities on UpstoxAdapter", () => {
    expect(upstoxAdapter.capabilities).toContain("CURRENCY_DERIVATIVES");
    expect(upstoxAdapter.capabilities).toContain("INTEREST_RATE_DERIVATIVES");
  });

  it("routes currency_derivatives and ird aliases to UPSTOX when configured", () => {
    vi.spyOn(upstoxAdapter, "isConfigured").mockReturnValue(true);
    expect(investmentRouter.resolveBrokerId("currency_derivatives", "UPSTOX")).toBe("UPSTOX");
    expect(investmentRouter.resolveBrokerId("cds", "UPSTOX")).toBe("UPSTOX");
    expect(investmentRouter.resolveBrokerId("ird", "UPSTOX")).toBe("UPSTOX");
    expect(investmentRouter.resolveBrokerId("interest_rate_futures", "UPSTOX")).toBe("UPSTOX");
  });

  it("passes through NCD_FO| and BCD_FO| instrument keys unchanged in resolveInstrumentKey", async () => {
    await expect(
      upstoxMarketDataService.resolveInstrumentKey("NCD_FO|123456", "NCD_FO")
    ).resolves.toBe("NCD_FO|123456");
    await expect(
      upstoxMarketDataService.resolveInstrumentKey("BCD_FO|789012", "BCD_FO")
    ).resolves.toBe("BCD_FO|789012");
  });

  it("verifies CDS segment activation from Upstox user profile exchanges", async () => {
    vi.spyOn(upstoxAdapter, "getProfile").mockResolvedValue({
      user_id: "TEST_UCC",
      exchanges: ["NSE", "NFO", "NCD"],
    });

    const nseCheck = await upstoxAdapter.verifyCdsSegmentEnabled("NCD_FO");
    expect(nseCheck.enabled).toBe(true);
    expect(nseCheck.enabledExchanges).toContain("NCD");

    const bseCheck = await upstoxAdapter.verifyCdsSegmentEnabled("BCD_FO");
    expect(bseCheck.enabled).toBe(false);
  });

  it("rejects CDS/IRF order with CDS_SEGMENT_NOT_ENABLED when user profile lacks CDS", async () => {
    vi.spyOn(upstoxAdapter, "verifyCdsSegmentEnabled").mockResolvedValue({
      enabled: false,
      enabledExchanges: ["NSE", "NFO"],
    });

    await expect(
      upstoxAdapter.placeOrder({
        userId: "user-123",
        symbol: "NCD_FO|123456",
        capability: "CURRENCY_DERIVATIVES",
        side: "buy",
        qty: 1,
        type: "limit",
        limitPrice: 84.5,
      })
    ).rejects.toMatchObject({
      error_code: "CDS_SEGMENT_NOT_ENABLED",
    });
  });

  it("maps NCD_FO and BCD_FO positions to CURRENCY_DERIVATIVES and INTEREST_RATE_DERIVATIVES", async () => {
    vi.spyOn(upstoxAdapter as any, "getClient").mockReturnValue({
      get: vi.fn().mockResolvedValue({
        data: {
          data: [
            {
              trading_symbol: "USDINR26DECFUT",
              instrument_token: "NCD_FO|11111",
              exchange: "NCD_FO",
              instrument_type: "FUTCUR",
              quantity: 2,
              average_price: 84.2,
              last_price: 84.5,
              pnl: 600,
            },
            {
              trading_symbol: "654GS203226DECFUT",
              instrument_token: "NCD_FO|22222",
              exchange: "NCD_FO",
              instrument_type: "FUTIRT",
              quantity: 1,
              average_price: 98.1,
              last_price: 98.4,
              pnl: 300,
            },
          ],
        },
      }),
    });

    const positions = await upstoxAdapter.getPositions("user-123");
    expect(positions).toHaveLength(2);
    expect(positions[0].assetClass).toBe("CURRENCY_DERIVATIVES");
    expect(positions[1].assetClass).toBe("INTEREST_RATE_DERIVATIVES");
  });

  it("resolves NCD_FO and BCD_FO ticks in upstoxWsStreamingService.getTick", () => {
    const ticksMap = (upstoxWsStreamingService as any).latestTicks as Map<string, any>;
    ticksMap.set("NCD_FO|USDINR26DECFUT", {
      instrumentKey: "NCD_FO|USDINR26DECFUT",
      ltp: 84.45,
      change: 0.12,
      changePercent: 0.14,
      volume: 1000,
      timestamp: Date.now(),
    });
    const tick = upstoxWsStreamingService.getTick("USDINR26DECFUT");
    expect(tick?.ltp).toBe(84.45);
    ticksMap.delete("NCD_FO|USDINR26DECFUT");
  });

  it("generates both Currency and IRD POTD picks via CurrencyIrdStrategy", async () => {
    const strategy = new CurrencyIrdStrategy();
    vi.spyOn(strategy as any, "gatherCandidates").mockResolvedValue([
      {
        symbol: "USDINR26DECFUT",
        instrumentKey: "NCD_FO|11111",
        name: "USD/INR Dec Fut",
        exchange: "NCD_FO",
        instrumentType: "FUTCUR",
        lotSize: 1,
        price: 84.5,
        isIrd: false,
      },
      {
        symbol: "654GS2032",
        instrumentKey: "NCD_FO|22222",
        name: "10Y G-Sec IRF",
        exchange: "NCD_FO",
        instrumentType: "FUTIRT",
        lotSize: 1,
        price: 99.85,
        isIrd: true,
      },
    ]);

    const picks = await strategy.generate({
      recentIds: new Set(),
      marketRegime: null,
    } as any);

    expect(Array.isArray(picks)).toBe(true);
    expect(picks).toHaveLength(2);
    expect(picks?.[0]?.category).toBe("currency_derivatives");
    expect(picks?.[0]?.exchange).toBe("NCD_FO");
    expect(picks?.[1]?.keyMetrics?.isInterestRateDerivative).toBe(true);
  });

  it("computes deterministic Black-76 Greeks and builds an indicative USDINR option chain", async () => {
    const ce = computeBlack76Greeks({
      forward: 84.45,
      strike: 84.5,
      timeYears: 30 / 365,
      riskFreeRate: 0.065,
      volatility: 0.042,
      optionType: "CE",
    });
    expect(ce.price).toBeGreaterThan(0);
    expect(ce.delta).toBeGreaterThan(0);
    expect(ce.delta).toBeLessThan(1);
    expect(ce.gamma).toBeGreaterThan(0);

    const chain = await buildOptionChain({ underlying: "USDINR", exchange: "NCD_FO" });
    expect(chain.rows.length).toBeGreaterThanOrEqual(5);
    expect(chain.pcr).toBeGreaterThan(0);
    expect(chain.engine_version).toBe("CDS_IRD_ENGINE_v1.0.0");
  });

  it("estimates SPAN + Exposure margin and statutory charges deterministically", () => {
    const margin = estimateMarginAndCharges({
      symbol: "USDINR",
      exchange: "NCD_FO",
      assetClass: "CURRENCY_DERIVATIVES",
      side: "buy",
      lots: 2,
      lotSize: 1,
      price: 84.45,
      product: "D",
    });
    expect(margin.notionalValueInr).toBeCloseTo(168900, 1);
    expect(margin.totalMarginRequiredInr).toBeGreaterThan(5000);
    expect(margin.charges.brokerageInr).toBe(20);
    expect(margin.formula_applied).toBeTruthy();
  });

  it("calculates IRD implied YTM and DV01 hedge lots for G-Sec portfolio", () => {
    const hedge = calculateIrdHedge({
      irfSymbol: "654GS2032",
      irfPrice: 99.85,
      couponPct: 6.54,
      maturityYears: 6.5,
      portfolioValueInr: 10_000_000,
      portfolioModifiedDuration: 5.2,
    });
    expect(hedge.impliedYieldPct).toBeGreaterThan(6.0);
    expect(hedge.impliedYieldPct).toBeLessThan(7.5);
    expect(hedge.portfolioDv01Inr).toBe(5200);
    expect(hedge.recommendedShortLots).toBeGreaterThan(10);
  });

  it("returns live quote and FBIL basis for CDS symbols", () => {
    const quote = getLiveQuoteAndBasis("USDINR");
    expect(quote.fbilReferenceRate).toBeGreaterThan(80);
    expect(typeof quote.basis).toBe("number");
    expect(quote.engine_version).toBe("CDS_IRD_ENGINE_v1.0.0");
  });

  it("enforces separate Currency (FINTEK-POL-SOP-CDS-2026-01) and IRD (FINTEK-POL-SOP-IRD-2026-01) SOP gates", async () => {
    // 1. Currency order without FX exposure declaration is blocked
    const unattestedCds = await validateCdsIrdComplianceRules({
      userId: "sop-test-user-1",
      symbol: "USDINR",
      assetClass: "CURRENCY_DERIVATIVES",
      qty: 5,
    });
    expect(unattestedCds.allowed).toBe(false);
    expect(unattestedCds.policyId).toBe("FINTEK-POL-SOP-CDS-2026-01");
    expect(unattestedCds.errorCode).toBe("EXPOSURE_DECLARATION_REQUIRED");

    // 2. IRD order for the same user is EXEMPT from FX exposure declaration
    const irdOrder = await validateCdsIrdComplianceRules({
      userId: "sop-test-user-1",
      symbol: "654GS2032",
      assetClass: "INTEREST_RATE_DERIVATIVES",
      qty: 5,
    });
    expect(irdOrder.allowed).toBe(true);
    expect(irdOrder.policyId).toBe("FINTEK-POL-SOP-IRD-2026-01");

    // 3. After declaring USD 50,000 exposure, 5 lots ($5,000) passes, 60 lots ($60,000) is blocked
    await saveExposureDeclaration({
      userId: "sop-test-user-2",
      exposureType: "CONTRACTED",
      purpose: "Import invoice hedging",
      declaredLimitUsd: 50_000,
    });

    const withinLimit = await validateCdsIrdComplianceRules({
      userId: "sop-test-user-2",
      symbol: "USDINR",
      assetClass: "CURRENCY_DERIVATIVES",
      qty: 5,
    });
    expect(withinLimit.allowed).toBe(true);

    const overLimit = await validateCdsIrdComplianceRules({
      userId: "sop-test-user-2",
      symbol: "USDINR",
      assetClass: "CURRENCY_DERIVATIVES",
      qty: 60,
    });
    expect(overLimit.allowed).toBe(false);
    expect(overLimit.errorCode).toBe("EXPOSURE_LIMIT_EXCEEDED");
  });

  it("synthesizes live Upstox CDS/IRD institutional brief pulse with implied G-Sec yield", async () => {
    vi.spyOn(upstoxMarketDataService, "isReady").mockReturnValue(true);
    vi.spyOn(upstoxMarketDataService, "getCurrencyAndIrdQuotes").mockResolvedValue({
      success: true,
      data: {
        USDINR: {
          underlying: "USDINR",
          instrumentKey: "NCD_FO|9001",
          tradingsymbol: "USDINR26DECFUT",
          exchange: "NCD_FO",
          instrumentType: "FUTCUR",
          expiryDate: "2026-12-28",
          lotSize: 1,
          ltp: 92.48,
          changePercent: -0.25,
          openInterest: 425000,
          volume: 120000,
          isLive: true,
          priceType: "LIVE_LTP",
          dataSource: "UPSTOX",
        },
        "654GS2032": {
          underlying: "654GS2032",
          instrumentKey: "NCD_FO|9002",
          tradingsymbol: "654GS203226DECFUT",
          exchange: "NCD_FO",
          instrumentType: "FUTIRT",
          expiryDate: "2026-12-31",
          lotSize: 1,
          ltp: 99.15,
          openInterest: 18500,
          volume: 4200,
          isLive: true,
          priceType: "LIVE_LTP",
          dataSource: "UPSTOX",
        },
      },
      meta: { timestamp: new Date().toISOString(), version: "1.0.0", source: "UPSTOX" },
    });

    const pulse = await getInstitutionalDerivativesBriefPulse({
      usdInrSpot: 92.32,
      rbiRepoRate: 6.5,
    });

    expect(pulse.isLiveExchangeFeed).toBe(true);
    expect(pulse.source).toContain("NCD_FO");
    const usdFut = pulse.currencyFutures.find((f) => f.underlying === "USDINR");
    expect(usdFut?.futuresPrice).toBe(92.48);
    expect(usdFut?.basis).toBeCloseTo(0.16, 4);
    expect(usdFut?.priceType).toBe("LIVE_LTP");
    expect(pulse.interestRateDerivatives.tenYearIrfCleanPrice).toBe(99.15);
    expect(pulse.interestRateDerivatives.impliedTenYearYtmPct).toBeGreaterThan(6.5);
    expect(pulse.interestRateDerivatives.priceType).toBe("LIVE_LTP");
    expect(pulse.usdInrOptionsSurface.pcr).toBeGreaterThan(0);
  });

  it("computes NIFTY option chain PCR, Max Pain strike, ATM IV, and OI walls via Upstox", async () => {
    vi.spyOn(upstoxMarketDataService, "isReady").mockReturnValue(true);
    vi.spyOn(upstoxMarketDataService, "getOptionChain").mockResolvedValue({
      success: true,
      data: [
        {
          strike_price: 24000,
          underlying_spot_price: 24210,
          call_options: { market_data: { oi: 10000 }, option_greeks: { iv: 12.1 } },
          put_options: { market_data: { oi: 180000 }, option_greeks: { iv: 12.8 } },
        },
        {
          strike_price: 24200,
          underlying_spot_price: 24210,
          call_options: { market_data: { oi: 90000 }, option_greeks: { iv: 13.4 } },
          put_options: { market_data: { oi: 110000 }, option_greeks: { iv: 13.6 } },
        },
        {
          strike_price: 24500,
          underlying_spot_price: 24210,
          call_options: { market_data: { oi: 200000 }, option_greeks: { iv: 14.2 } },
          put_options: { market_data: { oi: 15000 }, option_greeks: { iv: 14.5 } },
        },
      ],
      meta: { timestamp: new Date().toISOString(), version: "1.0.0", source: "UPSTOX" },
    });

    const metrics = await upstoxMarketDataService.getIndexOptionChainMetrics("NIFTY");
    expect(metrics.success).toBe(true);
    expect(metrics.data?.spotPrice).toBe(24210);
    // Total Put OI = 305,000; Total Call OI = 300,000 => PCR = 1.02
    expect(metrics.data?.pcr).toBe(1.02);
    expect(metrics.data?.maxPainStrike).toBe(24200);
    expect(metrics.data?.callResistanceStrike).toBe(24500);
    expect(metrics.data?.putSupportStrike).toBe(24000);
    expect(metrics.data?.atmIv).toBe(13.5);
  });
});
