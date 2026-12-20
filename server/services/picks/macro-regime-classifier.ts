/**
 * @file macro-regime-classifier.ts
 * @description Institutional 4-State Macro Regime Classifier for FintekPro Tier-0 POTD Engine.
 *              Detects Reflation, Stagflation, Deflation, and Goldilocks regimes based on
 *              growth momentum, inflation/yield trajectory, currency volatility, and commodity pressure.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Identical market indicators yield identical regime classifications.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Non-negotiable explainability layer for SEBI RIA decision support.
 */

import { logger } from "../../logger";
import { getVerifiedMacroBenchmarks } from "../market-brief-engine";

export const MACRO_REGIME_VERSION = "3.0.0-institutional-hysteresis";

export interface MacroHysteresisInput {
	previousRegime: MacroRegimeType;
	candidateRegime: MacroRegimeType;
	consecutiveCandidateSessions: number;
	indiaVix: number;
	growthScore: number;
	inflationPressure: number;
	previousSmoothedGrowth?: number;
	previousSmoothedInflation?: number;
	alpha?: number;
}

export interface MacroHysteresisDecision {
	effectiveRegime: MacroRegimeType;
	smoothedGrowthScore: number;
	smoothedInflationPressure: number;
	transitionConfirmed: boolean;
	fastTrackCrashOverride: boolean;
	consecutiveCandidateSessions: number;
	reason: string;
}

/**
 * Evaluates EWMA-smoothed macro regime transitions with dead-band hysteresis,
 * 3-session persistence confirmation, and instant VIX > 28 crash fast-track override.
 */
export function evaluateMacroHysteresis(params: MacroHysteresisInput): MacroHysteresisDecision {
	const alpha = params.alpha ?? 0.25;
	const smoothedGrowthScore =
		params.previousSmoothedGrowth !== undefined
			? Math.round((alpha * params.growthScore + (1 - alpha) * params.previousSmoothedGrowth) * 10) / 10
			: params.growthScore;
	const smoothedInflationPressure =
		params.previousSmoothedInflation !== undefined
			? Math.round((alpha * params.inflationPressure + (1 - alpha) * params.previousSmoothedInflation) * 10) / 10
			: params.inflationPressure;

	// 1. Instant Crash Fast-Track Override (India VIX > 28)
	if (params.indiaVix > 28) {
		const crashRegime: MacroRegimeType = smoothedInflationPressure > 15 ? "STAGFLATION" : "DEFLATION";
		return {
			effectiveRegime: crashRegime,
			smoothedGrowthScore,
			smoothedInflationPressure,
			transitionConfirmed: crashRegime !== params.previousRegime,
			fastTrackCrashOverride: true,
			consecutiveCandidateSessions: 3,
			reason: `Crash fast-track override triggered (India VIX ${params.indiaVix.toFixed(1)} > 28) — immediate transition to ${crashRegime}.`,
		};
	}

	// 2. No regime change requested
	if (params.candidateRegime === params.previousRegime) {
		return {
			effectiveRegime: params.previousRegime,
			smoothedGrowthScore,
			smoothedInflationPressure,
			transitionConfirmed: false,
			fastTrackCrashOverride: false,
			consecutiveCandidateSessions: 0,
			reason: `Regime stable at ${params.previousRegime}.`,
		};
	}

	// 3. Dead-band hysteresis around zero-growth & inflation=15 boundaries
	const insideGrowthDeadBand = Math.abs(smoothedGrowthScore) < 8;
	const insideInflationDeadBand = Math.abs(smoothedInflationPressure - 15) < 6;
	const growthFlipped =
		(params.previousRegime === "GOLDILOCKS" || params.previousRegime === "REFLATION") !==
		(params.candidateRegime === "GOLDILOCKS" || params.candidateRegime === "REFLATION");
	const inflationFlipped =
		(params.previousRegime === "REFLATION" || params.previousRegime === "STAGFLATION") !==
		(params.candidateRegime === "REFLATION" || params.candidateRegime === "STAGFLATION");

	if ((growthFlipped && insideGrowthDeadBand) || (inflationFlipped && insideInflationDeadBand)) {
		return {
			effectiveRegime: params.previousRegime,
			smoothedGrowthScore,
			smoothedInflationPressure,
			transitionConfirmed: false,
			fastTrackCrashOverride: false,
			consecutiveCandidateSessions: 0,
			reason: `Dead-band hysteresis active (smoothedGrowth=${smoothedGrowthScore}, smoothedInflation=${smoothedInflationPressure}) — holding ${params.previousRegime} to prevent whipsaw.`,
		};
	}

	// 4. 3-session persistence confirmation
	const nextCount = params.consecutiveCandidateSessions + 1;
	if (nextCount >= 3) {
		return {
			effectiveRegime: params.candidateRegime,
			smoothedGrowthScore,
			smoothedInflationPressure,
			transitionConfirmed: true,
			fastTrackCrashOverride: false,
			consecutiveCandidateSessions: 0,
			reason: `3-session persistence confirmed (${params.previousRegime} -> ${params.candidateRegime}).`,
		};
	}

	return {
		effectiveRegime: params.previousRegime,
		smoothedGrowthScore,
		smoothedInflationPressure,
		transitionConfirmed: false,
		fastTrackCrashOverride: false,
		consecutiveCandidateSessions: nextCount,
		reason: `Candidate transition to ${params.candidateRegime} pending persistence (${nextCount}/3 sessions) — holding ${params.previousRegime}.`,
	};
}

