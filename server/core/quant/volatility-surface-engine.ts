/**
 * @file volatility-surface-engine.ts
 * @description Institutional Volatility Surface, Skew & Term-Structure Analyzer (Da Vinci / IMC Standard).
 *              Extracts ATM IV, 25-Delta Risk Reversal (Skew), 25-Delta Butterfly (Wing Kurtosis),
 *              and M1/M2 Calendar Term-Structure slope from option chain quotes.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0 (pure deterministic math, zero external I/O).
 */

export const VOL_SURFACE_ENGINE_VERSION = "FP-VOL-SURFACE-v1.0.0";

export interface OptionSurfaceQuote {
	strikePrice: number;
	optionType: "CE" | "PE";
	impliedVolatility: number; // In % (e.g. 16.5)
	delta?: number;
}

export interface VolatilitySurfaceInput {
	symbol: string;
	spotPrice: number;
	dte: number;
	quotes: OptionSurfaceQuote[];
	/** Optional next-expiry (M2) ATM implied volatility (%) for calendar term-structure analysis */
	nextExpiryAtmIv?: number | null;
	customTimestamp?: string;
}

export type VolSurfaceRegime =
	| "CONTANGO_NORMAL"
	| "BACKWARDATION_STRESS"
	| "FLAT_TERM_STRUCTURE";

export type VolDeskRecommendation =
	| "SELL_RICH_PUT_SKEW"
	| "SELL_RICH_WINGS_CONDOR"
	| "BUY_CHEAP_VOL"
	| "AVOID_NEAR_TERM_BACKWARDATION"
	| "NEUTRAL";

export interface VolatilitySurfaceReport {
	symbol: string;
	spotPrice: number;
	dte: number;
	atmStrike: number;
	atmIv: number;
	put25DeltaStrike: number | null;
	put25DeltaIv: number | null;
	call25DeltaStrike: number | null;
	call25DeltaIv: number | null;
	/** 25Δ Risk Reversal = Call_25Δ_IV - Put_25Δ_IV (negative = put skew / downside crash premium) */
	riskReversal25Delta: number | null;
	/** 25Δ Butterfly = 0.5*(Call_25Δ_IV + Put_25Δ_IV) - ATM_IV (positive = rich tail wings) */
	butterfly25Delta: number | null;
	/** M2 ATM IV - M1 ATM IV (negative = backwardation / event stress) */
	termStructureSlope: number | null;
	termStructureRegime: VolSurfaceRegime;
	deskRecommendation: VolDeskRecommendation;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		quotesCount: number;
		hasNextExpiryIv: boolean;
	};
	formula_applied: string;
}

/**
 * Finds the option quote closest to a target delta (or target strike offset if delta is omitted).
 */
function findWingQuote(
	quotes: OptionSurfaceQuote[],
	optionType: "CE" | "PE",
	spotPrice: number,
	targetDeltaAbs: number,
): OptionSurfaceQuote | null {
	const filtered = quotes.filter(
		(q) => q.optionType === optionType && Number.isFinite(q.impliedVolatility) && q.impliedVolatility > 0,
	);
	if (filtered.length === 0) return null;

	const withDelta = filtered.filter((q) => typeof q.delta === "number" && Number.isFinite(q.delta));
	if (withDelta.length > 0) {
		return withDelta.reduce((best, cur) =>
			Math.abs(Math.abs(cur.delta!) - targetDeltaAbs) < Math.abs(Math.abs(best.delta!) - targetDeltaAbs)
				? cur
				: best,
		);
	}

	// Fallback proxy for 25-delta strike: ~3% OTM from spot
	const targetStrike = optionType === "CE" ? spotPrice * 1.03 : spotPrice * 0.97;
	const otmFiltered = filtered.filter((q) =>
		optionType === "CE" ? q.strikePrice > spotPrice : q.strikePrice < spotPrice,
	);
	const pool = otmFiltered.length > 0 ? otmFiltered : filtered;
	return pool.reduce((best, cur) =>
		Math.abs(cur.strikePrice - targetStrike) < Math.abs(best.strikePrice - targetStrike) ? cur : best,
	);
}

/**
 * Analyzes an option chain's implied volatility smile and calendar term structure
 * to quantify skew (25Δ Risk Reversal), wing richness (25Δ Butterfly), and term slope.
 *
 * @param input - Spot price, DTE, option quotes with IVs, and optional M2 ATM IV.
 * @returns Deterministic VolatilitySurfaceReport with actionable desk recommendation.
 */
