import { getAlpacaClient } from "./alpacaClient";
import {
	ALPACA_REGION_POLICIES,
	AlpacaComplianceError,
	AlpacaRegion,
	assertRegionCapability,
} from "./alpacaRegionConfig";
import { resolveAccountComplianceContext } from "./alpacaRegionRouter";
import { logger } from "../../../logger";
import { telemetryBus } from "../../engine-telemetry-bus";
import crypto from "crypto";

const ENGINE_VERSION = "alpaca-trading-v2.0.0-dual-region";
const MAX_US_SINGLE_ORDER_USD = 250_000;

export interface OrderPayload {
	symbol: string;
	qty?: number;
	notional?: number;
	side: "buy" | "sell";
	type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
	time_in_force: "day" | "gtc" | "opg" | "cls" | "ioc" | "fok";
	limit_price?: number;
	stop_price?: number;
	client_order_id?: string;
	advisorApprovalId?: string;
	asset_class?: "us_equity" | "us_option" | "crypto" | "fixed_income";
	/** Explicit margin/short flags for pre-trade FEMA LRS gating */
	is_margin?: boolean;
	is_short_sell?: boolean;
	/** Optional pre-resolved region override (defaults to DB-resolved account region) */
	region?: AlpacaRegion;
}

export class AlpacaTradingEngine {
	/**
	 * Dispatches an order to the region-appropriate Alpaca Broker API (IN_GIFT or US_GLOBAL)
	 * with pre-trade risk validation, IFSCA kill-switch & blocked-symbol checks,
	 * FEMA/LRS capability gating, idempotency, bounded retries, and telemetry.
	 */
	async dispatchOrder(alpacaAccountId: string, payload: OrderPayload) {
		const t0 = Date.now();
		// Pre-trade risk & validation gate (never mutate caller's payload)
		if (!alpacaAccountId || !payload.symbol) {
			throw new Error("Alpaca Order Rejected: alpacaAccountId and symbol are required.");
		}
		if (payload.qty !== undefined && (!Number.isFinite(payload.qty) || payload.qty <= 0)) {
			throw new Error(`Alpaca Order Rejected: qty must be > 0 (got ${payload.qty}).`);
		}
		if (payload.notional !== undefined && (!Number.isFinite(payload.notional) || payload.notional <= 0)) {
			throw new Error(`Alpaca Order Rejected: notional must be > 0 (got ${payload.notional}).`);
		}
		if (payload.qty === undefined && payload.notional === undefined) {
			throw new Error("Alpaca Order Rejected: either qty or notional must be provided.");
		}
		if ((payload.type === "limit" || payload.type === "stop_limit") && (!payload.limit_price || payload.limit_price <= 0)) {
			throw new Error("Alpaca Order Rejected: limit_price > 0 required for limit orders.");
		}
		if ((payload.type === "stop" || payload.type === "stop_limit") && (!payload.stop_price || payload.stop_price <= 0)) {
			throw new Error("Alpaca Order Rejected: stop_price > 0 required for stop orders.");
		}
		if (payload.notional && payload.notional > MAX_US_SINGLE_ORDER_USD && !payload.advisorApprovalId) {
			throw new Error(`Alpaca Order Rejected: notional $${payload.notional} exceeds fat-finger cap without advisorApprovalId.`);
		}

		// Resolve authoritative region & IFSCA/SEBI compliance context
		const complianceCtx = await resolveAccountComplianceContext(alpacaAccountId);
		const region: AlpacaRegion = payload.region || complianceCtx.region;
		const policy = ALPACA_REGION_POLICIES[region];
		const client = getAlpacaClient(region);

		// 1. IFSCA Client-Side Kill Switch gate
		if (complianceCtx.tradingFrozen) {
			throw new AlpacaComplianceError({
				error_code: "ALPACA_KILL_SWITCH_ACTIVE",
				message:
					"Trading is currently frozen by the client Kill Switch. Re-authenticate to unfreeze before placing orders.",
				region,
				retryable: false,
				statusCode: 403,
			});
		}

		// 2. IFSCA Client-Configurable Order Value Cap
		if (
			complianceCtx.maxSingleOrderUsd &&
			payload.notional &&
			payload.notional > complianceCtx.maxSingleOrderUsd
		) {
			throw new AlpacaComplianceError({
				error_code: "ALPACA_CLIENT_ORDER_CAP_EXCEEDED",
				message: `Order notional $${payload.notional} exceeds client-configured single-order cap ($${complianceCtx.maxSingleOrderUsd}).`,
				region,
				retryable: false,
				statusCode: 403,
			});
		}

		// 3. FEMA / LRS / IFSCA Capability Gates
		if (payload.asset_class === "crypto") {
			assertRegionCapability(region, "crypto");
		} else if (payload.asset_class === "us_option") {
			assertRegionCapability(region, "options");
		} else if (payload.asset_class === "fixed_income") {
			assertRegionCapability(region, "fixedIncome");
		}
		if (payload.is_margin) {
			assertRegionCapability(region, "margin");
		}
		if (payload.is_short_sell) {
			assertRegionCapability(region, "shortSell");
		}

		// 4. GIFT City Restricted/Blocked Symbol Gate (buy orders)
		if (policy.capabilities.enforcesBlockedSymbols && payload.side === "buy") {
			let blocked = false;
			try {
				blocked = await client.isSymbolBlocked(payload.symbol);
			} catch (err: unknown) {
				logger.warn(
					"[AlpacaTradingEngine] Unable to refresh GIFT blocked-symbols list; proceeding with upstream gateway enforcement",
					{
						event: "ALPACA_GIFT_BLOCKED_SYMBOLS_UNAVAILABLE",
						user_id: alpacaAccountId,
						region,
						symbol: payload.symbol,
						status: "warn",
						error: err instanceof Error ? err.message : String(err),
					},
				);
			}
			if (blocked) {
				throw new AlpacaComplianceError({
					error_code: "GIFT_BLOCKED_SYMBOL",
					message: `Symbol '${payload.symbol.toUpperCase()}' is restricted for buy orders under GIFT City (IFSCA) compliance rules.`,
					region,
					retryable: false,
					statusCode: 403,
				});
			}
		}

		const {
			advisorApprovalId: _omitApproval,
			is_margin: _omitMargin,
			is_short_sell: _omitShort,
			region: _omitRegion,
			...brokerPayload
		} = payload;
		const orderRequest = {
			...brokerPayload,
			client_order_id: payload.client_order_id || `fp_ord_${crypto.randomUUID()}`,
		};

		let lastErr: any;
		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				logger.info(`[AlpacaTradingEngine] Dispatching order for ${alpacaAccountId} [${region}]: ${orderRequest.side} ${orderRequest.symbol}`, {
					event: "ALPACA_ORDER_DISPATCH",
					user_id: alpacaAccountId,
					region,
					compliance_regime: policy.complianceRegime,
					sebi_engagement_mode: complianceCtx.sebiEngagementMode,
					client_order_id: orderRequest.client_order_id,
					attempt,
					engine_version: ENGINE_VERSION,
				});

				const orderResult = await client.placeOrder(alpacaAccountId, orderRequest);
				telemetryBus.report({
					engineId: "alpaca-trading-engine",
					engineName: "Alpaca US Trading Engine",
					category: "Transaction",
					reportedAt: new Date().toISOString(),
					latencyMs: Date.now() - t0,
					qualityScore: 100,
					itemsProcessed: 1,
					errorCount: 0,
				});
				return orderResult;
			} catch (error: any) {
				lastErr = error;
				const status = error?.response?.status;
				const retryable = !status || status >= 500 || status === 429;
				if (!retryable || attempt === 3) break;
				await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1)));
			}
		}

		logger.error(`[AlpacaTradingEngine] Order failed for ${alpacaAccountId}`, {
			event: "ALPACA_ORDER_FAILED",
			user_id: alpacaAccountId,
			error_code: "ALPACA_ORDER_FAILED",
			latency_ms: Date.now() - t0,
			status: "error",
			error: lastErr?.response?.data || lastErr?.message,
		});
		telemetryBus.report({
			engineId: "alpaca-trading-engine",
			engineName: "Alpaca US Trading Engine",
			category: "Transaction",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: 0,
			itemsProcessed: 1,
			errorCount: 1,
		});
		throw new Error(
			`Alpaca Order Failed: ${lastErr?.response?.data?.message || lastErr?.message}`,
		);
	}

	async getOpenOrders(alpacaAccountId: string) {
		const ctx = await resolveAccountComplianceContext(alpacaAccountId);
		return getAlpacaClient(ctx.region).getOrders(alpacaAccountId, { status: "open" });
	}

	async cancelOrder(alpacaAccountId: string, orderId: string) {
		const ctx = await resolveAccountComplianceContext(alpacaAccountId);
		return getAlpacaClient(ctx.region).call(
			`/trading/accounts/${alpacaAccountId}/orders/${orderId}`,
			"DELETE",
		);
	}
}

export const alpacaTradingEngine = new AlpacaTradingEngine();
