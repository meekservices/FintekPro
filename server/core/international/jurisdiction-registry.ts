/**
 * Multi-Jurisdiction Regulatory, Currency, Tax & Payment Registry
 *
 * Purpose:
 *   Centralizes jurisdiction-specific rules so FintekPro can operate seamlessly
 *   across India, GIFT City (IFSC), US, UK, EU (MiFID II), Singapore, and UAE
 *   without hardcoding India-only assumptions in core business logic.
 */

import type { CurrencyCode } from "../finance/money";

export type JurisdictionCode =
	| "IN"
	| "IN-IFSC"
	| "US"
	| "GB"
	| "EU"
	| "SG"
	| "AE";

export interface JurisdictionProfile {
	code: JurisdictionCode;
	name: string;
	regulator: string;
	defaultCurrency: CurrencyCode;
	defaultLocale: string;
	defaultTimeZone: string;
	rtl: boolean;
	taxYearStartMonth: number; // 1 = Jan, 4 = Apr
	statutoryRetentionYears: number;
	kycStandard: string;
	sanctionsLists: string[];
	paymentRails: string[];
	advisoryDisclaimer: string;
}

const JURISDICTIONS: Record<JurisdictionCode, JurisdictionProfile> = {
	IN: {
		code: "IN",
		name: "India",
		regulator: "SEBI / RBI",
		defaultCurrency: "INR",
		defaultLocale: "en-IN",
		defaultTimeZone: "Asia/Kolkata",
		rtl: false,
		taxYearStartMonth: 4,
		statutoryRetentionYears: 8,
		kycStandard: "CKYC / KRA / PMLA",
		sanctionsLists: ["UN", "UAPA", "RBI_FIU"],
		paymentRails: ["UPI", "IMPS", "NEFT", "RTGS", "CASHFREE", "PHONEPE"],
		advisoryDisclaimer:
			"Investments in securities market are subject to market risks. Read all related documents carefully before investing. Past performance is not indicative of future returns.",
	},
	"IN-IFSC": {
		code: "IN-IFSC",
		name: "GIFT City (IFSC)",
		regulator: "IFSCA",
		defaultCurrency: "USD",
		defaultLocale: "en-US",
		defaultTimeZone: "Asia/Kolkata",
		rtl: false,
		taxYearStartMonth: 4,
		statutoryRetentionYears: 8,
		kycStandard: "IFSCA_AML / LRS_FORM_A2",
		sanctionsLists: ["OFAC", "UN", "EU", "UAPA"],
		paymentRails: ["SWIFT", "LRS_WIRE"],
		advisoryDisclaimer:
			"IFSC / overseas investments are subject to currency, market, and cross-border regulatory risks under IFSCA and RBI LRS guidelines.",
	},
	US: {
		code: "US",
		name: "United States",
		regulator: "SEC / FINRA",
		defaultCurrency: "USD",
		defaultLocale: "en-US",
		defaultTimeZone: "America/New_York",
		rtl: false,
		taxYearStartMonth: 1,
		statutoryRetentionYears: 7,
		kycStandard: "CIP / FinCEN / W-8BEN / W-9",
		sanctionsLists: ["OFAC", "UN", "FinCEN"],
		paymentRails: ["ACH", "FEDNOW", "WIRE", "STRIPE"],
		advisoryDisclaimer:
			"Investing involves risk, including possible loss of principal. Information provided is for decision-support purposes only and does not constitute guaranteed returns.",
	},
	GB: {
		code: "GB",
		name: "United Kingdom",
		regulator: "FCA",
		defaultCurrency: "GBP",
		defaultLocale: "en-GB",
		defaultTimeZone: "Europe/London",
		rtl: false,
		taxYearStartMonth: 4,
		statutoryRetentionYears: 7,
		kycStandard: "FCA_MLR / UK_GDPR",
		sanctionsLists: ["HMT_OFSI", "UN", "OFAC"],
		paymentRails: ["FPS", "CHAPS", "SWIFT", "STRIPE", "WISE"],
		advisoryDisclaimer:
			"Capital at risk. The value of investments and the income from them can fall as well as rise and you may not get back the amount originally invested.",
	},
	EU: {
		code: "EU",
		name: "European Union",
		regulator: "ESMA / MiFID II",
		defaultCurrency: "EUR",
		defaultLocale: "en-IE",
		defaultTimeZone: "Europe/Berlin",
		rtl: false,
		taxYearStartMonth: 1,
		statutoryRetentionYears: 7,
		kycStandard: "AMLD6 / GDPR / CRS",
		sanctionsLists: ["EU_FSD", "UN", "OFAC"],
		paymentRails: ["SEPA", "SEPA_INSTANT", "SWIFT", "STRIPE", "WISE"],
		advisoryDisclaimer:
			"Financial instruments carry risk of loss. Suitability and appropriateness assessments apply under MiFID II.",
	},
	SG: {
		code: "SG",
		name: "Singapore",
		regulator: "MAS",
		defaultCurrency: "SGD",
		defaultLocale: "en-SG",
		defaultTimeZone: "Asia/Singapore",
		rtl: false,
		taxYearStartMonth: 1,
		statutoryRetentionYears: 7,
		kycStandard: "MAS_NOTICE_626 / CRS",
		sanctionsLists: ["MAS", "UN", "OFAC"],
		paymentRails: ["FAST", "PAYNOW", "SWIFT", "WISE"],
		advisoryDisclaimer:
			"All investments carry risk. Past performance is not necessarily indicative of future performance.",
	},
	AE: {
		code: "AE",
		name: "United Arab Emirates",
		regulator: "DFSA / SCA / ADGM FSRA",
		defaultCurrency: "AED",
		defaultLocale: "ar-AE",
		defaultTimeZone: "Asia/Dubai",
		rtl: true,
		taxYearStartMonth: 1,
		statutoryRetentionYears: 7,
		kycStandard: "DFSA_AML / CRS",
		sanctionsLists: ["UAE_EOCN", "UN", "OFAC", "EU"],
		paymentRails: ["UAEFTS", "SWIFT", "STRIPE", "WISE"],
		advisoryDisclaimer:
			"Investments are subject to market and currency risks. No assurance is given regarding future performance.",
	},
};

/**
 * Resolves a jurisdiction profile by code, throwing on unsupported codes when strict=true
 * or falling back to "IN" when strict=false.
 */
export function getJurisdictionProfile(
	code?: string | null,
	strict: boolean = false,
): JurisdictionProfile {
	const normalized = (code || "").trim().toUpperCase() as JurisdictionCode;
	if (normalized && normalized in JURISDICTIONS) {
		return JURISDICTIONS[normalized];
	}
	if (strict) {
		throw new Error(`UNSUPPORTED_JURISDICTION: "${code}" is not registered.`);
	}
	return JURISDICTIONS.IN;
}

/** Returns all registered international jurisdiction profiles. */
export function listJurisdictions(): JurisdictionProfile[] {
	return Object.values(JURISDICTIONS);
}
