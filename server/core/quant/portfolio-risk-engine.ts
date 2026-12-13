/**
 * @file portfolio-risk-engine.ts
 * @description Real-Time Portfolio Greeks Aggregator, Fat-Finger Pre-Trade Validator,
 *              Concentration Limiter & Intraday Drawdown Circuit Breaker (Quadeye / IMC Standard).
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0 (deterministic risk math, structured error codes,
 *             fail-closed kill-switch recommendation on daily drawdown breach).
 */

export const PORTFOLIO_RISK_ENGINE_VERSION = "FP-PORTFOLIO-RISK-v1.0.0";

export interface PortfolioPositionRiskInput {
	symbol: string;
	underlying: string;
	quantity: number; // Signed (+long, -short)
	spotPrice: number;
	betaToNifty?: number; // Default 1.0
	delta?: number;       // Per-unit delta (1.0 for EQ/FUT, option delta for CE/PE)
	gamma?: number;       // Per-unit gamma
	theta?: number;       // Per-unit daily theta (INR/day)
	vega?: number;        // Per-unit vega (INR per +1% IV)
}

export interface PortfolioGreeksSummary {
	grossNotionalInr: number;
	betaWeightedDeltaNotionalInr: number;
	netGammaInrPer1PctMove: number;
	netDailyThetaInr: number;
	netVegaInrPer1PctIv: number;
	maxUnderlyingConcentrationPct: number;
	topUnderlying: string | null;
	positionCount: number;
}

export interface PreTradeRiskLimits {
	/** Maximum single-order notional value in INR (fat-finger cap, default ₹50 Lakh) */
	maxSingleOrderNotionalInr: number;
	/** Maximum allowed price deviation (%) from reference LTP (fat-finger price band, default 3%) */
	maxPriceDeviationPct: number;
	/** Maximum allowed daily MTM loss (% of trading capital) before tripping kill-switch (default 2.5%) */
	maxDailyDrawdownPct: number;
	/** Maximum net beta-weighted delta exposure (% of trading capital, default 150%) */
	maxBetaWeightedDeltaPct: number;
	/** Maximum portfolio vega exposure (% of trading capital per 1% IV move, default 1.5%) */
	maxPortfolioVegaPct: number;
	/** Maximum single-underlying gross notional concentration (%, default 35%) */
	maxUnderlyingConcentrationPct: number;
}

export const DEFAULT_INSTITUTIONAL_RISK_LIMITS: PreTradeRiskLimits = {
	maxSingleOrderNotionalInr: 5_000_000,
	maxPriceDeviationPct: 3.0,
	maxDailyDrawdownPct: 2.5,
	maxBetaWeightedDeltaPct: 150,
	maxPortfolioVegaPct: 1.5,
	maxUnderlyingConcentrationPct: 35,
};

export interface PreTradeRiskCheckInput {
	tradingCapitalInr: number;
	dailyMtmPnlInr: number;
	existingPositions: PortfolioPositionRiskInput[];
	proposedOrder: {
		symbol: string;
		underlying: string;
		side: "BUY" | "SELL";
		quantity: number;
		limitPrice: number;
		referenceLtp: number;
		betaToNifty?: number;
		delta?: number;
		gamma?: number;
		theta?: number;
		vega?: number;
	};
	limits?: Partial<PreTradeRiskLimits>;
	customTimestamp?: string;
}

export interface PreTradeRiskCheckResult {
	approved: boolean;
	tripKillSwitch: boolean;
	breachedLimits: string[];
	postTradeGreeks: PortfolioGreeksSummary;
	orderNotionalInr: number;
	priceDeviationPct: number;
	dailyDrawdownPct: number;
	engine_version: string;
	calculation_timestamp: string;
	formula_applied: string;
}

/**
 * Aggregates portfolio-level Greeks (Beta-Weighted Delta, Gamma, Daily Theta, Vega)
 * and underlying concentration across all active equity, futures, and options positions.
 *
 * @param positions - Signed portfolio positions with per-unit Greeks
 * @returns PortfolioGreeksSummary in INR terms.
 */
