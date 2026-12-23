/**
 * @file itr-cockpit-engine.ts
 * @description Pure deterministic core engine powering FintekPro's 360° Assessee ITR Cockpit:
 * - Dual-Act metadata mapping (Income Tax Act, 1961 & Income Tax Act, 2025)
 * - Standardized 24-row computation model
 * - YoY & Multi-Return comparison matrices + chart series
 * - AIS / Form 26AS vs Computation tax-credit reconciliation
 * - Section 139(8A) ITR-U eligibility & statutory additional tax calculator
 * - CPC processing lifecycle timeline builder with elapsed durations
 * - Granular Section 234B monthly & Section 234C 5-cutoff quarterly schedules
 * - 3-Column Advance Tax Planner (PY Income | YTD AIS | Estimated)
 *
 * Strictly pure: zero DB calls, zero network calls, zero randomness.
 * Compliant with FintekPro GCR v1.0.
 */

import { Decimal, FinancialMath } from "./finance/math-engine";

export const ITR_COCKPIT_ENGINE_VERSION = "ITR_COCKPIT_V1.0";

function num(value: unknown): number {
	const n = Number(value ?? 0);
	return Number.isFinite(n) ? Math.round(n) : 0;
}

function roundInr(val: Decimal): number {
	return val.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();
}

function isoNow(): string {
	return new Date().toISOString();
}

// ── 1. Dual-Act Metadata (IT Act, 1961 / IT Act, 2025) ──────────────────────

export interface DualActSectionRef {
	key: string;
	act1961: string;
	act2025: string;
	displayLabel: string;
}

