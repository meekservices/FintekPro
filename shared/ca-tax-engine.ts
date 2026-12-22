/**
 * Canonical Shared CA Income Tax Computation Engine
 *
 * Pure, deterministic TypeScript module shared by server (`ca-case-service.ts`)
 * and client (`case-workspace-drawer.tsx`) so live previews always match
 * persisted server calculations 1-for-1.
 *
 * Statutory coverage:
 * - Finance Act 2025 (AY 2026-27+ / Tax Year 2026-27): New Regime slabs ₹4L–₹24L,
 *   § 87A rebate up to ₹60,000 for normal slab income ≤ ₹12,00,000 with marginal relief.
 * - Legacy AY 2025-26 New Regime slabs ₹3L–₹15L with ₹25,000 rebate up to ₹7,00,000.
 * - Old Regime slabs with Chapter VI-A deductions and ₹12,500 rebate up to ₹5,00,000.
 * - Post-Finance Act 2024 special-rate capital gains: STCG u/s 111A @ 20%,
 *   LTCG u/s 112A @ 12.5% above ₹1,25,000 annual exemption.
 * - Surcharge (capped at 15% on equity CG, 25% in New Regime, 37% in Old Regime > ₹5Cr)
 *   with statutory marginal relief at ₹50L / ₹1Cr / ₹2Cr / ₹5Cr thresholds.
 * - Health & Education Cess @ 4%.
 *
 * Compliant with FintekPro GCR v1.0 (deterministic, explainable, versioned).
 */

export const CA_TAX_ENGINE_VERSION = "CA_TAX_ENGINE_V3.0_AY2026_27";

export interface CaTaxComputationInput {
	assessmentYear?: string;
	taxRegime: "new" | "old";
	salaryIncome?: number;
	businessIncome?: number;
	capitalGainsStcg?: number;
	capitalGainsLtcg?: number;
	dividendIncome?: number;
	interestIncome?: number;
	otherIncome?: number;
	section80c?: number;
	section80d?: number;
	otherDeductions?: number;
	tdsPaid?: number;
	advanceTaxPaid?: number;
	selfAssessmentTax?: number;
}

export interface CaTaxStatutoryReferences {
	act1961: string[];
	act2025: string[];
	regimeLabel: string;
}

export interface CaTaxComputationResult {
	engine_version: string;
	calculation_timestamp: string;
	assessmentYear: string;
	taxRegime: "new" | "old";
	totalGrossIncome: number;
	standardDeduction: number;
	chapterVIADeductions: number;
	totalDeductions: number;
	normalSlabIncome: number;
	stcg111A: number;
	ltcg112A: number;
	ltcg112ATaxable: number;
	taxableIncome: number;
	normalSlabTaxRaw: number;
	rebate87A: number;
	marginalRelief87A: number;
	normalSlabTax: number;
	stcg111ATax: number;
	ltcg112ATax: number;
	taxBeforeSurcharge: number;
	surchargeRaw: number;
	surchargeMarginalRelief: number;
	surcharge: number;
	cess: number;
	totalTaxLiability: number;
	taxPayable: number;
	totalTdsAndAdvanceTax: number;
	refundOrDue: number;
	status: "TAX_PAYABLE" | "REFUND_DUE" | "NIL_BALANCE";
	inputs_used: Required<CaTaxComputationInput>;
	formula_applied: string;
	intermediate_steps: string[];
	statutory_references: CaTaxStatutoryReferences;
}

