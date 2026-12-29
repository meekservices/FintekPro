/**
 * @file server/services/prop-trade-outcome-learner.ts
 * @description Closed-Loop Outcome Attribution & Adaptive Parameter Learner for the
 *              FintekPro Proprietary Algo Paper & Live-OMS Desk.
 *
 * Compliance (GCR v1.0 + FASP-AI v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Strict Chinese Wall: reads exclusively from isolated `prop_paper_trades` & `prop_paper_accounts`.
 *     NEVER reads client order flow and NEVER mutates client advisory parameters.
 *   - Deterministic Math: same closed-trade history -> identical attribution & bounded multipliers.
 *   - Bounded Safety Envelope:
 *       • adaptiveSizingMultiplier strictly clamped within [0.55, 1.15] (and still subject to 25% SOP leg cap)
 *       • adaptiveAtrStopMultiplier strictly clamped within [1.60, 2.30]
 *   - Full Explainability: exposes engine_version, calculation_timestamp, inputs_used, formula_applied,
 *     and intermediate_steps on every learning report.
 */

import { db } from "../db";
import { adminSettings } from "@shared/schema";
import { propPaperAccounts, propPaperTrades, type PropPaperTrade } from "@shared/schema/prop-algo-paper";
import { desc, eq, gte } from "drizzle-orm";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";

export const PROP_OUTCOME_LEARNER_VERSION = "prop-outcome-learner-v1.3.0";
export const PROP_LEARNING_STATE_KEY = "prop_desk_learning_state";

export type PropSignalSourceBucket =
	| "NATIVE_DAILY_PICKS"
	| "NATIVE_FACTOR_BASKET"
	| "NATIVE_ALGO_SIGNALS"
	| "MULTI_LEG_OPTION_SPREAD"
	| "DYNAMIC_MULTI_ASSET_ETF"
	| "STRATEGY_FALLBACK"
	| "OTHER";

export type PropExitReasonBucket =
	| "TARGET_HIT"
	| "STOP_LOSS"
	| "TIME_STOP"
	| "SPREAD_PROFIT_HARVEST"
	| "SPREAD_STOP_LOSS"
	| "EXPIRY_1445_STT_GUARD"
	| "PROFIT_TARGET_KILL"
	| "REGIME_ROTATION_EXIT"
	| "OTHER_EXIT";

export interface EngineAdaptiveCalibration {
	engineId: string;
	closedTrades: number;
	winRatePct: number;
	profitFactor: number;
	netPnlInr: number;
	totalChargesInr: number;
	frictionToGrossProfitPct: number;
	stopOutRatePct: number;
	expectancyPerTradeInr: number;
	adaptiveSizingMultiplier: number;
	adaptiveAtrStopMultiplier: number;
	sampleConfidence: number;
	posture:
		| "baseline_incubating"
		| "defensive_dampening"
		| "whipsaw_wider_stops"
		| "friction_wider_stops"
		| "high_conviction_boost"
		| "steady_optimal";
	rationale: string;
}

export interface PropEffectiveEntryModifiers {
	sizingMultiplier: number;
	signalSourceMultiplier: number;
	regimeMultiplier: number;
	combinedMultiplier: number;
	atrStopMultiplier: number;
	effectiveSlippageBps: number;
	posture: EngineAdaptiveCalibration["posture"];
}

export interface AttributionBucketSummary {
	bucket: string;
	tradeCount: number;
	closedCount: number;
	winRatePct: number;
	netPnlInr: number;
	totalChargesInr: number;
	avgNetPnlInr: number;
}

export interface PropDeskClosedLoopLearningReport {
	engine_version: string;
	calculation_timestamp: string;
	windowDays: number;
	inputs_used: {
		totalTradesScanned: number;
		closedTradesAnalyzed: number;
		enginesEvaluated: number;
	};
	formula_applied: string;
	intermediate_steps: {
		minClosedTradesForDampening: number;
		minClosedTradesForBoost: number;
		sizingBounds: [number, number];
		atrMultiplierBounds: [number, number];
	};
	byEngine: Record<string, EngineAdaptiveCalibration>;
	bySignalSource: AttributionBucketSummary[];
	byRegime: AttributionBucketSummary[];
	byExitReason: AttributionBucketSummary[];
	signalSourceMultipliers: Record<PropSignalSourceBucket, number>;
	regimeMultipliers: Record<string, number>;
	effectiveSlippageBpsBySegment: Record<string, number>;
}

/**
 * Classifies a trade's entry signal source from its `factorsConsidered` array.
 *
 * Purpose   : Attribute realized P&L back to native signals vs fallback heuristics.
 * Inputs    : factors - string array recorded at trade execution
 * Outputs   : Canonical PropSignalSourceBucket
 * Edge cases: Returns "OTHER" if factors array is null/empty.
 */