export type MacroRegimeType = "REFLATION" | "STAGFLATION" | "DEFLATION" | "GOLDILOCKS";

export interface MacroIndicatorInputs {
	indiaVix?: number;
	nifty50PeRatio?: number;
	gSec10YYield?: number;       // e.g. 6.85 (%)
	crudeBrentUsd?: number;       // e.g. 74.50 ($/bbl)
	usdInrRate?: number;          // e.g. 84.80
	cpiInflationPct?: number;     // e.g. 5.1 (%)
	fiiNetFlowTrend?: "INFLOW" | "OUTFLOW" | "NEUTRAL";
}

export interface MacroRegimeClassification {
	engine_version: string;
	calculation_timestamp: string;
	regime: MacroRegimeType;
	confidenceScore: number;      // 0 to 100
	rationale: string;
	categoryWeightMultipliers: Record<string, number>;
	overweightSegments: string[];
	underweightSegments: string[];
	inputs_used: MacroIndicatorInputs;
	intermediate_scores: {
		growthScore: number;       // -100 to +100
		inflationPressure: number; // -100 to +100
		monetaryStress: number;    // 0 to 100
	};
	transitionProbability: {
		toReflation: number;
		toStagflation: number;
		toDeflation: number;
		toGoldilocks: number;
	};
	provenance_tier?: "LIVE" | "DB_EOD_SETTLED" | "CANONICAL_FALLBACK" | "CALLER_SUPPLIED";
	defaulted_inputs?: string[];
	formula_applied?: {
		monetaryStress: string;
		growthScore: string;
		inflationPressure: string;
		regimeBoundary: string;
	};
	intermediate_steps?: string[];
	fasp_ai_disclaimer?: string;
}

/**
 * Institutional baseline category multipliers by macro regime.
 * Values > 1.0 indicate tactical overweight; < 1.0 indicate tactical underweight.
 */
