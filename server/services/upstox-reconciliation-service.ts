/**
 * @file upstox-reconciliation-service.ts
 * @description End-of-Day (EOD), Pre-Market Readiness, and Live Broker-vs-DB Position
 * Reconciliation Service for Upstox Demat and Algorithmic Trading accounts
 * (SEBI IA & Stock Broker Compliance, FINTEK-POL-PRO-ALGO-2026-01).
 */

import { db } from "../db";
import { unifiedOrders } from "@shared/schema";
import {
	propPaperAccounts,
	propPaperPositions,
	propPaperTrades,
} from "@shared/schema/prop-algo-paper";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { auditLogService } from "./audit-log-service";
import { logger } from "../logger";

export interface PositionDriftItem {
	symbol: string;
	expectedNetQty: number;
	brokerNetQty: number;
	deltaQty: number;
}

export interface PreMarketLiveReadinessResult {
	readyForLiveExecution: boolean;
	liveExecutionEnabled: boolean;
	checks: {
		tradingTokenPresent: boolean;
		tradingTokenFresh: boolean;
		staticIpWhitelisted: boolean;
		exchangeAlgoIdPresent: boolean;
	};
	pausedEnginesCount: number;
	reasons: string[];
	engineVersion: string;
	calculationTimestamp: string;
}

export interface UpstoxReconciliationReport {
	id: string;
	timestamp: string;
	exchange: "NSE" | "BSE";
	totalOrdersChecked: number;
	matchedOrders: number;
	mismatchedOrders: number;
	propPendingSettled?: number;
	positionDrifts?: PositionDriftItem[];
	pausedLiveEngines?: string[];
	discrepancies: Array<{
		orderId: string;
		orderNumber: string;
		symbol: string;
		expectedStatus: string;
		brokerStatus?: string;
		reason: string;
	}>;
	status: "SUCCESS" | "WARNING" | "FAILED";
	engineVersion: string;
}

/**
 * Deterministically diffs live Upstox broker positions/holdings against internal
 * prop_paper_positions across active live-routed proprietary pods.
 *
 * Purpose   : Detects 1-share or 1-lot drift between broker Demat state and PostgreSQL ledger.
 * Inputs    : brokerPositions ({ symbol, quantity }), propPositions ({ engineId, symbol, side, quantity })
 * Outputs   : { matched: boolean; driftItems: PositionDriftItem[] }
 * Edge cases: Normalizes symbols case-insensitively; SHORT legs contribute negative net quantity.
 */
export function diffBrokerVsPropPositions(params: {
	brokerPositions: ReadonlyArray<{ symbol: string; quantity: number }>;
	propPositions: ReadonlyArray<{
		engineId: string;
		symbol: string;
		side: string;
		quantity: number;
	}>;
}): { matched: boolean; driftItems: PositionDriftItem[] } {
	const normalizeSym = (raw: string): string =>
		String(raw || "")
			.toUpperCase()
			.replace(/^(NSE_EQ|NSE_FO|BSE_EQ|BSE_FO)\|/, "")
			.replace(/-EQ$/, "")
			.trim();

	const expectedBySym = new Map<string, number>();
	for (const p of params.propPositions) {
		const sym = normalizeSym(p.symbol);
		if (!sym || p.quantity <= 0) continue;
		const signed = p.side.toUpperCase() === "SHORT" ? -p.quantity : p.quantity;
		expectedBySym.set(sym, (expectedBySym.get(sym) ?? 0) + signed);
	}

	const brokerBySym = new Map<string, number>();
	for (const b of params.brokerPositions) {
		const sym = normalizeSym(b.symbol);
		if (!sym || !Number.isFinite(b.quantity) || b.quantity === 0) continue;
		brokerBySym.set(sym, (brokerBySym.get(sym) ?? 0) + b.quantity);
	}

	const allSyms = new Set<string>([...expectedBySym.keys(), ...brokerBySym.keys()]);
	const driftItems: PositionDriftItem[] = [];
	for (const sym of Array.from(allSyms).sort()) {
		const expectedNetQty = expectedBySym.get(sym) ?? 0;
		const brokerNetQty = brokerBySym.get(sym) ?? 0;
		if (expectedNetQty !== brokerNetQty) {
			driftItems.push({
				symbol: sym,
				expectedNetQty,
				brokerNetQty,
				deltaQty: brokerNetQty - expectedNetQty,
			});
		}
	}

	return {
		matched: driftItems.length === 0,
		driftItems,
	};
}

