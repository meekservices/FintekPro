/**
 * @file currency-ird-analytics-service.ts
 * @description Deterministic analytics, Black-76 option chain/Greeks, SPAN+Exposure margin,
 *              IRD Yield/DV01 hedge calculator, live FBIL basis, and RBI/FEMA exposure
 *              declaration service for Currency & Interest Rate Derivatives (NCD_FO / BCD_FO).
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 */

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { derivativeContracts } from "../../shared/schema";
import { sebiRiskAuditLogs } from "../../shared/schema/advisory";
import { upstoxWsStreamingService } from "./upstox-ws-streaming-service";
import { logger } from "../logger";

export const ENGINE_VERSION = "CDS_IRD_ENGINE_v1.0.0";

export interface BenchmarkReference {
  underlying: string;
  spotRate: number;
  fbilReferenceRate: number;
  futuresPrice: number;
  lotSizeUnits: number;
  strikeStep: number;
  defaultVolatility: number;
  isIrd: boolean;
  couponPct?: number;
  maturityYears?: number;
  faceValuePerLotInr: number;
}

const BENCHMARKS: Record<string, BenchmarkReference> = {
  USDINR: {
    underlying: "USDINR",
    spotRate: 92.32,
    fbilReferenceRate: 92.32,
    futuresPrice: 92.42,
    lotSizeUnits: 1000,
    strikeStep: 0.25,
    defaultVolatility: 0.042,
    isIrd: false,
    faceValuePerLotInr: 92420,
  },
  EURINR: {
    underlying: "EURINR",
    spotRate: 96.75,
    fbilReferenceRate: 96.75,
    futuresPrice: 96.90,
    lotSizeUnits: 1000,
    strikeStep: 0.25,
    defaultVolatility: 0.068,
    isIrd: false,
    faceValuePerLotInr: 96900,
  },
  GBPINR: {
    underlying: "GBPINR",
    spotRate: 116.14,
    fbilReferenceRate: 116.14,
    futuresPrice: 116.30,
    lotSizeUnits: 1000,
    strikeStep: 0.25,
    defaultVolatility: 0.072,
    isIrd: false,
    faceValuePerLotInr: 116300,
  },
  JPYINR: {
    underlying: "JPYINR",
    spotRate: 55.6,
    fbilReferenceRate: 55.61,
    futuresPrice: 55.72,
    lotSizeUnits: 1000,
    strikeStep: 0.25,
    defaultVolatility: 0.088,
    isIrd: false,
    faceValuePerLotInr: 55720,
  },
  "654GS2032": {
    underlying: "654GS2032",
    spotRate: 99.82,
    fbilReferenceRate: 99.82,
    futuresPrice: 99.85,
    lotSizeUnits: 2000,
    strikeStep: 0.25,
    defaultVolatility: 0.035,
    isIrd: true,
    couponPct: 6.54,
    maturityYears: 6.5,
    faceValuePerLotInr: 200000,
  },
  "91DTB": {
    underlying: "91DTB",
    spotRate: 98.38,
    fbilReferenceRate: 98.38,
    futuresPrice: 98.4,
    lotSizeUnits: 2000,
    strikeStep: 0.25,
    defaultVolatility: 0.015,
    isIrd: true,
    couponPct: 0,
    maturityYears: 0.25,
    faceValuePerLotInr: 200000,
  },
};

export interface OptionLegQuote {
  instrumentKey: string;
  tradingsymbol: string;
  ltp: number;
  oi: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  isLive: boolean;
}

export interface OptionChainRow {
  strike: number;
  isAtm: boolean;
  ce: OptionLegQuote | null;
  pe: OptionLegQuote | null;
}

export interface ExposureDeclarationRecord {
  userId: string;
  declared: boolean;
  exposureType: "CONTRACTED" | "PROSPECTIVE" | "HEDGING_EXEMPT";
  purpose: string;
  declaredLimitUsd: number;
  attestedAt: string;
  validUntil: string;
  source: "db" | "cache";
}

// In-memory fallback for exposure declarations when DB is unavailable in unit tests
const exposureMemoryCache = new Map<string, ExposureDeclarationRecord>();

/**
 * Standard Normal CDF approximation (Abramowitz & Stegun 26.2.17).
 * Deterministic across all inputs.
 */
function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-absX * absX));
  return 0.5 * (1 + sign * y);
}

function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/**
 * Computes Black-76 option price and Greeks for Currency / Interest Rate Futures options.
 *
 * Purpose   : Deterministic pricing & Greeks for OPTCUR / OPTIRT contracts.
 * Inputs    : forward, strike, timeYears, riskFreeRate, volatility, optionType ("CE" | "PE")
 * Outputs   : { price, delta, gamma, theta, vega }
 * Edge cases: Clamps timeYears >= 1/365 and volatility >= 0.005 to avoid division by zero.
 */
