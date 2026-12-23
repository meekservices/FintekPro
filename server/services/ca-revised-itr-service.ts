import { eq } from "drizzle-orm";
import { db } from "../db";
import { agentItrCases } from "@shared/schema";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
import { logger } from "../logger";
import { maskPan } from "./ca-individual-client-service";
import { caItdParserService } from "./ca-itd-parser-service";

const ENGINE_VERSION = "CA_REVISED_ITR_139_5_V1.0";
const ACK_NUMBER_REGEX = /^\d{15}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const AY_REGEX = /^(\d{4})-(\d{2})$/;

export interface ItrFigures {
	salaryIncome: number;
	housePropertyIncome: number;
	businessIncome: number;
	capitalGainsStcg111A: number;
	capitalGainsLtcg112A: number;
	dividendIncome: number;
	interestIncome: number;
	otherIncome: number;
	section80C: number;
	section80D: number;
	section80G: number;
	otherDeductions: number;
	tdsPaid: number;
	tcsPaid: number;
	advanceTaxPaid: number;
	selfAssessmentTaxPaid: number;
}

export interface Challan280Entry {
	bsrCode: string;
	depositDate: string;
	serialNumber: string;
	amount: number;
}

export interface RevisedItrEligibility {
	eligible: boolean;
	returnFileSec: 17;
	sectionLabel: string;
	statutoryDeadline: string;
	daysRemaining: number;
	originalAckValid: boolean;
	originalDateValid: boolean;
	errors: string[];
	warnings: string[];
	fallbackRecommendation: string | null;
	engine_version: string;
	calculation_timestamp: string;
}

export interface TaxSnapshot {
	grossTotalIncome: number;
	standardDeduction: number;
	chapterVIADeductions: number;
	totalDeductions: number;
	normalSlabIncome: number;
	stcg111A: number;
	ltcg112A: number;
	ltcg112ATaxable: number;
	totalTaxableIncome: number;
	normalSlabTax: number;
	rebate87A: number;
	stcg111ATax: number;
	ltcg112ATax: number;
	cess: number;
	totalTaxLiability: number;
	totalTaxesPaid: number;
	netPayableOrRefund: number; // positive = payable, negative = refund
	taxRegime: "new" | "old";
	regimeNote: string;
}

export interface KdkFieldDiffRow {
	kdkScreen: string;
	itdSchedule: string;
	fieldKey: keyof ItrFigures;
	fieldLabel: string;
	originalValue: number;
	revisedValue: number;
	delta: number;
	changed: boolean;
}

export interface RevisedItrDeltaReport {
	originalSnapshot: TaxSnapshot;
	revisedSnapshot: TaxSnapshot;
	taxLiabilityDelta: number;
	taxesPaidDelta: number;
	additionalTaxPayable: number;
	additionalRefundChange: number;
	newChallans280Total: number;
	changedFieldsCount: number;
	kdkFieldMapping: KdkFieldDiffRow[];
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		taxRegime: "new" | "old";
		taxpayerCategory: "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL";
		challans280Count: number;
	};
	formula_applied: string;
	intermediate_steps: string[];
}

export interface BuildRevisedItrJsonInput {
	pan: string;
	assesseeName: string;
	assessmentYear: string;
	itrFormType?: string;
	originalAckNumber: string;
	originalFilingDate: string;
	taxRegime: "new" | "old";
	reasonForRevision?: string;
	originalFigures: ItrFigures;
	revisedFigures: ItrFigures;
	challans280?: Challan280Entry[];
	originalRawJson?: string | Record<string, unknown> | null;
	referenceDate?: Date;
}

const EMPTY_FIGURES: ItrFigures = {
	salaryIncome: 0,
	housePropertyIncome: 0,
	businessIncome: 0,
	capitalGainsStcg111A: 0,
	capitalGainsLtcg112A: 0,
	dividendIncome: 0,
	interestIncome: 0,
	otherIncome: 0,
	section80C: 0,
	section80D: 0,
	section80G: 0,
	otherDeductions: 0,
	tdsPaid: 0,
	tcsPaid: 0,
	advanceTaxPaid: 0,
	selfAssessmentTaxPaid: 0,
};

const KDK_FIELD_META: Array<{
	key: keyof ItrFigures;
	label: string;
	kdkScreen: string;
	itdSchedule: string;
}> = [
	{
		key: "salaryIncome",
		label: "Gross Salary Income",
		kdkScreen: "Income Details → Salary",
		itdSchedule: "Schedule S",
	},
	{
		key: "housePropertyIncome",
		label: "Income from House Property",
		kdkScreen: "Income Details → House Property",
		itdSchedule: "Schedule HP",
	},
	{
		key: "businessIncome",
		label: "Business / Profession Income",
		kdkScreen: "Income Details → Business / PGBP",
		itdSchedule: "Schedule BP",
	},
	{
		key: "capitalGainsStcg111A",
		label: "STCG u/s 111A (Listed Equity/MF)",
		kdkScreen: "Capital Gains → STCG 111A",
		itdSchedule: "Schedule CG (111A)",
	},
	{
		key: "capitalGainsLtcg112A",
		label: "LTCG u/s 112A (Listed Equity/MF)",
		kdkScreen: "Capital Gains → LTCG 112A",
		itdSchedule: "Schedule CG (112A)",
	},
	{
		key: "dividendIncome",
		label: "Dividend Income",
		kdkScreen: "Other Sources → Dividend",
		itdSchedule: "Schedule OS",
	},
	{
		key: "interestIncome",
		label: "Interest Income (Savings + FD)",
		kdkScreen: "Other Sources → Interest",
		itdSchedule: "Schedule OS",
	},
	{
		key: "otherIncome",
		label: "Other Taxable Income",
		kdkScreen: "Other Sources → Others",
		itdSchedule: "Schedule OS",
	},
	{
		key: "section80C",
		label: "Deduction u/s 80C",
		kdkScreen: "Chapter VI-A → 80C",
		itdSchedule: "Schedule VIA",
	},
	{
		key: "section80D",
		label: "Deduction u/s 80D (Health)",
		kdkScreen: "Chapter VI-A → 80D",
		itdSchedule: "Schedule VIA",
	},
	{
		key: "section80G",
		label: "Deduction u/s 80G (Donations)",
		kdkScreen: "Chapter VI-A → 80G",
		itdSchedule: "Schedule VIA",
	},
	{
		key: "otherDeductions",
		label: "Other Chapter VI-A Deductions",
		kdkScreen: "Chapter VI-A → Other",
		itdSchedule: "Schedule VIA",
	},
	{
		key: "tdsPaid",
		label: "Total TDS Credit (Form 26AS)",
		kdkScreen: "Taxes Paid → TDS",
		itdSchedule: "Schedule TDS1/TDS2",
	},
	{
		key: "tcsPaid",
		label: "Total TCS Credit",
		kdkScreen: "Taxes Paid → TCS",
		itdSchedule: "Schedule TCS",
	},
	{
		key: "advanceTaxPaid",
		label: "Advance Tax Paid",
		kdkScreen: "Taxes Paid → Advance Tax",
		itdSchedule: "Schedule IT",
	},
	{
		key: "selfAssessmentTaxPaid",
		label: "Self-Assessment Tax (Challan 280)",
		kdkScreen: "Taxes Paid → Self Assessment",
		itdSchedule: "Schedule IT",
	},
];

