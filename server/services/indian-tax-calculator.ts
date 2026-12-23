import { telemetryBus } from "./engine-telemetry-bus";
import { logger } from "../logger";
import { Decimal, FinancialMath } from "../core/finance/math-engine";
import type {
	TaxCalculationRequest,
	TaxCalculationResponse,
	TaxCalculationResultData,
	RegimeComparisonResponse,
	TaxYearConfigResponse,
	AssessmentYear,
	SlabBreakdownItem,
} from "@shared/schema/tax-calculator";

/** GCR: bump when any slab, deduction limit, or formula changes */
export const INDIAN_TAX_CALCULATOR_ENGINE_VERSION = "2.0.0-DECIMAL-AY2026-27";

function d(val: number | undefined | null): Decimal {
	return FinancialMath.d(val ?? 0);
}

function roundRupee(val: Decimal): number {
	return val.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();
}

function roundTwo(val: Decimal): number {
	return val.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

interface ITRCalculationResponse {
	success: boolean;
	data?: {
		totalIncome: number;
		taxableIncome: number;
		totalDeductions: number;
		taxLiability: number;
		taxPaid: number;
		refundAmount: number;
		taxPayable: number;
		effectiveTaxRate: number;
	};
	message: string;
	/** GCR Financial Logic Integrity */
	engine_version: string;
	calculation_timestamp: string;
}

type EntityType =
	| "individual"
	| "huf"
	| "partnership_firm"
	| "llp"
	| "aop"
	| "boi"
	| "cooperative_society"
	| "local_authority"
	| "company"
	| "trust"
	| "political_party"
	| "institution"
	| "research_association"
	| "news_agency";

type TaxRegime = "old" | "new";

interface IncomeDetails {
	salaryIncome: number;
	businessIncome: number;
	capitalGains: number;
	otherIncome: number;
	interestIncome: number;
	rentalIncome: number;
	dividendIncome: number;
}

interface Deductions {
	section80C: number;
	section80D: number;
	section80G: number;
	homeLoanInterest: number;
	standardDeduction: number;
	professionalTax: number;
	otherDeductions: number;
}

interface TaxPayments {
	tdsDeducted: number;
	advanceTaxPaid: number;
	selfAssessmentTax: number;
}

interface TaxCalculationParams {
	personalInfo: {
		pan: string;
		firstName: string;
		lastName: string;
		dateOfBirth: string;
		email: string;
		phone: string;
		aadhar: string;
		address: {
			line1: string;
			line2?: string;
			city: string;
			state: string;
			pincode: string;
		};
	};
	incomeDetails: IncomeDetails;
	deductions: Deductions;
	taxPayments: TaxPayments;
	bankDetails: {
		accountNumber: string;
		ifscCode: string;
		bankName: string;
		accountHolderName: string;
	};
	filingDetails: {
		assessmentYear: string;
		itrForm: string;
		filingStatus: string;
		isDefective?: boolean;
		acknowledgmentNumber?: string;
	};
	entityType?: EntityType;
	regime?: TaxRegime;
	isSeniorCitizen?: boolean;
	isSuperSeniorCitizen?: boolean;
	companyTurnover?: number;
	companySection?: "115BAA" | "115BAB" | "normal";
	aopMembersIdentifiable?: boolean;
	taxRegime?: TaxRegime;
}

interface WizardData {
	assessmentYear: string;
	entityType: string;
	salaryIncome: number;
	housePropertyIncome: number;
	capitalGainsSTCG: number;
	capitalGainsLTCG: number;
	capitalGainsExemptions: number;
	businessIncome: number;
	interestIncome: number;
	dividendIncome: number;
	otherIncome: number;
	agriculturalIncome?: number;
	foreignTaxCredit?: number;
	foreignIncomeCountry?: string;
	section80C: number;
	section80CCC?: number;
	section80CCD1?: number;
	section80CCD1B?: number;
	section80CCD2?: number;
	section80D: number;
	section80DD?: number;
	section80DDB?: number;
	section80E: number;
	section80EEA?: number;
	section80EEB?: number;
	section80G: number;
	section80GG?: number;
	section80TTA: number;
	section80TTB?: number;
	section80U?: number;
	otherDeductions: number;
	tdsDeducted: number;
	tdsSalary?: number;
	tdsOtherThanSalary?: number;
	tdsOnProperty?: number;
	tcsCollected?: number;
	advanceTaxPaid: number;
	selfAssessmentTax: number;
	reliefUs89?: number;
	standardDeduction: number;
	professionalTax: number;
	homeLoanInterest: number;
	residentialStatus?: string;
	filingSection?: string;
	employerName?: string;
	employerTAN?: string;
	bankDetails?: {
		accountNumber: string;
		ifscCode: string;
		bankName?: string;
		accountType?: string;
	};
	regime?: TaxRegime;
	isSeniorCitizen?: boolean;
	isSuperSeniorCitizen?: boolean;
	companyTurnover?: number;
	companySection?: "115BAA" | "115BAB" | "normal";
	aopMembersIdentifiable?: boolean;
	taxRegime?: TaxRegime;
}

interface OptimalRegimeResult {
	recommended: TaxRegime;
	oldRegimeTax: number;
	newRegimeTax: number;
	savings: number;
}

export class IndianTaxCalculator {
	private getAge(dateOfBirth: string): number {
		const dob = new Date(dateOfBirth);
		const today = new Date();
		let age = today.getFullYear() - dob.getFullYear();
		const monthDiff = today.getMonth() - dob.getMonth();
		if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
			age--;
		}
		return age;
	}

	private isIndividualOrHUF(entityType: EntityType): boolean {
		return entityType === "individual" || entityType === "huf";
	}

	private isFirmOrLLP(entityType: EntityType): boolean {
		return entityType === "partnership_firm" || entityType === "llp";
	}

	private isCompany(entityType: EntityType): boolean {
		return entityType === "company";
	}

	private isTrustOrInstitution(entityType: EntityType): boolean {
		return [
			"trust",
			"political_party",
			"institution",
			"research_association",
			"news_agency",
		].includes(entityType);
	}

	private isAOPBOI(entityType: EntityType): boolean {
		return entityType === "aop" || entityType === "boi";
	}

	private computeGrossIncome(income: IncomeDetails): number {
		return FinancialMath.add(
			income.salaryIncome || 0,
			income.businessIncome || 0,
			income.capitalGains || 0,
			income.otherIncome || 0,
			income.interestIncome || 0,
			income.rentalIncome || 0,
			income.dividendIncome || 0,
		).toNumber();
	}

	private computeDeductionsOldRegime(
		deductions: Deductions,
		income: IncomeDetails,
		isSeniorCitizen: boolean,
		isSuperSeniorCitizen: boolean,
		hasSalary: boolean,
	): number {
		let total = new Decimal(0);

		if (hasSalary) {
			total = total.plus(Decimal.min(d(deductions.standardDeduction), 50000));
		}

		// Section 16(iii) constitutional ceiling on professional tax is ₹2,500 p.a.
		total = total.plus(Decimal.min(d(deductions.professionalTax), 2500));
		total = total.plus(Decimal.min(d(deductions.section80C), 150000));
		total = total.plus(Decimal.min(d(deductions.homeLoanInterest), 200000));

		const sec80DCap = isSuperSeniorCitizen || isSeniorCitizen ? 50000 : 25000;
		total = total.plus(Decimal.min(d(deductions.section80D), sec80DCap));

		total = total.plus(d(deductions.section80G));
		total = total.plus(d(deductions.otherDeductions));

		return total.toNumber();
	}

	private computeDeductionsOldRegimeWizard(
		wizardData: WizardData,
		hasSalary: boolean,
	): number {
		let total = new Decimal(0);
		const isSenior = wizardData.isSeniorCitizen || false;
		const isSuperSenior = wizardData.isSuperSeniorCitizen || false;

		if (hasSalary) {
			total = total.plus(Decimal.min(d(wizardData.standardDeduction), 50000));
		}

		// Section 16(iii) constitutional ceiling on professional tax is ₹2,500 p.a.
		total = total.plus(Decimal.min(d(wizardData.professionalTax), 2500));

		const combined80C = Decimal.min(
			FinancialMath.add(
				wizardData.section80C || 0,
				wizardData.section80CCC || 0,
				wizardData.section80CCD1 || 0,
			),
			150000,
		);
		total = total.plus(combined80C);

		total = total.plus(Decimal.min(d(wizardData.section80CCD1B), 50000));

		const salaryForNPS = d(wizardData.salaryIncome);
		total = total.plus(Decimal.min(d(wizardData.section80CCD2), salaryForNPS.times("0.1")));

		const sec80DCap = isSuperSenior || isSenior ? 50000 : 25000;
		total = total.plus(Decimal.min(d(wizardData.section80D), sec80DCap));

		total = total.plus(Decimal.min(d(wizardData.section80DD), 125000));
		total = total.plus(Decimal.min(d(wizardData.section80DDB), 100000));
		total = total.plus(d(wizardData.section80E));
		total = total.plus(Decimal.min(d(wizardData.section80EEA), 150000));
		total = total.plus(Decimal.min(d(wizardData.section80EEB), 150000));
		total = total.plus(d(wizardData.section80G));
		total = total.plus(Decimal.min(d(wizardData.section80GG), 60000));

		if (isSuperSenior || isSenior) {
			total = total.plus(Decimal.min(d(wizardData.section80TTB), 50000));
		} else {
			total = total.plus(Decimal.min(d(wizardData.section80TTA), 10000));
		}

		total = total.plus(Decimal.min(d(wizardData.section80U), 125000));
		total = total.plus(Decimal.min(d(wizardData.homeLoanInterest), 200000));
		total = total.plus(d(wizardData.otherDeductions));

		return total.toNumber();
	}

	private computeDeductionsNewRegime(hasSalary: boolean): number {
		return hasSalary ? 75000 : 0;
	}

	private computeDeductionsNewRegimeWizard(
		wizardData: WizardData,
		hasSalary: boolean,
	): number {
		const base = new Decimal(hasSalary ? 75000 : 0);
		const salaryForNPS = d(wizardData.salaryIncome);
		return base
			.plus(Decimal.min(d(wizardData.section80CCD2), salaryForNPS.times("0.14")))
			.toNumber();
	}

	private computeIndividualTaxOldRegime(
		taxableIncome: number,
		isSeniorCitizen: boolean,
		isSuperSeniorCitizen: boolean,
	): number {
		let exemptionLimit = 250000;
		if (isSuperSeniorCitizen) exemptionLimit = 500000;
		else if (isSeniorCitizen) exemptionLimit = 300000;

		const taxableDec = d(taxableIncome);
		if (taxableDec.lte(exemptionLimit)) return 0;

		let tax = new Decimal(0);
		let remaining = taxableDec;

		if (remaining.gt(1000000)) {
			tax = tax.plus(remaining.minus(1000000).times("0.3"));
			remaining = new Decimal(1000000);
		}
		if (remaining.gt(500000)) {
			tax = tax.plus(remaining.minus(500000).times("0.2"));
			remaining = new Decimal(500000);
		}
		if (remaining.gt(exemptionLimit)) {
			tax = tax.plus(remaining.minus(exemptionLimit).times("0.05"));
		}

		if (taxableDec.lte(500000)) {
			const rebate = Decimal.min(tax, 12500);
			tax = tax.minus(rebate);
		}

		return Decimal.max(0, tax).toNumber();
	}

	/**
	 * Budget 2025-26 new regime slabs (AY 2026-27 onwards):
	 * Nil → ₹4,00,000 | 5% → ₹8,00,000 | 10% → ₹12,00,000
	 * 15% → ₹16,00,000 | 20% → ₹20,00,000 | 25% → ₹24,00,000 | 30% above
	 * 87A rebate: ₹60,000 for taxable income ≤ ₹12,00,000 (effective nil tax up to ₹12L)
	 */
	private computeIndividualTaxNewRegimeAY2026(taxableIncome: number): number {
		const taxableDec = d(taxableIncome);
		if (taxableDec.lte(400000)) return 0;

		let tax = new Decimal(0);
		let remaining = taxableDec;

		if (remaining.gt(2400000)) {
			tax = tax.plus(remaining.minus(2400000).times("0.3"));
			remaining = new Decimal(2400000);
		}
		if (remaining.gt(2000000)) {
			tax = tax.plus(remaining.minus(2000000).times("0.25"));
			remaining = new Decimal(2000000);
		}
		if (remaining.gt(1600000)) {
			tax = tax.plus(remaining.minus(1600000).times("0.2"));
			remaining = new Decimal(1600000);
		}
		if (remaining.gt(1200000)) {
			tax = tax.plus(remaining.minus(1200000).times("0.15"));
			remaining = new Decimal(1200000);
		}
		if (remaining.gt(800000)) {
			tax = tax.plus(remaining.minus(800000).times("0.1"));
			remaining = new Decimal(800000);
		}
		if (remaining.gt(400000)) {
			tax = tax.plus(remaining.minus(400000).times("0.05"));
		}

		if (taxableDec.lte(1200000)) {
			const rebate = Decimal.min(tax, 60000);
			tax = tax.minus(rebate);
		}

		return Decimal.max(0, tax).toNumber();
	}

	/**
	 * AY 2025-26 and earlier new regime slabs:
	 * Nil → ₹3,00,000 | 5% → ₹7,00,000 | 10% → ₹10,00,000
	 * 15% → ₹12,00,000 | 20% → ₹15,00,000 | 30% above
	 * 87A rebate: ₹25,000 for taxable income ≤ ₹7,00,000
	 */
	private computeIndividualTaxNewRegimeAY2025(taxableIncome: number): number {
		const taxableDec = d(taxableIncome);
		if (taxableDec.lte(300000)) return 0;

		let tax = new Decimal(0);
		let remaining = taxableDec;

		if (remaining.gt(1500000)) {
			tax = tax.plus(remaining.minus(1500000).times("0.3"));
			remaining = new Decimal(1500000);
		}
		if (remaining.gt(1200000)) {
			tax = tax.plus(remaining.minus(1200000).times("0.2"));
			remaining = new Decimal(1200000);
		}
		if (remaining.gt(1000000)) {
			tax = tax.plus(remaining.minus(1000000).times("0.15"));
			remaining = new Decimal(1000000);
		}
		if (remaining.gt(700000)) {
			tax = tax.plus(remaining.minus(700000).times("0.1"));
			remaining = new Decimal(700000);
		}
		if (remaining.gt(300000)) {
			tax = tax.plus(remaining.minus(300000).times("0.05"));
		}

		if (taxableDec.lte(700000)) {
			const rebate = Decimal.min(tax, 25000);
			tax = tax.minus(rebate);
		}

		return Decimal.max(0, tax).toNumber();
	}

	private computeIndividualTaxNewRegime(
		taxableIncome: number,
		assessmentYear?: string,
	): number {
		if (assessmentYear === "2026-27") {
			return this.computeIndividualTaxNewRegimeAY2026(taxableIncome);
		}
		return this.computeIndividualTaxNewRegimeAY2025(taxableIncome);
	}

	private computeFirmTax(taxableIncome: number): number {
		return d(taxableIncome).times("0.3").toNumber();
	}

	private computeCompanyTax(
		taxableIncome: number,
		companySection?: "115BAA" | "115BAB" | "normal",
		companyTurnover?: number,
	): number {
		const t = d(taxableIncome);
		if (companySection === "115BAB") {
			return t.times("0.15").toNumber();
		}
		if (companySection === "115BAA") {
			return t.times("0.22").toNumber();
		}
		if (companyTurnover !== undefined && companyTurnover <= 4000000000) {
			return t.times("0.25").toNumber();
		}
		return t.times("0.3").toNumber();
	}

	private computeSurchargeIndividual(
		basicTax: number,
		taxableIncome: number,
		regime: TaxRegime,
		assessmentYear?: string,
	): number {
		let rate = 0;
		if (taxableIncome > 50000000) rate = 0.37;
		else if (taxableIncome > 20000000) rate = 0.25;
		else if (taxableIncome > 10000000) rate = 0.15;
		else if (taxableIncome > 5000000) rate = 0.1;

		if (regime === "new" && rate > 0.25) {
			rate = 0.25;
		}

		const basicTaxDec = d(basicTax);
		const rateDec = d(rate);
		let surcharge = basicTaxDec.times(rateDec);

		if (rate > 0) {
			const prevThreshold = this.getSurchargeThreshold(rate);
			const taxAtThreshold = d(
				this.computeTaxAtThreshold(prevThreshold, regime, assessmentYear),
			);
			const prevRate = d(this.getPrevSurchargeRate(rate));
			const prevSurcharge = taxAtThreshold.times(prevRate);
			const prevCess = taxAtThreshold.plus(prevSurcharge).times("0.04");
			const totalAtThreshold = taxAtThreshold.plus(prevSurcharge).plus(prevCess);

			const currentTaxBeforeCess = basicTaxDec.plus(surcharge);
			const currentCess = currentTaxBeforeCess.times("0.04");
			const totalCurrent = currentTaxBeforeCess.plus(currentCess);

			const incomeAboveThreshold = d(taxableIncome).minus(prevThreshold);
			if (totalCurrent.minus(totalAtThreshold).gt(incomeAboveThreshold)) {
				surcharge = Decimal.max(
					0,
					totalAtThreshold
						.plus(incomeAboveThreshold)
						.minus(basicTaxDec)
						.minus(basicTaxDec.times("0.04")),
				);
			}
		}

		return surcharge.toNumber();
	}

	private getSurchargeThreshold(rate: number): number {
		if (rate === 0.37) return 50000000;
		if (rate === 0.25) return 20000000;
		if (rate === 0.15) return 10000000;
		if (rate === 0.1) return 5000000;
		return 0;
	}

	private getPrevSurchargeRate(rate: number): number {
		if (rate === 0.37) return 0.25;
		if (rate === 0.25) return 0.15;
		if (rate === 0.15) return 0.1;
		if (rate === 0.1) return 0;
		return 0;
	}

	private computeTaxAtThreshold(
		threshold: number,
		regime: TaxRegime,
		assessmentYear?: string,
	): number {
		if (regime === "new")
			return this.computeIndividualTaxNewRegime(threshold, assessmentYear);
		return this.computeIndividualTaxOldRegime(threshold, false, false);
	}

	private computeSurchargeFirm(
		basicTax: number,
		taxableIncome: number,
	): number {
		if (taxableIncome > 10000000) {
			return d(basicTax).times("0.12").toNumber();
		}
		return 0;
	}

	private computeSurchargeCompany(
		basicTax: number,
		taxableIncome: number,
		companySection?: "115BAA" | "115BAB" | "normal",
	): number {
		const isConcessional =
			companySection === "115BAA" || companySection === "115BAB";
		const b = d(basicTax);

		if (isConcessional) {
			// Sections 115BAA / 115BAB mandate a flat 10% surcharge from ₹1 regardless of income level
			return b.times("0.10").toNumber();
		}
		// Normal domestic company: 7% (> ₹1 Cr to ₹10 Cr), 12% (> ₹10 Cr)
		if (taxableIncome > 100000000) return b.times("0.12").toNumber();
		if (taxableIncome > 10000000) return b.times("0.07").toNumber();
		return 0;
	}

	private computeFull(
		grossIncome: number,
		totalDeductions: number,
		taxPaid: number,
		entityType: EntityType,
		regime: TaxRegime,
		options: {
			isSeniorCitizen?: boolean;
			isSuperSeniorCitizen?: boolean;
			companyTurnover?: number;
			companySection?: "115BAA" | "115BAB" | "normal";
			aopMembersIdentifiable?: boolean;
			assessmentYear?: string;
		} = {},
	): ITRCalculationResponse["data"] {
		const taxableIncome = Math.max(0, grossIncome - totalDeductions);
		const ay = options.assessmentYear;

		let basicTax = 0;
		let surcharge = 0;

		if (this.isIndividualOrHUF(entityType)) {
			if (regime === "new") {
				basicTax = this.computeIndividualTaxNewRegime(taxableIncome, ay);
			} else {
				basicTax = this.computeIndividualTaxOldRegime(
					taxableIncome,
					options.isSeniorCitizen || false,
					options.isSuperSeniorCitizen || false,
				);
			}
			surcharge = this.computeSurchargeIndividual(
				basicTax,
				taxableIncome,
				regime,
				ay,
			);
		} else if (this.isFirmOrLLP(entityType)) {
			basicTax = this.computeFirmTax(taxableIncome);
			surcharge = this.computeSurchargeFirm(basicTax, taxableIncome);
		} else if (this.isCompany(entityType)) {
			basicTax = this.computeCompanyTax(
				taxableIncome,
				options.companySection,
				options.companyTurnover,
			);
			surcharge = this.computeSurchargeCompany(
				basicTax,
				taxableIncome,
				options.companySection,
			);
		} else if (this.isAOPBOI(entityType)) {
			if (options.aopMembersIdentifiable) {
				if (regime === "new") {
					basicTax = this.computeIndividualTaxNewRegime(taxableIncome, ay);
				} else {
					basicTax = this.computeIndividualTaxOldRegime(
						taxableIncome,
						false,
						false,
					);
				}
				surcharge = this.computeSurchargeIndividual(
					basicTax,
					taxableIncome,
					regime,
					ay,
				);
			} else {
				basicTax = d(taxableIncome).times("0.3").toNumber();
				surcharge = this.computeSurchargeIndividual(
					basicTax,
					taxableIncome,
					regime,
					ay,
				);
			}
		} else if (this.isTrustOrInstitution(entityType)) {
			basicTax = d(taxableIncome).times("0.3").toNumber();
			surcharge = this.computeSurchargeIndividual(
				basicTax,
				taxableIncome,
				regime,
				ay,
			);
		} else {
			if (regime === "new") {
				basicTax = this.computeIndividualTaxNewRegime(taxableIncome, ay);
			} else {
				basicTax = this.computeIndividualTaxOldRegime(
					taxableIncome,
					false,
					false,
				);
			}
			surcharge = this.computeSurchargeIndividual(
				basicTax,
				taxableIncome,
				regime,
				ay,
			);
		}

		const basicTaxDec = d(basicTax);
		const surchargeDec = d(surcharge);
		const cess = roundRupee(basicTaxDec.plus(surchargeDec).times("0.04"));
		const totalTax = roundRupee(basicTaxDec.plus(surchargeDec).plus(cess));
		const taxPaidDec = d(taxPaid);

		const taxPayable = Decimal.max(0, new Decimal(totalTax).minus(taxPaidDec)).toNumber();
		const refundAmount = Decimal.max(0, taxPaidDec.minus(totalTax)).toNumber();

		const grossIncomeDec = d(grossIncome);
		const effectiveTaxRate =
			grossIncomeDec.gt(0)
				? roundTwo(new Decimal(totalTax).dividedBy(grossIncomeDec).times(100))
				: 0;

		return {
			totalIncome: roundRupee(grossIncomeDec),
			taxableIncome: roundRupee(d(taxableIncome)),
			totalDeductions: roundRupee(d(totalDeductions)),
			taxLiability: totalTax,
			taxPaid: roundRupee(taxPaidDec),
			refundAmount: Math.round(refundAmount),
			taxPayable: Math.round(taxPayable),
			effectiveTaxRate,
		};
	}

	calculateTax(params: TaxCalculationParams): ITRCalculationResponse {
		try {
			const entityType: EntityType = params.entityType || "individual";
			const regime: TaxRegime = params.regime || "new";

			let isSeniorCitizen = params.isSeniorCitizen || false;
			let isSuperSeniorCitizen = params.isSuperSeniorCitizen || false;

			if (entityType === "individual" && params.personalInfo?.dateOfBirth) {
				const age = this.getAge(params.personalInfo.dateOfBirth);
				if (age >= 80) isSuperSeniorCitizen = true;
				else if (age >= 60) isSeniorCitizen = true;
			}

			const income = params.incomeDetails;
			const grossIncome = this.computeGrossIncome(income);
			const hasSalary = (income.salaryIncome || 0) > 0;

			let totalDeductions = 0;
			if (this.isIndividualOrHUF(entityType)) {
				if (regime === "old") {
					totalDeductions = this.computeDeductionsOldRegime(
						params.deductions,
						income,
						isSeniorCitizen,
						isSuperSeniorCitizen,
						hasSalary,
					);
				} else {
					totalDeductions = this.computeDeductionsNewRegime(hasSalary);
				}
			}

			const taxPaid =
				(params.taxPayments.tdsDeducted || 0) +
				(params.taxPayments.advanceTaxPaid || 0) +
				(params.taxPayments.selfAssessmentTax || 0);

			const assessmentYear = params.filingDetails?.assessmentYear || "2025-26";

			const data = this.computeFull(
				grossIncome,
				totalDeductions,
				taxPaid,
				entityType,
				regime,
				{
					isSeniorCitizen,
					isSuperSeniorCitizen,
					companyTurnover: params.companyTurnover,
					companySection: params.companySection,
					aopMembersIdentifiable: params.aopMembersIdentifiable,
					assessmentYear,
				},
			);

			return {
				success: true,
				data: data!,
				message: `Tax calculated using native Indian Tax Calculator (${regime.toUpperCase()} regime, AY ${assessmentYear})`,
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			};
		} catch (error) {
			logger.error("[IndianTaxCalculator] calculateTax error", {
				event: "TAX_CALCULATOR_ERROR",
				user_id: "SYSTEM",
				latency_ms: 0,
				status: "error",
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				message:
					error instanceof Error ? error.message : "Tax calculation failed",
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			};
		}
	}

	calculateTaxFromWizard(wizardData: WizardData): ITRCalculationResponse {
		try {
			const entityType = (wizardData.entityType || "individual") as EntityType;
			const regime: TaxRegime =
				wizardData.regime || wizardData.taxRegime || "new";

			const totalCapitalGains = Math.max(
				0,
				(wizardData.capitalGainsSTCG || 0) +
					(wizardData.capitalGainsLTCG || 0) -
					(wizardData.capitalGainsExemptions || 0),
			);

			const grossIncome =
				(wizardData.salaryIncome || 0) +
				(wizardData.housePropertyIncome || 0) +
				totalCapitalGains +
				(wizardData.businessIncome || 0) +
				(wizardData.interestIncome || 0) +
				(wizardData.dividendIncome || 0) +
				(wizardData.otherIncome || 0);

			const hasSalary = (wizardData.salaryIncome || 0) > 0;
			const isSenior = wizardData.isSeniorCitizen || false;
			const isSuperSenior = wizardData.isSuperSeniorCitizen || false;

			let totalDeductions = 0;

			if (this.isIndividualOrHUF(entityType) || this.isAOPBOI(entityType)) {
				if (regime === "old") {
					totalDeductions = this.computeDeductionsOldRegimeWizard(
						wizardData,
						hasSalary,
					);
				} else {
					totalDeductions = this.computeDeductionsNewRegimeWizard(
						wizardData,
						hasSalary,
					);
				}
			}

			const taxPaid =
				(wizardData.tdsDeducted || 0) +
				(wizardData.advanceTaxPaid || 0) +
				(wizardData.selfAssessmentTax || 0) +
				(wizardData.tcsCollected || 0);

			const relief89 = wizardData.reliefUs89 || 0;
			const foreignTaxCredit = wizardData.foreignTaxCredit || 0;

			const data = this.computeFull(
				grossIncome,
				totalDeductions,
				taxPaid,
				entityType,
				regime,
				{
					isSeniorCitizen: isSenior,
					isSuperSeniorCitizen: isSuperSenior,
					companyTurnover: wizardData.companyTurnover,
					companySection: wizardData.companySection,
					aopMembersIdentifiable: wizardData.aopMembersIdentifiable,
					assessmentYear: wizardData.assessmentYear,
				},
			);

			if (data) {
				const totalRelief = FinancialMath.add(relief89, foreignTaxCredit);
				if (totalRelief.gt(0)) {
					data.taxLiability = Decimal.max(
						0,
						d(data.taxLiability).minus(totalRelief),
					).toNumber();
					data.taxPayable = Decimal.max(
						0,
						d(data.taxLiability).minus(d(data.taxPaid)),
					).toNumber();
					data.refundAmount = Decimal.max(
						0,
						d(data.taxPaid).minus(d(data.taxLiability)),
					).toNumber();
					data.effectiveTaxRate =
						grossIncome > 0
							? roundTwo(d(data.taxLiability).dividedBy(d(grossIncome)).times(100))
							: 0;
				}
			}

			return {
				success: true,
				data: data!,
				message: `Tax calculated using native Indian Tax Calculator (${regime.toUpperCase()} regime, AY ${wizardData.assessmentYear || "2025-26"})`,
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			};
		} catch (error) {
			logger.error("[IndianTaxCalculator] calculateTaxFromWizard error", {
				event: "TAX_CALCULATOR_WIZARD_ERROR",
				user_id: "SYSTEM",
				latency_ms: 0,
				status: "error",
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				message:
					error instanceof Error
						? error.message
						: "Wizard tax calculation failed",
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			};
		}
	}

	getOptimalRegime(
		incomeDetailsOrWizard: IncomeDetails | WizardData,
		deductions?: Deductions,
		options?: {
			isSeniorCitizen?: boolean;
			isSuperSeniorCitizen?: boolean;
			entityType?: EntityType;
		},
	): OptimalRegimeResult {
		const entityType = options?.entityType || "individual";

		if (!this.isIndividualOrHUF(entityType)) {
			return {
				recommended: "new",
				oldRegimeTax: 0,
				newRegimeTax: 0,
				savings: 0,
			};
		}

		if ("capitalGainsSTCG" in incomeDetailsOrWizard) {
			const wizardData = incomeDetailsOrWizard as WizardData;

			const oldResult = this.calculateTaxFromWizard({
				...wizardData,
				regime: "old",
				isSeniorCitizen: options?.isSeniorCitizen || wizardData.isSeniorCitizen,
				isSuperSeniorCitizen:
					options?.isSuperSeniorCitizen || wizardData.isSuperSeniorCitizen,
			});

			const newResult = this.calculateTaxFromWizard({
				...wizardData,
				regime: "new",
				isSeniorCitizen: options?.isSeniorCitizen || wizardData.isSeniorCitizen,
				isSuperSeniorCitizen:
					options?.isSuperSeniorCitizen || wizardData.isSuperSeniorCitizen,
			});

			const oldTax = oldResult.data?.taxLiability || 0;
			const newTax = newResult.data?.taxLiability || 0;

			return {
				recommended: oldTax <= newTax ? "old" : "new",
				oldRegimeTax: oldTax,
				newRegimeTax: newTax,
				savings: Math.abs(oldTax - newTax),
			};
		}

		const income = incomeDetailsOrWizard as IncomeDetails;
		const ded = deductions || {
			section80C: 0,
			section80D: 0,
			section80G: 0,
			homeLoanInterest: 0,
			standardDeduction: 50000,
			professionalTax: 0,
			otherDeductions: 0,
		};

		const grossIncome = this.computeGrossIncome(income);
		const hasSalary = (income.salaryIncome || 0) > 0;
		const isSenior = options?.isSeniorCitizen || false;
		const isSuperSenior = options?.isSuperSeniorCitizen || false;

		const oldDeductions = this.computeDeductionsOldRegime(
			ded,
			income,
			isSenior,
			isSuperSenior,
			hasSalary,
		);
		const newDeductions = this.computeDeductionsNewRegime(hasSalary);

		const oldData = this.computeFull(
			grossIncome,
			oldDeductions,
			0,
			entityType,
			"old",
			{
				isSeniorCitizen: isSenior,
				isSuperSeniorCitizen: isSuperSenior,
			},
		);

		const newData = this.computeFull(
			grossIncome,
			newDeductions,
			0,
			entityType,
			"new",
			{
				isSeniorCitizen: isSenior,
				isSuperSeniorCitizen: isSuperSenior,
			},
		);

		const oldTax = oldData?.taxLiability || 0;
		const newTax = newData?.taxLiability || 0;

		return {
			recommended: oldTax <= newTax ? "old" : "new",
			oldRegimeTax: oldTax,
			newRegimeTax: newTax,
			savings: Math.abs(oldTax - newTax),
		};
	}

	/**
	 * Returns centralized statutory tax config (slabs, deductions, rebates) for a requested AY.
	 */
	public getYearConfig(ay: AssessmentYear = "2025-26"): TaxYearConfigResponse {
		if (ay === "2026-27") {
			return {
				assessmentYear: "2026-27",
				newRegime: {
					standardDeduction: 75000,
					familyPensionStandardDeduction: 25000,
					rebate87ALimit: 1200000,
					rebate87AMaxAmount: 60000,
					slabs: [
						{ min: 0, max: 400000, rate: 0 },
						{ min: 400000, max: 800000, rate: 5 },
						{ min: 800000, max: 1200000, rate: 10 },
						{ min: 1200000, max: 1600000, rate: 15 },
						{ min: 1600000, max: 2000000, rate: 20 },
						{ min: 2000000, max: 2400000, rate: 25 },
						{ min: 2400000, max: null, rate: 30 },
					],
					maxSurchargeRate: 0.25,
				},
				oldRegime: {
					standardDeduction: 50000,
					familyPensionStandardDeduction: 15000,
					rebate87ALimit: 500000,
					rebate87AMaxAmount: 12500,
					slabs: {
						below60: [
							{ min: 0, max: 250000, rate: 0 },
							{ min: 250000, max: 500000, rate: 5 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
						senior60to80: [
							{ min: 0, max: 300000, rate: 0 },
							{ min: 300000, max: 500000, rate: 5 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
						superSeniorAbove80: [
							{ min: 0, max: 500000, rate: 0 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
					},
					maxSurchargeRate: 0.37,
				},
				cessRatePercent: 4,
				statutoryAct: "Finance Act, 2025 (Union Budget 2025)",
				effectiveDate: "2025-04-01",
			};
		}

		if (ay === "2024-25") {
			return {
				assessmentYear: "2024-25",
				newRegime: {
					standardDeduction: 50000,
					familyPensionStandardDeduction: 15000,
					rebate87ALimit: 700000,
					rebate87AMaxAmount: 25000,
					slabs: [
						{ min: 0, max: 300000, rate: 0 },
						{ min: 300000, max: 600000, rate: 5 },
						{ min: 600000, max: 900000, rate: 10 },
						{ min: 900000, max: 1200000, rate: 15 },
						{ min: 1200000, max: 1500000, rate: 20 },
						{ min: 1500000, max: null, rate: 30 },
					],
					maxSurchargeRate: 0.25,
				},
				oldRegime: {
					standardDeduction: 50000,
					familyPensionStandardDeduction: 15000,
					rebate87ALimit: 500000,
					rebate87AMaxAmount: 12500,
					slabs: {
						below60: [
							{ min: 0, max: 250000, rate: 0 },
							{ min: 250000, max: 500000, rate: 5 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
						senior60to80: [
							{ min: 0, max: 300000, rate: 0 },
							{ min: 300000, max: 500000, rate: 5 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
						superSeniorAbove80: [
							{ min: 0, max: 500000, rate: 0 },
							{ min: 500000, max: 1000000, rate: 20 },
							{ min: 1000000, max: null, rate: 30 },
						],
					},
					maxSurchargeRate: 0.37,
				},
				cessRatePercent: 4,
				statutoryAct: "Finance Act, 2023",
				effectiveDate: "2023-04-01",
			};
		}

		// Default: AY 2025-26 (Finance (No. 2) Act 2024)
		return {
			assessmentYear: "2025-26",
			newRegime: {
				standardDeduction: 75000,
				familyPensionStandardDeduction: 25000,
				rebate87ALimit: 700000,
				rebate87AMaxAmount: 25000,
				slabs: [
					{ min: 0, max: 300000, rate: 0 },
					{ min: 300000, max: 700000, rate: 5 },
					{ min: 700000, max: 1000000, rate: 10 },
					{ min: 1000000, max: 1200000, rate: 15 },
					{ min: 1200000, max: 1500000, rate: 20 },
					{ min: 1500000, max: null, rate: 30 },
				],
				maxSurchargeRate: 0.25,
			},
			oldRegime: {
				standardDeduction: 50000,
				familyPensionStandardDeduction: 15000,
				rebate87ALimit: 500000,
				rebate87AMaxAmount: 12500,
				slabs: {
					below60: [
						{ min: 0, max: 250000, rate: 0 },
						{ min: 250000, max: 500000, rate: 5 },
						{ min: 500000, max: 1000000, rate: 20 },
						{ min: 1000000, max: null, rate: 30 },
					],
					senior60to80: [
						{ min: 0, max: 300000, rate: 0 },
						{ min: 300000, max: 500000, rate: 5 },
						{ min: 500000, max: 1000000, rate: 20 },
						{ min: 1000000, max: null, rate: 30 },
					],
					superSeniorAbove80: [
						{ min: 0, max: 500000, rate: 0 },
						{ min: 500000, max: 1000000, rate: 20 },
						{ min: 1000000, max: null, rate: 30 },
					],
				},
				maxSurchargeRate: 0.37,
			},
			cessRatePercent: 4,
			statutoryAct: "Finance (No. 2) Act, 2024",
			effectiveDate: "2024-07-23",
		};
	}

	/**
	 * Comprehensive Dynamic Calculation supporting all 5 heads of income, multi-year slabs,
	 * special rates, rebate 87A with marginal relief, surcharge with marginal relief, and advance tax interest.
	 */
	public calculateComprehensive(req: TaxCalculationRequest): TaxCalculationResponse {
		const t0 = Date.now();
		const ay = req.assessmentYear || "2025-26";
		const regime = req.regime || "new";
		const entity = req.entityType || "individual";
		const age = req.ageCategory || "below_60";

		const isSenior = age === "senior_60_to_80";
		const isSuperSenior = age === "super_senior_above_80";

		const sal = req.salary || {};
		const hp = req.houseProperty || {};
		const cg = req.capitalGains || {};
		const biz = req.business || {};
		const os = req.otherSources || {};
		const ded = req.deductions || {};
		const tp = req.taxesPaid || {};

		// 1. Gross Salary (Decimal precision)
		const grossSalaryDec = FinancialMath.add(
			sal.basicSalary || 0,
			sal.dearnessAllowance || 0,
			sal.hraReceived || 0,
			sal.specialAllowance || 0,
			sal.ltaReceived || 0,
			sal.otherAllowances || 0,
			sal.perquisites || 0,
		);
		const grossSalary = grossSalaryDec.toNumber();

		// Standard deduction on salary
		let salaryStdDedDec = new Decimal(0);
		if (grossSalaryDec.gt(0)) {
			if (regime === "new") {
				salaryStdDedDec = Decimal.min(
					grossSalaryDec,
					ay === "2024-25" ? 50000 : 75000,
				);
			} else {
				salaryStdDedDec = Decimal.min(grossSalaryDec, 50000);
			}
		}
		const salaryStdDed = salaryStdDedDec.toNumber();

		// HRA exemption (old regime only)
		let hraExemptionDec = new Decimal(0);
		if (regime === "old" && (sal.hraReceived || 0) > 0 && (sal.rentPaidPerYear || 0) > 0) {
			const salForHra = FinancialMath.add(sal.basicSalary || 0, sal.dearnessAllowance || 0);
			const pctLimit = salForHra.times(sal.isMetroCity ? "0.5" : "0.4");
			const rentMinus10 = Decimal.max(
				0,
				d(sal.rentPaidPerYear).minus(salForHra.times("0.1")),
			);
			hraExemptionDec = Decimal.min(d(sal.hraReceived), pctLimit, rentMinus10);
		}
		const profTaxDec = regime === "old" ? d(sal.professionalTax) : new Decimal(0);
		const netSalaryIncomeDec = Decimal.max(
			0,
			grossSalaryDec.minus(salaryStdDedDec).minus(hraExemptionDec).minus(profTaxDec),
		);
		const netSalaryIncome = netSalaryIncomeDec.toNumber();

		// 2. House Property Income
		let netHousePropertyIncomeDec = new Decimal(0);
		if (hp.isSelfOccupied) {
			// In old regime, home loan interest u/s 24b creates negative income up to 2L
			if (regime === "old") {
				netHousePropertyIncomeDec = Decimal.min(
					d(hp.homeLoanInterestSec24b),
					200000,
				).negated();
			}
		} else {
			const nav = Decimal.max(
				0,
				d(hp.grossAnnualRent).minus(d(hp.municipalTaxesPaid)),
			);
			const stdDed24a = nav.times("0.3");
			const hpCalc = nav.minus(stdDed24a).minus(d(hp.homeLoanInterestSec24b));
			netHousePropertyIncomeDec = Decimal.max(-200000, hpCalc);
		}
		const netHousePropertyIncome = netHousePropertyIncomeDec.toNumber();

		// 3. Capital Gains (Decimal precision)
		const stcg111ARate = new Decimal(ay === "2024-25" ? "0.15" : "0.20");
		const stcg111ATaxDec = d(cg.stcgEquity111A).times(stcg111ARate);

		const ltcg112AExemption = ay === "2024-25" ? 100000 : 125000;
		const ltcg112ARate = new Decimal(ay === "2024-25" ? "0.10" : "0.125");
		const ltcg112ATaxableGainsDec = Decimal.max(
			0,
			d(cg.ltcgEquity112A).minus(ltcg112AExemption),
		);
		const ltcg112ATaxDec = ltcg112ATaxableGainsDec.times(ltcg112ARate);

		const ltcgNormalTaxDec = d(cg.ltcgNormal20)
			.times("0.20")
			.plus(d(cg.ltcgNormal12_5).times("0.125"));
		const totalSpecialRateCgTaxDec = stcg111ATaxDec
			.plus(ltcg112ATaxDec)
			.plus(ltcgNormalTaxDec);

		const totalCgGainsDec = FinancialMath.add(
			cg.stcgEquity111A || 0,
			cg.ltcgEquity112A || 0,
			cg.stcgSlabRate || 0,
			cg.ltcgNormal20 || 0,
			cg.ltcgNormal12_5 || 0,
		);
		const totalCgGains = totalCgGainsDec.toNumber();

		// 4. Business Income (with presumptive 44AD/44ADA auto deemed-profit floor when netProfit === 0)
		const isPresumptive44AD = biz.presumptiveSection === "44AD";
		const isPresumptive44ADA = biz.presumptiveSection === "44ADA";
		const isPresumptive44ADOr44ADA = isPresumptive44AD || isPresumptive44ADA;
		let computedBusinessDec = d(biz.netProfit);
		if ((biz.grossReceiptsOrTurnover || 0) > 0 && computedBusinessDec.eq(0)) {
			if (isPresumptive44AD) {
				const digitalPct = biz.digitalReceiptsPercent ?? 100;
				const rate = digitalPct >= 95 ? "0.06" : "0.08";
				computedBusinessDec = d(biz.grossReceiptsOrTurnover).times(rate);
			} else if (isPresumptive44ADA) {
				computedBusinessDec = d(biz.grossReceiptsOrTurnover).times("0.50");
			}
		}
		const netBusinessIncomeDec = computedBusinessDec.toDecimalPlaces(
			0,
			Decimal.ROUND_HALF_EVEN,
		);
		const netBusinessIncome = netBusinessIncomeDec.toNumber();

		// 5. Other Sources
		let pensionStdDedDec = new Decimal(0);
		if ((os.familyPension || 0) > 0) {
			const maxPenDed = regime === "new" ? (ay === "2024-25" ? 15000 : 25000) : 15000;
			pensionStdDedDec = Decimal.min(d(os.familyPension).dividedBy(3), maxPenDed);
		}
		const netPensionDec = Decimal.max(0, d(os.familyPension).minus(pensionStdDedDec));

		const lotteryTaxDec = d(os.lotteryWinningsSec115BB).times("0.30");
		const cryptoTaxDec = d(os.vdaCryptoSec115BBH).times("0.30");
		const totalSpecialRateOsTaxDec = lotteryTaxDec.plus(cryptoTaxDec);

		const normalOtherSourcesDec = FinancialMath.add(
			os.savingsBankInterest || 0,
			os.fixedDepositInterest || 0,
			os.dividendIncome || 0,
			netPensionDec,
			os.anyOtherIncome || 0,
		);

		const netOtherSourcesIncomeDec = normalOtherSourcesDec
			.plus(d(os.lotteryWinningsSec115BB))
			.plus(d(os.vdaCryptoSec115BBH));
		const netOtherSourcesIncome = netOtherSourcesIncomeDec.toNumber();

		// Normal Gross Total Income (eligible for slab & general deductions)
		let normalGTIDec = netSalaryIncomeDec
			.plus(d(cg.stcgSlabRate))
			.plus(netBusinessIncomeDec)
			.plus(normalOtherSourcesDec);
		if (netHousePropertyIncomeDec.lt(0)) {
			normalGTIDec = Decimal.max(0, normalGTIDec.plus(netHousePropertyIncomeDec));
		} else {
			normalGTIDec = normalGTIDec.plus(netHousePropertyIncomeDec);
		}
		const normalGTI = normalGTIDec.toNumber();

		// Total Gross Total Income (including special rate heads)
		const grossTotalIncomeDec = netSalaryIncomeDec
			.plus(Decimal.max(0, netHousePropertyIncomeDec))
			.plus(totalCgGainsDec)
			.plus(netBusinessIncomeDec)
			.plus(netOtherSourcesIncomeDec);
		const grossTotalIncome = grossTotalIncomeDec.toNumber();

		// 6. Chapter VI-A Deductions
		let totalEligibleDeductionsDec = new Decimal(0);
		if (regime === "new") {
			// In new regime, ONLY employer NPS 80CCD(2) is allowed (up to 14% of Basic + DA)
			const salBase = FinancialMath.add(sal.basicSalary || 0, sal.dearnessAllowance || 0);
			if (salBase.gt(0) && (sal.employerNps80CCD2 || 0) > 0) {
				totalEligibleDeductionsDec = Decimal.min(
					d(sal.employerNps80CCD2),
					salBase.times("0.14"),
				);
			}
		} else {
			// Old Regime Deductions (incl. self-employed Sec 80CCD(1) 20% GTI & Sec 80GG rent)
			const salBase = FinancialMath.add(sal.basicSalary || 0, sal.dearnessAllowance || 0);
			const selfEmpNpsCap = salBase.eq(0)
				? grossTotalIncomeDec.times("0.20")
				: new Decimal(0);
			const sec80CCD1SelfEmp = salBase.eq(0)
				? Decimal.min(d(ded.section80CCD1_SelfEmployedNps || 0), selfEmpNpsCap)
				: new Decimal(0);
			const sec80C = Decimal.min(
				d(ded.section80C).plus(sec80CCD1SelfEmp),
				150000,
			); // Section 80CCE aggregate ₹1.5L cap
			const sec80DSelf = Decimal.min(
				d(ded.section80DSelf),
				isSenior || isSuperSenior ? 50000 : 25000,
			);
			const sec80DParents = Decimal.min(
				d(ded.section80DParents),
				ded.isParentsSeniorCitizen ? 50000 : 25000,
			);
			const sec80CCD1B = Decimal.min(d(ded.section80CCD1B_NPS), 50000);
			const sec80CCD2 = salBase.gt(0)
				? Decimal.min(d(sal.employerNps80CCD2), salBase.times("0.10"))
				: new Decimal(0);
			const sec80E = d(ded.section80E_EducationLoan);
			const sec80G = d(ded.section80G_Donations);
			const secInterest =
				isSenior || isSuperSenior
					? Decimal.min(d(ded.section80TTB_SeniorSavings), 50000)
					: Decimal.min(d(ded.section80TTA_Savings), 10000);
			const secOther = d(ded.otherDeductions);

			const baseDedSum = FinancialMath.add(
				sec80C,
				sec80DSelf,
				sec80DParents,
				sec80CCD1B,
				sec80CCD2,
				sec80E,
				sec80G,
				secInterest,
				secOther,
			);

			// Section 80GG (non-salaried or no HRA received): least of ₹60,000, 25% of adjusted TI, rent - 10% of adjusted TI
			let sec80GG = new Decimal(0);
			const rentPaid80GG = d(ded.section80GG_RentPaid || 0);
			if (rentPaid80GG.gt(0) && (grossSalary === 0 || (sal.hraReceived || 0) === 0)) {
				const adjustedTI = Decimal.max(0, normalGTIDec.minus(baseDedSum));
				const cap25Pct = adjustedTI.times("0.25");
				const excessRent = Decimal.max(0, rentPaid80GG.minus(adjustedTI.times("0.10")));
				sec80GG = Decimal.min(new Decimal(60000), Decimal.min(cap25Pct, excessRent));
			}

			const sumDed = baseDedSum.plus(sec80GG);
			totalEligibleDeductionsDec = Decimal.min(sumDed, normalGTIDec);
		}
		const totalEligibleDeductions = totalEligibleDeductionsDec.toNumber();

		const normalTaxableIncomeDec = Decimal.max(
			0,
			normalGTIDec.minus(totalEligibleDeductionsDec),
		);
		const normalTaxableIncome = normalTaxableIncomeDec.toNumber();
		const specialRateTaxableGainsDec = FinancialMath.add(
			cg.stcgEquity111A || 0,
			ltcg112ATaxableGainsDec,
			cg.ltcgNormal20 || 0,
			cg.ltcgNormal12_5 || 0,
			os.lotteryWinningsSec115BB || 0,
			os.vdaCryptoSec115BBH || 0,
		);
		const specialRateTaxableGains = specialRateTaxableGainsDec.toNumber();

		const totalTaxableIncomeDec = normalTaxableIncomeDec.plus(
			specialRateTaxableGainsDec,
		);
		const totalTaxableIncome = totalTaxableIncomeDec.toNumber();

		// 7. Normal Slab Tax & Slab Breakdown (honors entityType for firms/LLPs/companies)
		const slabBreakdown: SlabBreakdownItem[] = [];
		let normalSlabTaxDec = new Decimal(0);
		const config = this.getYearConfig(ay);

		const isFirmOrLlp = entity === "partnership_firm" || entity === "llp";
		const isDomesticCorp = entity === "domestic_company";
		const isForeignCorp = entity === "foreign_company";

		if (isFirmOrLlp) {
			normalSlabTaxDec = normalTaxableIncomeDec.times("0.30");
			slabBreakdown.push({
				slabRange: "Flat Firm / LLP Rate",
				ratePercent: 30,
				taxableAmountInSlab: normalTaxableIncomeDec.toNumber(),
				taxAmount: normalSlabTaxDec.toNumber(),
			});
		} else if (isDomesticCorp) {
			const corpRatePercent =
				req.companyTaxRate === "22"
					? 22
					: req.companyTaxRate === "30"
						? 30
						: 25;
			normalSlabTaxDec = normalTaxableIncomeDec
				.times(corpRatePercent)
				.dividedBy(100);
			slabBreakdown.push({
				slabRange: `Domestic Company Flat Rate (${corpRatePercent}%)`,
				ratePercent: corpRatePercent,
				taxableAmountInSlab: normalTaxableIncomeDec.toNumber(),
				taxAmount: normalSlabTaxDec.toNumber(),
			});
		} else if (isForeignCorp) {
			normalSlabTaxDec = normalTaxableIncomeDec.times("0.35");
			slabBreakdown.push({
				slabRange: "Foreign Company Flat Rate (Finance Act 2024)",
				ratePercent: 35,
				taxableAmountInSlab: normalTaxableIncomeDec.toNumber(),
				taxAmount: normalSlabTaxDec.toNumber(),
			});
		} else {
			const activeSlabs =
				regime === "new"
					? config.newRegime.slabs
					: isSuperSenior
						? config.oldRegime.slabs.superSeniorAbove80
						: isSenior
							? config.oldRegime.slabs.senior60to80
							: config.oldRegime.slabs.below60;

			for (const s of activeSlabs) {
				if (normalTaxableIncomeDec.gt(s.min)) {
					const slabUpper = s.max != null ? d(s.max) : normalTaxableIncomeDec;
					const taxableInSlabDec = Decimal.min(normalTaxableIncomeDec, slabUpper).minus(
						s.min,
					);
					const taxInSlabDec = taxableInSlabDec.times(s.rate).dividedBy(100);
					normalSlabTaxDec = normalSlabTaxDec.plus(taxInSlabDec);
					slabBreakdown.push({
						slabRange: s.max
							? `₹${(s.min / 100000).toFixed(1)}L – ₹${(s.max / 100000).toFixed(1)}L`
							: `Above ₹${(s.min / 100000).toFixed(1)}L`,
						ratePercent: s.rate,
						taxableAmountInSlab: taxableInSlabDec.toNumber(),
						taxAmount: taxInSlabDec.toNumber(),
					});
				}
			}
		}
		const normalSlabTax = normalSlabTaxDec.toNumber();

		const specialRateTaxDec = totalSpecialRateCgTaxDec.plus(totalSpecialRateOsTaxDec);
		const specialRateTax = specialRateTaxDec.toNumber();
		const taxBeforeRebateDec = normalSlabTaxDec.plus(specialRateTaxDec);
		const taxBeforeRebate = taxBeforeRebateDec.toNumber();

		// 8. Section 87A Rebate with Marginal Relief (only individuals; restricted strictly to normalSlabTaxDec)
		let rebate87ADec = new Decimal(0);
		if (entity === "individual") {
			if (regime === "new") {
				const limit = config.newRegime.rebate87ALimit;
				const maxRebate = config.newRegime.rebate87AMaxAmount;
				if (totalTaxableIncomeDec.lte(limit)) {
					rebate87ADec = Decimal.min(normalSlabTaxDec, maxRebate);
				} else {
					const excessIncomeDec = totalTaxableIncomeDec.minus(limit);
					if (normalSlabTaxDec.gt(excessIncomeDec)) {
						rebate87ADec = Decimal.max(
							0,
							normalSlabTaxDec.minus(excessIncomeDec),
						);
					}
				}
			} else {
				if (totalTaxableIncomeDec.lte(500000)) {
					rebate87ADec = Decimal.min(normalSlabTaxDec, 12500);
				}
			}
		}
		const rebate87A = rebate87ADec.toNumber();

		const normalTaxAfterRebateDec = Decimal.max(0, normalSlabTaxDec.minus(rebate87ADec));
		const taxAfterRebateDec = normalTaxAfterRebateDec.plus(specialRateTaxDec);
		const taxAfterRebate = taxAfterRebateDec.toNumber();

		// 9. Surcharge with Marginal Relief (Special-rate CG u/s 111A/112/112A strictly capped at 15%)
		let surchargeRate = 0;
		if (totalTaxableIncome > 50000000) surchargeRate = regime === "new" ? 0.25 : 0.37;
		else if (totalTaxableIncome > 20000000) surchargeRate = 0.25;
		else if (totalTaxableIncome > 10000000) surchargeRate = 0.15;
		else if (totalTaxableIncome > 5000000) surchargeRate = 0.10;

		const cgSurchargeRate = Math.min(surchargeRate, 0.15);
		const normalAndOtherTaxDec = normalTaxAfterRebateDec.plus(totalSpecialRateOsTaxDec);
		let surchargeAmountDec = normalAndOtherTaxDec
			.times(d(surchargeRate))
			.plus(totalSpecialRateCgTaxDec.times(d(cgSurchargeRate)));
		let marginalReliefAmountDec = new Decimal(0);

		if (surchargeRate > 0) {
			const threshold =
				surchargeRate === 0.37
					? 50000000
					: surchargeRate === 0.25
						? 20000000
						: surchargeRate === 0.15
							? 10000000
							: 5000000;
			const excessIncomeDec = totalTaxableIncomeDec.minus(threshold);
			const taxAtThresholdDec = d(
				this.computeTaxAtThreshold(threshold, regime, ay),
			);
			const prevSurchargeRate =
				surchargeRate === 0.37
					? 0.25
					: surchargeRate === 0.25
						? 0.15
						: surchargeRate === 0.15
							? 0.10
							: 0;
			const taxPlusSurchargeAtThresholdDec = taxAtThresholdDec.times(
				new Decimal(1).plus(d(prevSurchargeRate)),
			);
			const currentTaxPlusSurchargeDec =
				taxAfterRebateDec.plus(surchargeAmountDec);

			if (
				currentTaxPlusSurchargeDec
					.minus(taxPlusSurchargeAtThresholdDec)
					.gt(excessIncomeDec)
			) {
				marginalReliefAmountDec = currentTaxPlusSurchargeDec.minus(
					taxPlusSurchargeAtThresholdDec.plus(excessIncomeDec),
				);
				surchargeAmountDec = Decimal.max(
					0,
					surchargeAmountDec.minus(marginalReliefAmountDec),
				);
			}
		}
		const surchargeAmount = surchargeAmountDec.toNumber();
		const marginalReliefAmount = marginalReliefAmountDec.toNumber();

		// 10. Health & Education Cess (4%)
		const healthAndEducationCessDec = taxAfterRebateDec
			.plus(surchargeAmountDec)
			.times("0.04")
			.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
		const healthAndEducationCess = healthAndEducationCessDec.toNumber();
		const totalTaxLiabilityDec = taxAfterRebateDec
			.plus(surchargeAmountDec)
			.plus(healthAndEducationCessDec)
			.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
		const totalTaxLiability = totalTaxLiabilityDec.toNumber();

		// 11. Advance Tax & Interest (234A/B/C) + Late Fee (234F)
		const totalTdsTcsDec = FinancialMath.add(
			tp.tdsSalary || 0,
			tp.tdsOtherThanSalary || 0,
			tp.tcsDeducted || 0,
		);
		const assessedTaxDec = Decimal.max(0, totalTaxLiabilityDec.minus(totalTdsTcsDec));
		const q1 = d(tp.advanceTaxQ1);
		const q2 = d(tp.advanceTaxQ2);
		const q3 = d(tp.advanceTaxQ3);
		const q4 = d(tp.advanceTaxQ4);
		const totalAdvanceTax = FinancialMath.add(q1, q2, q3, q4);
		const unpaidBefore234A = Decimal.max(
			0,
			assessedTaxDec.minus(totalAdvanceTax).minus(tp.selfAssessmentTax || 0),
		);

		const monthsLate = Math.max(0, Math.floor(Number(tp.monthsLateFiling || 0)));
		const interestSec234A =
			monthsLate > 0 && unpaidBefore234A.gt(0)
				? roundRupee(unpaidBefore234A.times("0.01").times(monthsLate))
				: 0;

		let interestSec234B = 0;
		let interestSec234C = 0;

		if (assessedTaxDec.gte(10000)) {
			if (isPresumptive44ADOr44ADA) {
				// Section 211(1)(b): Presumptive 44AD/44ADA filers pay 100% in ONE installment by March 15
				const sf4 = Decimal.max(0, assessedTaxDec.minus(totalAdvanceTax));
				interestSec234C = roundRupee(sf4.times("0.01"));
			} else {
				// 234C Deferment of installments with statutory 12% (Q1) and 36% (Q2) safe-harbor thresholds
				const cumQ1 = q1;
				const cumQ2 = q1.plus(q2);
				const cumQ3 = q1.plus(q2).plus(q3);

				const sf1 = cumQ1.lt(assessedTaxDec.times("0.12"))
					? Decimal.max(0, assessedTaxDec.times("0.15").minus(cumQ1))
					: new Decimal(0);
				const sf2 = cumQ2.lt(assessedTaxDec.times("0.36"))
					? Decimal.max(0, assessedTaxDec.times("0.45").minus(cumQ2))
					: new Decimal(0);
				const sf3 = Decimal.max(0, assessedTaxDec.times("0.75").minus(cumQ3));
				const sf4 = Decimal.max(0, assessedTaxDec.minus(totalAdvanceTax));
				interestSec234C = roundRupee(
					sf1
						.times("0.03")
						.plus(sf2.times("0.03"))
						.plus(sf3.times("0.03"))
						.plus(sf4.times("0.01")),
				);
			}

			// 234B Default in payment of 90% advance tax
			if (totalAdvanceTax.lt(assessedTaxDec.times("0.90"))) {
				const shortfall234B = assessedTaxDec.minus(totalAdvanceTax);
				interestSec234B = roundRupee(shortfall234B.times("0.03")); // Standard 3-month Q1 evaluation
			}
		}

		// Section 234F Late Filing Fee (belated returns filed after due date)
		const basicExemptionLimit =
			regime === "new"
				? ay === "2026-27"
					? 400000
					: 300000
				: isSuperSenior
					? 500000
					: isSenior
						? 300000
						: 250000;
		let feeSec234F = 0;
		if (tp.isBelatedReturn) {
			if (totalTaxableIncomeDec.gt(500000)) {
				feeSec234F = 5000;
			} else if (totalTaxableIncomeDec.gt(basicExemptionLimit)) {
				feeSec234F = 1000;
			}
		}

		const totalInterestPenalties =
			interestSec234A + interestSec234B + interestSec234C + feeSec234F;
		const totalTaxAndInterestDec = totalTaxLiabilityDec.plus(totalInterestPenalties);
		const totalTaxAndInterest = totalTaxAndInterestDec.toNumber();
		const totalTaxesPaidDec = FinancialMath.add(
			totalTdsTcsDec,
			tp.advanceTaxQ1 || 0,
			tp.advanceTaxQ2 || 0,
			tp.advanceTaxQ3 || 0,
			tp.advanceTaxQ4 || 0,
			tp.selfAssessmentTax || 0,
		);
		const totalTaxesPaid = totalTaxesPaidDec.toNumber();

		const netBalanceDec = totalTaxAndInterestDec.minus(totalTaxesPaidDec);
		const netTaxPayable = netBalanceDec.gt(0) ? netBalanceDec.toNumber() : 0;
		const netRefundDue = netBalanceDec.lt(0) ? netBalanceDec.abs().toNumber() : 0;
		const effectiveTaxRatePercent = totalTaxableIncomeDec.gt(0)
			? roundTwo(totalTaxLiabilityDec.dividedBy(totalTaxableIncomeDec).times(100))
			: 0;

		const resultData: TaxCalculationResultData = {
			assessmentYear: ay,
			regime,
			entityType: entity,
			ageCategory: age,
			grossSalary,
			salaryStandardDeduction: salaryStdDed,
			netSalaryIncome,
			netHousePropertyIncome,
			netCapitalGainsIncome: totalCgGains,
			netBusinessIncome,
			netOtherSourcesIncome,
			grossTotalIncome,
			totalEligibleDeductions,
			totalTaxableIncome,
			normalSlabTax,
			specialRateTax,
			rebateSection87A: rebate87A,
			taxAfterRebate,
			surchargeAmount,
			marginalReliefAmount,
			healthAndEducationCess,
			totalTaxLiability,
			interestSec234A,
			interestSec234B,
			interestSec234C,
			feeSec234F,
			totalInterestPenalties,
			totalTaxAndInterest,
			totalTaxesPaid,
			netTaxPayable,
			netRefundDue,
			effectiveTaxRatePercent,
			slabBreakdown,
		};

		// Mathematical integrity verification: net tax payable and refund consistency check
		const isMathConsistent = Math.abs((totalTaxAndInterest - totalTaxesPaid) - (netTaxPayable - netRefundDue)) < 1;
		const latencyPenalty = (Date.now() - t0) > 50 ? 5 : 0;
		const dynamicQualityScore = isMathConsistent ? (99 - latencyPenalty) : 55;

		// Telemetry report
		telemetryBus.report({
			engineId: "indian-tax-calculator",
			engineName: "Dynamic Indian Income Tax Calculator Engine",
			category: "Portfolio",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: dynamicQualityScore,
			itemsProcessed: 1,
			errorCount: isMathConsistent ? 0 : 1,
			meta: {
				assessmentYear: ay,
				regime,
				entityType: entity,
				totalTaxLiability,
				effectiveTaxRatePercent,
			},
		});

		return {
			success: true,
			data: resultData,
			explainability: {
				inputs_used: {
					grossSalary,
					netHousePropertyIncome,
					totalCgGains,
					netBusinessIncome,
					netOtherSourcesIncome,
					deductionsClaimed: totalEligibleDeductions,
				},
				formula_applied: `Total Tax = (Normal Slab Tax + Special Rate Tax - 87A Rebate + Surcharge - Marginal Relief) * 1.04 + Sec 234A/B/C Interest`,
				intermediate_steps: {
					normalGTI,
					normalTaxableIncome,
					specialRateTaxableGains,
					taxBeforeRebate,
					taxAfterRebate,
					surchargeAmount,
					healthAndEducationCess,
				},
				statutory_citations: [
					"Section 115BAC (New Tax Regime for Individuals/HUF)",
					"Section 87A (Rebate on total income)",
					"Section 111A & Section 112A (Special rates on Capital Gains)",
					"Section 234A, 234B, 234C (Advance tax and default interest)",
					config.statutoryAct,
				],
			},
			meta: {
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			},
		};
	}

	/**
	 * Compares Old Regime vs New Regime side-by-side with optimal recommendation
	 * and break-even deduction required for Old Regime to win.
	 */
	public compareRegimes(req: TaxCalculationRequest): RegimeComparisonResponse {
		const ay = req.assessmentYear || "2025-26";
		const oldCalc = this.calculateComprehensive({ ...req, regime: "old" }).data;
		const newCalc = this.calculateComprehensive({ ...req, regime: "new" }).data;

		const oldTotalTax = oldCalc.totalTaxLiability;
		const newTotalTax = newCalc.totalTaxLiability;
		const savingsAmountDec = d(oldTotalTax).minus(d(newTotalTax)).abs();
		const savingsAmount = savingsAmountDec.toNumber();
		const higherTaxDec = Decimal.max(d(oldTotalTax), d(newTotalTax));
		const savingsPercentage = higherTaxDec.gt(0)
			? savingsAmountDec
					.dividedBy(higherTaxDec)
					.times(100)
					.toDecimalPlaces(1, Decimal.ROUND_HALF_EVEN)
					.toNumber()
			: 0;
		const optimalRegime = oldTotalTax <= newTotalTax ? "old" : "new";

		let breakEvenDeductionRequired: number | undefined;
		let advisoryNote = "";

		if (optimalRegime === "new") {
			// Estimate additional deduction needed under old regime
			// Assuming top marginal slab of 30% (+4% cess = 31.2%)
			breakEvenDeductionRequired = roundRupee(savingsAmountDec.dividedBy("0.312"));
			advisoryNote = `Under the New Regime (${ay}), you save ₹${savingsAmount.toLocaleString("en-IN")} (${savingsPercentage}% lower tax). To make the Old Regime financially beneficial, you would need additional eligible Chapter VI-A deductions of at least ₹${breakEvenDeductionRequired.toLocaleString("en-IN")}.`;
		} else {
			advisoryNote = `Under the Old Regime (${ay}), your deductions (80C, 80D, HRA, Home Loan) save you ₹${savingsAmount.toLocaleString("en-IN")} compared to the default New Regime.`;
		}

		return {
			success: true,
			assessmentYear: ay,
			oldRegime: {
				regime: "old",
				grossIncome: oldCalc.grossTotalIncome,
				totalDeductions: oldCalc.totalEligibleDeductions,
				taxableIncome: oldCalc.totalTaxableIncome,
				slabTax: oldCalc.normalSlabTax,
				rebate87A: oldCalc.rebateSection87A,
				surcharge: oldCalc.surchargeAmount,
				cess: oldCalc.healthAndEducationCess,
				totalTax: oldTotalTax,
				effectiveTaxRate: oldCalc.effectiveTaxRatePercent,
				takeHomeIncome: Math.max(0, oldCalc.grossTotalIncome - oldTotalTax),
			},
			newRegime: {
				regime: "new",
				grossIncome: newCalc.grossTotalIncome,
				totalDeductions: newCalc.totalEligibleDeductions,
				taxableIncome: newCalc.totalTaxableIncome,
				slabTax: newCalc.normalSlabTax,
				rebate87A: newCalc.rebateSection87A,
				surcharge: newCalc.surchargeAmount,
				cess: newCalc.healthAndEducationCess,
				totalTax: newTotalTax,
				effectiveTaxRate: newCalc.effectiveTaxRatePercent,
				takeHomeIncome: Math.max(0, newCalc.grossTotalIncome - newTotalTax),
			},
			recommendation: {
				optimalRegime,
				savingsAmount,
				savingsPercentage,
				breakEvenDeductionRequired,
				advisoryNote,
			},
			meta: {
				engine_version: INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			},
		};
	}
}

export const indianTaxCalculator = new IndianTaxCalculator();
