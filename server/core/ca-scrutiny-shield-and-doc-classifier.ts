/**
 * CA Portal Wave 7 Pure Deterministic Core Engine:
 * 1. CBDT ITR Form Eligibility Recommender ("WHY ITR-X?") — `CA_ITR_ELIGIBILITY_V1.0`
 * 2. KDK-Style "Notice Protect" Pre-Filing CASS Scrutiny Shield & Opportunity Scanner — `CA_SCRUTINY_SHIELD_V1.0`
 * 3. Deterministic Tax Document Classifier, Structured Field Extractor & PBC Slot Verifier — `CA_DOC_EXTRACTOR_V1.0`
 *
 * Strictly pure — zero DB calls, zero network calls, zero randomness.
 * Same input ALWAYS produces the same output. Every output exposes
 * `engine_version`, `calculation_timestamp`, and explainability metadata.
 */

import type { PbcDocAiVerification } from "@shared/schema";
import type {
	ScrutinyShieldInput,
	SmartDocumentType,
} from "@shared/ca-wave7-ai-validation";
import {
	maskDetectedPan,
	parseForm16Statement,
	type ParsedForm16Result,
} from "./ca-form16-and-domestic-cg-engine";

export const CA_ITR_ELIGIBILITY_ENGINE_VERSION = "CA_ITR_ELIGIBILITY_V1.0";
export const CA_SCRUTINY_SHIELD_ENGINE_VERSION = "CA_SCRUTINY_SHIELD_V1.0";
export const CA_DOC_EXTRACTOR_ENGINE_VERSION = "CA_DOC_EXTRACTOR_V1.0";

export type RecommendedItrForm = "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4";

export type DetectedDocType =
	| "FORM_16"
	| "ITD_NOTICE"
	| "CHALLAN_280"
	| "FOREIGN_EQUITY_STATEMENT"
	| "BANK_INTEREST_CERT"
	| "DEDUCTION_PROOF"
	| "UNKNOWN";