export const KDK_IMPORT_CHECKLIST = [
	"Log in to your firm's Income Tax e-Filing utility or incometax.gov.in using your own authorized credentials — FintekPro never stores or asks for your portal password.",
	"Open the client by PAN → Select the Assessment Year → Go to Filing Status and switch section to 'Revised Return u/s 139(5)' (ReturnFileSec = 17).",
	"Import the downloaded JSON using 'Import JSON / ITD Offline JSON' — OR enter only the highlighted changed fields from the Quick-Entry Mapping table below.",
	"Verify Original 15-digit Acknowledgement Number (ReceiptNo), Original Filing Date, and any new Challan 280 (BSR code, date, serial number).",
	"Validate the return inside the Income Tax Offline Utility, generate/verify the final e-Filing JSON, upload to incometax.gov.in, and e-Verify (Aadhaar OTP / EVC / DSC).",
	"Paste the new 15-digit Revised Acknowledgement Number back into 'Post-Filing Tracker' below to lock the audit trail in FintekPro.",
];

function sanitizeNumber(value: unknown): number {
	const num = Number(value ?? 0);
	return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function sanitizeFigures(input?: Partial<ItrFigures> | null): ItrFigures {
	const src = input || {};
	return {
		salaryIncome: sanitizeNumber(src.salaryIncome),
		housePropertyIncome: Number.isFinite(Number(src.housePropertyIncome ?? 0))
			? Math.round(Number(src.housePropertyIncome ?? 0))
			: 0,
		businessIncome: Number.isFinite(Number(src.businessIncome ?? 0))
			? Math.round(Number(src.businessIncome ?? 0))
			: 0,
		capitalGainsStcg111A: sanitizeNumber(src.capitalGainsStcg111A),
		capitalGainsLtcg112A: sanitizeNumber(src.capitalGainsLtcg112A),
		dividendIncome: sanitizeNumber(src.dividendIncome),
		interestIncome: sanitizeNumber(src.interestIncome),
		otherIncome: sanitizeNumber(src.otherIncome),
		section80C: sanitizeNumber(src.section80C),
		section80D: sanitizeNumber(src.section80D),
		section80G: sanitizeNumber(src.section80G),
		otherDeductions: sanitizeNumber(src.otherDeductions),
		tdsPaid: sanitizeNumber(src.tdsPaid),
		tcsPaid: sanitizeNumber(src.tcsPaid),
		advanceTaxPaid: sanitizeNumber(src.advanceTaxPaid),
		selfAssessmentTaxPaid: sanitizeNumber(src.selfAssessmentTaxPaid),
	};
}

function mapFormToItdRootKey(formType: string): string {
	const clean = (formType || "ITR-2").toUpperCase().replace(/[^A-Z0-9]/g, "");
	if (["ITR1", "ITR2", "ITR3", "ITR4", "ITR5", "ITR6", "ITR7"].includes(clean)) {
		return clean;
	}
	return "ITR2";
}

function splitName(fullName: string): { firstName: string; lastName: string } {
	const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return { firstName: "Assessee", lastName: "" };
	if (parts.length === 1) return { firstName: parts[0], lastName: "" };
	return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/**
 * Checks statutory eligibility to file a Revised ITR under Section 139(5).
 *
 * Purpose: Enforce the December 31 deadline of the Assessment Year and validate
 * the mandatory 15-digit original Acknowledgement Number and filing date.
 * Inputs: assessmentYear (YYYY-YY), originalFilingDate (YYYY-MM-DD), originalAckNumber, optional referenceDate
 * Outputs: RevisedItrEligibility with deadline countdown and ITR-U fallback advice
 * Edge cases: Flags expired AYs with Section 139(8A) ITR-U guidance.
 */
export function checkRevisedItrEligibility(
	assessmentYear: string,
	originalFilingDate: string,
	originalAckNumber: string,
	referenceDate: Date = new Date(),
): RevisedItrEligibility {
	const errors: string[] = [];
	const warnings: string[] = [];
	const ayMatch = AY_REGEX.exec((assessmentYear || "").trim());

	let statutoryDeadline = "";
	let daysRemaining = 0;

	if (!ayMatch) {
		errors.push(
			`Invalid Assessment Year '${assessmentYear}'. Expected format YYYY-YY (e.g. 2026-27).`,
		);
	} else {
		const startYear = Number.parseInt(ayMatch[1], 10);
		const endShort = Number.parseInt(ayMatch[2], 10);
		if (endShort !== (startYear + 1) % 100) {
			errors.push(
				`Assessment Year '${assessmentYear}' must span consecutive years (e.g. 2026-27).`,
			);
		} else {
			statutoryDeadline = `${startYear}-12-31`;
			const deadlineMs = Date.UTC(startYear, 11, 31, 23, 59, 59);
			const refMs = Date.UTC(
				referenceDate.getUTCFullYear(),
				referenceDate.getUTCMonth(),
				referenceDate.getUTCDate(),
				0,
				0,
				0,
			);
			daysRemaining = Math.ceil((deadlineMs - refMs) / (1000 * 60 * 60 * 24));
			if (daysRemaining < 0) {
				errors.push(
					`Section 139(5) revised return window for AY ${assessmentYear} closed on ${statutoryDeadline}.`,
				);
			} else if (daysRemaining <= 15) {
				warnings.push(
					`Only ${daysRemaining} day(s) remaining before the ${statutoryDeadline} statutory deadline u/s 139(5).`,
				);
			}
		}
	}

	const ackClean = (originalAckNumber || "").trim();
	const originalAckValid = ACK_NUMBER_REGEX.test(ackClean);
	if (!originalAckValid) {
		errors.push(
			"Original Acknowledgement Number (ReceiptNo) must be exactly 15 numeric digits.",
		);
	}

	const dateClean = (originalFilingDate || "").trim();
	let originalDateValid = ISO_DATE_REGEX.test(dateClean);
	if (!originalDateValid) {
		errors.push(
			"Original Filing Date must be in YYYY-MM-DD format.",
		);
	} else {
		const parsedDate = new Date(`${dateClean}T00:00:00Z`);
		if (Number.isNaN(parsedDate.getTime())) {
			originalDateValid = false;
			errors.push("Original Filing Date is not a valid calendar date.");
		} else {
			if (parsedDate.getTime() > referenceDate.getTime() + 86_400_000) {
				originalDateValid = false;
				errors.push("Original Filing Date cannot be in the future.");
			}
			if (statutoryDeadline && dateClean > statutoryDeadline) {
				warnings.push(
					"Original filing date is after Dec 31 — verify whether this return was filed u/s 139(4) belated or u/s 119(2)(b) condonation.",
				);
			}
		}
	}

	const isPastDeadline = Boolean(statutoryDeadline) && daysRemaining < 0;

	return {
		eligible: errors.length === 0,
		returnFileSec: 17,
		sectionLabel: "Section 139(5) - Revised Return",
		statutoryDeadline,
		daysRemaining,
		originalAckValid,
		originalDateValid,
		errors,
		warnings,
		fallbackRecommendation: isPastDeadline
			? "File Updated Return (ITR-U) u/s 139(8A) with applicable 25%–50% additional tax (cannot claim additional refund or reduce tax liability)."
			: null,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Computes deterministic Indian Income Tax snapshot including special-rate
 * capital gains (Finance Act 2024/2025: STCG 111A @ 20%, LTCG 112A @ 12.5% above ₹1.25L).
 *
 * Purpose: Provide explainable Original vs Revised tax comparison.
 * Inputs: figures, taxRegime ("new" | "old"), taxpayerCategory
 * Outputs: TaxSnapshot with breakdown and netPayableOrRefund
 * Edge cases: Standard deduction capped at salaryIncome (₹0 for HUF / Non-Individual);
 * Chapter VI-A deductions ignored in New Regime; Section 87A rebate applies on normal slab tax only.
 */
export function computeTaxSnapshot(
	rawFigures: Partial<ItrFigures>,
	taxRegime: "new" | "old",
	taxpayerCategory: "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL" = "INDIVIDUAL",
): TaxSnapshot {
	const f = sanitizeFigures(rawFigures);

	const grossTotalIncome =
		f.salaryIncome +
		f.housePropertyIncome +
		f.businessIncome +
		f.capitalGainsStcg111A +
		f.capitalGainsLtcg112A +
		f.dividendIncome +
		f.interestIncome +
		f.otherIncome;

	const standardDeduction =
		taxpayerCategory === "INDIVIDUAL"
			? Math.min(f.salaryIncome, taxRegime === "new" ? 75000 : 50000)
			: 0;

	const chapterVIADeductions =
		taxRegime === "old"
			? f.section80C + f.section80D + f.section80G + f.otherDeductions
			: 0;

	const totalDeductions = standardDeduction + chapterVIADeductions;

	const normalIncomeGross =
		Math.max(0, f.salaryIncome - standardDeduction) +
		f.housePropertyIncome +
		f.businessIncome +
		f.dividendIncome +
		f.interestIncome +
		f.otherIncome;

	const normalSlabIncome = Math.max(0, normalIncomeGross - chapterVIADeductions);
	const ltcg112ATaxable = Math.max(0, f.capitalGainsLtcg112A - 125000);
	const totalTaxableIncome =
		normalSlabIncome + f.capitalGainsStcg111A + f.capitalGainsLtcg112A;

	let rawNormalTax = 0;
	let rebate87A = 0;
	let regimeNote = "";

	if (taxpayerCategory === "NON_INDIVIDUAL") {
		rawNormalTax = Math.round(normalSlabIncome * 0.25);
		regimeNote = "Estimated flat 25% non-individual base rate (verify MAT/AMT & surcharge in utility).";
	} else if (taxRegime === "new") {
		if (normalSlabIncome <= 300000) {
			rawNormalTax = 0;
		} else if (normalSlabIncome <= 700000) {
			rawNormalTax = (normalSlabIncome - 300000) * 0.05;
		} else if (normalSlabIncome <= 1000000) {
			rawNormalTax = 20000 + (normalSlabIncome - 700000) * 0.1;
		} else if (normalSlabIncome <= 1200000) {
			rawNormalTax = 50000 + (normalSlabIncome - 1000000) * 0.15;
		} else if (normalSlabIncome <= 1500000) {
			rawNormalTax = 80000 + (normalSlabIncome - 1200000) * 0.2;
		} else {
			rawNormalTax = 140000 + (normalSlabIncome - 1500000) * 0.3;
		}
		rawNormalTax = Math.round(rawNormalTax);
		if (taxpayerCategory === "INDIVIDUAL" && normalSlabIncome <= 700000) {
			rebate87A = rawNormalTax;
		}
		regimeNote =
			"New Regime u/s 115BAC (₹75,000 standard deduction; 87A rebate up to ₹7L normal income; special CG rates excluded from 87A).";
	} else {
		if (normalSlabIncome <= 250000) {
			rawNormalTax = 0;
		} else if (normalSlabIncome <= 500000) {
			rawNormalTax = (normalSlabIncome - 250000) * 0.05;
		} else if (normalSlabIncome <= 1000000) {
			rawNormalTax = 12500 + (normalSlabIncome - 500000) * 0.2;
		} else {
			rawNormalTax = 112500 + (normalSlabIncome - 1000000) * 0.3;
		}
		rawNormalTax = Math.round(rawNormalTax);
		if (taxpayerCategory === "INDIVIDUAL" && totalTaxableIncome <= 500000) {
			rebate87A = rawNormalTax;
		}
		regimeNote =
			"Old Regime (₹50,000 standard deduction + Chapter VI-A deductions; 87A rebate up to ₹5L total taxable income).";
	}

	const normalSlabTax = Math.max(0, rawNormalTax - rebate87A);
	const stcg111ATax = Math.round(f.capitalGainsStcg111A * 0.2);
	const ltcg112ATax = Math.round(ltcg112ATaxable * 0.125);
	const taxBeforeCess = normalSlabTax + stcg111ATax + ltcg112ATax;
	const cess = Math.round(taxBeforeCess * 0.04);
	const totalTaxLiability = taxBeforeCess + cess;

	const totalTaxesPaid =
		f.tdsPaid + f.tcsPaid + f.advanceTaxPaid + f.selfAssessmentTaxPaid;
	const netPayableOrRefund = totalTaxLiability - totalTaxesPaid;

	return {
		grossTotalIncome,
		standardDeduction,
		chapterVIADeductions,
		totalDeductions,
		normalSlabIncome,
		stcg111A: f.capitalGainsStcg111A,
		ltcg112A: f.capitalGainsLtcg112A,
		ltcg112ATaxable,
		totalTaxableIncome,
		normalSlabTax,
		rebate87A,
		stcg111ATax,
		ltcg112ATax,
		cess,
		totalTaxLiability,
		totalTaxesPaid,
		netPayableOrRefund,
		taxRegime,
		regimeNote,
	};
}

/**
 * Computes Original vs Revised tax delta and generates a field-by-field mapping table.
 */
export function computeOriginalVsRevisedDelta(input: {
	originalFigures: Partial<ItrFigures>;
	revisedFigures: Partial<ItrFigures>;
	taxRegime: "new" | "old";
	taxpayerCategory?: "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL";
	challans280?: Challan280Entry[];
}): RevisedItrDeltaReport {
	const taxpayerCategory = input.taxpayerCategory || "INDIVIDUAL";
	const orig = sanitizeFigures(input.originalFigures);
	const revBase = sanitizeFigures(input.revisedFigures);
	const challans = input.challans280 || [];
	const newChallans280Total = challans.reduce(
		(sum, c) => sum + sanitizeNumber(c.amount),
		0,
	);

	const rev: ItrFigures = {
		...revBase,
		selfAssessmentTaxPaid: revBase.selfAssessmentTaxPaid + newChallans280Total,
	};

	const originalSnapshot = computeTaxSnapshot(
		orig,
		input.taxRegime,
		taxpayerCategory,
	);
	const revisedSnapshot = computeTaxSnapshot(
		rev,
		input.taxRegime,
		taxpayerCategory,
	);

	const kdkFieldMapping: KdkFieldDiffRow[] = KDK_FIELD_META.map((meta) => {
		const originalValue = orig[meta.key];
		const revisedValue = rev[meta.key];
		const delta = revisedValue - originalValue;
		return {
			kdkScreen: meta.kdkScreen,
			itdSchedule: meta.itdSchedule,
			fieldKey: meta.key,
			fieldLabel: meta.label,
			originalValue,
			revisedValue,
			delta,
			changed: delta !== 0,
		};
	});

	const changedFieldsCount = kdkFieldMapping.filter((r) => r.changed).length;
	const taxLiabilityDelta =
		revisedSnapshot.totalTaxLiability - originalSnapshot.totalTaxLiability;
	const taxesPaidDelta =
		revisedSnapshot.totalTaxesPaid - originalSnapshot.totalTaxesPaid;
	const additionalTaxPayable = Math.max(0, revisedSnapshot.netPayableOrRefund);

	const origRefund = Math.max(0, -originalSnapshot.netPayableOrRefund);
	const revRefund = Math.max(0, -revisedSnapshot.netPayableOrRefund);
	const additionalRefundChange = revRefund - origRefund;

	return {
		originalSnapshot,
		revisedSnapshot,
		taxLiabilityDelta,
		taxesPaidDelta,
		additionalTaxPayable,
		additionalRefundChange,
		newChallans280Total,
		changedFieldsCount,
		kdkFieldMapping,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: {
			taxRegime: input.taxRegime,
			taxpayerCategory,
			challans280Count: challans.length,
		},
		formula_applied:
			"TotalTax = (SlabTax - 87A + STCG_111A*20% + max(0, LTCG_112A-125000)*12.5%) * 1.04; NetPayableOrRefund = TotalTax - (TDS + TCS + AdvTax + SATax + NewChallan280)",
		intermediate_steps: [
			`Original Liability: ₹${originalSnapshot.totalTaxLiability.toLocaleString("en-IN")} | Paid: ₹${originalSnapshot.totalTaxesPaid.toLocaleString("en-IN")}`,
			`Revised Liability: ₹${revisedSnapshot.totalTaxLiability.toLocaleString("en-IN")} | Paid (incl. new Challan 280): ₹${revisedSnapshot.totalTaxesPaid.toLocaleString("en-IN")}`,
			`Liability Delta: ₹${taxLiabilityDelta.toLocaleString("en-IN")} | Changed Fields: ${changedFieldsCount}`,
		],
	};
}

/**
 * Parses an original filed ITR JSON (from incometax.gov.in or offline utility export) and extracts
 * FilingStatus metadata plus baseline income/deduction/tax figures for revision.
 */
export function parseOriginalItrJson(rawJson: string | Record<string, unknown>) {
	const data =
		typeof rawJson === "string"
			? (JSON.parse(rawJson) as Record<string, unknown>)
			: (rawJson as Record<string, unknown>);

	const itrEnvelope = (data.ITR as Record<string, unknown>) || data;
	const root =
		(itrEnvelope.ITR1 as Record<string, unknown>) ||
		(itrEnvelope.ITR2 as Record<string, unknown>) ||
		(itrEnvelope.ITR3 as Record<string, unknown>) ||
		(itrEnvelope.ITR4 as Record<string, unknown>) ||
		(itrEnvelope.ITR5 as Record<string, unknown>) ||
		(itrEnvelope.ITR6 as Record<string, unknown>) ||
		(itrEnvelope.ITR7 as Record<string, unknown>) ||
		itrEnvelope;

	const parsed = caItdParserService.parseJson(root);

	const filingStatus =
		(root.FilingStatus as Record<string, unknown>) ||
		((root.PartA_GEN as Record<string, unknown>)?.FilingStatus as Record<
			string,
			unknown
		>) ||
		{};

	const scheduleHP = (root.ScheduleHP as Record<string, unknown>) || {};
	const scheduleBP = (root.ScheduleBP as Record<string, unknown>) || {};
	const scheduleTCS = (root.ScheduleTCS as Record<string, unknown>) || {};

	const originalAckNumber = String(
		filingStatus.ReceiptNo || filingStatus.AcknowledgementNumber || "",
	).trim();
	const originalFilingDate = String(
		filingStatus.OrigRetFiledDate || filingStatus.FilingDate || "",
	).trim();
	const optOut = String(filingStatus.OptOutNewTaxRegime || "N").toUpperCase();
	const taxRegime: "new" | "old" = optOut === "Y" ? "old" : "new";

	const fullName = [
		parsed.personalInfo.firstName,
		parsed.personalInfo.surNameOrOrgName,
	]
		.filter(Boolean)
		.join(" ")
		.trim();

	const figures: ItrFigures = {
		salaryIncome: sanitizeNumber(parsed.salaryIncome.grossSalary),
		housePropertyIncome: Number.isFinite(
			Number(scheduleHP.TotalIncomeChargeableUnHP ?? 0),
		)
			? Math.round(Number(scheduleHP.TotalIncomeChargeableUnHP ?? 0))
			: 0,
		businessIncome: Number.isFinite(
			Number(scheduleBP.TotalIncomeBP ?? scheduleBP.ProfitBeforeTax ?? 0),
		)
			? Math.round(
					Number(scheduleBP.TotalIncomeBP ?? scheduleBP.ProfitBeforeTax ?? 0),
				)
			: 0,
		capitalGainsStcg111A: sanitizeNumber(parsed.capitalGains.stcg111a),
		capitalGainsLtcg112A: sanitizeNumber(parsed.capitalGains.ltcg112a),
		dividendIncome: sanitizeNumber(parsed.otherIncome.dividendIncome),
		interestIncome: sanitizeNumber(
			parsed.otherIncome.savingsInterest + parsed.otherIncome.fdInterest,
		),
		otherIncome: sanitizeNumber(parsed.otherIncome.otherSources),
		section80C: sanitizeNumber(parsed.deductions.section80c),
		section80D: sanitizeNumber(parsed.deductions.section80d),
		section80G: sanitizeNumber(parsed.deductions.section80g),
		otherDeductions: Math.max(
			0,
			sanitizeNumber(parsed.deductions.totalChapterVIA) -
				sanitizeNumber(parsed.deductions.section80c) -
				sanitizeNumber(parsed.deductions.section80d) -
				sanitizeNumber(parsed.deductions.section80g),
		),
		tdsPaid: sanitizeNumber(
			parsed.taxesPaid.tdsSalary + parsed.taxesPaid.tdsOther,
		),
		tcsPaid: sanitizeNumber(scheduleTCS.TotalSchTCS ?? parsed.taxesPaid.tcs),
		advanceTaxPaid: sanitizeNumber(parsed.taxesPaid.advanceTax),
		selfAssessmentTaxPaid: sanitizeNumber(parsed.taxesPaid.selfAssessmentTax),
	};

	const classification = classifyPanEntity(parsed.pan);

	return {
		parsed,
		classification,
		extractedOriginal: {
			pan: parsed.pan,
			maskedPan: maskPan(parsed.pan),
			assesseeName: fullName,
			assessmentYear: parsed.assessmentYear || "2026-27",
			formType: parsed.formType || classification.defaultItrForm || "ITR-2",
			originalAckNumber,
			originalFilingDate,
			taxRegime,
			figures,
		},
	};
}

/**
 * Generates an ITD/KDK-compatible Revised ITR JSON (Section 139(5), ReturnFileSec = 17).
 * Supports Surgical Patch Mode when `originalRawJson` is provided (preserves untouched nodes
 * like BankAccountDtls, Verification, ScheduleAL, ScheduleFA) and Clean Schema Mode otherwise.
 */
export function buildRevisedItrJson(input: BuildRevisedItrJsonInput) {
	const classification = classifyPanEntity(input.pan);
	const normalizedPan = classification.normalizedPan;
	const taxpayerCategory: "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL" =
		classification.taxpayerCategory || "NON_INDIVIDUAL";

	const resolvedFormType =
		input.itrFormType ||
		classification.defaultItrForm ||
		(taxpayerCategory === "HUF" ? "ITR-2" : "ITR-1");
	const formRootKey = mapFormToItdRootKey(resolvedFormType);

	const eligibility = checkRevisedItrEligibility(
		input.assessmentYear,
		input.originalFilingDate,
		input.originalAckNumber,
		input.referenceDate,
	);

	const challans280 = (input.challans280 || []).filter(
		(c) => sanitizeNumber(c.amount) > 0,
	);

	const deltaReport = computeOriginalVsRevisedDelta({
		originalFigures: input.originalFigures,
		revisedFigures: input.revisedFigures,
		taxRegime: input.taxRegime,
		taxpayerCategory,
		challans280,
	});

	const revBase = sanitizeFigures(input.revisedFigures);
	const revSnap = deltaReport.revisedSnapshot;
	const origSnap = deltaReport.originalSnapshot;
	const mode: "SURGICAL_PATCH" | "CLEAN_SCHEMA" = input.originalRawJson
		? "SURGICAL_PATCH"
		: "CLEAN_SCHEMA";

	let revisedItrJson: Record<string, unknown>;

	if (input.originalRawJson) {
		const parsedOriginal =
			typeof input.originalRawJson === "string"
				? (JSON.parse(input.originalRawJson) as Record<string, unknown>)
				: (JSON.parse(JSON.stringify(input.originalRawJson)) as Record<
						string,
						unknown
					>);

		const itrWrapper =
			(parsedOriginal.ITR as Record<string, unknown>) || parsedOriginal;
		const detectedKey =
			["ITR1", "ITR2", "ITR3", "ITR4", "ITR5", "ITR6", "ITR7"].find(
				(k) => itrWrapper[k] && typeof itrWrapper[k] === "object",
			) || null;
		const targetRoot = (
			detectedKey ? itrWrapper[detectedKey] : itrWrapper
		) as Record<string, unknown>;

		// Patch FilingStatus strictly for Section 139(5)
		const existingFilingStatus =
			(targetRoot.FilingStatus as Record<string, unknown>) || {};
		targetRoot.FilingStatus = {
			...existingFilingStatus,
			ReturnFileSec: 17,
			ReceiptNo: input.originalAckNumber.trim(),
			OrigRetFiledDate: input.originalFilingDate.trim(),
			OptOutNewTaxRegime: input.taxRegime === "old" ? "Y" : "N",
		};

		// Patch ScheduleS
		const existingS = (targetRoot.ScheduleS as Record<string, unknown>) || {};
		targetRoot.ScheduleS = {
			...existingS,
			GrossSalary: revBase.salaryIncome,
			StandardDeduction: revSnap.standardDeduction,
			NetSalary: Math.max(0, revBase.salaryIncome - revSnap.standardDeduction),
		};

		// Patch ScheduleHP
		const existingHP = (targetRoot.ScheduleHP as Record<string, unknown>) || {};
		targetRoot.ScheduleHP = {
			...existingHP,
			TotalIncomeChargeableUnHP: revBase.housePropertyIncome,
		};

		// Patch ScheduleBP (if business income > 0 or already present)
		if (revBase.businessIncome !== 0 || targetRoot.ScheduleBP) {
			const existingBP =
				(targetRoot.ScheduleBP as Record<string, unknown>) || {};
			targetRoot.ScheduleBP = {
				...existingBP,
				TotalIncomeBP: revBase.businessIncome,
			};
		}

		// Patch ScheduleCG
		const existingCG = (targetRoot.ScheduleCG as Record<string, unknown>) || {};
		targetRoot.ScheduleCG = {
			...existingCG,
			STCG: {
				...((existingCG.STCG as Record<string, unknown>) || {}),
				Sec111A: revBase.capitalGainsStcg111A,
			},
			LTCG: {
				...((existingCG.LTCG as Record<string, unknown>) || {}),
				Sec112A: revBase.capitalGainsLtcg112A,
			},
		};

		// Patch ScheduleOS
		const existingOS = (targetRoot.ScheduleOS as Record<string, unknown>) || {};
		targetRoot.ScheduleOS = {
			...existingOS,
			DividendGross: revBase.dividendIncome,
			InterestSavingsBank: revBase.interestIncome,
			OthersGross: revBase.otherIncome,
		};

		// Patch ScheduleVIA
		const existingVIA =
			(targetRoot.ScheduleVIA as Record<string, unknown>) || {};
		targetRoot.ScheduleVIA = {
			...existingVIA,
			Section80C: revBase.section80C,
			Section80D: revBase.section80D,
			Section80G: revBase.section80G,
			OtherDeductions: revBase.otherDeductions,
			TotalDeductions: revSnap.chapterVIADeductions,
		};

		// Patch ScheduleTDS1 & ScheduleTCS
		const existingTDS =
			(targetRoot.ScheduleTDS1 as Record<string, unknown>) || {};
		targetRoot.ScheduleTDS1 = {
			...existingTDS,
			TotalTdsSal: revBase.tdsPaid,
		};
		if (revBase.tcsPaid > 0 || targetRoot.ScheduleTCS) {
			const existingTCS =
				(targetRoot.ScheduleTCS as Record<string, unknown>) || {};
			targetRoot.ScheduleTCS = {
				...existingTCS,
				TotalSchTCS: revBase.tcsPaid,
			};
		}

		// Patch ScheduleIT & append new Challan 280 entries
		const existingIT = (targetRoot.ScheduleIT as Record<string, unknown>) || {};
		const existingPayments = Array.isArray(existingIT.TaxPayment)
			? [...existingIT.TaxPayment]
			: [];
		for (const c of challans280) {
			existingPayments.push({
				BSRCode: c.bsrCode.trim(),
				DateDep: c.depositDate.trim(),
				SrlNoOfChaln: c.serialNumber.trim(),
				Amt: sanitizeNumber(c.amount),
			});
		}
		targetRoot.ScheduleIT = {
			...existingIT,
			TotalAdvanceTax: revBase.advanceTaxPaid,
			TotalSelfAssessmentTax:
				revBase.selfAssessmentTaxPaid + deltaReport.newChallans280Total,
			TaxPayment: existingPayments,
		};

		// Patch PartB_TI & PartB_TTI
		targetRoot.PartB_TI = {
			...((targetRoot.PartB_TI as Record<string, unknown>) || {}),
			GrossTotalIncome: revSnap.grossTotalIncome,
			DeductionsUnderScheduleVIA: revSnap.chapterVIADeductions,
			TotalIncome: revSnap.totalTaxableIncome,
		};
		targetRoot.PartB_TTI = {
			...((targetRoot.PartB_TTI as Record<string, unknown>) || {}),
			ComputationOfTaxLiability: {
				GrossTaxLiability: revSnap.totalTaxLiability - revSnap.cess,
				EducationCess: revSnap.cess,
				NetTaxLiability: revSnap.totalTaxLiability,
			},
			TaxPaid: {
				TaxesPaid: {
					AdvanceTax: revBase.advanceTaxPaid,
					TDS: revBase.tdsPaid,
					TCS: revBase.tcsPaid,
					SelfAssessmentTax:
						revBase.selfAssessmentTaxPaid + deltaReport.newChallans280Total,
					TotalTaxesPaid: revSnap.totalTaxesPaid,
				},
				BalTaxPayable: Math.max(0, revSnap.netPayableOrRefund),
			},
			Refund: {
				RefundDue: Math.max(0, -revSnap.netPayableOrRefund),
			},
		};

		revisedItrJson = parsedOriginal;
	} else {
		const { firstName, lastName } = splitName(input.assesseeName);
		const nowDate = (input.referenceDate || new Date())
			.toISOString()
			.split("T")[0];

		revisedItrJson = {
			ITR: {
				[formRootKey]: {
					CreationInfo: {
						SWVersionNo: "FINTEKPRO-REV-1.0",
						SWCreatedBy: "FintekPro CA Portal",
						JSONCreatedBy: "FintekPro CA Portal",
						JSONCreationDate: nowDate,
						IntermediaryCity: "Bengaluru",
						Digest: "-",
					},
					AssessmentYear: input.assessmentYear,
					FormName: resolvedFormType,
					PersonalInfo: {
						PAN: normalizedPan,
						AssesseeName: {
							FirstName: firstName,
							SurNameOrOrgName: lastName,
						},
						Status:
							taxpayerCategory === "HUF"
								? "H"
								: taxpayerCategory === "INDIVIDUAL"
									? "I"
									: classification.entityCode || "C",
					},
					FilingStatus: {
						ReturnFileSec: 17,
						ReceiptNo: input.originalAckNumber.trim(),
						OrigRetFiledDate: input.originalFilingDate.trim(),
						OptOutNewTaxRegime: input.taxRegime === "old" ? "Y" : "N",
						RevisionReason: input.reasonForRevision || "Revised u/s 139(5)",
					},
					ScheduleS: {
						GrossSalary: revBase.salaryIncome,
						StandardDeduction: revSnap.standardDeduction,
						NetSalary: Math.max(
							0,
							revBase.salaryIncome - revSnap.standardDeduction,
						),
					},
					ScheduleHP: {
						TotalIncomeChargeableUnHP: revBase.housePropertyIncome,
					},
					ScheduleBP: {
						TotalIncomeBP: revBase.businessIncome,
					},
					ScheduleCG: {
						STCG: { Sec111A: revBase.capitalGainsStcg111A },
						LTCG: { Sec112A: revBase.capitalGainsLtcg112A },
					},
					ScheduleOS: {
						DividendGross: revBase.dividendIncome,
						InterestSavingsBank: revBase.interestIncome,
						OthersGross: revBase.otherIncome,
					},
					ScheduleVIA: {
						Section80C: revBase.section80C,
						Section80D: revBase.section80D,
						Section80G: revBase.section80G,
						OtherDeductions: revBase.otherDeductions,
						TotalDeductions: revSnap.chapterVIADeductions,
					},
					ScheduleTDS1: {
						TotalTdsSal: revBase.tdsPaid,
					},
					ScheduleTCS: {
						TotalSchTCS: revBase.tcsPaid,
					},
					ScheduleIT: {
						TotalAdvanceTax: revBase.advanceTaxPaid,
						TotalSelfAssessmentTax:
							revBase.selfAssessmentTaxPaid + deltaReport.newChallans280Total,
						TaxPayment: challans280.map((c) => ({
							BSRCode: c.bsrCode.trim(),
							DateDep: c.depositDate.trim(),
							SrlNoOfChaln: c.serialNumber.trim(),
							Amt: sanitizeNumber(c.amount),
						})),
					},
					PartB_TI: {
						GrossTotalIncome: revSnap.grossTotalIncome,
						DeductionsUnderScheduleVIA: revSnap.chapterVIADeductions,
						TotalIncome: revSnap.totalTaxableIncome,
					},
					PartB_TTI: {
						ComputationOfTaxLiability: {
							GrossTaxLiability: revSnap.totalTaxLiability - revSnap.cess,
							EducationCess: revSnap.cess,
							NetTaxLiability: revSnap.totalTaxLiability,
						},
						TaxPaid: {
							TaxesPaid: {
								AdvanceTax: revBase.advanceTaxPaid,
								TDS: revBase.tdsPaid,
								TCS: revBase.tcsPaid,
								SelfAssessmentTax:
									revBase.selfAssessmentTaxPaid +
									deltaReport.newChallans280Total,
								TotalTaxesPaid: revSnap.totalTaxesPaid,
							},
							BalTaxPayable: Math.max(0, revSnap.netPayableOrRefund),
						},
						Refund: {
							RefundDue: Math.max(0, -revSnap.netPayableOrRefund),
						},
					},
					Verification: {
						Declaration: {
							AssesseeVerName: input.assesseeName || "Assessee",
							AssesseeVerPAN: normalizedPan,
						},
						Capacity: taxpayerCategory === "HUF" ? "K" : "S",
					},
				},
			},
		};
	}

	const suggestedFilename = `${formRootKey}_Revised_139_5_AY${input.assessmentYear}.json`;

	const origOutcome =
		origSnap.netPayableOrRefund > 0
			? `Tax Payable ₹${origSnap.netPayableOrRefund.toLocaleString("en-IN")}`
			: `Refund ₹${Math.abs(origSnap.netPayableOrRefund).toLocaleString("en-IN")}`;
	const revOutcome =
		revSnap.netPayableOrRefund > 0
			? `Tax Payable ₹${revSnap.netPayableOrRefund.toLocaleString("en-IN")}`
			: `Refund ₹${Math.abs(revSnap.netPayableOrRefund).toLocaleString("en-IN")}`;

	const clientApprovalSummary = [
		`Revised ITR Summary u/s 139(5) — AY ${input.assessmentYear} (${resolvedFormType})`,
		`Assessee: ${input.assesseeName} (${maskPan(normalizedPan)})`,
		`Original Ack No.: ${input.originalAckNumber} (Filed: ${input.originalFilingDate})`,
		`Reason for Revision: ${input.reasonForRevision || "Correction of income/deduction/TDS details"}`,
		``,
		`Original Return: Gross ₹${origSnap.grossTotalIncome.toLocaleString("en-IN")} | Total Tax ₹${origSnap.totalTaxLiability.toLocaleString("en-IN")} | ${origOutcome}`,
		`Revised Return:  Gross ₹${revSnap.grossTotalIncome.toLocaleString("en-IN")} | Total Tax ₹${revSnap.totalTaxLiability.toLocaleString("en-IN")} | ${revOutcome}`,
		`Additional Self-Assessment Tax (Challan 280): ₹${deltaReport.additionalTaxPayable.toLocaleString("en-IN")}`,
		``,
		`Disclaimer: Prepared as decision-support draft for CA review. Final submission via KDK Software / incometax.gov.in requires taxpayer approval and e-Verification.`,
	].join("\n");

	return {
		mode,
		formType: resolvedFormType,
		classification,
		eligibility,
		deltaReport,
		revisedItrJson,
		suggestedFilename,
		kdkFieldMapping: deltaReport.kdkFieldMapping,
		kdkImportSteps: KDK_IMPORT_CHECKLIST,
		clientApprovalSummary,
	};
}

/**
 * Service singleton for Revised ITR u/s 139(5) operations and case persistence.
 */
export class CARevisedItrService {
	parseOriginal(rawJson: string | Record<string, unknown>) {
		return parseOriginalItrJson(rawJson);
	}

	compute(input: {
		pan: string;
		assessmentYear: string;
		originalAckNumber: string;
		originalFilingDate: string;
		taxRegime: "new" | "old";
		originalFigures: Partial<ItrFigures>;
		revisedFigures: Partial<ItrFigures>;
		challans280?: Challan280Entry[];
	}) {
		const classification = classifyPanEntity(input.pan);
		const taxpayerCategory: "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL" =
			classification.taxpayerCategory || "NON_INDIVIDUAL";
		const eligibility = checkRevisedItrEligibility(
			input.assessmentYear,
			input.originalFilingDate,
			input.originalAckNumber,
		);
		const deltaReport = computeOriginalVsRevisedDelta({
			originalFigures: input.originalFigures,
			revisedFigures: input.revisedFigures,
			taxRegime: input.taxRegime,
			taxpayerCategory,
			challans280: input.challans280,
		});
		return {
			classification,
			eligibility,
			deltaReport,
		};
	}

	generateJson(input: BuildRevisedItrJsonInput) {
		const start = Date.now();
		const result = buildRevisedItrJson(input);
		logger.info("CA_REVISED_ITR_JSON_GENERATED", {
			event: "CA_REVISED_ITR_JSON_GENERATED",
			maskedPan: maskPan(input.pan),
			assessmentYear: input.assessmentYear,
			formType: result.formType,
			mode: result.mode,
			changedFieldsCount: result.deltaReport.changedFieldsCount,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return result;
	}

	/**
	 * Persists a Revised ITR u/s 139(5) draft or filed record back onto an existing `agent_itr_cases` row.
	 */
	async saveRevisedFilingToCase(
		caUserId: string,
		input: {
			caseId: string;
			originalAckNumber: string;
			originalFilingDate: string;
			revisedAckNumber?: string;
			reasonForRevision?: string;
			taxRegime: "new" | "old";
			revisedFigures: Partial<ItrFigures>;
			challans280?: Challan280Entry[];
		},
	) {
		const [existing] = await db
			.select()
			.from(agentItrCases)
			.where(eq(agentItrCases.id, input.caseId))
			.limit(1);

		if (!existing) {
			throw new Error("Case not found");
		}

		const f = sanitizeFigures(input.revisedFigures);
		const challanSum = (input.challans280 || []).reduce(
			(s, c) => s + sanitizeNumber(c.amount),
			0,
		);
		const snapshot = computeTaxSnapshot(
			{ ...f, selfAssessmentTaxPaid: f.selfAssessmentTaxPaid + challanSum },
			input.taxRegime,
			"INDIVIDUAL",
		);

		const notes =
			((existing.internalNotes as Array<{
				note: string;
				by: string;
				at: string;
			}>) || []);
		const isFiled = Boolean(
			input.revisedAckNumber && ACK_NUMBER_REGEX.test(input.revisedAckNumber.trim()),
		);
		notes.push({
			note: `Revised ITR u/s 139(5) ${isFiled ? "FILED" : "DRAFT"} | Orig Ack: ${input.originalAckNumber} (${input.originalFilingDate}) | Reason: ${input.reasonForRevision || "Revision"} | Challans 280: ${(input.challans280 || []).length}${isFiled ? ` | Revised Ack: ${input.revisedAckNumber}` : ""}`,
			by: caUserId,
			at: new Date().toISOString(),
		});

		const [updated] = await db
			.update(agentItrCases)
			.set({
				filingType: "revised",
				salaryIncome: String(f.salaryIncome),
				interestIncome: String(f.interestIncome),
				dividendIncome: String(f.dividendIncome),
				capitalGainsStcg: String(f.capitalGainsStcg111A),
				capitalGainsLtcg: String(f.capitalGainsLtcg112A),
				businessIncome: String(f.businessIncome),
				otherIncome: String(f.otherIncome + f.housePropertyIncome),
				totalGrossIncome: String(snapshot.grossTotalIncome),
				section80c: String(f.section80C),
				section80d: String(f.section80D),
				otherDeductions: String(f.section80G + f.otherDeductions),
				totalDeductions: String(snapshot.chapterVIADeductions),
				taxRegime: input.taxRegime,
				taxableIncome: String(snapshot.totalTaxableIncome),
				taxPayable: String(snapshot.totalTaxLiability),
				tdsPaid: String(f.tdsPaid),
				advanceTaxPaid: String(f.advanceTaxPaid),
				selfAssessmentTax: String(f.selfAssessmentTaxPaid + challanSum),
				refundOrDue: String(snapshot.netPayableOrRefund),
				status: isFiled ? "filed" : "draft_ready",
				subStatus: isFiled ? "revised_139_5_filed" : "revised_139_5_draft",
				itrAcknowledgementNo: isFiled
					? input.revisedAckNumber!.trim()
					: existing.itrAcknowledgementNo,
				itrFiledDate: isFiled ? new Date() : existing.itrFiledDate,
				internalNotes: notes,
				updatedAt: new Date(),
			})
			.where(eq(agentItrCases.id, input.caseId))
			.returning();

		logger.info("CA_REVISED_ITR_SAVED_TO_CASE", {
			event: "CA_REVISED_ITR_SAVED_TO_CASE",
			user_id: caUserId,
			caseId: input.caseId,
			isFiled,
			status: "success",
		});

		return updated;
	}
}

export const caRevisedItrService = new CARevisedItrService();
export { EMPTY_FIGURES };
