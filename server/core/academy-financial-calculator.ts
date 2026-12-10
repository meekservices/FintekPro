/**
 * FintekPro Academy — Deterministic Financial Exam Calculator Core
 *
 * Pure, deterministic financial calculation engine supporting CFP® India,
 * FRM® Part 1, CFA® Level 1, and NISM quantitative problem-solving.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Same input -> same output ALWAYS (zero randomness)
 * - Every output includes engine_version, calculation_timestamp, inputs_used,
 *   formula_applied, and intermediate_steps (explainability layer)
 */

export const ACADEMY_CALCULATOR_VERSION = "academy-fin-calc-v1.0.0";

export interface CalculatorExplainability<TInputs, TResult> {
	engine_version: string;
	calculation_timestamp: string;
	calculator_type: "tvm" | "bond_duration" | "parametric_var" | "portfolio_ratios";
	inputs_used: TInputs;
	formula_applied: string;
	intermediate_steps: string[];
	result: TResult;
}

export interface TvmInputs {
	solveFor: "fv" | "pv" | "pmt";
	ratePctPerPeriod: number;
	periods: number;
	pv?: number;
	fv?: number;
	pmt?: number;
	annuityDue?: boolean;
}

export interface TvmResult {
	solvedField: "fv" | "pv" | "pmt";
	value: number;
	effectiveTotalContributions: number;
	impliedInterestComponent: number;
}

export interface BondDurationInputs {
	faceValue: number;
	couponRatePct: number;
	ytmPct: number;
	yearsToMaturity: number;
	frequency?: 1 | 2;
	yieldShockBps?: number;
}

export interface BondDurationResult {
	cleanPrice: number;
	macaulayDurationYears: number;
	modifiedDurationYears: number;
	convexity: number;
	dollarDurationPer100Bps: number;
	estimatedPriceChangePct: number;
	estimatedNewPrice: number;
}

export interface ParametricVarInputs {
	portfolioValue: number;
	annualVolatilityPct: number;
	annualExpectedReturnPct?: number;
	confidenceLevel: 95 | 99;
	horizonDays: number;
	tradingDaysPerYear?: number;
}

export interface ParametricVarResult {
	zScore: number;
	horizonVolatilityPct: number;
	horizonMeanReturnPct: number;
	varAmount: number;
	varPct: number;
	expectedShortfallAmount: number;
	expectedShortfallPct: number;
}

export interface PortfolioRatiosInputs {
	portfolioReturnPct: number;
	riskFreeRatePct: number;
	marketReturnPct: number;
	portfolioStdDevPct: number;
	portfolioBeta: number;
}

export interface PortfolioRatiosResult {
	capmExpectedReturnPct: number;
	jensensAlphaPct: number;
	sharpeRatio: number;
	treynorRatioPct: number;
	equityRiskPremiumPct: number;
}

function round(val: number, decimals = 4): number {
	const factor = 10 ** decimals;
	return Math.round((val + Number.EPSILON) * factor) / factor;
}

/**
 * Deterministic Time Value of Money (TVM) solver modeled after BA II Plus / HP 12C.
 *
 * Purpose: Solve FV, PV, or PMT for retirement corpus, SIP goals, and annuity problems.
 * Inputs: solveFor, ratePctPerPeriod, periods, optional pv/fv/pmt and annuityDue flag.
 * Outputs: Deterministic solved value with step-by-step formula explainability.
 * Edge cases: Handles 0% interest rate cleanly without division by zero; validates periods > 0.
 */