export function computeBlack76Greeks(params: {
  forward: number;
  strike: number;
  timeYears: number;
  riskFreeRate: number;
  volatility: number;
  optionType: "CE" | "PE";
}): { price: number; delta: number; gamma: number; theta: number; vega: number } {
  const F = Math.max(0.01, params.forward);
  const K = Math.max(0.01, params.strike);
  const T = Math.max(1 / 365, params.timeYears);
  const r = params.riskFreeRate;
  const sigma = Math.max(0.005, params.volatility);

  const sqrtT = Math.sqrt(T);
  const disc = Math.exp(-r * T);
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const pdfD1 = normalPdf(d1);

  if (params.optionType === "CE") {
    const nd1 = normalCdf(d1);
    const nd2 = normalCdf(d2);
    const price = disc * (F * nd1 - K * nd2);
    const delta = disc * nd1;
    const gamma = (disc * pdfD1) / (F * sigma * sqrtT);
    const theta = (-disc * F * pdfD1 * sigma) / (2 * sqrtT) / 365;
    const vega = (disc * F * pdfD1 * sqrtT) / 100;
    return {
      price: Number(Math.max(0.0025, price).toFixed(4)),
      delta: Number(delta.toFixed(4)),
      gamma: Number(gamma.toFixed(4)),
      theta: Number(theta.toFixed(4)),
      vega: Number(vega.toFixed(4)),
    };
  }

  const nNegD1 = normalCdf(-d1);
  const nNegD2 = normalCdf(-d2);
  const price = disc * (K * nNegD2 - F * nNegD1);
  const delta = -disc * nNegD1;
  const gamma = (disc * pdfD1) / (F * sigma * sqrtT);
  const theta = (-disc * F * pdfD1 * sigma) / (2 * sqrtT) / 365;
  const vega = (disc * F * pdfD1 * sqrtT) / 100;
  return {
    price: Number(Math.max(0.0025, price).toFixed(4)),
    delta: Number(delta.toFixed(4)),
    gamma: Number(gamma.toFixed(4)),
    theta: Number(theta.toFixed(4)),
    vega: Number(vega.toFixed(4)),
  };
}

/**
 * Resolves live tick + FBIL reference rate and Spot-Futures basis for a CDS/IRD symbol.
 */
export function getLiveQuoteAndBasis(
  symbolOrKey: string,
  overrides?: { spotRate?: number; fbilReferenceRate?: number; futuresPrice?: number }
): {
  symbol: string;
  underlying: string;
  ltp: number;
  change: number;
  changePercent: number;
  fbilReferenceRate: number;
  spotRate: number;
  basis: number;
  annualizedCarryPct: number;
  isLiveTick: boolean;
  engine_version: string;
  calculation_timestamp: string;
} {
  const upper = symbolOrKey.toUpperCase();
  const underlyingKey =
    Object.keys(BENCHMARKS).find((k) => upper.includes(k)) || "USDINR";
  const ref = BENCHMARKS[underlyingKey];

  const spotRate = overrides?.spotRate && overrides.spotRate > 0 ? overrides.spotRate : ref.spotRate;
  const fbilReferenceRate =
    overrides?.fbilReferenceRate && overrides.fbilReferenceRate > 0
      ? overrides.fbilReferenceRate
      : spotRate;
  const tick = upstoxWsStreamingService.getTick(symbolOrKey);
  const ltp =
    tick?.ltp && tick.ltp > 0
      ? tick.ltp
      : overrides?.futuresPrice && overrides.futuresPrice > 0
        ? overrides.futuresPrice
        : ref.futuresPrice;
  const change = tick?.change ?? Number((ltp - spotRate).toFixed(4));
  const changePercent =
    tick?.changePercent ?? Number(((change / spotRate) * 100).toFixed(2));
  const basis = Number((ltp - spotRate).toFixed(4));
  // Assume 30-day front-month carry for annualized basis indication
  const annualizedCarryPct = Number((((ltp - spotRate) / spotRate) * (365 / 30) * 100).toFixed(2));

  return {
    symbol: symbolOrKey,
    underlying: ref.underlying,
    ltp,
    change,
    changePercent,
    fbilReferenceRate,
    spotRate,
    basis,
    annualizedCarryPct,
    isLiveTick: Boolean(tick?.ltp) || Boolean(overrides?.futuresPrice && overrides.futuresPrice > 0),
    engine_version: ENGINE_VERSION,
    calculation_timestamp: new Date().toISOString(),
  };
}

/**
 * Builds a Currency / IRD Option Chain (CE/PE ladder with Black-76 Greeks & OI).
 * Uses synced OPTCUR/OPTIRT contracts when available; generates an indicative NSE CDS ladder otherwise.
 */
