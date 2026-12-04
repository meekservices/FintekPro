/**
 * @file unified-equity-signal.ts
 * @description Single Deterministic Equity Rating & Valuation Signal Engine for FintekPro.
 *              Aligns Screener table composite metrics, Tear-Sheet ratings, and Side-by-Side
 *              Comparison outputs onto one deterministic scoring & valuation classification.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: identical inputs ALWAYS yield identical rating, score, and valuation signal.
 * - Full explainability metadata: engine_version, calculation_timestamp, inputs_used,
 *   formula_applied, intermediate_steps.
 */

export const UNIFIED_EQUITY_SIGNAL_VERSION = "1.0.0";

export type UnifiedRatingLabel =
	| "STRONG BUY"
	| "BUY"
	| "HOLD"
	| "SELL"
	| "STRONG SELL";

export type UnifiedValuationSignal =
	| "DEEP_DISCOUNT"
	| "UNDERVALUED"
	| "FAIR_VALUE"
	| "PREMIUM"
	| "OVERVALUED";

export interface UnifiedSignalInput {
	symbol: string;
	compositeScore?: number | null;
	fundamentalsScore?: number | null;
	valuationScore?: number | null;
	momentumScore?: number | null;
	dcfUpsidePercent?: number | null;
	analystUpsidePct?: number | null;
	grahamUpsidePct?: number | null;
	peRatio?: number | null;
	roe?: number | null; // decimal or %
	piotroskiScore?: number | null;
}

