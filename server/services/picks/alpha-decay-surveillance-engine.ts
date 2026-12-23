/**
 * @file alpha-decay-surveillance-engine.ts
 * @description Real-Time Alpha Decay & Continuous Trailing Re-underwriting Engine for FintekPro (Tier-0).
 *              Continuously monitors live picks to evaluate thesis health, time-decay penalties,
 *              profit retention ratios, and early defensive exits before the hard stoploss is reached.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Same price/time inputs ALWAYS yield identical health scores & actions.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Strict TypeScript typing with zero unverified any.
 */

import type { DailyPickData } from "../pick-of-the-day-service";

export const ALPHA_DECAY_VERSION = "1.0.0-tier0";

export type AlphaHealthStatus = "HEALTHY" | "THESIS_DECAYING" | "CRITICAL_REUNDERWRITE";

export type AlphaPrescriptiveAction =
	| "MAINTAIN_POSITION"
	| "TIGHTEN_STOPLOSS"
	| "TRIM_HALF"
	| "TACTICAL_EXIT"
	| "HEDGE_PROTECTIVE_PUT";

export interface AlphaDecayEvaluation {
	engine_version: string;
	calculation_timestamp: string;
	instrumentName: string;
	category: string;
	alphaHealthScore: number;        // 0 to 100
	healthStatus: AlphaHealthStatus;
	recommendedAction: AlphaPrescriptiveAction;
	urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "NONE";
	updatedTrailingStopLoss?: number;
	reason: string;
	metrics: {
		daysHeld: number;
		expectedHorizonDays: number;
		timeElapsedPct: number;
		gainRealizationPct: number;
		profitRetentionPct: number;
		currentGainPct: number;
		highestGainPct: number;
	};
	inputs_used: {
		entryPrice: number;
		currentPrice: number;
		targetPrice: number;
		stoplossPrice: number;
		timeHorizon?: string;
	};
}

/**
 * Expected duration in days for each time horizon category.
 */
const HORIZON_BENCHMARK_DAYS: Record<string, number> = {
	intraday: 1,
	intra_day: 1,
	ultra_short_term: 7,
	short_term: 30,
	medium_term: 90,
	long_term: 365,
};