function n(val?: number | null): number {
	const num = Number(val ?? 0);
	return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function parseAssessmentStartYear(assessmentYear?: string): number {
	const match = /^(\d{4})/.exec((assessmentYear || "").trim());
	if (!match) return 2026;
	const year = Number.parseInt(match[1], 10);
	return Number.isFinite(year) ? year : 2026;
}

function computeNewRegimeAy2026Slab(income: number): number {
	if (income <= 400_000) return 0;
	if (income <= 800_000) return (income - 400_000) * 0.05;
	if (income <= 1_200_000) return 20_000 + (income - 800_000) * 0.1;
	if (income <= 1_600_000) return 60_000 + (income - 1_200_000) * 0.15;
	if (income <= 2_000_000) return 120_000 + (income - 1_600_000) * 0.2;
	if (income <= 2_400_000) return 200_000 + (income - 2_000_000) * 0.25;
	return 300_000 + (income - 2_400_000) * 0.3;
}

function computeNewRegimeLegacyAy2025Slab(income: number): number {
	if (income <= 300_000) return 0;
	if (income <= 700_000) return (income - 300_000) * 0.05;
	if (income <= 1_000_000) return 20_000 + (income - 700_000) * 0.1;
	if (income <= 1_200_000) return 50_000 + (income - 1_000_000) * 0.15;
	if (income <= 1_500_000) return 80_000 + (income - 1_200_000) * 0.2;
	return 140_000 + (income - 1_500_000) * 0.3;
}

function computeOldRegimeSlab(income: number): number {
	if (income <= 250_000) return 0;
	if (income <= 500_000) return (income - 250_000) * 0.05;
	if (income <= 1_000_000) return 12_500 + (income - 500_000) * 0.2;
	return 112_500 + (income - 1_000_000) * 0.3;
}

function getSurchargeRate(
	totalIncome: number,
	taxRegime: "new" | "old",
): number {
	if (totalIncome <= 5_000_000) return 0;
	if (totalIncome <= 10_000_000) return 0.1;
	if (totalIncome <= 20_000_000) return 0.15;
	if (taxRegime === "new" || totalIncome <= 50_000_000) return 0.25;
	return 0.37;
}

function getPreviousSurchargeThreshold(totalIncome: number): number | null {
	if (totalIncome > 50_000_000) return 50_000_000;
	if (totalIncome > 20_000_000) return 20_000_000;
	if (totalIncome > 10_000_000) return 10_000_000;
	if (totalIncome > 5_000_000) return 5_000_000;
	return null;
}

function computeBaseTaxParts(params: {
	normalSlabIncome: number;
	stcg111A: number;
	ltcg112A: number;
	taxRegime: "new" | "old";
	isFinanceAct2025: boolean;
}): {
	normalSlabTaxRaw: number;
	rebate87A: number;
	marginalRelief87A: number;
	normalSlabTax: number;
	stcg111ATax: number;
	ltcg112ATaxable: number;
	ltcg112ATax: number;
} {
	const { normalSlabIncome, stcg111A, ltcg112A, taxRegime, isFinanceAct2025 } =
		params;
	const totalTaxableIncome = normalSlabIncome + stcg111A + ltcg112A;

	let normalSlabTaxRaw = 0;
	let rebate87A = 0;
	let marginalRelief87A = 0;

	if (taxRegime === "new") {
		normalSlabTaxRaw = Math.round(
			isFinanceAct2025
				? computeNewRegimeAy2026Slab(normalSlabIncome)
				: computeNewRegimeLegacyAy2025Slab(normalSlabIncome),
		);
		const rebateLimit = isFinanceAct2025 ? 1_200_000 : 700_000;
		const maxRebate = isFinanceAct2025 ? 60_000 : 25_000;

		if (normalSlabIncome <= rebateLimit) {
			rebate87A = Math.min(normalSlabTaxRaw, maxRebate);
		} else {
			const excessOverLimit = normalSlabIncome - rebateLimit;
			if (normalSlabTaxRaw > excessOverLimit) {
				marginalRelief87A = normalSlabTaxRaw - excessOverLimit;
			}
		}
	} else {
		normalSlabTaxRaw = Math.round(computeOldRegimeSlab(normalSlabIncome));
		if (totalTaxableIncome <= 500_000) {
			rebate87A = Math.min(normalSlabTaxRaw, 12_500);
		}
	}

	const normalSlabTax = Math.max(
		0,
		normalSlabTaxRaw - rebate87A - marginalRelief87A,
	);
	const stcg111ATax = Math.round(stcg111A * 0.2);
	const ltcg112ATaxable = Math.max(0, ltcg112A - 125_000);
	const ltcg112ATax = Math.round(ltcg112ATaxable * 0.125);

	return {
		normalSlabTaxRaw,
		rebate87A,
		marginalRelief87A,
		normalSlabTax,
		stcg111ATax,
		ltcg112ATaxable,
		ltcg112ATax,
	};
}

/**
 * Computes deterministic Indian Income Tax liability for an individual CA case.
 *
 * Purpose: Single source of truth for both Case Workspace live preview and API persistence.
 * Inputs: CaTaxComputationInput (all income heads, deductions, taxes paid, regime, AY)
 * Outputs: CaTaxComputationResult with full explainability breakdown
 * Edge cases: Standard deduction capped at salary; special CG excluded from § 87A rebate;
 *   surcharge capped at 15% on equity CG and 25% in New Regime with marginal relief.
 */
export function computeCaCaseTax(
	input: CaTaxComputationInput,
): CaTaxComputationResult {
	const assessmentYear = (input.assessmentYear || "2026-27").trim();
	const startYear = parseAssessmentStartYear(assessmentYear);
	const isFinanceAct2025 = startYear >= 2026;
	const taxRegime: "new" | "old" = input.taxRegime === "old" ? "old" : "new";

	const normalizedInputs: Required<CaTaxComputationInput> = {
		assessmentYear,
		taxRegime,
		salaryIncome: n(input.salaryIncome),
		businessIncome: n(input.businessIncome),
		capitalGainsStcg: n(input.capitalGainsStcg),
		capitalGainsLtcg: n(input.capitalGainsLtcg),
		dividendIncome: n(input.dividendIncome),
		interestIncome: n(input.interestIncome),
		otherIncome: n(input.otherIncome),
		section80c: n(input.section80c),
		section80d: n(input.section80d),
		otherDeductions: n(input.otherDeductions),
		tdsPaid: n(input.tdsPaid),
		advanceTaxPaid: n(input.advanceTaxPaid),
		selfAssessmentTax: n(input.selfAssessmentTax),
	};

	const totalGrossIncome =
		normalizedInputs.salaryIncome +
		normalizedInputs.businessIncome +
		normalizedInputs.capitalGainsStcg +
		normalizedInputs.capitalGainsLtcg +
		normalizedInputs.dividendIncome +
		normalizedInputs.interestIncome +
		normalizedInputs.otherIncome;

	const standardDeduction = Math.min(
		normalizedInputs.salaryIncome,
		taxRegime === "new" ? 75_000 : 50_000,
	);
	const chapterVIADeductions =
		taxRegime === "old"
			? normalizedInputs.section80c +
				normalizedInputs.section80d +
				normalizedInputs.otherDeductions
			: 0;
	const totalDeductions = standardDeduction + chapterVIADeductions;

	const normalIncomeBeforeChapterVIA =
		Math.max(0, normalizedInputs.salaryIncome - standardDeduction) +
		normalizedInputs.businessIncome +
		normalizedInputs.dividendIncome +
		normalizedInputs.interestIncome +
		normalizedInputs.otherIncome;

	const normalSlabIncome = Math.max(
		0,
		normalIncomeBeforeChapterVIA - chapterVIADeductions,
	);
	const stcg111A = normalizedInputs.capitalGainsStcg;
	const ltcg112A = normalizedInputs.capitalGainsLtcg;
	const taxableIncome = normalSlabIncome + stcg111A + ltcg112A;

	const base = computeBaseTaxParts({
		normalSlabIncome,
		stcg111A,
		ltcg112A,
		taxRegime,
		isFinanceAct2025,
	});

	const specialCgTax = base.stcg111ATax + base.ltcg112ATax;
	const taxBeforeSurcharge = base.normalSlabTax + specialCgTax;

	const normalSurchargeRate = getSurchargeRate(taxableIncome, taxRegime);
	const equityCgSurchargeRate = Math.min(normalSurchargeRate, 0.15);
	const surchargeRaw = Math.round(
		base.normalSlabTax * normalSurchargeRate +
			specialCgTax * equityCgSurchargeRate,
	);

	// Surcharge Marginal Relief check at previous threshold
	let surchargeMarginalRelief = 0;
	const prevThreshold =
		taxRegime === "new" && taxableIncome > 50_000_000
			? null
			: getPreviousSurchargeThreshold(taxableIncome);

	if (prevThreshold !== null && surchargeRaw > 0) {
		const excessIncome = taxableIncome - prevThreshold;
		// Reduce normal income first (conservative standard computation), then special CG if needed
		const normalReduction = Math.min(normalSlabIncome, excessIncome);
		const remainingReduction = excessIncome - normalReduction;
		const stcgReduction = Math.min(stcg111A, remainingReduction);
		const ltcgReduction = Math.min(
			ltcg112A,
			remainingReduction - stcgReduction,
		);

		const atT = computeBaseTaxParts({
			normalSlabIncome: normalSlabIncome - normalReduction,
			stcg111A: stcg111A - stcgReduction,
			ltcg112A: ltcg112A - ltcgReduction,
			taxRegime,
			isFinanceAct2025,
		});
		const atTNormalRate = getSurchargeRate(prevThreshold, taxRegime);
		const atTCgRate = Math.min(atTNormalRate, 0.15);
		const atTSpecialTax = atT.stcg111ATax + atT.ltcg112ATax;
		const atTSurcharge = Math.round(
			atT.normalSlabTax * atTNormalRate + atTSpecialTax * atTCgRate,
		);
		const taxPlusSurchargeAtT =
			atT.normalSlabTax + atTSpecialTax + atTSurcharge;
		const maxAllowedTotal = taxPlusSurchargeAtT + excessIncome;
		const currentTotal = taxBeforeSurcharge + surchargeRaw;
		if (currentTotal > maxAllowedTotal) {
			surchargeMarginalRelief = currentTotal - maxAllowedTotal;
		}
	}

	const surcharge = Math.max(0, surchargeRaw - surchargeMarginalRelief);
	const cess = Math.round((taxBeforeSurcharge + surcharge) * 0.04);
	const totalTaxLiability = taxBeforeSurcharge + surcharge + cess;

	const totalTdsAndAdvanceTax =
		normalizedInputs.tdsPaid +
		normalizedInputs.advanceTaxPaid +
		normalizedInputs.selfAssessmentTax;
	const refundOrDue = totalTaxLiability - totalTdsAndAdvanceTax;
	const status: "TAX_PAYABLE" | "REFUND_DUE" | "NIL_BALANCE" =
		refundOrDue > 0
			? "TAX_PAYABLE"
			: refundOrDue < 0
				? "REFUND_DUE"
				: "NIL_BALANCE";

	const regimeLabel =
		taxRegime === "new"
			? isFinanceAct2025
				? "New Regime (Finance Act 2025 — AY 2026-27+: ₹4L–₹24L slabs, ₹12L 87A rebate)"
				: "New Regime (Legacy AY 2025-26: ₹3L–₹15L slabs, ₹7L 87A rebate)"
			: "Old Regime (Chapter VI-A deductions allowed, ₹5L 87A rebate)";

	const intermediate_steps: string[] = [
		`Gross Total Income: ₹${totalGrossIncome.toLocaleString("en-IN")}`,
		`Less: Standard Deduction (capped at salary): ₹${standardDeduction.toLocaleString("en-IN")}`,
		`Less: Chapter VI-A Deductions: ₹${chapterVIADeductions.toLocaleString("en-IN")}`,
		`Normal Slab Income: ₹${normalSlabIncome.toLocaleString("en-IN")} | Raw Slab Tax: ₹${base.normalSlabTaxRaw.toLocaleString("en-IN")}`,
		...(base.rebate87A > 0
			? [`Less: Rebate u/s 87A: ₹${base.rebate87A.toLocaleString("en-IN")}`]
			: []),
		...(base.marginalRelief87A > 0
			? [
					`Less: Marginal Relief u/s 87A: ₹${base.marginalRelief87A.toLocaleString("en-IN")}`,
				]
			: []),
		`Special-Rate CG: STCG 111A (20%) = ₹${base.stcg111ATax.toLocaleString("en-IN")} | LTCG 112A (12.5% above ₹1.25L) = ₹${base.ltcg112ATax.toLocaleString("en-IN")}`,
		...(surchargeRaw > 0
			? [
					`Surcharge (Normal ${Math.round(normalSurchargeRate * 100)}%, Equity CG ${Math.round(equityCgSurchargeRate * 100)}%): ₹${surchargeRaw.toLocaleString("en-IN")}${surchargeMarginalRelief > 0 ? ` − Marginal Relief ₹${surchargeMarginalRelief.toLocaleString("en-IN")} = ₹${surcharge.toLocaleString("en-IN")}` : ""}`,
				]
			: []),
		`Health & Education Cess (4%): ₹${cess.toLocaleString("en-IN")}`,
		`Total Tax Liability: ₹${totalTaxLiability.toLocaleString("en-IN")} | Taxes Paid: ₹${totalTdsAndAdvanceTax.toLocaleString("en-IN")} | Net: ₹${refundOrDue.toLocaleString("en-IN")} (${status})`,
	];

	return {
		engine_version: CA_TAX_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		assessmentYear,
		taxRegime,
		totalGrossIncome,
		standardDeduction,
		chapterVIADeductions,
		totalDeductions,
		normalSlabIncome,
		stcg111A,
		ltcg112A,
		ltcg112ATaxable: base.ltcg112ATaxable,
		taxableIncome,
		normalSlabTaxRaw: base.normalSlabTaxRaw,
		rebate87A: base.rebate87A,
		marginalRelief87A: base.marginalRelief87A,
		normalSlabTax: base.normalSlabTax,
		stcg111ATax: base.stcg111ATax,
		ltcg112ATax: base.ltcg112ATax,
		taxBeforeSurcharge,
		surchargeRaw,
		surchargeMarginalRelief,
		surcharge,
		cess,
		totalTaxLiability,
		taxPayable: totalTaxLiability,
		totalTdsAndAdvanceTax,
		refundOrDue,
		status,
		inputs_used: normalizedInputs,
		formula_applied:
			"TotalTax = (SlabTax(normal) - Rebate87A - Relief87A + STCG111A*20% + max(0,LTCG112A-1.25L)*12.5% + Surcharge - SurchargeRelief) * 1.04",
		intermediate_steps,
		statutory_references: {
			act1961: [
				"Section 115BAC (New Regime)",
				"Section 87A (Rebate & Marginal Relief)",
				"Section 111A (STCG @ 20%)",
				"Section 112A (LTCG @ 12.5% above ₹1.25L)",
				"Finance Act 2025",
			],
			act2025: [
				"Section 202 (Default New Tax Regime — Tax Year 2026-27)",
				"Section 156 (Tax Rebate)",
				"Section 196/198 (Special-Rate Equity Capital Gains)",
			],
			regimeLabel,
		},
	};
}