export function classifyPropSignalSource(factors: ReadonlyArray<string> | null | undefined): PropSignalSourceBucket {
	if (!Array.isArray(factors) || factors.length === 0) return "OTHER";
	const joined = factors.join("|").toLowerCase();
	if (joined.includes("native_daily_picks")) return "NATIVE_DAILY_PICKS";
	if (joined.includes("native_alpha_baskets") || joined.includes("native_factor_screener")) {
		return "NATIVE_FACTOR_BASKET";
	}
	if (joined.includes("native_algo_signals")) return "NATIVE_ALGO_SIGNALS";
	if (joined.includes("multi_leg_option_spread") || joined.includes("atomic_option_spread_exit")) {
		return "MULTI_LEG_OPTION_SPREAD";
	}
	if (
		joined.includes("dynamic_safe_haven_etf_rotation") ||
		joined.includes("dynamic_defensive_barbell_rotation") ||
		joined.includes("dynamic_offensive_etf_rotation") ||
		joined.includes("india_alloc_mode:")
	) {
		return "DYNAMIC_MULTI_ASSET_ETF";
	}
	if (
		joined.includes("session_momentum_rank") ||
		joined.includes("strategy_differentiated_fallback")
	) {
		return "STRATEGY_FALLBACK";
	}
	return "OTHER";
}

/**
 * Classifies a closed trade's exit trigger from its `signalRationale` and `factorsConsidered`.
 *
 * Purpose   : Identify whether losses stem from tight stop-outs, expiry guards, or time decay.
 * Inputs    : rationale string and optional factors array
 * Outputs   : Canonical PropExitReasonBucket
 * Edge cases: Defaults to "OTHER_EXIT" for unrecognized exit text.
 */
export function classifyPropExitReason(
	rationale: string,
	factors?: ReadonlyArray<string> | null,
): PropExitReasonBucket {
	const r = (rationale || "").toLowerCase();
	const f = Array.isArray(factors) ? factors.join("|").toLowerCase() : "";
	if (r.includes("14:45 ist") || f.includes("expiry_day_1445_stt_guard")) {
		return "EXPIRY_1445_STT_GUARD";
	}
	if (r.includes("55% credit harvester") || r.includes("debit spread profit target") || f.includes("profit_harvest_55pct")) {
		return "SPREAD_PROFIT_HARVEST";
	}
	if (r.includes("credit spread stop-loss") || r.includes("debit spread 50% risk cap") || f.includes("spread_stop_loss")) {
		return "SPREAD_STOP_LOSS";
	}
	if (r.includes("dynamic regime-shift rotation")) return "REGIME_ROTATION_EXIT";
	if (r.includes("kill-switch")) return "PROFIT_TARGET_KILL";
	if (r.includes("target achieved")) return "TARGET_HIT";
	if (r.includes("stop-loss triggered")) return "STOP_LOSS";
	if (r.includes("time-stop")) return "TIME_STOP";
	return "OTHER_EXIT";
}

/**
 * Extracts the intraday market regime tag (`intraday_regime:<REGIME>`) from a trade's factors.
 *
 * Purpose   : Group trade performance by intraday volatility regime.
 * Inputs    : factors array
 * Outputs   : Regime name or "UNCLASSIFIED"
 * Edge cases: Handles legacy trades recorded prior to regime tagging.
 */
export function extractTradeRegimeTag(factors: ReadonlyArray<string> | null | undefined): string {
	if (!Array.isArray(factors)) return "UNCLASSIFIED";
	for (const item of factors) {
		if (typeof item === "string" && item.startsWith("intraday_regime:")) {
			return item.slice("intraday_regime:".length).trim() || "UNCLASSIFIED";
		}
	}
	return "UNCLASSIFIED";
}

const OPTION_CONTRACT_SYMBOL_RE = /\d{4,}\d+(CE|PE)$/i;
const MULTI_LEG_EXIT_FACTORS = new Set<string>([
	"atomic_option_spread_exit",
	"iron_condor_wing_roll",
	"expiry_spread_unwind",
]);

/**
 * Extracts explicit `basket_group:<id>` factor tag from a trade when present.
 *
 * Purpose   : Correlate simultaneous multi-leg option unwind legs into one logical spread outcome.
 * Inputs    : factors array.
 * Outputs   : Basket group id or null.
 * Edge cases: Returns null when factors are missing or lack a basket tag.
 */
function extractBasketGroupTag(factors: ReadonlyArray<string> | null | undefined): string | null {
	if (!Array.isArray(factors)) return null;
	for (const f of factors) {
		if (typeof f === "string" && f.startsWith("basket_group:")) {
			const id = f.slice("basket_group:".length).trim();
			if (id.length > 0) return id;
		}
	}
	return null;
}

