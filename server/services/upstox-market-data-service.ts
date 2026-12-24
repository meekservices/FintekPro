/**
 * upstox-market-data-service.ts
 *
 * Upstox Market Data Service — Licensed NSE/BSE data provider for FintekPro.
 *
 * Purpose:
 *   Provides real-time and historical market data from Upstox Developer API v2.
 *   Upstox is a SEBI-registered broker with a licensed NSE/BSE data feed —
 *   legally clean for commercial use in a SEBI-regulated advisory platform.
 *
 * Auth Flow:
 *   Upstox uses OAuth2 Authorization Code flow for full trading access.
 *   For market data only (read-only), a long-lived Access Token from the
 *   Upstox Developer Portal is sufficient (no per-user OAuth required).
 *   Set UPSTOX_ACCESS_TOKEN in env vars — refresh it from the portal monthly.
 *
 * Key Endpoints Used:
 *   GET /market-quote/ltp           — Last Traded Price (batch, up to 500 symbols)
 *   GET /market-quote/quotes        — Full OHLCV quote (batch)
 *   GET /historical-candle/{symbol} — OHLCV historical data
 *
 * Symbol Format:
 *   NSE equity: "NSE_EQ|{SYMBOL}"  e.g. "NSE_EQ|RELIANCE"
 *   BSE equity: "BSE_EQ|{SYMBOL}"
 *   Index:      "NSE_INDEX|Nifty 50"
 *
 * Rate Limits (Upstox Developer API):
 *   - 1000 requests/minute
 *   - Batch: up to 500 instruments per call
 *
 * FASP-AI Compliance (FintekPro GCR v1.0):
 *   - Raw price data only — no AI forecasts or recommendations passed through
 *   - All outputs include data_source, timestamp, exchange, engine_version
 *   - Structured error format: { error_code, message, retryable }
 *
 * @module upstox-market-data-service
 * @version 1.0.0
 * @since Phase 6 — Licensed market data integration
 */

import axios, { type AxiosInstance } from "axios";
import { logger } from "../logger";
import { opsAlertService } from "./ops-alert-service";
import { UPSTOX_ETFS_CATALOG } from "../data/upstox-etfs-catalog";
import {
  UPSTOX_COMMODITIES_CATALOG,
  SOVEREIGN_GOLD_BONDS,
  BENCHMARK_INDICES,
} from "../data/upstox-commodities-catalog";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface UpstoxQuote {
  symbol: string;
  exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO";
  isin?: string;
  last_price: number;
  previous_close?: number;
  open_price?: number;
  high_price?: number;
  low_price?: number;
  close_price?: number;
  volume?: number;
  open_interest?: number;
  change?: number;
  change_percent?: number;
  /** Session VWAP (`average_price` from Upstox `/market-quote/quotes`) */
  vwap?: number;
  /** Best L1 bid price & quantity */
  bid_price?: number;
  bid_qty?: number;
  /** Best L1 ask price & quantity */
  ask_price?: number;
  ask_qty?: number;
  /** L1 bid-ask spread in basis points relative to mid price */
  spread_bps?: number;
  /** Aggregate notional value across top 5 bid levels (INR) */
  top5_bid_notional?: number;
  /** Aggregate notional value across top 5 ask levels (INR) */
  top5_ask_notional?: number;
  /** Exchange lower/upper circuit price limits */
  lower_circuit_limit?: number;
  upper_circuit_limit?: number;
  /** Minimum % distance from nearest exchange circuit band */
  pct_from_circuit_band?: number;
  timestamp: number;
  data_source: "UPSTOX";
  engine_version: string;
}

export interface OrderbookMicrostructure {
  vwap?: number;
  bid_price?: number;
  bid_qty?: number;
  ask_price?: number;
  ask_qty?: number;
  spread_bps?: number;
  top5_bid_notional?: number;
  top5_ask_notional?: number;
  lower_circuit_limit?: number;
  upper_circuit_limit?: number;
  pct_from_circuit_band?: number;
}

/**
 * Purpose: Deterministically extract L1/L5 bid-ask spread, orderbook depth notional,
 *          session VWAP, and exchange circuit-band proximity from a raw Upstox full quote.
 * Inputs:  lastPrice, optional averagePrice, depthBuy/depthSell arrays, lower/upper circuit limits.
 * Outputs: Normalized OrderbookMicrostructure (undefined fields omitted when source data absent).
 * Edge cases: Ignores zero/negative levels, clamps circuit distance >= 0, handles inverted quotes safely.
 */
export function computeOrderbookMicrostructure(params: {
  lastPrice: number;
  averagePrice?: number | null;
  depthBuy?: ReadonlyArray<{ price?: number | string; quantity?: number | string }> | null;
  depthSell?: ReadonlyArray<{ price?: number | string; quantity?: number | string }> | null;
  lowerCircuitLimit?: number | string | null;
  upperCircuitLimit?: number | string | null;
}): OrderbookMicrostructure {
  const out: OrderbookMicrostructure = {};

  const avgP = Number(params.averagePrice ?? 0);
  if (Number.isFinite(avgP) && avgP > 0) {
    out.vwap = Number(avgP.toFixed(4));
  }

  const buyLevels = Array.isArray(params.depthBuy) ? params.depthBuy.slice(0, 5) : [];
  const sellLevels = Array.isArray(params.depthSell) ? params.depthSell.slice(0, 5) : [];

  const firstBuyPrice = Number(buyLevels[0]?.price ?? 0);
  const firstBuyQty = Number(buyLevels[0]?.quantity ?? 0);
  if (Number.isFinite(firstBuyPrice) && firstBuyPrice > 0) {
    out.bid_price = Number(firstBuyPrice.toFixed(4));
    if (Number.isFinite(firstBuyQty) && firstBuyQty >= 0) {
      out.bid_qty = Math.floor(firstBuyQty);
    }
  }

  const firstSellPrice = Number(sellLevels[0]?.price ?? 0);
  const firstSellQty = Number(sellLevels[0]?.quantity ?? 0);
  if (Number.isFinite(firstSellPrice) && firstSellPrice > 0) {
    out.ask_price = Number(firstSellPrice.toFixed(4));
    if (Number.isFinite(firstSellQty) && firstSellQty >= 0) {
      out.ask_qty = Math.floor(firstSellQty);
    }
  }

  if (out.bid_price && out.ask_price && out.ask_price >= out.bid_price) {
    const mid = (out.ask_price + out.bid_price) / 2;
    if (mid > 0) {
      out.spread_bps = Math.round(((out.ask_price - out.bid_price) / mid) * 10_000 * 100) / 100;
    }
  }

  let bidNotional = 0;
  let hasBidNotional = false;
  for (const lvl of buyLevels) {
    const p = Number(lvl?.price ?? 0);
    const q = Number(lvl?.quantity ?? 0);
    if (Number.isFinite(p) && p > 0 && Number.isFinite(q) && q > 0) {
      bidNotional += p * q;
      hasBidNotional = true;
    }
  }
  if (hasBidNotional) {
    out.top5_bid_notional = Number(bidNotional.toFixed(2));
  }

  let askNotional = 0;
  let hasAskNotional = false;
  for (const lvl of sellLevels) {
    const p = Number(lvl?.price ?? 0);
    const q = Number(lvl?.quantity ?? 0);
    if (Number.isFinite(p) && p > 0 && Number.isFinite(q) && q > 0) {
      askNotional += p * q;
      hasAskNotional = true;
    }
  }
  if (hasAskNotional) {
    out.top5_ask_notional = Number(askNotional.toFixed(2));
  }

  const lower = Number(params.lowerCircuitLimit ?? 0);
  const upper = Number(params.upperCircuitLimit ?? 0);
  if (Number.isFinite(lower) && lower > 0) out.lower_circuit_limit = Number(lower.toFixed(4));
  if (Number.isFinite(upper) && upper > 0) out.upper_circuit_limit = Number(upper.toFixed(4));

  const last = Number(params.lastPrice ?? 0);
  if (Number.isFinite(last) && last > 0) {
    const distances: number[] = [];
    if (out.lower_circuit_limit && out.lower_circuit_limit > 0) {
      distances.push(Math.max(0, ((last - out.lower_circuit_limit) / last) * 100));
    }
    if (out.upper_circuit_limit && out.upper_circuit_limit > 0) {
      distances.push(Math.max(0, ((out.upper_circuit_limit - last) / last) * 100));
    }
    if (distances.length > 0) {
      out.pct_from_circuit_band = Math.round(Math.min(...distances) * 1000) / 1000;
    }
  }

  return out;
}

export interface UpstoxCdsIrdQuote {
  underlying: string;
  instrumentKey: string;
  tradingsymbol: string;
  exchange: "NCD_FO" | "BCD_FO";
  instrumentType: string;
  expiryDate: string;
  lotSize: number;
  ltp: number;
  previousClose?: number;
  open?: number;
  high?: number;
  low?: number;
  change?: number;
  changePercent?: number;
  volume?: number;
  openInterest?: number;
  isLive: boolean;
  priceType: "LIVE_LTP" | "OFFICIAL_CLOSE" | "INDICATIVE";
  dataSource: "UPSTOX" | "UPSTOX_WS_V3";
}

export interface UpstoxMCXQuote {
  commoditySymbol: "GOLD" | "SILVER" | "CRUDE_OIL" | "NATURAL_GAS" | "COPPER";
  instrumentKey: string;
  tradingSymbol: string;
  exchange: "MCX";
  expiryDate?: string;
  price: number;
  ltp?: number;
  close?: number;
  priceType?: "LIVE_LTP" | "OFFICIAL_CLOSE" | "LTP";
  isMarketOpen?: boolean;
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  previousClose?: number;
  change?: number;
  changePercent?: number;
  volume?: number;
  openInterest?: number;
  unit: string;
  lotSize?: number;
  timestamp: string;
  dataSource: "UPSTOX";
}

/**
 * Checks if MCX is currently in live trading hours (Mon-Fri, 09:00 to 23:55 IST).
 */
export function isMCXMarketOpen(): boolean {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const istDate = new Date(utc + 3600000 * 5.5);
  const day = istDate.getDay(); // 0 is Sunday, 6 is Saturday
  if (day === 0 || day === 6) return false;
  const hours = istDate.getHours();
  const minutes = istDate.getMinutes();
  const totalMinutes = hours * 60 + minutes;
  // Mon-Fri, 09:00 to 23:55 IST
  return totalMinutes >= 9 * 60 && totalMinutes <= 23 * 60 + 55;
}