export interface ItrEligibilityResult {
	recommendedForm: RecommendedItrForm;
	whyThisFormReasons: string[];
	disqualifiedForms: Array<{
		form: RecommendedItrForm;
		reasons: string[];
	}>;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

export interface ScrutinyFinding {
	code: string;
	severity: "ERROR" | "NOTICE_PROTECT" | "WARNING";
	title: string;
	detail: string;
	statutoryReference: string;
	recommendedAction: string;
	exposureInr?: number;
}

export interface TaxSavingOpportunity {
	code: string;
	title: string;
	applicableRegime: "NEW_REGIME" | "OLD_REGIME" | "BOTH";
	indicativeTaxBenefitInr: number;
	statutorySection: string;
	summary: string;
	actionDeadline?: string;
}

export interface ScrutinyShieldResult {
	assessmentYear: string;
	errors: ScrutinyFinding[];
	noticeProtectFlags: ScrutinyFinding[];
	warnings: ScrutinyFinding[];
	taxSavingOpportunities: TaxSavingOpportunity[];
	itrEligibility: ItrEligibilityResult;
	readinessScore: number;
	readyToFile: boolean;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

export interface ExtractedItdNoticeFields {
	din: string | null;
	noticeSection:
		| "143(1)(a)"
		| "139(9)"
		| "142(1)"
		| "143(2)"
		| "148A(b)"
		| "148"
		| "156"
		| "245"
		| "FAST_DS_ADVISORY"
		| null;
	assessmentYear: string | null;
	noticeDate: string | null;
	responseDueDate: string | null;
	demandAmount: number;
	proposedAdditionAmount: number;
	issueCategory:
		| "CAPITAL_GAINS_MISMATCH"
		| "TDS_CREDIT_MISMATCH"
		| "DEDUCTION_DISALLOWANCE"
		| "HIGH_VALUE_TRANSACTION"
		| "FOREIGN_ASSETS_DISCLOSURE"
		| "OTHER";
	allegationSummary: string;
	maskedPan: string | null;
}

export interface ExtractedChallan280Fields {
	bsrCode: string | null;
	challanSerialNo: string | null;
	depositDate: string | null;
	amountInr: number;
	minorHead: string | null;
	assessmentYear: string | null;
	maskedPan: string | null;
}

export interface ExtractedForeignEquityFields {
	issuerOrBrokerName: string | null;
	certificateOrGrantId: string | null;
	quantity: number | null;
	pricePerShareUsd: number | null;
	totalCostBasisUsd: number | null;
	acquisitionDate: string | null;
	maskedPan: string | null;
}

export interface ExtractedGenericProofFields {
	sectionHint: string | null;
	amountInr: number;
	tdsInr: number;
	maskedPan: string | null;
}

export interface DocumentClassificationResult {
	engine_version: string;
	calculation_timestamp: string;
	docType: DetectedDocType;
	expectedDocType: SmartDocumentType;
	matchesExpectedType: boolean;
	assessmentYearDetected: string | null;
	maskedPanDetected: string | null;
	extractedFields:
		| ParsedForm16Result
		| ExtractedItdNoticeFields
		| ExtractedChallan280Fields
		| ExtractedForeignEquityFields
		| ExtractedGenericProofFields
		| Record<string, unknown>;
	warnings: string[];
	explainability: {
		inputs_used: Record<string, unknown>;
		formula_applied: string;
		intermediate_steps: string[];
	};
}

function round2(n: number): number {
	return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function parseAmount(raw?: string | null): number {
	if (!raw) return 0;
	const cleaned = raw.replace(/[₹$,\s]/g, "").trim();
	const n = Number(cleaned);
	return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/**
 * Masks all occurrences of raw Indian PAN patterns inside arbitrary free text.
 *
 * Purpose: Prevents plaintext PANs from leaking in previews, summaries, or logs.
 * Inputs: Raw text string.
 * Outputs: Text with all PANs replaced by masked format (e.g. `AQXXXXX88J`).
 * Edge cases: Preserves non-PAN alphanumeric tokens safely.
 */
export function maskAllPansInText(text: string): string {
	if (!text) return "";
	return text.replace(/\b([A-Z]{5}[0-9]{4}[A-Z])\b/g, (pan) =>
		maskDetectedPan(pan),
	);
}

function extractFirstMaskedPan(text: string): string | null {
	const match = text.match(/\b([A-Z]{5}[0-9]{4}[A-Z])\b/);
	return match ? maskDetectedPan(match[1]) : null;
}

function extractAssessmentYear(text: string): string | null {
	const patterns = [
		/(?:Assessment\s*Year|A\.?\s*Y\.?)[^\d]{0,12}((?:20\d{2})\s*[-–]\s*(?:\d{2}|\d{4}))/i,
		/\b(20\d{2}-\d{2})\b/,
	];
	for (const re of patterns) {
		const m = text.match(re);
		if (m?.[1]) {
			const compact = m[1].replace(/\s+/g, "").replace(/–/g, "-");
			const parts = compact.split("-");
			if (parts.length === 2) {
				const start = parts[0];
				const end = parts[1].length === 4 ? parts[1].slice(2) : parts[1];
				return `${start}-${end}`;
			}
		}
	}
	return null;
}

function normalizeDateCandidate(raw?: string | null): string | null {
	if (!raw) return null;
	const clean = raw.trim().replace(/,/g, "");
	const iso = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
	if (iso) {
		return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
	}
	const dmy = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
	if (dmy) {
		return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
	}
	const parsed = new Date(clean);
	if (!Number.isNaN(parsed.getTime())) {
		const y = String(parsed.getFullYear());
		const m = String(parsed.getMonth() + 1).padStart(2, "0");
		const d = String(parsed.getDate()).padStart(2, "0");
		return `${y}-${m}-${d}`;
	}
	return raw.trim();
}

function getItr1391DueDateForAy(assessmentYear: string): string {
	const startYear = Number(assessmentYear.split("-")[0]);
	if (Number.isFinite(startYear) && startYear >= 2000) {
		return `${startYear}-07-31`;
	}
	return "2026-07-31";
}

function computeTotalGrossIncome(input: ScrutinyShieldInput): number {
	const netSalary = Math.max(
		0,
		(input.grossSalary || 0) - (input.exemptAllowancesSec10 || 0),
	);
	const capitalGains =
		(input.stcg111a || 0) +
		(input.stcgOtherSlab || 0) +
		(input.ltcg112aGross || 0) +
		(input.ltcgOther12_5 || 0) +
		(input.foreignStcgInr || 0) +
		(input.foreignLtcgInr || 0);
	const otherIncome =
		(input.otherIncomeSavingsFd || 0) +
		(input.dividendIncome || 0) +
		(input.foreignDividendOrInterestInr || 0);
	const hp = (input.rentalIncomeNet || 0) - (input.homeLoanInterestSelfOccupied || 0);
	const business = input.hasBusinessOrProfessionIncome
		? Math.max(0, input.businessGrossReceipts || 0)
		: 0;
	return round2(Math.max(0, netSalary + Math.max(0, hp) + otherIncome + capitalGains + business));
}

/**
 * Deterministically selects the appropriate CBDT ITR Form (ITR-1/2/3/4) and explains
 * "WHY ITR-X?" plus exact disqualification reasons for simpler forms.
 *
 * Purpose: Powers KDK-style "ITR-2 — WHY ITR-2?" eligibility badges in CA Client 360°.
 * Inputs: `ScrutinyShieldInput` and optional `fixedTimestamp` (for deterministic tests).
 * Outputs: `ItrEligibilityResult` with explainability layer.
 * Edge cases: Presumptive 44AD/44ADA with F&O, capital gains, or foreign assets is forced out of ITR-4.
 */
export function recommendItrFormDeterministically(
	input: ScrutinyShieldInput,
	fixedTimestamp?: string,
): ItrEligibilityResult {
	const ts = fixedTimestamp || new Date().toISOString();
	const totalIncome = computeTotalGrossIncome(input);

	const hasDomesticCg =
		Math.abs(input.stcg111a || 0) > 0 ||
		Math.abs(input.stcgOtherSlab || 0) > 0 ||
		Math.abs(input.ltcg112aGross || 0) > 0 ||
		Math.abs(input.ltcgOther12_5 || 0) > 0;
	const hasForeignCg =
		Math.abs(input.foreignStcgInr || 0) > 0 ||
		Math.abs(input.foreignLtcgInr || 0) > 0;
	const hasForeignExposure =
		input.holdsForeignAssetsOrSigningAuthority ||
		hasForeignCg ||
		(input.foreignDividendOrInterestInr || 0) > 0;
	const hasAnyCg = hasDomesticCg || hasForeignCg;
	const hasBusinessOrFno =
		input.hasBusinessOrProfessionIncome || input.hasFnoOrIntradayTurnover;

	const itr1Disq: string[] = [];
	if (input.taxpayerCategory === "HUF") {
		itr1Disq.push("HUF taxpayers are not eligible for ITR-1 (Sahaj).");
	}
	if (input.residentialStatus !== "RESIDENT") {
		itr1Disq.push(
			`Residential status is ${input.residentialStatus}; ITR-1 is restricted to Resident & Ordinarily Resident (ROR).`,
		);
	}
	if (totalIncome > 5_000_000) {
		itr1Disq.push(
			`Total income (₹${totalIncome.toLocaleString("en-IN")}) exceeds the ₹50,00,000 cap for ITR-1.`,
		);
	}
	if (hasBusinessOrFno) {
		itr1Disq.push(
			"Income from business, profession, F&O, or intraday trading bars ITR-1.",
		);
	}
	if (hasAnyCg) {
		itr1Disq.push(
			"Capital gains (domestic equity/MF/property or foreign stocks) require Schedule CG, which ITR-1 lacks.",
		);
	}
	if (hasForeignExposure) {
		itr1Disq.push(
			"Foreign assets, overseas brokerage accounts, RSU/ESOPs, or foreign income require Schedule FA / Schedule FSI.",
		);
	}
	if (input.isCompanyDirector) {
		itr1Disq.push("Individual holding directorship in a company must disclose DIN details outside ITR-1.");
	}
	if (input.holdsUnlistedEquityShares) {
		itr1Disq.push("Holding unlisted equity shares requires disclosure outside ITR-1.");
	}
	if ((input.housePropertyCount || 0) > 1) {
		itr1Disq.push(`Taxpayer owns ${input.housePropertyCount} house properties (ITR-1 allows at most 1).`);
	}
	if ((input.agriculturalIncome || 0) > 5_000) {
		itr1Disq.push(
			`Agricultural income (₹${(input.agriculturalIncome || 0).toLocaleString("en-IN")}) exceeds ₹5,000.`,
		);
	}

	const itr4Disq: string[] = [];
	if (!input.isPresumptive44ADOr44ADA) {
		itr4Disq.push("Not opted into presumptive taxation u/s 44AD/44ADA/44AE.");
	}
	if (input.hasFnoOrIntradayTurnover) {
		itr4Disq.push("F&O / speculative intraday trading turnover is ineligible for ITR-4 (Sugam).");
	}
	if (input.residentialStatus !== "RESIDENT") {
		itr4Disq.push(
			`Residential status is ${input.residentialStatus}; ITR-4 is only for Resident taxpayers.`,
		);
	}
	if (totalIncome > 5_000_000) {
		itr4Disq.push(
			`Total income (₹${totalIncome.toLocaleString("en-IN")}) exceeds ₹50,00,000 cap for ITR-4.`,
		);
	}
	if (hasAnyCg) {
		itr4Disq.push("Capital gains are not supported in ITR-4 (requires ITR-3 when paired with business income).");
	}
	if (hasForeignExposure) {
		itr4Disq.push("Foreign assets or overseas income require Schedule FA / FSI (barred in ITR-4).");
	}
	if (input.isCompanyDirector) {
		itr4Disq.push("Company directors cannot file ITR-4.");
	}
	if (input.holdsUnlistedEquityShares) {
		itr4Disq.push("Holders of unlisted equity shares cannot file ITR-4.");
	}
	if ((input.housePropertyCount || 0) > 1) {
		itr4Disq.push(`More than 1 house property (${input.housePropertyCount}) is barred in ITR-4.`);
	}
	if ((input.agriculturalIncome || 0) > 5_000) {
		itr4Disq.push("Agricultural income exceeds ₹5,000.");
	}

	let recommendedForm: RecommendedItrForm = "ITR-1";
	const whyReasons: string[] = [];
	const disqualifiedForms: Array<{ form: RecommendedItrForm; reasons: string[] }> = [];

	if (hasBusinessOrFno) {
		if (itr4Disq.length === 0 && input.isPresumptive44ADOr44ADA) {
			recommendedForm = "ITR-4";
			whyReasons.push(
				"Eligible for presumptive taxation u/s 44AD/44ADA with total income ≤ ₹50L and no capital gains, foreign assets, or directorship.",
			);
			disqualifiedForms.push({ form: "ITR-1", reasons: itr1Disq });
		} else {
			recommendedForm = "ITR-3";
			whyReasons.push(
				input.hasFnoOrIntradayTurnover
					? "F&O / intraday trading turnover is treated as business income and requires ITR-3."
					: "Business or professional income outside simple presumptive eligibility requires ITR-3.",
			);
			if (hasAnyCg) whyReasons.push("Supports Schedule CG alongside business/profession schedules.");
			if (hasForeignExposure) whyReasons.push("Supports Schedule FA, FSI, and Form 67 TR disclosures.");
			disqualifiedForms.push({ form: "ITR-1", reasons: itr1Disq });
			disqualifiedForms.push({ form: "ITR-4", reasons: itr4Disq });
		}
	} else if (itr1Disq.length > 0) {
		recommendedForm = "ITR-2";
		whyReasons.push(...itr1Disq);
		if (hasForeignExposure) {
			whyReasons.push("ITR-2 includes Schedule FA, Schedule FSI, and Schedule TR for foreign assets & DTAA credits.");
		}
		disqualifiedForms.push({ form: "ITR-1", reasons: itr1Disq });
		if (itr4Disq.length > 0) {
			disqualifiedForms.push({ form: "ITR-4", reasons: itr4Disq });
		}
	} else {
		recommendedForm = "ITR-1";
		whyReasons.push(
			"Resident individual with total income ≤ ₹50L, at most 1 house property, no business/F&O income, no capital gains, and no foreign assets.",
		);
	}

	return {
		recommendedForm,
		whyThisFormReasons: whyReasons,
		disqualifiedForms,
		engine_version: CA_ITR_ELIGIBILITY_ENGINE_VERSION,
		calculation_timestamp: ts,
		inputs_used: {
			assessmentYear: input.assessmentYear,
			taxpayerCategory: input.taxpayerCategory,
			residentialStatus: input.residentialStatus,
			estimatedTotalIncomeInr: totalIncome,
			hasAnyCg,
			hasForeignExposure,
			hasBusinessOrFno,
			isPresumptive44ADOr44ADA: input.isPresumptive44ADOr44ADA,
			isCompanyDirector: input.isCompanyDirector,
			holdsUnlistedEquityShares: input.holdsUnlistedEquityShares,
			housePropertyCount: input.housePropertyCount,
		},
		formula_applied:
			"CBDT ITR-1/2/3/4 statutory eligibility exclusion tree (AY 2026-27 / AY 2027-28)",
		intermediate_steps: [
			`Computed gross income proxy: ₹${totalIncome.toLocaleString("en-IN")}`,
			`ITR-1 disqualifiers triggered: ${itr1Disq.length}`,
			`ITR-4 disqualifiers triggered: ${itr4Disq.length}`,
			`Recommended form selected: ${recommendedForm}`,
		],
	};
}

/**
 * Runs KDK-style "Notice Protect" pre-filing CASS scrutiny checks, blocker errors,
 * warnings, ITR form eligibility, and proactive tax-saving opportunity scanning.
 *
 * Purpose: Gives CAs an instant pre-filing audit gate before uploading JSON to ITD.
 * Inputs: `ScrutinyShieldInput` and optional `fixedTimestamp`.
 * Outputs: `ScrutinyShieldResult` with deterministic readiness score and explainability.
 * Edge cases: Zero income returns clean 100/100 score; missing dates default conservatively to AY July 31.
 */
export function runPreFilingScrutinyShield(
	input: ScrutinyShieldInput,
	fixedTimestamp?: string,
): ScrutinyShieldResult {
	const ts = fixedTimestamp || new Date().toISOString();
	const itrEligibility = recommendItrFormDeterministically(input, ts);

	const errors: ScrutinyFinding[] = [];
	const noticeProtectFlags: ScrutinyFinding[] = [];
	const warnings: ScrutinyFinding[] = [];
	const taxSavingOpportunities: TaxSavingOpportunity[] = [];

	const hasForeignExposure =
		input.holdsForeignAssetsOrSigningAuthority ||
		Math.abs(input.foreignStcgInr || 0) > 0 ||
		Math.abs(input.foreignLtcgInr || 0) > 0 ||
		(input.foreignDividendOrInterestInr || 0) > 0;
	const hasBusinessOrFno =
		input.hasBusinessOrProfessionIncome || input.hasFnoOrIntradayTurnover;

	const totalViaDeductions = round2(
		(input.sec80C || 0) +
			(input.sec80CCD1B || 0) +
			(input.sec80CCD2EmployerNps || 0) +
			(input.sec80D || 0) +
			(input.sec80GAndOtherVia || 0),
	);

	// ── BLOCKING ERRORS ────────────────────────────────────────────────────────
	if (
		input.residentialStatus === "RESIDENT" &&
		hasForeignExposure &&
		!input.scheduleFaPopulated
	) {
		errors.push({
			code: "ERR_FOREIGN_ASSET_NO_FA",
			severity: "ERROR",
			title: "Foreign Assets / Overseas Income Detected Without Schedule FA",
			detail:
				"Resident (ROR) taxpayer has foreign equity, RSUs, overseas bank/broker accounts, or foreign income, but Schedule FA is not populated. Non-disclosure attracts ₹10,00,000 penalty per year under Section 43 of the Black Money Act, 2015.",
			statutoryReference: "Black Money Act s.43 / ITR Schedule FA",
			recommendedAction:
				"Populate Schedule FA (A1/A2/A3/B) for the relevant calendar year (Jan 1 – Dec 31) and Schedule FSI before filing.",
			exposureInr: 1_000_000,
		});
	}

	if (
		hasBusinessOrFno &&
		input.selectedRegime === "OLD_REGIME" &&
		!input.form10IeaFiled
	) {
		errors.push({
			code: "ERR_10IEA_MISSING_ON_BUSINESS_SWITCH",
			severity: "ERROR",
			title: "Form 10-IEA Missing for Old Regime Opt-Out (Business / F&O)",
			detail:
				"Under Section 115BAC(1A), New Regime is the default. Taxpayers with business/profession or F&O income opting for the Old Regime must file Form 10-IEA on or before the s.139(1) due date.",
			statutoryReference: "Section 115BAC(1A) / Form 10-IEA",
			recommendedAction:
				"File Form 10-IEA prior to s.139(1) due date and capture the acknowledgement number, or switch computation to New Regime.",
		});
	}

	if (
		(input.filingSection === "139(4)" ||
			input.filingSection === "139(8A)_ITRU") &&
		input.selectedRegime === "OLD_REGIME"
	) {
		errors.push({
			code: "ERR_BELATED_OLD_REGIME_DISALLOWED",
			severity: "ERROR",
			title: "Old Regime Opt-Out Barred on Belated / Updated Return",
			detail: `Filing section ${input.filingSection} cannot elect the Old Regime; Section 115BAC(1A) requires New Regime for belated or updated filings submitted after the s.139(1) due date.`,
			statutoryReference: "Section 115BAC(1A) / s.139(4) / s.139(8A)",
			recommendedAction:
				"Recompute liability under New Regime before generating the ITR JSON.",
		});
	}

	if (
		(input.businessGrossReceipts || 0) > 100_000_000 ||
		(input.fnoTurnover || 0) > 100_000_000
	) {
		errors.push({
			code: "ERR_TAX_AUDIT_44AB_THRESHOLD",
			severity: "ERROR",
			title: "Tax Audit Threshold Exceeded (Form 3CA/3CB-3CD)",
			detail:
				"Business gross receipts or F&O turnover exceeds ₹10 Crore, triggering mandatory Tax Audit under Section 44AB (report due September 30).",
			statutoryReference: "Section 44AB / Form 3CA-3CB / 3CD",
			recommendedAction:
				"Complete Form 3CD clauses audit and upload Tax Audit Report before filing ITR-3.",
		});
	}

	// ── NOTICE PROTECT FLAGS (CASS / CPC SCRUTINY TRIGGERS) ────────────────────
	if (
		input.aisShowsForeignOrLrsRemittance &&
		!input.scheduleFaPopulated &&
		input.residentialStatus === "RESIDENT"
	) {
		noticeProtectFlags.push({
			code: "NP_AIS_FOREIGN_OR_LRS_WITHOUT_FA",
			severity: "NOTICE_PROTECT",
			title: "AIS Shows Foreign / LRS Remittance Without Schedule FA",
			detail: `AIS flags foreign remittance / overseas activity${
				input.lrsRemittanceInr > 0
					? ` (₹${round2(input.lrsRemittanceInr).toLocaleString("en-IN")})`
					: ""
			}, which is a primary ITD e-Campaign & FAST-DS 2026 nudge trigger if Schedule FA is blank.`,
			statutoryReference: "ITD e-Campaign / Black Money Act / FAST-DS 2026",
			recommendedAction:
				"Verify LRS end-use, overseas brokerage/ESOP balances, and populate Schedule FA or evaluate FAST-DS / s.139(5) revised filing.",
			exposureInr: round2(input.lrsRemittanceInr || 0),
		});
	}

	if ((input.tdsClaimedInItr || 0) > (input.tdsIn26As || 0) + 100) {
		const diff = round2((input.tdsClaimedInItr || 0) - (input.tdsIn26As || 0));
		noticeProtectFlags.push({
			code: "NP_TDS_26AS_SHORTFALL",
			severity: "NOTICE_PROTECT",
			title: `TDS Claimed Exceeds Form 26AS / AIS by ₹${diff.toLocaleString("en-IN")}`,
			detail: `TDS claimed in ITR (₹${round2(input.tdsClaimedInItr).toLocaleString("en-IN")}) exceeds Form 26AS credit (₹${round2(input.tdsIn26As).toLocaleString("en-IN")}) by ₹${diff.toLocaleString("en-IN")} — high risk of s.143(1)(a) short-credit demand.`,
			statutoryReference: "Section 143(1)(a) / Section 199 / Rule 37BA",
			recommendedAction:
				"Reconcile deductor TANs in 3-Way Recon and ask pending deductors to revise Form 24Q/26Q/27Q before filing.",
			exposureInr: diff,
		});
	}

	if (
		(input.aisGrossReceiptsOrIncomeTotal || 0) >
		(input.itrReportedGrossIncomeTotal || 0) + 5_000
	) {
		const diff = round2(
			(input.aisGrossReceiptsOrIncomeTotal || 0) -
				(input.itrReportedGrossIncomeTotal || 0),
		);
		noticeProtectFlags.push({
			code: "NP_AIS_INCOME_UNDERREPORTED",
			severity: "NOTICE_PROTECT",
			title: `AIS Income Higher Than Reported Computation by ₹${diff.toLocaleString("en-IN")}`,
			detail:
				"Total income reflected in AIS/TIS exceeds reported computation figures. Unreconciled variance commonly triggers CPC s.143(1)(a) adjustments or CASS scrutiny u/s 143(2) / 148A.",
			statutoryReference: "Section 143(1)(a) / Section 148A",
			recommendedAction:
				"Submit AIS Feedback on e-Filing Portal for duplicates/exempt items and lock the signed 3-Way Recon in Working Papers.",
			exposureInr: diff,
		});
	}

	if (
		(input.foreignTaxCreditClaimedInr || 0) > 0 &&
		!input.form67FiledBeforeDueDate
	) {
		noticeProtectFlags.push({
			code: "NP_FTC_WITHOUT_FORM67",
			severity: "NOTICE_PROTECT",
			title: "Foreign Tax Credit Claimed Without Form 67",
			detail: `DTAA Foreign Tax Credit of ₹${round2(input.foreignTaxCreditClaimedInr).toLocaleString("en-IN")} is claimed, but Form 67 filing is not confirmed. CPC routinely disallows FTC u/s 143(1)(a) when Form 67 is absent.`,
			statutoryReference: "Rule 128 / Form 67 / DTAA s.90",
			recommendedAction:
				"File Form 67 on the e-Filing Portal with foreign tax withholding statements prior to filing/revision of ITR.",
			exposureInr: round2(input.foreignTaxCreditClaimedInr),
		});
	}

	if (
		input.selectedRegime === "OLD_REGIME" &&
		(input.grossSalary || 0) > 0 &&
		totalViaDeductions / input.grossSalary > 0.35
	) {
		const ratioPct = Math.round((totalViaDeductions / input.grossSalary) * 100);
		noticeProtectFlags.push({
			code: "NP_HIGH_VIA_DEDUCTION_RATIO",
			severity: "NOTICE_PROTECT",
			title: `High Chapter VI-A Deduction Ratio (${ratioPct}% of Gross Salary)`,
			detail:
				"Old Regime deductions exceed 35% of gross salary — a common CBDT CASS risk-rule parameter for salaried verification notices.",
			statutoryReference: "CASS Salaried Risk Rules / s.133(6) / s.143(2)",
			recommendedAction:
				"Archive bank payment proofs, 80D receipts, 80G 10BE certificates, and HRA rent agreements in PBC Working Papers before filing.",
			exposureInr: totalViaDeductions,
		});
	}

	const totalLongTermGains = Math.max(
		0,
		(input.ltcgOther12_5 || 0) +
			(input.foreignLtcgInr || 0) +
			(input.ltcg112aGross || 0),
	);
	const dueDateForAy = getItr1391DueDateForAy(input.assessmentYear);
	if (
		(input.plannedHousePurchaseInr || 0) > 0 &&
		totalLongTermGains > 0 &&
		(input.cgasDepositedInr || 0) === 0 &&
		(!input.plannedHousePurchaseDate ||
			input.plannedHousePurchaseDate > dueDateForAy)
	) {
		noticeProtectFlags.push({
			code: "NP_54F_CGAS_DEADLINE_RISK",
			severity: "NOTICE_PROTECT",
			title: "Section 54F CGAS Deposit Needed Before s.139(1) Due Date",
			detail: `Planned residential house purchase (₹${round2(input.plannedHousePurchaseInr).toLocaleString("en-IN")}) is scheduled ${
				input.plannedHousePurchaseDate
					? `on ${input.plannedHousePurchaseDate}`
					: "without a confirmed pre-filing date"
			}, after the ${dueDateForAy} s.139(1) cutoff. Unutilized net sale consideration must be parked in a Capital Gains Account Scheme (CGAS) before ${dueDateForAy} to preserve s.54F exemption.`,
			statutoryReference: "Section 54F(4) / CGAS 1988",
			recommendedAction:
				"Verify exact net consideration attributable to LTCG assets and open/fund a CGAS account at an authorized bank prior to July 31.",
		});
	}

	const netTaxAfterTds = Math.max(
		0,
		(input.estimatedGrossTaxLiability || 0) - (input.tdsIn26As || 0),
	);
	if (
		netTaxAfterTds > 10_000 &&
		(input.advanceAndSelfAssessmentTaxPaid || 0) < 0.9 * netTaxAfterTds
	) {
		const shortfall = round2(
			netTaxAfterTds - (input.advanceAndSelfAssessmentTaxPaid || 0),
		);
		noticeProtectFlags.push({
			code: "NP_ADVANCE_TAX_234BC_EXPOSURE",
			severity: "NOTICE_PROTECT",
			title: `Advance Tax Shortfall — s.234B / s.234C Interest Exposure (₹${shortfall.toLocaleString("en-IN")})`,
			detail:
				"Assessed tax net of TDS exceeds ₹10,000 and cumulative advance/self-assessment tax paid is below 90%, triggering mandatory interest under sections 234B/234C.",
			statutoryReference: "Sections 208, 234B & 234C",
			recommendedAction:
				"Pay remaining tax via Challan 280 (Minor Head 100 before Mar 31 or 300 post-FY) and verify BSR/CIN.",
			exposureInr: shortfall,
		});
	}

	// ── WARNINGS ───────────────────────────────────────────────────────────────
	if ((input.pbcProofsRequiredCount || 0) > (input.pbcProofsReceivedCount || 0)) {
		const pending = input.pbcProofsRequiredCount - input.pbcProofsReceivedCount;
		warnings.push({
			code: "WARN_PBC_PENDING_PROOFS",
			severity: "WARNING",
			title: `${pending} PBC Supporting Document(s) Still Pending`,
			detail: `Only ${input.pbcProofsReceivedCount} of ${input.pbcProofsRequiredCount} requested client documents are marked received in the PBC checklist.`,
			statutoryReference: "ICAI Documentation Standard SA 230",
			recommendedAction:
				"Send a self-serve PBC upload link before locking the final working paper pack.",
		});
	}

	if (
		input.selectedRegime === "NEW_REGIME" &&
		(input.homeLoanInterestSelfOccupied || 0) > 0
	) {
		warnings.push({
			code: "WARN_HP_INTEREST_IN_NEW_REGIME",
			severity: "WARNING",
			title: "Self-Occupied Home Loan Interest Not Deductible in New Regime",
			detail: `Self-occupied housing loan interest of ₹${round2(input.homeLoanInterestSelfOccupied).toLocaleString("en-IN")} u/s 24(b) is disallowed under s.115BAC(1A) New Regime.`,
			statutoryReference: "Section 24(b) / Section 115BAC(1A)",
			recommendedAction:
				"Confirm Old vs New Regime break-even in the Regime & CG Matrix before locking the filing.",
		});
	}

	// ── PROACTIVE TAX-SAVING & PLANNING OPPORTUNITIES ──────────────────────────
	const eligible54FLtcg = round2(
		Math.max(0, input.ltcgOther12_5 || 0) +
			Math.max(0, input.foreignLtcgInr || 0) +
			Math.max(0, (input.ltcg112aGross || 0) - 125_000),
	);
	if (eligible54FLtcg > 0) {
		const cappedBase = Math.min(
			eligible54FLtcg,
			input.plannedHousePurchaseInr > 0
				? Math.min(input.plannedHousePurchaseInr, 100_000_000)
				: Math.min(eligible54FLtcg, 100_000_000),
		);
		const indicativeShield = round2(cappedBase * 0.125 * 1.04);
		taxSavingOpportunities.push({
			code: "OPP_SEC_54F_HOUSE_REINVESTMENT",
			title: "Section 54F Residential House Reinvestment Shield",
			applicableRegime: "BOTH",
			indicativeTaxBenefitInr: indicativeShield,
			statutorySection: "Section 54F (₹10 Cr cap, effective 12.5% + 4% cess)",
			summary: `Long-term capital gains of ₹${eligible54FLtcg.toLocaleString("en-IN")} may qualify for proportionate exemption u/s 54F on purchasing one residential house in India (1 yr before / 2 yrs after transfer, or 3 yrs construction; max eligible investment ₹10 Cr). Unutilized net consideration must be deposited in CGAS before ${dueDateForAy}.`,
			actionDeadline: dueDateForAy,
		});
	}

	if (
		input.selectedRegime === "NEW_REGIME" &&
		(input.grossSalary || 0) >= 1_200_000 &&
		(input.sec80CCD2EmployerNps || 0) === 0
	) {
		const assumedBasic = input.grossSalary * 0.4;
		const maxNps = round2(assumedBasic * 0.14);
		const indicativeSavings = round2(maxNps * 0.3 * 1.04);
		taxSavingOpportunities.push({
			code: "OPP_SEC_80CCD2_EMPLOYER_NPS_NEW_REGIME",
			title: "Section 80CCD(2) Employer NPS (Valid Even in New Regime)",
			applicableRegime: "NEW_REGIME",
			indicativeTaxBenefitInr: indicativeSavings,
			statutorySection: "Section 80CCD(2) (up to 14% of Basic + DA in New Regime)",
			summary: `Corporate employer NPS contribution up to 14% of Basic + DA remains deductible even under New Regime s.115BAC(1A) (illustrative ₹${maxNps.toLocaleString("en-IN")} assuming Basic = 40% of gross salary).`,
		});
	}

	if ((input.ltcg112aGross || 0) >= 0 && (input.ltcg112aGross || 0) < 125_000) {
		const headroom = round2(125_000 - (input.ltcg112aGross || 0));
		const taxSaved = round2(headroom * 0.125 * 1.04);
		taxSavingOpportunities.push({
			code: "OPP_SEC_112A_ANNUAL_HARVEST",
			title: "Section 112A Tax-Free Equity LTCG Harvesting Headroom",
			applicableRegime: "BOTH",
			indicativeTaxBenefitInr: taxSaved,
			statutorySection: "Section 112A (₹1,25,000 annual exemption)",
			summary: `₹${headroom.toLocaleString("en-IN")} of annual tax-free domestic equity/equity-MF LTCG exemption remains unused this financial year (subject to market risk and transaction costs).`,
		});
	}

	const rawScore =
		100 -
		errors.length * 25 -
		noticeProtectFlags.length * 10 -
		warnings.length * 4;
	const readinessScore = Math.max(0, Math.min(100, rawScore));

	return {
		assessmentYear: input.assessmentYear,
		errors,
		noticeProtectFlags,
		warnings,
		taxSavingOpportunities,
		itrEligibility,
		readinessScore,
		readyToFile: errors.length === 0,
		engine_version: CA_SCRUTINY_SHIELD_ENGINE_VERSION,
		calculation_timestamp: ts,
		inputs_used: {
			assessmentYear: input.assessmentYear,
			taxpayerCategory: input.taxpayerCategory,
			residentialStatus: input.residentialStatus,
			selectedRegime: input.selectedRegime,
			filingSection: input.filingSection,
			recommendedForm: itrEligibility.recommendedForm,
			totalViaDeductions,
			totalLongTermGains: round2(totalLongTermGains),
			tdsClaimedInItr: input.tdsClaimedInItr,
			tdsIn26As: input.tdsIn26As,
		},
		formula_applied:
			"readinessScore = clamp(100 - 25*errors - 10*noticeProtectFlags - 4*warnings, 0, 100)",
		intermediate_steps: [
			`Errors found: ${errors.length}`,
			`Notice Protect flags: ${noticeProtectFlags.length}`,
			`Warnings: ${warnings.length}`,
			`Proactive opportunities identified: ${taxSavingOpportunities.length}`,
			`Recommended ITR form: ${itrEligibility.recommendedForm}`,
			`Final readiness score: ${readinessScore}/100`,
		],
	};
}

/**
 * Classifies arbitrary tax document text and extracts structured fields deterministically
 * while masking every detected PAN before returning.
 *
 * Purpose: Powers AI Vision Smart Document Dropzone & PBC Auto-Verification.
 * Inputs: Raw OCR/PDF text, expected document type hint, default AY, optional timestamp.
 * Outputs: `DocumentClassificationResult`.
 * Edge cases: Unknown documents return safe generic metadata with low-match warnings.
 */
export function classifyAndExtractStructuredTaxDoc(
	rawText: string,
	expectedDocType: SmartDocumentType = "AUTO",
	defaultAy = "2026-27",
	fixedTimestamp?: string,
): DocumentClassificationResult {
	const ts = fixedTimestamp || new Date().toISOString();
	const text = rawText || "";
	const maskedPanDetected = extractFirstMaskedPan(text);
	const assessmentYearDetected = extractAssessmentYear(text);
	const warnings: string[] = [];

	// Weighted signal detection
	const isForm16 =
		/FORM\s*(?:NO\.?)?\s*16|PART\s*[AB][\s\S]{0,80}(?:TDS|SALARY|192|TRACES)/i.test(
			text,
		) || /Section\s*17\(1\)|Standard\s*deduction.*16\(ia\)/i.test(text);
	const isItdNotice =
		/ITBA\/|DIN\s*[:#]|FAST-DS|Foreign\s*Asset[s]?\s*of\s*Small\s*Taxpayers|overseas\s*financial\s*interests|Section\s*(?:143\(1\)\(a\)|139\(9\)|142\(1\)|143\(2\)|148A|148|156|245)|Income\s*Tax\s*Department/i.test(
			text,
		);
	const isChallan280 =
		/CHALLAN\s*(?:NO\.?)?\s*280|ITNS\s*280|BSR\s*Code|Challan\s*Serial|Self[\s-]?Assessment\s*Tax.*300|CIN/i.test(
			text,
		);
	const isForeignEquity =
		/Certificate\s*(?:CA-\d+|front\s*and\s*back)|option\s*grant|ES-\d+|E\*TRADE|Morgan\s*Stanley|Alpaca|INDmoney|Carta|Cost\s*basis.*USD|\$\s*[\d,]+\.\d{2}.*share/i.test(
			text,
		);
	const isBankInterest =
		/Interest\s*Certificate|194A|Fixed\s*Deposit|Savings\s*Interest|TDS\s*Deducted.*Bank/i.test(
			text,
		);
	const isDeductionProof =
		/80C|80D|80G|Form\s*10BE|Health\s*Insurance\s*Premium|PPF|ELSS|Section\s*24\(b\)/i.test(
			text,
		);

	let detectedType: DetectedDocType = "UNKNOWN";
	if (isChallan280) detectedType = "CHALLAN_280";
	else if (isItdNotice) detectedType = "ITD_NOTICE";
	else if (isForm16) detectedType = "FORM_16";
	else if (isForeignEquity) detectedType = "FOREIGN_EQUITY_STATEMENT";
	else if (isBankInterest) detectedType = "BANK_INTEREST_CERT";
	else if (isDeductionProof) detectedType = "DEDUCTION_PROOF";

	const matchesExpectedType =
		expectedDocType === "AUTO" || detectedType === expectedDocType;
	if (!matchesExpectedType) {
		warnings.push(
			`Uploaded content appears to be ${detectedType} rather than expected ${expectedDocType}. Please verify manually.`,
		);
	}

	const finalType: DetectedDocType =
		detectedType === "UNKNOWN" && expectedDocType !== "AUTO"
			? expectedDocType
			: detectedType;

	let extractedFields: Record<string, unknown> | ParsedForm16Result = {};

	if (finalType === "FORM_16") {
		const f16 = parseForm16Statement(text, assessmentYearDetected || defaultAy);
		extractedFields = f16;
		warnings.push(...f16.warnings);
	} else if (finalType === "ITD_NOTICE") {
		const dinMatch =
			text.match(/(ITBA\/[A-Z0-9\/()-]{10,})/i) ||
			text.match(/DIN\s*[:#-]?\s*([A-Z0-9\/()-]{10,})/i);
		let noticeSection: ExtractedItdNoticeFields["noticeSection"] = null;
		if (/FAST-DS|Foreign\s*Asset[s]?\s*of\s*Small\s*Taxpayers|overseas\s*financial\s*interests/i.test(text)) {
			noticeSection = "FAST_DS_ADVISORY";
		} else if (/148A\s*\(?\s*b\s*\)?/i.test(text)) noticeSection = "148A(b)";
		else if (/143\s*\(\s*1\s*\)\s*\(\s*a\s*\)/i.test(text)) noticeSection = "143(1)(a)";
		else if (/139\s*\(\s*9\s*\)/i.test(text)) noticeSection = "139(9)";
		else if (/142\s*\(\s*1\s*\)/i.test(text)) noticeSection = "142(1)";
		else if (/143\s*\(\s*2\s*\)/i.test(text)) noticeSection = "143(2)";
		else if (/\b148\b/.test(text)) noticeSection = "148";
		else if (/\b156\b/.test(text)) noticeSection = "156";
		else if (/\b245\b/.test(text)) noticeSection = "245";

		const demandMatch = text.match(
			/(?:demand|tax\s*payable|amount\s*payable)[^\d₹]{0,20}(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
		);
		const additionMatch = text.match(
			/(?:proposed\s*addition|variance|adjustment|mismatch)[^\d₹]{0,25}(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
		);
		const noticeDateMatch = text.match(
			/(?:Notice\s*Date|Date\s*of\s*(?:Issue|Notice)|Dated)[^\d]{0,12}(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i,
		);
		const dueDateMatch = text.match(
			/(?:Response\s*Due|Due\s*Date|Reply\s*(?:by|before)|open\s*till|on\s*or\s*before)[^\d]{0,15}(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i,
		);
		let rawDue = dueDateMatch?.[1] || null;
		if (rawDue && /^\d{2}\.\d{2}\.\d{4}$/.test(rawDue)) {
			const [dd, mm, yyyy] = rawDue.split(".");
			rawDue = `${yyyy}-${mm}-${dd}`;
		}

		let issueCategory: ExtractedItdNoticeFields["issueCategory"] = "OTHER";
		if (noticeSection === "FAST_DS_ADVISORY" || /overseas\s*financial|foreign\s*asset|schedule\s*fa/i.test(text)) {
			issueCategory = "FOREIGN_ASSETS_DISCLOSURE";
		} else if (/capital\s*gain|112A|111A|schedule\s*cg/i.test(text)) {
			issueCategory = "CAPITAL_GAINS_MISMATCH";
		} else if (/TDS|26AS|199|37BA/i.test(text)) {
			issueCategory = "TDS_CREDIT_MISMATCH";
		} else if (/80C|80D|80G|deduction|chapter\s*VI/i.test(text)) {
			issueCategory = "DEDUCTION_DISALLOWANCE";
		} else if (/high\s*value|SFT|AIS/i.test(text)) {
			issueCategory = "HIGH_VALUE_TRANSACTION";
		}

		const allegationSummary = maskAllPansInText(
			text.replace(/\s+/g, " ").trim().slice(0, 400),
		);

		const noticeFields: ExtractedItdNoticeFields = {
			din: dinMatch?.[1]?.toUpperCase() || null,
			noticeSection,
			assessmentYear: assessmentYearDetected || defaultAy,
			noticeDate: normalizeDateCandidate(noticeDateMatch?.[1]),
			responseDueDate: normalizeDateCandidate(rawDue),
			demandAmount: parseAmount(demandMatch?.[1]),
			proposedAdditionAmount: parseAmount(additionMatch?.[1]),
			issueCategory,
			allegationSummary,
			maskedPan: maskedPanDetected,
		};
		extractedFields = noticeFields as unknown as Record<string, unknown>;
	} else if (finalType === "CHALLAN_280") {
		const bsrMatch = text.match(/BSR\s*(?:Code)?[^\d]{0,12}(\d{7})/i);
		const serialMatch = text.match(
			/(?:Challan\s*(?:Serial\s*)?(?:No\.?|Number)|Tender\s*Date[\s\S]{0,40}Serial)[^\d]{0,15}(\d{4,6})/i,
		);
		const dateMatch = text.match(
			/(?:Date\s*of\s*Deposit|Payment\s*Date|Tender\s*Date)[^\d]{0,15}(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}-[A-Za-z]{3}-\d{4})/i,
		);
		const amtMatch = text.match(
			/(?:Total\s*(?:Amount|Tax)|Amount\s*\(in\s*Rs\.?\)|Rs\.?|₹)[^\d]{0,12}([\d,]+(?:\.\d{1,2})?)/i,
		);
		const minorMatch = text.match(/(?:Minor\s*Head|Nature\s*of\s*Payment)[^\d]{0,20}\b(100|300|400)\b/i);

		const challanFields: ExtractedChallan280Fields = {
			bsrCode: bsrMatch?.[1] || null,
			challanSerialNo: serialMatch?.[1] || null,
			depositDate: normalizeDateCandidate(dateMatch?.[1]),
			amountInr: parseAmount(amtMatch?.[1]),
			minorHead: minorMatch?.[1] || null,
			assessmentYear: assessmentYearDetected || defaultAy,
			maskedPan: maskedPanDetected,
		};
		extractedFields = challanFields as unknown as Record<string, unknown>;
	} else if (finalType === "FOREIGN_EQUITY_STATEMENT") {
		const issuerMatch =
			text.match(/(?:Issued\s*by|Issuer)[^\nA-Za-z]{0,15}([A-Za-z0-9.,&' -]{3,60})/i) ||
			text.match(/\b(Nexthop\s*Systems\s*Inc\.?|E\*TRADE|Morgan\s*Stanley|Alpaca\s*Securities|INDmoney|Carta)\b/i);
		const certMatch = text.match(/\b((?:CA|ES)-\d{2,6})\b/i);
		const qtyMatch = text.match(
			/(?:Quantity|Shares)[^\d]{0,15}([\d,]+(?:\.\d+)?)\s*(?:shares?)?/i,
		);
		const priceMatch = text.match(
			/(?:Price\s*paid\s*per\s*share|Company-provided\s*price\s*per\s*share|Exercise\s*price)[^\d$]{0,20}\$\s*([\d,]+(?:\.\d{1,4})?)/i,
		);
		const costMatch = text.match(
			/(?:Cost\s*basis|Cash\s*paid|Total\s*cost)[^\d$]{0,20}\$\s*([\d,]+(?:\.\d{1,2})?)/i,
		);
		const acqMatch = text.match(
			/(?:Original\s*acquisition\s*date|Issue\s*date|Purchase\s*date)[^\nA-Za-z0-9]{0,15}([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/i,
		);

		const eqFields: ExtractedForeignEquityFields = {
			issuerOrBrokerName: issuerMatch?.[1]?.trim() || null,
			certificateOrGrantId: certMatch?.[1]?.toUpperCase() || null,
			quantity: qtyMatch?.[1] ? parseAmount(qtyMatch[1]) : null,
			pricePerShareUsd: priceMatch?.[1] ? parseAmount(priceMatch[1]) : null,
			totalCostBasisUsd: costMatch?.[1] ? parseAmount(costMatch[1]) : null,
			acquisitionDate: normalizeDateCandidate(acqMatch?.[1]),
			maskedPan: maskedPanDetected,
		};
		extractedFields = eqFields as unknown as Record<string, unknown>;
	} else {
		const secMatch = text.match(/\b(80C|80CCD\(1B\)|80CCD\(2\)|80D|80G|194A|24\(b\))\b/i);
		const amtMatch = text.match(
			/(?:Total|Amount|Premium|Interest\s*Paid|Donation)[^\d₹]{0,20}(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
		);
		const tdsMatch = text.match(
			/(?:TDS\s*Deducted|Tax\s*Deducted)[^\d₹]{0,20}(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
		);
		const generic: ExtractedGenericProofFields = {
			sectionHint: secMatch?.[1]?.toUpperCase() || null,
			amountInr: parseAmount(amtMatch?.[1]),
			tdsInr: parseAmount(tdsMatch?.[1]),
			maskedPan: maskedPanDetected,
		};
		extractedFields = generic as unknown as Record<string, unknown>;
	}

	return {
		engine_version: CA_DOC_EXTRACTOR_ENGINE_VERSION,
		calculation_timestamp: ts,
		docType: finalType,
		expectedDocType,
		matchesExpectedType,
		assessmentYearDetected,
		maskedPanDetected,
		extractedFields,
		warnings,
		explainability: {
			inputs_used: {
				expectedDocType,
				defaultAy,
				textLength: text.length,
			},
			formula_applied:
				"Weighted statutory regex classifier + deterministic field parser + PAN redactor",
			intermediate_steps: [
				`Detected doc type: ${finalType}`,
				`Expected doc type match: ${matchesExpectedType}`,
				`AY detected: ${assessmentYearDetected || "none"}`,
				`PAN detected (masked): ${maskedPanDetected || "none"}`,
			],
		},
	};
}

/**
 * Verifies whether an uploaded PBC client file matches its requested checklist slot
 * and expected Assessment Year.
 *
 * Purpose: Gives immediate feedback on `/ca-pbc-upload/:token` and flags wrong-AY/wrong-doc uploads for CAs.
 * Inputs: Requested slot label, expected AY/FY, classification output, OCR provider & confidence.
 * Outputs: `PbcDocAiVerification`.
 * Edge cases: Generic/unrecognized slot labels fall back to `NEEDS_CA_REVIEW`.
 */
export function verifyPbcSlotMatch(params: {
	slotLabel: string;
	expectedAy: string;
	classification: DocumentClassificationResult;
	ocrProvider?: "gemini" | "pdf_text" | "none";
	confidence?: "high" | "medium" | "low" | "unknown";
	fixedTimestamp?: string;
}): PbcDocAiVerification {
	const ts = params.fixedTimestamp || new Date().toISOString();
	const label = params.slotLabel.toLowerCase();
	const expectedAyNorm = (
		params.expectedAy.match(/\d{4}-\d{2}/)?.[0] || params.expectedAy
	).trim();
	const { docType, assessmentYearDetected, maskedPanDetected } =
		params.classification;
	const warnings: string[] = [...params.classification.warnings];

	let expectedKind: DetectedDocType | null = null;
	if (/form\s*16/.test(label)) expectedKind = "FORM_16";
	else if (/notice|intimation|143|148|fast-ds/.test(label))
		expectedKind = "ITD_NOTICE";
	else if (/challan|280/.test(label)) expectedKind = "CHALLAN_280";
	else if (/foreign|rsu|esop|carta|etrade|morgan|alpaca|broker/.test(label))
		expectedKind = "FOREIGN_EQUITY_STATEMENT";
	else if (/interest|bank|fd/.test(label)) expectedKind = "BANK_INTEREST_CERT";
	else if (/80c|80d|80g|deduction|insurance|proof/.test(label))
		expectedKind = "DEDUCTION_PROOF";

	let typeMismatch = false;
	if (expectedKind && docType !== "UNKNOWN" && docType !== expectedKind) {
		typeMismatch = true;
		warnings.push(
			`Slot expects ${expectedKind}, but uploaded file looks like ${docType}.`,
		);
	}

	let ayMismatch = false;
	if (
		expectedAyNorm &&
		assessmentYearDetected &&
		assessmentYearDetected !== expectedAyNorm
	) {
		ayMismatch = true;
		warnings.push(
			`Document AY (${assessmentYearDetected}) differs from requested ${expectedAyNorm}.`,
		);
	}

	let status: PbcDocAiVerification["status"] = "NEEDS_CA_REVIEW";
	if (typeMismatch || ayMismatch) {
		status = "MISMATCH_WARNING";
	} else if (
		docType !== "UNKNOWN" &&
		(!expectedKind || docType === expectedKind)
	) {
		status = "VERIFIED_MATCH";
	}

	return {
		verified: status === "VERIFIED_MATCH",
		status,
		detectedDocType: docType,
		detectedAssessmentYear: assessmentYearDetected,
		detectedMaskedPan: maskedPanDetected,
		confidence: params.confidence || "medium",
		ocrProvider: params.ocrProvider || "pdf_text",
		warnings,
		verifiedAt: ts,
	};
}
