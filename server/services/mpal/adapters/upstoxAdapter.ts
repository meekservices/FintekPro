/**
 * MPAL — UpstoxAdapter
 *
 * Purpose : Connects FintekPro to Upstox for Indian equity (NSE/BSE)
 *           and F&O order execution.
 *
 * API Specs: https://upstox.com/developer/api-documentation/api-overview
 * Sandbox  : https://sandbox.upstox.com/v2/order/place
 * Live     : https://api.upstox.com/v2/order/place
 *
 * Compliance:
 *   - FASP-AI v1.0 & GCR v1.0: Strict confirmation, LIMIT-by-default, idempotent.
 *   - Auto-detects Sandbox mode when UPSTOX_SANDBOX=true.
 */

import crypto from "crypto";
import axios, { type AxiosInstance } from "axios";
import {
  type BrokerCapability,
  type BrokerOrder,
  type BrokerOrderResult,
  type BrokerHealthStatus,
  type NormalizedPosition,
  BrokerCapabilityError,
  BrokerError,
} from "../interfaces/IBroker";
import { BaseBroker } from "../core/BaseBroker";
import { logger } from "../../../logger";
import { upstoxMarketDataService, toNseKey } from "../../upstox-market-data-service";
import { orderAuditHook } from "../../order-audit-hook";

const LIVE_BASE_URL = "https://api.upstox.com/v2";
const SANDBOX_BASE_URL = "https://sandbox.upstox.com/v2";
const UPSTOX_MAX_TAG_LENGTH = 20;

/**
 * Sanitizes and deterministically bounds an order correlation tag to Upstox's
 * strict <= 20-character alphanumeric/hyphen/underscore schema.
 *
 * Purpose   : Prevents HTTP 400 tag-length rejections on Upstox /v2 & /v3 order endpoints.
 * Inputs    : rawTag - arbitrary idempotency key or algo tag string.
 * Outputs   : Deterministic 1..20 character string matching /^[A-Za-z0-9_-]{1,20}$/.
 * Edge cases: Empty/invalid strings return "fp-algo"; >20 char strings retain an 11-char
 *             prefix plus an 8-char SHA-256 hex digest ("prefix11-hash8" = 20 chars).
 */
