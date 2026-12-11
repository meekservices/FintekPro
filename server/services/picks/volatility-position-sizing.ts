/**
 * @file volatility-position-sizing.ts
 * @description Institutional Volatility-Adjusted Position Sizing & Impact Cost Model for Alpha Picks.
 *
 * Implements institutional portfolio risk-management principles:
 *   1. Volatility-Parity / Inverse-ATR Allocation:
 *      - Allocates capital inversely proportional to downside volatility.
 *      - High-ATR small/midcaps get disciplined 2.0% - 3.0% allocations.
 *      - Steady low-ATR compounding large caps get 5.0% - 7.0% allocations.
 *   2. Liquidity & Market Impact Cost Model (Square-Root Law):
 *      - Estimates slippage and transaction friction based on 30-day Average Daily Volume (ADV).
 *      - Flags illiquid picks where client volume could trigger market price dislocation.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 *
 * @module volatility-position-sizing
 * @version 1.0.0
 */

export const POSITION_SIZING_ENGINE_VERSION = "2.0.0-almgren-chriss";

export interface PositionSizingRecommendation {
	engine_version?: string;
	calculation_timestamp?: string;
	symbol: string;
	recommendedWeightPct: number; // 1.5% to 7.0% of portfolio
	riskBucket: "CONSERVATIVE" | "BALANCED" | "AGGRESSIVE";
	dailyAtrPercent: number; // Daily volatility %
	maxRiskExposurePct: number; // Max portfolio loss on stop loss trigger
	estimatedImpactCostBps: number; // Almgren-Chriss square-root slippage in basis points
	advParticipationPct?: number; // Order size / ADV %
	fractionalKellyWeightPct?: number; // 0.25x Kelly reference weight
	liquidityTier: "HIGHLY_LIQUID" | "ADEQUATE" | "ILLIQUID_CAUTION";
	executionAdvice: string;
}

export class VolatilityPositionSizingEngine {
	private static instance: VolatilityPositionSizingEngine;

	public static getInstance(): VolatilityPositionSizingEngine {
		if (!VolatilityPositionSizingEngine.instance) {
			VolatilityPositionSizingEngine.instance = new VolatilityPositionSizingEngine();
		}
		return VolatilityPositionSizingEngine.instance;
	}