const REGIME_CATEGORY_MULTIPLIERS: Record<MacroRegimeType, Record<string, number>> = {
	REFLATION: {
		listed_stocks: 1.30,
		derivatives: 1.25,
		commodities: 1.35,      // Industrial metals & energy lead
		etfs: 1.20,
		mutual_funds: 1.15,
		unlisted: 1.10,
		pre_ipo: 1.10,
		global_stocks: 1.05,
		reits_invits: 0.95,
		bonds: 0.80,            // Yields rising = bond prices falling
		fixed_deposits: 0.75,
		sgb: 0.90,
	},
	STAGFLATION: {
		sgb: 1.45,              // Gold is prime stagflation hedge
		commodities: 1.40,      // Cost-push raw materials & energy
		fixed_deposits: 1.20,   // Cash preservation & rising rates
		bonds: 0.85,            // Floating rate preferred, long-term bonds suffer
		reits_invits: 0.90,
		mutual_funds: 0.85,     // Conservative/Hybrid allocation
		etfs: 0.80,
		listed_stocks: 0.70,    // Margin compression
		derivatives: 0.80,      // Hedging & Option Selling strategies preferred
		global_stocks: 0.75,
		unlisted: 0.65,
		pre_ipo: 0.60,
	},
	DEFLATION: {
		bonds: 1.40,            // Long duration sovereign & AAA G-Secs rally as yields drop
		fixed_deposits: 1.30,   // Real yields are positive and attractive
		sgb: 1.10,
		reits_invits: 1.15,     // Yield compression drives capital value
		mutual_funds: 1.00,     // Debt/Hybrid funds
		etfs: 0.90,
		listed_stocks: 0.75,    // Earnings contraction
		derivatives: 0.85,
		global_stocks: 0.80,
		commodities: 0.60,      // Demand destruction in raw materials
		unlisted: 0.55,
		pre_ipo: 0.50,
	},
	GOLDILOCKS: {
		listed_stocks: 1.35,    // High PE tolerance, steady earnings expansion
		etfs: 1.30,
		mutual_funds: 1.25,
		global_stocks: 1.20,
		derivatives: 1.15,
		reits_invits: 1.20,     // Stable distribution yields + asset growth
		pre_ipo: 1.15,
		unlisted: 1.10,
		bonds: 1.05,
		commodities: 0.95,
		sgb: 0.90,
		fixed_deposits: 0.85,
	},
};