export interface UpstoxHistoricalCandle {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Normalizes Upstox V2 historical candles (returned newest-first by the API) into
 * strict chronological oldest-first order so technical indicators (SMA, RSI, ATR, OU)
 * evaluate forward in time with the most recent bar at `length - 1`.
 */
export function sortUpstoxCandlesChronologically(
  candles: ReadonlyArray<UpstoxHistoricalCandle>,
): UpstoxHistoricalCandle[] {
  if (!Array.isArray(candles) || candles.length <= 1) {
    return Array.isArray(candles) ? [...candles] : [];
  }
  return [...candles].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
}

export interface UpstoxOptionContractItem {
  instrument_key: string;
  tradingsymbol: string;
  name: string;
  expiry: string;
  strike_price: number;
  underlying_key: string;
  underlying_symbol: string;
  instrument_type: string;
  lot_size: number;
  tick_size: number;
}

export interface UpstoxOptionChainItem {
  strike_price: number;
  pcr?: number;
  underlying_key?: string;
  underlying_spot_price?: number;
  call_options?: {
    instrument_key?: string;
    market_data?: {
      ltp?: number;
      volume?: number;
      oi?: number;
      prev_oi?: number;
      close_price?: number;
      bid_price?: number;
      bid_qty?: number;
      ask_price?: number;
      ask_qty?: number;
    };
    option_greeks?: {
      delta?: number;
      gamma?: number;
      theta?: number;
      vega?: number;
      rho?: number;
      iv?: number;
      pop?: number;
    };
  };
  put_options?: {
    instrument_key?: string;
    market_data?: {
      ltp?: number;
      volume?: number;
      oi?: number;
      prev_oi?: number;
      close_price?: number;
      bid_price?: number;
      bid_qty?: number;
      ask_price?: number;
      ask_qty?: number;
    };
    option_greeks?: {
      delta?: number;
      gamma?: number;
      theta?: number;
      vega?: number;
      rho?: number;
      iv?: number;
      pop?: number;
    };
  };
}

export const DERIVATIVE_UNDERLYING_MAP: Record<string, string> = {
  NIFTY: "NSE_INDEX|Nifty 50",
  "NIFTY 50": "NSE_INDEX|Nifty 50",
  BANKNIFTY: "NSE_INDEX|Nifty Bank",
  "NIFTY BANK": "NSE_INDEX|Nifty Bank",
  FINNIFTY: "NSE_INDEX|Nifty Fin Service",
  "NIFTY FIN SERVICE": "NSE_INDEX|Nifty Fin Service",
  MIDCPNIFTY: "NSE_INDEX|NIFTY MID SELECT",
  SENSEX: "BSE_INDEX|SENSEX",
  BANKEX: "BSE_INDEX|BANKEX",
};

export interface UpstoxServiceResult<T> {
  success: boolean;
  data?: T;
  error?: {
    error_code: string;
    message: string;
    retryable: boolean;
  };
  meta: {
    timestamp: string;
    version: string;
    source: "UPSTOX";
    latency_ms?: number;
  };
}

// ── Constants ──────────────────────────────────────────────────────────────────

const UPSTOX_BASE_URL = "https://api.upstox.com/v2";
const ENGINE_VERSION = "upstox-market-data-service@1.0.0";

// Top NSE/BSE symbol to ISIN dictionary for instant resolution
export const SYMBOL_TO_ISIN: Record<string, string> = {
  RELIANCE: "INE002A01018",
  TCS: "INE467B01029",
  HDFCBANK: "INE040A01034",
  INFY: "INE009A01021",
  ICICIBANK: "INE090A01021",
  SBIN: "INE062A01020",
  BHARTIARTL: "INE397D01024",
  ITC: "INE154A01025",
  KOTAKBANK: "INE237A01036",
  LT: "INE018A01030",
  AXISBANK: "INE238A01034",
  HINDUNILVR: "INE030A01027",
  BAJFINANCE: "INE296A01032",
  MARUTI: "INE585B01010",
  TATAMOTORS: "INE155A01022",
  TATASTEEL: "INE081A01020",
  ASIANPAINT: "INE021A01026",
  BATAINDIA: "INE176A01028",
  TITAN: "INE280A01028",
  SUNPHARMA: "INE044A01036",
  WIPRO: "INE075A01022",
  NTPC: "INE733E01010",
  ONGC: "INE213A01029",
  POWERGRID: "INE752E01010",
  COALINDIA: "INE522F01014",
  HCLTECH: "INE860A01027",
  NESTLEIND: "INE239A01024",
  ULTRACEMCO: "INE481G01011",
  ADANIENT: "INE423A01024",
  JSWSTEEL: "INE019A01038",
  HINDALCO: "INE038A01020",
  CIPLA: "INE059A01026",
  DRREDDY: "INE089A01031",
  TRENT: "INE849A01020",
  BEL: "INE263A01024",
  BAJAJFINSV: "INE918I01026",
  ZOMATO: "INE758T01015",
  TATAPOWER: "INE245A01021",
  SUZLON: "INE040H01021",
  JSWENERGY: "INE121E01018",
  NTPCGREEN: "INE0ONG01011",
  NHPC: "INE848E01016",
  IREDA: "INE202E01016",
  ACMESOLAR: "INE622W01025",
  SJVN: "INE002L01015",
  INDIGRID: "INE219X23014",
  INOXWIND: "INE066P01011",
  IW: "INE066P01011",
  HAL: "INE066F01020",
  MAZDOCK: "INE249Z01020",
  COCHINSHIP: "INE704P01025",
  BDL: "INE171Z01026",
  BEML: "INE258A01024",
  OLECTRA: "INE260D01016",
  JBMA: "INE927D01051",
  JBMMA: "INE927D01051",
  EXIDEIND: "INE302A01020",
  KPITTECH: "INE04I401011",
  MOTHERSON: "INE775A01035",
  SONACOMS: "INE073K01018",
  TIMKEN: "INE325A01013",
  THERMAX: "INE152A01029",
  WAAREEENER: "INE377N01017",
  WEL01: "INE377N01017",
  AIAENG: "INE212H01026",
  "GVT&D": "INE200A01026",
  GEC: "INE200A01026",
  CUMMINSIND: "INE298A01020",
  KEI: "INE878B01027",
  PAYTM: "INE982J01020",
  SWIGGY: "INE00H001014",
  DIXON: "INE935N01020",
  INDUSINDBK: "INE095A01012",
  WABAG: "INE956G01038",
  VAML: "INE1CDF01017",
  "BAJAJ-AUTO": "INE917I01010",
  // Top candidates & market movers
  AMBUJACEM: "INE079A01024",
  MANKIND: "INE634S01028",
  PFC: "INE134E01011",
  RECLTD: "INE020B01018",
  CHOLAFIN: "INE121A01024",
  HINDPETRO: "INE094A01015",
  ERIS: "INE406M01024",
  LICI: "INE0J1Y01017",
  VEDL: "INE205A01025",
  INDIGO: "INE646L01027",
  DLF: "INE271C01023",
  JIOFIN: "INE758E01017",
  TATACONSUM: "INE192A01025",
  SHREECEM: "INE070A01015",
  ACCCEM: "INE012A01025",
  ACC: "INE012A01025",
  BAJAJHLDNG: "INE118A01012",
  BPCL: "INE029A01011",
  IOC: "INE242A01010",
  GAIL: "INE129A01019",
  DIVISLAB: "INE361B01024",
  APOLLOHOSP: "INE437A01024",
  EICHERMOT: "INE066A01021",
  GRASIM: "INE047A01021",
  HEROMOTOCO: "INE158A01026",
  HINDZINC: "INE267A01025",
  PIDILITIND: "INE318A01026",
  SIEMENS: "INE003A01024",
  ABB: "INE117A01022",
  POLYCAB: "INE455K01017",
  PERSISTENT: "INE262H01021",
  COFORGE: "INE591G01025",
  MPHASIS: "INE356A01018",
  LTIM: "INE214T01019",
  TATACOMM: "INE151A01013",
  IRFC: "INE053F01010",
  RVNL: "INE415G01027",
  IRCTC: "INE335Y01020",
  CONCOR: "INE111A01025",
  BOSCHLTD: "INE323A01026",
  TVSMOTOR: "INE494B01023",
  ASHOKLEY: "INE208A01029",
  BHARATFORG: "INE465A01025",
  ASTRAL: "INE006I01046",
  SUPREMEIND: "INE195A01028",
  VOLTAS: "INE226A01021",
  BLUESTARCO: "INE472A01039",
  HAVELLS: "INE176B01034",
  CROMPTON: "INE299U01018",
  KALYANKJIL: "INE303R01014",
  MUTHOOTFIN: "INE414G01012",
  MANAPPURAM: "INE522D01027",
  FEDERALBNK: "INE171A01029",
  IDFCFIRSTB: "INE092T01019",
  PNB: "INE160A01022",
  BANKBARODA: "INE028A01039",
  CANBK: "INE476A01022",
  UNIONBANK: "INE692A01016",
  IOB: "INE565A01014",
  INDIANB: "INE562A01011",
  MAXHEALTH: "INE027H01010",
  FORTIS: "INE061F01013",
  MEDANTA: "INE474Q01031",
  LUPIN: "INE326A01037",
  AUROPHARMA: "INE406A01037",
  BIOCON: "INE376G01013",
  ALKEM: "INE540L01014",
  TORNTPHARM: "INE685A01028",
  GLENMARK: "INE935A01035",
  IPCALAB: "INE571A01038",
  NATCOPHARM: "INE987B01026",
  AJANTPHARM: "INE031B01049",
  JBCHEPHARM: "INE572A01036",
  GRANULES: "INE101D01020",
  LAURUSLABS: "INE947Q01028",
  SYNGENE: "INE398R01022",
  SABTNL: "INE416A01051",
  AQYLON: "INE416A01051",
  "530943": "INE416A01051",
  GUJENERGY: "INE844O01030",
  GUJGASLTD: "INE844O01030",
  EMBASSY: "INE041025011",
  MINDSPACE: "INE0CCU25019",
  BIRET: "INE0FDU25010",
  PGINVIT: "INE0GGX23010",
};

// Auto-seed ETF and Sovereign Gold Bond mappings from canonical catalogs
for (const etf of UPSTOX_ETFS_CATALOG) {
  SYMBOL_TO_ISIN[etf.symbol.toUpperCase()] = etf.isin;
  // Also index the scheme ISIN directly
  if (etf.isin) {
    SYMBOL_TO_ISIN[etf.isin.toUpperCase()] = etf.isin;
  }
}

for (const sgb of SOVEREIGN_GOLD_BONDS) {
  SYMBOL_TO_ISIN[sgb.symbol.toUpperCase()] = sgb.isin;
  if (sgb.isin) {
    SYMBOL_TO_ISIN[sgb.isin.toUpperCase()] = sgb.isin;
  }
}

export const toNseKey = (symbol: string): string => {
  const upper = symbol.toUpperCase();
  if (upper.startsWith("NSE_") || upper.startsWith("BSE_") || upper.startsWith("MCX_")) return upper;
  if (/^IN[A-Z0-9]{10}$/.test(upper)) return `NSE_EQ|${upper}`;
  const isin = SYMBOL_TO_ISIN[upper] || upper;
  return `NSE_EQ|${isin}`;
};

export const toBseKey = (symbol: string): string => {
  const upper = symbol.toUpperCase();
  if (upper.startsWith("NSE_") || upper.startsWith("BSE_") || upper.startsWith("MCX_")) return upper;
  if (/^IN[A-Z0-9]{10}$/.test(upper)) return `BSE_EQ|${upper}`;
  const isin = SYMBOL_TO_ISIN[upper] || upper;
  return `BSE_EQ|${isin}`;
};

export const MCX_SYMBOL_TO_KEY: Record<string, string> = {
  GOLD: "MCX_FO|495213",
  SILVER: "MCX_FO|495214",
  CRUDEOIL: "MCX_FO|573422",
  CRUDE_OIL: "MCX_FO|573422",
  BRENT: "MCX_FO|573422",
  BRENT_CRUDE: "MCX_FO|573422",
  NATURALGAS: "MCX_FO|574319",
  NATURAL_GAS: "MCX_FO|574319",
  COPPER: "MCX_FO|578634",
  ALUMINIUM: "MCX_FO|578635",
  ZINC: "MCX_FO|578636",
  LEAD: "MCX_FO|578637",
  NICKEL: "MCX_FO|578638",
  COTTON: "MCX_FO|578639",
  MENTHAOIL: "MCX_FO|578640",
};

// Auto-seed commodities from UPSTOX_COMMODITIES_CATALOG
for (const comm of UPSTOX_COMMODITIES_CATALOG) {
  MCX_SYMBOL_TO_KEY[comm.symbol.toUpperCase()] = comm.upstoxInstrumentKey;
  MCX_SYMBOL_TO_KEY[comm.isin.toUpperCase()] = comm.upstoxInstrumentKey;
  MCX_SYMBOL_TO_KEY[comm.symbol.replace(/_/g, "").toUpperCase()] = comm.upstoxInstrumentKey;
}

export const toMcxKey = (symbol: string): string => {
  const upper = symbol.toUpperCase().replace(/\s+/g, "").replace(/^COMMODITY-/, "").replace(/^MCX-/, "");
  if (symbol.toUpperCase().startsWith("MCX_FO|") || symbol.toUpperCase().startsWith("MCX_")) return symbol.toUpperCase();
  return MCX_SYMBOL_TO_KEY[upper] || `MCX_FO|${upper}`;
};

// ── Service Class ──────────────────────────────────────────────────────────────

class UpstoxMarketDataService {
  private client: AxiosInstance | null = null;
  private accessToken: string | null = null;

  /** Tracks the first moment an AUTH_EXPIRED error was detected this process lifetime. */
  private tokenExpiredAt: number | null = null;

  /** 2-Tier Caching & In-Flight Deduplication for high performance */
  private quoteCache = new Map<string, { quote: UpstoxQuote; expiresAt: number }>();
  private inFlightQuotes = new Map<string, Promise<UpstoxServiceResult<UpstoxQuote>>>();
  private bodMasterCache: { expiresAt: number; data: Array<Record<string, any>> } | null = null;

  /**
   * Clears cached quote and BOD instrument master entries (used after corporate renames/ISIN updates).
   */
  public clearCaches(symbolsOrIsins?: string[]): void {
    if (!symbolsOrIsins || symbolsOrIsins.length === 0) {
      this.quoteCache.clear();
      this.bodMasterCache = null;
      return;
    }
    const upperTargets = new Set(symbolsOrIsins.map((s) => s.trim().toUpperCase()));
    for (const key of this.quoteCache.keys()) {
      const upperKey = key.toUpperCase();
      for (const target of upperTargets) {
        if (upperKey.includes(target)) {
          this.quoteCache.delete(key);
          break;
        }
      }
    }
    this.bodMasterCache = null;
  }

  /** Exponential backoff delays (ms): 400ms → 800ms → 1600ms */
  private readonly RETRY_DELAYS = [400, 800, 1600];

  /**
   * Days until token needs rotation.
   * Upstox tokens are valid for ~1 year. We warn at 30 days before expiry.
   */
  private static readonly TOKEN_LIFETIME_DAYS = 365;
  private static readonly TOKEN_WARN_DAYS_BEFORE = 30;

  constructor() {
    this.init();
  }

  private init(): void {
    const token = process.env.UPSTOX_ACCESS_TOKEN || process.env.UPSTOX_ANALYTICS_TOKEN;
    if (!token) {
      logger.warn("[Upstox] UPSTOX_ACCESS_TOKEN / UPSTOX_ANALYTICS_TOKEN not set — service inactive.", {
        event: "UPSTOX_SERVICE_INACTIVE",
        status: "SKIPPED",
        message: "Set UPSTOX_ACCESS_TOKEN or UPSTOX_ANALYTICS_TOKEN via: https://account.upstox.com/developer/apps",
      });
      return;
    }
    this.accessToken = token;
    this.client = axios.create({
      baseURL: UPSTOX_BASE_URL,
      timeout: 10_000,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Api-Version": "2.0",
      },
    });
    logger.info("[Upstox] Market Data Service initialized", {
      event: "UPSTOX_SERVICE_READY",
      status: "SUCCESS",
    });

    // ── Proactive yearly-rotation warning ──────────────────────────────────
    this.checkTokenAge();
  }

  /**
   * Proactive token age verification and alert dispatch.
   */
  checkTokenAge(): {
    configured: boolean;
    daysSinceIssued: number | null;
    daysRemaining: number | null;
    isExpiringSoon: boolean;
  } {
    const issuedAtStr = process.env.UPSTOX_TOKEN_ISSUED_AT;
    if (!issuedAtStr) {
      return {
        configured: this.isReady(),
        daysSinceIssued: null,
        daysRemaining: null,
        isExpiringSoon: false,
      };
    }

    const issuedAt = new Date(issuedAtStr);
    if (Number.isNaN(issuedAt.getTime())) {
      logger.warn(
        "[Upstox] UPSTOX_TOKEN_ISSUED_AT is not a valid ISO date — token age check skipped",
        {
          event: "UPSTOX_TOKEN_ISSUED_AT_INVALID",
          value: issuedAtStr,
        },
      );
      return {
        configured: this.isReady(),
        daysSinceIssued: null,
        daysRemaining: null,
        isExpiringSoon: false,
      };
    }

    const daysSince = (Date.now() - issuedAt.getTime()) / 86_400_000;
    const daysRemaining =
      UpstoxMarketDataService.TOKEN_LIFETIME_DAYS - daysSince;
    const warnThreshold =
      UpstoxMarketDataService.TOKEN_LIFETIME_DAYS -
      UpstoxMarketDataService.TOKEN_WARN_DAYS_BEFORE;
    const isExpiringSoon = daysSince > warnThreshold;

    logger.info("[Upstox] Token age check", {
      event: "UPSTOX_TOKEN_AGE_CHECK",
      issued_at: issuedAtStr,
      days_since_issued: Math.round(daysSince),
      days_remaining: Math.round(daysRemaining),
      is_expiring_soon: isExpiringSoon,
    });

    if (isExpiringSoon) {
      const expiryDate = new Date(
        issuedAt.getTime() +
          UpstoxMarketDataService.TOKEN_LIFETIME_DAYS * 86_400_000,
      ).toDateString();
      opsAlertService
        .fire({
          code: "UPSTOX_TOKEN_EXPIRY_WARNING",
          severity: "WARNING",
          title: `⚠️ Upstox Token Expires in ~${Math.ceil(daysRemaining)} Days`,
          message:
            `Token issued ${Math.round(daysSince)} days ago. ` +
            `Estimated expiry: ${expiryDate}. ` +
            `Rotate before expiry to avoid pricing degradation.`,
          action:
            "gcloud run services update fintekpro-app " +
            "--region=asia-south1 " +
            '--update-env-vars="UPSTOX_ACCESS_TOKEN=<new_token>,UPSTOX_TOKEN_ISSUED_AT=<today_iso>"',
        })
        .catch(() => {});
    }

    return {
      configured: this.isReady(),
      daysSinceIssued: Math.round(daysSince),
      daysRemaining: Math.round(daysRemaining),
      isExpiringSoon,
    };
  }

  /** Returns true if UPSTOX_ACCESS_TOKEN is configured. */
  isReady(): boolean {
    return this.client !== null && this.accessToken !== null;
  }

  /**
   * Hot-reload the service with a new token (in-process, no restart required).
   * Called by the admin token-rotation endpoint after updating the secret.
   *
   * @param newToken  The new Upstox access token
   * @param issuedAt  ISO date string YYYY-MM-DD for the token issue date
   */
  hotReload(newToken: string, issuedAt: string): void {
    process.env.UPSTOX_ACCESS_TOKEN = newToken;
    process.env.UPSTOX_TOKEN_ISSUED_AT = issuedAt;
    this.tokenExpiredAt = null; // clear any existing expiry flag
    this.client = null;
    this.accessToken = null;
    this.init();
    logger.info("[Upstox] Service hot-reloaded with new token", {
      event: "UPSTOX_TOKEN_HOT_RELOAD",
      issued_at: issuedAt,
      status: "SUCCESS",
    });
  }