export interface DualActMetadata {
	assessmentYear: string;
	financialYear: string;
	taxYearLabel: string;
	usesTaxYearTerminology: boolean;
	primaryActLabel: string;
	dueDateNonAudit: string;
	dueDateAudit: string;
	sections: Record<string, DualActSectionRef>;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Resolves Assessment Year, Financial Year, Tax Year (IT Act, 2025), and dual section citations.
 *
 * Purpose: Future-proof tax dashboards and schedules across both IT Act, 1961 and IT Act, 2025.
 * Inputs: assessmentYear (e.g., "2026-27", "2027-28").
 * Outputs: DualActMetadata with FY/TY labels, filing deadlines, and statutory cross-references.
 * Edge cases: Falls back gracefully to AY 2026-27 if format is unexpected.
 */
export function getDualActMetadata(assessmentYear: string): DualActMetadata {
	const match = /^(\d{4})-(\d{2})$/.exec(assessmentYear || "");
	const ayStart = match ? Number.parseInt(match[1], 10) : 2026;
	const fyStart = ayStart - 1;
	const fyEndShort = String(ayStart).slice(-2);
	const ayEndShort = String(ayStart + 1).slice(-2);
	const normalizedAy = `${ayStart}-${ayEndShort}`;
	const financialYear = `${fyStart}-${fyEndShort}`;
	const usesTaxYearTerminology = fyStart >= 2026;

	const sections: Record<string, DualActSectionRef> = {
		sec234C: {
			key: "sec234C",
			act1961: "Sec 234C",
			act2025: "Sec 425",
			displayLabel: "Sec 234C (IT Act 1961) / Sec 425 (IT Act 2025)",
		},
		sec234B: {
			key: "sec234B",
			act1961: "Sec 234B",
			act2025: "Sec 424",
			displayLabel: "Sec 234B (IT Act 1961) / Sec 424 (IT Act 2025)",
		},
		sec234A: {
			key: "sec234A",
			act1961: "Sec 234A",
			act2025: "Sec 423",
			displayLabel: "Sec 234A (IT Act 1961) / Sec 423 (IT Act 2025)",
		},
		sec234F: {
			key: "sec234F",
			act1961: "Sec 234F",
			act2025: "Sec 428",
			displayLabel: "Sec 234F (IT Act 1961) / Sec 428 (IT Act 2025)",
		},
		sec44AD: {
			key: "sec44AD",
			act1961: "Sec 44AD/44ADA",
			act2025: "Sec 58",
			displayLabel: "Sec 44AD/44ADA (IT Act 1961) / Sec 58 (IT Act 2025)",
		},
		sec139_5: {
			key: "sec139_5",
			act1961: "Sec 139(5)",
			act2025: "Sec 263(5)",
			displayLabel: "Sec 139(5) / Sec 263(5) — Revised Return",
		},
		sec139_8A: {
			key: "sec139_8A",
			act1961: "Sec 139(8A)",
			act2025: "Sec 263(6)",
			displayLabel: "Sec 139(8A) / Sec 263(6) — Updated Return (ITR-U)",
		},
		sec115BAC: {
			key: "sec115BAC",
			act1961: "Sec 115BAC",
			act2025: "Sec 202",
			displayLabel: "Sec 115BAC (IT Act 1961) / Sec 202 (IT Act 2025)",
		},
	};

	return {
		assessmentYear: normalizedAy,
		financialYear,
		taxYearLabel: `TY ${financialYear}`,
		usesTaxYearTerminology,
		primaryActLabel: usesTaxYearTerminology
			? "Income Tax Act, 2025 (with IT Act, 1961 cross-reference)"
			: "Income Tax Act, 1961 (with IT Act, 2025 readiness)",
		dueDateNonAudit: `${ayStart}-07-31`,
		dueDateAudit: `${ayStart}-10-31`,
		sections,
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 2. Standardized 24-Row Computation Model ────────────────────────────────

export interface ReturnComputationSnapshot {
	label?: string;
	assessmentYear?: string;
	salary?: number;
	houseProperty?: number;
	businessProfession?: number;
	depreciation?: number;
	capitalGains?: number;
	otherSources?: number;
	exemptIncome?: number;
	clubbingMinorIncome?: number;
	deductionsChapter6A?: number;
	currentYearLoss?: number;
	broughtForwardLoss?: number;
	bookProfitMatAmt?: number;
	taxPayableOnIncome?: number;
	cess?: number;
	surcharge?: number;
	rebate87AAndAgri?: number;
	tdsTcsTotal?: number;
	relief89And90_91?: number;
	matAmtCredit?: number;
	advanceTax?: number;
	selfAssessmentTax?: number;
	interest234AndFee?: number;
}

export interface StandardComputationRow {
	key: string;
	label: string;
	amount: number;
	isBold: boolean;
	group: "income" | "adjustment" | "tax" | "payment";
}

export const STANDARD_24_ROW_KEYS = [
	"salary",
	"houseProperty",
	"businessProfession",
	"depreciation",
	"capitalGains",
	"otherSources",
	"exemptIncome",
	"clubbingMinorIncome",
	"grossTotalIncome",
	"deductionsChapter6A",
	"currentYearLoss",
	"broughtForwardLoss",
	"netTotalIncome",
	"bookProfitMatAmt",
	"taxPayableOnIncome",
	"cess",
	"surcharge",
	"rebate87AAndAgri",
	"tdsTcsTotal",
	"relief89And90_91",
	"matAmtCredit",
	"assessedTax",
	"advanceTax",
	"selfAssessmentTax",
	"interest234AndFee",
	"finalTaxPayableOrRefundable",
] as const;

/**
 * Converts a return snapshot into the standardized computation rows for YoY and multi-return diffs.
 *
 * Purpose: Deterministic, auditable line-by-line normalization for comparison views and exports.
 * Inputs: ReturnComputationSnapshot (optional numeric fields default to 0).
 * Outputs: Ordered StandardComputationRow array with derived GTI, NTI, Assessed Tax, and Net Payable/Refundable.
 * Edge cases: Negative values represent losses or refundable amounts cleanly.
 */
export function buildStandard24RowComputation(
	snapshot: ReturnComputationSnapshot | null | undefined,
): StandardComputationRow[] {
	const s = snapshot || {};
	const salary = num(s.salary);
	const houseProperty = num(s.houseProperty);
	const businessProfession = num(s.businessProfession);
	const depreciation = num(s.depreciation);
	const capitalGains = num(s.capitalGains);
	const otherSources = num(s.otherSources);
	const exemptIncome = num(s.exemptIncome);
	const clubbingMinorIncome = num(s.clubbingMinorIncome);

	const grossTotalIncome =
		salary +
		houseProperty +
		businessProfession -
		depreciation +
		capitalGains +
		otherSources +
		clubbingMinorIncome;

	const deductionsChapter6A = num(s.deductionsChapter6A);
	const currentYearLoss = num(s.currentYearLoss);
	const broughtForwardLoss = num(s.broughtForwardLoss);
	const netTotalIncome = Math.max(
		0,
		grossTotalIncome - deductionsChapter6A - currentYearLoss - broughtForwardLoss,
	);
	const bookProfitMatAmt = num(s.bookProfitMatAmt);

	const taxPayableOnIncome = num(s.taxPayableOnIncome);
	const cess = num(s.cess);
	const surcharge = num(s.surcharge);
	const rebate87AAndAgri = num(s.rebate87AAndAgri);
	const tdsTcsTotal = num(s.tdsTcsTotal);
	const relief89And90_91 = num(s.relief89And90_91);
	const matAmtCredit = num(s.matAmtCredit);

	const assessedTax =
		taxPayableOnIncome +
		surcharge +
		cess -
		rebate87AAndAgri -
		tdsTcsTotal -
		relief89And90_91 -
		matAmtCredit;

	const advanceTax = num(s.advanceTax);
	const selfAssessmentTax = num(s.selfAssessmentTax);
	const interest234AndFee = num(s.interest234AndFee);

	const finalTaxPayableOrRefundable =
		assessedTax - advanceTax - selfAssessmentTax + interest234AndFee;

	return [
		{ key: "salary", label: "Salary", amount: salary, isBold: false, group: "income" },
		{ key: "houseProperty", label: "House Property", amount: houseProperty, isBold: false, group: "income" },
		{ key: "businessProfession", label: "Business & Profession", amount: businessProfession, isBold: false, group: "income" },
		{ key: "depreciation", label: "Depreciation on Assets", amount: depreciation, isBold: false, group: "income" },
		{ key: "capitalGains", label: "Capital Gains", amount: capitalGains, isBold: false, group: "income" },
		{ key: "otherSources", label: "Other Sources", amount: otherSources, isBold: false, group: "income" },
		{ key: "exemptIncome", label: "Exempt Income", amount: exemptIncome, isBold: false, group: "income" },
		{ key: "clubbingMinorIncome", label: "Clubbing / Minor Income", amount: clubbingMinorIncome, isBold: false, group: "income" },
		{ key: "grossTotalIncome", label: "Gross Total Income", amount: grossTotalIncome, isBold: true, group: "income" },
		{ key: "deductionsChapter6A", label: "Deductions under Chapter VI-A", amount: deductionsChapter6A, isBold: false, group: "adjustment" },
		{ key: "currentYearLoss", label: "Current Year Loss Set-off", amount: currentYearLoss, isBold: false, group: "adjustment" },
		{ key: "broughtForwardLoss", label: "Brought Forward Losses", amount: broughtForwardLoss, isBold: false, group: "adjustment" },
		{ key: "netTotalIncome", label: "Net Total Income", amount: netTotalIncome, isBold: true, group: "adjustment" },
		{ key: "bookProfitMatAmt", label: "Book Profit u/s 115JB / 115JC", amount: bookProfitMatAmt, isBold: false, group: "adjustment" },
		{ key: "taxPayableOnIncome", label: "Tax Payable on Total Income", amount: taxPayableOnIncome, isBold: false, group: "tax" },
		{ key: "surcharge", label: "Add: Surcharge", amount: surcharge, isBold: false, group: "tax" },
		{ key: "cess", label: "Add: Health & Education Cess (4%)", amount: cess, isBold: false, group: "tax" },
		{ key: "rebate87AAndAgri", label: "Less: Rebate u/s 87A / Agri Relief", amount: rebate87AAndAgri, isBold: false, group: "tax" },
		{ key: "tdsTcsTotal", label: "Less: TDS / TCS Credit", amount: tdsTcsTotal, isBold: false, group: "tax" },
		{ key: "relief89And90_91", label: "Less: Relief (89(1) / 90 / 90A / 91)", amount: relief89And90_91, isBold: false, group: "tax" },
		{ key: "matAmtCredit", label: "Less: MAT / AMT Credit", amount: matAmtCredit, isBold: false, group: "tax" },
		{ key: "assessedTax", label: "Assessed Tax", amount: assessedTax, isBold: true, group: "tax" },
		{ key: "advanceTax", label: "Less: Advance Tax", amount: advanceTax, isBold: false, group: "payment" },
		{ key: "selfAssessmentTax", label: "Less: Self Assessment Tax", amount: selfAssessmentTax, isBold: false, group: "payment" },
		{ key: "interest234AndFee", label: "Add: Interest u/s 234A/B/C & Fee 234F", amount: interest234AndFee, isBold: false, group: "payment" },
		{ key: "finalTaxPayableOrRefundable", label: "Tax Payable / (Refundable)", amount: finalTaxPayableOrRefundable, isBold: true, group: "payment" },
	];
}

// ── 3. YoY & Multi-Return Comparison Matrices ───────────────────────────────

export interface YoYComparisonRow {
	key: string;
	label: string;
	currentAy: number;
	previousAy: number;
	difference: number;
	isBold: boolean;
	group: "income" | "adjustment" | "tax" | "payment";
}

export interface YoYComparisonResult {
	rows: YoYComparisonRow[];
	taxBreakupSeries: Array<{
		metric: string;
		currentAy: number;
		previousAy: number;
	}>;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Compares Current AY vs Previous AY computation snapshots across all standardized lines.
 *
 * Purpose: Spot material YoY anomalies before return filing.
 * Inputs: currentSnapshot and previousSnapshot.
 * Outputs: YoYComparisonResult with variance rows and Tax Breakup chart series.
 * Edge cases: Missing previous or current snapshot defaults safely to zeros.
 */
export function computeYoYComparison(
	currentSnapshot: ReturnComputationSnapshot | null | undefined,
	previousSnapshot: ReturnComputationSnapshot | null | undefined,
): YoYComparisonResult {
	const currentRows = buildStandard24RowComputation(currentSnapshot);
	const previousRows = buildStandard24RowComputation(previousSnapshot);

	const rows: YoYComparisonRow[] = currentRows.map((cur, idx) => {
		const prev = previousRows[idx];
		return {
			key: cur.key,
			label: cur.label,
			currentAy: cur.amount,
			previousAy: prev.amount,
			difference: cur.amount - prev.amount,
			isBold: cur.isBold,
			group: cur.group,
		};
	});

	const curTds = num(currentSnapshot?.tdsTcsTotal);
	const prevTds = num(previousSnapshot?.tdsTcsTotal);
	const curAdv = num(currentSnapshot?.advanceTax);
	const prevAdv = num(previousSnapshot?.advanceTax);
	const curSat = num(currentSnapshot?.selfAssessmentTax);
	const prevSat = num(previousSnapshot?.selfAssessmentTax);

	return {
		rows,
		taxBreakupSeries: [
			{ metric: "TDS / TCS", currentAy: curTds, previousAy: prevTds },
			{ metric: "Advance Tax", currentAy: curAdv, previousAy: prevAdv },
			{ metric: "Self Assessment", currentAy: curSat, previousAy: prevSat },
			{
				metric: "Total Paid",
				currentAy: curTds + curAdv + curSat,
				previousAy: prevTds + prevAdv + prevSat,
			},
		],
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
		inputs_used: {
			currentAy: currentSnapshot?.assessmentYear || "current",
			previousAy: previousSnapshot?.assessmentYear || "previous",
		},
		formula_applied: "difference = currentAy - previousAy for every standardized line item",
		intermediate_steps: [
			`Normalized ${rows.length} computation lines for Current and Previous AY`,
			"Aggregated TDS/TCS, Advance Tax, and Self Assessment Tax into chart series",
		],
	};
}

export interface ReturnVersionDiffRow {
	key: string;
	label: string;
	original: number;
	revised: number;
	updated: number;
	revisedDelta: number;
	isBold: boolean;
}

export interface ReturnVersionDiffResult {
	hasRevised: boolean;
	hasUpdated: boolean;
	rows: ReturnVersionDiffRow[];
	incomeVsTaxSeries: Array<{
		version: string;
		netTotalIncome: number;
		totalTax: number;
	}>;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Compares Original, Revised (u/s 139(5)), and Updated (u/s 139(8A)) return snapshots for the same AY.
 *
 * Purpose: Transparent audit diff when filing a revised or updated return.
 * Inputs: Object with optional `original`, `revised`, and `updated` snapshots.
 * Outputs: ReturnVersionDiffResult with row-wise delta and Income vs Tax chart series.
 * Edge cases: Gracefully omits missing versions from chart series while keeping table aligned.
 */
export function computeReturnVersionDiff(versions: {
	original?: ReturnComputationSnapshot | null;
	revised?: ReturnComputationSnapshot | null;
	updated?: ReturnComputationSnapshot | null;
}): ReturnVersionDiffResult {
	const origRows = buildStandard24RowComputation(versions.original);
	const revRows = buildStandard24RowComputation(versions.revised);
	const updRows = buildStandard24RowComputation(versions.updated);

	const rows: ReturnVersionDiffRow[] = origRows.map((orig, idx) => ({
		key: orig.key,
		label: orig.label,
		original: orig.amount,
		revised: revRows[idx].amount,
		updated: updRows[idx].amount,
		revisedDelta: versions.revised ? revRows[idx].amount - orig.amount : 0,
		isBold: orig.isBold,
	}));

	const extractSeries = (label: string, r: StandardComputationRow[]) => {
		const nti = r.find((x) => x.key === "netTotalIncome")?.amount || 0;
		const tax =
			(r.find((x) => x.key === "taxPayableOnIncome")?.amount || 0) +
			(r.find((x) => x.key === "surcharge")?.amount || 0) +
			(r.find((x) => x.key === "cess")?.amount || 0) -
			(r.find((x) => x.key === "rebate87AAndAgri")?.amount || 0);
		return { version: label, netTotalIncome: nti, totalTax: Math.max(0, tax) };
	};

	const incomeVsTaxSeries: Array<{
		version: string;
		netTotalIncome: number;
		totalTax: number;
	}> = [];
	if (versions.original) incomeVsTaxSeries.push(extractSeries("Original", origRows));
	if (versions.revised) incomeVsTaxSeries.push(extractSeries("Revised", revRows));
	if (versions.updated) incomeVsTaxSeries.push(extractSeries("Updated (ITR-U)", updRows));

	return {
		hasRevised: Boolean(versions.revised),
		hasUpdated: Boolean(versions.updated),
		rows,
		incomeVsTaxSeries,
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
		inputs_used: {
			hasOriginal: Boolean(versions.original),
			hasRevised: Boolean(versions.revised),
			hasUpdated: Boolean(versions.updated),
		},
		formula_applied: "revisedDelta = revised - original per line item",
		intermediate_steps: [
			`Aligned ${rows.length} rows across Original, Revised, and Updated snapshots`,
			`Built ${incomeVsTaxSeries.length} chart points for Income vs Tax comparison`,
		],
	};
}

// ── 4. AIS / Form 26AS vs Computation Tax-Credit Reconciliation ──────────────

export interface TaxCreditBucket {
	advanceTax?: number;
	selfAssessmentTax?: number;
	tdsBySection?: Record<string, number>;
	tcs?: number;
}

export interface TaxCreditReconRow {
	category: string;
	section: string;
	ais26AsAmount: number;
	computationAmount: number;
	difference: number;
}

export interface TaxCreditReconciliationResult {
	rows: TaxCreditReconRow[];
	totalAis26As: number;
	totalComputation: number;
	totalDifference: number;
	hasUnclaimedCreditAlert: boolean;
	unclaimedDeltaInr: number;
	alertMessage: string | null;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

const DEFAULT_TDS_SECTIONS = [
	"192",
	"193",
	"194",
	"194A",
	"194C",
	"194H",
	"194I",
	"194J",
	"194K",
	"194IA",
];

/**
 * Reconciles tax credits reported in AIS/Form 26AS against those claimed in the Computation.
 *
 * Purpose: Alert taxpayers/CAs proactively whenever deposited tax credit is under-claimed.
 * Inputs: aisCredits and computationCredits buckets.
 * Outputs: 4-column reconciliation rows plus unclaimed-credit alert metadata.
 * Edge cases: Merges custom TDS sections beyond the default list cleanly.
 */
export function computeTaxCreditReconciliation(
	aisCredits: TaxCreditBucket | null | undefined,
	computationCredits: TaxCreditBucket | null | undefined,
): TaxCreditReconciliationResult {
	const ais = aisCredits || {};
	const comp = computationCredits || {};
	const rows: TaxCreditReconRow[] = [];

	const advAis = num(ais.advanceTax);
	const advComp = num(comp.advanceTax);
	rows.push({
		category: "Advance Tax",
		section: "Challan 280 (100)",
		ais26AsAmount: advAis,
		computationAmount: advComp,
		difference: advAis - advComp,
	});

	const satAis = num(ais.selfAssessmentTax);
	const satComp = num(comp.selfAssessmentTax);
	rows.push({
		category: "Self Assessment Tax",
		section: "Challan 280 (300)",
		ais26AsAmount: satAis,
		computationAmount: satComp,
		difference: satAis - satComp,
	});

	const sectionSet = new Set<string>([
		...DEFAULT_TDS_SECTIONS,
		...Object.keys(ais.tdsBySection || {}),
		...Object.keys(comp.tdsBySection || {}),
	]);

	for (const sec of Array.from(sectionSet).sort()) {
		const a = num(ais.tdsBySection?.[sec]);
		const c = num(comp.tdsBySection?.[sec]);
		if (a === 0 && c === 0 && !["192", "194", "194A", "194J"].includes(sec)) {
			continue;
		}
		rows.push({
			category: `TDS u/s ${sec}`,
			section: sec,
			ais26AsAmount: a,
			computationAmount: c,
			difference: a - c,
		});
	}

	const tcsAis = num(ais.tcs);
	const tcsComp = num(comp.tcs);
	rows.push({
		category: "TCS",
		section: "206C",
		ais26AsAmount: tcsAis,
		computationAmount: tcsComp,
		difference: tcsAis - tcsComp,
	});

	const totalAis26As = rows.reduce((s, r) => s + r.ais26AsAmount, 0);
	const totalComputation = rows.reduce((s, r) => s + r.computationAmount, 0);
	const totalDifference = totalAis26As - totalComputation;
	const hasUnclaimedCreditAlert = totalDifference > 0;

	return {
		rows,
		totalAis26As,
		totalComputation,
		totalDifference,
		hasUnclaimedCreditAlert,
		unclaimedDeltaInr: Math.max(0, totalDifference),
		alertMessage: hasUnclaimedCreditAlert
			? `Total tax reflected in AIS / Form 26AS is higher by ₹${totalDifference.toLocaleString("en-IN")} compared to your Computation of Income. Please review so you do not miss claiming deposited tax credits.`
			: null,
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
		inputs_used: {
			sectionsChecked: rows.length,
			totalAis26As,
			totalComputation,
		},
		formula_applied: "difference = ais26AsAmount - computationAmount (positive => unclaimed credit in return)",
		intermediate_steps: [
			`Checked Advance Tax, Self Assessment Tax, TCS, and ${sectionSet.size} TDS section buckets`,
			hasUnclaimedCreditAlert
				? `Flagged ₹${totalDifference.toLocaleString("en-IN")} potential unclaimed credit`
				: "All AIS/26AS tax credits match or are fully claimed",
		],
	};
}

// ── 5. Section 139(8A) ITR-U Eligibility (Finance Act 2025: 48 months) ───────

export interface ItrUEligibilityResult {
	assessmentYear: string;
	eligible: boolean;
	availableUntil: string;
	windowMonthsFromAyEnd: number;
	additionalTaxRatePercent: number | null;
	statusReason: string;
	statutoryCitation: string;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Evaluates statutory eligibility and additional tax percentage for Updated Return (ITR-U) u/s 139(8A).
 *
 * Purpose: Display exact filing window & additional tax tier (25% / 50% / 60% / 70%) per Finance Act 2025.
 * Inputs: assessmentYear (e.g., "2024-25") and optional asOfDate ISO string.
 * Outputs: ItrUEligibilityResult.
 * Edge cases: Returns eligible=false if within current filing year before AY end or past 48-month window.
 */
export function evaluateItrUEligibility(
	assessmentYear: string,
	asOfDate: string = new Date().toISOString().slice(0, 10),
): ItrUEligibilityResult {
	const match = /^(\d{4})-(\d{2})$/.exec(assessmentYear || "");
	const ayStart = match ? Number.parseInt(match[1], 10) : 2025;
	const ayEndYear = ayStart + 1;
	const availableUntilYear = ayEndYear + 4; // 48 months from end of relevant AY (Finance Act 2025)
	const availableUntil = `${availableUntilYear}-03-31`;

	const evalDate = new Date(`${asOfDate}T00:00:00Z`);
	const ayEndDate = new Date(`${ayEndYear}-03-31T23:59:59Z`);
	const deadlineDate = new Date(`${availableUntil}T23:59:59Z`);

	const monthsPastAyEnd =
		(evalDate.getUTCFullYear() - ayEndDate.getUTCFullYear()) * 12 +
		(evalDate.getUTCMonth() - ayEndDate.getUTCMonth()) +
		(evalDate.getUTCDate() > ayEndDate.getUTCDate() ? 1 : 0);

	if (evalDate > deadlineDate) {
		return {
			assessmentYear,
			eligible: false,
			availableUntil,
			windowMonthsFromAyEnd: 48,
			additionalTaxRatePercent: null,
			statusReason: `ITR-U window closed on ${availableUntil} (48 months from end of AY ${assessmentYear}).`,
			statutoryCitation: "Sec 139(8A) / Finance Act 2025 (48-month window)",
			engine_version: ITR_COCKPIT_ENGINE_VERSION,
			calculation_timestamp: isoNow(),
		};
	}

	let rate = 25;
	let tierLabel = "within 12 months from end of relevant AY (25% additional tax)";
	if (monthsPastAyEnd > 36) {
		rate = 70;
		tierLabel = "36–48 months from end of relevant AY (70% additional tax)";
	} else if (monthsPastAyEnd > 24) {
		rate = 60;
		tierLabel = "24–36 months from end of relevant AY (60% additional tax)";
	} else if (monthsPastAyEnd > 12) {
		rate = 50;
		tierLabel = "12–24 months from end of relevant AY (50% additional tax)";
	}

	return {
		assessmentYear,
		eligible: true,
		availableUntil,
		windowMonthsFromAyEnd: 48,
		additionalTaxRatePercent: rate,
		statusReason: `Available until 31 Mar ${availableUntilYear} — ${tierLabel}.`,
		statutoryCitation: "Sec 139(8A) / Sec 140B (Finance Act 2025)",
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 6. CPC Processing Lifecycle Timeline ────────────────────────────────────

export interface CpcMilestoneInput {
	filedAt?: string | null;
	verifiedAt?: string | null;
	processingStartedAt?: string | null;
	processedAt?: string | null;
	status?: string;
	outcomeLabel?: string;
}

export interface CpcMilestoneStep {
	stepKey: string;
	label: string;
	date: string | null;
	elapsedLabel: string | null;
	status: "completed" | "active" | "pending";
}

function diffDaysLabel(fromIso?: string | null, toIso?: string | null): string | null {
	if (!fromIso || !toIso) return null;
	const a = new Date(fromIso).getTime();
	const b = new Date(toIso).getTime();
	if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
	const days = Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
	if (days === 0) return "same day";
	if (days === 1) return "1 day";
	return `${days} days`;
}

/**
 * Builds an ordered CPC lifecycle timeline with elapsed duration pills between milestones.
 *
 * Purpose: Provide clear post-filing status visibility for clients and CAs across AYs.
 * Inputs: CpcMilestoneInput dates and outcome label.
 * Outputs: Ordered CpcMilestoneStep array.
 * Edge cases: Handles partially filed or unverified returns accurately.
 */
export function buildCpcLifecycleTimeline(
	input: CpcMilestoneInput,
): CpcMilestoneStep[] {
	const filedAt = input.filedAt || null;
	const verifiedAt = input.verifiedAt || null;
	const processingStartedAt = input.processingStartedAt || null;
	const processedAt = input.processedAt || null;
	const rawStatus = (input.status || "draft").toLowerCase();
	const isFiled = Boolean(filedAt) || ["filed", "verified", "processing", "processed"].includes(rawStatus);
	const isVerified = Boolean(verifiedAt) || ["verified", "processing", "processed"].includes(rawStatus);
	const isProcessing = Boolean(processingStartedAt) || ["processing", "processed"].includes(rawStatus);
	const isProcessed = Boolean(processedAt) || rawStatus === "processed";

	return [
		{
			stepKey: "filed",
			label: "ITR Filed",
			date: filedAt,
			elapsedLabel: null,
			status: isFiled ? "completed" : "pending",
		},
		{
			stepKey: "pending_everify",
			label: "Pending for e-Verification",
			date: filedAt,
			elapsedLabel: isFiled ? "same day" : null,
			status: isVerified ? "completed" : isFiled ? "active" : "pending",
		},
		{
			stepKey: "everified",
			label: "Successfully e-Verified",
			date: verifiedAt,
			elapsedLabel: diffDaysLabel(filedAt, verifiedAt),
			status: isVerified ? "completed" : "pending",
		},
		{
			stepKey: "processing",
			label: "ITR Taken Up For Processing",
			date: processingStartedAt,
			elapsedLabel: diffDaysLabel(verifiedAt, processingStartedAt),
			status: isProcessed ? "completed" : isProcessing ? "active" : "pending",
		},
		{
			stepKey: "processed",
			label: input.outcomeLabel || (isProcessed ? "ITR Processed (u/s 143(1))" : "Intimation u/s 143(1)"),
			date: processedAt,
			elapsedLabel: diffDaysLabel(processingStartedAt || verifiedAt, processedAt),
			status: isProcessed ? "completed" : "pending",
		},
	];
}

// ── 7. Granular Section 234B Monthly & Section 234C 5-Cutoff Schedules ──────

export interface Granular234ScheduleInput {
	assessmentYear: string;
	normalIncomeTax: number;
	dividendIncomeTax?: number;
	capitalGainsTax?: number;
	surchargeAndCessRatio?: number; // e.g., 1.04 for 4% cess
	tdsTcsCredit: number;
	advanceTaxPaidByCutoff: {
		jun15?: number;
		sep15?: number;
		dec15?: number;
		mar15?: number;
		mar31?: number;
	};
	selfAssessmentTaxPaid?: number;
	months234B?: number;
	isPresumptive44ADOr44ADA?: boolean;
}

export interface Ledger234BRow {
	monthLabel: string;
	principal: number;
	ratePercent: number;
	interest: number;
	paymentAdjusted: number;
	closingPrincipal: number;
}

export interface Cutoff234CColumn {
	cutoffKey: "jun15" | "sep15" | "dec15" | "mar15" | "mar31";
	label: string;
	normalTax: number;
	dividendTax: number;
	capitalGainTax: number;
	grossTaxWithCess: number;
	lessTdsTcs: number;
	netAssessedTax: number;
	minRequiredPercent: number;
	safeHarborPercent: number;
	minRequiredAmount: number;
	cumulativePaid: number;
	shortfall: number;
	monthsCharged: number;
	interest234C: number;
}

export interface Granular234SchedulesResult {
	assessedTax: number;
	advanceTaxApplicable: boolean;
	section234BLedger: Ledger234BRow[];
	totalInterest234B: number;
	section234CCutoffs: Cutoff234CColumn[];
	totalInterest234C: number;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Computes itemized Section 234B monthly interest ledger and Section 234C 5-cutoff quarterly schedule.
 *
 * Purpose: Embed audit-ready statutory interest schedules directly inside Computation of Income PDF/DOCX.
 * Inputs: Granular234ScheduleInput with tax components, TDS/TCS, and cumulative or periodic advance tax payments.
 * Outputs: Granular234SchedulesResult.
 * Edge cases: Respects ₹10,000 Sec 208 threshold and 12% (Q1) / 36% (Q2) safe-harbor thresholds.
 */
export function computeGranular234BAnd234CSchedules(
	input: Granular234ScheduleInput,
): Granular234SchedulesResult {
	const ratio = input.surchargeAndCessRatio ?? 1.04;
	const normalTax = Math.max(0, num(input.normalIncomeTax));
	const dividendTax = Math.max(0, num(input.dividendIncomeTax));
	const cgTax = Math.max(0, num(input.capitalGainsTax));
	const grossTaxWithCess = roundInr(
		FinancialMath.d(normalTax + dividendTax + cgTax).times(ratio),
	);
	const lessTdsTcs = Math.max(0, num(input.tdsTcsCredit));
	const assessedTax = Math.max(0, grossTaxWithCess - lessTdsTcs);
	const advanceTaxApplicable = assessedTax >= 10000;

	const p1 = num(input.advanceTaxPaidByCutoff.jun15);
	const p2 = num(input.advanceTaxPaidByCutoff.sep15);
	const p3 = num(input.advanceTaxPaidByCutoff.dec15);
	const p4 = num(input.advanceTaxPaidByCutoff.mar15);
	const p5 = num(input.advanceTaxPaidByCutoff.mar31);

	const cutoffDefs: Array<{
		cutoffKey: Cutoff234CColumn["cutoffKey"];
		label: string;
		pct: number;
		safePct: number;
		months: number;
		cumPaid: number;
	}> = input.isPresumptive44ADOr44ADA
		? [
				{ cutoffKey: "jun15", label: "Up to 15 Jun (Exempt u/s 211(1)(b))", pct: 0, safePct: 0, months: 0, cumPaid: p1 },
				{ cutoffKey: "sep15", label: "Up to 15 Sep (Exempt u/s 211(1)(b))", pct: 0, safePct: 0, months: 0, cumPaid: p1 + p2 },
				{ cutoffKey: "dec15", label: "Up to 15 Dec (Exempt u/s 211(1)(b))", pct: 0, safePct: 0, months: 0, cumPaid: p1 + p2 + p3 },
				{ cutoffKey: "mar15", label: "Up to 15 Mar (Single Installment)", pct: 100, safePct: 100, months: 1, cumPaid: p1 + p2 + p3 + p4 },
				{ cutoffKey: "mar31", label: "Up to 31 Mar", pct: 100, safePct: 100, months: 0, cumPaid: p1 + p2 + p3 + p4 + p5 },
			]
		: [
				{ cutoffKey: "jun15", label: "Up to 15 Jun", pct: 15, safePct: 12, months: 3, cumPaid: p1 },
				{ cutoffKey: "sep15", label: "Up to 15 Sep", pct: 45, safePct: 36, months: 3, cumPaid: p1 + p2 },
				{ cutoffKey: "dec15", label: "Up to 15 Dec", pct: 75, safePct: 75, months: 3, cumPaid: p1 + p2 + p3 },
				{ cutoffKey: "mar15", label: "Up to 15 Mar", pct: 100, safePct: 100, months: 1, cumPaid: p1 + p2 + p3 + p4 },
				{ cutoffKey: "mar31", label: "Up to 31 Mar", pct: 100, safePct: 100, months: 0, cumPaid: p1 + p2 + p3 + p4 + p5 },
			];

	const section234CCutoffs: Cutoff234CColumn[] = cutoffDefs.map((c) => {
		const minRequiredAmount = roundInr(FinancialMath.d(assessedTax).times(c.pct / 100));
		const safeAmount = roundInr(FinancialMath.d(assessedTax).times(c.safePct / 100));
		const shortfall =
			advanceTaxApplicable && c.cumPaid < safeAmount
				? Math.max(0, minRequiredAmount - c.cumPaid)
				: 0;
		const roundedShortfall = Math.floor(shortfall / 100) * 100; // Rule 119A rounding
		const interest234C =
			advanceTaxApplicable && c.months > 0 && roundedShortfall > 0
				? roundInr(FinancialMath.d(roundedShortfall).times(0.01).times(c.months))
				: 0;
		return {
			cutoffKey: c.cutoffKey,
			label: c.label,
			normalTax,
			dividendTax,
			capitalGainTax: cgTax,
			grossTaxWithCess,
			lessTdsTcs,
			netAssessedTax: assessedTax,
			minRequiredPercent: c.pct,
			safeHarborPercent: c.safePct,
			minRequiredAmount,
			cumulativePaid: c.cumPaid,
			shortfall,
			monthsCharged: c.months,
			interest234C,
		};
	});

	const totalInterest234C = section234CCutoffs.reduce((s, c) => s + c.interest234C, 0);

	// Section 234B monthly ledger (1% p.m. from April of AY if advance tax < 90% of assessed tax)
	const totalAdvanceTaxPaid = p1 + p2 + p3 + p4 + p5;
	const months234B = Math.max(0, Math.min(24, num(input.months234B ?? 4)));
	const section234BLedger: Ledger234BRow[] = [];
	const ayStart = Number.parseInt((input.assessmentYear || "2026-27").split("-")[0], 10) || 2026;
	const monthNames = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

	let runningPrincipal =
		advanceTaxApplicable && totalAdvanceTaxPaid < assessedTax * 0.9
			? Math.max(0, assessedTax - totalAdvanceTaxPaid)
			: 0;
	let totalInterest234B = 0;

	if (runningPrincipal > 0 && months234B > 0) {
		for (let i = 0; i < months234B; i++) {
			const roundedPrincipal = Math.floor(runningPrincipal / 100) * 100;
			const interest = roundInr(FinancialMath.d(roundedPrincipal).times(0.01));
			const isLast = i === months234B - 1;
			const paymentAdjusted = isLast
				? Math.min(runningPrincipal, num(input.selfAssessmentTaxPaid))
				: 0;
			const closingPrincipal = Math.max(0, runningPrincipal - paymentAdjusted);
			const mIdx = i % 12;
			const yr = ayStart + Math.floor(i / 12);
			section234BLedger.push({
				monthLabel: `${monthNames[mIdx]} ${yr}`,
				principal: runningPrincipal,
				ratePercent: 1,
				interest,
				paymentAdjusted,
				closingPrincipal,
			});
			totalInterest234B += interest;
			runningPrincipal = closingPrincipal;
		}
	}

	return {
		assessedTax,
		advanceTaxApplicable,
		section234BLedger,
		totalInterest234B,
		section234CCutoffs,
		totalInterest234C,
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
		inputs_used: {
			assessmentYear: input.assessmentYear,
			grossTaxWithCess,
			lessTdsTcs,
			totalAdvanceTaxPaid,
			months234B,
		},
		formula_applied:
			"234C: 1%/mo on shortfall if paid < safe harbor (12% Q1, 36% Q2, 75% Q3, 100% Q4); 234B: 1%/mo if total advance tax < 90% of assessed tax (Rule 119A ₹100 floor)",
		intermediate_steps: [
			`Assessed tax = ${grossTaxWithCess} - ${lessTdsTcs} = ${assessedTax}`,
			`Sec 208 applicability: ${advanceTaxApplicable ? "Applicable (>= ₹10,000)" : "Not applicable (< ₹10,000)"}`,
			`Total 234C = ₹${totalInterest234C}, Total 234B = ₹${totalInterest234B}`,
		],
	};
}

// ── 8. 3-Column Advance Tax Planner (PY | YTD AIS | Estimated) ──────────────

export interface ThreeColumnIncomeLine {
	head: string;
	pyIncome: number;
	ytdAisIncome: number;
	estimatedIncome: number;
}

export interface AdvanceTaxPlannerInput {
	assessmentYear: string;
	autoFillFromPy?: boolean;
	include234CInterest?: boolean;
	isPresumptive44ADOr44ADA?: boolean;
	lines: ThreeColumnIncomeLine[];
	oldRegimeDeductions?: number;
	estimatedTdsTcs?: number;
	alreadyPaidByQuarter?: { q1?: number; q2?: number; q3?: number; q4?: number };
}

export interface RegimeQuarterlySchedule {
	regime: "new" | "old";
	estimatedGrossIncome: number;
	taxableIncome: number;
	grossTaxWithCess: number;
	assessedTax: number;
	total234CInterest: number;
	installments: Array<{
		quarter: string;
		dueDate: string;
		cumulativePct: number;
		cumulativeDue: number;
		cumulativePaid: number;
		shortfall: number;
		interest234C: number;
	}>;
}

export interface AdvanceTaxPlannerResult {
	dualAct: DualActMetadata;
	resolvedLines: ThreeColumnIncomeLine[];
	newRegime: RegimeQuarterlySchedule;
	oldRegime: RegimeQuarterlySchedule;
	recommendedRegime: "new" | "old";
	annualSavingsInr: number;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

function quickSlabTax(taxable: number, regime: "new" | "old", ay: string): number {
	const t = Math.max(0, taxable);
	let tax = 0;
	if (regime === "new") {
		const slabs =
			ay >= "2026-27"
				? [
						[0, 400000, 0],
						[400000, 800000, 0.05],
						[800000, 1200000, 0.1],
						[1200000, 1600000, 0.15],
						[1600000, 2000000, 0.2],
						[2000000, 2400000, 0.25],
						[2400000, Infinity, 0.3],
					]
				: [
						[0, 300000, 0],
						[300000, 700000, 0.05],
						[700000, 1000000, 0.1],
						[1000000, 1200000, 0.15],
						[1200000, 1500000, 0.2],
						[1500000, Infinity, 0.3],
					];
		for (const [lo, hi, rate] of slabs) {
			if (t > lo) tax += (Math.min(t, hi) - lo) * rate;
		}
		const rebateLimit = ay >= "2026-27" ? 1200000 : 700000;
		const maxRebate = ay >= "2026-27" ? 60000 : 25000;
		if (t <= rebateLimit) tax = Math.max(0, tax - maxRebate);
		else if (tax > t - rebateLimit) tax = t - rebateLimit;
	} else {
		const slabs = [
			[0, 250000, 0],
			[250000, 500000, 0.05],
			[500000, 1000000, 0.2],
			[1000000, Infinity, 0.3],
		];
		for (const [lo, hi, rate] of slabs) {
			if (t > lo) tax += (Math.min(t, hi) - lo) * rate;
		}
		if (t <= 500000) tax = Math.max(0, tax - 12500);
	}
	return roundInr(FinancialMath.d(tax).times(1.04));
}

/**
 * Generates side-by-side New vs Old Regime Advance Tax quarterly installments from a 3-column estimator.
 *
 * Purpose: Enable proactive advance tax planning comparing Prior Year, YTD AIS, and Estimated Income.
 * Inputs: AdvanceTaxPlannerInput.
 * Outputs: AdvanceTaxPlannerResult with Dual-Act metadata and quarterly installment tables.
 * Edge cases: Auto-fills estimatedIncome from pyIncome when `autoFillFromPy` is true.
 */
export function computeThreeColumnAdvanceTaxPlan(
	input: AdvanceTaxPlannerInput,
): AdvanceTaxPlannerResult {
	const dualAct = getDualActMetadata(input.assessmentYear);
	const fyStart = Number.parseInt(dualAct.financialYear.split("-")[0], 10);
	const resolvedLines = input.lines.map((line) => ({
		head: line.head,
		pyIncome: num(line.pyIncome),
		ytdAisIncome: num(line.ytdAisIncome),
		estimatedIncome: input.autoFillFromPy ? num(line.pyIncome) : num(line.estimatedIncome),
	}));

	const grossEst = resolvedLines.reduce((s, l) => s + l.estimatedIncome, 0);
	const tds = Math.max(0, num(input.estimatedTdsTcs));
	const oldDed = Math.max(0, num(input.oldRegimeDeductions));
	const paid = input.alreadyPaidByQuarter || {};

	const buildSchedule = (regime: "new" | "old"): RegimeQuarterlySchedule => {
		const stdDed = regime === "new" ? 75000 : 50000;
		const hasSalary = resolvedLines.some(
			(l) => l.head.toLowerCase().includes("salary") && l.estimatedIncome > 0,
		);
		const taxableIncome = Math.max(
			0,
			grossEst - (hasSalary ? stdDed : 0) - (regime === "old" ? oldDed : 0),
		);
		const grossTaxWithCess = quickSlabTax(taxableIncome, regime, dualAct.assessmentYear);
		const assessedTax = Math.max(0, grossTaxWithCess - tds);
		const qDefs = input.isPresumptive44ADOr44ADA
			? [
					{
						quarter: "Single Installment (u/s 211(1)(b) / 408)",
						dueDate: `${fyStart + 1}-03-15`,
						pct: 100,
						safePct: 100,
						months: 1,
						cumPaid: num(paid.q1) + num(paid.q2) + num(paid.q3) + num(paid.q4),
					},
				]
			: [
					{ quarter: "Q1", dueDate: `${fyStart}-06-15`, pct: 15, safePct: 12, months: 3, cumPaid: num(paid.q1) },
					{ quarter: "Q2", dueDate: `${fyStart}-09-15`, pct: 45, safePct: 36, months: 3, cumPaid: num(paid.q1) + num(paid.q2) },
					{ quarter: "Q3", dueDate: `${fyStart}-12-15`, pct: 75, safePct: 75, months: 3, cumPaid: num(paid.q1) + num(paid.q2) + num(paid.q3) },
					{ quarter: "Q4", dueDate: `${fyStart + 1}-03-15`, pct: 100, safePct: 100, months: 1, cumPaid: num(paid.q1) + num(paid.q2) + num(paid.q3) + num(paid.q4) },
				];
		const installments = qDefs.map((q) => {
			const cumulativeDue = roundInr(FinancialMath.d(assessedTax).times(q.pct / 100));
			const safeDue = roundInr(FinancialMath.d(assessedTax).times(q.safePct / 100));
			const shortfall = Math.max(0, cumulativeDue - q.cumPaid);
			const interest234C =
				input.include234CInterest && assessedTax >= 10000 && q.cumPaid < safeDue
					? roundInr(FinancialMath.d(Math.floor(shortfall / 100) * 100).times(0.01).times(q.months))
					: 0;
			return {
				quarter: q.quarter,
				dueDate: q.dueDate,
				cumulativePct: q.pct,
				cumulativeDue,
				cumulativePaid: q.cumPaid,
				shortfall,
				interest234C,
			};
		});
		const total234CInterest = installments.reduce((s, i) => s + i.interest234C, 0);
		return {
			regime,
			estimatedGrossIncome: grossEst,
			taxableIncome,
			grossTaxWithCess,
			assessedTax,
			total234CInterest,
			installments,
		};
	};

	const newRegime = buildSchedule("new");
	const oldRegime = buildSchedule("old");
	const recommendedRegime =
		newRegime.grossTaxWithCess <= oldRegime.grossTaxWithCess ? "new" : "old";
	const annualSavingsInr = Math.abs(
		newRegime.grossTaxWithCess - oldRegime.grossTaxWithCess,
	);

	return {
		dualAct,
		resolvedLines,
		newRegime,
		oldRegime,
		recommendedRegime,
		annualSavingsInr,
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
		inputs_used: {
			assessmentYear: dualAct.assessmentYear,
			autoFillFromPy: Boolean(input.autoFillFromPy),
			include234CInterest: Boolean(input.include234CInterest),
			estimatedGrossIncome: grossEst,
			estimatedTdsTcs: tds,
		},
		formula_applied:
			"Assessed Tax = Tax(New|Old, AY slabs + 4% cess) - TDS/TCS; Q1=15%, Q2=45%, Q3=75%, Q4=100%",
		intermediate_steps: [
			`Gross Estimated Income = ₹${grossEst.toLocaleString("en-IN")}`,
			`New Regime Tax = ₹${newRegime.grossTaxWithCess.toLocaleString("en-IN")} vs Old = ₹${oldRegime.grossTaxWithCess.toLocaleString("en-IN")}`,
		],
	};
}

// ── 9. Self-Employed Compliance Evaluator (44AD/44ADA/44AB/Form 10-IEA) ─────

export interface SelfEmployedComplianceInput {
	turnover: number;
	businessType: "business" | "profession" | "transport";
	isPresumptive: boolean;
	cashReceiptsPercent?: number;
	cashPaymentsPercent?: number;
	declaredProfit?: number;
	taxRegime?: "new" | "old";
	form10IeaFiled?: boolean;
	assessmentYear?: string;
}

export interface SelfEmployedComplianceResult {
	presumptiveEligible: boolean;
	presumptiveLimitInr: number;
	minDeemedProfitRatePercent: number;
	minDeemedProfitInr: number;
	auditRequired44AB: boolean;
	auditReason: string | null;
	advanceTaxRule: "SINGLE_MARCH_15" | "QUARTERLY_4_INSTALLMENTS";
	advanceTaxLabel: string;
	form10IeaRequired: boolean;
	form10IeaWarning: string | null;
	lockInWarning44AD4: string | null;
	filingDueDate: string;
	auditReportDueDate: string | null;
	recommendedForm: "ITR-3" | "ITR-4";
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Evaluates statutory compliance rules for self-employed / business & profession taxpayers.
 *
 * Purpose: Surface live Sec 44AD/44ADA eligibility limits, Sec 44AB tax audit triggers,
 *          Sec 211(1)(b) advance tax rules, Sec 44AD(4) lock-in advisories, and Form 10-IEA mandates.
 * Inputs: SelfEmployedComplianceInput.
 * Outputs: SelfEmployedComplianceResult.
 * Edge cases: Cash receipts/payments <= 5% unlock enhanced ₹3 Cr / ₹75L presumptive and ₹10 Cr audit thresholds.
 */
export function evaluateSelfEmployedCompliance(
	input: SelfEmployedComplianceInput,
): SelfEmployedComplianceResult {
	const ayStart =
		Number.parseInt((input.assessmentYear || "2026-27").split("-")[0], 10) ||
		2026;
	const turnover = Math.max(0, num(input.turnover));
	const cashReceiptsPct = Math.max(0, Math.min(100, Number(input.cashReceiptsPercent ?? 0)));
	const cashPaymentsPct = Math.max(0, Math.min(100, Number(input.cashPaymentsPercent ?? 0)));
	const digitalEligible = cashReceiptsPct <= 5;
	const auditEnhancedEligible = cashReceiptsPct <= 5 && cashPaymentsPct <= 5;

	let presumptiveLimitInr = 0;
	let minDeemedProfitRatePercent = 0;
	let auditRequired44AB = false;
	let auditReason: string | null = null;

	if (input.businessType === "business") {
		presumptiveLimitInr = digitalEligible ? 30_000_000 : 20_000_000;
		minDeemedProfitRatePercent = digitalEligible ? 6 : 8;
		const auditThreshold = auditEnhancedEligible ? 100_000_000 : 10_000_000;
		if (turnover > auditThreshold && !input.isPresumptive) {
			auditRequired44AB = true;
			auditReason = `Business turnover exceeds ₹${(auditThreshold / 10_000_000).toFixed(0)} Cr threshold u/s 44AB.`;
		} else if (
			input.isPresumptive &&
			turnover <= presumptiveLimitInr &&
			num(input.declaredProfit) > 0 &&
			num(input.declaredProfit) < Math.round(turnover * (minDeemedProfitRatePercent / 100))
		) {
			auditRequired44AB = true;
			auditReason = `Declared profit is below ${minDeemedProfitRatePercent}% presumptive floor u/s 44AD (requires books & audit u/s 44AB if income > basic exemption).`;
		}
	} else if (input.businessType === "profession") {
		presumptiveLimitInr = digitalEligible ? 7_500_000 : 5_000_000;
		minDeemedProfitRatePercent = 50;
		if (turnover > 5_000_000 && !input.isPresumptive) {
			auditRequired44AB = true;
			auditReason = "Professional gross receipts exceed ₹50 Lakh threshold u/s 44AB.";
		} else if (
			input.isPresumptive &&
			turnover <= presumptiveLimitInr &&
			num(input.declaredProfit) > 0 &&
			num(input.declaredProfit) < Math.round(turnover * 0.5)
		) {
			auditRequired44AB = true;
			auditReason = "Declared profit is below 50% presumptive floor u/s 44ADA (requires books & audit u/s 44AB).";
		}
	} else {
		presumptiveLimitInr = 0;
		minDeemedProfitRatePercent = 0;
	}

	const presumptiveEligible =
		input.businessType === "transport"
			? true
			: turnover <= presumptiveLimitInr;
	const minDeemedProfitInr = Math.round(
		turnover * (minDeemedProfitRatePercent / 100),
	);

	const usesSingleInstallment =
		input.isPresumptive &&
		presumptiveEligible &&
		(input.businessType === "business" || input.businessType === "profession");

	const form10IeaRequired = input.taxRegime === "old";
	const form10IeaWarning =
		form10IeaRequired && !input.form10IeaFiled
			? "Form 10-IEA is mandatory on/before the Sec 139(1) due date to opt into Old Regime with business/profession income (Sec 115BAC(6)). Re-entry is permitted only once in a lifetime."
			: null;

	const lockInWarning44AD4 =
		input.businessType === "business" && !input.isPresumptive
			? "If you opted out of Sec 44AD after previously declaring presumptive income, Sec 44AD(4) bars re-entry for the next 5 consecutive assessment years."
			: null;

	return {
		presumptiveEligible,
		presumptiveLimitInr,
		minDeemedProfitRatePercent,
		minDeemedProfitInr,
		auditRequired44AB,
		auditReason,
		advanceTaxRule: usesSingleInstallment
			? "SINGLE_MARCH_15"
			: "QUARTERLY_4_INSTALLMENTS",
		advanceTaxLabel: usesSingleInstallment
			? "Single installment (100% by March 15) u/s 211(1)(b) / IT Act 2025 Sec 408"
			: "4 quarterly installments (15% / 45% / 75% / 100%) u/s 211",
		form10IeaRequired,
		form10IeaWarning,
		lockInWarning44AD4,
		filingDueDate: auditRequired44AB ? `${ayStart}-10-31` : `${ayStart}-07-31`,
		auditReportDueDate: auditRequired44AB ? `${ayStart}-09-30` : null,
		recommendedForm:
			input.isPresumptive && presumptiveEligible ? "ITR-4" : "ITR-3",
		engine_version: ITR_COCKPIT_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}