export interface UnifiedEquitySignal {
	engine_version: string;
	calculation_timestamp: string;
	unifiedScore: number; // 0 - 100
	unifiedRating: UnifiedRatingLabel;
	valuationSignal: UnifiedValuationSignal;
	blendedUpsidePct: number | null;
	inputs_used: Record<string, number | string | null>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Classifies valuation attractiveness using blended upside signals (DCF, Analyst Consensus, Graham)
 * with P/E sanity guardrails.
 *
 * @param blendedUpsidePct - Blended upside vs current price (%)
 * @param peRatio - Current P/E ratio
 * @returns Canonical UnifiedValuationSignal classification
 */
export function classifyValuationSignal(
	blendedUpsidePct: number | null,
	peRatio: number | null,
): UnifiedValuationSignal {
	if (blendedUpsidePct !== null && Number.isFinite(blendedUpsidePct)) {
		if (blendedUpsidePct >= 25) return "DEEP_DISCOUNT";
		if (blendedUpsidePct >= 10) return "UNDERVALUED";
		if (blendedUpsidePct >= -10) return "FAIR_VALUE";
		if (blendedUpsidePct >= -25) return "PREMIUM";
		return "OVERVALUED";
	}
	if (peRatio !== null && peRatio > 0) {
		if (peRatio < 12) return "DEEP_DISCOUNT";
		if (peRatio < 18) return "UNDERVALUED";
		if (peRatio < 30) return "FAIR_VALUE";
		if (peRatio < 45) return "PREMIUM";
		return "OVERVALUED";
	}
	return "FAIR_VALUE";
}

/**
 * Computes the single canonical FintekPro equity rating & valuation signal used across
 * Screener rows, Tear-Sheets, and Side-by-Side Institutional Comparisons.
 *
 * @param input - Fundamental, valuation, momentum, and upside inputs
 * @returns UnifiedEquitySignal with full GCR v1.0 explainability metadata
 */
export function computeUnifiedEquitySignal(
	input: UnifiedSignalInput,
): UnifiedEquitySignal {
	const upsideComponents: Array<{ label: string; value: number; weight: number }> = [];
	if (input.dcfUpsidePercent != null && Number.isFinite(input.dcfUpsidePercent)) {
		upsideComponents.push({ label: "DCF", value: input.dcfUpsidePercent, weight: 0.45 });
	}
	if (input.analystUpsidePct != null && Number.isFinite(input.analystUpsidePct)) {
		upsideComponents.push({ label: "Street", value: input.analystUpsidePct, weight: 0.40 });
	}
	if (input.grahamUpsidePct != null && Number.isFinite(input.grahamUpsidePct)) {
		upsideComponents.push({ label: "Graham", value: input.grahamUpsidePct, weight: 0.15 });
	}

	let blendedUpsidePct: number | null = null;
	if (upsideComponents.length > 0) {
		const weightSum = upsideComponents.reduce((acc, c) => acc + c.weight, 0);
		const weighted = upsideComponents.reduce((acc, c) => acc + c.value * c.weight, 0);
		blendedUpsidePct = Number((weighted / weightSum).toFixed(1));
	}

	const valuationSignal = classifyValuationSignal(
		blendedUpsidePct,
		input.peRatio ?? null,
	);

	// Derive unifiedScore (0-100): blend Screener's 5-factor compositeScore with research upside & Piotroski quality
	let baseScore =
		input.compositeScore != null && Number.isFinite(input.compositeScore)
			? input.compositeScore
			: input.fundamentalsScore != null && input.valuationScore != null && input.momentumScore != null
				? input.fundamentalsScore * 0.4 + input.valuationScore * 0.3 + input.momentumScore * 0.3
				: 50;

	let upsideTilt = 0;
	if (blendedUpsidePct !== null) {
		if (blendedUpsidePct >= 20) upsideTilt = 5;
		else if (blendedUpsidePct >= 8) upsideTilt = 2.5;
		else if (blendedUpsidePct <= -15) upsideTilt = -5;
	}

	let piotroskiTilt = 0;
	if (input.piotroskiScore != null && Number.isFinite(input.piotroskiScore)) {
		if (input.piotroskiScore >= 7) piotroskiTilt = 3;
		else if (input.piotroskiScore <= 3) piotroskiTilt = -3;
	}

	const unifiedScore = Math.round(
		Math.min(99, Math.max(1, baseScore + upsideTilt + piotroskiTilt)),
	);

	let unifiedRating: UnifiedRatingLabel;
	if (unifiedScore >= 78) unifiedRating = "STRONG BUY";
	else if (unifiedScore >= 64) unifiedRating = "BUY";
	else if (unifiedScore >= 45) unifiedRating = "HOLD";
	else if (unifiedScore >= 30) unifiedRating = "SELL";
	else unifiedRating = "STRONG SELL";

	return {
		engine_version: UNIFIED_EQUITY_SIGNAL_VERSION,
		calculation_timestamp: new Date().toISOString(),
		unifiedScore,
		unifiedRating,
		valuationSignal,
		blendedUpsidePct,
		inputs_used: {
			symbol: input.symbol,
			compositeScore: input.compositeScore ?? null,
			dcfUpsidePercent: input.dcfUpsidePercent ?? null,
			analystUpsidePct: input.analystUpsidePct ?? null,
			grahamUpsidePct: input.grahamUpsidePct ?? null,
			peRatio: input.peRatio ?? null,
			piotroskiScore: input.piotroskiScore ?? null,
		},
		formula_applied:
			"UnifiedScore = clamp(BaseCompositeScore + UpsideTilt(±5) + PiotroskiTilt(±3), 1, 99); BlendedUpside = Weighted(0.45*DCF, 0.40*Street, 0.15*Graham)",
		intermediate_steps: [
			`Base Score: ${baseScore.toFixed(1)}`,
			`Upside Tilt: ${upsideTilt >= 0 ? "+" : ""}${upsideTilt}`,
			`Piotroski Tilt: ${piotroskiTilt >= 0 ? "+" : ""}${piotroskiTilt}`,
			`Blended Upside: ${blendedUpsidePct !== null ? `${blendedUpsidePct}%` : "N/A"} -> ${valuationSignal}`,
			`Final Unified Signal: ${unifiedRating} (${unifiedScore}/100)`,
		],
	};
}