export function calculateTvm(
	inputs: TvmInputs,
): CalculatorExplainability<TvmInputs, TvmResult> {
	const r = inputs.ratePctPerPeriod / 100;
	const n = Math.max(1, Math.floor(inputs.periods));
	const pv = inputs.pv ?? 0;
	const fv = inputs.fv ?? 0;
	const pmt = inputs.pmt ?? 0;
	const dueMultiplier = inputs.annuityDue ? 1 + r : 1;
	const steps: string[] = [];

	let solved = 0;
	let formula = "";

	if (inputs.solveFor === "fv") {
		if (Math.abs(r) < 1e-12) {
			solved = pv + pmt * n;
			formula = "FV = PV + PMT × n (zero-rate case)";
			steps.push(`r = 0%, n = ${n}`);
			steps.push(`FV = ${pv} + ${pmt} × ${n} = ${round(solved, 2)}`);
		} else {
			const compoundFactor = (1 + r) ** n;
			const annuityFactor = ((compoundFactor - 1) / r) * dueMultiplier;
			solved = pv * compoundFactor + pmt * annuityFactor;
			formula = inputs.annuityDue
				? "FV = PV(1+r)^n + PMT × [((1+r)^n − 1) / r] × (1+r)"
				: "FV = PV(1+r)^n + PMT × [((1+r)^n − 1) / r]";
			steps.push(`Compounding factor (1 + ${round(r, 6)})^${n} = ${round(compoundFactor, 6)}`);
			steps.push(`Annuity FV factor = ${round(annuityFactor, 6)}`);
			steps.push(
				`FV = ${round(pv * compoundFactor, 2)} + ${round(pmt * annuityFactor, 2)} = ${round(solved, 2)}`,
			);
		}
		const totalContrib = pv + pmt * n;
		return {
			engine_version: ACADEMY_CALCULATOR_VERSION,
			calculation_timestamp: new Date().toISOString(),
			calculator_type: "tvm",
			inputs_used: inputs,
			formula_applied: formula,
			intermediate_steps: steps,
			result: {
				solvedField: "fv",
				value: round(solved, 2),
				effectiveTotalContributions: round(totalContrib, 2),
				impliedInterestComponent: round(solved - totalContrib, 2),
			},
		};
	}

	if (inputs.solveFor === "pv") {
		if (Math.abs(r) < 1e-12) {
			solved = fv + pmt * n;
			formula = "PV = FV + PMT × n (zero-rate case)";
			steps.push(`r = 0%, n = ${n} → PV = ${round(solved, 2)}`);
		} else {
			const discountFactor = (1 + r) ** -n;
			const pvAnnuityFactor = ((1 - discountFactor) / r) * dueMultiplier;
			solved = fv * discountFactor + pmt * pvAnnuityFactor;
			formula = inputs.annuityDue
				? "PV = FV/(1+r)^n + PMT × [(1 − (1+r)^−n) / r] × (1+r)"
				: "PV = FV/(1+r)^n + PMT × [(1 − (1+r)^−n) / r]";
			steps.push(`Discount factor (1 + ${round(r, 6)})^-${n} = ${round(discountFactor, 6)}`);
			steps.push(`Annuity PV factor = ${round(pvAnnuityFactor, 6)}`);
			steps.push(
				`PV = ${round(fv * discountFactor, 2)} + ${round(pmt * pvAnnuityFactor, 2)} = ${round(solved, 2)}`,
			);
		}
		const totalCashflows = fv + pmt * n;
		return {
			engine_version: ACADEMY_CALCULATOR_VERSION,
			calculation_timestamp: new Date().toISOString(),
			calculator_type: "tvm",
			inputs_used: inputs,
			formula_applied: formula,
			intermediate_steps: steps,
			result: {
				solvedField: "pv",
				value: round(solved, 2),
				effectiveTotalContributions: round(totalCashflows, 2),
				impliedInterestComponent: round(totalCashflows - solved, 2),
			},
		};
	}

	// solveFor === "pmt": periodic payment required to reach target FV given starting PV
	if (Math.abs(r) < 1e-12) {
		solved = (fv - pv) / n;
		formula = "PMT = (FV − PV) / n (zero-rate case)";
		steps.push(`r = 0%, n = ${n} → PMT = (${fv} − ${pv}) / ${n} = ${round(solved, 2)}`);
	} else {
		const compoundFactor = (1 + r) ** n;
		const residualFv = fv - pv * compoundFactor;
		const annuityFactor = ((compoundFactor - 1) / r) * dueMultiplier;
		solved = residualFv / annuityFactor;
		formula = inputs.annuityDue
			? "PMT = (FV − PV(1+r)^n) / ([((1+r)^n − 1) / r] × (1+r))"
			: "PMT = (FV − PV(1+r)^n) / [((1+r)^n − 1) / r]";
		steps.push(`Compounded starting PV = ${round(pv * compoundFactor, 2)}`);
		steps.push(`Residual target FV from periodic payments = ${round(residualFv, 2)}`);
		steps.push(`Annuity FV factor = ${round(annuityFactor, 6)} → PMT = ${round(solved, 2)}`);
	}

	const totalContrib = pv + solved * n;
	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "tvm",
		inputs_used: inputs,
		formula_applied: formula,
		intermediate_steps: steps,
		result: {
			solvedField: "pmt",
			value: round(solved, 2),
			effectiveTotalContributions: round(totalContrib, 2),
			impliedInterestComponent: round(fv - totalContrib, 2),
		},
	};
}

/**
 * Deterministic Fixed-Income Bond Pricing, Macaulay/Modified Duration & Convexity Engine.
 *
 * Purpose: Price coupon bonds and estimate yield-shock P&L for FRM® Book 4, CFA® Fixed Income & NISM IV.
 * Inputs: faceValue, couponRatePct, ytmPct, yearsToMaturity, frequency (1 or 2), optional yieldShockBps.
 * Outputs: Clean price, Macaulay Duration, Modified Duration, Convexity & Taylor-series ΔP estimate.
 * Edge cases: Guards against zero/negative price or maturity; supports zero-coupon bonds (couponRatePct = 0).
 */