  /**
   * Probe the token with a canary getLTP call for RELIANCE.
   * Used by eodPricingHealthCheck() at startup.
   *
   * @returns "ok" | "expired" | "inactive"
   */
  async probeToken(): Promise<"ok" | "expired" | "inactive"> {
    if (!this.isReady()) return "inactive";
    try {
      const r = await this.getLTP("RELIANCE", "NSE");
      if (r.error?.error_code === "AUTH_EXPIRED") return "expired";
      return r.success ? "ok" : "inactive";
    } catch {
      return "inactive";
    }
  }

  /**
   * Returns token health metadata for observability.
   */
  getTokenHealth(): {
    configured: boolean;
    expiredSince: string | null;
    daysSinceIssued: number | null;
  } {
    const issuedAtStr = process.env.UPSTOX_TOKEN_ISSUED_AT;
    let daysSinceIssued: number | null = null;
    if (issuedAtStr) {
      const issuedAt = new Date(issuedAtStr);
      if (!Number.isNaN(issuedAt.getTime())) {
        daysSinceIssued = Math.round((Date.now() - issuedAt.getTime()) / 86_400_000);
      }
    }
    return {
      configured: this.isReady(),
      expiredSince: this.tokenExpiredAt
        ? new Date(this.tokenExpiredAt).toISOString()
        : null,
      daysSinceIssued,
    };
  }

  /**
   * Resolves a symbol or ISIN to its canonical Upstox instrument key.
   * Supports NSE/BSE equities, MCX commodities, F&O, and Currency/IRD segments (NCD_FO, BCD_FO).
   * If the symbol is not in memory, performs a fast DB lookup against derivative_contracts / listed_stocks.
   */
  async resolveInstrumentKey(
    symbolOrIsin: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO" = "NSE"
  ): Promise<string> {
    const upper = symbolOrIsin.toUpperCase();
    if (
      upper.startsWith("NSE_") ||
      upper.startsWith("BSE_") ||
      upper.startsWith("MCX_") ||
      upper.startsWith("NCD_FO|") ||
      upper.startsWith("BCD_FO|")
    ) {
      return upper;
    }
    if (exchange === "MCX" || upper.startsWith("COMMODITY-") || upper.startsWith("MCX-") || MCX_SYMBOL_TO_KEY[upper]) {
      return toMcxKey(upper);
    }
    if (DERIVATIVE_UNDERLYING_MAP[upper]) return DERIVATIVE_UNDERLYING_MAP[upper];
    if (/^IN[A-Z0-9]{10}$/.test(upper)) {
      const eqExchange = exchange === "NCD_FO" || exchange === "BCD_FO" ? "NSE" : exchange;
      return `${eqExchange}_EQ|${upper}`;
    }
    if (SYMBOL_TO_ISIN[upper]) {
      const eqExchange = exchange === "NCD_FO" || exchange === "BCD_FO" ? "NSE" : exchange;
      return `${eqExchange}_EQ|${SYMBOL_TO_ISIN[upper]}`;
    }

    // Fast check for derivative contracts (F&O, Currency Derivatives, and Interest Rate Futures)
    const isCdsExchange = exchange === "NCD_FO" || exchange === "BCD_FO";
    if (isCdsExchange || upper.includes("CE") || upper.includes("PE") || upper.includes("FUT")) {
      try {
        const { db } = await import("../db");
        const { derivativeContracts } = await import("@shared/schema");
        const { and, eq } = await import("drizzle-orm");
        const whereClause = isCdsExchange
          ? and(
              eq(derivativeContracts.tradingsymbol, upper),
              eq(derivativeContracts.exchange, exchange)
            )
          : eq(derivativeContracts.tradingsymbol, upper);
        const [contract] = await db
          .select({ instrumentKey: derivativeContracts.instrumentKey })
          .from(derivativeContracts)
          .where(whereClause)
          .limit(1);
        if (contract?.instrumentKey) return contract.instrumentKey;
      } catch {
        // Non-fatal
      }
    }

    // Lazy load from DB if not yet cached
    try {
      const { db } = await import("../db");
      const { listedStocks } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [stock] = await db
        .select({ isin: listedStocks.isin })
        .from(listedStocks)
        .where(eq(listedStocks.symbol, upper))
        .limit(1);
      if (stock?.isin) {
        SYMBOL_TO_ISIN[upper] = stock.isin;
        return `${exchange}_EQ|${stock.isin}`;
      }

      // Check isin_registry
      const { isinRegistry } = await import("@shared/schema");
      const [isinRec] = await db
        .select({ isin: isinRegistry.isin })
        .from(isinRegistry)
        .where(eq(isinRegistry.nseSymbol, upper))
        .limit(1);
      if (isinRec?.isin) {
        SYMBOL_TO_ISIN[upper] = isinRec.isin;
        return `${exchange}_EQ|${isinRec.isin}`;
      }
    } catch {
      // Non-fatal fallback
    }

    // Dynamic Upstox Instrument Search resolution
    if (this.client) {
      try {
        const searchRes = await this.client.get("/instruments/search", {
          params: { query: upper, exchange },
        });
        const items = searchRes.data?.data || [];
        const match = items.find(
          (d: any) =>
            d.trading_symbol?.toUpperCase() === upper &&
            (d.segment === `${exchange}_EQ` || d.segment === `${exchange}_INDEX`)
        );
        if (match?.isin) {
          SYMBOL_TO_ISIN[upper] = match.isin;
          return `${exchange}_EQ|${match.isin}`;
        }
        if (match?.instrument_key) {
          return match.instrument_key;
        }
      } catch {
        // dynamic search failed, proceed to fallback
      }
    }

    return `${exchange}_EQ|${upper}`;
  }

  // ── Single LTP ─────────────────────────────────────────────────────────────

  // ── 2-Tier Caching & In-Flight Helpers ─────────────────────────────────────

  /**
   * Dynamic cache TTL:
   * 15 seconds during live market hours (9:15 to 15:30 IST, weekdays),
   * 1 hour off-market.
   */
  private _getCacheTTL(): number {
    const now = new Date();
    // Convert to IST (UTC + 5:30)
    const istTime = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    const day = istTime.getUTCDay();
    const hours = istTime.getUTCHours();
    const minutes = istTime.getUTCMinutes();
    const currentMinute = hours * 60 + minutes;
    const marketOpen = 9 * 60 + 15;
    const marketClose = 15 * 60 + 30;

    const isMarketHours =
      day >= 1 && day <= 5 && currentMinute >= marketOpen && currentMinute <= marketClose;
    return isMarketHours ? 15_000 : 3_600_000;
  }