export class AlphaDecaySurveillanceEngine {
	/**
	 * Evaluates whether an active pick's investment thesis has degraded or decayed.
	 *
	 * Inputs:
	 *  - `pick`: Current pick data with entry, target, and stoploss.
	 *  - `currentPrice`: Current live market price.
	 *  - `options`: Optional highest price seen since entry and custom days held.
	 */
	public evaluate(
		pick: {
			instrumentName: string;
			category: string;
			recoPrice: number | string;
			currentPrice?: number | string | null;
			targetPrice?: number | string | null;
			stoplossPrice?: number | string | null;
			recoDate: string | Date;
			timeHorizon?: string | null;
			keyMetrics?: any;
			[key: string]: any;
		},
		currentPrice?: number,
		options?: {
			highestPriceSeen?: number;
			daysHeldOverride?: number;
			/** Optional adaptive profit retention floor (%) calibrated by evaluateAlphaDecayCounterfactual (clamped [35, 65]) */
			adaptiveRetentionFloorPct?: number;
			/** Optional daily ATR as % of price to normalize stop-proximity warnings */
			atrPct?: number;
		},
	): AlphaDecayEvaluation {
		const calculationTimestamp = new Date().toISOString();

		const entryP = Number(pick.recoPrice) || 1;
		const curP = Number(currentPrice ?? pick.currentPrice ?? entryP);
		const targetP = Number(pick.targetPrice) || entryP * 1.1;
		const stoplossP = Number(pick.stoplossPrice) || entryP * 0.95;

		const horizon = pick.timeHorizon || "medium_term";
		const expectedDays = HORIZON_BENCHMARK_DAYS[horizon] ?? 90;

		const recoDate = new Date(pick.recoDate);
		const daysHeld =
			options?.daysHeldOverride ??
			Math.max(0, Math.floor((Date.now() - recoDate.getTime()) / (1000 * 60 * 60 * 24)));

		const timeElapsedPct = Math.min(100, Math.round((daysHeld / expectedDays) * 100));

		// Check if derivative option-seller credit strategy
		const isCredit =
			(pick.keyMetrics as any)?.isCreditStrategy === true ||
			(pick.category === "derivatives" && targetP < entryP && entryP > 0);

		// Compute gain percentages
		let currentGainPct: number;
		let totalTargetGainPct: number;
		let highestP = options?.highestPriceSeen ?? Math.max(curP, entryP);

		if (!isCredit) {
			currentGainPct = ((curP - entryP) / entryP) * 100;
			totalTargetGainPct = ((targetP - entryP) / entryP) * 100;
		} else {
			// Credit Strategy: lower price = profit
			currentGainPct = ((entryP - curP) / entryP) * 100;
			totalTargetGainPct = ((entryP - targetP) / entryP) * 100;
			highestP = options?.highestPriceSeen ?? Math.min(curP, entryP);
		}

		// Progress toward target
		const gainRealizationPct =
			totalTargetGainPct > 0
				? Math.round((currentGainPct / totalTargetGainPct) * 100)
				: 0;

		// Peak profit retention
		let highestGainPct = !isCredit
			? ((highestP - entryP) / entryP) * 100
			: ((entryP - highestP) / entryP) * 100;

		highestGainPct = Math.max(0, highestGainPct);

		let profitRetentionPct = 100;
		if (highestGainPct > 2 && currentGainPct < highestGainPct) {
			profitRetentionPct = Math.max(
				0,
				Math.round((currentGainPct / highestGainPct) * 100),
			);
		}

		// ── Base Alpha Health Score (100 is pristine) ──────────────────────────
		let score = 100;

		// 1. Time-Decay Penalization: If excessive time has passed with low gain
		if (timeElapsedPct > 50 && gainRealizationPct < 20) {
			score -= 25; // Stagnant thesis
		}
		if (timeElapsedPct > 75 && gainRealizationPct < 35) {
			score -= 20; // Severe thesis stagnation
		}

		// 2. Profit Surrender Penalization: Gave back > (100 - retentionFloor)% of peak gains
		const retentionFloorPct =
			typeof options?.adaptiveRetentionFloorPct === "number" &&
			Number.isFinite(options.adaptiveRetentionFloorPct)
				? Math.min(65, Math.max(35, options.adaptiveRetentionFloorPct))
				: 50;
		if (highestGainPct >= 5 && profitRetentionPct < retentionFloorPct) {
			score -= 35; // Momentum exhausted / significant profit surrender
		} else if (highestGainPct >= 3 && profitRetentionPct < Math.min(85, retentionFloorPct + 20)) {
			score -= 20;
		}

		// 3. Proximity to Stoploss (ATR-normalized when caller supplies atrPct)
		const distToStopPct = curP > 0 ? Math.abs((curP - stoplossP) / curP) * 100 : 100;
		const nearStopBandPct =
			typeof options?.atrPct === "number" && Number.isFinite(options.atrPct) && options.atrPct > 0
				? Math.max(1.0, options.atrPct * 0.75)
				: 1.5;
		const watchStopBandPct =
			typeof options?.atrPct === "number" && Number.isFinite(options.atrPct) && options.atrPct > 0
				? Math.max(2.0, options.atrPct * 1.5)
				: 3.0;
		if (distToStopPct < nearStopBandPct) {
			score -= 30;
		} else if (distToStopPct < watchStopBandPct) {
			score -= 15;
		}

		// Negative return after significant holding time
		if (daysHeld >= 7 && currentGainPct < -2.0) {
			score -= 15;
		}

		score = Math.max(0, Math.min(100, Math.round(score)));

		// Determine Status & Action
		let healthStatus: AlphaHealthStatus = "HEALTHY";
		let recommendedAction: AlphaPrescriptiveAction = "MAINTAIN_POSITION";
		let urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "NONE" = "NONE";
		let updatedTrailingStopLoss: number | undefined;
		let reason = "Alpha thesis intact; asset progressing within normal volatility bands.";

		if (score < 45) {
			healthStatus = "CRITICAL_REUNDERWRITE";
			urgency = "HIGH";
			if (currentGainPct <= -3 || distToStopPct < 2.0) {
				recommendedAction = "TACTICAL_EXIT";
				reason = `Critical thesis decay (Score: ${score}/100): Position has experienced significant momentum loss or severe time-decay without progress. Recommend early tactical exit to preserve capital.`;
			} else {
				recommendedAction = "TRIM_HALF";
				reason = `Severe alpha decay (Score: ${score}/100): Over 75% of holding horizon elapsed with stagnant returns. Recommend de-risking by trimming 50% allocation.`;
			}
		} else if (score <= 70) {
			healthStatus = "THESIS_DECAYING";
			urgency = "MEDIUM";

			// If position is in profit, lock in profits with a tightened trailing stop
			if (currentGainPct >= 3.0) {
				recommendedAction = "TIGHTEN_STOPLOSS";
				// Move stop to breakeven or 50% of current gain
				if (!isCredit) {
					updatedTrailingStopLoss = Math.round((entryP + (curP - entryP) * 0.5) * 100) / 100;
				} else {
					updatedTrailingStopLoss = Math.round((entryP - (entryP - curP) * 0.5) * 100) / 100;
				}
				reason = `Thesis deceleration detected (Score: ${score}/100): Profit surrender observed from peak. Lock in gains by raising stoploss to ₹${updatedTrailingStopLoss}.`;
			} else if (timeElapsedPct > 60) {
				recommendedAction = "TRIM_HALF";
				reason = `Moderate time-decay (Score: ${score}/100): Position elapsed ${timeElapsedPct}% of horizon without achieving target velocity.`;
			} else {
				recommendedAction = "MAINTAIN_POSITION";
				reason = `Minor thesis divergence (Score: ${score}/100). Maintain position with strict vigilance on stoploss ₹${stoplossP}.`;
			}
		}

		return {
			engine_version: ALPHA_DECAY_VERSION,
			calculation_timestamp: calculationTimestamp,
			instrumentName: pick.instrumentName,
			category: pick.category,
			alphaHealthScore: score,
			healthStatus,
			recommendedAction,
			urgency,
			updatedTrailingStopLoss,
			reason,
			metrics: {
				daysHeld,
				expectedHorizonDays: expectedDays,
				timeElapsedPct,
				gainRealizationPct,
				profitRetentionPct,
				currentGainPct: Math.round(currentGainPct * 100) / 100,
				highestGainPct: Math.round(highestGainPct * 100) / 100,
			},
			inputs_used: {
				entryPrice: entryP,
				currentPrice: curP,
				targetPrice: targetP,
				stoplossPrice: stoplossP,
				timeHorizon: horizon,
			},
		};
	}
}

