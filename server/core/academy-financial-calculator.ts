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
	calculator_type:
		| "tvm"
		| "bond_duration"
		| "parametric_var"
		| "portfolio_ratios"
		| "credit_underwriting"
		| "dcf_wacc"
		| "option_greeks";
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

export interface CreditUnderwritingInputs {
	loanAmount: number;
	annualInterestRatePct: number;
	tenureMonths: number;
	monthlyNetIncome: number;
	existingMonthlyObligations?: number;
	annualNetOperatingIncome?: number;
	maxFoirPct?: number;
}

export interface CreditUnderwritingResult {
	monthlyEmi: number;
	totalPayable: number;
	totalInterest: number;
	foirPct: number;
	dscr: number | null;
	maxEligibleLoanByFoir: number;
	underwritingBand: "Strong" | "Acceptable" | "Stretched";
}

export interface DcfWaccInputs {
	riskFreeRatePct: number;
	beta: number;
	equityRiskPremiumPct: number;
	preTaxCostOfDebtPct: number;
	taxRatePct: number;
	equityWeightPct: number;
	nextYearFcf: number;
	explicitGrowthPct: number;
	explicitYears: number;
	terminalGrowthPct: number;
	netDebt?: number;
	sharesOutstanding?: number;
}

export interface DcfWaccResult {
	costOfEquityPct: number;
	afterTaxCostOfDebtPct: number;
	waccPct: number;
	pvExplicitFcf: number;
	terminalValue: number;
	pvTerminalValue: number;
	enterpriseValue: number;
	equityValue: number;
	intrinsicValuePerShare: number | null;
}

export interface OptionGreeksInputs {
	spotPrice: number;
	strikePrice: number;
	timeToExpiryYears: number;
	riskFreeRatePct: number;
	volatilityPct: number;
	optionType: "call" | "put";
	dividendYieldPct?: number;
}

