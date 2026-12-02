import { alpacaClient } from "./alpacaClient";
import { logger } from "../../../logger";
import { telemetryBus } from "../../engine-telemetry-bus";
import crypto from "crypto";

const ENGINE_VERSION = "alpaca-trading-v1.1.0";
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
}

export class AlpacaTradingEngine {
	/**
	 * Dispatches an order to Alpaca Broker API with pre-trade risk validation,
	 * idempotency, bounded retries, and telemetry.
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

		const { advisorApprovalId: _omit, ...brokerPayload } = payload;
		const orderRequest: OrderPayload = {
			...brokerPayload,
			client_order_id: payload.client_order_id || `fp_ord_${crypto.randomUUID()}`,
		};

		let lastErr: any;
		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				logger.info(`[AlpacaTradingEngine] Dispatching order for ${alpacaAccountId}: ${orderRequest.side} ${orderRequest.symbol}`, {
					event: "ALPACA_ORDER_DISPATCH",
					user_id: alpacaAccountId,
					client_order_id: orderRequest.client_order_id,
					attempt,
					engine_version: ENGINE_VERSION,
				});

				const orderResult = await alpacaClient.placeOrder(alpacaAccountId, orderRequest);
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
		return alpacaClient.getOrders(alpacaAccountId, { status: "open" });
	}

	async cancelOrder(alpacaAccountId: string, orderId: string) {
		return alpacaClient.call(
			`/trading/accounts/${alpacaAccountId}/orders/${orderId}`,
			"DELETE",
		);
	}
}

export const alpacaTradingEngine = new AlpacaTradingEngine();