export function aggregatePortfolioGreeks(
	positions: PortfolioPositionRiskInput[],
): PortfolioGreeksSummary {
	let grossNotionalInr = 0;
	let betaWeightedDeltaNotionalInr = 0;
	let netGammaInrPer1PctMove = 0;
	let netDailyThetaInr = 0;
	let netVegaInrPer1PctIv = 0;

	const underlyingNotional = new Map<string, number>();

	for (const pos of positions) {
		const absNotional = Math.abs(pos.quantity) * Math.max(0, pos.spotPrice);
		const delta = pos.delta ?? 1.0;
		const beta = pos.betaToNifty ?? 1.0;
		const gamma = pos.gamma ?? 0;
		const theta = pos.theta ?? 0;
		const vega = pos.vega ?? 0;

		grossNotionalInr += absNotional;
		betaWeightedDeltaNotionalInr += pos.quantity * delta * pos.spotPrice * beta;
		// Gamma dollar impact for a 1% underlying move: 0.5 * Gamma * (0.01 * S)^2 * qty
		netGammaInrPer1PctMove += 0.5 * gamma * (0.01 * pos.spotPrice) ** 2 * pos.quantity;
		netDailyThetaInr += theta * pos.quantity;
		netVegaInrPer1PctIv += vega * pos.quantity;

		const key = pos.underlying.toUpperCase();
		underlyingNotional.set(key, (underlyingNotional.get(key) || 0) + absNotional);
	}

	let topUnderlying: string | null = null;
	let maxUnderlyingNotional = 0;
	for (const [u, val] of underlyingNotional.entries()) {
		if (val > maxUnderlyingNotional) {
			maxUnderlyingNotional = val;
			topUnderlying = u;
		}
	}

	const maxUnderlyingConcentrationPct =
		grossNotionalInr > 0 ? +((maxUnderlyingNotional / grossNotionalInr) * 100).toFixed(2) : 0;

	return {
		grossNotionalInr: Math.round(grossNotionalInr),
		betaWeightedDeltaNotionalInr: Math.round(betaWeightedDeltaNotionalInr),
		netGammaInrPer1PctMove: +netGammaInrPer1PctMove.toFixed(2),
		netDailyThetaInr: +netDailyThetaInr.toFixed(2),
		netVegaInrPer1PctIv: +netVegaInrPer1PctIv.toFixed(2),
		maxUnderlyingConcentrationPct,
		topUnderlying,
		positionCount: positions.length,
	};
}

/**
 * Executes institutional pre-trade risk validation combining fat-finger order checks,
 * intraday MTM drawdown circuit breaker, and post-trade portfolio Greek & concentration limits.
 *
 * @param input - Capital, daily MTM P&L, existing book, proposed order, and optional custom limits.
 * @returns PreTradeRiskCheckResult with approval status, breached limit codes, and kill-switch flag.
 */