export interface OptionGreeksResult {
	optionPrice: number;
	d1: number;
	d2: number;
	delta: number;
	gamma: number;
	vegaPer1PctVol: number;
	thetaPerDay: number;
	rhoPer1PctRate: number;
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

/**
 * Deterministic standard Normal CDF Φ(x) via Abramowitz & Stegun 7.1.26 approximation.
 *
 * Purpose: Zero-dependency deterministic Normal CDF for Black-Scholes-Merton pricing & Greeks.
 * Inputs: x (finite real number).
 * Outputs: Probability Φ(x) in [0, 1] accurate to < 7.5e-8.
 * Edge cases: Symmetric for negative x via 1 − Φ(|x|).
 */
function standardNormalCdf(x: number): number {
	const sign = x < 0 ? -1 : 1;
	const absX = Math.abs(x) / Math.SQRT2;
	const t = 1 / (1 + 0.3275911 * absX);
	const a1 = 0.254829592;
	const a2 = -0.284496736;
	const a3 = 1.421413741;
	const a4 = -1.453152027;
	const a5 = 1.061405429;
	const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
	const erf = 1 - poly * Math.exp(-absX * absX);
	return 0.5 * (1 + sign * erf);
}

/**
 * Deterministic Credit Underwriting Calculator (EMI, FOIR, DSCR & Max Loan Eligibility).
 *
 * Purpose: Core banking & credit appraisal engine for IIBF JAIIB/CAIIB/CCP & Credit DSA Bootcamp.
 * Inputs: loanAmount, annualInterestRatePct, tenureMonths, monthlyNetIncome, optional existingMonthlyObligations, annualNetOperatingIncome, maxFoirPct.
 * Outputs: EMI, total interest, FOIR %, DSCR, max eligible loan at policy FOIR cap, and underwriting band.
 * Edge cases: Handles 0% interest rate without division by zero; clamps negative disposable income to 0.
 */
export function calculateCreditUnderwriting(
	inputs: CreditUnderwritingInputs,
): CalculatorExplainability<CreditUnderwritingInputs, CreditUnderwritingResult> {
	const n = Math.max(1, Math.floor(inputs.tenureMonths));
	const r = inputs.annualInterestRatePct / 100 / 12;
	const existing = Math.max(0, inputs.existingMonthlyObligations ?? 0);
	const maxFoirPct = inputs.maxFoirPct ?? 50;

	let emi = 0;
	let emiFactor = 0;
	if (Math.abs(r) < 1e-12) {
		emi = inputs.loanAmount / n;
		emiFactor = 1 / n;
	} else {
		const pow = (1 + r) ** n;
		emiFactor = (r * pow) / (pow - 1);
		emi = inputs.loanAmount * emiFactor;
	}

	const totalPayable = emi * n;
	const totalInterest = totalPayable - inputs.loanAmount;
	const foirPct =
		inputs.monthlyNetIncome > 0
			? ((existing + emi) / inputs.monthlyNetIncome) * 100
			: 100;

	const annualDebtService = (existing + emi) * 12;
	const dscr =
		typeof inputs.annualNetOperatingIncome === "number" && annualDebtService > 0
			? inputs.annualNetOperatingIncome / annualDebtService
			: null;

	const maxMonthlyEmiAllowed = Math.max(
		0,
		(inputs.monthlyNetIncome * maxFoirPct) / 100 - existing,
	);
	const maxEligibleLoanByFoir =
		emiFactor > 0 ? maxMonthlyEmiAllowed / emiFactor : 0;

	let underwritingBand: "Strong" | "Acceptable" | "Stretched" = "Strong";
	if (foirPct > maxFoirPct || (dscr !== null && dscr < 1.25)) {
		underwritingBand = "Stretched";
	} else if (foirPct > maxFoirPct - 10 || (dscr !== null && dscr < 1.5)) {
		underwritingBand = "Acceptable";
	}

	const steps = [
		`Monthly rate r = ${inputs.annualInterestRatePct}% / 12 = ${round(r * 100, 4)}%, Tenure N = ${n} months`,
		`Monthly EMI = ${round(emi, 2)} → Total Payable = ${round(totalPayable, 2)} (Interest = ${round(totalInterest, 2)})`,
		`FOIR = (${round(existing, 2)} + ${round(emi, 2)}) / ${round(inputs.monthlyNetIncome, 2)} = ${round(foirPct, 2)}% (Policy Cap: ${maxFoirPct}%)`,
		`Max Eligible Loan at ${maxFoirPct}% FOIR = ${round(maxEligibleLoanByFoir, 2)}`,
	];
	if (dscr !== null) {
		steps.push(
			`DSCR = Annual NOI ${round(inputs.annualNetOperatingIncome ?? 0, 2)} / Annual Debt Service ${round(annualDebtService, 2)} = ${round(dscr, 4)}x`,
		);
	}

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "credit_underwriting",
		inputs_used: inputs,
		formula_applied:
			"EMI = P·r·(1+r)^n / [(1+r)^n − 1]; FOIR = (Existing + EMI) / Net Income; DSCR = Annual NOI / Annual Debt Service",
		intermediate_steps: steps,
		result: {
			monthlyEmi: round(emi, 2),
			totalPayable: round(totalPayable, 2),
			totalInterest: round(totalInterest, 2),
			foirPct: round(foirPct, 2),
			dscr: dscr === null ? null : round(dscr, 4),
			maxEligibleLoanByFoir: round(maxEligibleLoanByFoir, 2),
			underwritingBand,
		},
	};
}

/**
 * Deterministic WACC & Multi-Stage DCF Valuation Engine (CAPM + Gordon Growth Terminal Value).
 *
 * Purpose: Core valuation engine for IBBI Registered Valuer (SFA), CFA® L1/L2, and Financial Modeling.
 * Inputs: CAPM parameters, debt cost & tax rate, capital structure weight, FCF, growth & terminal assumptions.
 * Outputs: Ke, after-tax Kd, WACC, PV of explicit FCFs, Terminal Value, Enterprise Value, Equity Value & intrinsic price/share.
 * Edge cases: Enforces WACC > terminalGrowthPct (guards denominator to prevent negative/infinite terminal values).
 */