  private async _getCachedQuote(
    symbolOrIsin: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO"
  ): Promise<UpstoxQuote | null> {
    const key = `${exchange}:${symbolOrIsin.toUpperCase()}`;
    const now = Date.now();
    // Tier 0: In-memory
    const mem = this.quoteCache.get(key);
    if (mem && mem.expiresAt > now) {
      return mem.quote;
    }

    // Tier 1: Shared Redis
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        const val = await redis.get(`quote:${key}`);
        if (val) {
          const parsed = JSON.parse(val) as UpstoxQuote;
          this.quoteCache.set(key, {
            quote: parsed,
            expiresAt: now + Math.min(this._getCacheTTL(), 30_000),
          });
          return parsed;
        }
      }
    } catch {
      // Non-fatal fallback
    }
    return null;
  }

  private async _setCachedQuote(
    symbolOrIsin: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO",
    quote: UpstoxQuote
  ): Promise<void> {
    const key = `${exchange}:${symbolOrIsin.toUpperCase()}`;
    const ttlMs = this._getCacheTTL();
    this.quoteCache.set(key, { quote, expiresAt: Date.now() + ttlMs });

    // Asynchronously write to Redis
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis) {
        const ttlSec = Math.max(5, Math.round(ttlMs / 1000));
        await redis.setEx(`quote:${key}`, ttlSec, JSON.stringify(quote));
      }
    } catch {
      // Non-fatal
    }
  }

  /**
   * Get Last Traded Price for a single symbol.
   * Leverages 2-tier caching (In-Memory + Shared Redis).
   *
   * @param symbol   NSE/BSE ticker e.g. "RELIANCE"
   * @param exchange "NSE" (default) or "BSE"
   *
   * Edge cases:
   *   - Returns error if UPSTOX_ACCESS_TOKEN not set
   *   - 429: retryable=true, exponential backoff applied automatically
   *   - 401: retryable=false, caller must rotate UPSTOX_ACCESS_TOKEN
   */
  async getLTP(
    symbol: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO" = "NSE"
  ): Promise<UpstoxServiceResult<UpstoxQuote>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxQuote>();

    // Fast path: check 2-tier cache
    const cached = await this._getCachedQuote(symbol, exchange);
    if (cached) {
      return {
        success: true,
        data: cached,
        meta: this._meta(t0),
      };
    }

    let key = await this.resolveInstrumentKey(symbol, exchange);

    const result = await this._withRetry<UpstoxQuote>(async () => {
      let res = await this.client!.get("/market-quote/ltp", {
        params: { instrument_key: key },
      });
      let dataObj = (res.data?.data ?? {}) as Record<string, any>;
      let raw =
        dataObj[key] ??
        dataObj[`${exchange}_EQ:${symbol.toUpperCase()}`] ??
        dataObj[`${exchange}_EQ|${symbol.toUpperCase()}`] ??
        Object.values(dataObj)[0];

      // Self-healing: if initial key yielded no last_price and wasn't dynamically verified, search Upstox instruments
      if (!raw?.last_price && !symbol.toUpperCase().startsWith("IN")) {
        try {
          const searchRes = await this.client!.get("/instruments/search", {
            params: { query: symbol.toUpperCase(), exchange },
          });
          const items = searchRes.data?.data || [];
          const match = items.find(
            (d: any) =>
              d.trading_symbol?.toUpperCase() === symbol.toUpperCase() &&
              d.segment === `${exchange}_EQ`
          );
          if (match?.isin && `${exchange}_EQ|${match.isin}` !== key) {
            key = `${exchange}_EQ|${match.isin}`;
            SYMBOL_TO_ISIN[symbol.toUpperCase()] = match.isin;
            res = await this.client!.get("/market-quote/ltp", {
              params: { instrument_key: key },
            });
            dataObj = (res.data?.data ?? {}) as Record<string, any>;
            raw = dataObj[key] ?? Object.values(dataObj)[0];
          }
        } catch { /* proceed */ }
      }

      if (!raw?.last_price) {
        return {
          success: false,
          error: {
            error_code: "NO_DATA",
            message: `No LTP data for ${symbol} on ${exchange}`,
            retryable: false,
          },
          meta: this._meta(t0),
        };
      }
      return {
        success: true,
        data: this._mapLtp(raw.symbol ?? symbol, exchange, raw),
        meta: this._meta(t0),
      };
    }, t0);

    if (result.success && result.data) {
      void this._setCachedQuote(symbol, exchange, result.data);
    }
    return result;
  }

  // ── Batch Quotes (up to 500 symbols) ───────────────────────────────────────

  /**
   * Get full OHLCV quotes for multiple symbols in one request.
   * Automatically chunks into batches of 500 if needed.
   *
   * @param symbols  Array of tickers e.g. ["RELIANCE", "TCS", "HDFCBANK"]
   * @param exchange "NSE" (default) or "BSE"
   */
  async getBatchQuotes(
    symbols: string[],
    exchange: "NSE" | "BSE" | "NCD_FO" | "BCD_FO" = "NSE"
  ): Promise<UpstoxServiceResult<Map<string, UpstoxQuote>>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<Map<string, UpstoxQuote>>();

    const resultMap = new Map<string, UpstoxQuote>();

    // Chunk into batches of 500 (Upstox limit)
    for (let i = 0; i < symbols.length; i += 500) {
      const chunk = symbols.slice(i, i + 500);
      const keyToSymbolMap = new Map<string, string>();
      const keys = await Promise.all(
        chunk.map(async (s) => {
          const k = await this.resolveInstrumentKey(s, exchange);
          const sUpper = s.toUpperCase().trim();
          keyToSymbolMap.set(k.toUpperCase(), sUpper);
          const parts = k.split(/[:|]/);
          if (parts[1]) keyToSymbolMap.set(parts[1].toUpperCase(), sUpper);
          return k;
        })
      );

      const chunkResult = await this._withRetry<Record<string, unknown>>(async () => {
        const res = await this.client!.get("/market-quote/quotes", {
          params: { instrument_key: keys.join(",") },
        });
        return {
          success: true,
          data: res.data?.data ?? {},
          meta: this._meta(t0),
        };
      }, t0);

      if (!chunkResult.success) {
        logger.warn("[Upstox] Batch chunk failed", {
          event: "UPSTOX_BATCH_CHUNK_FAILED",
          status: "FAILURE",
          message: chunkResult.error?.message,
          error_code: chunkResult.error?.error_code,
          retryable: chunkResult.error?.retryable ?? false,
        });
        continue;
      }

      const raw = (chunkResult.data ?? {}) as Record<string, any>;
      // Map both by exact key, symbol, and reverse-resolved requested symbol
      for (const [resKey, quoteObj] of Object.entries(raw)) {
        const q = quoteObj as any;
        const resKeyUpper = resKey.toUpperCase();
        const parts = resKeyUpper.split(/[:|]/);
        const token = parts[1] || parts[0];
        const originalSym = keyToSymbolMap.get(resKeyUpper) || keyToSymbolMap.get(token) || q?.symbol || token;
        if (originalSym && q?.last_price) {
          const mapped = this._mapFullQuote(originalSym, exchange, q);
          resultMap.set(originalSym.toUpperCase(), mapped);
          void this._setCachedQuote(originalSym.toUpperCase(), exchange, mapped);
          if (token && token !== originalSym) {
            resultMap.set(token.toUpperCase(), mapped);
            void this._setCachedQuote(token.toUpperCase(), exchange, mapped);
          }
          if (q.instrument_token) {
            const tokenIsin = q.instrument_token.split(/[:|]/)[1];
            if (tokenIsin) {
              resultMap.set(tokenIsin.toUpperCase(), mapped);
              void this._setCachedQuote(tokenIsin.toUpperCase(), exchange, mapped);
              const mappedSym = keyToSymbolMap.get(tokenIsin.toUpperCase());
              if (mappedSym) {
                resultMap.set(mappedSym, mapped);
                void this._setCachedQuote(mappedSym, exchange, mapped);
              }
            }
          }
        }
      }

      // Ensure all requested chunk symbols have an entry if their mapped ISIN or token was resolved
      for (const reqSym of chunk) {
        const upper = reqSym.toUpperCase().trim();
        if (!resultMap.has(upper)) {
          const mappedIsin = SYMBOL_TO_ISIN[upper];
          if (mappedIsin && resultMap.has(mappedIsin)) {
            const mapped = resultMap.get(mappedIsin)!;
            resultMap.set(upper, mapped);
            void this._setCachedQuote(upper, exchange, mapped);
          }
        }
      }
    }

    return { success: true, data: resultMap, meta: this._meta(t0) };
  }

  /**
   * Get full OHLC quote (open, high, low, close, volume) for a single ticker or ISIN.
   * Leverages 2-tier caching (In-Memory + Shared Redis) and in-flight deduplication.
   */
  async getFullQuote(
    symbolOrIsin: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO" = "NSE"
  ): Promise<UpstoxServiceResult<UpstoxQuote>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxQuote>();

    // Fast path: check 2-tier cache
    const cached = await this._getCachedQuote(symbolOrIsin, exchange);
    if (cached) {
      return {
        success: true,
        data: cached,
        meta: this._meta(t0),
      };
    }

    // In-flight deduplication
    const inflightKey = `${exchange}:${symbolOrIsin.toUpperCase()}`;
    if (this.inFlightQuotes.has(inflightKey)) {
      return this.inFlightQuotes.get(inflightKey)!;
    }

    const key = await this.resolveInstrumentKey(symbolOrIsin, exchange);

    const fetchPromise = this._withRetry<UpstoxQuote>(async () => {
      const res = await this.client!.get("/market-quote/quotes", {
        params: { instrument_key: key },
      });
      const dataObj = (res.data?.data ?? {}) as Record<string, any>;
      const raw =
        dataObj[key] ??
        dataObj[`${exchange}_EQ:${symbolOrIsin.toUpperCase()}`] ??
        dataObj[`${exchange}_EQ|${symbolOrIsin.toUpperCase()}`] ??
        Object.values(dataObj)[0];

      if (!raw || (!raw.last_price && !raw.ohlc?.close)) {
        // Fallback to getLTP if quotes endpoint had no match
        return this.getLTP(symbolOrIsin, exchange);
      }
      return {
        success: true,
        data: this._mapFullQuote(raw.symbol ?? symbolOrIsin, exchange, raw),
        meta: this._meta(t0),
      };
    }, t0).then((result) => {
      if (result.success && result.data) {
        void this._setCachedQuote(symbolOrIsin, exchange, result.data);
      }
      return result;
    }).finally(() => {
      this.inFlightQuotes.delete(inflightKey);
    });

    this.inFlightQuotes.set(inflightKey, fetchPromise);
    return fetchPromise;
  }

  /**
   * Quote endpoint providing LTP along with full dayHigh, dayLow and OHLC metrics.
   */
  async getQuote(
    symbol: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO" = "NSE"
  ): Promise<UpstoxServiceResult<UpstoxQuote>> {
    return this.getFullQuote(symbol, exchange);
  }

  // ── Historical OHLCV ───────────────────────────────────────────────────────

  /**
   * Get historical OHLCV candles for a symbol.
   *
   * @param symbol    NSE/BSE ticker e.g. "RELIANCE" or MCX symbol e.g. "GOLD", "CRUDEOIL"
   * @param interval  "1minute" | "30minute" | "day" | "week" | "month"
   * @param fromDate  "YYYY-MM-DD"
   * @param toDate    "YYYY-MM-DD"
   * @param exchange  "NSE" (default), "BSE", or "MCX"
   */
  async getHistoricalData(
    symbol: string,
    interval: "1minute" | "30minute" | "day" | "week" | "month",
    fromDate: string,
    toDate: string,
    exchange: "NSE" | "BSE" | "MCX" = "NSE"
  ): Promise<UpstoxServiceResult<UpstoxHistoricalCandle[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxHistoricalCandle[]>();

    const key =
      exchange === "MCX"
        ? toMcxKey(symbol)
        : await this.resolveInstrumentKey(symbol, exchange);
    const encodedKey = encodeURIComponent(key);
    const cacheKey = `upstox:candles:${encodedKey}:${interval}:${fromDate}:${toDate}`;

    // Compute TTL: past daily candles are immutable (24h cache), intraday/current day is 60s/3600s
    const isPastPeriod = toDate < new Date().toISOString().split("T")[0];
    const isIntraday = interval === "1minute" || interval === "30minute";
    const isLiveMarket = this._getCacheTTL() === 15_000;
    const ttlSec = isPastPeriod && !isIntraday ? 86400 : isLiveMarket ? 60 : 3600;

    // Tier 1: Shared Redis Cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as UpstoxHistoricalCandle[];
          return {
            success: true,
            data: sortUpstoxCandlesChronologically(parsed),
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    return this._withRetry<UpstoxHistoricalCandle[]>(async () => {
      const res = await this.client!.get(
        `/historical-candle/${encodedKey}/${interval}/${toDate}/${fromDate}`
      );
      const candles = res.data?.data?.candles;
      if (!Array.isArray(candles)) {
        return {
          success: false,
          error: {
            error_code: "NO_CANDLES",
            message: `No historical data for ${symbol} (${fromDate} to ${toDate})`,
            retryable: false,
          },
          meta: this._meta(t0),
        };
      }
      // Upstox V2 returns candles newest-first (descending); normalize to chronological oldest-first
      const mappedCandles: UpstoxHistoricalCandle[] = sortUpstoxCandlesChronologically(
        candles.map(([ts, open, high, low, close, volume]: any[]) => ({
          timestamp: String(ts),
          open: Number(open),
          high: Number(high),
          low: Number(low),
          close: Number(close),
          volume: Number(volume),
        })),
      );

      // Asynchronously cache in Redis
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, ttlSec, JSON.stringify(mappedCandles));
        }
      } catch {
        // Non-fatal
      }

      return {
        success: true,
        data: mappedCandles,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Purpose: Fetch current-session intraday OHLCV candles from Upstox API v2 (`/historical-candle/intraday`).
   * Inputs:  symbol (NSE/BSE/MCX ticker or instrument key), interval ("1minute" | "30minute"), exchange.
   * Outputs: Chronologically ordered UpstoxServiceResult<UpstoxHistoricalCandle[]>.
   * Edge cases: Returns inactive when Upstox token is missing; Redis caches 60s live / 900s off-market.
   */
  async getIntradayCandles(
    symbol: string,
    interval: "1minute" | "30minute" = "30minute",
    exchange: "NSE" | "BSE" | "MCX" = "NSE"
  ): Promise<UpstoxServiceResult<UpstoxHistoricalCandle[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxHistoricalCandle[]>();

    const key =
      exchange === "MCX"
        ? toMcxKey(symbol)
        : await this.resolveInstrumentKey(symbol, exchange);
    const encodedKey = encodeURIComponent(key);
    const cacheKey = `upstox:intraday:${encodedKey}:${interval}`;
    const isLiveMarket = this._getCacheTTL() === 15_000;
    const ttlSec = isLiveMarket ? 60 : 900;

    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as UpstoxHistoricalCandle[];
          return {
            success: true,
            data: sortUpstoxCandlesChronologically(parsed),
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    return this._withRetry<UpstoxHistoricalCandle[]>(async () => {
      const res = await this.client!.get(
        `/historical-candle/intraday/${encodedKey}/${interval}`
      );
      const candles = res.data?.data?.candles;
      if (!Array.isArray(candles)) {
        return {
          success: false,
          error: {
            error_code: "NO_INTRADAY_CANDLES",
            message: `No intraday ${interval} candles for ${symbol}`,
            retryable: false,
          },
          meta: this._meta(t0),
        };
      }
      const mappedCandles: UpstoxHistoricalCandle[] = sortUpstoxCandlesChronologically(
        candles.map(([ts, open, high, low, close, volume]: any[]) => ({
          timestamp: String(ts),
          open: Number(open),
          high: Number(high),
          low: Number(low),
          close: Number(close),
          volume: Number(volume),
        })),
      );

      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, ttlSec, JSON.stringify(mappedCandles));
        }
      } catch {
        // Non-fatal cache write
      }

      return {
        success: true,
        data: mappedCandles,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Purpose: Merge recent multi-day 30m historical candles with today's live intraday 30m candles.
   * Inputs:  symbol, lookbackDays (default 5 calendar days), exchange ("NSE" | "BSE").
   * Outputs: Deduplicated chronologically ordered UpstoxHistoricalCandle[].
   * Edge cases: Degrades cleanly to whichever feed succeeded; returns [] when inactive or both fail.
   */
  async getMergedIntraday30mCandles(
    symbol: string,
    lookbackDays = 5,
    exchange: "NSE" | "BSE" = "NSE"
  ): Promise<UpstoxHistoricalCandle[]> {
    if (!this.isReady()) return [];
    const now = new Date();
    const toDate = now.toISOString().split("T")[0];
    const fromDate = new Date(now.getTime() - Math.max(1, lookbackDays) * 86_400_000)
      .toISOString()
      .split("T")[0];

    const [histRes, intraRes] = await Promise.allSettled([
      this.getHistoricalData(symbol, "30minute", fromDate, toDate, exchange),
      this.getIntradayCandles(symbol, "30minute", exchange),
    ]);

    const byTs = new Map<string, UpstoxHistoricalCandle>();
    const ingest = (res: PromiseSettledResult<UpstoxServiceResult<UpstoxHistoricalCandle[]>>) => {
      if (res.status !== "fulfilled" || !res.value.success || !Array.isArray(res.value.data)) return;
      for (const c of res.value.data) {
        if (c && c.timestamp && Number.isFinite(c.close) && c.close > 0) {
          byTs.set(String(c.timestamp), c);
        }
      }
    };
    ingest(histRes);
    ingest(intraRes);

    return sortUpstoxCandlesChronologically(Array.from(byTs.values()));
  }

  // ── Nifty 50 / Sensex Index ────────────────────────────────────────────────

  /**
   * Get Nifty 50 index LTP — market benchmark for portfolio analytics.
   * Used in portfolio-risk-guard.ts for market regime detection.
   */
  async getNiftyLTP(): Promise<UpstoxServiceResult<UpstoxQuote>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxQuote>();

    const cacheKey = "upstox:index:nifty50";
    const ttlSec = Math.max(5, Math.round(this._getCacheTTL() / 1000));

    // Tier 1: Shared Redis Cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return {
            success: true,
            data: JSON.parse(cached) as UpstoxQuote,
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    const INDEX_KEY = "NSE_INDEX|Nifty 50";
    return this._withRetry<UpstoxQuote>(async () => {
      const res = await this.client!.get("/market-quote/ltp", {
        params: { instrument_key: INDEX_KEY },
      });
      const dataObj = (res.data?.data ?? {}) as Record<string, any>;
      const raw = dataObj[INDEX_KEY] ?? dataObj["NSE_INDEX:Nifty 50"] ?? Object.values(dataObj)[0];
      if (!raw?.last_price) {
        return {
          success: false,
          error: {
            error_code: "NO_INDEX_DATA",
            message: "Nifty 50 LTP unavailable",
            retryable: true,
          },
          meta: this._meta(t0),
        };
      }
      const quote: UpstoxQuote = {
        symbol: "NIFTY50",
        exchange: "NSE",
        last_price: Number(raw.last_price),
        previous_close: raw.ohlc?.close ? Number(raw.ohlc.close) : undefined,
        timestamp: Date.now(),
        data_source: "UPSTOX",
        engine_version: ENGINE_VERSION,
      };

      // Asynchronously cache in Redis
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, ttlSec, JSON.stringify(quote));
        }
      } catch {
        // Non-fatal
      }

      return {
        success: true,
        data: quote,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Get all major Indian market benchmark indices in a single fast call (Nifty 50, Nifty Bank, Sensex).
   */
  async getMajorIndices(): Promise<UpstoxServiceResult<Record<string, UpstoxQuote>>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<Record<string, UpstoxQuote>>();

    const cacheKey = "upstox:indices:major";
    const ttlSec = Math.max(5, Math.round(this._getCacheTTL() / 1000));

    // Tier 1: Shared Redis Cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return {
            success: true,
            data: JSON.parse(cached) as Record<string, UpstoxQuote>,
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    const keys = "NSE_INDEX|Nifty 50,NSE_INDEX|Nifty Bank,BSE_INDEX|SENSEX";
    return this._withRetry<Record<string, UpstoxQuote>>(async () => {
      const res = await this.client!.get("/market-quote/ltp", {
        params: { instrument_key: keys },
      });
      const dataObj = (res.data?.data ?? {}) as Record<string, any>;
      const result: Record<string, UpstoxQuote> = {};

      const mapIndex = (key: string, symbol: string, exchange: "NSE" | "BSE") => {
        const raw =
          dataObj[key] ??
          Object.values(dataObj).find(
            (v: any) => v?.instrument_token === key || v?.symbol === symbol
          );
        if (raw?.last_price) {
          result[symbol] = {
            symbol,
            exchange,
            last_price: Number(raw.last_price),
            previous_close: raw.ohlc?.close ? Number(raw.ohlc.close) : undefined,
            timestamp: Date.now(),
            data_source: "UPSTOX",
            engine_version: ENGINE_VERSION,
          };
        }
      };

      mapIndex("NSE_INDEX|Nifty 50", "NIFTY50", "NSE");
      mapIndex("NSE_INDEX|Nifty Bank", "BANKNIFTY", "NSE");
      mapIndex("BSE_INDEX|SENSEX", "SENSEX", "BSE");

      // Asynchronously cache in Redis
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, ttlSec, JSON.stringify(result));
        }
      } catch {
        // Non-fatal
      }

      return {
        success: true,
        data: result,
        meta: this._meta(t0),
      };
    }, t0);
  }

  // ── MCX Commodity Market Quotes ─────────────────────────────────────────────

  /**
   * Fetches real-time native quotes for core MCX commodities (Gold, Silver, Crude Oil, Natural Gas, Copper),
   * persists them into PostgreSQL `mcx_commodity_quotes` and updates the `commodities` master table.
   *
   * @param options.persistToDb Whether to persist/upsert into PostgreSQL tables (default: true)
   */
  async getMCXCommodityQuotes(
    options: { persistToDb?: boolean } = { persistToDb: true }
  ): Promise<UpstoxServiceResult<Record<string, UpstoxMCXQuote>>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<Record<string, UpstoxMCXQuote>>();

    const COMMODITIES_CONFIG = [
      { id: "CRUDE_OIL" as const, query: "CRUDEOIL", defaultKey: "MCX_FO|573422", unit: "₹ / bbl", name: "Crude Oil" },
      { id: "GOLD" as const, query: "GOLD", defaultKey: "MCX_FO|495213", unit: "₹ / 10g", name: "Gold 24K" },
      { id: "SILVER" as const, query: "SILVER", defaultKey: "MCX_FO|495214", unit: "₹ / 1kg", name: "Silver" },
      { id: "NATURAL_GAS" as const, query: "NATURALGAS", defaultKey: "MCX_FO|574319", unit: "₹ / mmBtu", name: "Natural Gas" },
      { id: "COPPER" as const, query: "COPPER", defaultKey: "MCX_FO|578634", unit: "₹ / kg", name: "Copper" },
    ];

    return this._withRetry<Record<string, UpstoxMCXQuote>>(async () => {
      // 1. Resolve active near-month contract keys
      const resolvedContracts: Array<{
        id: "CRUDE_OIL" | "GOLD" | "SILVER" | "NATURAL_GAS" | "COPPER";
        key: string;
        tradingSymbol: string;
        unit: string;
        name: string;
        expiry?: string;
        lotSize?: number;
      }> = [];

      for (const config of COMMODITIES_CONFIG) {
        let activeKey = config.defaultKey;
        let tradingSymbol = `${config.query} FUT`;
        let expiry: string | undefined;
        let lotSize: number | undefined;

        try {
          const searchRes = await this.client!.get("/instruments/search", {
            params: { query: config.query, exchanges: "MCX" },
          });
          const futs = (searchRes.data?.data || []).filter(
            (x: any) => {
              if (x.instrument_type !== "FUT") return false;
              if (config.id === "GOLD") {
                // Must be benchmark 10g Gold contract (exclude 1g GOLDPETAL, GOLDTEN and 8g GOLDGUINEA)
                return x.trading_symbol?.startsWith("GOLD FUT") || x.trading_symbol?.startsWith("GOLDM FUT");
              }
              if (config.id === "SILVER") {
                // Exclude 1g SILVERMIC
                return x.trading_symbol?.startsWith("SILVER FUT") || x.trading_symbol?.startsWith("SILVERM FUT");
              }
              if (config.id === "CRUDE_OIL") {
                // Benchmark standard CRUDEOIL futures (exclude CRUDEOILM mini & options)
                return (
                  (x.trading_symbol?.startsWith("CRUDEOIL FUT") || x.name === "CRUDE OIL" || x.name === "CRUDEOIL") &&
                  !x.trading_symbol?.includes("M FUT")
                );
              }
              return (
                x.name === config.query ||
                x.underlying_symbol === config.query
              );
            }
          );
          if (futs.length > 0) {
            const nowMs = Date.now();
            // Filter unexpired contracts to auto-handle expiry rollover
            const activeFuts = futs.filter((f: any) => {
              const expTime = f.expiry ? new Date(f.expiry).getTime() : 0;
              return expTime > nowMs;
            });
            const pool = activeFuts.length > 0 ? activeFuts : futs;
            // Sort by earliest expiry to pick active near-month contract
            pool.sort((a: any, b: any) => new Date(a.expiry || 0).getTime() - new Date(b.expiry || 0).getTime());
            const nearest = pool[0];
            activeKey = nearest.instrument_key || activeKey;
            tradingSymbol = nearest.trading_symbol || tradingSymbol;
            expiry = nearest.expiry;
            lotSize = nearest.lot_size ? Number(nearest.lot_size) : undefined;
          }
        } catch {
          // Fall back to default key
        }

        resolvedContracts.push({
          id: config.id,
          key: activeKey,
          tradingSymbol,
          unit: config.unit,
          name: config.name,
          expiry,
          lotSize,
        });
      }

      const keysParam = resolvedContracts.map((c) => c.key).join(",");

      // 2. Fetch full quotes with OHLC and depth
      const quoteRes = await this.client!.get("/market-quote/quotes", {
        params: { instrument_key: keysParam },
      });
      const quoteData = (quoteRes.data?.data ?? {}) as Record<string, any>;

      const results: Record<string, UpstoxMCXQuote> = {};
      const nowIso = new Date().toISOString();
      const marketOpen = isMCXMarketOpen();

      for (const contract of resolvedContracts) {
        // Upstox keys in response can be "MCX_FO|{token}" or "MCX_FO:{trading_symbol_sanitized}"
        const matched = Object.entries(quoteData).find(
          ([k, val]: [string, any]) =>
            k === contract.key ||
            val?.instrument_token === contract.key ||
            k.includes(contract.tradingSymbol.replace(/\s+/g, ""))
        );

        const raw = matched ? matched[1] : null;
        if (!raw && !quoteData[contract.key]) continue;

        const dataObj = raw ?? quoteData[contract.key];
        const ohlc = dataObj.ohlc || {};
        const ltp = dataObj.last_price ? Number(dataObj.last_price) : undefined;
        const officialClose = ohlc.close ? Number(ohlc.close) : undefined;

        // Policy: Always consider Last Traded Price (LTP) for MCX and NCDEX.
        // Fallback to official close only if no LTP is populated yet
        const effectivePrice = (ltp && ltp > 0) ? ltp : (officialClose && officialClose > 0 ? officialClose : Number(dataObj.last_price || 0));
        if (effectivePrice <= 0) continue;

        const priceType: "LIVE_LTP" | "OFFICIAL_CLOSE" | "LTP" =
          marketOpen && ltp ? "LIVE_LTP" : officialClose ? "OFFICIAL_CLOSE" : "LTP";

        const prevClose = ohlc.close ? Number(ohlc.close) : undefined;
        const openPrice = ohlc.open ? Number(ohlc.open) : undefined;
        const highPrice = ohlc.high ? Number(ohlc.high) : undefined;
        const lowPrice = ohlc.low ? Number(ohlc.low) : undefined;
        const change = prevClose ? Number((effectivePrice - prevClose).toFixed(2)) : undefined;
        const changePercent = prevClose ? Number((((effectivePrice - prevClose) / prevClose) * 100).toFixed(2)) : 0;
        const volume = dataObj.volume ? Number(dataObj.volume) : undefined;
        const openInterest = dataObj.oi ? Number(dataObj.oi) : undefined;

        const quoteItem: UpstoxMCXQuote = {
          commoditySymbol: contract.id,
          instrumentKey: contract.key,
          tradingSymbol: contract.tradingSymbol,
          exchange: "MCX",
          expiryDate: contract.expiry,
          price: effectivePrice,
          ltp,
          close: officialClose,
          priceType,
          isMarketOpen: marketOpen,
          openPrice,
          highPrice,
          lowPrice,
          previousClose: prevClose,
          change,
          changePercent,
          volume,
          openInterest,
          unit: contract.unit,
          lotSize: contract.lotSize,
          timestamp: nowIso,
          dataSource: "UPSTOX",
        };

        results[contract.id] = quoteItem;
      }

      // 3. Persist to PostgreSQL tables if requested
      if (options.persistToDb && Object.keys(results).length > 0) {
        try {
          const { db } = await import("../db");
          const { mcxCommodityQuotes, commodities } = await import("@shared/schema");
          const { sql } = await import("drizzle-orm");

          for (const item of Object.values(results)) {
            // Upsert into mcx_commodity_quotes
            await db
              .insert(mcxCommodityQuotes)
              .values({
                commoditySymbol: item.commoditySymbol,
                instrumentKey: item.instrumentKey,
                tradingSymbol: item.tradingSymbol,
                exchange: "MCX",
                expiryDate: item.expiryDate,
                price: item.price.toString(),
                openPrice: item.openPrice?.toString(),
                highPrice: item.highPrice?.toString(),
                lowPrice: item.lowPrice?.toString(),
                previousClose: item.previousClose?.toString(),
                change: item.change?.toString(),
                changePercent: item.changePercent?.toString(),
                volume: item.volume?.toString(),
                openInterest: item.openInterest?.toString(),
                unit: item.unit,
                lotSize: item.lotSize,
                source: "UPSTOX",
                isActive: true,
                metadata: { tradingSymbol: item.tradingSymbol, engineVersion: ENGINE_VERSION },
                syncedAt: new Date(),
                updatedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: [mcxCommodityQuotes.commoditySymbol, mcxCommodityQuotes.instrumentKey],
                set: {
                  price: item.price.toString(),
                  openPrice: item.openPrice?.toString(),
                  highPrice: item.highPrice?.toString(),
                  lowPrice: item.lowPrice?.toString(),
                  previousClose: item.previousClose?.toString(),
                  change: item.change?.toString(),
                  changePercent: item.changePercent?.toString(),
                  volume: item.volume?.toString(),
                  openInterest: item.openInterest?.toString(),
                  unit: item.unit,
                  lotSize: item.lotSize,
                  syncedAt: new Date(),
                  updatedAt: new Date(),
                },
              });

            // Update master commodities table
            await db
              .update(commodities)
              .set({
                currentPrice: item.price.toString(),
                priceInr: item.price.toString(),
                previousClose: item.previousClose?.toString(),
                dayChange: item.change?.toString(),
                dayChangePercent: item.changePercent?.toString(),
                mcxInstrumentKey: item.instrumentKey,
                mcxTradingSymbol: item.tradingSymbol,
                mcxLotSize: item.lotSize,
                mcxExpiryDate: item.expiryDate,
                dataSource: "upstox_mcx",
                lastUpdated: new Date(),
                updatedAt: new Date(),
              })
              .where(sql`symbol = ${item.commoditySymbol} OR symbol = ${item.commoditySymbol.replace("_", "")}`);
          }

          logger.info(`[Upstox] Successfully persisted ${Object.keys(results).length} MCX commodity quotes to PostgreSQL`);
        } catch (dbErr: any) {
          logger.warn(`[Upstox] Failed persisting MCX commodity quotes to DB: ${dbErr?.message}`);
        }
      }

      return {
        success: true,
        data: results,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Fetches official MCX Crude Oil quote and price type (LIVE_LTP vs OFFICIAL_CLOSE).
   * Prioritizes active front-month contract and respects live MCX trading hours.
   */
  async getOfficialMCXCrudePrice(instrumentKey?: string): Promise<{
    symbol: string;
    instrumentKey: string;
    officialPrice: number;
    priceType: "LIVE_LTP" | "OFFICIAL_CLOSE" | "LTP";
    ltp: number;
    open?: number;
    high?: number;
    low?: number;
    close?: number;
    timestamp?: string;
  } | null> {
    const quotesRes = await this.getMCXCommodityQuotes({ persistToDb: false });
    if (!quotesRes.success || !quotesRes.data?.CRUDE_OIL) return null;
    const crude = quotesRes.data.CRUDE_OIL;
    return {
      symbol: crude.tradingSymbol,
      instrumentKey: crude.instrumentKey,
      officialPrice: crude.price,
      priceType: crude.priceType || (isMCXMarketOpen() ? "LIVE_LTP" : "OFFICIAL_CLOSE"),
      ltp: crude.ltp ?? crude.price,
      open: crude.openPrice,
      high: crude.highPrice,
      low: crude.lowPrice,
      close: crude.close ?? crude.previousClose,
      timestamp: crude.timestamp,
    };
  }

  // ── IPO (Initial Public Offering) ──────────────────────────────────────────

  /**
   * List publicly available IPOs on NSE/BSE via Upstox API v2.
   *
   * @param status 'open' | 'upcoming' | 'closed' | 'listed' (default: 'open')
   * @param issue_type 'regular' | 'sme' (optional)
   */
  async getIPOs(
    status: "open" | "upcoming" | "closed" | "listed" = "open",
    issue_type?: "regular" | "sme"
  ): Promise<UpstoxServiceResult<any[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<any[]>();

    return this._withRetry<any[]>(async () => {
      const res = await this.client!.get("/ipos", {
        params: { status, ...(issue_type ? { issue_type } : {}) },
      });
      return {
        success: true,
        data: res.data?.data ?? [],
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Fetch full public details of a single IPO by ID/slug from Upstox.
   */
  async getIPODetails(ipoId: string): Promise<UpstoxServiceResult<any>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<any>();

    return this._withRetry<any>(async () => {
      const res = await this.client!.get(`/ipos/${encodeURIComponent(ipoId)}`);
      return {
        success: true,
        data: res.data?.data,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Apply / Submit an IPO Bid application order through Upstox UPI ASBA.
   *
   * @param params.ipo_id Upstox IPO ID slug (e.g. 'bombay-coated-and-special-steels-limited-ipo')
   * @param params.upi_id Investor's UPI ID (e.g. 'name@okhdfcbank')
   * @param params.bids Array of quantity, price, cut_off
   */
  async applyIPO(params: {
    ipo_id: string;
    upi_id: string;
    bids: Array<{
      quantity: number;
      price?: number;
      cut_off?: boolean;
    }>;
    terms_and_conditions_consent?: boolean;
  }): Promise<UpstoxServiceResult<any>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<any>();

    return this._withRetry<any>(async () => {
      const payload = {
        ipo_id: params.ipo_id,
        upi_id: params.upi_id,
        bids: params.bids.map((b) => ({
          quantity: b.quantity,
          price: b.cut_off ? undefined : b.price,
          cut_off: Boolean(b.cut_off),
        })),
        terms_and_conditions_consent: params.terms_and_conditions_consent !== false,
      };

      logger.info("[Upstox] Submitting IPO application order", {
        event: "UPSTOX_IPO_APPLY_SUBMITTED",
        ipo_id: params.ipo_id,
        upi_id_masked: params.upi_id.replace(/^(.{2})(.*)(@.*)$/, "$1***$3"),
        bid_count: params.bids.length,
      });

      const res = await this.client!.post("/ipos/apply", payload);
      return {
        success: true,
        data: res.data?.data,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Fetch authenticated user's submitted IPO application orders.
   */
  async getIPOOrders(page_number = 1, records = 20): Promise<UpstoxServiceResult<any[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<any[]>();

    return this._withRetry<any[]>(async () => {
      const res = await this.client!.get("/ipos/orders", {
        params: { page_number, records },
      });
      return {
        success: true,
        data: res.data?.data ?? [],
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Fetches tradable option contracts / expiries for an underlying index or equity from Upstox.
   * Endpoint: GET /v2/option/contract
   */
  async getOptionContracts(
    symbolOrKey: string
  ): Promise<UpstoxServiceResult<UpstoxOptionContractItem[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxOptionContractItem[]>();

    const instrumentKey = await this.resolveInstrumentKey(symbolOrKey);
    const cacheKey = `upstox:opt_contracts:${instrumentKey}`;

    // Tier 1: Shared Redis Cache (4h TTL — contracts are intraday static)
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return {
            success: true,
            data: JSON.parse(cached) as UpstoxOptionContractItem[],
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    return this._withRetry<UpstoxOptionContractItem[]>(async () => {
      const res = await this.client!.get("/option/contract", {
        params: { instrument_key: instrumentKey },
      });
      const rawList = (res.data?.data ?? []) as any[];

      const contracts: UpstoxOptionContractItem[] = rawList.map((c) => ({
        instrument_key: c.instrument_key,
        tradingsymbol: c.trading_symbol || c.tradingsymbol,
        name: c.name || symbolOrKey,
        expiry: c.expiry,
        strike_price: Number(c.strike_price ?? 0),
        underlying_key: c.underlying_key || instrumentKey,
        underlying_symbol: symbolOrKey.toUpperCase(),
        instrument_type: c.instrument_type || "OPTIDX",
        lot_size: Number(c.lot_size ?? 1),
        tick_size: Number(c.tick_size ?? 0.05),
      }));

      // Cache contracts in Redis for 4 hours
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, 14400, JSON.stringify(contracts));
        }
      } catch {
        // Non-fatal cache write
      }

      return {
        success: true,
        data: contracts,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Fetches real-time Option Chain with Greeks (Delta, Gamma, Theta, Vega, IV) and OI from Upstox API v2.
   * Endpoint: GET /v2/option/chain
   */
  async getOptionChain(
    symbolOrKey: string,
    expiryDate?: string
  ): Promise<UpstoxServiceResult<UpstoxOptionChainItem[]>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<UpstoxOptionChainItem[]>();

    const instrumentKey = await this.resolveInstrumentKey(symbolOrKey);

    let resolvedExpiry = expiryDate;
    if (!resolvedExpiry) {
      // Upstox /option/chain requires expiry_date. If omitted, auto-fetch nearest active expiry from contracts.
      try {
        const contractsRes = await this.getOptionContracts(symbolOrKey);
        if (contractsRes.success && contractsRes.data && contractsRes.data.length > 0) {
          const expiries = Array.from(new Set(contractsRes.data.map((c) => c.expiry).filter(Boolean))).sort();
          resolvedExpiry = expiries[0];
        }
      } catch {
        // fallback to direct request
      }
    }

    const cacheKey = `upstox:opt_chain:${instrumentKey}:${resolvedExpiry || "nearest"}`;
    // Dynamic TTL: 5s during live market hours, 300s off-market
    const isLiveMarket = this._getCacheTTL() === 15_000;
    const ttlSec = isLiveMarket ? 5 : 300;

    // Tier 1: Shared Redis Cache
    try {
      const { getSharedRedis } = await import("../utils/redis-client");
      const redis = await getSharedRedis();
      if (redis?.isOpen) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return {
            success: true,
            data: JSON.parse(cached) as UpstoxOptionChainItem[],
            meta: this._meta(t0),
          };
        }
      }
    } catch {
      // Non-fatal cache lookup fallback
    }

    return this._withRetry<UpstoxOptionChainItem[]>(async () => {
      const params: Record<string, string> = { instrument_key: instrumentKey };
      if (resolvedExpiry) {
        params.expiry_date = resolvedExpiry;
      }

      const res = await this.client!.get("/option/chain", { params });
      const rawChain = (res.data?.data ?? []) as any[];

      const chain: UpstoxOptionChainItem[] = rawChain.map((row) => ({
        strike_price: Number(row.strike_price ?? 0),
        pcr: row.pcr !== undefined ? Number(row.pcr) : undefined,
        underlying_key: row.underlying_key || instrumentKey,
        underlying_spot_price:
          row.underlying_spot_price !== undefined
            ? Number(row.underlying_spot_price)
            : undefined,
        call_options: row.call_options
          ? {
              instrument_key: row.call_options.instrument_key,
              market_data: {
                ltp: Number(row.call_options.market_data?.ltp ?? 0),
                volume: Number(row.call_options.market_data?.volume ?? 0),
                oi: Number(row.call_options.market_data?.oi ?? 0),
                prev_oi: Number(row.call_options.market_data?.prev_oi ?? 0),
                close_price: Number(row.call_options.market_data?.close_price ?? 0),
                bid_price: Number(row.call_options.market_data?.bid_price ?? 0),
                bid_qty: Number(row.call_options.market_data?.bid_qty ?? 0),
                ask_price: Number(row.call_options.market_data?.ask_price ?? 0),
                ask_qty: Number(row.call_options.market_data?.ask_qty ?? 0),
              },
              option_greeks: row.call_options.option_greeks
                ? {
                    delta: Number(row.call_options.option_greeks.delta ?? 0),
                    gamma: Number(row.call_options.option_greeks.gamma ?? 0),
                    theta: Number(row.call_options.option_greeks.theta ?? 0),
                    vega: Number(row.call_options.option_greeks.vega ?? 0),
                    rho: Number(row.call_options.option_greeks.rho ?? 0),
                    iv: Number(row.call_options.option_greeks.iv ?? 0),
                    pop: Number(row.call_options.option_greeks.pop ?? 0),
                  }
                : undefined,
            }
          : undefined,
        put_options: row.put_options
          ? {
              instrument_key: row.put_options.instrument_key,
              market_data: {
                ltp: Number(row.put_options.market_data?.ltp ?? 0),
                volume: Number(row.put_options.market_data?.volume ?? 0),
                oi: Number(row.put_options.market_data?.oi ?? 0),
                prev_oi: Number(row.put_options.market_data?.prev_oi ?? 0),
                close_price: Number(row.put_options.market_data?.close_price ?? 0),
                bid_price: Number(row.put_options.market_data?.bid_price ?? 0),
                bid_qty: Number(row.put_options.market_data?.bid_qty ?? 0),
                ask_price: Number(row.put_options.market_data?.ask_price ?? 0),
                ask_qty: Number(row.put_options.market_data?.ask_qty ?? 0),
              },
              option_greeks: row.put_options.option_greeks
                ? {
                    delta: Number(row.put_options.option_greeks.delta ?? 0),
                    gamma: Number(row.put_options.option_greeks.gamma ?? 0),
                    theta: Number(row.put_options.option_greeks.theta ?? 0),
                    vega: Number(row.put_options.option_greeks.vega ?? 0),
                    rho: Number(row.put_options.option_greeks.rho ?? 0),
                    iv: Number(row.put_options.option_greeks.iv ?? 0),
                    pop: Number(row.put_options.option_greeks.pop ?? 0),
                  }
                : undefined,
            }
          : undefined,
      }));

      // Cache option chain in Redis
      try {
        const { getSharedRedis } = await import("../utils/redis-client");
        const redis = await getSharedRedis();
        if (redis?.isOpen) {
          await redis.setEx(cacheKey, ttlSec, JSON.stringify(chain));
        }
      } catch {
        // Non-fatal cache write
      }

      return {
        success: true,
        data: chain,
        meta: this._meta(t0),
      };
    }, t0);
  }

  /**
   * Syncs and persists active F&O derivative contracts into PostgreSQL `derivative_contracts` table.
   * Useful for instrument search, auto-complete, and trade routing.
   */
  async syncDerivativeContracts(
    symbols: string[] = ["NIFTY", "BANKNIFTY", "FINNIFTY", "SENSEX", "RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK"]
  ): Promise<{ synced: number; failed: number }> {
    let synced = 0;
    let failed = 0;

    for (const sym of symbols) {
      try {
        const contractsRes = await this.getOptionContracts(sym);
        if (contractsRes.success && contractsRes.data && contractsRes.data.length > 0) {
          const { db } = await import("../db");
          const { derivativeContracts } = await import("@shared/schema");
          const { sql } = await import("drizzle-orm");

          for (const c of contractsRes.data) {
            await db
              .insert(derivativeContracts)
              .values({
                instrumentKey: c.instrument_key,
                exchange: c.instrument_key.startsWith("BSE") ? "BSE_FO" : "NSE_FO",
                tradingsymbol: c.tradingsymbol,
                name: c.name || sym,
                underlyingKey: c.underlying_key,
                underlyingSymbol: sym.toUpperCase(),
                instrumentType: c.instrument_type,
                strikePrice: c.strike_price.toString(),
                optionType: c.tradingsymbol.endsWith("CE") ? "CE" : c.tradingsymbol.endsWith("PE") ? "PE" : null,
                expiryDate: c.expiry,
                lotSize: c.lot_size,
                tickSize: c.tick_size.toString(),
                isActive: true,
                source: "upstox",
              })
              .onConflictDoUpdate({
                target: [derivativeContracts.instrumentKey],
                set: {
                  tradingsymbol: sql`EXCLUDED.tradingsymbol`,
                  strikePrice: sql`EXCLUDED.strike_price`,
                  lotSize: sql`EXCLUDED.lot_size`,
                  isActive: true,
                  updatedAt: sql`NOW()`,
                },
              });
            synced++;
          }
        }
      } catch (err: any) {
        failed++;
        logger.warn(`Failed to sync derivative contracts for ${sym}: ${err?.message}`);
      }
    }

    logger.info(`Derivative contracts sync completed: ${synced} synced, ${failed} failed`);
    return { synced, failed };
  }

  /**
   * Downloads and caches Upstox's daily BOD instrument master (`complete.json.gz`, 60m TTL).
   * Shared across derivative contract sync and exchange equity security master reconciliation.
   */
  private async fetchCompleteBodMaster(): Promise<Array<Record<string, any>>> {
    if (this.bodMasterCache && this.bodMasterCache.expiresAt > Date.now()) {
      return this.bodMasterCache.data;
    }
    const { gunzipSync } = await import("zlib");
    const resp = await axios.get<ArrayBuffer>(
      "https://assets.upstox.com/market-feed/instruments/exchange/complete.json.gz",
      { responseType: "arraybuffer", timeout: 30000 }
    );
    const rawJson = gunzipSync(Buffer.from(resp.data)).toString("utf-8");
    const instruments = JSON.parse(rawJson) as Array<Record<string, any>>;
    if (Array.isArray(instruments) && instruments.length > 0) {
      this.bodMasterCache = {
        data: instruments,
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
    }
    return Array.isArray(instruments) ? instruments : [];
  }

  /**
   * Extracts active listed equities from Upstox BOD master for NSE_EQ / BSE_EQ.
   * Bypassing Cloud Run IP blocks on direct nseindia.com scraping.
   */
  async getUpstoxExchangeEquitiesMaster(
    segments: Array<"NSE_EQ" | "BSE_EQ"> = ["NSE_EQ", "BSE_EQ"]
  ): Promise<
    Array<{
      isin: string;
      symbol: string;
      companyName: string;
      exchange: string;
      instrumentKey: string;
    }>
  > {
    try {
      const instruments = await this.fetchCompleteBodMaster();
      const targetSegments = new Set<string>(segments);
      const result: Array<{
        isin: string;
        symbol: string;
        companyName: string;
        exchange: string;
        instrumentKey: string;
      }> = [];

      for (const inst of instruments) {
        const segment = String(inst.segment || "");
        if (!targetSegments.has(segment)) continue;

        const instType = String(inst.instrument_type || "").toUpperCase();
        if (instType && instType !== "EQ" && instType !== "BE" && instType !== "SM" && instType !== "ST") {
          continue;
        }

        const isin = String(inst.isin || "").trim().toUpperCase();
        const symbol = String(inst.trading_symbol || "").trim().toUpperCase();
        const companyName = String(inst.name || inst.short_name || symbol).trim();
        const instrumentKey = String(inst.instrument_key || "").trim();

        if ((isin.startsWith("INE") || isin.startsWith("INF")) && isin.length === 12 && symbol && companyName && instrumentKey) {
          result.push({
            isin,
            symbol,
            companyName,
            exchange: segment === "BSE_EQ" ? "BSE" : "NSE",
            instrumentKey,
          });
        }
      }

      logger.info(`[UpstoxMarketData] Extracted ${result.length} active equities from BOD complete.json.gz`, {
        event: "UPSTOX_BOD_EQUITIES_EXTRACTED",
        count: result.length,
      });
      return result;
    } catch (err: any) {
      logger.warn(`[UpstoxMarketData] Failed to extract BOD equities: ${err?.message}`);
      return [];
    }
  }

  /**
   * Shared BOD derivative contract upsert helper across CDS/IRD (`NCD_FO`/`BCD_FO`) and
   * Equity/Index/Commodity F&O (`NSE_FO`/`BSE_FO`/`MCX_FO`) segments.
   */
  private async upsertDerivativeSegmentContracts(
    segments: string[],
    underlyings?: string[],
    maxContracts: number = 10000,
    logPrefix: string = "UPSTOX_CDS",
  ): Promise<{ synced: number; skipped: number; failed: number }> {
    let synced = 0;
    let skipped = 0;
    let failed = 0;

    try {
      const instruments = await this.fetchCompleteBodMaster();

      const targetSegments = new Set<string>(segments);
      const underlyingFilter = underlyings?.length
        ? new Set(underlyings.map((u) => u.toUpperCase()))
        : null;

      const { db } = await import("../db");
      const { derivativeContracts } = await import("@shared/schema");
      const { sql } = await import("drizzle-orm");

      for (const inst of instruments) {
        if (synced >= maxContracts) break;
        const segment = String(inst.segment || "");
        if (!targetSegments.has(segment)) continue;

        const underlyingSym = String(inst.underlying_symbol || inst.name || "").toUpperCase();
        if (underlyingFilter && !underlyingFilter.has(underlyingSym)) {
          skipped++;
          continue;
        }

        const expiryMs = Number(inst.expiry);
        const expiryDate = Number.isFinite(expiryMs) && expiryMs > 0
          ? new Date(expiryMs).toISOString().slice(0, 10)
          : String(inst.expiry || "").slice(0, 10);

        if (!inst.instrument_key || !inst.trading_symbol || !expiryDate) {
          skipped++;
          continue;
        }

        try {
          const tradingsymbol = String(inst.trading_symbol).toUpperCase();
          await db
            .insert(derivativeContracts)
            .values({
              instrumentKey: String(inst.instrument_key),
              exchange: segment,
              exchangeToken: inst.exchange_token ? String(inst.exchange_token) : null,
              tradingsymbol,
              name: String(inst.name || underlyingSym || tradingsymbol),
              underlyingKey: inst.underlying_key ? String(inst.underlying_key) : null,
              underlyingSymbol: underlyingSym || tradingsymbol,
              instrumentType: String(inst.instrument_type || "FUTCUR"),
              strikePrice: inst.strike_price != null ? String(inst.strike_price) : null,
              optionType: tradingsymbol.endsWith("CE") ? "CE" : tradingsymbol.endsWith("PE") ? "PE" : null,
              expiryDate,
              lotSize: Number(inst.lot_size) || 1,
              tickSize: inst.tick_size != null ? String(inst.tick_size) : "0.0025",
              isActive: true,
              metadata: { segment, assetType: inst.asset_type || "CUR" },
              source: "upstox",
            })
            .onConflictDoUpdate({
              target: [derivativeContracts.instrumentKey],
              set: {
                tradingsymbol: sql`EXCLUDED.tradingsymbol`,
                strikePrice: sql`EXCLUDED.strike_price`,
                lotSize: sql`EXCLUDED.lot_size`,
                isActive: true,
                updatedAt: sql`NOW()`,
              },
            });
          synced++;
        } catch (rowErr: any) {
          failed++;
          logger.warn(`[UpstoxMarketData] Failed to upsert contract ${inst.instrument_key}: ${rowErr?.message}`);
        }
      }

      logger.info(`[UpstoxMarketData] Derivative contract sync (${segments.join(",")}) completed`, {
        event: `${logPrefix}_SYNC_COMPLETE`,
        synced,
        skipped,
        failed,
      });
    } catch (err: any) {
      failed++;
      logger.error(`[UpstoxMarketData] Derivative master sync failed: ${err?.message}`, {
        event: `${logPrefix}_SYNC_ERROR`,
      });
    }

    return { synced, skipped, failed };
  }

  /**
   * Syncs Currency Derivatives (FUTCUR/OPTCUR) and Interest Rate Derivatives (FUTIRT/OPTIRT)
   * from Upstox's public BOD instrument master for NCD_FO (NSE CDS) and BCD_FO (BSE CDS).
   *
   * Purpose   : Populates `derivative_contracts` with Upstox CDS & IRF contracts via Drizzle ORM.
   * Inputs    : segments (default ["NCD_FO", "BCD_FO"]), optional underlyings filter
   * Outputs   : { synced: number; skipped: number; failed: number }
   * Edge cases: Returns { synced: 0, skipped: 0, failed: 1 } on network/parse error without crashing.
   */
  async syncCurrencyAndIrdContracts(
    segments: Array<"NCD_FO" | "BCD_FO"> = ["NCD_FO", "BCD_FO"],
    underlyings?: string[]
  ): Promise<{ synced: number; skipped: number; failed: number }> {
    return this.upsertDerivativeSegmentContracts(segments, underlyings, 10000, "UPSTOX_CDS");
  }

  /**
   * Syncs Equity/Index/Commodity F&O contracts (`NSE_FO`, `BSE_FO`, `MCX_FO`) from Upstox BOD `complete.json.gz`.
   * Closes the P0 unified BOD master coverage gap beyond currency/IRD segments.
   */
  async syncExtendedDerivativesMaster(
    segments: Array<"NSE_FO" | "BSE_FO" | "MCX_FO"> = ["NSE_FO", "BSE_FO", "MCX_FO"],
    underlyings?: string[],
    maxContracts: number = 5000,
  ): Promise<{ synced: number; skipped: number; failed: number }> {
    return this.upsertDerivativeSegmentContracts(segments, underlyings, maxContracts, "UPSTOX_EXTENDED_FO");
  }

  /**
   * Resolves front-month active Currency Derivatives (FUTCUR) & Interest Rate Derivatives (FUTIRT)
   * contracts from `derivative_contracts` and fetches live ticks (WS hot cache -> REST batch).
   *
   * Purpose   : Provides institutional live FX & IRD futures quotes for Market Brief & Treasury desks.
   * Inputs    : Optional array of target underlyings (defaults to USDINR, EURINR, GBPINR, JPYINR, 654GS2032, 91DTB)
   * Outputs   : UpstoxServiceResult<Record<string, UpstoxCdsIrdQuote>>
   * Edge cases: Returns inactive result if UPSTOX_ACCESS_TOKEN missing; gracefully handles empty contract master.
   */
  async getCurrencyAndIrdQuotes(
    underlyings: string[] = ["USDINR", "EURINR", "GBPINR", "JPYINR", "654GS2032", "91DTB"]
  ): Promise<UpstoxServiceResult<Record<string, UpstoxCdsIrdQuote>>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive<Record<string, UpstoxCdsIrdQuote>>();

    try {
      const { readDb } = await import("../db");
      const { derivativeContracts } = await import("@shared/schema");
      const { and, asc, eq, gte, inArray } = await import("drizzle-orm");
      const { upstoxWsStreamingService } = await import("./upstox-ws-streaming-service");

      const today = new Date().toISOString().slice(0, 10);
      const rows = await readDb
        .select({
          instrumentKey: derivativeContracts.instrumentKey,
          exchange: derivativeContracts.exchange,
          tradingsymbol: derivativeContracts.tradingsymbol,
          underlyingSymbol: derivativeContracts.underlyingSymbol,
          instrumentType: derivativeContracts.instrumentType,
          expiryDate: derivativeContracts.expiryDate,
          lotSize: derivativeContracts.lotSize,
        })
        .from(derivativeContracts)
        .where(
          and(
            inArray(derivativeContracts.exchange, ["NCD_FO", "BCD_FO"]),
            inArray(derivativeContracts.instrumentType, ["FUTCUR", "FUTIRT", "IRF"]),
            eq(derivativeContracts.isActive, true),
            gte(derivativeContracts.expiryDate, today)
          )
        )
        .orderBy(asc(derivativeContracts.expiryDate), asc(derivativeContracts.exchange));

      // Pick nearest-expiry contract per requested underlying (plus any 10Y G-Sec / T-Bill IRF)
      const targetSet = new Set(underlyings.map((u) => u.toUpperCase()));
      const selected = new Map<string, typeof rows[number]>();
      for (const r of rows) {
        const u = (r.underlyingSymbol || "").toUpperCase();
        if (targetSet.has(u) && !selected.has(u)) {
          selected.set(u, r);
        } else if (
          (r.instrumentType === "FUTIRT" || r.instrumentType === "IRF") &&
          !selected.has("10Y_IRF") &&
          (u.includes("GS") || u.includes("GSEC"))
        ) {
          selected.set("10Y_IRF", r);
        }
      }

      if (selected.size === 0) {
        return { success: true, data: {}, meta: this._meta(t0) };
      }

      const results: Record<string, UpstoxCdsIrdQuote> = {};
      const missingKeys: Array<{ keyId: string; row: typeof rows[number] }> = [];

      // Check 0ms WebSocket hot cache first
      for (const [keyId, row] of selected.entries()) {
        const wsFull = upstoxWsStreamingService.getLatestQuote(row.instrumentKey);
        const wsTick = wsFull || upstoxWsStreamingService.getTick(row.instrumentKey);
        const tickAge = wsTick?.timestamp ? Date.now() - new Date(wsTick.timestamp).getTime() : Number.MAX_SAFE_INTEGER;
        if (wsTick && wsTick.ltp > 0 && tickAge < 60_000) {
          results[keyId] = {
            underlying: row.underlyingSymbol.toUpperCase(),
            instrumentKey: row.instrumentKey,
            tradingsymbol: row.tradingsymbol,
            exchange: (row.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO"),
            instrumentType: row.instrumentType,
            expiryDate: row.expiryDate,
            lotSize: row.lotSize || 1,
            ltp: wsTick.ltp,
            previousClose: wsTick.cp,
            change: wsTick.change,
            changePercent: wsTick.changePercent,
            volume: wsFull?.vtt,
            openInterest: wsFull?.oi,
            isLive: true,
            priceType: "LIVE_LTP",
            dataSource: "UPSTOX_WS_V3",
          };
        } else {
          missingKeys.push({ keyId, row });
        }
      }

      // Fetch remaining contracts in one REST /market-quote/quotes batch call
      if (missingKeys.length > 0) {
        const keysParam = missingKeys.map((m) => m.row.instrumentKey).join(",");
        const quoteRes = await this._withRetry<Record<string, any>>(async () => {
          const res = await this.client!.get("/market-quote/quotes", {
            params: { instrument_key: keysParam },
          });
          return {
            success: true,
            data: res.data?.data ?? {},
            meta: this._meta(t0),
          };
        }, t0);

        if (quoteRes.success && quoteRes.data) {
          const quoteEntries = Object.entries(quoteRes.data);
          for (const { keyId, row } of missingKeys) {
            const matched =
              quoteRes.data[row.instrumentKey] ||
              quoteEntries.find(
                ([k, val]: [string, any]) =>
                  val?.instrument_token === row.instrumentKey ||
                  k.toUpperCase().includes(row.tradingsymbol.toUpperCase())
              )?.[1];
            if (!matched) continue;
            const ltp = Number(matched.last_price ?? matched.ohlc?.close ?? 0);
            if (ltp <= 0) continue;
            const prevClose = matched.ohlc?.close ? Number(matched.ohlc.close) : undefined;
            const change =
              matched.net_change !== undefined && matched.net_change !== null
                ? Number(matched.net_change)
                : prevClose
                  ? Number((ltp - prevClose).toFixed(4))
                  : undefined;
            const changePct =
              prevClose && prevClose > 0 && change !== undefined
                ? Number(((change / prevClose) * 100).toFixed(2))
                : undefined;

            results[keyId] = {
              underlying: row.underlyingSymbol.toUpperCase(),
              instrumentKey: row.instrumentKey,
              tradingsymbol: row.tradingsymbol,
              exchange: row.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO",
              instrumentType: row.instrumentType,
              expiryDate: row.expiryDate,
              lotSize: row.lotSize || 1,
              ltp,
              previousClose: prevClose,
              open: matched.ohlc?.open ? Number(matched.ohlc.open) : undefined,
              high: matched.ohlc?.high ? Number(matched.ohlc.high) : undefined,
              low: matched.ohlc?.low ? Number(matched.ohlc.low) : undefined,
              change,
              changePercent: changePct,
              volume: matched.volume ? Number(matched.volume) : undefined,
              openInterest: matched.oi ? Number(matched.oi) : undefined,
              isLive: Boolean(matched.last_price),
              priceType: matched.last_price ? "LIVE_LTP" : "OFFICIAL_CLOSE",
              dataSource: "UPSTOX",
            };
          }
        }
      }

      return { success: true, data: results, meta: this._meta(t0) };
    } catch (err: any) {
      logger.warn(`[UpstoxMarketData] getCurrencyAndIrdQuotes fallback: ${err?.message}`);
      return {
        success: false,
        error: {
          error_code: "UPSTOX_CDS_QUOTE_FAILED",
          message: err?.message || "Failed fetching CDS/IRD quotes",
          retryable: true,
        },
        meta: this._meta(t0),
      };
    }
  }

  /**
   * Fetches flagship Indian benchmark indices via Upstox REST/WebSocket (Tier 0 licensed feed).
   */
  async getBenchmarkIndices(): Promise<
    UpstoxServiceResult<
      Array<{
        name: string;
        symbol: string;
        instrumentKey: string;
        price: number;
        changePercent: number;
        exchange: "NSE" | "BSE";
      }>
    >
  > {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive();

    const targets: Array<{ name: string; symbol: string; key: string; exchange: "NSE" | "BSE" }> = [
      { name: "Nifty 50", symbol: "NIFTY 50", key: "NSE_INDEX|Nifty 50", exchange: "NSE" },
      { name: "BSE Sensex", symbol: "SENSEX", key: "BSE_INDEX|SENSEX", exchange: "BSE" },
      { name: "Nifty Bank", symbol: "NIFTY BANK", key: "NSE_INDEX|Nifty Bank", exchange: "NSE" },
      { name: "Nifty IT", symbol: "NIFTY IT", key: "NSE_INDEX|Nifty IT", exchange: "NSE" },
      { name: "India VIX", symbol: "INDIA VIX", key: "NSE_INDEX|India VIX", exchange: "NSE" },
    ];

    try {
      const res = await this._withRetry<Record<string, any>>(async () => {
        const qRes = await this.client!.get("/market-quote/quotes", {
          params: { instrument_key: targets.map((t) => t.key).join(",") },
        });
        return {
          success: true,
          data: qRes.data?.data ?? {},
          meta: this._meta(t0),
        };
      }, t0);

      if (!res.success || !res.data) {
        return { success: false, error: res.error, meta: this._meta(t0) };
      }

      const entries = Object.entries(res.data);
      const mapped: Array<{
        name: string;
        symbol: string;
        instrumentKey: string;
        price: number;
        changePercent: number;
        exchange: "NSE" | "BSE";
      }> = [];

      for (const target of targets) {
        const colonKey = target.key.replace("|", ":");
        const raw =
          res.data[target.key] ||
          res.data[colonKey] ||
          entries.find(([, v]: [string, any]) => v?.instrument_token === target.key)?.[1];
        const ltp = Number(raw?.last_price ?? raw?.ohlc?.close ?? 0);
        if (ltp <= 0) continue;
        const prevClose = Number(raw?.ohlc?.close ?? 0);
        const netChg =
          raw?.net_change !== undefined && raw?.net_change !== null
            ? Number(raw.net_change)
            : prevClose > 0
              ? ltp - prevClose
              : 0;
        const chgBase = prevClose > 0 ? prevClose : ltp - netChg;
        const changePercent = chgBase > 0 ? Number(((netChg / chgBase) * 100).toFixed(2)) : 0;
        mapped.push({
          name: target.name,
          symbol: target.symbol,
          instrumentKey: target.key,
          price: Number(ltp.toFixed(2)),
          changePercent,
          exchange: target.exchange,
        });
      }

      return { success: true, data: mapped, meta: this._meta(t0) };
    } catch (err: any) {
      return {
        success: false,
        error: {
          error_code: "UPSTOX_INDICES_FAILED",
          message: err?.message || "Failed fetching Upstox benchmark indices",
          retryable: true,
        },
        meta: this._meta(t0),
      };
    }
  }

  /**
   * Computes live Equity Index Option Chain microstructure metrics (PCR, Max Pain, ATM IV, OI Walls)
   * from Upstox GET /v2/option/chain for NIFTY or BANKNIFTY.
   */
  async getIndexOptionChainMetrics(
    symbol: "NIFTY" | "BANKNIFTY" = "NIFTY"
  ): Promise<
    UpstoxServiceResult<{
      symbol: "NIFTY" | "BANKNIFTY";
      spotPrice: number;
      pcr: number;
      maxPainStrike: number;
      atmIv: number;
      callResistanceStrike: number;
      putSupportStrike: number;
    }>
  > {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive();

    const chainRes = await this.getOptionChain(symbol);
    if (!chainRes.success || !chainRes.data || chainRes.data.length === 0) {
      return {
        success: false,
        error: chainRes.error || {
          error_code: "NO_OPTION_CHAIN",
          message: `No option chain data returned for ${symbol}`,
          retryable: true,
        },
        meta: this._meta(t0),
      };
    }

    const rows = chainRes.data;
    const spotPrice =
      rows.find((r) => r.underlying_spot_price && r.underlying_spot_price > 0)?.underlying_spot_price ??
      rows[Math.floor(rows.length / 2)].strike_price;

    let totalCeOi = 0;
    let totalPeOi = 0;
    let maxCeOi = -1;
    let maxPeOi = -1;
    let callResistanceStrike = spotPrice;
    let putSupportStrike = spotPrice;

    for (const row of rows) {
      const ceOi = row.call_options?.market_data?.oi ?? 0;
      const peOi = row.put_options?.market_data?.oi ?? 0;
      totalCeOi += ceOi;
      totalPeOi += peOi;
      if (ceOi > maxCeOi) {
        maxCeOi = ceOi;
        callResistanceStrike = row.strike_price;
      }
      if (peOi > maxPeOi) {
        maxPeOi = peOi;
        putSupportStrike = row.strike_price;
      }
    }

    // Compute Max Pain strike: expiry strike minimizing total option buyer intrinsic payout
    let minPain = Number.POSITIVE_INFINITY;
    let maxPainStrike = spotPrice;
    for (const candidate of rows) {
      const k = candidate.strike_price;
      let totalPain = 0;
      for (const r of rows) {
        const ceOi = r.call_options?.market_data?.oi ?? 0;
        const peOi = r.put_options?.market_data?.oi ?? 0;
        if (k > r.strike_price) totalPain += (k - r.strike_price) * ceOi;
        if (k < r.strike_price) totalPain += (r.strike_price - k) * peOi;
      }
      if (totalPain < minPain) {
        minPain = totalPain;
        maxPainStrike = k;
      }
    }

    // Resolve ATM strike Implied Volatility (%)
    let atmRow = rows[0];
    let minDist = Number.POSITIVE_INFINITY;
    for (const r of rows) {
      const dist = Math.abs(r.strike_price - spotPrice);
      if (dist < minDist) {
        minDist = dist;
        atmRow = r;
      }
    }
    const ceIv = atmRow?.call_options?.option_greeks?.iv ?? 0;
    const peIv = atmRow?.put_options?.option_greeks?.iv ?? 0;
    const rawIv = ceIv > 0 && peIv > 0 ? (ceIv + peIv) / 2 : ceIv || peIv || 13.5;
    const atmIv = Number((rawIv <= 1 ? rawIv * 100 : rawIv).toFixed(2));

    const rowPcr = rows.find((r) => typeof r.pcr === "number" && r.pcr > 0)?.pcr;
    const pcr = totalCeOi > 0 ? Number((totalPeOi / totalCeOi).toFixed(2)) : Number((rowPcr ?? 1.0).toFixed(2));

    return {
      success: true,
      data: {
        symbol,
        spotPrice: Number(spotPrice.toFixed(2)),
        pcr,
        maxPainStrike,
        atmIv,
        callResistanceStrike,
        putSupportStrike,
      },
      meta: this._meta(t0),
    };
  }

  /**
   * Returns active front-month NCD_FO / BCD_FO instrument keys for WebSocket pre-subscription.
   */
  async getActiveCdsIrdInstrumentKeys(
    underlyings: string[] = ["USDINR", "EURINR", "GBPINR", "JPYINR", "654GS2032", "91DTB"]
  ): Promise<string[]> {
    try {
      const { db } = await import("../db");
      const { derivativeContracts } = await import("@shared/schema");
      const { and, asc, eq, gte, inArray } = await import("drizzle-orm");
      const today = new Date().toISOString().slice(0, 10);
      const rows = await db
        .select({
          instrumentKey: derivativeContracts.instrumentKey,
          underlyingSymbol: derivativeContracts.underlyingSymbol,
        })
        .from(derivativeContracts)
        .where(
          and(
            inArray(derivativeContracts.exchange, ["NCD_FO", "BCD_FO"]),
            inArray(derivativeContracts.instrumentType, ["FUTCUR", "FUTIRT", "IRF"]),
            eq(derivativeContracts.isActive, true),
            gte(derivativeContracts.expiryDate, today)
          )
        )
        .orderBy(asc(derivativeContracts.expiryDate));

      const targetSet = new Set(underlyings.map((u) => u.toUpperCase()));
      const seen = new Set<string>();
      const keys: string[] = [];
      for (const r of rows) {
        const u = (r.underlyingSymbol || "").toUpperCase();
        if (targetSet.has(u) && !seen.has(u)) {
          seen.add(u);
          keys.push(r.instrumentKey);
        }
      }
      return keys;
    } catch {
      return [];
    }
  }

  // ── Private Helpers ────────────────────────────────────────────────────────

  private _mapLtp(
    symbol: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO",
    raw: any
  ): UpstoxQuote {
    return {
      symbol,
      exchange,
      last_price: Number(raw.last_price),
      previous_close: raw.ohlc?.close ? Number(raw.ohlc.close) : undefined,
      open_price: raw.ohlc?.open ? Number(raw.ohlc.open) : undefined,
      high_price: raw.ohlc?.high ? Number(raw.ohlc.high) : undefined,
      low_price: raw.ohlc?.low ? Number(raw.ohlc.low) : undefined,
      timestamp: Date.now(),
      data_source: "UPSTOX",
      engine_version: ENGINE_VERSION,
    };
  }

  private _mapFullQuote(
    symbol: string,
    exchange: "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO",
    raw: any
  ): UpstoxQuote {
    const lastPrice = Number(raw.last_price ?? 0);
    // In Upstox v2 API, raw.net_change provides the exact daily net change.
    // If raw.net_change is available, prevClose = lastPrice - net_change.
    let change: number | undefined = undefined;
    let prevClose: number | undefined = undefined;

    if (raw.net_change !== undefined && raw.net_change !== null) {
      change = Number(raw.net_change);
      prevClose = lastPrice - change;
    } else if (raw.ohlc?.close) {
      prevClose = Number(raw.ohlc.close);
      change = lastPrice - prevClose;
    }

    const changePct =
      prevClose && prevClose > 0 && change !== undefined
        ? Math.round(((change / prevClose) * 100) * 100) / 100
        : undefined;

    const micro = computeOrderbookMicrostructure({
      lastPrice,
      averagePrice: raw.average_price,
      depthBuy: raw.depth?.buy,
      depthSell: raw.depth?.sell,
      lowerCircuitLimit: raw.lower_circuit_limit,
      upperCircuitLimit: raw.upper_circuit_limit,
    });

    return {
      symbol,
      exchange,
      isin: raw.instrument_token,
      last_price: lastPrice,
      previous_close: prevClose,
      open_price: raw.ohlc?.open ? Number(raw.ohlc.open) : undefined,
      high_price: raw.ohlc?.high ? Number(raw.ohlc.high) : undefined,
      low_price: raw.ohlc?.low ? Number(raw.ohlc.low) : undefined,
      close_price: prevClose,
      volume: raw.volume ? Number(raw.volume) : undefined,
      open_interest: raw.oi ? Number(raw.oi) : undefined,
      change,
      change_percent: changePct,
      ...micro,
      timestamp: Date.now(),
      data_source: "UPSTOX",
      engine_version: ENGINE_VERSION,
    };
  }

  /**
   * Retry wrapper: up to 3 retries with exponential backoff.
   * Retries on: 429 (rate limit) and 5xx (transient server errors).
   * Does NOT retry on 401 (auth) or 400 (bad request).
   */
  private async _withRetry<T>(
    fn: () => Promise<UpstoxServiceResult<T>>,
    t0: number,
    attempt = 0
  ): Promise<UpstoxServiceResult<T>> {
    try {
      return await fn();
    } catch (err: any) {
      const status: number | undefined = err?.response?.status;
      const isRateLimit = status === 429;
      const isTransient = isRateLimit || (status !== undefined && status >= 500 && status < 600);
      const isAuthError = status === 401;

      if (isAuthError) {
        logger.error("[Upstox] 401 Unauthorized — UPSTOX_ACCESS_TOKEN expired", {
          event: "UPSTOX_AUTH_EXPIRED",
          status: "FAILURE",
          error_code: "AUTH_EXPIRED",
          message: "Rotate UPSTOX_ACCESS_TOKEN at https://account.upstox.com/developer/apps",
          retryable: false,
          latency_ms: Date.now() - t0,
        });

        // Fire CRITICAL ops alert once per process lifetime (dedup prevents storms).
        if (!this.tokenExpiredAt) {
          this.tokenExpiredAt = Date.now();
          opsAlertService
            .fire({
              code: "UPSTOX_TOKEN_EXPIRED",
              severity: "CRITICAL",
              title: "🚨 Upstox Access Token EXPIRED — Pricing Degraded to Tier 1",
              message:
                "Live stock pricing has fallen back to IndianAPI (Tier 1) or Yahoo (Tier 2). " +
                "SEBI-grade Upstox data is unavailable until the token is rotated.",
              action:
                "gcloud run services update fintekpro-app " +
                "--region=asia-south1 " +
                '--update-env-vars="UPSTOX_ACCESS_TOKEN=<new_token>,UPSTOX_TOKEN_ISSUED_AT=<today_iso>"',
            })
            .catch(() => {/* webhook failure already logged inside opsAlertService */});
        }

        return {
          success: false,
          error: {
            error_code: "AUTH_EXPIRED",
            message: "Upstox access token expired — rotate UPSTOX_ACCESS_TOKEN",
            retryable: false,
          },
          meta: this._meta(t0),
        };
      }

      if (isTransient && attempt < this.RETRY_DELAYS.length) {
        const delay = this.RETRY_DELAYS[attempt];
        logger.warn("[Upstox] Transient error — retrying with backoff", {
          event: "UPSTOX_RETRY",
          status: "PENDING",
          http_status: status,
          attempt: attempt + 1,
          max_attempts: this.RETRY_DELAYS.length,
          backoff_ms: delay,
          retryable: true,
        });
        await new Promise((r) => setTimeout(r, delay));
        return this._withRetry<T>(fn, t0, attempt + 1);
      }

      logger.error("[Upstox] Request failed", {
        event: "UPSTOX_REQUEST_FAILED",
        status: "FAILURE",
        error_code: `HTTP_${status ?? "UNKNOWN"}`,
        message: err?.message,
        http_status: status,
        retryable: isTransient,
        latency_ms: Date.now() - t0,
      });
      return {
        success: false,
        error: {
          error_code: `HTTP_${status ?? "UNKNOWN"}`,
          message:
            err?.response?.data?.errors?.[0]?.message ??
            err?.message ??
            "Unknown Upstox API error",
          retryable: isTransient,
        },
        meta: this._meta(t0),
      };
    }
  }

  /**
   * Fetches official FII and DII cash market and derivatives activity from Upstox Market Information API.
   * Endpoints:
   *   GET /v2/market/fii?data_type=NSE_EQ|CASH&interval=1D
   *   GET /v2/market/dii?data_type=NSE_EQ|CASH&interval=1D
   *   GET /v2/market/fii?data_type=NSE_FO|INDEX_FUTURES&interval=1D
   */
  async getFIIDIICashFlows(options?: { persistToDb?: boolean }): Promise<UpstoxServiceResult<any>> {
    const t0 = Date.now();
    if (!this.isReady()) return this._inactive();

    try {
      const [fiiCashRes, diiCashRes, fiiFuturesRes] = await Promise.allSettled([
        this.client!.get("/market/fii?data_type=NSE_EQ%7CCASH&interval=1D"),
        this.client!.get("/market/dii?data_type=NSE_EQ%7CCASH&interval=1D"),
        this.client!.get("/market/fii?data_type=NSE_FO%7CINDEX_FUTURES&interval=1D"),
      ]);

      const fiiList: any[] = fiiCashRes.status === "fulfilled" ? (fiiCashRes.value?.data?.data?.["NSE_EQ|CASH"] || []) : [];
      const diiList: any[] = diiCashRes.status === "fulfilled" ? (diiCashRes.value?.data?.data?.["NSE_EQ|CASH"] || []) : [];
      const futuresList: any[] = fiiFuturesRes.status === "fulfilled" ? (fiiFuturesRes.value?.data?.data?.["NSE_FO|INDEX_FUTURES"] || []) : [];

      if (fiiList.length === 0 && diiList.length === 0) {
        throw new Error("No FII/DII data returned from Upstox API");
      }

      // Map by date (IST formatted YYYY-MM-DD)
      const dateMap = new Map<string, {
        date: string;
        fiiBuyCr: number;
        fiiSellCr: number;
        fiiNetCr: number;
        diiBuyCr: number;
        diiSellCr: number;
        diiNetCr: number;
        fpiLongContracts?: number;
        fpiShortContracts?: number;
      }>();

      const toIstDate = (ts: number): string => {
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ts));
      };

      for (const item of fiiList) {
        const d = toIstDate(item.time_stamp);
        const buy = Number(item.buy_amount || 0);
        const sell = Number(item.sell_amount || 0);
        const existing = dateMap.get(d) || { date: d, fiiBuyCr: 0, fiiSellCr: 0, fiiNetCr: 0, diiBuyCr: 0, diiSellCr: 0, diiNetCr: 0 };
        existing.fiiBuyCr = buy;
        existing.fiiSellCr = sell;
        existing.fiiNetCr = Math.round((buy - sell) * 100) / 100;
        dateMap.set(d, existing);
      }

      for (const item of diiList) {
        const d = toIstDate(item.time_stamp);
        const buy = Number(item.buy_amount || 0);
        const sell = Number(item.sell_amount || 0);
        const existing = dateMap.get(d) || { date: d, fiiBuyCr: 0, fiiSellCr: 0, fiiNetCr: 0, diiBuyCr: 0, diiSellCr: 0, diiNetCr: 0 };
        existing.diiBuyCr = buy;
        existing.diiSellCr = sell;
        existing.diiNetCr = Math.round((buy - sell) * 100) / 100;
        dateMap.set(d, existing);
      }

      for (const item of futuresList) {
        const d = toIstDate(item.time_stamp);
        const existing = dateMap.get(d);
        if (existing) {
          existing.fpiLongContracts = Number(item.total_long_contracts || 0);
          existing.fpiShortContracts = Number(item.total_short_contracts || 0);
        }
      }

      const sortedDates = Array.from(dateMap.keys()).sort((a, b) => b.localeCompare(a));
      const history = sortedDates.map((d) => dateMap.get(d)!);
      const latestRaw = history[0];

      const effectiveFlowCr = Math.round((latestRaw.fiiNetCr + 0.3 * latestRaw.diiNetCr) * 100) / 100;
      const sentiment = effectiveFlowCr > 500 ? "RISK_ON" : effectiveFlowCr < -500 ? "RISK_OFF" : "NEUTRAL";
      const topFavoredSector = sentiment === "RISK_ON" ? "banking_finance" : "healthcare_pharma";

      const fpiLong = latestRaw.fpiLongContracts ?? 45000;
      const fpiShort = latestRaw.fpiShortContracts ?? 115000;
      const fpiLongShortRatio = fpiShort > 0 ? Math.round((fpiLong / fpiShort) * 100) / 100 : 0.39;

      const latest = {
        ...latestRaw,
        effectiveFlowCr,
        sentiment: sentiment as "RISK_ON" | "RISK_OFF" | "NEUTRAL",
        topFavoredSector,
        fpiIndexFuturesLongContracts: fpiLong,
        fpiIndexFuturesShortContracts: fpiShort,
        fpiIndexFuturesLongShortRatio: fpiLongShortRatio,
        shortSqueezeAlert: fpiLongShortRatio <= 0.22,
        updatedAt: new Date().toISOString(),
      };

      // Persist all 30 days to database if requested
      if (options?.persistToDb) {
        try {
          const { db } = await import("../db");
          const { sql } = await import("drizzle-orm");

          for (const row of history) {
            const eff = Math.round((row.fiiNetCr + 0.3 * row.diiNetCr) * 100) / 100;
            const sent = eff > 500 ? "RISK_ON" : eff < -500 ? "RISK_OFF" : "NEUTRAL";
            const sec = sent === "RISK_ON" ? "banking_finance" : "healthcare_pharma";

            await db.execute(sql`
              INSERT INTO fii_dii_daily_flows (
                date, fii_buy_cr, fii_sell_cr, fii_net_cr,
                dii_buy_cr, dii_sell_cr, dii_net_cr,
                effective_flow_cr, sentiment, top_favored_sector,
                created_at
              ) VALUES (
                ${row.date}::date, ${row.fiiBuyCr}, ${row.fiiSellCr}, ${row.fiiNetCr},
                ${row.diiBuyCr}, ${row.diiSellCr}, ${row.diiNetCr},
                ${eff}, ${sent}, ${sec},
                NOW()
              )
              ON CONFLICT (date) DO UPDATE SET
                fii_buy_cr = EXCLUDED.fii_buy_cr,
                fii_sell_cr = EXCLUDED.fii_sell_cr,
                fii_net_cr = EXCLUDED.fii_net_cr,
                dii_buy_cr = EXCLUDED.dii_buy_cr,
                dii_sell_cr = EXCLUDED.dii_sell_cr,
                dii_net_cr = EXCLUDED.dii_net_cr,
                effective_flow_cr = EXCLUDED.effective_flow_cr,
                sentiment = EXCLUDED.sentiment,
                top_favored_sector = EXCLUDED.top_favored_sector;
            `);
          }
          logger.info(`[Upstox] Persisted ${history.length} daily FII/DII flow records to PostgreSQL fii_dii_daily_flows`);
        } catch (dbErr: any) {
          logger.warn(`[Upstox] Non-critical DB persist warning for FII/DII flows: ${dbErr?.message}`);
        }
      }

      return {
        success: true,
        data: {
          latest,
          history,
        },
        meta: this._meta(t0),
      };
    } catch (err: any) {
      logger.error("[Upstox] getFIIDIICashFlows failed:", { error: err?.message });
      return {
        success: false,
        error: {
          error_code: "UPSTOX_FIIDII_FAILED",
          message: err?.message || "Failed fetching FII/DII from Upstox",
          retryable: true,
        },
        meta: this._meta(t0),
      };
    }
  }

  private _inactive<T>(): UpstoxServiceResult<T> {
    return {
      success: false,
      error: {
        error_code: "SERVICE_INACTIVE",
        message:
          "UPSTOX_ACCESS_TOKEN not configured. Set it via: " +
          "gcloud run services update fintekpro-app --update-env-vars UPSTOX_ACCESS_TOKEN=<token>",
        retryable: false,
      },
      meta: {
        timestamp: new Date().toISOString(),
        version: ENGINE_VERSION,
        source: "UPSTOX",
      },
    };
  }

  private _meta(t0: number) {
    return {
      timestamp: new Date().toISOString(),
      version: ENGINE_VERSION,
      source: "UPSTOX" as const,
      latency_ms: Date.now() - t0,
    };
  }
}

// ── Singleton Export ───────────────────────────────────────────────────────────

export const upstoxMarketDataService = new UpstoxMarketDataService();
