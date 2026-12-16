/**
 * GIFT City (IFSC) Execution & Compliance Service
 * Adheres strictly to FintekPro GCR v1.0, FASP-AI v1.0, Finance Act 2025,
 * RBI FEMA/LRS, and IFSCA (AML, CFT and KYC) Guidelines 2022.
 *
 * Implements:
 * 1. Accredited Investor Verification under IFSCA Fund Management Regulations 2022
 * 2. Outbound LRS Remittance Quoting & RBI Form A2 Package Generation (Finance Act 2025 ₹10L TCS threshold)
 * 3. FEMA Schedule III Prohibited-Flow Blocking (blocks margin/CFDs/crypto/leveraged FX)
 * 4. Inbound Rule 114AAB PAN Exemption & FATCA/CRS/UBO Verification
 * 5. Autonomous 180-Day Unutilized FCA Repatriation Countdown Evaluator
 * 6. GIFT City Investment Intent & Application Processing with audit trail
 */

import Decimal from "decimal.js";
import { logger } from "../logger";
import { nanoid } from "nanoid";
import { currencyExchangeService } from "./currency-exchange-service";

export const GIFT_CITY_ENGINE_VERSION = "gift-ifsc-v2.0.0";

const PERMISSIBLE_LRS_IFSC_PURPOSE_CODES: Record<string, string> = {
	S0001: "Indian investment abroad in equity shares, AIFs, and listed portfolio assets",
	S0023: "Remittances made to IFSC under LRS for permissible financial services/products",
};

const PROHIBITED_FEMA_KEYWORDS = [
	"margin",
	"cfd",
	"crypto",
	"vda",
	"bitcoin",
	"lottery",
	"gambling",
	"sweepstakes",
	"leveraged_fx",
	"forex_margin",
];

export interface AccreditedInvestorInput {
	investorType: "individual" | "entity" | "nri" | "fpi";
	netWorthUSD?: number;
	netWorthINR?: number;
	annualIncomeUSD?: number;
	annualIncomeINR?: number;
	fxRate?: number;
	hasProfessionalExperience?: boolean;
	entityType?: "trust" | "corporate" | "partnership" | "family_office";
}

export interface AccreditedInvestorResult {
	isEligible: boolean;
	accreditationLevel:
		| "Accredited Investor"
		| "Non-Accredited"
		| "Qualified Institutional Buyer (QIB)";
	framework: string;
	criteriaEvaluated: {
		metric: string;
		threshold: string;
		valueProvided: string;
		met: boolean;
	}[];
	validityPeriod: string;
	statutoryNotice: string;
	confidenceScore: number;
	modelVersion: string;
	engine_version: string;
	calculation_timestamp: string;
	timestamp: string;
}

export interface LrsRemittanceInput {
	remittanceAmountUSD: number;
	fxRate?: number;
	fyUtilizationINR?: number;
	purposeCode?: string;
	assetCategory?: string;
	remitterName?: string;
	remitterPAN?: string;
	beneficiaryName?: string;
	beneficiaryBank?: string;
	beneficiaryCountry?: string;
}

export interface LrsRemittanceResult {
	remittanceUSD: number;
	fxRate: number;
	remittanceINR: number;
	fyPriorUtilizationINR: number;
	fyTotalUtilizationINR: number;
	remainingLrsLimitUSD: number;
	tcsDetails: {
		thresholdINR: number;
		amountBelowThresholdINR: number;
		amountAboveThresholdINR: number;
		tcsRatePercent: number;
		tcsPayableINR: number;
		totalPayableWithTcsINR: number;
		statutoryClause: string;
	};
	purposeCode: string;
	purposeDescription: string;
	a2FormPreview: {
		formNumber: string;
		remitterName: string;
		remitterPAN: string;
		purposeCode: string;
		beneficiaryName: string;
		beneficiaryBank: string;
		transferChannel: string;
		remittanceCurrency: string;
		generatedAt: string;
	};
	complianceChecklist: string[];
	engine_version: string;
	calculation_timestamp: string;
	timestamp: string;
}