export class MacroRegimeClassifier {
	/**
	 * Classifies the active market macro regime from macroeconomic indicators.
	 *
	 * Inputs:
	 *  - `inputs`: Real-time or polled indicators (VIX, 10Y G-Sec, Crude, Nifty PE, USD/INR, CPI).
	 * Outputs:
	 *  - `MacroRegimeClassification`: Regime type, category multipliers, and transition probabilities.
	 */
	public classify(inputs: MacroIndicatorInputs = {}): MacroRegimeClassification {
		const calculationTimestamp = new Date().toISOString();

		// Track which inputs were explicitly supplied vs defaulted (GCR v1.0 zero-black-box provenance)
		const defaultedInputs: string[] = [];
		if (inputs.indiaVix === undefined) defaultedInputs.push("indiaVix");
		if (inputs.nifty50PeRatio === undefined) defaultedInputs.push("nifty50PeRatio");
		if (inputs.gSec10YYield === undefined) defaultedInputs.push("gSec10YYield");
		if (inputs.crudeBrentUsd === undefined) defaultedInputs.push("crudeBrentUsd");
		if (inputs.usdInrRate === undefined) defaultedInputs.push("usdInrRate");
		if (inputs.cpiInflationPct === undefined) defaultedInputs.push("cpiInflationPct");
		if (inputs.fiiNetFlowTrend === undefined) defaultedInputs.push("fiiNetFlowTrend");
		const missingInputsCount = defaultedInputs.length;

		const vix = inputs.indiaVix ?? 14.5;
		const pe = inputs.nifty50PeRatio ?? 21.8;
		const gSec = inputs.gSec10YYield ?? 7.35;
		const crude = inputs.crudeBrentUsd ?? 74.0;
		const usdInr = inputs.usdInrRate ?? 92.3200;
		const cpi = inputs.cpiInflationPct ?? 4.8;
		const fiiTrend = inputs.fiiNetFlowTrend ?? "NEUTRAL";

		// 1. Calculate Monetary Stress (0 to 100) — anchored to 6.5% neutral sovereign rate
		const monetaryStress = Math.min(
			100,
			Math.max(0, (gSec - 6.5) * 35 + (vix > 18 ? (vix - 18) * 4 : 0)),
		);

		// 2. Calculate Growth Momentum (-100 to +100) — incorporates monetary stress drag
		let growthScore = 0;
		if (pe >= 20 && pe <= 24) growthScore += 15; // Healthy expansion multiple
		else if (pe > 24) growthScore += 5; // Stretched valuation, lower incremental upside
		else if (pe < 18) growthScore -= 20;

		if (fiiTrend === "INFLOW") growthScore += 30;
		else if (fiiTrend === "OUTFLOW") growthScore -= 30;

		if (vix < 15) growthScore += 20;
		else if (vix > 22) growthScore -= 30;

		if (monetaryStress > 50) growthScore -= Math.round((monetaryStress - 50) * 0.4);

		// 3. Calculate Inflation Pressure (-100 to +100) — USD/INR threshold calibrated to ₹95 stress band
		let inflationPressure = 0;
		if (cpi > 6.0) inflationPressure += 45;
		else if (cpi > 5.0) inflationPressure += 20;
		else if (cpi <= 4.5) inflationPressure -= 20;

		if (crude > 85) inflationPressure += 35;
		else if (crude > 78) inflationPressure += 15;
		else if (crude < 68) inflationPressure -= 25;

		if (usdInr > 95.0) inflationPressure += 15;

		// Determine Regime State
		let regime: MacroRegimeType;
		let rationale: string;
		let confidenceScore = 80;

		const isHighInflation = inflationPressure > 15;
		const isHighGrowth = growthScore >= 0;

		if (isHighGrowth && isHighInflation) {
			regime = "REFLATION";
			rationale = `Reflationary expansion confirmed: Solid domestic equity momentum coupled with elevated commodity/crude demand ($${crude.toFixed(1)}/bbl) and inflation (${cpi.toFixed(1)}%). Favoring cyclicals, industrial commodities, and quality equities.`;
			confidenceScore = Math.min(95, 75 + Math.abs(growthScore) / 4);
		} else if (!isHighGrowth && isHighInflation) {
			regime = "STAGFLATION";
			rationale = `Stagflationary defense actuated: High inflation/energy pressure (${cpi.toFixed(1)}% CPI, $${crude.toFixed(1)} Crude) with muted growth and FII outflows. Favoring Sovereign Gold (SGB), safe-haven commodities, and short-duration liquidity.`;
			confidenceScore = Math.min(95, 78 + Math.abs(inflationPressure) / 4);
		} else if (!isHighGrowth && !isHighInflation) {
			regime = "DEFLATION";
			rationale = `Deflationary / Growth Slowdown posture: Cooling inflation (${cpi.toFixed(1)}%) with softening demand. Yield curve compression supports AAA Corporate Debt, quality Gilt duration, and high-yield REITs.`;
			confidenceScore = Math.min(95, 74 + Math.abs(growthScore) / 4);
		} else {
			// isHighGrowth && !isHighInflation
			regime = "GOLDILOCKS";
			rationale = `Goldilocks macro equilibrium: Benign volatility (VIX ${vix.toFixed(1)}) paired with anchored inflation (${cpi.toFixed(1)}%). Broad-based equity and multi-cap compounding prioritized.`;
			confidenceScore = Math.min(96, 80 + (20 - Math.min(20, vix)));
		}

		// Penalize confidence honestly when inputs are missing/defaulted
		confidenceScore = Math.max(35, Math.round(confidenceScore - missingInputsCount * 7));

		const multipliers = REGIME_CATEGORY_MULTIPLIERS[regime];
		const overweightSegments = Object.entries(multipliers)
			.filter(([, mult]) => mult >= 1.15)
			.map(([seg]) => seg);
		const underweightSegments = Object.entries(multipliers)
			.filter(([, mult]) => mult <= 0.85)
			.map(([seg]) => seg);

		// Transition probabilities based on distance from boundaries
		const probReflation = Math.max(5, Math.round(30 + (growthScore + inflationPressure) / 4));
		const probStagflation = Math.max(5, Math.round(25 + (inflationPressure - growthScore) / 4));
		const probDeflation = Math.max(5, Math.round(20 - (growthScore + inflationPressure) / 4));
		const probGoldilocks = Math.max(5, Math.round(25 + (growthScore - inflationPressure) / 4));
		const totalProb = probReflation + probStagflation + probDeflation + probGoldilocks;

		return {
			engine_version: MACRO_REGIME_VERSION,
			calculation_timestamp: calculationTimestamp,
			regime,
			confidenceScore: Math.round(confidenceScore),
			rationale,
			categoryWeightMultipliers: multipliers,
			overweightSegments,
			underweightSegments,
			inputs_used: {
				indiaVix: vix,
				nifty50PeRatio: pe,
				gSec10YYield: gSec,
				crudeBrentUsd: crude,
				usdInrRate: usdInr,
				cpiInflationPct: cpi,
				fiiNetFlowTrend: fiiTrend,
			},
			intermediate_scores: {
				growthScore: Math.round(growthScore),
				inflationPressure: Math.round(inflationPressure),
				monetaryStress: Math.round(monetaryStress),
			},
			transitionProbability: {
				toReflation: Math.round((probReflation / totalProb) * 100),
				toStagflation: Math.round((probStagflation / totalProb) * 100),
				toDeflation: Math.round((probDeflation / totalProb) * 100),
				toGoldilocks: Math.round((probGoldilocks / totalProb) * 100),
			},
			provenance_tier: missingInputsCount === 0 ? "CALLER_SUPPLIED" : "CANONICAL_FALLBACK",
			defaulted_inputs: defaultedInputs,
			formula_applied: {
				monetaryStress: "clamp((gSec10Y - 6.5) * 35 + max(0, vix - 18) * 4, 0, 100)",
				growthScore: "PE_band + FII_flow_bias + VIX_bias - 0.4 * max(0, monetaryStress - 50)",
				inflationPressure: "CPI_band + Brent_band + USDINR_stress_band",
				regimeBoundary: "growthScore >= 0 && inflationPressure > 15 ? REFLATION : growthScore < 0 && inflationPressure > 15 ? STAGFLATION : growthScore < 0 ? DEFLATION : GOLDILOCKS",
			},
			intermediate_steps: [
				`Inputs: VIX=${vix.toFixed(1)}, G-Sec10Y=${gSec.toFixed(2)}%, Brent=$${crude.toFixed(2)}, CPI=${cpi.toFixed(2)}%, USD/INR=₹${usdInr.toFixed(2)}, FII=${fiiTrend}`,
				`Scores: monetaryStress=${Math.round(monetaryStress)}, growthScore=${Math.round(growthScore)}, inflationPressure=${Math.round(inflationPressure)}`,
				`Defaulted inputs (${missingInputsCount}/7): ${defaultedInputs.length > 0 ? defaultedInputs.join(", ") : "none"}`,
			],
			fasp_ai_disclaimer:
				"FASP-AI v1.0 Notice: Macro regime classification and category multipliers are quantitative decision support for RIA/MFD review only. Not deterministic investment advice.",
		};
	}