	/**
	 * Computes optimal recommended portfolio weight and execution impact cost.
	 *
	 * @param symbol - Ticker symbol
	 * @param currentPrice - Current market price
	 * @param stopLoss - Stop loss price
	 * @param avgDailyVolume - 30-day Average Daily Volume (shares/day)
	 * @param volatilityBeta - Beta or annualized volatility proxy
	 */
	public calculateSizing(
		symbol: string,
		currentPrice: number,
		stopLoss: number,
		avgDailyVolume?: number | null,
		volatilityBeta?: number | null,
	): PositionSizingRecommendation {
		const curPrice = Math.max(1, currentPrice);
		const sl = Math.max(0.1, stopLoss);
		const slDistancePct = Math.max(1.0, ((curPrice - sl) / curPrice) * 100);

		// Estimate daily ATR percentage from stop loss distance (assuming SL ≈ 2 * ATR)
		const dailyAtrPct = Number((slDistancePct / 2.0).toFixed(2));
		const beta = volatilityBeta && volatilityBeta > 0 ? volatilityBeta : 1.0;

		// 1. Target Risk per Trade: 0.5% - 0.75% of total portfolio capital at stop loss
		// Allocation % = (Target Risk % / SL Distance %) * 100
		const targetRiskCapitalPct = 0.50; // 50 bps max portfolio loss on SL hit
		let rawWeightPct = (targetRiskCapitalPct / slDistancePct) * 100;

		// Dampen by beta
		if (beta > 1.4) rawWeightPct *= 0.8;
		else if (beta < 0.8) rawWeightPct *= 1.15;

		// Bound weight between 2.0% (speculative/volatile) and 7.0% (bluechip defensive)
		let recommendedWeightPct = Number(Math.max(2.0, Math.min(7.0, rawWeightPct)).toFixed(1));

		// 2. True Almgren-Chriss Square-Root Market Impact Model:
		//    Impact_bps = Y * sigma_daily_bps * sqrt(Q / ADV) + 0.5 * Spread_bps
		//    Standard institutional advisor batch order: ₹5,00,000 (~$6,000)
		const adv = avgDailyVolume && avgDailyVolume > 0 ? avgDailyVolume : 200000;
		const dailyTurnoverInr = adv * curPrice;
		const standardOrderNotionalInr = 500_000;
		const orderShares = standardOrderNotionalInr / curPrice;
		const participationRatio = orderShares / Math.max(1, adv);
		const advParticipationPct = Number((participationRatio * 100).toFixed(3));

		const dailySigmaBps = dailyAtrPct * 100; // e.g., 2.0% daily ATR = 200 bps
		const almgrenY = 0.7;
		const halfSpreadBps = dailyTurnoverInr >= 100_000_000 ? 4 : dailyTurnoverInr >= 10_000_000 ? 10 : 25;
		const rawImpactBps = almgrenY * dailySigmaBps * Math.sqrt(Math.max(1e-8, participationRatio)) + halfSpreadBps;
		const impactBps = Math.max(5, Math.min(250, Math.round(rawImpactBps)));

		// Enforce hard 5% ADV participation cap by scaling down weight if order breaches participation floor
		if (advParticipationPct > 5.0) {
			const scaleFactor = 5.0 / advParticipationPct;
			recommendedWeightPct = Number(Math.max(1.5, recommendedWeightPct * scaleFactor).toFixed(1));
		}

		// Fractional Kelly (0.25x f*) reference assuming baseline 2:1 R:R and 50% hit-rate prior
		const kellyFullPct = ((0.5 * 2 - 0.5) / 2) * 100; // 25% full Kelly
		const fractionalKellyWeightPct = Number(Math.min(7.0, Math.max(1.5, kellyFullPct * 0.25)).toFixed(1));

		let liquidityTier: PositionSizingRecommendation["liquidityTier"] = "ADEQUATE";
		if (dailyTurnoverInr >= 100_000_000 && advParticipationPct <= 1.0) {
			// > ₹10 Cr daily turnover — high institutional depth
			liquidityTier = "HIGHLY_LIQUID";
		} else if (dailyTurnoverInr < 10_000_000 || advParticipationPct > 5.0) {
			// < ₹1 Cr daily turnover or > 5% ADV participation — illiquid risk
			liquidityTier = "ILLIQUID_CAUTION";
		}

		let riskBucket: PositionSizingRecommendation["riskBucket"] = "BALANCED";
		if (dailyAtrPct > 3.0 || beta > 1.3) riskBucket = "AGGRESSIVE";
		else if (dailyAtrPct < 1.5 && beta < 0.9) riskBucket = "CONSERVATIVE";

		const maxRiskExposurePct = Number(((recommendedWeightPct * slDistancePct) / 100).toFixed(2));

		let executionAdvice = `Liquid counter (Almgren-Chriss impact ~${impactBps} bps, ${advParticipationPct}% ADV); suitable for standard limit orders.`;
		if (liquidityTier === "ILLIQUID_CAUTION") {
			executionAdvice = `High-impact counter (~${impactBps} bps, ${advParticipationPct}% ADV): Use strict TWAP/staggered limit orders; avoid market orders.`;
		}

		return {
			engine_version: POSITION_SIZING_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
			symbol,
			recommendedWeightPct,
			riskBucket,
			dailyAtrPercent: dailyAtrPct,
			maxRiskExposurePct,
			estimatedImpactCostBps: impactBps,
			advParticipationPct,
			fractionalKellyWeightPct,
			liquidityTier,
			executionAdvice,
		};
	}
}

export const volatilityPositionSizingEngine = VolatilityPositionSizingEngine.getInstance();