export async function buildOptionChain(params: {
  underlying: string;
  exchange: "NCD_FO" | "BCD_FO";
  expiryDate?: string;
}): Promise<{
  underlying: string;
  exchange: "NCD_FO" | "BCD_FO";
  spotRate: number;
  fbilReferenceRate: number;
  futuresPrice: number;
  expiryDate: string;
  availableExpiries: string[];
  pcr: number;
  isIndicative: boolean;
  rows: OptionChainRow[];
  engine_version: string;
  calculation_timestamp: string;
}> {
  const underlying = params.underlying.toUpperCase();
  const ref = BENCHMARKS[underlying] || BENCHMARKS.USDINR;
  const quote = getLiveQuoteAndBasis(underlying);
  const forward = quote.ltp;

  let syncedContracts: Array<{
    instrumentKey: string;
    tradingsymbol: string;
    strikePrice: string | null;
    optionType: string | null;
    expiryDate: string;
  }> = [];

  try {
    syncedContracts = await db
      .select({
        instrumentKey: derivativeContracts.instrumentKey,
        tradingsymbol: derivativeContracts.tradingsymbol,
        strikePrice: derivativeContracts.strikePrice,
        optionType: derivativeContracts.optionType,
        expiryDate: derivativeContracts.expiryDate,
      })
      .from(derivativeContracts)
      .where(
        and(
          eq(derivativeContracts.exchange, params.exchange),
          eq(derivativeContracts.underlyingSymbol, underlying),
          inArray(derivativeContracts.instrumentType, ["OPTCUR", "OPTIRT"]),
          eq(derivativeContracts.isActive, true)
        )
      )
      .orderBy(asc(derivativeContracts.expiryDate), asc(derivativeContracts.strikePrice))
      .limit(200);
  } catch (err: any) {
    logger.warn(`[CurrencyIrdAnalytics] Option chain DB query fallback: ${err?.message}`);
  }

  const defaultExpiry = new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10);
  const availableExpiries = Array.from(
    new Set(syncedContracts.map((c) => c.expiryDate))
  );
  const targetExpiry = params.expiryDate && availableExpiries.includes(params.expiryDate)
    ? params.expiryDate
    : availableExpiries[0] || defaultExpiry;

  const daysToExpiry = Math.max(
    1,
    Math.round((new Date(targetExpiry).getTime() - Date.now()) / 86400_000)
  );
  const timeYears = daysToExpiry / 365;
  const riskFreeRate = 0.065;

  const atmStrike = Math.round(forward / ref.strikeStep) * ref.strikeStep;
  const rowsMap = new Map<number, OptionChainRow>();
  let isIndicative = true;

  const filteredContracts = syncedContracts.filter((c) => c.expiryDate === targetExpiry);
  if (filteredContracts.length > 0) {
    isIndicative = false;
    for (const c of filteredContracts) {
      const strike = Number(c.strikePrice);
      if (!Number.isFinite(strike) || (c.optionType !== "CE" && c.optionType !== "PE")) continue;
      if (!rowsMap.has(strike)) {
        rowsMap.set(strike, {
          strike,
          isAtm: Math.abs(strike - atmStrike) < ref.strikeStep / 2,
          ce: null,
          pe: null,
        });
      }
      const row = rowsMap.get(strike)!;
      const tick = upstoxWsStreamingService.getTick(c.instrumentKey);
      const greeks = computeBlack76Greeks({
        forward,
        strike,
        timeYears,
        riskFreeRate,
        volatility: ref.defaultVolatility,
        optionType: c.optionType,
      });
      const leg: OptionLegQuote = {
        instrumentKey: c.instrumentKey,
        tradingsymbol: c.tradingsymbol,
        ltp: tick?.ltp && tick.ltp > 0 ? tick.ltp : greeks.price,
        oi: (tick as any)?.oi ?? Math.round(15000 / (1 + Math.abs(strike - atmStrike) * 2)),
        iv: Number((ref.defaultVolatility * 100).toFixed(2)),
        delta: greeks.delta,
        gamma: greeks.gamma,
        theta: greeks.theta,
        vega: greeks.vega,
        isLive: Boolean(tick?.ltp),
      };
      if (c.optionType === "CE") row.ce = leg;
      else row.pe = leg;
    }
  } else {
    // Deterministic indicative NSE CDS strike ladder (+/- 5 strikes around ATM)
    for (let i = -5; i <= 5; i++) {
      const strike = Number((atmStrike + i * ref.strikeStep).toFixed(2));
      const ceGreeks = computeBlack76Greeks({
        forward,
        strike,
        timeYears,
        riskFreeRate,
        volatility: ref.defaultVolatility,
        optionType: "CE",
      });
      const peGreeks = computeBlack76Greeks({
        forward,
        strike,
        timeYears,
        riskFreeRate,
        volatility: ref.defaultVolatility,
        optionType: "PE",
      });
      const dist = Math.abs(i);
      const ceOi = Math.round(28000 / (1 + dist * 0.65) + (i > 0 ? 6000 : 0));
      const peOi = Math.round(26000 / (1 + dist * 0.65) + (i < 0 ? 7500 : 0));

      rowsMap.set(strike, {
        strike,
        isAtm: i === 0,
        ce: {
          instrumentKey: `${params.exchange}|${underlying}${strike}CE`,
          tradingsymbol: `${underlying} ${strike} CE`,
          ltp: ceGreeks.price,
          oi: ceOi,
          iv: Number((ref.defaultVolatility * 100).toFixed(2)),
          delta: ceGreeks.delta,
          gamma: ceGreeks.gamma,
          theta: ceGreeks.theta,
          vega: ceGreeks.vega,
          isLive: false,
        },
        pe: {
          instrumentKey: `${params.exchange}|${underlying}${strike}PE`,
          tradingsymbol: `${underlying} ${strike} PE`,
          ltp: peGreeks.price,
          oi: peOi,
          iv: Number((ref.defaultVolatility * 100).toFixed(2)),
          delta: peGreeks.delta,
          gamma: peGreeks.gamma,
          theta: peGreeks.theta,
          vega: peGreeks.vega,
          isLive: false,
        },
      });
    }
  }

  const rows = Array.from(rowsMap.values()).sort((a, b) => a.strike - b.strike);
  const totalCeOi = rows.reduce((sum, r) => sum + (r.ce?.oi || 0), 0);
  const totalPeOi = rows.reduce((sum, r) => sum + (r.pe?.oi || 0), 0);
  const pcr = totalCeOi > 0 ? Number((totalPeOi / totalCeOi).toFixed(2)) : 1;

  return {
    underlying,
    exchange: params.exchange,
    spotRate: ref.spotRate,
    fbilReferenceRate: ref.fbilReferenceRate,
    futuresPrice: forward,
    expiryDate: targetExpiry,
    availableExpiries: availableExpiries.length > 0 ? availableExpiries : [targetExpiry],
    pcr,
    isIndicative,
    rows,
    engine_version: ENGINE_VERSION,
    calculation_timestamp: new Date().toISOString(),
  };
}

/**
 * Deterministic Pre-Trade SPAN + Exposure Margin & Statutory Charges Estimator (GCR v1.0).
 */