	private _ssotCache = new Map<string, { value: MacroRegimeClassification; expiresAt: number }>();
	private _ssotInFlight = new Map<string, Promise<MacroRegimeClassification>>();
	private readonly SSOT_CACHE_TTL_MS = 180_000; // 3 minutes
	private readonly HYSTERESIS_STATE_KEY = "macro_regime_hysteresis_state";
	private _hysteresisState: {
		regime: MacroRegimeType;
		smoothedGrowth?: number;
		smoothedInflation?: number;
		consecutiveCandidateSessions: number;
	} | null = null;

	/**
	 * Returns a read-only snapshot of the active EWMA macro regime hysteresis state.
	 *
	 * Purpose   : Expose hysteresis state (`regime`, smoothed scores, persistence count) for Admin UI telemetry.
	 * Inputs    : None
	 * Outputs   : Hysteresis state snapshot or null if not yet hydrated
	 * Edge cases: Returns a shallow copy to prevent external mutation.
	 */
	public getHysteresisSnapshot(): {
		regime: MacroRegimeType;
		smoothedGrowth?: number;
		smoothedInflation?: number;
		consecutiveCandidateSessions: number;
	} | null {
		return this._hysteresisState ? { ...this._hysteresisState } : null;
	}

	private async hydrateHysteresisState(): Promise<void> {
		if (this._hysteresisState) return;
		try {
			const [{ db }, { adminSettings }, { eq }] = await Promise.all([
				import("../../db"),
				import("@shared/schema"),
				import("drizzle-orm"),
			]);
			const rows = await db
				.select()
				.from(adminSettings)
				.where(eq(adminSettings.key, this.HYSTERESIS_STATE_KEY))
				.limit(1);
			if (rows.length > 0 && rows[0].value && typeof rows[0].value === "object") {
				const v = rows[0].value as {
					regime?: MacroRegimeType;
					smoothedGrowth?: number;
					smoothedInflation?: number;
					consecutiveCandidateSessions?: number;
				};
				if (
					v.regime &&
					["REFLATION", "STAGFLATION", "DEFLATION", "GOLDILOCKS"].includes(v.regime)
				) {
					this._hysteresisState = {
						regime: v.regime,
						smoothedGrowth: typeof v.smoothedGrowth === "number" ? v.smoothedGrowth : undefined,
						smoothedInflation: typeof v.smoothedInflation === "number" ? v.smoothedInflation : undefined,
						consecutiveCandidateSessions:
							typeof v.consecutiveCandidateSessions === "number" ? v.consecutiveCandidateSessions : 0,
					};
				}
			}
		} catch {
			// Non-fatal — proceed with fresh hysteresis state
		}
	}