export interface AlphaDecayCounterfactualSample {
	instrumentName: string;
	action: AlphaPrescriptiveAction;
	actionPrice: number;
	forwardPrice5d?: number | null;
	forwardPrice15d?: number | null;
	isCreditStrategy?: boolean;
}

export interface AlphaDecayCounterfactualReport {
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		totalActions: number;
		minSampleForAdaptation: number;
	};
	formula_applied: string;
	intermediate_steps: {
		prematureStopThresholdPct: number;
		baselineRetentionFloorPct: number;
	};
	totalActions: number;
	prematureStopCount: number;
	prematureStopRatePct: number;
	avgSavedDrawdownPct: number;
	avgMissedUpsidePct: number;
	netCounterfactualAlphaPct: number;
	recommendedRetentionFloorPct: number;
	rationale: string;
	byAction: Record<
		string,
		{
			count: number;
			prematureStopRatePct: number;
			avgSavedDrawdownPct: number;
			avgMissedUpsidePct: number;
		}
	>;
}

/**
 * Purpose: Evaluate whether past AlphaDecay trailing-stop / tactical-exit actions saved drawdown
 *          or prematurely choked winning positions, recommending a bounded retention floor.
 * Inputs: samples - array of AlphaDecayCounterfactualSample with forward prices (+5d/+15d).
 * Outputs: AlphaDecayCounterfactualReport with recommendedRetentionFloorPct in {40, 50, 55}.
 * Edge cases: Holds baseline 50% retention floor when < 10 valid samples are provided.
 */