export function analyzeVolatilitySurface(input: VolatilitySurfaceInput): VolatilitySurfaceReport {
	const { symbol, spotPrice, dte, quotes, nextExpiryAtmIv = null, customTimestamp } = input;
	const validQuotes = quotes.filter((q) => Number.isFinite(q.impliedVolatility) && q.impliedVolatility > 0);

	if (validQuotes.length === 0 || spotPrice <= 0) {
		return {
			symbol: symbol.toUpperCase(),
			spotPrice,
			dte,
			atmStrike: Math.round(spotPrice),
			atmIv: 0,
			put25DeltaStrike: null,
			put25DeltaIv: null,
			call25DeltaStrike: null,
			call25DeltaIv: null,
			riskReversal25Delta: null,
			butterfly25Delta: null,
			termStructureSlope: null,
			termStructureRegime: "FLAT_TERM_STRUCTURE",
			deskRecommendation: "NEUTRAL",
			engine_version: VOL_SURFACE_ENGINE_VERSION,
			calculation_timestamp: customTimestamp || new Date().toISOString(),
			inputs_used: { quotesCount: 0, hasNextExpiryIv: false },
			formula_applied: "RR25 = IV(25d_CE) - IV(25d_PE); BF25 = 0.5*(IV(25d_CE)+IV(25d_PE)) - IV(ATM)",
		};
	}

	// Resolve ATM strike & average ATM IV across CE/PE at nearest strike
	const atmStrike = validQuotes.reduce((best, cur) =>
		Math.abs(cur.strikePrice - spotPrice) < Math.abs(best.strikePrice - spotPrice) ? cur : best,
	).strikePrice;
	const atmQuotes = validQuotes.filter((q) => q.strikePrice === atmStrike);
	const atmIv = +(atmQuotes.reduce((s, q) => s + q.impliedVolatility, 0) / atmQuotes.length).toFixed(2);

	const putWing = findWingQuote(validQuotes, "PE", spotPrice, 0.25);
	const callWing = findWingQuote(validQuotes, "CE", spotPrice, 0.25);

	const put25DeltaIv = putWing ? +putWing.impliedVolatility.toFixed(2) : null;
	const call25DeltaIv = callWing ? +callWing.impliedVolatility.toFixed(2) : null;

	const riskReversal25Delta =
		call25DeltaIv !== null && put25DeltaIv !== null ? +(call25DeltaIv - put25DeltaIv).toFixed(2) : null;
	const butterfly25Delta =
		call25DeltaIv !== null && put25DeltaIv !== null
			? +((call25DeltaIv + put25DeltaIv) / 2 - atmIv).toFixed(2)
			: null;

	let termStructureSlope: number | null = null;
	let termStructureRegime: VolSurfaceRegime = "FLAT_TERM_STRUCTURE";
	if (nextExpiryAtmIv !== null && Number.isFinite(nextExpiryAtmIv) && nextExpiryAtmIv > 0) {
		termStructureSlope = +(nextExpiryAtmIv - atmIv).toFixed(2);
		if (termStructureSlope <= -1.5) {
			termStructureRegime = "BACKWARDATION_STRESS";
		} else if (termStructureSlope >= 0.75) {
			termStructureRegime = "CONTANGO_NORMAL";
		}
	}

	// Institutional desk routing based on surface shape
	let deskRecommendation: VolDeskRecommendation = "NEUTRAL";
	if (termStructureRegime === "BACKWARDATION_STRESS" && dte <= 3) {
		deskRecommendation = "AVOID_NEAR_TERM_BACKWARDATION";
	} else if (butterfly25Delta !== null && butterfly25Delta >= 2.5) {
		deskRecommendation = "SELL_RICH_WINGS_CONDOR";
	} else if (riskReversal25Delta !== null && riskReversal25Delta <= -3.0) {
		deskRecommendation = "SELL_RICH_PUT_SKEW";
	} else if (atmIv > 0 && atmIv <= 13.5 && (butterfly25Delta === null || butterfly25Delta <= 1.0)) {
		deskRecommendation = "BUY_CHEAP_VOL";
	}

	return {
		symbol: symbol.toUpperCase(),
		spotPrice,
		dte,
		atmStrike,
		atmIv,
		put25DeltaStrike: putWing?.strikePrice ?? null,
		put25DeltaIv,
		call25DeltaStrike: callWing?.strikePrice ?? null,
		call25DeltaIv,
		riskReversal25Delta,
		butterfly25Delta,
		termStructureSlope,
		termStructureRegime,
		deskRecommendation,
		engine_version: VOL_SURFACE_ENGINE_VERSION,
		calculation_timestamp: customTimestamp || new Date().toISOString(),
		inputs_used: {
			quotesCount: validQuotes.length,
			hasNextExpiryIv: nextExpiryAtmIv !== null,
		},
		formula_applied:
			"RR25 = IV(25d_CE) - IV(25d_PE); BF25 = 0.5*(IV(25d_CE)+IV(25d_PE)) - IV(ATM); TermSlope = IV(M2_ATM) - IV(M1_ATM)",
	};
}