	private async persistHysteresisState(): Promise<void> {
		if (!this._hysteresisState) return;
		try {
			const [{ db }, { adminSettings }, { eq }] = await Promise.all([
				import("../../db"),
				import("@shared/schema"),
				import("drizzle-orm"),
			]);
			const existing = await db
				.select({ id: adminSettings.id })
				.from(adminSettings)
				.where(eq(adminSettings.key, this.HYSTERESIS_STATE_KEY))
				.limit(1);
			if (existing.length > 0) {
				await db
					.update(adminSettings)
					.set({ value: this._hysteresisState as unknown as Record<string, unknown>, updatedAt: new Date() })
					.where(eq(adminSettings.key, this.HYSTERESIS_STATE_KEY));
			} else {
				await db.insert(adminSettings).values({
					key: this.HYSTERESIS_STATE_KEY,
					value: this._hysteresisState as unknown as Record<string, unknown>,
					description: "Persisted EWMA hysteresis state for live macro regime classification",
				});
			}
		} catch {
			// Non-fatal
		}
	}

	/**
	 * Institutional SSOT classification: automatically hydrates G-Sec 10Y, Brent Crude, USD/INR,
	 * India CPI, FII flow trend, and India VIX from `getVerifiedMacroBenchmarks("india")` so
	 * downstream engines (POTD, Quant, Advisory) never classify regimes off stale hardcoded defaults.
	 * Uses a 3-minute TTL cache with in-flight promise deduplication.
	 *
	 * @param overrides - Optional live caller-provided overrides (e.g. intraday India VIX or Nifty P/E)
	 * @returns MacroRegimeClassification tagged with exact SSOT provenance_tier
	 */
	public async classifyFromLiveSsot(
		overrides: Partial<MacroIndicatorInputs> = {},
	): Promise<MacroRegimeClassification> {
		const cacheKey = JSON.stringify(overrides);
		const cached = this._ssotCache.get(cacheKey);
		if (cached && cached.expiresAt > Date.now()) {
			return cached.value;
		}

		const inFlight = this._ssotInFlight.get(cacheKey);
		if (inFlight) return inFlight;

		const promise = (async () => {
			try {
				const [ssot, multiEx] = await Promise.all([
					getVerifiedMacroBenchmarks("india", false),
					import("../multi-exchange-market-service")
						.then(({ multiExchangeMarketService }) => multiExchangeMarketService.getMultiExchangeSnapshot())
						.catch(() => null),
				]);

				const liveVix =
					overrides.indiaVix ??
					(typeof multiEx?.data?.volatilityPulse?.indiaVix === "number" && Number.isFinite(multiEx.data.volatilityPulse.indiaVix)
						? multiEx.data.volatilityPulse.indiaVix
						: undefined);

				const fiiTrend: MacroIndicatorInputs["fiiNetFlowTrend"] =
					overrides.fiiNetFlowTrend ??
					(ssot.fiiNetCr !== null
						? ssot.fiiNetCr > 300
							? "INFLOW"
							: ssot.fiiNetCr < -300
								? "OUTFLOW"
								: "NEUTRAL"
						: "NEUTRAL");

				const classification = this.classify({
					indiaVix: liveVix,
					nifty50PeRatio: overrides.nifty50PeRatio,
					gSec10YYield: overrides.gSec10YYield ?? ssot.gsec10YYield,
					crudeBrentUsd: overrides.crudeBrentUsd ?? ssot.brentCrudeUsd,
					usdInrRate: overrides.usdInrRate ?? ssot.usdInr,
					cpiInflationPct: overrides.cpiInflationPct ?? ssot.indiaCpi,
					fiiNetFlowTrend: fiiTrend,
				});

				let result: MacroRegimeClassification = {
					...classification,
					provenance_tier: ssot.provenanceTier,
				};

				const isLiveEvaluation = Object.keys(overrides).every((k) => k === "indiaVix");
				if (isLiveEvaluation) {
					await this.hydrateHysteresisState();
					const candidateGrowth = classification.intermediate_scores?.growthScore ?? 0;
					const candidateInflation = classification.intermediate_scores?.inflationPressure ?? 0;
					const effectiveVix = classification.inputs_used?.indiaVix ?? liveVix ?? 14.5;

					if (this._hysteresisState) {
						const decision = evaluateMacroHysteresis({
							candidateRegime: classification.regime,
							previousRegime: this._hysteresisState.regime,
							growthScore: candidateGrowth,
							inflationPressure: candidateInflation,
							indiaVix: effectiveVix,
							previousSmoothedGrowth: this._hysteresisState.smoothedGrowth,
							previousSmoothedInflation: this._hysteresisState.smoothedInflation,
							consecutiveCandidateSessions: this._hysteresisState.consecutiveCandidateSessions,
						});

						const effectiveMultipliers = REGIME_CATEGORY_MULTIPLIERS[decision.effectiveRegime];
						result = {
							...result,
							regime: decision.effectiveRegime,
							categoryWeightMultipliers: effectiveMultipliers,
							overweightSegments: Object.entries(effectiveMultipliers)
								.filter(([, mult]) => mult >= 1.15)
								.map(([seg]) => seg),
							underweightSegments: Object.entries(effectiveMultipliers)
								.filter(([, mult]) => mult <= 0.85)
								.map(([seg]) => seg),
							rationale: `${result.rationale} [Hysteresis: ${decision.reason}]`,
						};

						this._hysteresisState = {
							regime: decision.effectiveRegime,
							smoothedGrowth: decision.smoothedGrowthScore,
							smoothedInflation: decision.smoothedInflationPressure,
							consecutiveCandidateSessions: decision.consecutiveCandidateSessions,
						};
					} else {
						this._hysteresisState = {
							regime: classification.regime,
							smoothedGrowth: candidateGrowth,
							smoothedInflation: candidateInflation,
							consecutiveCandidateSessions: 0,
						};
					}
					await this.persistHysteresisState();
				}

				if (this._ssotCache.size >= 32) {
					const firstKey = this._ssotCache.keys().next().value;
					if (firstKey !== undefined) this._ssotCache.delete(firstKey);
				}
				this._ssotCache.set(cacheKey, {
					value: result,
					expiresAt: Date.now() + this.SSOT_CACHE_TTL_MS,
				});
				return result;
			} catch (err: any) {
				logger.warn("[MacroRegimeClassifier] SSOT hydration warning, using deterministic fallback", {
					error: err?.message,
				});
				return this.classify(overrides);
			} finally {
				this._ssotInFlight.delete(cacheKey);
			}
		})();

		this._ssotInFlight.set(cacheKey, promise);
		return promise;
	}
}

export const macroRegimeClassifier = new MacroRegimeClassifier();