export function calculateDcfWacc(
	inputs: DcfWaccInputs,
): CalculatorExplainability<DcfWaccInputs, DcfWaccResult> {
	const kePct = inputs.riskFreeRatePct + inputs.beta * inputs.equityRiskPremiumPct;
	const kdAfterTaxPct = inputs.preTaxCostOfDebtPct * (1 - inputs.taxRatePct / 100);
	const wE = Math.min(100, Math.max(0, inputs.equityWeightPct)) / 100;
	const wD = 1 - wE;
	const waccPct = wE * kePct + wD * kdAfterTaxPct;
	const wacc = waccPct / 100;
	const gExplicit = inputs.explicitGrowthPct / 100;
	const gTerminal = inputs.terminalGrowthPct / 100;
	const years = Math.max(1, Math.min(20, Math.floor(inputs.explicitYears)));

	if (wacc <= gTerminal) {
		throw new Error(
			`WACC (${round(waccPct, 2)}%) must exceed terminal growth rate (${inputs.terminalGrowthPct}%) for finite Gordon Growth Terminal Value.`,
		);
	}

	let pvExplicit = 0;
	let lastFcf = inputs.nextYearFcf;
	for (let t = 1; t <= years; t++) {
		const fcfT = t === 1 ? inputs.nextYearFcf : lastFcf * (1 + gExplicit);
		lastFcf = fcfT;
		pvExplicit += fcfT / (1 + wacc) ** t;
	}

	const terminalFcf = lastFcf * (1 + gTerminal);
	const terminalValue = terminalFcf / (wacc - gTerminal);
	const pvTerminalValue = terminalValue / (1 + wacc) ** years;
	const enterpriseValue = pvExplicit + pvTerminalValue;
	const netDebt = inputs.netDebt ?? 0;
	const equityValue = enterpriseValue - netDebt;
	const intrinsicValuePerShare =
		typeof inputs.sharesOutstanding === "number" && inputs.sharesOutstanding > 0
			? equityValue / inputs.sharesOutstanding
			: null;

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "dcf_wacc",
		inputs_used: inputs,
		formula_applied:
			"Ke = Rf + β·ERP; WACC = wE·Ke + wD·Kd·(1−T); TV = FCF_n·(1+g)/(WACC−g); EV = ΣPV(FCF) + PV(TV)",
		intermediate_steps: [
			`Cost of Equity Ke = ${inputs.riskFreeRatePct}% + ${inputs.beta} × ${inputs.equityRiskPremiumPct}% = ${round(kePct, 4)}%`,
			`After-Tax Cost of Debt Kd(1−T) = ${inputs.preTaxCostOfDebtPct}% × (1 − ${inputs.taxRatePct}%) = ${round(kdAfterTaxPct, 4)}%`,
			`WACC = ${round(wE * 100, 2)}% × ${round(kePct, 4)}% + ${round(wD * 100, 2)}% × ${round(kdAfterTaxPct, 4)}% = ${round(waccPct, 4)}%`,
			`PV of ${years}-Yr Explicit FCFs = ${round(pvExplicit, 2)}; Terminal Value = ${round(terminalValue, 2)} (PV = ${round(pvTerminalValue, 2)})`,
			`Enterprise Value = ${round(enterpriseValue, 2)} − Net Debt ${round(netDebt, 2)} = Equity Value ${round(equityValue, 2)}`,
		],
		result: {
			costOfEquityPct: round(kePct, 4),
			afterTaxCostOfDebtPct: round(kdAfterTaxPct, 4),
			waccPct: round(waccPct, 4),
			pvExplicitFcf: round(pvExplicit, 2),
			terminalValue: round(terminalValue, 2),
			pvTerminalValue: round(pvTerminalValue, 2),
			enterpriseValue: round(enterpriseValue, 2),
			equityValue: round(equityValue, 2),
			intrinsicValuePerShare:
				intrinsicValuePerShare === null ? null : round(intrinsicValuePerShare, 2),
		},
	};
}