/**
 * Collapses simultaneous multi-leg option spread exits into single basket trade records
 * so win rate, profit factor, and expectancy reflect net spread P&L instead of double-counting
 * winning hedge legs and losing short legs separately.
 *
 * Purpose   : Fix attribution distortion (e.g. +₹7,587 / -₹3,498 unwind => 1 win +₹4,089).
 * Inputs    : chronologically sorted trades, optional grouping windowMs (default 120_000 ms).
 * Outputs   : Array of trades with multi-leg closed option exits merged into single basket entries.
 * Edge cases: Open entry trades (`netPnl == null`) and single-leg equity exits pass through untouched.
 */
export function collapseMultiLegSpreadExitsForLearning<
	T extends Pick<
		PropPaperTrade,
		| "engineId"
		| "symbol"
		| "action"
		| "totalCharges"
		| "netPnl"
		| "signalRationale"
		| "factorsConsidered"
		| "executedAt"
	>,
>(trades: ReadonlyArray<T>, windowMs = 120_000): T[] {
	const result: T[] = [];
	const basketIndicesByTag = new Map<string, number>();
	const lastSpreadExitByEngine = new Map<string, { idx: number; tsMs: number }>();

	for (const t of trades) {
		const isClosed =
			t.netPnl !== null && t.netPnl !== undefined && Number.isFinite(Number(t.netPnl));
		if (!isClosed) {
			result.push(t);
			continue;
		}

		const factors = Array.isArray(t.factorsConsidered)
			? (t.factorsConsidered as ReadonlyArray<string>)
			: [];
		const explicitTag = extractBasketGroupTag(factors);
		const isOptionContract = OPTION_CONTRACT_SYMBOL_RE.test(String(t.symbol || "").trim());
		const hasMultiLegFactor = factors.some((f) => MULTI_LEG_EXIT_FACTORS.has(f));
		const isMultiLegCandidate =
			Boolean(explicitTag) ||
			hasMultiLegFactor ||
			(isOptionContract && t.engineId === "long-short-derivatives");

		if (!isMultiLegCandidate) {
			result.push(t);
			continue;
		}

		const tsMs = new Date(t.executedAt).getTime();

		if (explicitTag) {
			const basketKey = `${t.engineId}:${explicitTag}`;
			const existingIdx = basketIndicesByTag.get(basketKey);
			if (existingIdx !== undefined) {
				const prev = result[existingIdx];
				const mergedPnl = (Number(prev.netPnl) || 0) + (Number(t.netPnl) || 0);
				const mergedCharges = (Number(prev.totalCharges) || 0) + (Number(t.totalCharges) || 0);
				result[existingIdx] = {
					...prev,
					netPnl: mergedPnl.toFixed(2),
					totalCharges: mergedCharges.toFixed(2),
				};
				continue;
			}
			const newIdx = result.length;
			basketIndicesByTag.set(basketKey, newIdx);
			result.push({ ...t });
			continue;
		}

		const prevSpread = lastSpreadExitByEngine.get(t.engineId);
		if (
			prevSpread &&
			Number.isFinite(tsMs) &&
			Number.isFinite(prevSpread.tsMs) &&
			Math.abs(tsMs - prevSpread.tsMs) <= windowMs
		) {
			const prev = result[prevSpread.idx];
			const mergedPnl = (Number(prev.netPnl) || 0) + (Number(t.netPnl) || 0);
			const mergedCharges = (Number(prev.totalCharges) || 0) + (Number(t.totalCharges) || 0);
			result[prevSpread.idx] = {
				...prev,
				netPnl: mergedPnl.toFixed(2),
				totalCharges: mergedCharges.toFixed(2),
			};
			lastSpreadExitByEngine.set(t.engineId, { idx: prevSpread.idx, tsMs });
		} else {
			const newIdx = result.length;
			lastSpreadExitByEngine.set(t.engineId, { idx: newIdx, tsMs });
			result.push({ ...t });
		}
	}

	return result;
}

/**
 * Pure deterministic closed-loop learning evaluator over historical `prop_paper_trades`.
 *
 * Purpose   : Compute per-engine bounded sizing & ATR stop multipliers plus multi-dimensional
 *             P&L attribution (signal source, regime, exit trigger).
 * Inputs    : trades (PropPaperTrade[]), engineIds (string[]), windowDays (number)
 * Outputs   : PropDeskClosedLoopLearningReport
 * Edge cases: Engines with < 4 closed trades remain in `baseline_incubating` (1.00x sizing, 1.80x ATR).
 */