export function evaluatePreTradePortfolioRisk(
	input: PreTradeRiskCheckInput,
): PreTradeRiskCheckResult {
	const limits: PreTradeRiskLimits = {
		...DEFAULT_INSTITUTIONAL_RISK_LIMITS,
		...(input.limits || {}),
	};
	const { tradingCapitalInr, dailyMtmPnlInr, existingPositions, proposedOrder, customTimestamp } = input;
	const safeCapital = Math.max(1, tradingCapitalInr);
	const breachedLimits: string[] = [];

	// 1. Fat-Finger Order Notional & Price-Band Guard (Fail-Closed on missing/invalid reference LTP)
	const orderNotionalInr = Math.round(Math.abs(proposedOrder.quantity) * Math.max(0, proposedOrder.limitPrice));
	let priceDeviationPct = 0;
	if (!Number.isFinite(proposedOrder.referenceLtp) || proposedOrder.referenceLtp <= 0 || !Number.isFinite(proposedOrder.limitPrice) || proposedOrder.limitPrice <= 0) {
		breachedLimits.push("FAT_FINGER_INVALID_REFERENCE_PRICE");
	} else {
		priceDeviationPct = +((Math.abs(proposedOrder.limitPrice - proposedOrder.referenceLtp) / proposedOrder.referenceLtp) * 100).toFixed(2);
	}

	if (orderNotionalInr > limits.maxSingleOrderNotionalInr) {
		breachedLimits.push("FAT_FINGER_MAX_NOTIONAL_BREACHED");
	}
	if (priceDeviationPct > limits.maxPriceDeviationPct) {
		breachedLimits.push("FAT_FINGER_PRICE_BAND_BREACHED");
	}

	// 2. Intraday MTM Drawdown Circuit Breaker
	const dailyDrawdownPct = dailyMtmPnlInr < 0 ? +((Math.abs(dailyMtmPnlInr) / safeCapital) * 100).toFixed(2) : 0;
	const tripKillSwitch = dailyDrawdownPct >= limits.maxDailyDrawdownPct;
	if (tripKillSwitch) {
		breachedLimits.push("DAILY_DRAWDOWN_CIRCUIT_BREAKER");
	}

	// 3. Simulate Post-Trade Book with Symbol Netting (closing/hedging SELL orders reduce exposure)
	const signedQty = proposedOrder.side === "BUY" ? Math.abs(proposedOrder.quantity) : -Math.abs(proposedOrder.quantity);
	const propSymUpper = proposedOrder.symbol.trim().toUpperCase();
	let matchedExisting = false;
	const simulatedBook: PortfolioPositionRiskInput[] = [];
	for (const pos of existingPositions) {
		if (!matchedExisting && pos.symbol.trim().toUpperCase() === propSymUpper) {
			matchedExisting = true;
			const netQty = pos.quantity + signedQty;
			if (Math.abs(netQty) > 1e-8) {
				simulatedBook.push({
					...pos,
					quantity: netQty,
					spotPrice: proposedOrder.referenceLtp > 0 ? proposedOrder.referenceLtp : pos.spotPrice,
				});
			}
		} else {
			simulatedBook.push(pos);
		}
	}
	if (!matchedExisting && Math.abs(signedQty) > 1e-8) {
		simulatedBook.push({
			symbol: proposedOrder.symbol,
			underlying: proposedOrder.underlying,
			quantity: signedQty,
			spotPrice: proposedOrder.referenceLtp > 0 ? proposedOrder.referenceLtp : proposedOrder.limitPrice,
			betaToNifty: proposedOrder.betaToNifty ?? 1.0,
			delta: proposedOrder.delta ?? 1.0,
			gamma: proposedOrder.gamma ?? 0,
			theta: proposedOrder.theta ?? 0,
			vega: proposedOrder.vega ?? 0,
		});
	}
	const postTradeGreeks = aggregatePortfolioGreeks(simulatedBook);

	const deltaPctOfCap = (Math.abs(postTradeGreeks.betaWeightedDeltaNotionalInr) / safeCapital) * 100;
	if (deltaPctOfCap > limits.maxBetaWeightedDeltaPct) {
		breachedLimits.push("PORTFOLIO_BETA_DELTA_LIMIT_BREACHED");
	}

	const vegaPctOfCap = (Math.abs(postTradeGreeks.netVegaInrPer1PctIv) / safeCapital) * 100;
	if (vegaPctOfCap > limits.maxPortfolioVegaPct) {
		breachedLimits.push("PORTFOLIO_VEGA_LIMIT_BREACHED");
	}

	// Enforce concentration only when book has >= 2 distinct positions to avoid blocking first single trade
	if (
		existingPositions.length > 0 &&
		postTradeGreeks.maxUnderlyingConcentrationPct > limits.maxUnderlyingConcentrationPct
	) {
		breachedLimits.push("PORTFOLIO_CONCENTRATION_LIMIT_BREACHED");
	}

	return {
		approved: breachedLimits.length === 0,
		tripKillSwitch,
		breachedLimits,
		postTradeGreeks,
		orderNotionalInr,
		priceDeviationPct,
		dailyDrawdownPct,
		engine_version: PORTFOLIO_RISK_ENGINE_VERSION,
		calculation_timestamp: customTimestamp || new Date().toISOString(),
		formula_applied:
			"BetaDelta = sum(qty*delta*S*beta); DrawdownPct = max(0,-MTM)/Capital*100; FatFinger = |Limit-LTP|/LTP",
	};
}