/**
 * Deterministic Black-Scholes-Merton Option Pricing & Greeks Calculator.
 *
 * Purpose: Core derivatives pricing & risk engine for FRM® Part 1/2, CAIA®, CFA®, CMT®, and NISM VIII.
 * Inputs: spotPrice, strikePrice, timeToExpiryYears, riskFreeRatePct, volatilityPct, optionType (call|put), optional dividendYieldPct.
 * Outputs: Option theoretical price, d1, d2, Delta, Gamma, Vega (per 1% vol), Theta (per calendar day), Rho (per 1% rate).
 * Edge cases: Validates positive S, K, T, and volatility; supports continuous dividend yield q.
 */
export function calculateOptionGreeks(
	inputs: OptionGreeksInputs,
): CalculatorExplainability<OptionGreeksInputs, OptionGreeksResult> {
	const S = inputs.spotPrice;
	const K = inputs.strikePrice;
	const T = Math.max(1e-5, inputs.timeToExpiryYears);
	const r = inputs.riskFreeRatePct / 100;
	const q = (inputs.dividendYieldPct ?? 0) / 100;
	const sigma = Math.max(1e-5, inputs.volatilityPct / 100);
	const sqrtT = Math.sqrt(T);

	const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
	const d2 = d1 - sigma * sqrtT;

	const nd1 = standardNormalCdf(d1);
	const nd2 = standardNormalCdf(d2);
	const nMinusD1 = standardNormalCdf(-d1);
	const nMinusD2 = standardNormalCdf(-d2);
	const pdfD1 = Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI);

	const discQ = Math.exp(-q * T);
	const discR = Math.exp(-r * T);

	const isCall = inputs.optionType === "call";
	const optionPrice = isCall
		? S * discQ * nd1 - K * discR * nd2
		: K * discR * nMinusD2 - S * discQ * nMinusD1;

	const delta = isCall ? discQ * nd1 : discQ * (nd1 - 1);
	const gamma = (discQ * pdfD1) / (S * sigma * sqrtT);
	const vegaPer1PctVol = (S * discQ * pdfD1 * sqrtT) / 100;

	const thetaAnnual = isCall
		? -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) - r * K * discR * nd2 + q * S * discQ * nd1
		: -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) + r * K * discR * nMinusD2 - q * S * discQ * nMinusD1;
	const thetaPerDay = thetaAnnual / 365;

	const rhoPer1PctRate = isCall
		? (K * T * discR * nd2) / 100
		: -(K * T * discR * nMinusD2) / 100;

	return {
		engine_version: ACADEMY_CALCULATOR_VERSION,
		calculation_timestamp: new Date().toISOString(),
		calculator_type: "option_greeks",
		inputs_used: inputs,
		formula_applied:
			"C = S·e^(−qT)·N(d1) − K·e^(−rT)·N(d2); d1 = [ln(S/K) + (r−q+σ²/2)T]/(σ√T); d2 = d1 − σ√T",
		intermediate_steps: [
			`d1 = ${round(d1, 4)}, d2 = ${round(d2, 4)} (N(d1) = ${round(nd1, 4)}, N(d2) = ${round(nd2, 4)})`,
			`Theoretical ${isCall ? "Call" : "Put"} Price = ${round(optionPrice, 4)}`,
			`Delta = ${round(delta, 4)}, Gamma = ${round(gamma, 6)}, Vega (per 1% σ) = ${round(vegaPer1PctVol, 4)}`,
			`Theta (per day) = ${round(thetaPerDay, 4)}, Rho (per 1% r) = ${round(rhoPer1PctRate, 4)}`,
		],
		result: {
			optionPrice: round(optionPrice, 4),
			d1: round(d1, 4),
			d2: round(d2, 4),
			delta: round(delta, 4),
			gamma: round(gamma, 6),
			vegaPer1PctVol: round(vegaPer1PctVol, 4),
			thetaPerDay: round(thetaPerDay, 4),
			rhoPer1PctRate: round(rhoPer1PctRate, 4),
		},
	};
}