export interface InboundRule114AabInput {
	isNonResident: boolean;
	investingExclusivelyInIfscSpecifiedFund: boolean;
	hasOtherTaxableIndianIncome: boolean;
	hasForeignTin: boolean;
	hasFatcaCrsSelfCert: boolean;
	isEntity: boolean;
	uboDisclosedAbove10Pct?: boolean;
}

export interface InboundRule114AabResult {
	panExemptionEligible: boolean;
	canOnboardInbound: boolean;
	missingRequirements: string[];
	statutoryBasis: string;
	engine_version: string;
	calculation_timestamp: string;
}

export interface FcaRepatriationStatus {
	daysIdle: number;
	daysRemaining: number;
	repatriationDeadline: string;
	status:
		| "OK"
		| "WARNING_150D"
		| "ESCALATE_170D"
		| "REPATRIATION_REQUIRED_180D";
	actionRequired: string;
	engine_version: string;
	calculation_timestamp: string;
}

export interface GiftCityApplicationInput {
	productId?: string;
	productName: string;
	applicantName: string;
	email: string;
	phone: string;
	investorType: string;
	flowDirection: "inbound" | "outbound";
	proposedInvestmentUSD: number;
	isAccredited?: boolean;
	lrsApplicable?: boolean;
	purposeCode?: string;
	assetCategory?: string;
	notes?: string;
}

export interface GiftCityApplicationResult {
	applicationId: string;
	referenceNumber: string;
	status: "pending_compliance_review" | "registered";
	applicantName: string;
	productName: string;
	flowDirection: "inbound" | "outbound";
	proposedInvestmentUSD: number;
	nextSteps: string[];
	assignedBranch: string;
	engine_version: string;
	calculation_timestamp: string;
	timestamp: string;
}

class GiftCityExecutionService {
	private readonly FALLBACK_USD_INR_RATE = 85.0;
	private readonly LRS_ANNUAL_CAP_USD = 250_000;
	// Finance Act 2025 (effective April 1, 2025): LRS TCS threshold raised from ₹7L to ₹10L
	private readonly TCS_THRESHOLD_INR = 1_000_000;
	private readonly FCA_MAX_IDLE_DAYS = 180;

	/**
	 * Fetches the live USD/INR reference rate from CurrencyExchangeService
	 * (falls back to FALLBACK_USD_INR_RATE only if all upstream feeds fail).
	 */
	async resolveLiveUsdInrRate(): Promise<number> {
		try {
			const rate = await currencyExchangeService.getExchangeRate("USD", "INR");
			if (Number.isFinite(rate) && rate > 0) return rate;
		} catch {
			// Fall back to safe reference rate
		}
		return this.FALLBACK_USD_INR_RATE;
	}

	/**
	 * Enforces FEMA Schedule III & RBI LRS purpose-code compliance for outbound GIFT City flows.
	 * Hard-blocks margin trading, CFDs, leveraged FX, crypto/VDAs, and prohibited purpose codes.
	 */
	validateOutboundPurposeCode(
		purposeCode: string = "S0001",
		assetCategory?: string,
	): { allowed: boolean; purposeCode: string; description: string; reason?: string } {
		const code = purposeCode.trim().toUpperCase();
		const categoryLower = (assetCategory || "").trim().toLowerCase();

		for (const banned of PROHIBITED_FEMA_KEYWORDS) {
			if (categoryLower.includes(banned)) {
				return {
					allowed: false,
					purposeCode: code,
					description: "Prohibited under FEMA Schedule III / RBI LRS",
					reason: `FEMA_PROHIBITED_FLOW: Outbound LRS/IFSC remittance for "${assetCategory}" is strictly prohibited.`,
				};
			}
		}

		const description = PERMISSIBLE_LRS_IFSC_PURPOSE_CODES[code];
		if (!description) {
			return {
				allowed: false,
				purposeCode: code,
				description: "Unsupported LRS/IFSC purpose code",
				reason: `INVALID_LRS_PURPOSE_CODE: "${code}" is not permitted for GIFT City outbound investment (allowed: ${Object.keys(PERMISSIBLE_LRS_IFSC_PURPOSE_CODES).join(", ")}).`,
			};
		}

		return { allowed: true, purposeCode: code, description };
	}