export function estimateMarginAndCharges(params: {
  symbol: string;
  exchange: "NCD_FO" | "BCD_FO";
  assetClass: "CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES";
  instrumentType?: string;
  side: "buy" | "sell";
  lots: number;
  lotSize: number;
  price: number;
  product: "D" | "I";
}): {
  notionalValueInr: number;
  spanMarginInr: number;
  exposureMarginInr: number;
  totalMarginRequiredInr: number;
  charges: {
    brokerageInr: number;
    exchangeTxnInr: number;
    sebiTurnoverInr: number;
    stampDutyInr: number;
    gstInr: number;
    totalChargesInr: number;
  };
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: Record<string, unknown>;
  formula_applied: string;
  intermediate_steps: string[];
} {
  const upper = params.symbol.toUpperCase();
  const isOption =
    params.instrumentType?.startsWith("OPT") ||
    upper.endsWith("CE") ||
    upper.endsWith("PE");
  const isIrd = params.assetClass === "INTEREST_RATE_DERIVATIVES";
  const units = Math.max(1, params.lots) * Math.max(1, params.lotSize);
  // Standard NSE CDS: 1 lot USDINR = 1,000 USD (~₹84,450 notional); 1 lot IRF = 2,000 units (~₹2,00,000)
  const unitMultiplier = params.lotSize <= 1 ? (isIrd ? 2000 : 1000) : 1;
  const notionalValueInr = Number((units * unitMultiplier * params.price).toFixed(2));

  let spanMarginInr = 0;
  let exposureMarginInr = 0;
  const intradayFactor = params.product === "I" ? 0.65 : 1.0;

  if (isOption && params.side === "buy") {
    spanMarginInr = notionalValueInr; // Premium payable upfront
    exposureMarginInr = 0;
  } else if (isOption && params.side === "sell") {
    spanMarginInr = Number((notionalValueInr * 0.032 * intradayFactor).toFixed(2));
    exposureMarginInr = Number((notionalValueInr * 0.015 * intradayFactor).toFixed(2));
  } else if (isIrd) {
    spanMarginInr = Number((notionalValueInr * 0.0175 * intradayFactor).toFixed(2));
    exposureMarginInr = Number((notionalValueInr * 0.005 * intradayFactor).toFixed(2));
  } else {
    spanMarginInr = Number((notionalValueInr * 0.025 * intradayFactor).toFixed(2));
    exposureMarginInr = Number((notionalValueInr * 0.01 * intradayFactor).toFixed(2));
  }

  const totalMarginRequiredInr = Number((spanMarginInr + exposureMarginInr).toFixed(2));

  const brokerageInr = 20;
  const exchangeTxnRate = isOption ? 0.00035 : 0.000009;
  const exchangeTxnInr = Number((notionalValueInr * exchangeTxnRate).toFixed(2));
  const sebiTurnoverInr = Number((notionalValueInr * 0.000001).toFixed(2));
  const stampDutyInr = params.side === "buy" ? Number((notionalValueInr * 0.000001).toFixed(2)) : 0;
  const gstInr = Number(((brokerageInr + exchangeTxnInr + sebiTurnoverInr) * 0.18).toFixed(2));
  const totalChargesInr = Number(
    (brokerageInr + exchangeTxnInr + sebiTurnoverInr + stampDutyInr + gstInr).toFixed(2)
  );

  return {
    notionalValueInr,
    spanMarginInr,
    exposureMarginInr,
    totalMarginRequiredInr,
    charges: {
      brokerageInr,
      exchangeTxnInr,
      sebiTurnoverInr,
      stampDutyInr,
      gstInr,
      totalChargesInr,
    },
    engine_version: ENGINE_VERSION,
    calculation_timestamp: new Date().toISOString(),
    inputs_used: {
      symbol: params.symbol,
      exchange: params.exchange,
      assetClass: params.assetClass,
      side: params.side,
      lots: params.lots,
      lotSize: params.lotSize,
      price: params.price,
      product: params.product,
    },
    formula_applied:
      isOption && params.side === "buy"
        ? "Option Buy Margin = 100% Upfront Premium"
        : "Total Margin = (SPAN% + Exposure%) * Notional * ProductFactor",
    intermediate_steps: [
      `Notional = ${units} units * ${unitMultiplier} * ₹${params.price} = ₹${notionalValueInr}`,
      `SPAN = ₹${spanMarginInr}, Exposure = ₹${exposureMarginInr}`,
      `Charges = ₹${brokerageInr} brok + ₹${exchangeTxnInr} exch + ₹${gstInr} GST = ₹${totalChargesInr}`,
    ],
  };
}

/**
 * Deterministic IRD Implied Yield (YTM) & DV01 Portfolio Hedge Calculator (GCR v1.0).
 */