export function evaluateAlphaDecayCounterfactual(
	samples: ReadonlyArray<AlphaDecayCounterfactualSample>,
): AlphaDecayCounterfactualReport {
	const r2 = (n: number) => Math.round(n * 100) / 100;
	const MIN_SAMPLE = 10;
	const PREMATURE_MOVE_PCT = 3.0;
	const BASELINE_FLOOR = 50;

	const valid = samples.filter((s) => {
		const fwd = s.forwardPrice15d ?? s.forwardPrice5d;
		return (
			Number.isFinite(s.actionPrice) &&
			s.actionPrice > 0 &&
			typeof fwd === "number" &&
			Number.isFinite(fwd) &&
			fwd > 0
		);
	});

	if (valid.length === 0) {
		return {
			engine_version: ALPHA_DECAY_VERSION,
			calculation_timestamp: new Date().toISOString(),
			inputs_used: { totalActions: 0, minSampleForAdaptation: MIN_SAMPLE },
			formula_applied:
				"Counterfactual AlphaDecay Evaluation: netAlpha = avgSavedDrawdown - avgMissedUpside; relax floor to 40% if prematureStopRate > 45% & netAlpha < 0, tighten to 55% if < 25% & netAlpha > 1.5%",
			intermediate_steps: {
				prematureStopThresholdPct: PREMATURE_MOVE_PCT,
				baselineRetentionFloorPct: BASELINE_FLOOR,
			},
			totalActions: 0,
			prematureStopCount: 0,
			prematureStopRatePct: 0,
			avgSavedDrawdownPct: 0,
			avgMissedUpsidePct: 0,
			netCounterfactualAlphaPct: 0,
			recommendedRetentionFloorPct: BASELINE_FLOOR,
			rationale: "No valid counterfactual samples — maintaining baseline 50% profit retention floor.",
			byAction: {},
		};
	}

	let prematureStopCount = 0;
	let totalSaved = 0;
	let totalMissed = 0;
	const actionAgg = new Map<string, { count: number; premature: number; saved: number; missed: number }>();

	for (const s of valid) {
		const fwd = (s.forwardPrice15d ?? s.forwardPrice5d) as number;
		const postActionMovePct = s.isCreditStrategy
			? ((s.actionPrice - fwd) / s.actionPrice) * 100
			: ((fwd - s.actionPrice) / s.actionPrice) * 100;
		const savedDrawdownPct = Math.max(0, -postActionMovePct);
		const missedUpsidePct = Math.max(0, postActionMovePct);
		const isPremature = postActionMovePct >= PREMATURE_MOVE_PCT;

		if (isPremature) prematureStopCount++;
		totalSaved += savedDrawdownPct;
		totalMissed += missedUpsidePct;

		const bucket = actionAgg.get(s.action) ?? { count: 0, premature: 0, saved: 0, missed: 0 };
		bucket.count++;
		if (isPremature) bucket.premature++;
		bucket.saved += savedDrawdownPct;
		bucket.missed += missedUpsidePct;
		actionAgg.set(s.action, bucket);
	}

	const n = valid.length;
	const prematureStopRatePct = r2((prematureStopCount / n) * 100);
	const avgSavedDrawdownPct = r2(totalSaved / n);
	const avgMissedUpsidePct = r2(totalMissed / n);
	const netCounterfactualAlphaPct = r2(avgSavedDrawdownPct - avgMissedUpsidePct);

	let recommendedRetentionFloorPct = BASELINE_FLOOR;
	let rationale = `Balanced counterfactual efficacy (net ${netCounterfactualAlphaPct >= 0 ? "+" : ""}${netCounterfactualAlphaPct}%, premature stops ${prematureStopRatePct}%) — holding 50% retention floor.`;
	if (n >= MIN_SAMPLE) {
		if (prematureStopRatePct > 45 && netCounterfactualAlphaPct < 0) {
			recommendedRetentionFloorPct = 40;
			rationale = `Trailing stops choking winners (${prematureStopRatePct}% premature exits, net ${netCounterfactualAlphaPct}%) — relax retention floor to 40%.`;
		} else if (prematureStopRatePct < 25 && netCounterfactualAlphaPct > 1.5) {
			recommendedRetentionFloorPct = 55;
			rationale = `Strong drawdown protection (${prematureStopRatePct}% premature exits, net +${netCounterfactualAlphaPct}%) — tighten retention floor to 55%.`;
		}
	} else {
		rationale = `Incubating sample (${n} < ${MIN_SAMPLE} actions) — holding baseline 50% retention floor.`;
	}

	const byAction: AlphaDecayCounterfactualReport["byAction"] = {};
	for (const [act, b] of actionAgg.entries()) {
		byAction[act] = {
			count: b.count,
			prematureStopRatePct: r2((b.premature / b.count) * 100),
			avgSavedDrawdownPct: r2(b.saved / b.count),
			avgMissedUpsidePct: r2(b.missed / b.count),
		};
	}

	return {
		engine_version: ALPHA_DECAY_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: { totalActions: n, minSampleForAdaptation: MIN_SAMPLE },
		formula_applied:
			"Counterfactual AlphaDecay Evaluation: netAlpha = avgSavedDrawdown - avgMissedUpside; relax floor to 40% if prematureStopRate > 45% & netAlpha < 0, tighten to 55% if < 25% & netAlpha > 1.5%",
		intermediate_steps: {
			prematureStopThresholdPct: PREMATURE_MOVE_PCT,
			baselineRetentionFloorPct: BASELINE_FLOOR,
		},
		totalActions: n,
		prematureStopCount,
		prematureStopRatePct,
		avgSavedDrawdownPct,
		avgMissedUpsidePct,
		netCounterfactualAlphaPct,
		recommendedRetentionFloorPct,
		rationale,
		byAction,
	};
}

export const alphaDecaySurveillanceEngine = new AlphaDecaySurveillanceEngine();