export function computePropClosedLoopLearning(params: {
	trades: ReadonlyArray<
		Pick<
			PropPaperTrade,
			| "engineId"
			| "symbol"
			| "action"
			| "totalCharges"
			| "netPnl"
			| "signalRationale"
			| "factorsConsidered"
			| "executedAt"
		>
	>;
	engineIds: ReadonlyArray<string>;
	maxDrawdownByEngine?: Readonly<Record<string, number>>;
	avgSlippageBySegment?: Readonly<Record<string, number>>;
	windowDays?: number;
}): PropDeskClosedLoopLearningReport {
	const windowDays = params.windowDays ?? 60;
	const r2 = (n: number) => Math.round(n * 100) / 100;
	const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

	// FIFO entry metadata queue `(engineId:symbol)` -> [{ source, regime }] so scaled/multi-leg exits inherit matching lot attribution
	const sortedChronological = [...params.trades].sort(
		(a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime(),
	);
	const normalizedTrades = collapseMultiLegSpreadExitsForLearning(sortedChronological);

	const entryMetaQueue = new Map<string, Array<{ source: PropSignalSourceBucket; regime: string }>>();
	const lastEntryMeta = new Map<string, { source: PropSignalSourceBucket; regime: string }>();
	const sourceAgg = new Map<string, { trades: number; closed: number; wins: number; pnl: number; charges: number }>();
	const regimeAgg = new Map<string, { trades: number; closed: number; wins: number; pnl: number; charges: number }>();
	const exitAgg = new Map<string, { trades: number; closed: number; wins: number; pnl: number; charges: number }>();

	const bump = (
		map: Map<string, { trades: number; closed: number; wins: number; pnl: number; charges: number }>,
		key: string,
		isClosed: boolean,
		pnl: number,
		charges: number,
	) => {
		const cur = map.get(key) ?? { trades: 0, closed: 0, wins: 0, pnl: 0, charges: 0 };
		cur.trades += 1;
		cur.charges += charges;
		if (isClosed) {
			cur.closed += 1;
			cur.pnl += pnl;
			if (pnl > 0) cur.wins += 1;
		}
		map.set(key, cur);
	};

	const engineClosed = new Map<
		string,
		{
			closed: number;
			wins: number;
			grossProfit: number;
			grossLoss: number;
			netPnl: number;
			charges: number;
			stopOuts: number;
		}
	>();

	let closedTradesAnalyzed = 0;

	for (const t of normalizedTrades) {
		const charges = Number(t.totalCharges) || 0;
		const isClosed = t.netPnl !== null && t.netPnl !== undefined && Number.isFinite(Number(t.netPnl));
		const pnl = isClosed ? Number(t.netPnl) : 0;
		const key = `${t.engineId}:${t.symbol}`;

		if (!isClosed) {
			const src = classifyPropSignalSource(t.factorsConsidered);
			const reg = extractTradeRegimeTag(t.factorsConsidered);
			const meta = { source: src, regime: reg };
			const q = entryMetaQueue.get(key) ?? [];
			q.push(meta);
			entryMetaQueue.set(key, q);
			lastEntryMeta.set(key, meta);
			bump(sourceAgg, src, false, 0, charges);
			bump(regimeAgg, reg, false, 0, charges);
		} else {
			closedTradesAnalyzed++;
			const q = entryMetaQueue.get(key);
			const inherited = q && q.length > 0 ? q.shift() : lastEntryMeta.get(key);
			const directSrc = classifyPropSignalSource(t.factorsConsidered);
			const effectiveSrc =
				directSrc !== "OTHER" ? directSrc : (inherited?.source ?? "OTHER");
			const directReg = extractTradeRegimeTag(t.factorsConsidered);
			const effectiveReg =
				directReg !== "UNCLASSIFIED" ? directReg : (inherited?.regime ?? "UNCLASSIFIED");
			const exitReason = classifyPropExitReason(t.signalRationale, t.factorsConsidered);

			bump(sourceAgg, effectiveSrc, true, pnl, charges);
			bump(regimeAgg, effectiveReg, true, pnl, charges);
			bump(exitAgg, exitReason, true, pnl, charges);

			const eng = engineClosed.get(t.engineId) ?? {
				closed: 0,
				wins: 0,
				grossProfit: 0,
				grossLoss: 0,
				netPnl: 0,
				charges: 0,
				stopOuts: 0,
			};
			eng.closed += 1;
			eng.netPnl += pnl;
			eng.charges += charges;
			if (pnl > 0) {
				eng.wins += 1;
				eng.grossProfit += pnl;
			} else {
				eng.grossLoss += Math.abs(pnl);
			}
			if (exitReason === "STOP_LOSS" || exitReason === "SPREAD_STOP_LOSS") {
				eng.stopOuts += 1;
			}
			engineClosed.set(t.engineId, eng);
		}

		// Accumulate entry charges on engine too
		if (!isClosed) {
			const eng = engineClosed.get(t.engineId) ?? {
				closed: 0,
				wins: 0,
				grossProfit: 0,
				grossLoss: 0,
				netPnl: 0,
				charges: 0,
				stopOuts: 0,
			};
			eng.charges += charges;
			engineClosed.set(t.engineId, eng);
		}
	}

	const allEngineIds = Array.from(
		new Set([...params.engineIds, ...Array.from(engineClosed.keys())]),
	);

	const byEngine: Record<string, EngineAdaptiveCalibration> = {};
	for (const engineId of allEngineIds) {
		const stats = engineClosed.get(engineId) ?? {
			closed: 0,
			wins: 0,
			grossProfit: 0,
			grossLoss: 0,
			netPnl: 0,
			charges: 0,
			stopOuts: 0,
		};
		const winRatePct = stats.closed > 0 ? r2((stats.wins / stats.closed) * 100) : 0;
		const profitFactor =
			stats.grossLoss > 0
				? r2(stats.grossProfit / stats.grossLoss)
				: stats.grossProfit > 0
					? 2.5
					: 0;
		const stopOutRatePct = stats.closed > 0 ? r2((stats.stopOuts / stats.closed) * 100) : 0;
		const expectancyPerTradeInr = stats.closed > 0 ? r2(stats.netPnl / stats.closed) : 0;
		const frictionToGrossProfitPct =
			stats.grossProfit > 0 ? r2((stats.charges / stats.grossProfit) * 100) : 0;
		const maxDd = Math.abs(params.maxDrawdownByEngine?.[engineId] ?? 0);

		let sizingMult = 1.0;
		let atrMult = 1.8;
		let posture: EngineAdaptiveCalibration["posture"] = "baseline_incubating";
		let rationale = `Incubating sample (${stats.closed} closed trades < 4 minimum) — holding 1.00x baseline sizing & 1.80x ATR stops.`;

		if (stats.closed >= 4) {
			if (stopOutRatePct >= 60 && winRatePct < 45) {
				// High whipsaw stop-out regime: widen ATR stop breathing room (1.8x -> 2.15x) AND trim size (0.72x) to keep INR risk per trade constant
				sizingMult = 0.72;
				atrMult = 2.15;
				posture = "whipsaw_wider_stops";
				rationale = `High stop-out whipsaw rate (${stopOutRatePct}% of ${stats.closed} exits): widened ATR stop to 2.15x & scaled size to 0.72x to preserve rupee risk.`;
			} else if (profitFactor < 0.9 || winRatePct < 42 || maxDd > 10) {
				sizingMult = maxDd > 12 ? 0.55 : 0.68;
				atrMult = 1.9;
				posture = "defensive_dampening";
				rationale = `Underperforming streak (PF ${profitFactor.toFixed(2)}, WR ${winRatePct.toFixed(1)}%, DD ${maxDd.toFixed(1)}%): dampened sizing to ${sizingMult.toFixed(2)}x.`;
			} else if (stats.closed >= 8 && profitFactor >= 1.45 && winRatePct >= 55 && maxDd <= 8) {
				sizingMult = 1.1;
				atrMult = 1.8;
				posture = "high_conviction_boost";
				rationale = `Validated positive expectancy (PF ${profitFactor.toFixed(2)}, WR ${winRatePct.toFixed(1)}% across ${stats.closed} trades): boosted sizing to 1.10x (within 25% SOP leg cap).`;
			} else if (stats.closed >= 6 && frictionToGrossProfitPct > 35) {
				sizingMult = 0.88;
				atrMult = 2.05;
				posture = "friction_wider_stops";
				rationale = `High statutory/slippage friction drag (${frictionToGrossProfitPct.toFixed(1)}% of gross profit across ${stats.closed} exits): widened ATR stop to 2.05x & scaled size to 0.88x to cut turnover.`;
			} else {
				sizingMult = 1.0;
				atrMult = 1.8;
				posture = "steady_optimal";
				rationale = `Balanced execution telemetry (PF ${profitFactor.toFixed(2)}, WR ${winRatePct.toFixed(1)}%): maintaining 1.00x sizing & 1.80x ATR stops.`;
			}
		}

		byEngine[engineId] = {
			engineId,
			closedTrades: stats.closed,
			winRatePct,
			profitFactor,
			netPnlInr: r2(stats.netPnl),
			totalChargesInr: r2(stats.charges),
			frictionToGrossProfitPct,
			stopOutRatePct,
			expectancyPerTradeInr,
			adaptiveSizingMultiplier: clamp(r2(sizingMult), 0.55, 1.15),
			adaptiveAtrStopMultiplier: clamp(r2(atrMult), 1.6, 2.3),
			sampleConfidence: r2(stats.closed / (stats.closed + 6)),
			posture,
			rationale,
		};
	}

	const formatBuckets = (
		map: Map<string, { trades: number; closed: number; wins: number; pnl: number; charges: number }>,
	): AttributionBucketSummary[] =>
		Array.from(map.entries())
			.map(([bucket, v]) => ({
				bucket,
				tradeCount: v.trades,
				closedCount: v.closed,
				winRatePct: v.closed > 0 ? r2((v.wins / v.closed) * 100) : 0,
				netPnlInr: r2(v.pnl),
				totalChargesInr: r2(v.charges),
				avgNetPnlInr: v.closed > 0 ? r2(v.pnl / v.closed) : 0,
			}))
			.sort((a, b) => b.netPnlInr - a.netPnlInr);

	const bySignalSource = formatBuckets(sourceAgg);
	const byRegime = formatBuckets(regimeAgg);
	const byExitReason = formatBuckets(exitAgg);

	const signalSourceMultipliers: Record<PropSignalSourceBucket, number> = {
		NATIVE_DAILY_PICKS: 1.0,
		NATIVE_FACTOR_BASKET: 1.0,
		NATIVE_ALGO_SIGNALS: 1.0,
		MULTI_LEG_OPTION_SPREAD: 1.0,
		DYNAMIC_MULTI_ASSET_ETF: 1.0,
		STRATEGY_FALLBACK: 1.0,
		OTHER: 1.0,
	};
	for (const s of bySignalSource) {
		const bucket = s.bucket as PropSignalSourceBucket;
		if (!(bucket in signalSourceMultipliers)) continue;
		if (s.closedCount >= 4 && s.winRatePct < 45 && s.netPnlInr < 0) {
			signalSourceMultipliers[bucket] = bucket === "STRATEGY_FALLBACK" ? 0.55 : 0.65;
		} else if (s.closedCount >= 8 && s.winRatePct >= 58 && s.netPnlInr > 0) {
			signalSourceMultipliers[bucket] = 1.08;
		}
	}

	const regimeMultipliers: Record<string, number> = {};
	for (const r of byRegime) {
		if (r.bucket === "UNCLASSIFIED") continue;
		if (r.closedCount >= 4 && r.winRatePct < 42 && r.netPnlInr < 0) {
			regimeMultipliers[r.bucket] = 0.7;
		} else if (r.closedCount >= 8 && r.winRatePct >= 58 && r.netPnlInr > 0) {
			regimeMultipliers[r.bucket] = 1.05;
		} else {
			regimeMultipliers[r.bucket] = 1.0;
		}
	}

	const defaultSlippageBySegment: Record<string, number> = {
		NSE_EQ: 20,
		NSE_FO: 20,
		US_EQ: 10,
	};
	const effectiveSlippageBpsBySegment: Record<string, number> = { ...defaultSlippageBySegment };
	if (params.avgSlippageBySegment) {
		for (const [seg, rawBps] of Object.entries(params.avgSlippageBySegment)) {
			if (typeof rawBps === "number" && Number.isFinite(rawBps) && rawBps > 0) {
				effectiveSlippageBpsBySegment[seg] = clamp(r2(rawBps), 5, 50);
			}
		}
	}

	return {
		engine_version: PROP_OUTCOME_LEARNER_VERSION,
		calculation_timestamp: new Date().toISOString(),
		windowDays,
		inputs_used: {
			totalTradesScanned: params.trades.length,
			closedTradesAnalyzed,
			enginesEvaluated: allEngineIds.length,
		},
		formula_applied:
			"Bounded Closed-Loop Prop Attribution: SizingMult ∈ [0.55, 1.15], AtrStopMult ∈ [1.60, 2.30], SourceMult ∈ [0.50, 1.10], RegimeMult ∈ [0.55, 1.10], SlippageBps ∈ [5, 50] calibrated from FIFO rolling outcomes",
		intermediate_steps: {
			minClosedTradesForDampening: 4,
			minClosedTradesForBoost: 8,
			sizingBounds: [0.55, 1.15],
			atrMultiplierBounds: [1.6, 2.3],
		},
		byEngine,
		bySignalSource,
		byRegime,
		byExitReason,
		signalSourceMultipliers,
		regimeMultipliers,
		effectiveSlippageBpsBySegment,
	};
}

/**
 * Purpose   : Resolve combined bounded entry modifiers (engine sizing, signal source, intraday regime,
 *             ATR stop multiplier, and rolling TCA slippage bps) from a learning report.
 * Inputs    : report (nullable PropDeskClosedLoopLearningReport), params ({ engineId, signalSource?, regime?, segment? })
 * Outputs   : PropEffectiveEntryModifiers with combinedMultiplier strictly clamped to [0.40, 1.15].
 * Edge cases: Returns neutral defaults (1.0x multipliers, 1.80x ATR, 20 bps IN / 10 bps US) on cold start.
 */
export function getEffectivePropEntryModifiers(
	report: PropDeskClosedLoopLearningReport | null | undefined,
	params: {
		engineId: string;
		signalSource?: PropSignalSourceBucket;
		regime?: string;
		segment?: string;
	},
): PropEffectiveEntryModifiers {
	const r2 = (n: number) => Math.round(n * 100) / 100;
	const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
	const seg = params.segment ?? "NSE_EQ";
	const defaultSlippage = seg === "US_EQ" ? 10 : 20;

	const eng = report?.byEngine?.[params.engineId];
	const sizingMultiplier = eng?.adaptiveSizingMultiplier ?? 1.0;
	const atrStopMultiplier = eng?.adaptiveAtrStopMultiplier ?? 1.8;
	const posture = eng?.posture ?? "baseline_incubating";

	const rawSrcMult =
		params.signalSource && report?.signalSourceMultipliers
			? report.signalSourceMultipliers[params.signalSource]
			: 1.0;
	const signalSourceMultiplier = clamp(
		typeof rawSrcMult === "number" && Number.isFinite(rawSrcMult) ? rawSrcMult : 1.0,
		0.5,
		1.1,
	);

	const rawRegMult =
		params.regime && report?.regimeMultipliers
			? report.regimeMultipliers[params.regime]
			: 1.0;
	const regimeMultiplier = clamp(
		typeof rawRegMult === "number" && Number.isFinite(rawRegMult) ? rawRegMult : 1.0,
		0.55,
		1.1,
	);

	const rawSlip = report?.effectiveSlippageBpsBySegment?.[seg];
	const effectiveSlippageBps = clamp(
		typeof rawSlip === "number" && Number.isFinite(rawSlip) && rawSlip > 0 ? rawSlip : defaultSlippage,
		5,
		50,
	);

	return {
		sizingMultiplier,
		signalSourceMultiplier,
		regimeMultiplier,
		combinedMultiplier: clamp(r2(sizingMultiplier * signalSourceMultiplier * regimeMultiplier), 0.4, 1.15),
		atrStopMultiplier,
		effectiveSlippageBps,
		posture,
	};
}

class PropTradeOutcomeLearner {
	private cachedReport: PropDeskClosedLoopLearningReport | null = null;
	private lastHydratedAtMs = 0;

	/**
	 * Returns cached adaptive calibration for an engine (`1.00x` sizing, `1.80x` ATR fallback on cold start).
	 *
	 * Purpose   : Sub-millisecond lookup inside `runPaperEvaluationCycle`.
	 * Inputs    : engineId
	 * Outputs   : { sizingMultiplier, atrStopMultiplier, posture }
	 * Edge cases: Returns neutral defaults (1.0, 1.8) if engine has no history yet.
	 */
	getEngineCalibrationSync(engineId: string): {
		sizingMultiplier: number;
		atrStopMultiplier: number;
		posture: EngineAdaptiveCalibration["posture"];
	} {
		const cal = this.cachedReport?.byEngine[engineId];
		if (!cal) {
			return { sizingMultiplier: 1.0, atrStopMultiplier: 1.8, posture: "baseline_incubating" };
		}
		return {
			sizingMultiplier: cal.adaptiveSizingMultiplier,
			atrStopMultiplier: cal.adaptiveAtrStopMultiplier,
			posture: cal.posture,
		};
	}

	/**
	 * Purpose   : Synchronous lookup for combined bounded entry modifiers (engine + source + regime + TCA slippage).
	 * Inputs    : params - { engineId, signalSource?, regime?, segment? }
	 * Outputs   : PropEffectiveEntryModifiers
	 * Edge cases: Returns neutral defaults when report cache is cold.
	 */
	getEntryModifiersSync(params: {
		engineId: string;
		signalSource?: PropSignalSourceBucket;
		regime?: string;
		segment?: string;
	}): PropEffectiveEntryModifiers {
		return getEffectivePropEntryModifiers(this.cachedReport, params);
	}

	/**
	 * Hydrates the latest persisted learning report from `admin_settings` if cache is stale (>5 min).
	 */
	async ensureHydrated(): Promise<PropDeskClosedLoopLearningReport | null> {
		if (this.cachedReport && Date.now() - this.lastHydratedAtMs < 5 * 60_000) {
			return this.cachedReport;
		}
		try {
			const rows = await db
				.select()
				.from(adminSettings)
				.where(eq(adminSettings.key, PROP_LEARNING_STATE_KEY))
				.limit(1);
			if (rows.length > 0 && rows[0].value) {
				this.cachedReport = rows[0].value as PropDeskClosedLoopLearningReport;
				this.lastHydratedAtMs = Date.now();
				return this.cachedReport;
			}
		} catch {
			/* non-fatal — compute fresh on next cycle */
		}
		return this.cachedReport;
	}

	/**
	 * Runs a full closed-loop outcome evaluation across isolated `prop_paper_trades` & `prop_paper_accounts`,
	 * persists the resulting report to `admin_settings`, and publishes telemetry to `telemetryBus`.
	 *
	 * Purpose   : Continuous closed-loop learning for the PRO paper/live algo desk.
	 * Inputs    : windowDays (default 60)
	 * Outputs   : PropDeskClosedLoopLearningReport
	 * Edge cases: Gracefully handles zero trades on fresh deployments.
	 */
	async evaluateAndPersist(windowDays = 60): Promise<PropDeskClosedLoopLearningReport> {
		const t0 = Date.now();
		const cutoff = new Date(Date.now() - windowDays * 24 * 3600 * 1000);

		const [accounts, trades] = await Promise.all([
			db.select().from(propPaperAccounts),
			db
				.select()
				.from(propPaperTrades)
				.where(gte(propPaperTrades.executedAt, cutoff))
				.orderBy(desc(propPaperTrades.executedAt))
				.limit(2000),
		]);

		const engineIds = accounts.map((a) => a.engineId);
		const maxDrawdownByEngine: Record<string, number> = {};
		const slipBuckets: Record<string, { sum: number; count: number }> = {};
		for (const a of accounts) {
			maxDrawdownByEngine[a.engineId] = Math.abs(Number(a.maxDrawdownPct) || 0);
			const rawSlip = Number(a.avgSlippageBps);
			if (Number.isFinite(rawSlip) && rawSlip > 0) {
				const seg =
					a.engineId === "long-short-derivatives"
						? "NSE_FO"
						: a.engineId.startsWith("alpaca-")
							? "US_EQ"
							: "NSE_EQ";
				const b = slipBuckets[seg] ?? { sum: 0, count: 0 };
				b.sum += rawSlip;
				b.count += 1;
				slipBuckets[seg] = b;
			}
		}
		const avgSlippageBySegment: Record<string, number> = {};
		for (const [seg, b] of Object.entries(slipBuckets)) {
			if (b.count > 0) avgSlippageBySegment[seg] = b.sum / b.count;
		}

		const report = computePropClosedLoopLearning({
			trades,
			engineIds,
			maxDrawdownByEngine,
			avgSlippageBySegment,
			windowDays,
		});

		this.cachedReport = report;
		this.lastHydratedAtMs = Date.now();

		try {
			const existing = await db
				.select({ id: adminSettings.id })
				.from(adminSettings)
				.where(eq(adminSettings.key, PROP_LEARNING_STATE_KEY))
				.limit(1);
			if (existing.length > 0) {
				await db
					.update(adminSettings)
					.set({
						value: report as unknown as Record<string, unknown>,
						updatedAt: new Date(),
					})
					.where(eq(adminSettings.key, PROP_LEARNING_STATE_KEY));
			} else {
				await db.insert(adminSettings).values({
					key: PROP_LEARNING_STATE_KEY,
					value: report as unknown as Record<string, unknown>,
					description:
						"Closed-Loop Outcome Attribution & Bounded Adaptive Multipliers for FintekPro Prop Paper/Live Desk",
				});
			}
		} catch (err: unknown) {
			logger.warn("[PropTradeOutcomeLearner] Non-fatal persistence warning", {
				error: err instanceof Error ? err.message : String(err),
			});
		}

		const latencyMs = Date.now() - t0;
		telemetryBus.report({
			engineId: "prop-trade-outcome-learner",
			engineName: "Prop Desk Closed-Loop Outcome Learner",
			category: "AI Orchestration",
			reportedAt: report.calculation_timestamp,
			latencyMs,
			qualityScore: 96,
			itemsProcessed: report.inputs_used.totalTradesScanned,
			errorCount: 0,
			meta: {
				engineVersion: report.engine_version,
				closedTradesAnalyzed: report.inputs_used.closedTradesAnalyzed,
				enginesEvaluated: report.inputs_used.enginesEvaluated,
			},
		});

		logger.info("[PropTradeOutcomeLearner] Closed-loop prop outcome learning completed", {
			event: "PROP_CLOSED_LOOP_LEARNING_COMPLETED",
			user_id: "SYSTEM",
			latency_ms: latencyMs,
			status: "success",
			totalTradesScanned: report.inputs_used.totalTradesScanned,
			closedTradesAnalyzed: report.inputs_used.closedTradesAnalyzed,
		});

		return report;
	}
}

export const propTradeOutcomeLearner = new PropTradeOutcomeLearner();
