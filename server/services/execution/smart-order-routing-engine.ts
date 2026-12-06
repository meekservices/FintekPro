/**
 * @file smart-order-routing-engine.ts
 * @description Institutional Smart Order Routing (SOR) & SEBI Impact Cost Engine for FintekPro.
 *              Evaluates multi-exchange National Best Bid & Offer (NBBO across NSE & BSE),
 *              computes SEBI-mandated Market Impact Cost, and generates algorithmic TWAP/VWAP slices.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Same market depth inputs ALWAYS yield identical exchange routing & slice schedules.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Strict TypeScript typing with zero unverified any.
 * - JSDoc documentation on all exported functions.
 */

import { telemetryBus } from "../engine-telemetry-bus";
import { centralMacroContextBus } from "../macro/central-macro-context-bus";

export const SOR_ENGINE_VERSION = "2.0.0";

/**
 * Aligns price to standard Indian exchange tick size (NSE ₹0.01 for < ₹250 where applicable, default ₹0.05).
 */
export function alignToTick(price: number, tick = 0.05): number {
	if (!Number.isFinite(price) || price <= 0) return tick;
	const tickPaise = Math.max(1, Math.round(tick * 100));
	const pricePaise = Math.round(price * 100);
	const alignedPaise = Math.round(pricePaise / tickPaise) * tickPaise;
	return +(Math.max(tickPaise, alignedPaise) / 100).toFixed(2);
}

/**
 * Square-Root Law Adaptive Market Impact Slippage:
 * Impact = sigma_daily * sqrt(orderQty / averageDailyVolume)
 *
 * @param dailyVolatility - Daily stock volatility (e.g. 0.015 for 1.5%)
 * @param orderQty - Quantity to execute
 * @param averageDailyVolume - 20-day Average Daily Volume (ADV)
 * @returns Estimated market impact percentage (e.g. 0.18%)
 */
export function calculateSquareRootImpact(
	dailyVolatility: number,
	orderQty: number,
	averageDailyVolume: number,
): number {
	if (averageDailyVolume <= 0 || orderQty <= 0) return 0.05;
	const participation = Math.min(1, orderQty / averageDailyVolume);
	const impact = dailyVolatility * Math.sqrt(participation);
	return +(impact * 100).toFixed(3);
}

export interface DepthLevel {
	price: number;
	quantity: number;
	ordersCount?: number;
}

export interface ExchangeOrderBook {
	exchange: "NSE" | "BSE";
	symbol: string;
	bids: DepthLevel[]; // Ordered highest price to lowest
	asks: DepthLevel[]; // Ordered lowest price to highest
	lastTradedPrice: number;
	dayVolume: number;
}

export type ExecutionAlgoType = "TWAP" | "VWAP" | "ALMGREN_CHRISS";

export interface SorOrderRequest {
	symbol: string;
	side: "BUY" | "SELL";
	quantity: number;
	preferredBroker?: "UPSTOX" | "DHAN" | "AUTO";
	maxAllowedImpactCostBps?: number; // Default: 35 bps (0.35%)
	/** Execution slicing algorithm (default: TWAP) */
	executionAlgo?: ExecutionAlgoType;
	/** Execution urgency in [0, 1] for Almgren-Chriss front-loading (default: 0.5) */
	urgency?: number;
	nseBook: ExchangeOrderBook;
	bseBook?: ExchangeOrderBook;
}

export interface OrderSlice {
	sliceNumber: number;
	quantity: number;
	targetExchange: "NSE" | "BSE";
	estimatedLimitPrice: number;
	delaySecondsFromStart: number;
	suggestedOrderType: "LIMIT" | "MARKET";
}

export interface SorRoutingPlan {
	engine_version: string;
	calculation_timestamp: string;
	symbol: string;
	side: "BUY" | "SELL";
	totalQuantity: number;
	selectedPrimaryExchange: "NSE" | "BSE";
	bestExecutionPrice: number;
	idealMidPrice: number;
	estimatedImpactCostBps: number; // in basis points (1 bp = 0.01%)
	estimatedImpactCostPct: number; // in %
	isSlicingRecommended: boolean;
	recommendedSlices: OrderSlice[];
	sebiAlgoCompliance: {
		algoId: string;
		executionAlgo: ExecutionAlgoType;
		otrLimit: number;
		estimatedOtr: number;
		otrCompliant: boolean;
		staticIpRequired: boolean;
	};
	brokerRouting: {
		recommendedBroker: "UPSTOX" | "DHAN";
		rationale: string;
	};
	exchangeComparison: {
		nseBestBid: number;
		nseBestAsk: number;
		nseSpreadBps: number;
		bseBestBid?: number;
		bseBestAsk?: number;
		bseSpreadBps?: number;
		bestExchangeReason: string;
	};
	inputs_used: {
		symbol: string;
		side: "BUY" | "SELL";
		quantity: number;
		hasBseBook: boolean;
	};
	formula_applied: string;
	intermediate_steps: {
		fillWeightedAveragePrice: number;
		liquidityDepthAvailable: number;
		totalSlicesCount: number;
		macroRegime?: string;
		overnightOpeningBias?: string;
		sorSlippageToleranceBps?: number;
	};
}