/**
 * Pure deterministic evaluator for 09:00 IST pre-market live real-money trading readiness.
 *
 * Purpose   : Blocks UPSTOX_LIVE real-money dispatch if daily OAuth token is stale (>22h),
 *             Cloud NAT static IP is unverified, or NSE_EXCHANGE_ALGO_ID is missing.
 * Inputs    : Environment / token telemetry snapshot
 * Outputs   : Deterministic pass/fail readiness checklist
 * Edge cases: When liveExecutionEnabled is false, reports checks transparently without blocking paper pods.
 */
export function evaluatePreMarketLiveAlgoReadiness(params: {
	liveExecutionEnabled: boolean;
	hasTradingToken: boolean;
	tokenAgeHours?: number | null;
	staticIpWhitelisted: boolean;
	exchangeAlgoId?: string;
}): Omit<PreMarketLiveReadinessResult, "pausedEnginesCount"> {
	const reasons: string[] = [];
	const tradingTokenFresh =
		params.hasTradingToken &&
		(params.tokenAgeHours === undefined ||
			params.tokenAgeHours === null ||
			(Number.isFinite(params.tokenAgeHours) && params.tokenAgeHours <= 22));
	const exchangeAlgoIdPresent = Boolean(params.exchangeAlgoId && params.exchangeAlgoId.trim().length >= 4);

	if (!params.hasTradingToken) {
		reasons.push("Missing UPSTOX_TRADING_ACCESS_TOKEN / UPSTOX_ACCESS_TOKEN");
	} else if (!tradingTokenFresh) {
		reasons.push(
			`Upstox daily trading token is stale (${Number(params.tokenAgeHours).toFixed(1)}h > 22h daily 03:30 IST expiry window)`,
		);
	}
	if (!params.staticIpWhitelisted) {
		reasons.push("Cloud NAT static IP (8.231.118.86) whitelist flag not confirmed");
	}
	if (params.liveExecutionEnabled && !exchangeAlgoIdPresent) {
		reasons.push("PROP_LIVE_EXECUTION_ENABLED=true requires registered NSE_EXCHANGE_ALGO_ID");
	}

	const readyForLiveExecution =
		params.liveExecutionEnabled &&
		params.hasTradingToken &&
		tradingTokenFresh &&
		params.staticIpWhitelisted &&
		exchangeAlgoIdPresent;

	return {
		readyForLiveExecution,
		liveExecutionEnabled: params.liveExecutionEnabled,
		checks: {
			tradingTokenPresent: params.hasTradingToken,
			tradingTokenFresh,
			staticIpWhitelisted: params.staticIpWhitelisted,
			exchangeAlgoIdPresent,
		},
		reasons,
		engineVersion: "upstox-reconciliation-v2.1.0",
		calculationTimestamp: new Date().toISOString(),
	};
}

export class UpstoxReconciliationService {
	private readonly ENGINE_VERSION = "upstox-reconciliation-v2.1.0";