export function sanitizeUpstoxOrderTag(rawTag: string): string {
  const cleaned = String(rawTag || "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .trim();
  if (!cleaned) return "fp-algo";
  if (cleaned.length <= UPSTOX_MAX_TAG_LENGTH) return cleaned;
  const hash8 = crypto.createHash("sha256").update(String(rawTag)).digest("hex").slice(0, 8);
  return `${cleaned.slice(0, 11)}-${hash8}`;
}

export class UpstoxAdapter extends BaseBroker {
  public readonly brokerId = "UPSTOX";
  private readonly forceSandbox: boolean;

  constructor(options?: { forceSandbox?: boolean }) {
    super();
    this.forceSandbox = Boolean(options?.forceSandbox);
  }

  public readonly capabilities: readonly BrokerCapability[] = [
    "EQUITY_IN",
    "FNO",
    "BOND",
    "SGB",
    "MF",
    "PMS",
    "CURRENCY_DERIVATIVES",
    "INTEREST_RATE_DERIVATIVES",
  ];

  private _client: AxiosInstance | null = null;

  /**
   * Returns true if any Upstox access token (Trading, Sandbox, Analytics, or Default) is configured.
   */
  isConfigured(): boolean {
    return !!(
      process.env.UPSTOX_TRADING_ACCESS_TOKEN ||
      process.env.UPSTOX_SANDBOX_ACCESS_TOKEN ||
      process.env.UPSTOX_ANALYTICS_TOKEN ||
      process.env.UPSTOX_ACCESS_TOKEN
    );
  }

  public isSandbox(overrideMode?: string): boolean {
    return (
      this.forceSandbox ||
      overrideMode === "UPSTOX_SANDBOX" ||
      process.env.UPSTOX_SANDBOX === "true"
    );
  }

  private getToken(overrideMode?: string): string {
    if (this.isSandbox(overrideMode)) {
      return (
        process.env.UPSTOX_SANDBOX_ACCESS_TOKEN ||
        process.env.UPSTOX_TRADING_ACCESS_TOKEN ||
        process.env.UPSTOX_ACCESS_TOKEN ||
        process.env.UPSTOX_ANALYTICS_TOKEN ||
        ""
      );
    }
    return (
      process.env.UPSTOX_TRADING_ACCESS_TOKEN ||
      process.env.UPSTOX_ACCESS_TOKEN ||
      process.env.UPSTOX_ANALYTICS_TOKEN ||
      ""
    );
  }

  /**
   * Retrieves an Axios instance configured with either the custom user token or the default system token.
   */
  public getClient(customToken?: string, overrideMode?: string): AxiosInstance {
    const baseURL = this.isSandbox(overrideMode) ? SANDBOX_BASE_URL : LIVE_BASE_URL;
    const token = customToken || this.getToken(overrideMode);

    if (!customToken && !overrideMode) {
      if (!this._client || this._client.defaults.baseURL !== baseURL) {
        this._client = axios.create({
          baseURL,
          timeout: 10_000,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "Content-Type": "application/json",
            "Api-Version": "2.0",
          },
        });
      }
      return this._client;
    }

    // Return dedicated instance for client-specific OAuth token or explicit sandbox override
    return axios.create({
      baseURL,
      timeout: 10_000,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "Api-Version": "2.0",
      },
    });
  }

  private get client(): AxiosInstance {
    return this.getClient();
  }

  /**
   * Health probe: checks token probe via Upstox market quote / user endpoint.
   */
  async healthCheck(timeoutMs = 3000): Promise<BrokerHealthStatus> {
    const checkedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        brokerId: this.brokerId,
        configured: false,
        healthy: false,
        message: "Upstox access token not configured",
        checkedAt,
      };
    }

    const t0 = Date.now();
    try {
      const probe = await upstoxMarketDataService.probeToken();
      const isHealthy = probe === "ok";
      return {
        brokerId: this.brokerId,
        configured: true,
        healthy: isHealthy,
        latencyMs: Date.now() - t0,
        message: isHealthy
          ? `Upstox ${this.isSandbox() ? "Sandbox" : "Live"} connected`
          : "Upstox token probe unconfirmed",
        checkedAt,
      };
    } catch (err: any) {
      return {
        brokerId: this.brokerId,
        configured: true,
        healthy: false,
        latencyMs: Date.now() - t0,
        message: err.message,
        checkedAt,
      };
    }
  }

  /**
   * Account creation stub for Upstox (managed via Upstox onboarding flow).
   */
  async createAccount(user: {
    id: string;
    email?: string;
    mobile?: string;
    [key: string]: unknown;
  }): Promise<any> {
    logger.info(`[UpstoxAdapter] createAccount requested`, {
      event: "UPSTOX_CREATE_ACCOUNT",
      user_id: user.id,
      status: "stub",
    });
    return {
      status: "UPSTOX_ONBOARDING_REDIRECT",
      providerId: this.brokerId,
      message: "Please link your Upstox UCC account via OAuth.",
    };
  }

  /**
   * Place an order on Upstox (v3 PlaceOrderRequest format).
   * Supports client-specific OAuth multi-tenancy via order.meta.userToken or order.meta.clientToken.
   */
  async placeOrder(order: BrokerOrder): Promise<BrokerOrderResult> {
    const t0 = Date.now();

    const qty = order.qty ?? 1;
    if (qty <= 0) {
      throw new BrokerError(
        this.brokerId,
        "INVALID_QUANTITY",
        "Order quantity must be at least 1",
        false
      );
    }

    const transactionType = order.side.toUpperCase() as "BUY" | "SELL";
    const orderType = order.type === "market" ? "MARKET" : "LIMIT";
    const price = orderType === "MARKET" ? 0 : (order.limitPrice ?? 0);
    // G-Secs, T-Bills, Bonds, and SGBs strictly require Delivery ("D") on Indian exchanges
    const orderAssetClass = (order as any).assetClass;
    const isCurrencyOrIrd =
      order.capability === "CURRENCY_DERIVATIVES" ||
      order.capability === "INTEREST_RATE_DERIVATIVES" ||
      orderAssetClass === "CURRENCY_DERIVATIVES" ||
      orderAssetClass === "INTEREST_RATE_DERIVATIVES";
    const isDebt = orderAssetClass === "BOND" || orderAssetClass === "SGB" || Boolean(order.meta?.isDebt);
    const product = isDebt ? "D" : ((order.meta?.product as string) || "D"); // 'D' = Delivery, 'I' = Intraday
    const validity = order.timeInForce === "ioc" ? "IOC" : "DAY";

    const customToken =
      (order.meta?.userToken as string) ||
      (order.meta?.clientToken as string) ||
      (order.meta?.token as string);

    // Dynamic resolution of symbol to official Upstox instrument token:
    // e.g. NSE_EQ|{ISIN}, NCD_FO|{token}, BCD_FO|{token}
    const defaultExchange = isCurrencyOrIrd ? "NCD_FO" : "NSE";
    const exchange = (order.meta?.exchange as "NSE" | "BSE" | "MCX" | "NCD_FO" | "BCD_FO") || defaultExchange;

    if (isCurrencyOrIrd && order.meta?.skipProfileCheck !== true) {
      const cdsExchange = exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO";
      const segmentCheck = await this.verifyCdsSegmentEnabled(cdsExchange, customToken);
      if (!segmentCheck.enabled) {
        throw new BrokerError(
          this.brokerId,
          "CDS_SEGMENT_NOT_ENABLED",
          `Upstox account does not have ${cdsExchange} (Currency & Interest Rate Derivatives) enabled. Enabled exchanges: ${segmentCheck.enabledExchanges.join(", ") || "none"}`,
          false
        );
      }
    }

    const explicitInstrumentKey =
      typeof order.meta?.instrumentKey === "string" && order.meta.instrumentKey.includes("|")
        ? order.meta.instrumentKey.trim()
        : undefined;
    const isinOrSym =
      explicitInstrumentKey ||
      (await upstoxMarketDataService.resolveInstrumentKey(order.symbol, exchange));
    if (isCurrencyOrIrd && order.meta?.skipLotSizeCheck !== true) {
      await this.validateCdsLotSize(isinOrSym, qty);
    }
    const internalTag = order.idempotencyKey || `fp-${Date.now()}`;
    const rawRequestedTag =
      typeof order.meta?.tag === "string" && order.meta.tag.trim()
        ? order.meta.tag.trim()
        : internalTag;
    const brokerTag = sanitizeUpstoxOrderTag(rawRequestedTag);
    const executionModeOverride =
      typeof order.meta?.executionMode === "string" ? order.meta.executionMode : undefined;
    const sandboxActive = this.isSandbox(executionModeOverride);

    // Upstox API v3 Upgrade SOP: Default to v3 endpoints unless legacy v2 or Sandbox is active
    const isV3 = !sandboxActive && order.meta?.apiVersion !== "v2" && order.meta?.useV2 !== true;
    const payload: Record<string, unknown> = {
      quantity: qty,
      product,
      validity,
      price,
      tag: brokerTag,
      instrument_token: isinOrSym,
      order_type: orderType,
      transaction_type: transactionType,
      disclosed_quantity: 0,
      trigger_price: order.stopPrice ?? 0,
      is_amo: Boolean(order.meta?.isAmo),
    };

    if (isV3) {
      // Market Price Protection (MPP): 0 indicates automatic Upstox broker protection buffer
      payload.market_protection = order.meta?.marketProtection !== undefined
        ? Number(order.meta.marketProtection)
        : 0;

      if (order.meta?.slice !== undefined) {
        payload.slice = Boolean(order.meta.slice);
      }
    }

    const activeClient = this.getClient(customToken, executionModeOverride);

    const auditProductType = isCurrencyOrIrd
      ? (order.capability === "INTEREST_RATE_DERIVATIVES" ? "interest_rate_derivatives" : "currency_derivatives")
      : isDebt
        ? (orderAssetClass === "SGB" ? "bond" : "bond")
        : "equity";

    // SEBI Immutable Pre-Order Audit Hook
    await orderAuditHook.logOrderEvent({
      userId: order.userId || "system",
      userRole: "client",
      orderId: internalTag,
      productType: auditProductType as any,
      action: "PLACED",
      newState: {
        symbol: order.symbol,
        instrumentToken: isinOrSym,
        quantity: qty,
        orderType,
        transactionType,
        price,
        product,
        exchange,
        apiVersion: isV3 ? "v3" : "v2",
      },
      channel: (order.meta?.channel as any) || "web",
      additionalMetadata: {
        brokerId: this.brokerId,
        isSandbox: this.isSandbox(),
      },
    }).catch((auditErr) => {
      logger.warn(`[UpstoxAdapter] Pre-order audit log non-fatal warning: ${auditErr?.message}`);
    });

    logger.info(`[UpstoxAdapter] Submitting order`, {
      event: "UPSTOX_ORDER_SUBMIT",
      symbol: order.symbol,
      qty,
      side: order.side,
      is_sandbox: this.isSandbox(),
      user_id: order.userId,
      is_custom_token: Boolean(customToken),
      is_v3: isV3,
    });

    try {
      const endpoint = isV3 && !sandboxActive
        ? "https://api.upstox.com/v3/order/place"
        : "/order/place";
      const resp = await activeClient.post(endpoint, payload);
      const resData = resp.data?.data;
      const orderId = resData?.order_id || resData?.order_ids?.[0] || `UP-${Date.now()}`;

      // SEBI Immutable Post-Order Confirmed Audit Hook
      await orderAuditHook.logOrderEvent({
        userId: order.userId || "system",
        userRole: "client",
        orderId: internalTag,
        productType: auditProductType as any,
        action: "CONFIRMED",
        newState: {
          brokerOrderId: orderId,
          brokerTag,
          instrumentToken: isinOrSym,
          status: "submitted",
          filledPrice: price,
        },
        channel: (order.meta?.channel as any) || "web",
        additionalMetadata: {
          brokerOrderId: orderId,
          brokerTag,
          isSandbox: sandboxActive,
          brokerTimestamp: new Date().toISOString(),
        },
      }).catch((auditErr) => {
        logger.warn(`[UpstoxAdapter] Post-order confirmed audit log non-fatal warning: ${auditErr?.message}`);
      });

      return {
        internalOrderId: brokerTag,
        brokerOrderId: orderId,
        status: "submitted",
        filledQty: 0,
        filledPrice: price,
        brokerTimestamp: new Date().toISOString(),
        _raw: resp.data,
      };
    } catch (err: any) {
      const errCode = err?.response?.data?.errors?.[0]?.errorCode || err?.response?.status;
      const errMsg = err?.response?.data?.errors?.[0]?.message || err?.message || "Order placement failed";
      
      // SEBI Immutable Order Rejected Audit Hook
      await orderAuditHook.logOrderEvent({
        userId: order.userId || "system",
        userRole: "client",
        orderId: internalTag,
        productType: auditProductType as any,
        action: "REJECTED",
        newState: {
          errorCode: String(errCode),
          errorMessage: errMsg,
        },
        channel: (order.meta?.channel as any) || "web",
        additionalMetadata: {
          brokerId: this.brokerId,
        },
      }).catch((auditErr) => {
        logger.warn(`[UpstoxAdapter] Order rejected audit log non-fatal warning: ${auditErr?.message}`);
      });

      logger.error(`[UpstoxAdapter] Order rejected`, {
        event: "UPSTOX_ORDER_FAILED",
        error_code: errCode,
        message: errMsg,
        latency_ms: Date.now() - t0,
      });

      throw new BrokerError(
        this.brokerId,
        String(errCode),
        `Upstox order rejected: ${errMsg}`,
        err?.response?.status === 429
      );
    }
  }

  /**
   * Cancel an open order on Upstox (v3 endpoint).
   */
  async cancelOrder(orderId: string, customToken?: string, executionMode?: string): Promise<void> {
    try {
      const sandboxActive = this.isSandbox(executionMode);
      const activeClient = this.getClient(customToken, executionMode);
      const endpoint = sandboxActive
        ? "/order/cancel"
        : "https://api.upstox.com/v3/order/cancel";
      await activeClient.delete(endpoint, {
        params: { order_id: orderId },
      });
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "CANCEL_FAILED",
        `Upstox order cancellation failed: ${err.message}`,
        false
      );
    }
  }

  /**
   * Poll Upstox for live order status with deterministic status mapping.
   */
  async getOrderStatus(
    orderId: string,
    customToken?: string,
    executionMode?: string
  ): Promise<BrokerOrderResult> {
    try {
      const activeClient = this.getClient(customToken, executionMode);
      const resp = await activeClient.get("/order/history", {
        params: { order_id: orderId },
      });
      const historyList = Array.isArray(resp.data?.data) ? resp.data.data : [];
      // Upstox /order/history returns chronological lifecycle entries; pick the latest entry
      const orderData = historyList.length > 0 ? historyList[historyList.length - 1] : undefined;
      const rawStatus = (orderData?.status || "").toLowerCase();

      let status: BrokerOrderResult["status"] = "submitted";
      if (rawStatus === "complete") {
        status = "filled";
      } else if (rawStatus === "rejected") {
        status = "rejected";
      } else if (rawStatus === "cancelled") {
        status = "cancelled";
      } else if (rawStatus.includes("partially")) {
        status = "partially_filled";
      } else if (rawStatus === "pending" || rawStatus === "validation pending") {
        status = "pending";
      } else if (rawStatus === "open" || rawStatus === "trigger pending") {
        status = "submitted";
      }

      return {
        brokerOrderId: orderId,
        status,
        filledQty: Number(orderData?.filled_quantity ?? 0),
        filledPrice: Number(orderData?.average_price ?? 0),
        brokerTimestamp: orderData?.order_timestamp || new Date().toISOString(),
        _raw: resp.data,
      };
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "GET_STATUS_FAILED",
        `Failed to get Upstox order status: ${err.message}`,
        false
      );
    }
  }

  /**
   * Bounded exponential-backoff order fill poller for synchronous multi-leg & OMS confirmation.
   *
   * Purpose   : Polls Upstox /order/history up to maxPolls times before returning confirmed fill state.
   * Inputs    : orderId, options ({ maxPolls, baseDelayMs, customToken, executionMode })
   * Outputs   : Latest BrokerOrderResult ("filled" | "partially_filled" | "submitted" | "rejected" | "cancelled")
   * Edge cases: Returns last observed state (or "submitted" fallback) if network/sandbox history endpoint is unavailable.
   */
  async waitForOrderFill(
    orderId: string,
    options?: {
      maxPolls?: number;
      baseDelayMs?: number;
      customToken?: string;
      executionMode?: string;
    }
  ): Promise<BrokerOrderResult> {
    const maxPolls = Math.max(1, Math.min(options?.maxPolls ?? 3, 6));
    const baseDelayMs = Math.max(50, Math.min(options?.baseDelayMs ?? 250, 2000));
    let latest: BrokerOrderResult = {
      brokerOrderId: orderId,
      status: "submitted",
      filledQty: 0,
      filledPrice: 0,
      brokerTimestamp: new Date().toISOString(),
    };

    for (let attempt = 0; attempt < maxPolls; attempt++) {
      if (attempt > 0) {
        const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      try {
        latest = await this.getOrderStatus(orderId, options?.customToken, options?.executionMode);
        if (
          latest.status === "filled" ||
          latest.status === "rejected" ||
          latest.status === "cancelled"
        ) {
          return latest;
        }
      } catch (err: any) {
        logger.warn("[UpstoxAdapter] Order status poll transient warning", {
          event: "UPSTOX_ORDER_POLL_WARNING",
          orderId,
          attempt: attempt + 1,
          message: err?.message,
        });
      }
    }
    return latest;
  }

  /**
   * Fetch open positions.
   */
  async getPositions(userId?: string, customToken?: string): Promise<NormalizedPosition[]> {
    try {
      const activeClient = this.getClient(customToken);
      const resp = await activeClient.get("/portfolio/short-term-positions");
      const positions = resp.data?.data || [];
      return positions.map((p: any) => {
        const token = String(p.instrument_token || "");
        const exch = String(p.exchange || "");
        let assetClass: BrokerCapability = "EQUITY_IN";
        if (exch === "NCD_FO" || exch === "BCD_FO" || token.startsWith("NCD_FO|") || token.startsWith("BCD_FO|")) {
          const instType = String(p.instrument_type || "").toUpperCase();
          assetClass = instType.includes("IRT") ? "INTEREST_RATE_DERIVATIVES" : "CURRENCY_DERIVATIVES";
        } else if (exch === "NSE_FO" || exch === "BSE_FO" || token.startsWith("NSE_FO|") || token.startsWith("BSE_FO|")) {
          assetClass = "FNO";
        }
        return {
          symbol: p.trading_symbol || p.symbol,
          providerSymbol: token,
          assetClass,
          name: p.trading_symbol || p.symbol,
          quantity: Number(p.quantity ?? 0),
          averageCost: Number(p.average_price ?? 0),
          currentPrice: Number(p.last_price ?? 0),
          unrealizedPnl: Number(p.pnl ?? 0),
          currency: "INR",
          _raw: p,
        };
      });
    } catch {
      return [];
    }
  }

  /**
   * Fetch long-term portfolio holdings (Demat holdings).
   */
  async getHoldings(_userId?: string, customToken?: string): Promise<NormalizedPosition[]> {
    try {
      const activeClient = this.getClient(customToken);
      const resp = await activeClient.get("/portfolio/long-term-holdings");
      const holdings = resp.data?.data || [];
      return holdings.map((h: any) => ({
        symbol: h.trading_symbol || h.symbol || h.isin,
        providerSymbol: h.instrument_token || h.isin,
        assetClass: "EQUITY_IN",
        name: h.company_name || h.trading_symbol,
        quantity: Number(h.quantity ?? 0),
        averageCost: Number(h.avg_price ?? h.average_price ?? 0),
        currentPrice: Number(h.last_price ?? 0),
        unrealizedPnl: Number(h.pnl ?? 0),
        currency: "INR",
        _raw: h,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Upstox does not support fractional/notional cash orders.
   */
  async placeNotionalOrder(
    _userId: string,
    _symbol: string,
    _notional: number,
    _side: "buy" | "sell"
  ): Promise<BrokerOrderResult> {
    throw new BrokerCapabilityError(this.brokerId, "NOTIONAL_ORDER");
  }

  // ─── 1. Getting Started: Auth & Config Helpers ─────────────────────────────

  /**
   * Generates Upstox OAuth login authorization dialog URL.
   */
  getLoginDialogUrl(clientId: string, redirectUri: string, state = "fintekpro"): string {
    return `https://api.upstox.com/v2/login/authorization/dialog?response_type=code&client_id=${encodeURIComponent(
      clientId
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
  }

  /**
   * Exchanges authorization code for Upstox access token.
   */
  async exchangeAuthCode(
    code: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string
  ): Promise<{ access_token: string; user_id?: string; user_name?: string }> {
    const params = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    const resp = await axios.post("https://api.upstox.com/v2/login/authorization/token", params.toString(), {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
    });

    return resp.data;
  }

  /**
   * Returns hosted Upstox Model Context Protocol (MCP) configuration.
   */
  getMcpConfig() {
    return {
      serverName: "Upstox MCP",
      endpoint: "https://mcp.upstox.com/mcp",
      clientCommand: "npx -y mcp-remote https://mcp.upstox.com/mcp",
      capabilities: ["holdings", "orders", "positions", "funds", "profile", "mutual-funds"],
    };
  }

  // ─── 2. Accounts & Funds ───────────────────────────────────────────────────

  /**
   * Fetches the user profile (UCC, client name, enabled exchanges).
   */
  async getProfile(customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    const resp = await activeClient.get("/user/profile");
    return resp.data?.data;
  }

  /**
   * Verifies whether Currency & Interest Rate Derivatives (NCD_FO / BCD_FO) are enabled
   * on the user's Upstox account via /user/profile exchanges list.
   *
   * Purpose   : Pre-flight guard before routing CDS/IRF orders to Upstox.
   * Inputs    : targetSegment ("NCD_FO" | "BCD_FO"), optional customToken
   * Outputs   : { enabled: boolean; enabledExchanges: string[] }
   * Edge cases: Returns { enabled: false, enabledExchanges: [] } if profile fetch fails or exchanges missing.
   */
  async verifyCdsSegmentEnabled(
    targetSegment: "NCD_FO" | "BCD_FO" = "NCD_FO",
    customToken?: string
  ): Promise<{ enabled: boolean; enabledExchanges: string[] }> {
    try {
      const profile = await this.getProfile(customToken);
      const rawExchanges: unknown = profile?.exchanges;
      const enabledExchanges = Array.isArray(rawExchanges)
        ? rawExchanges.map((ex) => String(ex).toUpperCase())
        : [];
      const acceptedCodes = targetSegment === "BCD_FO"
        ? new Set(["BCD", "BCD_FO", "BSECDS", "BSE_CD"])
        : new Set(["NCD", "NCD_FO", "CDS", "NSECDS", "NSE_CD"]);
      const enabled = enabledExchanges.some((ex) => acceptedCodes.has(ex));
      return { enabled, enabledExchanges };
    } catch (err: any) {
      logger.warn(`[UpstoxAdapter] CDS segment check failed: ${err?.message}`, {
        event: "UPSTOX_CDS_PROFILE_CHECK_FAILED",
        targetSegment,
      });
      return { enabled: false, enabledExchanges: [] };
    }
  }

  /**
   * Validates that an order quantity is a valid multiple of the CDS/IRF contract's lot size.
   *
   * Purpose   : Prevents exchange rejections for NCD_FO / BCD_FO orders with invalid lot multiples.
   * Inputs    : instrumentKey (e.g. "NCD_FO|123456"), qty (integer)
   * Outputs   : void (throws BrokerError with INVALID_LOT_SIZE on mismatch)
   * Edge cases: No-ops gracefully if the contract is not yet synced in derivative_contracts.
   */
  async validateCdsLotSize(instrumentKey: string, qty: number): Promise<void> {
    try {
      const { db } = await import("../../../db");
      const { derivativeContracts } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [contract] = await db
        .select({ lotSize: derivativeContracts.lotSize, tradingsymbol: derivativeContracts.tradingsymbol })
        .from(derivativeContracts)
        .where(eq(derivativeContracts.instrumentKey, instrumentKey))
        .limit(1);

      if (contract && contract.lotSize > 1 && qty % contract.lotSize !== 0) {
        throw new BrokerError(
          this.brokerId,
          "INVALID_LOT_SIZE",
          `Quantity ${qty} for ${contract.tradingsymbol} must be a multiple of lot size ${contract.lotSize}.`,
          false
        );
      }
    } catch (err) {
      if (err instanceof BrokerError) throw err;
      // Non-fatal if DB lookup is unavailable
    }
  }

  /**
   * Fetches available funds, cash balance, and margin utilization.
   */
  async getFundsAndMargin(
    segment?: "SEC" | "COM",
    customToken?: string,
    executionMode?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken, executionMode);
    const resp = await activeClient.get("/user/get-funds-and-margin", {
      params: segment ? { segment } : undefined,
    });
    return resp.data?.data;
  }

  /**
   * Computes brokerage and exchange transaction charges before placing order.
   */
  async calculateBrokerage(
    params: {
      symbol: string;
      quantity: number;
      price: number;
      transactionType: "BUY" | "SELL";
      product?: "D" | "I";
    },
    customToken?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken);
    const isinKey = toNseKey(params.symbol);
    const resp = await activeClient.get("/charges/brokerage", {
      params: {
        instrument_token: isinKey,
        quantity: params.quantity,
        product: params.product || "D",
        transaction_type: params.transactionType,
        price: params.price,
      },
    });
    return resp.data?.data;
  }

  /**
   * Computes upfront margin required for one or more order instruments (supports Equities + F&O instrument_key).
   */
  async calculateOrderMargin(
    instruments: Array<{
      symbol: string;
      instrumentKey?: string;
      quantity: number;
      transactionType: "BUY" | "SELL";
      price: number;
      product?: "D" | "I";
    }>,
    customToken?: string,
    executionMode?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken, executionMode);
    const payload = {
      instruments: instruments.map((inst) => ({
        instrument_key:
          inst.instrumentKey && inst.instrumentKey.includes("|")
            ? inst.instrumentKey
            : toNseKey(inst.symbol),
        quantity: inst.quantity,
        product: inst.product || "D",
        transaction_type: inst.transactionType,
        price: inst.price,
      })),
    };
    const resp = await activeClient.post("/charges/margin", payload);
    return resp.data?.data;
  }

  /**
   * Retrieves kill-switch segment lock status.
   */
  async getKillSwitch(customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    const resp = await activeClient.get("/user/kill-switch");
    return resp.data?.data;
  }

  // ─── 3. Orders & Trading ───────────────────────────────────────────────────

  /**
   * Modifies an existing open/pending order.
   */
  async modifyOrder(
    orderId: string,
    updates: {
      quantity?: number;
      price?: number;
      orderType?: "LIMIT" | "MARKET";
      validity?: "DAY" | "IOC";
      triggerPrice?: number;
      disclosedQuantity?: number;
    },
    customToken?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken);
    const endpoint = this.isSandbox()
      ? "/order/modify"
      : "https://api.upstox.com/v3/order/modify";
    const payload: Record<string, any> = { order_id: orderId };
    if (updates.quantity !== undefined) payload.quantity = updates.quantity;
    if (updates.price !== undefined) payload.price = updates.price;
    if (updates.orderType !== undefined) payload.order_type = updates.orderType;
    if (updates.validity !== undefined) payload.validity = updates.validity;
    if (updates.triggerPrice !== undefined) payload.trigger_price = updates.triggerPrice;
    if (updates.disclosedQuantity !== undefined) payload.disclosed_quantity = updates.disclosedQuantity;

    const resp = await activeClient.put(endpoint, payload);
    return resp.data?.data;
  }

  /**
   * Retrieves the complete order book for the current trading day.
   */
  async getOrderBook(customToken?: string): Promise<any[]> {
    const activeClient = this.getClient(customToken);
    const resp = await activeClient.get("/order/retrieve-all");
    return resp.data?.data || [];
  }

  /**
   * Exits all open positions across segments or matching a tag filter.
   */
  async exitAllPositions(tag?: string, segment?: string, customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    const payload: Record<string, any> = {};
    if (tag) payload.tag = tag;
    if (segment) payload.segment = segment;
    const resp = await activeClient.post("/order/positions/exit", payload);
    return resp.data?.data;
  }

  // ─── 4. Portfolio ──────────────────────────────────────────────────────────

  /**
   * Converts open position margin product (e.g. Intraday 'I' -> Delivery 'D').
   */
  async convertPosition(params: {
    symbol: string;
    quantity: number;
    newProduct: "D" | "I";
    oldProduct: "D" | "I";
    transactionType: "BUY" | "SELL";
  }): Promise<any> {
    const payload = {
      instrument_token: toNseKey(params.symbol),
      new_product: params.newProduct,
      old_product: params.oldProduct,
      transaction_type: params.transactionType,
      quantity: params.quantity,
    };
    const resp = await this.client.put("/portfolio/positions/convert", payload);
    return resp.data?.data;
  }

  // ─── 5. Market Data ────────────────────────────────────────────────────────

  /**
   * Retrieves full Put/Call option chain with strike Greeks and IV.
   */
  async getOptionChain(symbol = "Nifty 50", expiryDate?: string): Promise<any[]> {
    const instrumentKey = symbol.toUpperCase().includes("|")
      ? symbol
      : symbol.toUpperCase().includes("NIFTY")
      ? `NSE_INDEX|${symbol}`
      : toNseKey(symbol);

    const params: Record<string, string> = { instrument_key: instrumentKey };
    if (expiryDate) params.expiry_date = expiryDate;

    const resp = await this.client.get("/option/chain", { params });
    return resp.data?.data || [];
  }

  // ─── 6. Realtime & Streaming ───────────────────────────────────────────────

  /**
   * Authorizes WebSocket streaming endpoint for live Market Data Feed (V3).
   */
  async getMarketDataWsAuth(): Promise<{ authorizedRedirectUri: string }> {
    const resp = await axios.get("https://api.upstox.com/v3/feed/market-data-feed/authorize", {
      headers: {
        Authorization: `Bearer ${this.getToken()}`,
        Accept: "application/json",
      },
      timeout: 10_000,
    });
    const data = resp.data?.data;
    const uri = data?.authorizedRedirectUri || data?.authorized_redirect_uri || "";
    return { authorizedRedirectUri: uri };
  }

  /**
   * Authorizes WebSocket streaming endpoint for live Portfolio / Order Updates.
   */
  async getPortfolioStreamWsAuth(customToken?: string): Promise<{ authorizedRedirectUri: string }> {
    const activeClient = this.getClient(customToken);
    const resp = await activeClient.get("/feed/portfolio-stream-feed/authorize");
    const data = resp.data?.data;
    const uri = data?.authorizedRedirectUri || data?.authorized_redirect_uri || "";
    return { authorizedRedirectUri: uri };
  }

  // ─── 7. Partner & Advanced Demat Features ───────────────────────────────────

  /**
   * Submits an atomic basket / multi-order in a single API trip (POST /v2/order/multi/place).
   * Essential for Model Portfolio rebalancing across multiple constituents.
   */
  async placeMultiOrder(
    orders: Array<{
      symbol: string;
      qty: number;
      side: "buy" | "sell";
      type?: "market" | "limit";
      limitPrice?: number;
      tag?: string;
      product?: "D" | "I";
    }>,
    customToken?: string
  ): Promise<{ success: boolean; orderIds: string[]; raw?: any }> {
    const t0 = Date.now();
    const activeClient = this.getClient(customToken);

    const payload = orders.map((o) => ({
      quantity: Math.max(1, Math.round(o.qty)),
      product: o.product || "D",
      validity: "DAY",
      price: o.type === "market" ? 0 : (o.limitPrice ?? 0),
      tag: o.tag || `fp-basket-${Date.now()}`,
      instrument_token: toNseKey(o.symbol),
      order_type: o.type === "market" ? "MARKET" : "LIMIT",
      transaction_type: o.side.toUpperCase() as "BUY" | "SELL",
      disclosed_quantity: 0,
      trigger_price: 0,
      is_amo: false,
    }));

    try {
      const resp = await activeClient.post("/order/multi/place", payload);
      const resData = resp.data?.data || [];
      const orderIds: string[] = Array.isArray(resData)
        ? resData.map((r: any) => r.order_id || r.id).filter(Boolean)
        : resData.order_ids || [];

      logger.info("[UpstoxAdapter] Placed multi-order basket", {
        event: "UPSTOX_MULTI_ORDER_SUCCESS",
        count: orders.length,
        orderIds,
        latency_ms: Date.now() - t0,
      });

      return { success: true, orderIds, raw: resp.data };
    } catch (err: any) {
      logger.error("[UpstoxAdapter] Multi-order basket failure", {
        event: "UPSTOX_MULTI_ORDER_FAILED",
        error: err.response?.data || err.message,
        latency_ms: Date.now() - t0,
      });
      throw new BrokerError(
        this.brokerId,
        "MULTI_ORDER_FAILED",
        `Upstox basket order placement failed: ${err.message}`,
        err?.response?.status === 429
      );
    }
  }

  /**
   * Fetches active CDSL/NSDL EDIS pre-trade authorization status for Demat holdings.
   */
  async getEdisDetails(customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.get("/edis/details");
      return resp.data?.data;
    } catch (err: any) {
      logger.warn(`[UpstoxAdapter] Failed to fetch EDIS details: ${err.message}`);
      return null;
    }
  }

  /**
   * Generates a CDSL TPIN EDIS authorization request for selling holdings.
   */
  async requestEdis(
    params: { isin: string; quantity: number },
    customToken?: string
  ): Promise<{ redirectUrl?: string; htmlForm?: string; raw?: any }> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.post("/edis/request", {
        isin: params.isin,
        quantity: Math.max(1, Math.round(params.quantity)),
      });
      return {
        redirectUrl: resp.data?.data?.redirect_url,
        htmlForm: resp.data?.data?.html,
        raw: resp.data?.data,
      };
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "EDIS_REQUEST_FAILED",
        `Failed to request EDIS authorization: ${err.message}`,
        false
      );
    }
  }

  /**
   * Places a Good-Till-Triggered (GTT) conditional stop-loss / target order (POST /v3/order/gtt/place).
   */
  async placeGttOrder(
    params: {
      symbol: string;
      instrumentKey?: string;
      transactionType: "BUY" | "SELL";
      quantity: number;
      triggerPrice: number;
      limitPrice: number;
      product?: "D" | "I";
      strategy?: "ENTRY" | "STOPLOSS" | "TARGET";
      triggerType?: "ABOVE" | "BELOW" | "IMMEDIATE";
      executionMode?: string;
    },
    customToken?: string
  ): Promise<any> {
    const sandboxActive = this.isSandbox(params.executionMode);
    const activeClient = this.getClient(customToken, params.executionMode);
    const strategy =
      params.strategy ?? (params.transactionType === "BUY" ? "ENTRY" : "STOPLOSS");
    const triggerType =
      params.triggerType ?? (params.transactionType === "BUY" ? "ABOVE" : "BELOW");
    const resolvedToken =
      params.instrumentKey && params.instrumentKey.includes("|")
        ? params.instrumentKey
        : await upstoxMarketDataService.resolveInstrumentKey(params.symbol, "NSE");

    const payload = {
      type: "SINGLE",
      quantity: Math.max(1, Math.round(params.quantity)),
      product: params.product || "D",
      rules: [
        {
          strategy,
          trigger_type: triggerType,
          trigger_price: Number(params.triggerPrice.toFixed(2)),
        },
      ],
      instrument_token: resolvedToken,
      transaction_type: params.transactionType,
      order_type: "LIMIT",
      price: Number(params.limitPrice.toFixed(2)),
    };

    try {
      const endpoint = sandboxActive
        ? "/order/gtt/place"
        : "https://api.upstox.com/v3/order/gtt/place";
      const resp = await activeClient.post(endpoint, payload);
      return resp.data?.data;
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "GTT_ORDER_FAILED",
        `Failed to place Upstox GTT order: ${err.message}`,
        false
      );
    }
  }

  // ─── Upstox Mutual Funds API Integration (API v2) ──────────────────────────

  /**
   * Fetch mutual fund holdings from client's Upstox Demat / folio.
   */
  async getMfHoldings(customToken?: string): Promise<any[]> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.get("/mf/holdings");
      return resp.data?.data || [];
    } catch (err: any) {
      logger.warn(`[UpstoxAdapter] getMfHoldings failed: ${err.message}`);
      return [];
    }
  }

  /**
   * Fetch mutual fund order book.
   */
  async getMfOrderBook(customToken?: string): Promise<any[]> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.get("/mf/orders");
      return resp.data?.data || [];
    } catch (err: any) {
      logger.warn(`[UpstoxAdapter] getMfOrderBook failed: ${err.message}`);
      return [];
    }
  }

  /**
   * Place a mutual fund lumpsum or purchase order via Upstox API v2.
   */
  async placeMfOrder(
    params: {
      instrumentToken: string; // ISIN or Upstox MF instrument token
      amount?: number;
      quantity?: number;
      transactionType: "BUY" | "SELL";
      folioNumber?: string;
      tag?: string;
    },
    customToken?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken);
    const payload = {
      instrument_token: params.instrumentToken,
      amount: params.amount,
      quantity: params.quantity,
      transaction_type: params.transactionType,
      folio_number: params.folioNumber,
      tag: params.tag || "fintekpro_mf",
    };

    try {
      const resp = await activeClient.post("/mf/order/place", payload);
      logger.info(`[UpstoxAdapter] MF order placed successfully: ${resp.data?.data?.order_id || "OK"}`);
      return resp.data?.data;
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "MF_ORDER_FAILED",
        `Failed to place Upstox MF order: ${err.message}`,
        false
      );
    }
  }

  /**
   * Cancel an open mutual fund order.
   */
  async cancelMfOrder(orderId: string, customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.delete(`/mf/order/cancel`, {
        params: { order_id: orderId },
      });
      return resp.data?.data;
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "MF_ORDER_CANCEL_FAILED",
        `Failed to cancel Upstox MF order ${orderId}: ${err.message}`,
        false
      );
    }
  }

  /**
   * Fetch active mutual fund SIP schedules.
   */
  async getMfSips(customToken?: string): Promise<any[]> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.get("/mf/sips");
      return resp.data?.data || [];
    } catch (err: any) {
      logger.warn(`[UpstoxAdapter] getMfSips failed: ${err.message}`);
      return [];
    }
  }

  /**
   * Place a new mutual fund SIP via Upstox API v2.
   */
  async placeMfSip(
    params: {
      instrumentToken: string;
      installmentAmount: number;
      frequency?: "MONTHLY" | "WEEKLY" | "QUARTERLY";
      dayOfMonth?: number;
      tag?: string;
    },
    customToken?: string
  ): Promise<any> {
    const activeClient = this.getClient(customToken);
    const payload = {
      instrument_token: params.instrumentToken,
      installment_amount: params.installmentAmount,
      frequency: params.frequency || "MONTHLY",
      day_of_month: params.dayOfMonth || 10,
      tag: params.tag || "fintekpro_sip",
    };

    try {
      const resp = await activeClient.post("/mf/sip/place", payload);
      return resp.data?.data;
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "MF_SIP_FAILED",
        `Failed to place Upstox MF SIP: ${err.message}`,
        false
      );
    }
  }

  /**
   * Cancel an active mutual fund SIP.
   */
  async cancelMfSip(sipId: string, customToken?: string): Promise<any> {
    const activeClient = this.getClient(customToken);
    try {
      const resp = await activeClient.delete(`/mf/sip/cancel`, {
        params: { sip_id: sipId },
      });
      return resp.data?.data;
    } catch (err: any) {
      throw new BrokerError(
        this.brokerId,
        "MF_SIP_CANCEL_FAILED",
        `Failed to cancel Upstox MF SIP ${sipId}: ${err.message}`,
        false
      );
    }
  }
}

export const upstoxAdapter = new UpstoxAdapter();