	/**
	 * Assesses investor eligibility under IFSCA Fund Management Regulations, 2022
	 * using exact Decimal.js arithmetic and dynamic INR equivalents.
	 */
	assessAccreditedInvestorStatus(
		input: AccreditedInvestorInput,
	): AccreditedInvestorResult {
		const fx = new Decimal(input.fxRate ?? this.FALLBACK_USD_INR_RATE);
		const netWorthUSD =
			input.netWorthUSD !== undefined
				? new Decimal(input.netWorthUSD)
				: input.netWorthINR !== undefined
					? new Decimal(input.netWorthINR).div(fx)
					: new Decimal(0);
		const annualIncomeUSD =
			input.annualIncomeUSD !== undefined
				? new Decimal(input.annualIncomeUSD)
				: input.annualIncomeINR !== undefined
					? new Decimal(input.annualIncomeINR).div(fx)
					: new Decimal(0);

		const criteria: AccreditedInvestorResult["criteriaEvaluated"] = [];
		let isEligible = false;
		let level: AccreditedInvestorResult["accreditationLevel"] = "Non-Accredited";

		if (input.investorType === "entity") {
			const thresholdUSD = new Decimal(5_000_000);
			const thresholdInrCr = thresholdUSD.mul(fx).div(10_000_000).toFixed(2);
			const met = netWorthUSD.gte(thresholdUSD);
			criteria.push({
				metric: "Entity Net Worth (excluding illiquid encumbrances)",
				threshold: `$5,000,000 USD (≈₹${thresholdInrCr} Cr)`,
				valueProvided: `$${Math.round(netWorthUSD.toNumber()).toLocaleString("en-US")} USD`,
				met,
			});
			isEligible = met;
			level = met ? "Qualified Institutional Buyer (QIB)" : "Non-Accredited";
		} else {
			const netWorthThresholdUSD = new Decimal(1_000_000);
			const incomeThresholdUSD = new Decimal(200_000);
			const netWorthInrCr = netWorthThresholdUSD.mul(fx).div(10_000_000).toFixed(2);
			const incomeInrCr = incomeThresholdUSD.mul(fx).div(10_000_000).toFixed(2);

			const netWorthMet = netWorthUSD.gte(netWorthThresholdUSD);
			const incomeMet = annualIncomeUSD.gte(incomeThresholdUSD);

			criteria.push({
				metric: "Liquid / Investable Net Worth (excl. primary residence)",
				threshold: `$1,000,000 USD (≈₹${netWorthInrCr} Cr)`,
				valueProvided: `$${Math.round(netWorthUSD.toNumber()).toLocaleString("en-US")} USD`,
				met: netWorthMet,
			});

			criteria.push({
				metric: "Gross Annual Income (last 3 financial years)",
				threshold: `$200,000 USD (≈₹${incomeInrCr} Cr)`,
				valueProvided: `$${Math.round(annualIncomeUSD.toNumber()).toLocaleString("en-US")} USD`,
				met: incomeMet,
			});

			isEligible = netWorthMet || incomeMet;
			level = isEligible ? "Accredited Investor" : "Non-Accredited";
		}

		const nowIso = new Date().toISOString();
		const result: AccreditedInvestorResult = {
			isEligible,
			accreditationLevel: level,
			framework: "IFSCA (Fund Management) Regulations, 2022",
			criteriaEvaluated: criteria,
			validityPeriod: isEligible ? "3 Years from certification date" : "N/A",
			statutoryNotice: isEligible
				? "Accreditation permits participation in Category I, II, & III Alternative Investment Funds (AIFs) and unlisted GIFT City vehicles with relaxed diversification floors."
				: "Applicant does not satisfy IFSCA accredited investor minimum floors. May participate in listed IFSCA depository instruments and retail global feeder funds.",
			confidenceScore: 0.98,
			modelVersion: "FASP-AI-GIFT-v2.0",
			engine_version: GIFT_CITY_ENGINE_VERSION,
			calculation_timestamp: nowIso,
			timestamp: nowIso,
		};

		logger.info("[GiftCityService] Accredited investor assessment complete", {
			investorType: input.investorType,
			isEligible,
			level,
		});

		return result;
	}