export function calculateIrdHedge(params: {
  irfSymbol: string;
  irfPrice: number;
  couponPct: number;
  maturityYears: number;
  portfolioValueInr: number;
  portfolioModifiedDuration: number;
}): {
  impliedYieldPct: number;
  contractModifiedDuration: number;
  portfolioDv01Inr: number;
  contractDv01PerLotInr: number;
  recommendedShortLots: number;
  hedgeCoveragePct: number;
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: Record<string, unknown>;
  formula_applied: string;
  intermediate_steps: string[];
} {
  const P = Math.max(50, Math.min(130, params.irfPrice));
  const C = Math.max(0, params.couponPct);
  const T = Math.max(0.1, params.maturityYears);

  // Approximate YTM via standard bond yield approximation + 5 Newton-Raphson iterations
  let y = (C + (100 - P) / T) / ((100 + P) / 2) / 100;
  y = Math.max(0.01, Math.min(0.2, y));

  if (C > 0 && T >= 0.5) {
    const periods = Math.max(1, Math.round(T * 2));
    const couponSemi = C / 2;
    for (let iter = 0; iter < 6; iter++) {
      const r = y / 2;
      let pv = 0;
      let dpv = 0;
      for (let k = 1; k <= periods; k++) {
        const cf = k === periods ? couponSemi + 100 : couponSemi;
        const df = Math.pow(1 + r, -k);
        pv += cf * df;
        dpv -= (k * cf * df) / (2 * (1 + r));
      }
      const diff = pv - P;
      if (Math.abs(diff) < 1e-6 || Math.abs(dpv) < 1e-8) break;
      y = Math.max(0.005, Math.min(0.25, y - diff / dpv));
    }
  } else {
    // T-Bill annualized discount yield
    y = ((100 - P) / P) * (1 / T);
  }

  const impliedYieldPct = Number((y * 100).toFixed(3));
  const contractModifiedDuration = Number((T / (1 + y / 2) * 0.82).toFixed(2));
  const portfolioDv01Inr = Number(
    (params.portfolioValueInr * params.portfolioModifiedDuration * 0.0001).toFixed(2)
  );
  // 1 NSE IRF lot = ₹2,00,000 face value
  const contractValuePerLot = 200000 * (P / 100);
  const contractDv01PerLotInr = Number(
    (contractValuePerLot * contractModifiedDuration * 0.0001).toFixed(2)
  );

  const recommendedShortLots =
    contractDv01PerLotInr > 0
      ? Math.max(0, Math.round(portfolioDv01Inr / contractDv01PerLotInr))
      : 0;
  const hedgedDv01 = recommendedShortLots * contractDv01PerLotInr;
  const hedgeCoveragePct =
    portfolioDv01Inr > 0 ? Number(((hedgedDv01 / portfolioDv01Inr) * 100).toFixed(1)) : 0;

  return {
    impliedYieldPct,
    contractModifiedDuration,
    portfolioDv01Inr,
    contractDv01PerLotInr,
    recommendedShortLots,
    hedgeCoveragePct,
    engine_version: ENGINE_VERSION,
    calculation_timestamp: new Date().toISOString(),
    inputs_used: params,
    formula_applied:
      "Portfolio DV01 = Value * ModDuration * 1e-4; Short Lots = round(Portfolio DV01 / Contract DV01 per lot)",
    intermediate_steps: [
      `Implied YTM at clean price ₹${P} = ${impliedYieldPct}%`,
      `Portfolio DV01 = ₹${portfolioDv01Inr} per bps`,
      `1 IRF Lot (₹2L FV) DV01 = ₹${contractDv01PerLotInr} per bps`,
      `Recommended Hedge = Short ${recommendedShortLots} lots (${hedgeCoveragePct}% DV01 coverage)`,
    ],
  };
}

/**
 * Retrieves the user's latest RBI/FEMA Underlying FX Exposure Declaration.
 */
export async function getExposureDeclaration(userId: string): Promise<ExposureDeclarationRecord | null> {
  const cached = exposureMemoryCache.get(userId);
  try {
    const rows = await db
      .select()
      .from(sebiRiskAuditLogs)
      .where(
        and(
          eq(sebiRiskAuditLogs.userId, userId),
          eq(sebiRiskAuditLogs.action, "RBI_FEMA_EXPOSURE_DECLARATION")
        )
      )
      .orderBy(desc(sebiRiskAuditLogs.timestamp))
      .limit(1);

    if (rows.length > 0 && rows[0].newValue && typeof rows[0].newValue === "object") {
      const val = rows[0].newValue as Record<string, any>;
      return {
        userId,
        declared: true,
        exposureType: val.exposureType || "CONTRACTED",
        purpose: String(val.purpose || "Underlying FX Risk Hedging"),
        declaredLimitUsd: Number(val.declaredLimitUsd || 0),
        attestedAt: String(val.attestedAt || rows[0].timestamp.toISOString()),
        validUntil: String(val.validUntil || ""),
        source: "db",
      };
    }
  } catch (err: any) {
    logger.warn(`[CurrencyIrdAnalytics] Exposure declaration DB read fallback: ${err?.message}`);
  }
  return cached || null;
}

/**
 * Persists a user's RBI/FEMA Underlying FX Exposure Declaration to sebiRiskAuditLogs.
 */
export async function saveExposureDeclaration(params: {
  userId: string;
  exposureType: "CONTRACTED" | "PROSPECTIVE" | "HEDGING_EXEMPT";
  purpose: string;
  declaredLimitUsd: number;
  ipAddress?: string;
}): Promise<ExposureDeclarationRecord> {
  const attestedAt = new Date().toISOString();
  const validUntil = new Date(Date.now() + 365 * 86400_000).toISOString();
  const record: ExposureDeclarationRecord = {
    userId: params.userId,
    declared: true,
    exposureType: params.exposureType,
    purpose: params.purpose,
    declaredLimitUsd: params.declaredLimitUsd,
    attestedAt,
    validUntil,
    source: "db",
  };

  exposureMemoryCache.set(params.userId, { ...record, source: "cache" });

  try {
    await db.insert(sebiRiskAuditLogs).values({
      userId: params.userId,
      actorId: params.userId,
      actorRole: "client",
      action: "RBI_FEMA_EXPOSURE_DECLARATION",
      actionCategory: "CDS_COMPLIANCE",
      newValue: record,
      reason: params.purpose,
      ipAddress: params.ipAddress,
      isRegulatorAuditable: true,
      complianceNote: `RBI/SEBI ETCD Underlying Exposure Declaration (${params.exposureType}, USD ${params.declaredLimitUsd})`,
    });
  } catch (err: any) {
    logger.warn(`[CurrencyIrdAnalytics] Exposure declaration DB write fallback: ${err?.message}`);
    record.source = "cache";
  }

  return record;
}