export function calculateBondDuration(
	inputs: BondDurationInputs,
): CalculatorExplainability<BondDurationInputs, BondDurationResult> {
	const freq = inputs.frequency ?? 2;
	const totalPeriods = Math.max(1, Math.round(inputs.yearsToMaturity * freq));
	const yPerPeriod = inputs.ytmPct / 100 / freq;
	const couponPerPeriod = (inputs.faceValue * (inputs.couponRatePct / 100)) / freq;
	const shockBps = inputs.yieldShockBps ?? 100;
	const dy = shockBps / 10000;

	let price = 0;
	let weightedTime = 0;
	let convexitySum = 0;

	for (let t = 1; t <= totalPeriods; t++) {
		const cf = t === totalPeriods ? couponPerPeriod + inputs.faceValue : couponPerPeriod;
		const pvCf = cf / (1 + yPerPeriod) ** t;
		price += pvCf;
		weightedTime += (t / freq) * pvCf;
		convexitySum += (t * (t + 1) * pvCf) / ((1 + yPerPeriod) ** 2 * freq ** 2);
	}

	const safePrice = Math.max(price, 1e-9);
	const macDur = weightedTime / safePrice;
	const modDur = macDur / (1 + yPerPeriod);
	const convexity = convexitySum / safePrice;
	const estDeltaPct = (-modDur * dy + 0.5 * convexity * dy * dy) * 100;
	const estNewPrice = safePrice * (1 + estDeltaPct / 100);
	const dollarDuration100Bps = safePrice * modDur * 0.01;

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "bond_duration",
		inputs_used: inputs,
		formula_applied:
			"ModDur = MacDur / (1 + y/m); ΔP/P ≈ −ModDur × Δy + 0.5 × Convexity × (Δy)²",
		intermediate_steps: [
			`Periods N = ${totalPeriods} (m = ${freq}), periodic coupon = ${round(couponPerPeriod, 2)}, periodic yield = ${round(yPerPeriod * 100, 4)}%`,
			`Bond Price P = ${round(safePrice, 4)}`,
			`Macaulay Duration = ${round(macDur, 4)} yrs → Modified Duration = ${round(modDur, 4)} yrs`,
			`Annualized Convexity = ${round(convexity, 4)}`,
			`For Δy = ${shockBps} bps (${round(dy * 100, 2)}%): ΔP/P ≈ ${round(estDeltaPct, 4)}% → New Price ≈ ${round(estNewPrice, 2)}`,
		],
		result: {
			cleanPrice: round(safePrice, 2),
			macaulayDurationYears: round(macDur, 4),
			modifiedDurationYears: round(modDur, 4),
			convexity: round(convexity, 4),
			dollarDurationPer100Bps: round(dollarDuration100Bps, 2),
			estimatedPriceChangePct: round(estDeltaPct, 4),
			estimatedNewPrice: round(estNewPrice, 2),
		},
	};
}

/**
 * Deterministic Parametric Normal Value-at-Risk (VaR) & Expected Shortfall (ES / CVaR) Engine.
 *
 * Purpose: Core GARP FRM® Part 1 Book 4 market risk computation with exact Normal ES scaling.
 * Inputs: portfolioValue, annualVolatilityPct, optional annualExpectedReturnPct, confidenceLevel (95|99), horizonDays.
 * Outputs: Z-score, horizon vol, VaR amount/%, and Expected Shortfall amount/%.
 * Edge cases: Clamps horizonDays >= 1 and tradingDaysPerYear >= 1; uses exact standard Normal PDF φ(z)/(1−α).
 */