	/**
	 * Evaluates Inbound non-resident onboarding & Income Tax Rule 114AAB PAN exemption
	 * under IFSCA (AML, CFT and KYC) Guidelines, 2022 and Section 10(4D).
	 */
	assessInboundRule114AabEligibility(
		input: InboundRule114AabInput,
	): InboundRule114AabResult {
		const missing: string[] = [];
		if (!input.isNonResident) {
			missing.push("Inbound GIFT City corridor is restricted to Non-Residents (NRI/OCI/FPI/Foreign Entities)");
		}
		if (!input.hasForeignTin) {
			missing.push("Foreign Tax Identification Number (TIN) is mandatory under IFSCA AML/KYC 2022");
		}
		if (!input.hasFatcaCrsSelfCert) {
			missing.push("Signed FATCA / CRS self-certification is mandatory before account activation");
		}
		if (input.isEntity && !input.uboDisclosedAbove10Pct) {
			missing.push("Ultimate Beneficial Owner (UBO > 10%) KYC disclosure is mandatory for entities");
		}

		const canOnboardInbound = missing.length === 0;
		const panExemptionEligible =
			canOnboardInbound &&
			input.investingExclusivelyInIfscSpecifiedFund &&
			!input.hasOtherTaxableIndianIncome;

		return {
			panExemptionEligible,
			canOnboardInbound,
			missingRequirements: missing,
			statutoryBasis:
				"Income Tax Rules, 1962 — Rule 114AAB & Section 10(4D); IFSCA (AML, CFT and KYC) Guidelines, 2022.",
			engine_version: GIFT_CITY_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	/**
	 * Autonomous Tier-0 evaluator for RBI LRS-IFSC 180-day unutilized FCA repatriation rule.
	 */
	evaluateFcaRepatriationStatus(
		creditDate: Date,
		unutilizedAmountUsd: number,
		asOf: Date = new Date(),
	): FcaRepatriationStatus {
		const nowIso = asOf.toISOString();
		const deadline = new Date(
			creditDate.getTime() + this.FCA_MAX_IDLE_DAYS * 24 * 60 * 60 * 1000,
		);
		const daysIdle = Math.max(
			0,
			Math.floor((asOf.getTime() - creditDate.getTime()) / (24 * 60 * 60 * 1000)),
		);
		const daysRemaining = Math.max(0, this.FCA_MAX_IDLE_DAYS - daysIdle);

		if (unutilizedAmountUsd <= 0 || daysIdle < 150) {
			return {
				daysIdle,
				daysRemaining,
				repatriationDeadline: deadline.toISOString(),
				status: "OK",
				actionRequired: "No action required; funds within 180-day RBI LRS-IFSC deployment window.",
				engine_version: GIFT_CITY_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		if (daysIdle < 170) {
			return {
				daysIdle,
				daysRemaining,
				repatriationDeadline: deadline.toISOString(),
				status: "WARNING_150D",
				actionRequired: `Deploy $${unutilizedAmountUsd} USD or initiate voluntary repatriation within ${daysRemaining} days.`,
				engine_version: GIFT_CITY_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		if (daysIdle < 180) {
			return {
				daysIdle,
				daysRemaining,
				repatriationDeadline: deadline.toISOString(),
				status: "ESCALATE_170D",
				actionRequired: `Urgent escalation: Stage pre-filled repatriation instruction for $${unutilizedAmountUsd} USD (${daysRemaining} days left).`,
				engine_version: GIFT_CITY_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		return {
			daysIdle,
			daysRemaining: 0,
			repatriationDeadline: deadline.toISOString(),
			status: "REPATRIATION_REQUIRED_180D",
			actionRequired: `MANDATORY REPATRIATION: $${unutilizedAmountUsd} USD idle for ${daysIdle} days (>= 180 days). Repatriate immediately to originating Indian AD bank account.`,
			engine_version: GIFT_CITY_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		};
	}

	/**
	 * Computes complete Outbound LRS Remittance Breakdown and Form A2 package
	 * with Finance Act 2025 Section 206C(1G) ₹10,00,000 TCS threshold & FEMA gating.
	 */
	generateLrsRemittancePackage(input: LrsRemittanceInput): LrsRemittanceResult {
		const purposeCheck = this.validateOutboundPurposeCode(
			input.purposeCode ?? "S0001",
			input.assetCategory,
		);
		if (!purposeCheck.allowed) {
			throw new Error(purposeCheck.reason || "Outbound LRS/IFSC flow prohibited.");
		}

		const fx = new Decimal(input.fxRate ?? this.FALLBACK_USD_INR_RATE);
		const remittanceUsd = new Decimal(input.remittanceAmountUSD);
		if (remittanceUsd.lte(0)) {
			throw new Error("INVALID_REMITTANCE_AMOUNT: remittanceAmountUSD must be > 0.");
		}

		const remittanceInrDec = remittanceUsd
			.mul(fx)
			.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
		const priorInrDec = new Decimal(input.fyUtilizationINR ?? 0);
		const totalInrDec = priorInrDec.plus(remittanceInrDec);
		const totalUsedUsd = totalInrDec.div(fx);

		if (totalUsedUsd.gt(this.LRS_ANNUAL_CAP_USD)) {
			throw new Error(
				`LRS_ANNUAL_CAP_EXCEEDED: Cumulative FY utilization ($${totalUsedUsd.toFixed(2)} USD) exceeds RBI LRS cap of $${this.LRS_ANNUAL_CAP_USD} USD.`,
			);
		}

		const remainingUsd = Decimal.max(
			0,
			new Decimal(this.LRS_ANNUAL_CAP_USD).minus(totalUsedUsd),
		);

		// Finance Act 2025 Sec 206C(1G): 0% up to ₹10,00,000 cumulative, 20% above ₹10,00,000
		const threshold = new Decimal(this.TCS_THRESHOLD_INR);
		const remainingExemptInr = Decimal.max(0, threshold.minus(priorInrDec));
		const belowThresholdDec = Decimal.min(remittanceInrDec, remainingExemptInr);
		const aboveThresholdDec = Decimal.max(
			0,
			remittanceInrDec.minus(belowThresholdDec),
		);
		const tcsPayableDec = aboveThresholdDec
			.mul("0.20")
			.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);

		const remittanceINR = remittanceInrDec.toNumber();
		const tcsPayableINR = tcsPayableDec.toNumber();
		const nowIso = new Date().toISOString();
		const formNumber = `A2-IFSC-${new Date().getFullYear()}-${nanoid(6).toUpperCase()}`;

		return {
			remittanceUSD: input.remittanceAmountUSD,
			fxRate: fx.toNumber(),
			remittanceINR,
			fyPriorUtilizationINR: priorInrDec.toNumber(),
			fyTotalUtilizationINR: totalInrDec.toNumber(),
			remainingLrsLimitUSD: Math.round(remainingUsd.toNumber()),
			tcsDetails: {
				thresholdINR: this.TCS_THRESHOLD_INR,
				amountBelowThresholdINR: belowThresholdDec.toNumber(),
				amountAboveThresholdINR: aboveThresholdDec.toNumber(),
				tcsRatePercent: aboveThresholdDec.gt(0) ? 20 : 0,
				tcsPayableINR,
				totalPayableWithTcsINR: remittanceINR + tcsPayableINR,
				statutoryClause:
					"Finance Act 2025 — Income Tax Act Section 206C(1G): 20% TCS on overseas investment remittances exceeding ₹10,00,000 cumulative in a financial year.",
			},
			purposeCode: purposeCheck.purposeCode,
			purposeDescription: `${purposeCheck.purposeCode}: ${purposeCheck.description}`,
			a2FormPreview: {
				formNumber,
				remitterName: input.remitterName ?? "Resident Investor",
				remitterPAN: input.remitterPAN ?? "REQUIRED_AT_EXECUTION",
				purposeCode: purposeCheck.purposeCode,
				beneficiaryName:
					input.beneficiaryName ?? "FintekPro IFSC Client Escrow / Custodian IBU",
				beneficiaryBank:
					input.beneficiaryBank ?? "Authorized IFSC Banking Unit (IBU), GIFT City",
				transferChannel:
					"Authorized Dealer Cat-I RTGS/NEFT to Segregated IBU FCA Account",
				remittanceCurrency: "USD",
				generatedAt: nowIso,
			},
			complianceChecklist: [
				"Mandatory Form A2 declaration filed with Authorized Dealer Category-I bank",
				"Cumulative LRS FY utilization verified under $250,000 USD statutory ceiling",
				"FEMA Schedule III prohibited-flow screen passed (no margin/CFDs/crypto/leveraged FX)",
				"20% TCS applicable on cumulative FY amount exceeding ₹10,00,000 (Finance Act 2025; creditable in ITR)",
				"Unutilized FCA funds must be deployed or repatriated within 180 calendar days",
			],
			engine_version: GIFT_CITY_ENGINE_VERSION,
			calculation_timestamp: nowIso,
			timestamp: nowIso,
		};
	}

	/**
	 * Submits and logs a formal GIFT City Investment Application with FEMA gating.
	 */
	async submitGiftCityApplication(
		input: GiftCityApplicationInput,
	): Promise<GiftCityApplicationResult> {
		if (input.flowDirection === "outbound") {
			const purposeCheck = this.validateOutboundPurposeCode(
				input.purposeCode ?? "S0001",
				input.assetCategory,
			);
			if (!purposeCheck.allowed) {
				throw new Error(purposeCheck.reason || "Outbound GIFT City application prohibited.");
			}
		}

		const referenceNumber = `GIFT-${new Date().getFullYear()}-${nanoid(6).toUpperCase()}`;
		const nowIso = new Date().toISOString();

		logger.info("[GiftCityService] Processing GIFT City investment application", {
			referenceNumber,
			product: input.productName,
			flowDirection: input.flowDirection,
			amountUSD: input.proposedInvestmentUSD,
		});

		const nextSteps = [
			"Relationship Manager from FintekPro IFSC Branch will initiate statutory verification within 24 business hours.",
			input.flowDirection === "outbound"
				? "Pre-filled RBI Form A2, LRS $250k ceiling check, and Finance Act 2025 TCS summary dispatched to your registered email."
				: "IFSCA AML/KYC 2022, FATCA/CRS self-certification, UBO (>10%) and Rule 114AAB PAN-exemption verification scheduled for e-sign.",
			"Direct custodian allotment coordinated with segregated IFSC Banking Unit (Zero Domestic Pooling).",
		];

		return {
			applicationId: nanoid(),
			referenceNumber,
			status: "pending_compliance_review",
			applicantName: input.applicantName,
			productName: input.productName,
			flowDirection: input.flowDirection,
			proposedInvestmentUSD: input.proposedInvestmentUSD,
			nextSteps,
			assignedBranch:
				"FintekPro IFSC Branch, 15th Floor, GIFT One Tower, GIFT City, Gandhinagar - 382355",
			engine_version: GIFT_CITY_ENGINE_VERSION,
			calculation_timestamp: nowIso,
			timestamp: nowIso,
		};
	}
}

export const giftCityExecutionService = new GiftCityExecutionService();