/**
 * Combined USD-equivalent threshold across all INR currency pairs and recognized exchanges
 * above which documentary proof of underlying contracted FX exposure is mandatory.
 * Source: RBI A.P. (DIR Series) Circular No. 25 (Oct 10, 2026) & SEBI Circular (Nov 5, 2026).
 */
export const RBI_UNHEDGED_COMBINED_LIMIT_USD = 5_000_000;

export interface CdsIrdComplianceCheckResult {
  allowed: boolean;
  policyId: "FINTEK-POL-SOP-CDS-2026-01" | "FINTEK-POL-SOP-IRD-2026-01";
  errorCode?: string;
  message?: string;
  orderNotionalInr: number;
  orderNotionalUsd: number;
  isWithinIstTradingHours: boolean;
  documentaryProofRequired?: boolean;
}

/**
 * Validates Currency Derivatives (FINTEK-POL-SOP-CDS-2026-01) and Interest Rate Derivatives
 * (FINTEK-POL-SOP-IRD-2026-01) pre-trade SOP rules separately.
 *
 * Purpose    : Enforces RBI FEMA underlying exposure, Oct/Nov 2026 USD 5M documentary-proof
 *              threshold, and SEBI client limits on CDS while enforcing SEBI ₹200 Cr IRF limits.
 * Inputs     : userId, symbol, assetClass, qty (lots), optional price, skipExposureCheck, now.
 * Outputs    : Deterministic CdsIrdComplianceCheckResult with INR/USD notionals & rule status.
 * Edge cases : Non-USD pairs (EURINR, GBPINR, JPYINR) convert INR notional to USD equivalent
 *              via USDINR benchmark spot; JPYINR is quoted per 100 JPY (1,000 × price = INR).
 */
export async function validateCdsIrdComplianceRules(params: {
  userId: string;
  symbol: string;
  assetClass: "CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES";
  qty: number;
  price?: number;
  skipExposureCheck?: boolean;
  now?: Date;
}): Promise<CdsIrdComplianceCheckResult> {
  const quote = getLiveQuoteAndBasis(params.symbol);
  const unitPrice = params.price && params.price > 0 ? params.price : quote.ltp;
  const isIrd = params.assetClass === "INTEREST_RATE_DERIVATIVES";
  const policyId = isIrd ? "FINTEK-POL-SOP-IRD-2026-01" : "FINTEK-POL-SOP-CDS-2026-01";

  // Check IST trading hours (09:00 - 17:00 IST, Mon-Fri)
  const refDate = params.now || new Date();
  const istMinutesTotal = ((refDate.getUTCHours() * 60 + refDate.getUTCMinutes() + 330) % 1440);
  const istDay = new Date(refDate.getTime() + 330 * 60_000).getUTCDay();
  const isWithinIstTradingHours =
    istDay >= 1 && istDay <= 5 && istMinutesTotal >= 9 * 60 && istMinutesTotal <= 17 * 60;

  if (isIrd) {
    // 1 lot IRF = ₹2,00,000 face value (if qty in lots) or ₹100 face value per unit
    const orderNotionalInr = Number((params.qty * 200000 * (unitPrice / 100)).toFixed(2));
    const orderNotionalUsd = Number((orderNotionalInr / BENCHMARKS.USDINR.spotRate).toFixed(2));
    const maxIrdClientLimitInr = 2_000_000_000; // ₹200 Crore SEBI client limit

    if (orderNotionalInr > maxIrdClientLimitInr) {
      return {
        allowed: false,
        policyId,
        errorCode: "IRD_POSITION_LIMIT_EXCEEDED",
        message: `Order notional ₹${orderNotionalInr.toLocaleString("en-IN")} exceeds SEBI ₹200 Crore client limit for IRD.`,
        orderNotionalInr,
        orderNotionalUsd,
        isWithinIstTradingHours,
      };
    }

    return {
      allowed: true,
      policyId,
      orderNotionalInr,
      orderNotionalUsd,
      isWithinIstTradingHours,
    };
  }

  // CURRENCY_DERIVATIVES:
  // USDINR / EURINR / GBPINR = 1,000 base units per lot; JPYINR = 1,00,000 JPY quoted per 100 JPY (= 1,000 quote units).
  const upperSym = params.symbol.toUpperCase();
  const orderNotionalInr = Number((params.qty * 1000 * unitPrice).toFixed(2));
  const orderNotionalUsd = upperSym.includes("USD")
    ? Number((params.qty * 1000).toFixed(2))
    : Number((orderNotionalInr / BENCHMARKS.USDINR.spotRate).toFixed(2));
  const documentaryProofRequired = orderNotionalUsd > RBI_UNHEDGED_COMBINED_LIMIT_USD;
  const maxCdsLimitUsd = upperSym.includes("USD") ? 10_000_000 : 5_000_000;

  if (orderNotionalUsd > maxCdsLimitUsd) {
    return {
      allowed: false,
      policyId,
      errorCode: "CDS_POSITION_LIMIT_EXCEEDED",
      message: `Order notional $${orderNotionalUsd.toLocaleString("en-US")} exceeds SEBI client limit ($${maxCdsLimitUsd.toLocaleString("en-US")}).`,
      orderNotionalInr,
      orderNotionalUsd,
      isWithinIstTradingHours,
      documentaryProofRequired,
    };
  }

  if (!params.skipExposureCheck) {
    const declaration = await getExposureDeclaration(params.userId);
    if (!declaration?.declared) {
      return {
        allowed: false,
        policyId,
        errorCode: "EXPOSURE_DECLARATION_REQUIRED",
        message:
          "RBI/FEMA Underlying FX Exposure Declaration is required before trading INR currency derivatives.",
        orderNotionalInr,
        orderNotionalUsd,
        isWithinIstTradingHours,
        documentaryProofRequired,
      };
    }
    if (
      documentaryProofRequired &&
      declaration.exposureType !== "CONTRACTED" &&
      declaration.exposureType !== "HEDGING_EXEMPT"
    ) {
      return {
        allowed: false,
        policyId,
        errorCode: "DOCUMENTARY_EXPOSURE_PROOF_REQUIRED",
        message: `Per RBI (Oct 2026) & SEBI (Nov 2026) ETCD circulars, positions above USD ${(RBI_UNHEDGED_COMBINED_LIMIT_USD / 1_000_000).toFixed(0)}M equivalent require substantiated CONTRACTED or HEDGING_EXEMPT underlying FX exposure.`,
        orderNotionalInr,
        orderNotionalUsd,
        isWithinIstTradingHours,
        documentaryProofRequired,
      };
    }
    if (declaration.declaredLimitUsd > 0 && orderNotionalUsd > declaration.declaredLimitUsd) {
      return {
        allowed: false,
        policyId,
        errorCode: "EXPOSURE_LIMIT_EXCEEDED",
        message: `Order notional $${orderNotionalUsd.toLocaleString("en-US")} exceeds your declared RBI/FEMA FX exposure limit ($${declaration.declaredLimitUsd.toLocaleString("en-US")}).`,
        orderNotionalInr,
        orderNotionalUsd,
        isWithinIstTradingHours,
        documentaryProofRequired,
      };
    }
  }

  return {
    allowed: true,
    policyId,
    orderNotionalInr,
    orderNotionalUsd,
    isWithinIstTradingHours,
    documentaryProofRequired,
  };
}