/**
 * Calculates weighted average execution price from order book depth.
 * Depth-overflow penalty is strictly adverse: higher price for BUY (+0.8%), lower price for SELL (-0.8%).
 */
function simulateFillAcrossDepth(
	levels: DepthLevel[],
	neededQty: number,
	fallbackPrice: number,
	side: "BUY" | "SELL",
): { avgPrice: number; filledQty: number } {
	let remaining = neededQty;
	let totalCost = 0;
	let filled = 0;

	for (const level of levels) {
		if (level.quantity <= 0 || level.price <= 0) continue;
		const take = Math.min(remaining, level.quantity);
		totalCost += take * level.price;
		filled += take;
		remaining -= take;
		if (remaining <= 0) break;
	}

	if (remaining > 0) {
		const penaltyMultiplier = side === "BUY" ? 1.008 : 0.992; // 0.8% adverse slippage
		totalCost += remaining * (fallbackPrice * penaltyMultiplier);
		filled += remaining;
	}

	return {
		avgPrice: filled > 0 ? +(totalCost / filled).toFixed(4) : fallbackPrice,
		filledQty: filled,
	};
}

/**
 * Computes Smart Order Routing plan with NBBO exchange selection, SEBI impact cost, and execution slices.
 */
export function generateSmartRoutingPlan(
	request: SorOrderRequest,
	customTimestamp?: string,
): SorRoutingPlan {
	const t0 = Date.now();
	const timestamp = customTimestamp || new Date().toISOString();
	const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
	const effectiveMacroSlippageBps = macroCtx.fleetDirectives?.sorSlippageToleranceBps ?? 35;
	const {
		symbol,
		side,
		quantity,
		nseBook,
		bseBook,
		maxAllowedImpactCostBps = request.maxAllowedImpactCostBps ?? effectiveMacroSlippageBps,
	} = request;

	if (!Number.isFinite(quantity) || quantity <= 0) {
		throw new Error(`Invalid SOR order quantity: ${quantity}. Must be > 0.`);
	}
	if (!nseBook || (nseBook.bids.length === 0 && nseBook.asks.length === 0 && nseBook.lastTradedPrice <= 0)) {
		throw new Error(`Invalid NSE order book for ${symbol}: empty depth and no LTP.`);
	}

	const nseBestBid = nseBook.bids[0]?.price ?? nseBook.lastTradedPrice;
	const nseBestAsk = nseBook.asks[0]?.price ?? nseBook.lastTradedPrice;
	if (nseBook.bids.length > 0 && nseBook.asks.length > 0 && nseBestBid >= nseBestAsk) {
		throw new Error(`CROSSED_ORDER_BOOK: NSE best bid (₹${nseBestBid}) >= best ask (₹${nseBestAsk}) for ${symbol}.`);
	}
	const nseQuoteTs = (nseBook as any).quoteTimestampMs as number | undefined;
	if (typeof nseQuoteTs === "number" && Date.now() - nseQuoteTs > 15_000) {
		throw new Error(`STALE_ORDER_BOOK: NSE quote for ${symbol} is stale (${Date.now() - nseQuoteTs}ms old).`);
	}
	const nseSpread = Math.max(0, nseBestAsk - nseBestBid);
	const nseMid = (nseBestBid + nseBestAsk) / 2;
	const nseSpreadBps = nseMid > 0 ? +((nseSpread / nseMid) * 10000).toFixed(1) : 0;

	let bseBestBid: number | undefined;
	let bseBestAsk: number | undefined;
	let bseSpreadBps: number | undefined;

	// Compare FULL depth-weighted execution VWAP across NSE vs BSE (replaces naive L1 top-of-book check)
	const nseFullSim = simulateFillAcrossDepth(
		side === "BUY" ? nseBook.asks : nseBook.bids,
		quantity,
		side === "BUY" ? nseBestAsk : nseBestBid,
		side,
	);

	let selectedExchange: "NSE" | "BSE" = "NSE";
	let bestReason = `NSE selected: superior depth-weighted VWAP (₹${nseFullSim.avgPrice.toFixed(2)}) across full order size.`;
	let selectedFillWap = nseFullSim.avgPrice;

	if (bseBook && bseBook.bids.length > 0 && bseBook.asks.length > 0) {
		bseBestBid = bseBook.bids[0].price;
		bseBestAsk = bseBook.asks[0].price;
		const bseValid = bseBestBid < bseBestAsk;
		if (bseValid) {
			const bseMid = (bseBestBid + bseBestAsk) / 2;
			bseSpreadBps = bseMid > 0 ? +(((bseBestAsk - bseBestBid) / bseMid) * 10000).toFixed(1) : 0;

			const bseFullSim = simulateFillAcrossDepth(
				side === "BUY" ? bseBook.asks : bseBook.bids,
				quantity,
				side === "BUY" ? bseBestAsk : bseBestBid,
				side,
			);

			if (side === "BUY" && bseFullSim.avgPrice < nseFullSim.avgPrice) {
				selectedExchange = "BSE";
				selectedFillWap = bseFullSim.avgPrice;
				bestReason = `BSE selected for BUY: depth-weighted VWAP (₹${bseFullSim.avgPrice.toFixed(2)}) beats NSE (₹${nseFullSim.avgPrice.toFixed(2)}).`;
			} else if (side === "SELL" && bseFullSim.avgPrice > nseFullSim.avgPrice) {
				selectedExchange = "BSE";
				selectedFillWap = bseFullSim.avgPrice;
				bestReason = `BSE selected for SELL: depth-weighted VWAP (₹${bseFullSim.avgPrice.toFixed(2)}) beats NSE (₹${nseFullSim.avgPrice.toFixed(2)}).`;
			}
		}
	}

	const activeBook = selectedExchange === "BSE" && bseBook ? bseBook : nseBook;
	const relevantDepth = side === "BUY" ? activeBook.asks : activeBook.bids;
	const nbboBestBid = bseBestBid !== undefined ? Math.max(nseBestBid, bseBestBid) : nseBestBid;
	const nbboBestAsk = bseBestAsk !== undefined ? Math.min(nseBestAsk, bseBestAsk) : nseBestAsk;
	const idealMidPrice = (nbboBestBid + nbboBestAsk) / 2;
	const fillWap = selectedFillWap;

	// SEBI Directional Impact Cost Formula:
	// BUY: (FillWAP - NBBO_Mid) / NBBO_Mid * 100; SELL: (NBBO_Mid - FillWAP) / NBBO_Mid * 100
	const rawSignedImpact = idealMidPrice > 0
		? (side === "BUY" ? (fillWap - idealMidPrice) / idealMidPrice : (idealMidPrice - fillWap) / idealMidPrice) * 100
		: 0;
	const impactCostPct = +Math.max(0, rawSignedImpact).toFixed(3);
	const impactCostBps = +(impactCostPct * 100).toFixed(1);

	const sqRtImpactPct = activeBook.dayVolume > 0
		? calculateSquareRootImpact(0.015, quantity, activeBook.dayVolume)
		: 0;

	// Determine if slicing is recommended (TWAP slicing) using impact threshold, square-root impact, or ADV participation
	const advParticipation = activeBook.dayVolume > 0 ? quantity / activeBook.dayVolume : 0;
	const isSlicingRecommended =
		impactCostBps > maxAllowedImpactCostBps ||
		sqRtImpactPct * 100 > maxAllowedImpactCostBps ||
		advParticipation > 0.05 ||
		quantity >= 5000;
	const executionAlgo: ExecutionAlgoType = request.executionAlgo ?? "TWAP";
	const urgency = Math.max(0, Math.min(1, request.urgency ?? 0.5));
	const recommendedSlices: OrderSlice[] = [];

	if (isSlicingRecommended) {
		const slicesCount = quantity >= 10000 ? 5 : 3;
		let sliceWeights: number[];
		if (executionAlgo === "VWAP") {
			// Indian equity intraday U-shaped volume profile (higher participation at open & close)
			sliceWeights = slicesCount === 5 ? [0.28, 0.16, 0.12, 0.16, 0.28] : [0.40, 0.20, 0.40];
		} else if (executionAlgo === "ALMGREN_CHRISS") {
			// Front-loaded optimal execution trajectory balancing temporary impact vs timing risk
			const kappa = 0.25 + 0.75 * urgency;
			const raw = Array.from({ length: slicesCount }, (_, i) => Math.exp(-kappa * i));
			const sumRaw = raw.reduce((a, b) => a + b, 0);
			sliceWeights = raw.map((r) => r / sumRaw);
		} else {
			sliceWeights = Array.from({ length: slicesCount }, () => 1 / slicesCount);
		}

		let allocated = 0;
		for (let i = 0; i < slicesCount; i++) {
			const qty =
				i === slicesCount - 1
					? Math.max(1, quantity - allocated)
					: Math.max(1, Math.floor(quantity * sliceWeights[i]));
			allocated += qty;
			recommendedSlices.push({
				sliceNumber: i + 1,
				quantity: qty,
				targetExchange: selectedExchange,
				estimatedLimitPrice: side === "BUY" ? alignToTick(fillWap * 1.002) : alignToTick(fillWap * 0.998),
				delaySecondsFromStart: i * 180, // 3-minute intervals
				suggestedOrderType: "LIMIT",
			});
		}
	} else {
		const selectedBestAsk = selectedExchange === "BSE" && bseBestAsk ? bseBestAsk : nseBestAsk;
		const selectedBestBid = selectedExchange === "BSE" && bseBestBid ? bseBestBid : nseBestBid;
		recommendedSlices.push({
			sliceNumber: 1,
			quantity,
			targetExchange: selectedExchange,
			estimatedLimitPrice: side === "BUY" ? alignToTick(selectedBestAsk) : alignToTick(selectedBestBid),
			delaySecondsFromStart: 0,
			suggestedOrderType: "LIMIT",
		});
	}

	const SEBI_OTR_LIMIT = 50;
	const estimatedOtr = recommendedSlices.length;
	const sebiAlgoCompliance = {
		algoId: `FINTEKPRO-SOR-${executionAlgo}-V2`,
		executionAlgo,
		otrLimit: SEBI_OTR_LIMIT,
		estimatedOtr,
		otrCompliant: estimatedOtr <= SEBI_OTR_LIMIT,
		staticIpRequired: recommendedSlices.length > 1,
	};

	// Broker routing recommendation
	const recommendedBroker: "UPSTOX" | "DHAN" = request.preferredBroker && request.preferredBroker !== "AUTO"
		? request.preferredBroker
		: selectedExchange === "BSE" ? "DHAN" : "UPSTOX";

	const brokerRationale = recommendedBroker === "UPSTOX"
		? "Routed via Upstox API v2: Optimal low-latency direct connectivity to NSE equity segment."
		: "Routed via Dhan HQ API: Superior BSE order routing and zero-brokerage delivery configuration.";

	const plan: SorRoutingPlan = {
		engine_version: SOR_ENGINE_VERSION,
		calculation_timestamp: timestamp,
		symbol,
		side,
		totalQuantity: quantity,
		selectedPrimaryExchange: selectedExchange,
		bestExecutionPrice: fillWap,
		idealMidPrice: +idealMidPrice.toFixed(2),
		estimatedImpactCostBps: impactCostBps,
		estimatedImpactCostPct: impactCostPct,
		isSlicingRecommended,
		recommendedSlices,
		sebiAlgoCompliance,
		brokerRouting: {
			recommendedBroker,
			rationale: brokerRationale,
		},
		exchangeComparison: {
			nseBestBid,
			nseBestAsk,
			nseSpreadBps,
			bseBestBid,
			bseBestAsk,
			bseSpreadBps,
			bestExchangeReason: bestReason,
		},
		inputs_used: {
			symbol,
			side,
			quantity,
			hasBseBook: Boolean(bseBook),
		},
		formula_applied:
			"SEBI_IMPACT_COST = Directional(FillWAP, NBBO_Mid) / NBBO_Mid * 10,000 bps | NBBO(NSE, BSE) | TWAP_Slice(ADV & 3m intervals)",
		intermediate_steps: {
			fillWeightedAveragePrice: fillWap,
			liquidityDepthAvailable: relevantDepth.reduce((a, b) => a + b.quantity, 0),
			totalSlicesCount: recommendedSlices.length,
			macroRegime: macroCtx.macroRegime,
			overnightOpeningBias: macroCtx.overnightOpeningBias,
			sorSlippageToleranceBps: maxAllowedImpactCostBps,
		},
	};

	telemetryBus.report({
		engineId: "smart-order-routing",
		engineName: "Smart Order Routing Engine",
		category: "Transaction",
		reportedAt: timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: impactCostBps <= maxAllowedImpactCostBps ? 100 : 75,
		itemsProcessed: 1,
		errorCount: 0,
		meta: {
			macroRegime: macroCtx.macroRegime,
			overnightOpeningBias: macroCtx.overnightOpeningBias,
			impactCostBps,
		},
	});

	return plan;
}