export function calculateParametricVar(
	inputs: ParametricVarInputs,
): CalculatorExplainability<ParametricVarInputs, ParametricVarResult> {
	const tradingDays = Math.max(1, Math.floor(inputs.tradingDaysPerYear ?? 252));
	const horizon = Math.max(1, Math.floor(inputs.horizonDays));
	const zScore = inputs.confidenceLevel === 99 ? 2.326348 : 1.644854;
	const alphaTail = inputs.confidenceLevel === 99 ? 0.01 : 0.05;
	// Standard Normal density φ(z) = exp(-z²/2) / sqrt(2π)
	const phiZ = Math.exp(-0.5 * zScore * zScore) / Math.sqrt(2 * Math.PI);
	const esMultiplier = phiZ / alphaTail;

	const sigmaAnnual = inputs.annualVolatilityPct / 100;
	const muAnnual = (inputs.annualExpectedReturnPct ?? 0) / 100;
	const timeFraction = horizon / tradingDays;
	const sigmaHorizon = sigmaAnnual * Math.sqrt(timeFraction);
	const muHorizon = muAnnual * timeFraction;

	const varPctDec = Math.max(0, zScore * sigmaHorizon - muHorizon);
	const esPctDec = Math.max(0, esMultiplier * sigmaHorizon - muHorizon);

	const varAmount = inputs.portfolioValue * varPctDec;
	const esAmount = inputs.portfolioValue * esPctDec;

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "parametric_var",
		inputs_used: inputs,
		formula_applied:
			"VaR = V × (z_α × σ_h − μ_h); ES = V × ([φ(z_α)/(1−α)] × σ_h − μ_h), where σ_h = σ_ann × √(T/252)",
		intermediate_steps: [
			`Confidence = ${inputs.confidenceLevel}% → z_α = ${round(zScore, 4)}, ES Normal multiplier φ(z)/(1−α) = ${round(esMultiplier, 4)}`,
			`Horizon T = ${horizon}d / ${tradingDays}d → σ_h = ${round(sigmaHorizon * 100, 4)}%, μ_h = ${round(muHorizon * 100, 4)}%`,
			`VaR(${inputs.confidenceLevel}%, ${horizon}d) = ${round(varPctDec * 100, 4)}% = ${round(varAmount, 2)}`,
			`Expected Shortfall(${inputs.confidenceLevel}%, ${horizon}d) = ${round(esPctDec * 100, 4)}% = ${round(esAmount, 2)}`,
		],
		result: {
			zScore: round(zScore, 4),
			horizonVolatilityPct: round(sigmaHorizon * 100, 4),
			horizonMeanReturnPct: round(muHorizon * 100, 4),
			varAmount: round(varAmount, 2),
			varPct: round(varPctDec * 100, 4),
			expectedShortfallAmount: round(esAmount, 2),
			expectedShortfallPct: round(esPctDec * 100, 4),
		},
	};
}

/**
 * Deterministic CAPM Expected Return, Jensen's Alpha, Sharpe & Treynor Ratios Engine.
 *
 * Purpose: Core performance attribution engine for CFP®-1, FRM® Book 1 & CFA® Portfolio Management.
 * Inputs: portfolioReturnPct, riskFreeRatePct, marketReturnPct, portfolioStdDevPct, portfolioBeta.
 * Outputs: CAPM expected return, Jensen's Alpha, Sharpe Ratio, Treynor Ratio & Equity Risk Premium.
 * Edge cases: Guards against zero stdDev or zero beta without returning Infinity/NaN.
 */
export function calculatePortfolioRatios(
	inputs: PortfolioRatiosInputs,
): CalculatorExplainability<PortfolioRatiosInputs, PortfolioRatiosResult> {
	const erp = inputs.marketReturnPct - inputs.riskFreeRatePct;
	const capmExpected = inputs.riskFreeRatePct + inputs.portfolioBeta * erp;
	const jensensAlpha = inputs.portfolioReturnPct - capmExpected;
	const excessReturn = inputs.portfolioReturnPct - inputs.riskFreeRatePct;
	const sharpe =
		Math.abs(inputs.portfolioStdDevPct) > 1e-9
			? excessReturn / inputs.portfolioStdDevPct
			: 0;
	const treynor =
		Math.abs(inputs.portfolioBeta) > 1e-9
			? excessReturn / inputs.portfolioBeta
			: 0;

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "portfolio_ratios",
		inputs_used: inputs,
		formula_applied:
			"E(Rp) = Rf + β(Rm − Rf); α = Rp − E(Rp); Sharpe = (Rp − Rf)/σp; Treynor = (Rp − Rf)/β",
		intermediate_steps: [
			`Equity Risk Premium (Rm − Rf) = ${inputs.marketReturnPct}% − ${inputs.riskFreeRatePct}% = ${round(erp, 4)}%`,
			`CAPM Expected Return = ${inputs.riskFreeRatePct}% + ${inputs.portfolioBeta} × ${round(erp, 4)}% = ${round(capmExpected, 4)}%`,
			`Jensen's Alpha = ${inputs.portfolioReturnPct}% − ${round(capmExpected, 4)}% = ${round(jensensAlpha, 4)}%`,
			`Sharpe Ratio = ${round(excessReturn, 4)}% / ${inputs.portfolioStdDevPct}% = ${round(sharpe, 4)}`,
			`Treynor Ratio = ${round(excessReturn, 4)}% / ${inputs.portfolioBeta} = ${round(treynor, 4)}%`,
		],
		result: {
			capmExpectedReturnPct: round(capmExpected, 4),
			jensensAlphaPct: round(jensensAlpha, 4),
			sharpeRatio: round(sharpe, 4),
			treynorRatioPct: round(treynor, 4),
			equityRiskPremiumPct: round(erp, 4),
		},
	};
}