export interface InstitutionalCdsIrdBriefPulse {
  asOfTimestamp: string;
  engineVersion: string;
  source: string;
  isLiveExchangeFeed: boolean;
  currencyFutures: Array<{
    underlying: string;
    tradingsymbol: string;
    exchange: "NCD_FO" | "BCD_FO";
    expiryDate: string;
    spotRate: number;
    futuresPrice: number;
    basis: number;
    annualizedCarryPct: number;
    changePercent: number;
    openInterest?: number;
    volume?: number;
    priceType: "LIVE_LTP" | "OFFICIAL_CLOSE" | "MODEL_INDICATIVE";
  }>;
  usdInrOptionsSurface: {
    atmStrike: number;
    atmIvPct: number;
    pcr: number;
    callResistanceStrike: number;
    putSupportStrike: number;
    expiryDate: string;
    isIndicative: boolean;
  };
  interestRateDerivatives: {
    tenYearIrfSymbol: string;
    tenYearIrfCleanPrice: number;
    impliedTenYearYtmPct: number;
    dv01PerLotInr: number;
    spreadOverRepoBps: number;
    tbill91DYieldPct: number;
    openInterest?: number;
    volume?: number;
    expiryDate: string;
    priceType: "LIVE_LTP" | "OFFICIAL_CLOSE" | "MODEL_INDICATIVE";
  };
}

/**
 * Generates an institutional-grade Currency Derivatives (FUTCUR/OPTCUR) & Interest Rate
 * Derivatives (FUTIRT) microstructure snapshot from Upstox NCD_FO / BCD_FO feeds
 * for consumption by MarketBriefEngine, GoldenPricingEngine, and Fixed Income / FX Desks.
 */
