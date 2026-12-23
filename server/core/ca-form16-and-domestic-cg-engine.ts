/**
 * CA Portal Pure Tax Engine:
 * 1. Form 16 Part A & Part B deterministic parser
 * 2. Domestic Capital Gains CSV parser & 5-period ITD Schedule CG Table F matrix
 * 3. Side-by-side Old vs New Tax Regime (s.115BAC(1A)) comparator (AY 2026-27 / AY 2027-28)
 *
 * Strictly pure — zero DB, network, or randomness. Every output carries
 * `engine_version`, `calculation_timestamp`, and `explainability`.
 */

import type {
	DomesticCgTransactionInput,
	RegimeComparisonInput,
} from "@shared/ca-wave6-validation";

export const CA_FORM16_DOMESTIC_CG_ENGINE_VERSION =
	"CA_FORM16_DOMESTIC_CG_V1.0";
export const CA_REGIME_COMP_MODEL_VERSION = "CA_REGIME_COMP_V1.0";

export type ScheduleCgPeriodKey =
	| "P1_UPTO_JUN15"
	| "P2_JUN16_TO_SEP15"
	| "P3_SEP16_TO_DEC15"
	| "P4_DEC16_TO_MAR15"
	| "P5_MAR16_TO_MAR31";

export interface ExplainabilityLayer {
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

export interface ParsedForm16Result {
	engine_version: string;
	calculation_timestamp: string;
	assessmentYear: string;
	employerName: string | null;
	employerTan: string | null;
	employeeMaskedPan: string | null;
	grossSalarySec17_1: number;
	perquisitesSec17_2: number;
	profitsInLieuSec17_3: number;
	grossSalaryTotal: number;
	exemptAllowancesSec10: number;
	standardDeductionSec16ia: number;
	professionalTaxSec16iii: number;
	sec80C: number;
	sec80CCD1B: number;
	sec80CCD2EmployerNps: number;
	sec80D: number;
	sec80TTAOrTTB: number;
	sec80GAndOtherVia: number;
	tdsDeductedSec192: number;
	warnings: string[];
	explainability: ExplainabilityLayer;
}

export interface ClassifiedCgLine extends DomesticCgTransactionInput {
	holdingDays: number;
	category: "STCG_111A" | "STCG_OTHER_SLAB" | "LTCG_112A" | "LTCG_OTHER_12_5";
	effectiveCost: number;
	grandfathered: boolean;
	gainInr: number;
	periodKey: ScheduleCgPeriodKey;
}

export interface ScheduleCgPeriodBucket {
	periodKey: ScheduleCgPeriodKey;
	label: string;
	startDate: string;
	endDate: string;
	stcg111a: number;
	stcgOtherSlab: number;
	ltcg112aGross: number;
	ltcgOther12_5: number;
	txCount: number;
}

export interface DomesticCgMatrixResult {
	engine_version: string;
	calculation_timestamp: string;
	financialYear: string;
	assessmentYear: string;
	transactions: ClassifiedCgLine[];
	periods: ScheduleCgPeriodBucket[];
	totals: {
		stcg111a: number;
		stcgOtherSlab: number;
		ltcg112aGross: number;
		ltcg112aExemptionApplied: number;
		ltcg112aTaxable: number;
		ltcgOther12_5: number;
		estimatedSpecialRateTaxExclCess: number;
		grandfatheredTxCount: number;
	};
	warnings: string[];
	explainability: ExplainabilityLayer;
}

export interface RegimeComputationBreakdown {
	regime: "OLD_REGIME" | "NEW_REGIME_115BAC";
	grossSalary: number;
	exemptAllowancesSec10: number;
	standardDeduction: number;
	professionalTaxSec16: number;
	netSalary: number;
	housePropertyNet: number;
	businessAndOtherIncome: number;
	stcgOtherSlab: number;
	normalIncomeGross: number;
	chapterViaDeductions: number;
	normalTaxableIncome: number;
	stcg111aTaxable: number;
	ltcg112aGross: number;
	ltcg112aExemption: number;
	ltcg112aTaxable: number;
	ltcgOther12_5Taxable: number;
	totalTaxableIncome: number;
	slabTaxOnNormalIncome: number;
	rebate87A: number;
	marginalRelief87A: number;
	specialRateCgTax: number;
	taxBeforeSurcharge: number;
	surcharge: number;
	healthAndEducationCess: number;
	grossTaxLiability: number;
	totalCreditsApplied: number;
	netTaxPayableOrRefund: number;
}

export interface RegimeComparisonResult {
	engine_version: string;
	model_version: string;
	calculation_timestamp: string;
	timestamp: string;
	assessmentYear: string;
	oldRegime: RegimeComputationBreakdown;
	newRegime: RegimeComputationBreakdown;
	recommendedRegime: "NEW_REGIME" | "OLD_REGIME" | "NEUTRAL";
	taxSavingsInr: number;
	form10IeaRequired: boolean;
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	risk_profile: "tax_compliance";
	investment_horizon: "annual_assessment_year";
	user_segment: string;
	disclaimers: string[];
	explainability: ExplainabilityLayer;
}

const LTCG_112A_EXEMPTION_LIMIT = 125_000;
const STCG_111A_RATE = 0.2;
const LTCG_SPECIAL_RATE = 0.125;

/**
 * Masks any 10-character Indian PAN to `ABXXXXX12Z` (first 2 + 5 X + last 3).
 *
 * Purpose: Guarantees zero raw PAN exposure in logs, UI responses, or parser outputs.
 * Inputs: Raw candidate PAN string.
 * Outputs: Masked PAN string, or `"XXXXXXX"` if invalid length.
 * Edge cases: Trims whitespace and uppercases before masking.
 */
export function maskDetectedPan(raw: string): string {
	const clean = raw.trim().toUpperCase();
	if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(clean)) return "XXXXXXX";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(7)}`;
}

function parseIndianNumber(raw: string | undefined): number {
	if (!raw) return 0;
	const cleaned = raw.replace(/[₹,\s]/g, "").replace(/\(([^)]+)\)/, "-$1");
	const n = Number.parseFloat(cleaned);
	return Number.isFinite(n) ? n : 0;
}

function extractAmountAfter(
	text: string,
	patterns: RegExp[],
): number | null {
	for (const re of patterns) {
		const m = text.match(re);
		if (m?.[1]) {
			const val = parseIndianNumber(m[1]);
			if (Number.isFinite(val)) return Math.round(val);
		}
	}
	return null;
}

/**
 * Deterministically parses TRACES Form 16 Part A & Part B extracted text.
 *
 * Purpose: Pre-populates salary, s.10 exemptions, s.16 deductions, Chapter VI-A,
 * and s.192 TDS credit inside the CA computation workbench.
 * Inputs: Raw extracted Form 16 text and default assessment year.
 * Outputs: `ParsedForm16Result` with masked PAN, warnings, and explainability.
 * Edge cases: Missing fields default to `0` and emit structured warnings.
 */
export function parseForm16Statement(
	rawText: string,
	defaultAy = "2026-27",
): ParsedForm16Result {
	const warnings: string[] = [];
	const steps: string[] = [];
	const normalized = rawText.replace(/\r/g, "\n");

	const tanMatch = normalized.match(/\b([A-Z]{4}[0-9]{5}[A-Z])\b/);
	const employerTan = tanMatch ? tanMatch[1] : null;
	if (!employerTan) {
		warnings.push("Employer TAN was not detected — verify manually.");
	}

	const panMatches = normalized.match(/\b([A-Z]{5}[0-9]{4}[A-Z])\b/g) || [];
	const candidatePan = panMatches.find((p) => p !== employerTan) || null;
	const employeeMaskedPan = candidatePan
		? maskDetectedPan(candidatePan)
		: null;

	const ayMatch = normalized.match(
		/Assessment\s*Year[:\s-]*(\d{4}\s*-\s*\d{2,4})/i,
	);
	let assessmentYear = defaultAy;
	if (ayMatch?.[1]) {
		const parts = ayMatch[1].replace(/\s+/g, "").split("-");
		if (parts.length === 2) {
			assessmentYear = `${parts[0]}-${parts[1].slice(-2)}`;
		}
	}

	const employerNameMatch = normalized.match(
		/(?:Name(?:\s+and\s+address)?\s+of\s+the\s+Employer|Employer\s+Name)[:\s-]*([^\n]{3,100})/i,
	);
	const employerName = employerNameMatch
		? employerNameMatch[1].trim().replace(/\s+/g, " ")
		: null;

	const grossSalarySec17_1 =
		extractAmountAfter(normalized, [
			/(?:17\s*\(\s*1\s*\)|Salary\s+as\s+per\s+provisions\s+contained\s+in\s+section\s+17\s*\(\s*1\s*\))[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/\(a\)\s*Salary[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const perquisitesSec17_2 =
		extractAmountAfter(normalized, [
			/17\s*\(\s*2\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Value\s+of\s+perquisites\s+(?:under\s+section\s+17\s*\(\s*2\s*\))?[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const profitsInLieuSec17_3 =
		extractAmountAfter(normalized, [
			/17\s*\(\s*3\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Profits\s+in\s+lieu\s+of\s+salary\s+(?:under\s+section\s+17\s*\(\s*3\s*\))?[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const reportedTotal = extractAmountAfter(normalized, [
		/Gross\s+Salary(?:\s+Total)?[^\n\d]{0,25}([\d,]+(?:\.\d{1,2})?)/i,
	]);
	const summedGross =
		grossSalarySec17_1 + perquisitesSec17_2 + profitsInLieuSec17_3;
	const grossSalaryTotal = summedGross > 0 ? summedGross : (reportedTotal ?? 0);
	if (grossSalaryTotal === 0) {
		warnings.push(
			"Gross salary could not be extracted — upload a text-selectable Form 16 PDF or enter manually.",
		);
	} else {
		steps.push(
			`Gross salary resolved as ₹${grossSalaryTotal.toLocaleString("en-IN")} (17(1): ${grossSalarySec17_1}, 17(2): ${perquisitesSec17_2}, 17(3): ${profitsInLieuSec17_3}).`,
		);
	}

	const hra10_13A =
		extractAmountAfter(normalized, [
			/10\s*\(\s*13A\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/House\s+rent\s+allowance[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const lta10_5 =
		extractAmountAfter(normalized, [
			/10\s*\(\s*5\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Leave\s+travel\s+(?:concession|allowance)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const totalSec10 = extractAmountAfter(normalized, [
		/Total\s+amount\s+of\s+exemption\s+claimed\s+under\s+section\s+10[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
	]);
	const exemptAllowancesSec10 =
		totalSec10 !== null && totalSec10 > 0 ? totalSec10 : hra10_13A + lta10_5;

	const standardDeductionSec16ia =
		extractAmountAfter(normalized, [
			/16\s*\(\s*ia\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Standard\s+deduction\s*(?:under\s+section\s+16\s*\(\s*ia\s*\))?[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const professionalTaxSec16iii =
		extractAmountAfter(normalized, [
			/16\s*\(\s*iii\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Tax\s+on\s+employment[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/Professional\s+Tax[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const sec80C =
		extractAmountAfter(normalized, [
			/(?:section\s*)?80C\b(?!\s*C|\s*D)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const sec80CCD1B =
		extractAmountAfter(normalized, [
			/80CCD\s*\(\s*1B\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const sec80CCD2EmployerNps =
		extractAmountAfter(normalized, [
			/80CCD\s*\(\s*2\s*\)[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const sec80D =
		extractAmountAfter(normalized, [
			/(?:section\s*)?80D\b[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const sec80TTAOrTTB =
		extractAmountAfter(normalized, [
			/80TT[AB]\b[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;
	const sec80GAndOtherVia =
		extractAmountAfter(normalized, [
			/(?:section\s*)?80G\b[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	const tdsDeductedSec192 =
		extractAmountAfter(normalized, [
			/tax\s+deducted\s+at\s+source\s+u\/s\s+192[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/(?:Total\s+)?(?:amount\s+of\s+)?tax\s+deducted(?:\s+at\s+source)?[^\n\d]{0,30}([\d,]+(?:\.\d{1,2})?)/i,
			/TDS\s+Deducted[^\n\d]{0,25}([\d,]+(?:\.\d{1,2})?)/i,
		]) ?? 0;

	steps.push(
		`Deductions extracted: s.10=₹${exemptAllowancesSec10}, s.16(ia)=₹${standardDeductionSec16ia}, s.16(iii)=₹${professionalTaxSec16iii}, 80C=₹${sec80C}, 80CCD(2)=₹${sec80CCD2EmployerNps}, 80D=₹${sec80D}.`,
		`TDS s.192 extracted: ₹${tdsDeductedSec192}.`,
	);

	return {
		engine_version: CA_FORM16_DOMESTIC_CG_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		assessmentYear,
		employerName,
		employerTan,
		employeeMaskedPan,
		grossSalarySec17_1,
		perquisitesSec17_2,
		profitsInLieuSec17_3,
		grossSalaryTotal,
		exemptAllowancesSec10,
		standardDeductionSec16ia,
		professionalTaxSec16iii,
		sec80C,
		sec80CCD1B,
		sec80CCD2EmployerNps,
		sec80D,
		sec80TTAOrTTB,
		sec80GAndOtherVia,
		tdsDeductedSec192,
		warnings,
		explainability: {
			inputs_used: {
				rawTextLength: rawText.length,
				defaultAy,
				employerTanDetected: Boolean(employerTan),
				employeePanMasked: employeeMaskedPan,
			},
			formula_applied:
				"TRACES Form 16 Part A/B deterministic regex extraction with PAN masking",
			intermediate_steps: steps,
		},
	};
}

function splitCsvLine(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	out.push(cur.trim());
	return out;
}

function normalizeDateIso(raw: string): string | null {
	const s = raw.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
	const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
	if (dmy) {
		const dd = dmy[1].padStart(2, "0");
		const mm = dmy[2].padStart(2, "0");
		return `${dmy[3]}-${mm}-${dd}`;
	}
	return null;
}

/**
 * Parses Indian broker Capital Gains CSV statements (Zerodha, Groww, Upstox, CAMS, KFintech).
 *
 * Purpose: Normalizes heterogeneous CSV exports into typed capital gain transactions.
 * Inputs: Raw CSV text.
 * Outputs: Parsed transactions and non-fatal row warnings.
 * Edge cases: Skips blank lines and records row-level warnings for invalid dates.
 */
export function parseDomesticBrokerCgCsv(csvText: string): {
	transactions: DomesticCgTransactionInput[];
	warnings: string[];
} {
	const lines = csvText
		.replace(/\r/g, "")
		.split("\n")
		.filter((l) => l.trim().length > 0);
	if (lines.length < 2) {
		return {
			transactions: [],
			warnings: ["CSV must contain a header row and at least one trade row."],
		};
	}

	const headers = splitCsvLine(lines[0]).map((h) =>
		h.toLowerCase().replace(/[^a-z0-9]/g, ""),
	);
	const colIdx = (aliases: string[]) =>
		headers.findIndex((h) => aliases.some((a) => h.includes(a)));

	const iSymbol = colIdx(["symbol", "scrip", "scheme", "security", "stock"]);
	const iIsin = colIdx(["isin"]);
	const iType = colIdx(["assettype", "category", "type"]);
	const iBuyDate = colIdx(["buydate", "entrydate", "purchasedate", "acqdate"]);
	const iSellDate = colIdx(["selldate", "exitdate", "redemptiondate", "disposal"]);
	const iQty = colIdx(["quantity", "qty", "units"]);
	const iBuyVal = colIdx(["buyvalue", "cost", "purchasevalue", "buyamt"]);
	const iSellVal = colIdx(["sellvalue", "proceeds", "salevalue", "sellamt"]);
	const iFmv = colIdx(["fmv", "grandfather"]);
	const iExp = colIdx(["expense", "charges", "brokerage", "stt"]);

	const transactions: DomesticCgTransactionInput[] = [];
	const warnings: string[] = [];

	for (let r = 1; r < lines.length; r++) {
		const cols = splitCsvLine(lines[r]);
		const buyDate = normalizeDateIso(cols[iBuyDate] || "");
		const sellDate = normalizeDateIso(cols[iSellDate] || "");
		const symbol = (cols[iSymbol] || "").trim();
		if (!symbol || !buyDate || !sellDate) {
			warnings.push(`Row ${r + 1}: skipped (missing symbol or invalid date).`);
			continue;
		}
		const quantity = parseIndianNumber(cols[iQty] || "1");
		const buyValue = parseIndianNumber(cols[iBuyVal] || "0");
		const sellValue = parseIndianNumber(cols[iSellVal] || "0");
		const fmvRaw = iFmv >= 0 ? parseIndianNumber(cols[iFmv]) : 0;
		const expenses = iExp >= 0 ? parseIndianNumber(cols[iExp]) : 0;
		const rawType = (iType >= 0 ? cols[iType] || "" : "").toUpperCase();

		let assetType: DomesticCgTransactionInput["assetType"] = "LISTED_EQUITY_STT";
		if (rawType.includes("DEBT") || rawType.includes("50AA")) {
			assetType = "DEBT_MF_POST_APR2023";
		} else if (rawType.includes("UNLISTED") || rawType.includes("FOREIGN")) {
			assetType = "UNLISTED_OR_FOREIGN";
		} else if (rawType.includes("REAL") || rawType.includes("GOLD") || rawType.includes("PROP")) {
			assetType = "REAL_ESTATE_GOLD";
		} else if (rawType.includes("MF") || rawType.includes("MUTUAL")) {
			assetType = "EQUITY_MF_STT";
		}

		transactions.push({
			symbol,
			isin: iIsin >= 0 && cols[iIsin] ? cols[iIsin].trim() : undefined,
			assetType,
			buyDate,
			sellDate,
			quantity: quantity > 0 ? quantity : 1,
			buyValue: Math.max(0, buyValue),
			sellValue: Math.max(0, sellValue),
			fmv31Jan2018: fmvRaw > 0 ? fmvRaw : undefined,
			expenses: Math.max(0, expenses),
		});
	}

	return { transactions, warnings };
}

function getFyPeriodBounds(financialYear: string): ScheduleCgPeriodBucket[] {
	const startYear = Number.parseInt(financialYear.split("-")[0], 10) || 2025;
	const endYear = startYear + 1;
	return [
		{
			periodKey: "P1_UPTO_JUN15",
			label: `Upto 15 Jun ${startYear}`,
			startDate: `${startYear}-04-01`,
			endDate: `${startYear}-06-15`,
			stcg111a: 0,
			stcgOtherSlab: 0,
			ltcg112aGross: 0,
			ltcgOther12_5: 0,
			txCount: 0,
		},
		{
			periodKey: "P2_JUN16_TO_SEP15",
			label: `16 Jun – 15 Sep ${startYear}`,
			startDate: `${startYear}-06-16`,
			endDate: `${startYear}-09-15`,
			stcg111a: 0,
			stcgOtherSlab: 0,
			ltcg112aGross: 0,
			ltcgOther12_5: 0,
			txCount: 0,
		},
		{
			periodKey: "P3_SEP16_TO_DEC15",
			label: `16 Sep – 15 Dec ${startYear}`,
			startDate: `${startYear}-09-16`,
			endDate: `${startYear}-12-15`,
			stcg111a: 0,
			stcgOtherSlab: 0,
			ltcg112aGross: 0,
			ltcgOther12_5: 0,
			txCount: 0,
		},
		{
			periodKey: "P4_DEC16_TO_MAR15",
			label: `16 Dec ${startYear} – 15 Mar ${endYear}`,
			startDate: `${startYear}-12-16`,
			endDate: `${endYear}-03-15`,
			stcg111a: 0,
			stcgOtherSlab: 0,
			ltcg112aGross: 0,
			ltcgOther12_5: 0,
			txCount: 0,
		},
		{
			periodKey: "P5_MAR16_TO_MAR31",
			label: `16 Mar – 31 Mar ${endYear}`,
			startDate: `${endYear}-03-16`,
			endDate: `${endYear}-03-31`,
			stcg111a: 0,
			stcgOtherSlab: 0,
			ltcg112aGross: 0,
			ltcgOther12_5: 0,
			txCount: 0,
		},
	];
}

function resolvePeriodKey(
	sellDate: string,
	periods: ScheduleCgPeriodBucket[],
): ScheduleCgPeriodKey {
	for (const p of periods) {
		if (sellDate >= p.startDate && sellDate <= p.endDate) return p.periodKey;
	}
	return sellDate < periods[0].startDate
		? "P1_UPTO_JUN15"
		: "P5_MAR16_TO_MAR31";
}

function daysBetweenIso(start: string, end: string): number {
	const d1 = new Date(`${start}T00:00:00Z`).getTime();
	const d2 = new Date(`${end}T00:00:00Z`).getTime();
	return Math.max(0, Math.round((d2 - d1) / 86_400_000));
}

/**
 * Computes domestic capital gains classification (ST/LT, s.112A grandfathering)
 * and aggregates into the 5 statutory CBDT Schedule CG Table F advance-tax windows.
 *
 * Purpose: Feeds exact quarter-wise CG splits into Advance Tax (s.234C), 3-Way Recon,
 * and Old vs New Regime comparison.
 * Inputs: Financial year and list of normalized transactions.
 * Outputs: `DomesticCgMatrixResult` with totals, 5 buckets, and explainability.
 * Edge cases: s.112A grandfathering caps FMV step-up at `sellValue` per s.55(2)(ac).
 */
export function computeDomesticCgScheduleMatrix(input: {
	financialYear: string;
	transactions: DomesticCgTransactionInput[];
}): DomesticCgMatrixResult {
	const startYear = Number.parseInt(input.financialYear.split("-")[0], 10) || 2025;
	const assessmentYear = `${startYear + 1}-${String(startYear + 2).slice(-2)}`;
	const periods = getFyPeriodBounds(input.financialYear);
	const periodMap = new Map(periods.map((p) => [p.periodKey, p]));
	const classified: ClassifiedCgLine[] = [];
	const warnings: string[] = [];

	let stcg111a = 0;
	let stcgOtherSlab = 0;
	let ltcg112aGross = 0;
	let ltcgOther12_5 = 0;
	let grandfatheredTxCount = 0;

	for (const tx of input.transactions) {
		const holdingDays = daysBetweenIso(tx.buyDate, tx.sellDate);
		let category: ClassifiedCgLine["category"];
		if (tx.assetType === "DEBT_MF_POST_APR2023") {
			category = "STCG_OTHER_SLAB";
		} else if (
			tx.assetType === "LISTED_EQUITY_STT" ||
			tx.assetType === "EQUITY_MF_STT"
		) {
			category = holdingDays > 365 ? "LTCG_112A" : "STCG_111A";
		} else {
			category = holdingDays > 730 ? "LTCG_OTHER_12_5" : "STCG_OTHER_SLAB";
		}

		// s.55(2)(ac) grandfathering for listed equity / equity MF acquired before 2018-02-01
		let effectiveCost = tx.buyValue;
		let grandfathered = false;
		if (
			category === "LTCG_112A" &&
			tx.buyDate < "2018-02-01" &&
			tx.fmv31Jan2018 !== undefined &&
			tx.fmv31Jan2018 > 0
		) {
			const lowerOfFmvOrSale = Math.min(tx.fmv31Jan2018, tx.sellValue);
			if (lowerOfFmvOrSale > tx.buyValue) {
				effectiveCost = lowerOfFmvOrSale;
				grandfathered = true;
				grandfatheredTxCount++;
			}
		}

		const gainInr = Math.round(tx.sellValue - effectiveCost - tx.expenses);
		const periodKey = resolvePeriodKey(tx.sellDate, periods);
		const bucket = periodMap.get(periodKey)!;
		bucket.txCount++;

		if (
			tx.sellDate < periods[0].startDate ||
			tx.sellDate > periods[periods.length - 1].endDate
		) {
			warnings.push(
				`${tx.symbol} (${tx.sellDate}) falls outside FY ${input.financialYear}; clamped to nearest Table F bucket.`,
			);
		}

		if (category === "STCG_111A") {
			stcg111a += gainInr;
			bucket.stcg111a += gainInr;
		} else if (category === "STCG_OTHER_SLAB") {
			stcgOtherSlab += gainInr;
			bucket.stcgOtherSlab += gainInr;
		} else if (category === "LTCG_112A") {
			ltcg112aGross += gainInr;
			bucket.ltcg112aGross += gainInr;
		} else {
			ltcgOther12_5 += gainInr;
			bucket.ltcgOther12_5 += gainInr;
		}

		classified.push({
			...tx,
			holdingDays,
			category,
			effectiveCost,
			grandfathered,
			gainInr,
			periodKey,
		});
	}

	const ltcg112aExemptionApplied =
		ltcg112aGross > 0 ? Math.min(ltcg112aGross, LTCG_112A_EXEMPTION_LIMIT) : 0;
	const ltcg112aTaxable = Math.max(0, ltcg112aGross - ltcg112aExemptionApplied);
	const estimatedSpecialRateTaxExclCess = Math.round(
		Math.max(0, stcg111a) * STCG_111A_RATE +
			ltcg112aTaxable * LTCG_SPECIAL_RATE +
			Math.max(0, ltcgOther12_5) * LTCG_SPECIAL_RATE,
	);

	return {
		engine_version: CA_FORM16_DOMESTIC_CG_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		financialYear: input.financialYear,
		assessmentYear,
		transactions: classified,
		periods,
		totals: {
			stcg111a,
			stcgOtherSlab,
			ltcg112aGross,
			ltcg112aExemptionApplied,
			ltcg112aTaxable,
			ltcgOther12_5,
			estimatedSpecialRateTaxExclCess,
			grandfatheredTxCount,
		},
		warnings,
		explainability: {
			inputs_used: {
				financialYear: input.financialYear,
				transactionCount: input.transactions.length,
			},
			formula_applied:
				"Gain = SellValue - max(BuyValue, min(FMV_31Jan2018, SellValue)) - Expenses; 111A@20%, 112A@12.5% above ₹1.25L, 112@12.5%",
			intermediate_steps: [
				`Classified ${classified.length} trades (${grandfatheredTxCount} grandfathered u/s 55(2)(ac)).`,
				`Totals: STCG 111A=₹${stcg111a}, STCG Other=₹${stcgOtherSlab}, LTCG 112A Gross=₹${ltcg112aGross} (Exemption=₹${ltcg112aExemptionApplied}), LTCG Other=₹${ltcgOther12_5}.`,
				`Special-rate tax estimate (excl. surcharge/cess): ₹${estimatedSpecialRateTaxExclCess}.`,
			],
		},
	};
}

function calcNewRegimeSlabs(taxableNormal: number): number {
	const income = Math.max(0, taxableNormal);
	let tax = 0;
	const slabs: Array<[number, number, number]> = [
		[0, 400_000, 0],
		[400_000, 800_000, 0.05],
		[800_000, 1_200_000, 0.1],
		[1_200_000, 1_600_000, 0.15],
		[1_600_000, 2_000_000, 0.2],
		[2_000_000, 2_400_000, 0.25],
		[2_400_000, Number.POSITIVE_INFINITY, 0.3],
	];
	for (const [low, high, rate] of slabs) {
		if (income > low) {
			tax += (Math.min(income, high) - low) * rate;
		}
	}
	return Math.round(tax);
}

function calcOldRegimeSlabs(
	taxableNormal: number,
	basicExemption: number,
): number {
	const income = Math.max(0, taxableNormal);
	let tax = 0;
	if (income > basicExemption) {
		tax += (Math.min(income, 500_000) - basicExemption) * 0.05;
	}
	if (income > 500_000) {
		tax += (Math.min(income, 1_000_000) - 500_000) * 0.2;
	}
	if (income > 1_000_000) {
		tax += (income - 1_000_000) * 0.3;
	}
	return Math.round(tax);
}

function calcSurcharge(
	totalIncome: number,
	normalTax: number,
	specialCgTax: number,
	isNewRegime: boolean,
): number {
	if (totalIncome <= 5_000_000) return 0;
	let normalRate = 0.1;
	if (totalIncome > 50_000_000) {
		normalRate = isNewRegime ? 0.25 : 0.37;
	} else if (totalIncome > 20_000_000) {
		normalRate = 0.25;
	} else if (totalIncome > 10_000_000) {
		normalRate = 0.15;
	}
	// Statutory 15% surcharge cap on 111A / 112A / 112 capital gains tax
	const cgRate = Math.min(normalRate, 0.15);
	return Math.round(normalTax * normalRate + specialCgTax * cgRate);
}

/**
 * Computes a deterministic side-by-side Old vs New Tax Regime (s.115BAC(1A))
 * comparison for AY 2026-27 / AY 2027-28 with FASP-AI v1.0 governance fields.
 *
 * Purpose: Decision support comparing Old vs New Regime net tax liability,
 * surcharge caps, s.87A rebate restrictions on special-rate CG, and Form 10-IEA alerts.
 * Inputs: `RegimeComparisonInput`.
 * Outputs: `RegimeComparisonResult` including explainability and mandatory disclaimers.
 * Edge cases: NRI and HUF do not receive s.87A rebate; s.87A never offsets 111A/112A special tax.
 */
export function compareOldVsNewTaxRegime(
	input: RegimeComparisonInput,
): RegimeComparisonResult {
	const isResidentIndividual =
		input.taxpayerCategory === "INDIVIDUAL" &&
		input.residentialStatus === "RESIDENT";

	const businessAndOther = Math.max(
		0,
		input.otherIncomeSavingsFd + input.businessOrProfessionIncome,
	);
	const stcg111aTaxable = Math.max(0, input.stcg111a);
	const stcgOtherSlab = Math.max(0, input.stcgOtherSlab);
	const ltcg112aGross = Math.max(0, input.ltcg112aGross);
	const ltcg112aExemption = Math.min(ltcg112aGross, LTCG_112A_EXEMPTION_LIMIT);
	const ltcg112aTaxable = Math.max(0, ltcg112aGross - ltcg112aExemption);
	const ltcgOther12_5Taxable = Math.max(0, input.ltcgOther12_5);

	const specialRateCgTax = Math.round(
		stcg111aTaxable * STCG_111A_RATE +
			ltcg112aTaxable * LTCG_SPECIAL_RATE +
			ltcgOther12_5Taxable * LTCG_SPECIAL_RATE,
	);
	const totalCredits = Math.round(
		input.tdsAndTcsTotal +
			input.advanceAndSelfAssessmentTax +
			input.foreignTaxCreditForm67,
	);

	// ─── NEW REGIME (s.115BAC(1A)) ───
	const newStdDed = Math.min(input.grossSalary, 75_000);
	const newNetSalary = Math.max(0, input.grossSalary - newStdDed);
	// Self-occupied house loan interest u/s 24(b) disallowed under New Regime; only positive rental income taxed
	const newHousePropNet = Math.max(0, input.rentalIncomeNet);
	const newNormalGross =
		newNetSalary + newHousePropNet + businessAndOther + stcgOtherSlab;
	const newChapterVia = Math.round(input.sec80CCD2EmployerNps);
	const newNormalTaxable = Math.max(0, newNormalGross - newChapterVia);
	const newTotalTaxable =
		newNormalTaxable +
		stcg111aTaxable +
		ltcg112aTaxable +
		ltcgOther12_5Taxable;

	const newSlabTax = calcNewRegimeSlabs(newNormalTaxable);
	let newRebate87A = 0;
	let newMarginalRelief87A = 0;
	if (isResidentIndividual) {
		if (newNormalTaxable <= 1_200_000) {
			newRebate87A = Math.min(newSlabTax, 60_000);
		} else if (newNormalTaxable > 1_200_000 && newSlabTax > newNormalTaxable - 1_200_000) {
			newMarginalRelief87A = Math.round(
				newSlabTax - (newNormalTaxable - 1_200_000),
			);
		}
	}
	const newNormalTaxPostRebate = Math.max(
		0,
		newSlabTax - newRebate87A - newMarginalRelief87A,
	);
	const newTaxBeforeSurcharge = newNormalTaxPostRebate + specialRateCgTax;
	const newSurcharge = calcSurcharge(
		newTotalTaxable,
		newNormalTaxPostRebate,
		specialRateCgTax,
		true,
	);
	const newCess = Math.round((newTaxBeforeSurcharge + newSurcharge) * 0.04);
	const newGrossTax = newTaxBeforeSurcharge + newSurcharge + newCess;

	const newRegime: RegimeComputationBreakdown = {
		regime: "NEW_REGIME_115BAC",
		grossSalary: input.grossSalary,
		exemptAllowancesSec10: 0,
		standardDeduction: newStdDed,
		professionalTaxSec16: 0,
		netSalary: newNetSalary,
		housePropertyNet: newHousePropNet,
		businessAndOtherIncome: businessAndOther,
		stcgOtherSlab,
		normalIncomeGross: newNormalGross,
		chapterViaDeductions: newChapterVia,
		normalTaxableIncome: newNormalTaxable,
		stcg111aTaxable,
		ltcg112aGross,
		ltcg112aExemption,
		ltcg112aTaxable,
		ltcgOther12_5Taxable,
		totalTaxableIncome: newTotalTaxable,
		slabTaxOnNormalIncome: newSlabTax,
		rebate87A: newRebate87A,
		marginalRelief87A: newMarginalRelief87A,
		specialRateCgTax,
		taxBeforeSurcharge: newTaxBeforeSurcharge,
		surcharge: newSurcharge,
		healthAndEducationCess: newCess,
		grossTaxLiability: newGrossTax,
		totalCreditsApplied: totalCredits,
		netTaxPayableOrRefund: newGrossTax - totalCredits,
	};

	// ─── OLD REGIME ───
	const oldSec10 = Math.min(input.grossSalary, input.exemptAllowancesSec10);
	const oldStdDed = Math.min(Math.max(0, input.grossSalary - oldSec10), 50_000);
	const oldProfTax = Math.min(input.professionalTaxSec16, 2_500);
	const oldNetSalary = Math.max(
		0,
		input.grossSalary - oldSec10 - oldStdDed - oldProfTax,
	);
	const selfOccLossCap = Math.min(input.homeLoanInterestSelfOccupied, 200_000);
	const oldHousePropNet = Math.max(
		-200_000,
		input.rentalIncomeNet - selfOccLossCap,
	);
	const oldNormalGross = Math.max(
		0,
		oldNetSalary + oldHousePropNet + businessAndOther + stcgOtherSlab,
	);
	const oldChapterVia = Math.round(
		Math.min(input.sec80C, 150_000) +
			Math.min(input.sec80CCD1B, 50_000) +
			input.sec80CCD2EmployerNps +
			input.sec80D +
			input.sec80TTAOrTTB +
			input.sec80GAndOtherVia,
	);
	const oldNormalTaxable = Math.max(0, oldNormalGross - oldChapterVia);
	const oldTotalTaxable =
		oldNormalTaxable +
		stcg111aTaxable +
		ltcg112aTaxable +
		ltcgOther12_5Taxable;

	const basicExemption =
		isResidentIndividual && input.ageCategory === "SUPER_SENIOR_80_PLUS"
			? 500_000
			: isResidentIndividual && input.ageCategory === "SENIOR_60_79"
				? 300_000
				: 250_000;
	const oldSlabTax = calcOldRegimeSlabs(oldNormalTaxable, basicExemption);
	const oldRebate87A =
		isResidentIndividual && oldTotalTaxable <= 500_000
			? Math.min(oldSlabTax, 12_500)
			: 0;
	const oldNormalTaxPostRebate = Math.max(0, oldSlabTax - oldRebate87A);
	const oldTaxBeforeSurcharge = oldNormalTaxPostRebate + specialRateCgTax;
	const oldSurcharge = calcSurcharge(
		oldTotalTaxable,
		oldNormalTaxPostRebate,
		specialRateCgTax,
		false,
	);
	const oldCess = Math.round((oldTaxBeforeSurcharge + oldSurcharge) * 0.04);
	const oldGrossTax = oldTaxBeforeSurcharge + oldSurcharge + oldCess;

	const oldRegime: RegimeComputationBreakdown = {
		regime: "OLD_REGIME",
		grossSalary: input.grossSalary,
		exemptAllowancesSec10: oldSec10,
		standardDeduction: oldStdDed,
		professionalTaxSec16: oldProfTax,
		netSalary: oldNetSalary,
		housePropertyNet: oldHousePropNet,
		businessAndOtherIncome: businessAndOther,
		stcgOtherSlab,
		normalIncomeGross: oldNormalGross,
		chapterViaDeductions: oldChapterVia,
		normalTaxableIncome: oldNormalTaxable,
		stcg111aTaxable,
		ltcg112aGross,
		ltcg112aExemption,
		ltcg112aTaxable,
		ltcgOther12_5Taxable,
		totalTaxableIncome: oldTotalTaxable,
		slabTaxOnNormalIncome: oldSlabTax,
		rebate87A: oldRebate87A,
		marginalRelief87A: 0,
		specialRateCgTax,
		taxBeforeSurcharge: oldTaxBeforeSurcharge,
		surcharge: oldSurcharge,
		healthAndEducationCess: oldCess,
		grossTaxLiability: oldGrossTax,
		totalCreditsApplied: totalCredits,
		netTaxPayableOrRefund: oldGrossTax - totalCredits,
	};

	const diff = oldGrossTax - newGrossTax;
	const recommendedRegime: RegimeComparisonResult["recommendedRegime"] =
		diff > 0 ? "NEW_REGIME" : diff < 0 ? "OLD_REGIME" : "NEUTRAL";
	const taxSavingsInr = Math.abs(diff);
	const form10IeaRequired =
		input.hasBusinessIncome && recommendedRegime === "OLD_REGIME";

	const recommendation =
		recommendedRegime === "NEW_REGIME"
			? `Based on submitted figures, the New Regime (s.115BAC(1A)) results in an estimated ₹${taxSavingsInr.toLocaleString("en-IN")} lower gross tax liability than the Old Regime. Subject to CA review before filing.`
			: recommendedRegime === "OLD_REGIME"
				? `Based on submitted figures, the Old Regime results in an estimated ₹${taxSavingsInr.toLocaleString("en-IN")} lower gross tax liability than the New Regime.${form10IeaRequired ? " Form 10-IEA must be filed before the due date u/s 139(1) for business/profession income." : ""} Subject to CA review before filing.`
				: "Both regimes yield identical estimated gross tax liability based on the submitted inputs.";

	const nowIso = new Date().toISOString();
	return {
		engine_version: CA_FORM16_DOMESTIC_CG_ENGINE_VERSION,
		model_version: CA_REGIME_COMP_MODEL_VERSION,
		calculation_timestamp: nowIso,
		timestamp: nowIso,
		assessmentYear: input.assessmentYear,
		oldRegime,
		newRegime,
		recommendedRegime,
		taxSavingsInr,
		form10IeaRequired,
		recommendation,
		confidence_score: 0.92,
		factors_considered: [
			`Taxpayer category: ${input.taxpayerCategory}, residential status: ${input.residentialStatus}`,
			`New Regime standard deduction ₹${newStdDed.toLocaleString("en-IN")} vs Old Regime ₹${oldStdDed.toLocaleString("en-IN")} + s.10 ₹${oldSec10.toLocaleString("en-IN")}`,
			`Old Regime Chapter VI-A deductions ₹${oldChapterVia.toLocaleString("en-IN")} vs New Regime 80CCD(2) ₹${newChapterVia.toLocaleString("en-IN")}`,
			`Special-rate CG tax ₹${specialRateCgTax.toLocaleString("en-IN")} excluded from s.87A rebate`,
			...(form10IeaRequired
				? ["Form 10-IEA opt-out mandate flagged for business/profession income"]
				: []),
		],
		risk_profile: "tax_compliance",
		investment_horizon: "annual_assessment_year",
		user_segment: `${input.taxpayerCategory}_${input.residentialStatus}`,
		disclaimers: [
			"Decision Support Only: This computation assists the Chartered Accountant and taxpayer and does not constitute autonomous tax filing.",
			"Statutory figures must be verified against Form 16, AIS/TIS, Form 26AS, and applicable Finance Act rules before submitting any return.",
			"Section 87A rebate does not offset special-rate capital gains tax u/s 111A, 112A, or 112. Opting for Old Regime with business income requires Form 10-IEA within s.139(1) due date.",
		],
		explainability: {
			inputs_used: {
				assessmentYear: input.assessmentYear,
				grossSalary: input.grossSalary,
				exemptAllowancesSec10: input.exemptAllowancesSec10,
				oldChapterVia,
				newChapterVia,
				specialRateCgTax,
			},
			formula_applied:
				"GrossTax = (SlabTax - 87ARebate - MarginalRelief) + SpecialCgTax + Surcharge(15% cap on CG) + 4% HEC",
			intermediate_steps: [
				`New Regime Gross Tax: ₹${newGrossTax.toLocaleString("en-IN")} (Normal taxable ₹${newNormalTaxable.toLocaleString("en-IN")}, 87A ₹${newRebate87A.toLocaleString("en-IN")}, MR ₹${newMarginalRelief87A.toLocaleString("en-IN")})`,
				`Old Regime Gross Tax: ₹${oldGrossTax.toLocaleString("en-IN")} (Normal taxable ₹${oldNormalTaxable.toLocaleString("en-IN")}, 87A ₹${oldRebate87A.toLocaleString("en-IN")})`,
				`Estimated tax differential: ₹${taxSavingsInr.toLocaleString("en-IN")} favoring ${recommendedRegime}.`,
			],
		},
	};
}