	/**
	 * Verifies pre-market real-money Upstox readiness before 09:15 IST market open.
	 * Automatically pauses any active UPSTOX_LIVE engine if token, static IP, or Algo ID check fails.
	 */
	async verifyPreMarketLiveReadiness(): Promise<PreMarketLiveReadinessResult> {
		const liveExecutionEnabled = process.env.PROP_LIVE_EXECUTION_ENABLED === "true";
		const rawToken =
			process.env.UPSTOX_TRADING_ACCESS_TOKEN || process.env.UPSTOX_ACCESS_TOKEN || "";
		const issuedAt = process.env.UPSTOX_TOKEN_ISSUED_AT;
		let tokenAgeHours: number | null = null;
		if (issuedAt) {
			const ts = new Date(issuedAt).getTime();
			if (!Number.isNaN(ts)) {
				tokenAgeHours = (Date.now() - ts) / (1000 * 60 * 60);
			}
		}

		const staticIpWhitelisted =
			process.env.PROP_STATIC_IP_WHITELISTED !== "false" &&
			(process.env.CLOUD_NAT_STATIC_IP === "8.231.118.86" ||
				process.env.PROP_STATIC_IP_WHITELISTED === "true");

		const base = evaluatePreMarketLiveAlgoReadiness({
			liveExecutionEnabled,
			hasTradingToken: Boolean(rawToken),
			tokenAgeHours,
			staticIpWhitelisted,
			exchangeAlgoId: process.env.NSE_EXCHANGE_ALGO_ID,
		});

		let tokenProbeOk = base.checks.tradingTokenPresent;
		if (rawToken && liveExecutionEnabled) {
			try {
				const { upstoxMarketDataService } = await import("./upstox-market-data-service");
				const probe = await upstoxMarketDataService.probeToken();
				if (probe !== "ok") {
					tokenProbeOk = false;
					base.reasons.push(`Live Upstox token probe returned '${probe}'`);
				}
			} catch (err: unknown) {
				tokenProbeOk = false;
				base.reasons.push(
					`Live Upstox token probe error: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}

		const ready = base.readyForLiveExecution && tokenProbeOk;
		let pausedEnginesCount = 0;

		if (!ready) {
			try {
				const liveAccounts = await db
					.select()
					.from(propPaperAccounts)
					.where(
						and(
							eq(propPaperAccounts.executionMode, "UPSTOX_LIVE"),
							eq(propPaperAccounts.status, "active"),
						),
					);
				if (liveAccounts.length > 0) {
					await db
						.update(propPaperAccounts)
						.set({ status: "paused", updatedAt: new Date() })
						.where(
							inArray(
								propPaperAccounts.id,
								liveAccounts.map((a) => a.id),
							),
						);
					pausedEnginesCount = liveAccounts.length;
					logger.warn("[UpstoxReconciliation] Auto-paused active UPSTOX_LIVE engines failing pre-market readiness", {
						event: "UPSTOX_PREMARKET_LIVE_AUTO_PAUSED",
						pausedEngines: liveAccounts.map((a) => a.engineId),
						reasons: base.reasons,
					});
				}
			} catch {
				/* non-fatal if DB unavailable in unit test */
			}
		}

		return {
			...base,
			readyForLiveExecution: ready,
			pausedEnginesCount,
		};
	}

	/**
	 * Runs End-of-Day reconciliation across:
	 *   1. unified_orders routed to Upstox / NSE / BSE
	 *   2. Any PENDING_FILL / PARTIALLY_FILLED prop_paper_trades against live Upstox order book
	 *   3. Live Upstox broker positions vs prop_paper_positions for UPSTOX_LIVE pods (auto-freezing on drift)
	 * Scheduled at 15:45 IST (weekdays after NSE/BSE closing).
	 */
	async runEODReconciliation(): Promise<UpstoxReconciliationReport> {
		const startMs = Date.now();
		const todayStr = new Date().toISOString().split("T")[0];
		const reportId = `EOD-UPSTOX-${todayStr}-${Date.now()}`;

		logger.info("[UpstoxReconciliation] Starting End-of-Day trade & position reconciliation...", {
			reportId,
			date: todayStr,
		});

		const discrepancies: UpstoxReconciliationReport["discrepancies"] = [];
		let matchedCount = 0;
		let totalCount = 0;
		let propPendingSettled = 0;
		let positionDrifts: PositionDriftItem[] = [];
		const pausedLiveEngines: string[] = [];

		try {
			// 1. Reconcile unified_orders routed to Upstox / NSE
			const todayOrders = await db
				.select()
				.from(unifiedOrders)
				.where(
					and(
						gte(unifiedOrders.createdAt, new Date(`${todayStr}T00:00:00.000Z`)),
						lte(unifiedOrders.createdAt, new Date(`${todayStr}T23:59:59.999Z`)),
					),
				)
				.limit(500);

			totalCount = todayOrders.length;

			for (const order of todayOrders) {
				const meta = (order.metadata ?? {}) as Record<string, unknown>;
				const isUpstox =
					meta.broker === "UPSTOX" ||
					meta.exchange === "NSE" ||
					meta.exchange === "BSE" ||
					meta.upstoxRouted === true;

				if (!isUpstox) continue;

				if (order.status === "executed" && !order.executionPrice) {
					discrepancies.push({
						orderId: String(order.id),
						orderNumber: order.orderNumber,
						symbol: String(meta.symbol || "UNKNOWN"),
						expectedStatus: "executed",
						reason: "Executed order missing executionPrice in ledger",
					});
				} else if (order.status === "processing" || order.status === "initiated") {
					discrepancies.push({
						orderId: String(order.id),
						orderNumber: order.orderNumber,
						symbol: String(meta.symbol || "UNKNOWN"),
						expectedStatus: "executed_or_cancelled",
						brokerStatus: order.status,
						reason: "Order left open past market close (3:30 PM IST)",
					});
				} else {
					matchedCount++;
				}
			}

			// 2. Reconcile live/sandbox prop_paper_accounts against Upstox Order Book & Positions
			const brokerRoutedAccounts = await db
				.select()
				.from(propPaperAccounts)
				.where(inArray(propPaperAccounts.executionMode, ["UPSTOX_LIVE", "UPSTOX_SANDBOX"]));

			if (brokerRoutedAccounts.length > 0) {
				const { UpstoxAdapter } = await import("./mpal/adapters/upstoxAdapter");
				const { propAlgoPaperEngine } = await import("./prop-algo-paper-engine");

				// Settle any PENDING_FILL / PARTIALLY_FILLED trades from today's Upstox order book
				const pendingPropTrades = await db
					.select()
					.from(propPaperTrades)
					.where(
						and(
							inArray(
								propPaperTrades.engineId,
								brokerRoutedAccounts.map((a) => a.engineId),
							),
							sql`${propPaperTrades.rmsAuditDetails}->>'omsStatus' IN ('PENDING_FILL', 'PARTIALLY_FILLED')`,
						),
					);

				if (pendingPropTrades.length > 0) {
					const adapter = new UpstoxAdapter();
					if (adapter.isConfigured()) {
						const orderBook = await adapter.getOrderBook().catch(() => []);
						const byOrderId = new Map<string, Record<string, unknown>>(
							orderBook
								.filter((o: Record<string, unknown>) => Boolean(o?.order_id))
								.map((o: Record<string, unknown>) => [String(o.order_id), o]),
						);

						for (const pt of pendingPropTrades) {
							const bId = pt.rmsAuditDetails?.brokerOrderId;
							const bRow = bId ? byOrderId.get(bId) : undefined;
							if (!bRow) continue;
							const rawSt = String(bRow.status || "").toLowerCase();
							const mapped =
								rawSt === "complete"
									? ("executed" as const)
									: rawSt === "rejected"
										? ("failed" as const)
										: rawSt === "cancelled"
											? ("cancelled" as const)
											: rawSt.includes("partially")
												? ("partially_filled" as const)
												: ("submitted" as const);
							const rec = await propAlgoPaperEngine.reconcileBrokerOrderFill({
								brokerOrderId: bId,
								brokerTag: pt.rmsAuditDetails?.brokerTag,
								status: mapped,
								filledQty: Number(bRow.filled_quantity ?? 0),
								averagePrice: Number(bRow.average_price ?? 0),
							});
							if (rec.settledDeltaQty && rec.settledDeltaQty > 0) {
								propPendingSettled++;
							}
						}
					}
				}

				// 3. True 1-to-1 Broker-vs-DB Position Diff for UPSTOX_LIVE real-money pods
				const livePods = brokerRoutedAccounts.filter((a) => a.executionMode === "UPSTOX_LIVE");
				if (livePods.length > 0) {
					const liveAdapter = new UpstoxAdapter({ forceSandbox: false });
					if (liveAdapter.isConfigured()) {
						const [shortPos, holdings, dbLivePositions] = await Promise.all([
							liveAdapter.getPositions(),
							liveAdapter.getHoldings(),
							db
								.select()
								.from(propPaperPositions)
								.where(
									inArray(
										propPaperPositions.engineId,
										livePods.map((a) => a.engineId),
									),
								),
						]);

						const combinedBroker = [
							...shortPos.map((p) => ({ symbol: p.symbol, quantity: p.quantity })),
							...holdings.map((h) => ({ symbol: h.symbol, quantity: h.quantity })),
						];
						const diff = diffBrokerVsPropPositions({
							brokerPositions: combinedBroker,
							propPositions: dbLivePositions,
						});
						positionDrifts = diff.driftItems;

						if (!diff.matched) {
							for (const drift of diff.driftItems) {
								discrepancies.push({
									orderId: `PROP-DRIFT-${drift.symbol}`,
									orderNumber: `DRIFT-${drift.symbol}`,
									symbol: drift.symbol,
									expectedStatus: `ledger_qty=${drift.expectedNetQty}`,
									brokerStatus: `broker_qty=${drift.brokerNetQty}`,
									reason: `Live broker-vs-ledger position mismatch (delta ${drift.deltaQty > 0 ? "+" : ""}${drift.deltaQty}); auto-pausing UPSTOX_LIVE pods`,
								});
							}
							// Fail-closed kill-switch: pause all active UPSTOX_LIVE pods immediately on position drift
							await db
								.update(propPaperAccounts)
								.set({ status: "paused", updatedAt: new Date() })
								.where(
									inArray(
										propPaperAccounts.id,
										livePods.map((a) => a.id),
									),
								);
							pausedLiveEngines.push(...livePods.map((a) => a.engineId));
							logger.error("[UpstoxReconciliation] Live position drift detected — auto-paused UPSTOX_LIVE pods", {
								event: "UPSTOX_LIVE_POSITION_DRIFT_KILLSWITCH",
								pausedLiveEngines,
								driftCount: diff.driftItems.length,
								drifts: diff.driftItems,
							});
						}
					}
				}
			}

			const status = discrepancies.length === 0 ? "SUCCESS" : "WARNING";

			const report: UpstoxReconciliationReport = {
				id: reportId,
				timestamp: new Date().toISOString(),
				exchange: "NSE",
				totalOrdersChecked: totalCount,
				matchedOrders: matchedCount,
				mismatchedOrders: discrepancies.length,
				propPendingSettled,
				positionDrifts,
				pausedLiveEngines,
				discrepancies,
				status,
				engineVersion: this.ENGINE_VERSION,
			};

			await auditLogService.log("EOD_RECONCILIATION", "UPSTOX_NSE_EOD", {
				userId: "system",
				userRole: "compliance",
				entityType: "reconciliation_report",
				entityId: reportId,
				newState: {
					totalChecked: totalCount,
					matched: matchedCount,
					discrepanciesCount: discrepancies.length,
					propPendingSettled,
					positionDriftCount: positionDrifts.length,
					pausedLiveEngines,
					status,
				},
				metadata: {
					requestPath: "cron:upstox-reconciliation",
				},
			});

			logger.info("[UpstoxReconciliation] EOD reconciliation completed", {
				reportId,
				totalChecked: totalCount,
				discrepanciesCount: discrepancies.length,
				propPendingSettled,
				positionDriftCount: positionDrifts.length,
				latency_ms: Date.now() - startMs,
				status,
			});

			return report;
		} catch (error: unknown) {
			logger.error("[UpstoxReconciliation] Error during EOD reconciliation", {
				error: error instanceof Error ? error.message : String(error),
			});

			return {
				id: reportId,
				timestamp: new Date().toISOString(),
				exchange: "NSE",
				totalOrdersChecked: totalCount,
				matchedOrders: matchedCount,
				mismatchedOrders: discrepancies.length,
				propPendingSettled,
				positionDrifts,
				pausedLiveEngines,
				discrepancies,
				status: "FAILED",
				engineVersion: this.ENGINE_VERSION,
			};
		}
	}
}

export const upstoxReconciliationService = new UpstoxReconciliationService();