export async function getInstitutionalDerivativesBriefPulse(params?: {
  usdInrSpot?: number;
  eurInrSpot?: number;
  gbpInrSpot?: number;
  rbiRepoRate?: number;
}): Promise<InstitutionalCdsIrdBriefPulse> {
  const nowIso = new Date().toISOString();
  const repoRate = params?.rbiRepoRate ?? 6.00;
  let liveQuotes: Record<string, any> = {};
  let hasLiveExchangeFeed = false;

  try {
    const { upstoxMarketDataService } = await import("./upstox-market-data-service");
    if (upstoxMarketDataService.isReady()) {
      const res = await upstoxMarketDataService.getCurrencyAndIrdQuotes([
        "USDINR",
        "EURINR",
        "GBPINR",
        "JPYINR",
        "654GS2032",
        "91DTB",
      ]);
      if (res.success && res.data && Object.keys(res.data).length > 0) {
        liveQuotes = res.data;
        hasLiveExchangeFeed = Object.values(liveQuotes).some((q: any) => q?.ltp > 0);
      }
    }
  } catch (err: any) {
    logger.debug(`[CurrencyIrdAnalytics] Live Upstox CDS/IRD pulse notice: ${err?.message}`);
  }

  const pairs: Array<{ underlying: string; spotOverride?: number }> = [
    { underlying: "USDINR", spotOverride: params?.usdInrSpot },
    { underlying: "EURINR", spotOverride: params?.eurInrSpot },
    { underlying: "GBPINR", spotOverride: params?.gbpInrSpot },
    { underlying: "JPYINR" },
  ];

  const currencyFutures = pairs.map(({ underlying, spotOverride }) => {
    const ref = BENCHMARKS[underlying];
    const q = liveQuotes[underlying];
    const spotRate = spotOverride && spotOverride > 0 ? spotOverride : ref.spotRate;
    const futuresPrice = q?.ltp && q.ltp > 0 ? q.ltp : Number((spotRate + 0.12).toFixed(4));
    const basis = Number((futuresPrice - spotRate).toFixed(4));
    const annualizedCarryPct = Number((((futuresPrice - spotRate) / spotRate) * (365 / 30) * 100).toFixed(2));
    return {
      underlying,
      tradingsymbol: q?.tradingsymbol || `${underlying} FUT`,
      exchange: (q?.exchange || "NCD_FO") as "NCD_FO" | "BCD_FO",
      expiryDate: q?.expiryDate || new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10),
      spotRate: Number(spotRate.toFixed(4)),
      futuresPrice: Number(futuresPrice.toFixed(4)),
      basis,
      annualizedCarryPct,
      changePercent: q?.changePercent ?? 0,
      openInterest: q?.openInterest,
      volume: q?.volume,
      priceType: (q?.priceType || "MODEL_INDICATIVE") as "LIVE_LTP" | "OFFICIAL_CLOSE" | "MODEL_INDICATIVE",
    };
  });

  // Build USDINR Option Chain Surface (ATM IV, PCR, OI Walls)
  const usdFut = currencyFutures[0];
  let atmStrike = Math.round(usdFut.futuresPrice / 0.25) * 0.25;
  let atmIvPct = 4.2;
  let pcr = 1.0;
  let callResistanceStrike = atmStrike + 0.75;
  let putSupportStrike = atmStrike - 0.75;
  let optExpiry = usdFut.expiryDate;
  let isIndicative = true;

  try {
    const chain = await buildOptionChain({ underlying: "USDINR", exchange: "NCD_FO" });
    pcr = chain.pcr;
    optExpiry = chain.expiryDate;
    isIndicative = chain.isIndicative;
    const atmRow = chain.rows.find((r) => r.isAtm) || chain.rows[Math.floor(chain.rows.length / 2)];
    if (atmRow) {
      atmStrike = atmRow.strike;
      atmIvPct = atmRow.ce?.iv || atmRow.pe?.iv || 4.2;
    }
    let maxCeOi = -1;
    let maxPeOi = -1;
    for (const r of chain.rows) {
      if ((r.ce?.oi || 0) > maxCeOi) {
        maxCeOi = r.ce?.oi || 0;
        callResistanceStrike = r.strike;
      }
      if ((r.pe?.oi || 0) > maxPeOi) {
        maxPeOi = r.pe?.oi || 0;
        putSupportStrike = r.strike;
      }
    }
  } catch {
    /* keep deterministic surface */
  }

  // Solve Market-Implied Yield from Active 10Y G-Sec IRF & 91D T-Bill IRF
  const irfQuote = liveQuotes["654GS2032"] || liveQuotes["10Y_IRF"];
  const tbillQuote = liveQuotes["91DTB"];
  const tenYearRef = BENCHMARKS["654GS2032"];
  const tenYearPrice = irfQuote?.ltp && irfQuote.ltp > 50 ? irfQuote.ltp : tenYearRef.futuresPrice;
  const irfHedge = calculateIrdHedge({
    irfSymbol: irfQuote?.tradingsymbol || "654GS2032",
    irfPrice: tenYearPrice,
    couponPct: tenYearRef.couponPct ?? 6.54,
    maturityYears: tenYearRef.maturityYears ?? 6.5,
    portfolioValueInr: 10_000_000,
    portfolioModifiedDuration: 5.2,
  });

  const tbillRef = BENCHMARKS["91DTB"];
  const tbillPrice = tbillQuote?.ltp && tbillQuote.ltp > 80 ? tbillQuote.ltp : tbillRef.futuresPrice;
  const tbillHedge = calculateIrdHedge({
    irfSymbol: tbillQuote?.tradingsymbol || "91DTB",
    irfPrice: tbillPrice,
    couponPct: 0,
    maturityYears: 0.25,
    portfolioValueInr: 10_000_000,
    portfolioModifiedDuration: 0.24,
  });

  return {
    asOfTimestamp: nowIso,
    engineVersion: ENGINE_VERSION,
    source: hasLiveExchangeFeed ? "Upstox NSE CDS (NCD_FO / BCD_FO)" : "FintekPro CDS/IRD Deterministic Baseline",
    isLiveExchangeFeed: hasLiveExchangeFeed,
    currencyFutures,
    usdInrOptionsSurface: {
      atmStrike,
      atmIvPct,
      pcr,
      callResistanceStrike,
      putSupportStrike,
      expiryDate: optExpiry,
      isIndicative,
    },
    interestRateDerivatives: {
      tenYearIrfSymbol: irfQuote?.tradingsymbol || "654GS2032 FUT",
      tenYearIrfCleanPrice: Number(tenYearPrice.toFixed(4)),
      impliedTenYearYtmPct: Number(irfHedge.impliedYieldPct.toFixed(2)),
      dv01PerLotInr: irfHedge.contractDv01PerLotInr,
      spreadOverRepoBps: Math.round((irfHedge.impliedYieldPct - repoRate) * 100),
      tbill91DYieldPct: Number(tbillHedge.impliedYieldPct.toFixed(2)),
      openInterest: irfQuote?.openInterest,
      volume: irfQuote?.volume,
      expiryDate: irfQuote?.expiryDate || usdFut.expiryDate,
      priceType: (irfQuote?.priceType || "MODEL_INDICATIVE") as "LIVE_LTP" | "OFFICIAL_CLOSE" | "MODEL_INDICATIVE",
    },
  };
}
