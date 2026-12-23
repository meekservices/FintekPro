/**
 * @file tax-audit-3cd-engine.ts
 * @description Pure deterministic engine for the P2 Tax Audit (Form 3CB–3CD),
 * Trial Balance auto-mapping, Dual Financial Statements (ICAI Non-Corporate Schedule III & ITR-3 Part A),
 * Accounting Policies generator (AS / Ind AS), Clause 40 financial ratios, Clause 35 -> Schedule QD,
 * searchable "Fix before filing" validator, and SHA-256 signed Form 3CB–3CD JSON builder.
 *
 * Strictly pure: zero DB calls, zero network calls, zero randomness.
 * Compliant with FintekPro GCR v1.0.
 */

import { createHash } from "crypto";
import { SCHEDULE_QD_JSON_ROW_LIMIT } from "./itr-self-employed-engine";

export const TAX_AUDIT_3CD_ENGINE_VERSION = "TAX_AUDIT_3CD_V1.0";

function n(v: unknown): number {
	const parsed = Number(v ?? 0);
	return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function r2(v: number): number {
	return Math.round(v * 100) / 100;
}

function isoNow(): string {
	return new Date().toISOString();
}

// ── 1. AY 2026-27 Form 3CD 44-Clause Catalog (4 Accordion Groups) ───────────

export type ClauseStatus = "ACTIVE" | "OMITTED" | "ABEYANCE" | "ABEYANCE_NOTE";

export interface Form3cdClauseMeta {
	clauseNo: string;
	title: string;
	statutoryRef: string;
	status: ClauseStatus;
	statusNote?: string;
}

export interface Form3cdClauseGroup {
	groupId: string;
	groupTitle: string;
	clauses: Form3cdClauseMeta[];
}

export const FORM_3CD_CLAUSE_GROUPS: Form3cdClauseGroup[] = [
	{
		groupId: "g1",
		groupTitle: "Group 1: Clauses 4, 8–17 (Registrations, Method & ICDS)",
		clauses: [
			{ clauseNo: "4", title: "Indirect Tax / GST / Excise / Customs Registrations", statutoryRef: "Form 3CD Cl. 4", status: "ACTIVE" },
			{ clauseNo: "8", title: "Relevant Clause of Section 44AB", statutoryRef: "Sec 44AB", status: "ACTIVE" },
			{ clauseNo: "8a", title: "Special Tax Regime Opt-in (115BA/BAA/BAB/BAC/BAD/BAE)", statutoryRef: "Sec 115BAC/BAA/BAB", status: "ACTIVE" },
			{ clauseNo: "10a", title: "Nature of Business or Profession (Import from TB)", statutoryRef: "Form 3CD Cl. 10(a)", status: "ACTIVE" },
			{ clauseNo: "10b", title: "Change in Nature of Business / Profession", statutoryRef: "Form 3CD Cl. 10(b)", status: "ACTIVE" },
			{ clauseNo: "11a-c", title: "Books Prescribed u/s 44AA, Maintained & Examined", statutoryRef: "Sec 44AA", status: "ACTIVE" },
			{ clauseNo: "12", title: "Presumptive Profits in P&L (44AD/44AE/44B/44BB/44BBA/44BBB/44BBC/44BBD)", statutoryRef: "Sec 44AD/ADA/AE/BBD", status: "ACTIVE" },
			{ clauseNo: "13a-f", title: "Method of Accounting & ICDS Adjustments / Disclosures", statutoryRef: "Sec 145(2)", status: "ACTIVE" },
			{ clauseNo: "14a-b", title: "Closing Stock Valuation & Sec 145A Deviation", statutoryRef: "Sec 145A", status: "ACTIVE" },
			{ clauseNo: "15", title: "Capital Asset Converted into Stock-in-Trade", statutoryRef: "Sec 45(2)", status: "ACTIVE" },
			{ clauseNo: "16", title: "Amounts Not Credited to Profit & Loss Account", statutoryRef: "Sec 28 / 41", status: "ACTIVE" },
			{ clauseNo: "17", title: "Land/Building Transfer Below Stamp Duty Value", statutoryRef: "Sec 43CA / 50C", status: "ACTIVE" },
		],
	},
	{
		groupId: "g2",
		groupTitle: "Group 2: Clauses 18–27 (Depreciation, MSME 43B(h) & Disallowances)",
		clauses: [
			{ clauseNo: "18", title: "Allowable Depreciation u/s 32 (4-Table Block WDV)", statutoryRef: "Sec 32", status: "ACTIVE" },
			{ clauseNo: "19", title: "Amounts Admissible u/s 32AC–35E", statutoryRef: "Sec 35 / 35AD", status: "ACTIVE" },
			{ clauseNo: "20a-b", title: "Bonus/Commission & Employee PF/ESI Due-Date Tracking", statutoryRef: "Sec 36(1)(ii)/(va)", status: "ACTIVE" },
			{ clauseNo: "21a-i", title: "Disallowances (Capital, 40(a), 40(b), 40A(3), 40A(7), 14A)", statutoryRef: "Sec 37/40/40A/14A", status: "ACTIVE" },
			{ clauseNo: "22", title: "MSME Payables & Sec 43B(h) (4-Part Breakdown)", statutoryRef: "Sec 23 MSMED / Sec 43B(h)", status: "ACTIVE" },
			{ clauseNo: "23", title: "Payments to Related Persons / Specified Concerns", statutoryRef: "Sec 40A(2)(b)", status: "ACTIVE" },
			{ clauseNo: "24", title: "Deemed Profits u/s 32AC / 33AB / 33ABA", statutoryRef: "Sec 33AB", status: "ACTIVE" },
			{ clauseNo: "25", title: "Profits Chargeable to Tax u/s 41", statutoryRef: "Sec 41", status: "ACTIVE" },
			{ clauseNo: "26", title: "Sums Referred to in Section 43B (Paid vs Unpaid)", statutoryRef: "Sec 43B", status: "ACTIVE" },
			{ clauseNo: "27a-b", title: "CENVAT / GST ITC Treatment & Prior Period Items", statutoryRef: "Form 3CD Cl. 27", status: "ACTIVE" },
		],
	},
	{
		groupId: "g3",
		groupTitle: "Group 3: Clauses 28–32 (Cash Transactions 269SS/ST/T & Losses)",
		clauses: [
			{ clauseNo: "28", title: "Receipt of Shares Without/Inadequate Consideration", statutoryRef: "Sec 56(2)(viia)", status: "OMITTED", statusNote: "Omitted from A.Y. 2025-26 onwards" },
			{ clauseNo: "29", title: "Issue of Shares Exceeding Fair Market Value", statutoryRef: "Sec 56(2)(viib)", status: "OMITTED", statusNote: "Omitted from A.Y. 2025-26 onwards" },
			{ clauseNo: "29A", title: "Advance Forfeited on Capital Asset Transfer", statutoryRef: "Sec 56(2)(ix)", status: "ACTIVE" },
			{ clauseNo: "29B", title: "Income Referred to in Sec 56(2)(x)", statutoryRef: "Sec 56(2)(x)", status: "ACTIVE" },
			{ clauseNo: "30", title: "Amount Borrowed/Repaid on Hundi", statutoryRef: "Sec 69D", status: "ACTIVE" },
			{ clauseNo: "30A", title: "Primary Transfer Pricing Adjustment", statutoryRef: "Sec 92CE", status: "ACTIVE" },
			{ clauseNo: "30B", title: "Interest Limitation (Excess Interest)", statutoryRef: "Sec 94B", status: "ACTIVE" },
			{ clauseNo: "30C", title: "Impermissible Avoidance Arrangement (GAAR)", statutoryRef: "Sec 96 / GAAR", status: "ABEYANCE", statusNote: "Kept in abeyance till 31st March 2026" },
			{ clauseNo: "31a-e", title: "Cash Loans, Receipts & Repayments (269SS/269ST/269T)", statutoryRef: "Sec 269SS/ST/T", status: "ACTIVE" },
			{ clauseNo: "32a-e", title: "Brought-Forward Losses, Sec 79, Sec 73 & Sec 73A", statutoryRef: "Sec 72/73/73A/79", status: "ACTIVE" },
		],
	},
	{
		groupId: "g4",
		groupTitle: "Group 4: Clauses 33–44 (TDS/TCS, Buyback 36B, Ratios & GST Breakup)",
		clauses: [
			{ clauseNo: "33", title: "Chapter VI-A / Sec 10A / 10AA Deductions", statutoryRef: "Ch. VI-A", status: "ACTIVE" },
			{ clauseNo: "34a-c", title: "TDS/TCS Compliance, Returns & Sec 201(1A)/206C(7) Interest", statutoryRef: "Ch. XVII-B/BB", status: "ACTIVE" },
			{ clauseNo: "35a-b", title: "Quantitative Details (Trading & Manufacturing)", statutoryRef: "Form 3CD Cl. 35", status: "ACTIVE" },
			{ clauseNo: "36A", title: "Deemed Dividend u/s 2(22)(e)", statutoryRef: "Sec 2(22)(e)", status: "ACTIVE" },
			{ clauseNo: "36B", title: "Share Buyback Deemed Dividend (Finance Act 2024)", statutoryRef: "Sec 2(22)(f)", status: "ACTIVE" },
			{ clauseNo: "37-39", title: "Cost Audit, Excise & Service Tax Audit Reports", statutoryRef: "Form 3CD Cl. 37–39", status: "ACTIVE" },
			{ clauseNo: "40", title: "Turnover, Gross Profit, Net Profit & Stock Ratios", statutoryRef: "Form 3CD Cl. 40", status: "ACTIVE" },
			{ clauseNo: "41", title: "Demands / Refunds Under Other Tax Laws", statutoryRef: "Form 3CD Cl. 41", status: "ACTIVE" },
			{ clauseNo: "42", title: "Statement Furnishing (Form 61 / 61A / 61B)", statutoryRef: "Sec 285BA", status: "ACTIVE" },
			{ clauseNo: "43", title: "Country-by-Country Report (CbCR)", statutoryRef: "Sec 286", status: "ACTIVE" },
			{ clauseNo: "44", title: "Break-up of Total Expenditure (GST Registered vs Unregistered)", statutoryRef: "Form 3CD Cl. 44", status: "ABEYANCE_NOTE", statusNote: "Confirm current CBDT reporting applicability prior to filing" },
		],
	},
];

// ── 2. Trial Balance Parser & Dual Mapping ──────────────────────────────────

export type Schedule3Group =
	| "capital"
	| "reserves"
	| "lt_borrowings"
	| "st_borrowings"
	| "trade_payables"
	| "other_liabilities"
	| "ppe_intangibles"
	| "investments"
	| "inventories"
	| "trade_receivables"
	| "cash_bank"
	| "other_assets"
	| "revenue_ops"
	| "other_income"
	| "cogs_purchases"
	| "employee_benefits"
	| "finance_costs"
	| "depreciation"
	| "other_expenses";

export interface TrialBalanceLedgerRow {
	id: string;
	ledgerName: string;
	sourceGroup?: string;
	cyAmount: number; // positive number
	pyAmount: number;
	side: "DR" | "CR";
	schedule3Group: Schedule3Group;
	itrPartALine: string;
	panIfBadDebtGe1L?: string;
}

function splitCsv(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let inQuote = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') inQuote = !inQuote;
		else if (ch === "," && !inQuote) {
			out.push(cur.trim());
			cur = "";
		} else cur += ch;
	}
	out.push(cur.trim());
	return out;
}

/**
 * Infers Schedule III note group and ITR-3 Part A line from a Trial Balance ledger name/group.
 */
export function autoMapLedger(
	ledgerName: string,
	sourceGroup = "",
	side: "DR" | "CR" = "DR",
): { schedule3Group: Schedule3Group; itrPartALine: string } {
	const t = `${ledgerName} ${sourceGroup}`.toLowerCase();
	if (t.includes("capital") && !t.includes("working")) return { schedule3Group: "capital", itrPartALine: "Part A-BS: Proprietor's Capital Account" };
	if (t.includes("reserve") || t.includes("surplus") || t.includes("retained")) return { schedule3Group: "reserves", itrPartALine: "Part A-BS: Reserves & Surplus" };
	if (t.includes("term loan") || t.includes("secured loan") || t.includes("mortgage")) return { schedule3Group: "lt_borrowings", itrPartALine: "Part A-BS: Long-Term Borrowings" };
	if (t.includes("overdraft") || t.includes("cc limit") || t.includes("short term loan") || t.includes("unsecured loan")) return { schedule3Group: "st_borrowings", itrPartALine: "Part A-BS: Short-Term Borrowings" };
	if (t.includes("creditor") || t.includes("payable") || t.includes("msme") || t.includes("vendor")) return { schedule3Group: "trade_payables", itrPartALine: "Part A-BS: Sundry Creditors" };
	if (t.includes("fixed asset") || t.includes("computer") || t.includes("machinery") || t.includes("furniture") || t.includes("vehicle") || t.includes("building")) return { schedule3Group: "ppe_intangibles", itrPartALine: "Part A-BS: Fixed Assets (PPE)" };
	if (t.includes("inventory") || t.includes("stock")) return { schedule3Group: "inventories", itrPartALine: "Part A-BS: Inventories (Line 17)" };
	if (t.includes("debtor") || t.includes("receivable")) return { schedule3Group: "trade_receivables", itrPartALine: "Part A-BS: Sundry Debtors" };
	if (t.includes("bank") || t.includes("cash") || t.includes("petty")) return { schedule3Group: "cash_bank", itrPartALine: "Part A-BS: Cash & Bank Balances" };
	if (t.includes("investment") || t.includes("fd ") || t.includes("mutual fund")) return { schedule3Group: "investments", itrPartALine: "Part A-BS: Investments" };
	if (t.includes("sale") || t.includes("revenue") || t.includes("turnover") || t.includes("service fee") || t.includes("consulting")) return { schedule3Group: "revenue_ops", itrPartALine: "Part A-P&L: Revenue from Operations (Line 13)" };
	if (t.includes("dividend") || t.includes("interest income") || t.includes("other income")) return { schedule3Group: "other_income", itrPartALine: "Part A-P&L: Other Income (Line 14)" };
	if (t.includes("purchase") || t.includes("raw material") || t.includes("freight") || t.includes("direct")) return { schedule3Group: "cogs_purchases", itrPartALine: "Part A-Trading: Purchases / Direct Exp." };
	if (t.includes("salary") || t.includes("wages") || t.includes("pf ") || t.includes("esi") || t.includes("staff")) return { schedule3Group: "employee_benefits", itrPartALine: "Part A-P&L: Employee Benefit Expenses (Line 22)" };
	if (t.includes("interest exp") || t.includes("finance cost") || t.includes("bank charge")) return { schedule3Group: "finance_costs", itrPartALine: "Part A-P&L: Interest & Finance Costs (Line 51)" };
	if (t.includes("deprec") || t.includes("amort")) return { schedule3Group: "depreciation", itrPartALine: "Part A-P&L: Depreciation & Amortisation (Line 52)" };
	if (t.includes("bad debt")) return { schedule3Group: "other_expenses", itrPartALine: "Part A-P&L: Bad Debts (Line 47)" };
	if (t.includes("audit fee")) return { schedule3Group: "other_expenses", itrPartALine: "Part A-P&L: Audit Fees (Line 43)" };
	if (t.includes("rent")) return { schedule3Group: "other_expenses", itrPartALine: "Part A-P&L: Rent (Line 24)" };
	if (side === "CR") return { schedule3Group: "other_liabilities", itrPartALine: "Part A-BS: Other Current Liabilities" };
	return { schedule3Group: "other_expenses", itrPartALine: "Part A-P&L: Other Expenses (Line 46)" };
}

export async function parseTrialBalanceFile(
	buffer: Buffer,
	fileName: string,
): Promise<TrialBalanceLedgerRow[]> {
	const lower = fileName.toLowerCase();
	let rawObjects: Array<Record<string, unknown>> = [];

	if (lower.endsWith(".json")) {
		const parsed = JSON.parse(buffer.toString("utf-8"));
		rawObjects = Array.isArray(parsed)
			? parsed
			: Array.isArray(parsed.ledgers)
				? parsed.ledgers
				: Array.isArray(parsed.trialBalance)
					? parsed.trialBalance
					: [];
	} else if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
		const ExcelJS = await import("exceljs");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(buffer as unknown as ArrayBuffer);
		const sheet = wb.worksheets[0];
		if (sheet) {
			let headers: string[] = [];
			sheet.eachRow((row, rowNumber) => {
				const vals = row.values as unknown[];
				const cells = vals.slice(1).map((v) => String(v ?? "").trim());
				if (rowNumber === 1) headers = cells.map((h) => h.toLowerCase());
				else if (cells.some((c) => c.length > 0)) {
					const obj: Record<string, unknown> = {};
					headers.forEach((h, i) => {
						obj[h] = cells[i] || "";
					});
					rawObjects.push(obj);
				}
			});
		}
	} else {
		const lines = buffer
			.toString("utf-8")
			.split(/\r?\n/)
			.filter((l) => l.trim().length > 0);
		if (lines.length > 1) {
			const headers = splitCsv(lines[0]).map((h) => h.toLowerCase());
			rawObjects = lines.slice(1).map((line) => {
				const cells = splitCsv(line);
				const obj: Record<string, unknown> = {};
				headers.forEach((h, i) => {
					obj[h] = cells[i] || "";
				});
				return obj;
			});
		}
	}

	const pick = (r: Record<string, unknown>, keys: string[]) => {
		for (const k of keys) {
			for (const rk of Object.keys(r)) {
				if (rk.toLowerCase().includes(k)) return r[rk];
			}
		}
		return "";
	};

	return rawObjects.slice(0, 500).map((r, idx) => {
		const ledgerName = String(pick(r, ["ledger", "name", "account", "particular"]) || `Ledger ${idx + 1}`).trim();
		const sourceGroup = String(pick(r, ["group", "category", "head"]) || "").trim();
		const cyRaw = pick(r, ["cy", "current", "closing", "amount", "debit"]);
		const pyRaw = pick(r, ["py", "prev", "opening"]);
		const sideRaw = String(pick(r, ["side", "dr", "type"]) || "").toUpperCase();
		const side: "DR" | "CR" = sideRaw.includes("CR") || sideRaw.includes("CREDIT") ? "CR" : "DR";
		const mapped = autoMapLedger(ledgerName, sourceGroup, side);

		return {
			id: `tb_${idx + 1}`,
			ledgerName,
			sourceGroup,
			cyAmount: Math.abs(n(cyRaw)),
			pyAmount: Math.abs(n(pyRaw)),
			side,
			schedule3Group: mapped.schedule3Group,
			itrPartALine: mapped.itrPartALine,
		};
	});
}

// ── 3. Dual Financial Statements (Schedule III & ITR-3 Part A) ──────────────

export function computeDualFinancialStatements(ledgers: TrialBalanceLedgerRow[]) {
	const sumGroup = (groups: Schedule3Group[], field: "cyAmount" | "pyAmount") =>
		ledgers
			.filter((l) => groups.includes(l.schedule3Group))
			.reduce((s, l) => s + n(l[field]), 0);

	const liabGroups: Schedule3Group[] = [
		"capital",
		"reserves",
		"lt_borrowings",
		"st_borrowings",
		"trade_payables",
		"other_liabilities",
	];
	const assetGroups: Schedule3Group[] = [
		"ppe_intangibles",
		"investments",
		"inventories",
		"trade_receivables",
		"cash_bank",
		"other_assets",
	];

	const cyEquityLiab = sumGroup(liabGroups, "cyAmount");
	const pyEquityLiab = sumGroup(liabGroups, "pyAmount");
	const cyAssets = sumGroup(assetGroups, "cyAmount");
	const pyAssets = sumGroup(assetGroups, "pyAmount");

	const cyRevenue = sumGroup(["revenue_ops"], "cyAmount");
	const pyRevenue = sumGroup(["revenue_ops"], "pyAmount");
	const cyOtherInc = sumGroup(["other_income"], "cyAmount");
	const pyOtherInc = sumGroup(["other_income"], "pyAmount");
	const cyPurchases = sumGroup(["cogs_purchases"], "cyAmount");
	const pyPurchases = sumGroup(["cogs_purchases"], "pyAmount");
	const cyEmp = sumGroup(["employee_benefits"], "cyAmount");
	const pyEmp = sumGroup(["employee_benefits"], "pyAmount");
	const cyFin = sumGroup(["finance_costs"], "cyAmount");
	const pyFin = sumGroup(["finance_costs"], "pyAmount");
	const cyDep = sumGroup(["depreciation"], "cyAmount");
	const pyDep = sumGroup(["depreciation"], "pyAmount");
	const cyOtherExp = sumGroup(["other_expenses"], "cyAmount");
	const pyOtherExp = sumGroup(["other_expenses"], "pyAmount");

	const cyGrossProfit = cyRevenue - cyPurchases;
	const pyGrossProfit = pyRevenue - pyPurchases;
	const cyTotalExpenses = cyPurchases + cyEmp + cyFin + cyDep + cyOtherExp;
	const pyTotalExpenses = pyPurchases + pyEmp + pyFin + pyDep + pyOtherExp;
	const cyNetProfit = cyRevenue + cyOtherInc - cyTotalExpenses;
	const pyNetProfit = pyRevenue + pyOtherInc - pyTotalExpenses;

	const badDebtsGe1L = ledgers.filter(
		(l) =>
			l.itrPartALine.toLowerCase().includes("bad debt") && l.cyAmount >= 100000,
	);

	return {
		schedule3: {
			liabilities: {
				capital: sumGroup(["capital"], "cyAmount"),
				reserves: sumGroup(["reserves"], "cyAmount"),
				ltBorrowings: sumGroup(["lt_borrowings"], "cyAmount"),
				stBorrowings: sumGroup(["st_borrowings"], "cyAmount"),
				tradePayables: sumGroup(["trade_payables"], "cyAmount"),
				otherLiabilities: sumGroup(["other_liabilities"], "cyAmount"),
				totalCy: cyEquityLiab,
				totalPy: pyEquityLiab,
			},
			assets: {
				ppeIntangibles: sumGroup(["ppe_intangibles"], "cyAmount"),
				investments: sumGroup(["investments"], "cyAmount"),
				inventories: sumGroup(["inventories"], "cyAmount"),
				tradeReceivables: sumGroup(["trade_receivables"], "cyAmount"),
				cashBank: sumGroup(["cash_bank"], "cyAmount"),
				otherAssets: sumGroup(["other_assets"], "cyAmount"),
				totalCy: cyAssets,
				totalPy: pyAssets,
			},
			cyBalanceSheetDiff: cyAssets - cyEquityLiab,
			pyBalanceSheetDiff: pyAssets - pyEquityLiab,
			pnl: {
				revenueFromOpsCy: cyRevenue,
				revenueFromOpsPy: pyRevenue,
				otherIncomeCy: cyOtherInc,
				otherIncomePy: pyOtherInc,
				cogsPurchasesCy: cyPurchases,
				employeeBenefitsCy: cyEmp,
				financeCostsCy: cyFin,
				depreciationCy: cyDep,
				otherExpensesCy: cyOtherExp,
				netProfitCy: cyNetProfit,
				netProfitPy: pyNetProfit,
			},
		},
		itrPartA: {
			manufacturing: { rawMaterialConsumed: cyPurchases, factoryOverheads: 0 },
			trading: {
				sales: cyRevenue,
				purchases: cyPurchases,
				closingStock: sumGroup(["inventories"], "cyAmount"),
				grossProfitCy: cyGrossProfit,
				grossProfitPy: pyGrossProfit,
			},
			profitAndLoss: {
				totalIncomeCy: cyRevenue + cyOtherInc,
				totalIncomePy: pyRevenue + pyOtherInc,
				totalExpensesCy: cyTotalExpenses,
				totalExpensesPy: pyTotalExpenses,
				netProfitBeforeTaxCy: cyNetProfit,
				netProfitBeforeTaxPy: pyNetProfit,
			},
			notes: {
				capitalAccount: ledgers.filter((l) => l.schedule3Group === "capital"),
				sundryDebtors: ledgers.filter((l) => l.schedule3Group === "trade_receivables"),
				sundryCreditors: ledgers.filter((l) => l.schedule3Group === "trade_payables"),
				badDebtsGe1LRequiringPan: badDebtsGe1L,
			},
		},
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 4. Accounting Policies Generator (AS / Ind AS) ──────────────────────────

export function generateAccountingPolicies(params: {
	framework: "AS" | "INDAS";
	responseStyle: "concise" | "detailed";
	assesseeName?: string;
	businessNature?: string;
}) {
	const name = params.assesseeName || "the Entity";
	const fwLabel =
		params.framework === "INDAS"
			? "Indian Accounting Standards (Ind AS)"
			: "ICAI Accounting Standards (AS) for Non-Corporate Entities";
	const detailed = params.responseStyle === "detailed";

	return {
		framework: params.framework,
		responseStyle: params.responseStyle,
		sections: [
			{
				heading: "1. Basis of Preparation",
				body: detailed
					? `The financial statements of ${name} have been prepared on the accrual basis under the historical cost convention in accordance with ${fwLabel} and the requirements of the Income-tax Act, 1961 / 2025 for Tax Audit reporting.`
					: `Prepared on accrual basis at historical cost under ${fwLabel}.`,
			},
			{
				heading: "2. Revenue Recognition",
				body: detailed
					? `Revenue from ${params.businessNature || "operations"} is recognized net of indirect taxes (GST) and trade discounts when control/significant risks and rewards transfer to the buyer or services are rendered with reasonable certainty of collection.`
					: "Revenue recognized net of GST when goods are delivered or services rendered.",
			},
			{
				heading: "3. Property, Plant & Equipment & Depreciation",
				body: detailed
					? "Fixed assets are stated at cost less accumulated depreciation. Depreciation for income-tax computation is claimed on block WDV basis under Section 32 (full rate if put to use ≥180 days, half rate if <180 days), excluding goodwill."
					: "Stated at cost less depreciation; Sec 32 block WDV applied for tax.",
			},
			{
				heading: "4. Inventories",
				body: "Inventories are valued at lower of cost and net realizable value, with disclosures adjusted per Section 145A / ICDS II where applicable.",
			},
			{
				heading: "5. MSME Payables (Section 43B(h))",
				body: "Dues to Micro and Small Enterprises are tracked by agreed credit period (max 45 days u/s 15 of MSMED Act) for Form 3CD Clause 22 disclosure.",
			},
			{
				heading: "6. Taxes on Income & Provisions",
				body: "Current tax is recognized based on estimated taxable income under the opted tax regime (New/Old). Contingent liabilities are disclosed where outflow is possible but not probable.",
			},
		],
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 5. Clause 40 Ratios from Financial Statements ───────────────────────────

export function computeClause40RatiosFromFS(fs: ReturnType<typeof computeDualFinancialStatements>) {
	const revCy = fs.schedule3.pnl.revenueFromOpsCy;
	const revPy = fs.schedule3.pnl.revenueFromOpsPy;
	const gpCy = fs.itrPartA.trading.grossProfitCy;
	const gpPy = fs.itrPartA.trading.grossProfitPy;
	const npCy = fs.schedule3.pnl.netProfitCy;
	const npPy = fs.schedule3.pnl.netProfitPy;
	const stockCy = fs.schedule3.assets.inventories;

	const pct = (numVal: number, denVal: number) =>
		denVal > 0 ? r2((numVal / denVal) * 100) : 0;

	return {
		currentYear: {
			totalTurnover: revCy,
			grossProfit: gpCy,
			grossProfitRatioPct: pct(gpCy, revCy),
			netProfit: npCy,
			netProfitRatioPct: pct(npCy, revCy),
			stockInTradeTurnoverPct: pct(stockCy, revCy),
		},
		previousYear: {
			totalTurnover: revPy,
			grossProfit: gpPy,
			grossProfitRatioPct: pct(gpPy, revPy),
			netProfit: npPy,
			netProfitRatioPct: pct(npPy, revPy),
		},
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 6. Clause 35 -> Schedule QD Export (20-row cap) ─────────────────────────

export function exportClause35ToScheduleQD(rows: Array<Record<string, unknown>>) {
	const limited = rows.slice(0, SCHEDULE_QD_JSON_ROW_LIMIT);
	return {
		trading: limited,
		totalInputRows: rows.length,
		exportedRows: limited.length,
		truncatedRows: Math.max(0, rows.length - SCHEDULE_QD_JSON_ROW_LIMIT),
		jsonRowLimit: SCHEDULE_QD_JSON_ROW_LIMIT,
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

// ── 7. Form 3CB–3CD Payload, Validator ("Fix before filing") & JSON Builder ─

export interface Form3cb3cdPayload {
	assesseeName: string;
	pan: string;
	assessmentYear: string;
	auditSection?: string;
	form3cb: {
		branchesCount?: number;
		statementType?: "PROFIT_AND_LOSS" | "INCOME_AND_EXPENDITURE";
		headOfficeAddress?: string;
		observations3a?: string;
		auditPeriodFrom?: string;
		auditPeriodTo?: string;
		signingDate?: string;
		auditorName?: string;
		membershipNo?: string;
		firmRegNo?: string;
		udin?: string;
		qualifications?: Array<{ type: string; observation: string }>;
	};
	form3cd: {
		clause4Gstins?: string[];
		clause8Section?: string;
		clause10aNature?: string;
		clause12Presumptive?: number;
		clause18Depreciation?: number;
		clause22Msme?: {
			interestInadmissible23: number;
			totalPayableMse15: number;
			paidWithinTime15: number;
			notPaidWithinTimeInadmissible: number;
		};
		clause31CashLoans?: number;
		clause36BBuyback?: number;
		clause40Ratios?: {
			turnover: number;
			gpRatioPct: number;
			npRatioPct: number;
		};
		clause44GstBreakup?: {
			registered: number;
			unregistered: number;
		};
		clausesCompleted?: string[];
	};
}

export interface AuditValidationIssue {
	id: string;
	form: "FORM_3CB" | "FORM_3CD";
	clauseNo: string;
	severity: "BLOCKER" | "WARNING";
	title: string;
	detail: string;
	fixTarget: { tab: "3cb" | "3cd"; groupId?: string; clauseNo?: string; field: string };
}

export function validateForm3CB3CD(payload: Form3cb3cdPayload) {
	const issues: AuditValidationIssue[] = [];
	const f3cb = payload.form3cb || {};
	const f3cd = payload.form3cd || {};

	if (!f3cb.auditorName?.trim() || !f3cb.membershipNo?.trim()) {
		issues.push({
			id: "3cb_auditor",
			form: "FORM_3CB",
			clauseNo: "Auditor",
			severity: "BLOCKER",
			title: "Auditor Name & ICAI Membership No. required",
			detail: "Select or enter practicing CA details linked to your Auditor Master.",
			fixTarget: { tab: "3cb", field: "auditorName" },
		});
	}
	if (!f3cb.signingDate?.trim()) {
		issues.push({
			id: "3cb_signing_date",
			form: "FORM_3CB",
			clauseNo: "Date",
			severity: "BLOCKER",
			title: "Date of Audit Report Signing missing",
			detail: "Statutory signing date is mandatory before generating Form 3CB-3CD JSON.",
			fixTarget: { tab: "3cb", field: "signingDate" },
		});
	}
	if (!f3cb.udin?.trim()) {
		issues.push({
			id: "3cb_udin",
			form: "FORM_3CB",
			clauseNo: "UDIN",
			severity: "WARNING",
			title: "ICAI UDIN not entered yet",
			detail: "Remember to update the 18-digit UDIN within 60 days of signing.",
			fixTarget: { tab: "3cb", field: "udin" },
		});
	}

	if (!f3cd.clause10aNature?.trim()) {
		issues.push({
			id: "3cd_10a",
			form: "FORM_3CD",
			clauseNo: "10a",
			severity: "BLOCKER",
			title: "Clause 10(a): Nature of Business missing",
			detail: "Import nature of business from Trial Balance or enter CBDT code.",
			fixTarget: { tab: "3cd", groupId: "g1", clauseNo: "10a", field: "clause10aNature" },
		});
	}
	if (!f3cd.clause40Ratios || f3cd.clause40Ratios.turnover <= 0) {
		issues.push({
			id: "3cd_40",
			form: "FORM_3CD",
			clauseNo: "40",
			severity: "WARNING",
			title: "Clause 40: Financial ratios not populated",
			detail: "Use 'Import from FS' inside Group 4 to auto-calculate GP/NP ratios.",
			fixTarget: { tab: "3cd", groupId: "g4", clauseNo: "40", field: "clause40Ratios" },
		});
	}
	if (
		f3cd.clause22Msme &&
		f3cd.clause22Msme.notPaidWithinTimeInadmissible > 0
	) {
		issues.push({
			id: "3cd_22_msme",
			form: "FORM_3CD",
			clauseNo: "22",
			severity: "WARNING",
			title: "Clause 22: MSME Sec 43B(h) disallowance flagged",
			detail: `₹${f3cd.clause22Msme.notPaidWithinTimeInadmissible.toLocaleString("en-IN")} unpaid beyond Sec 15 limit — verify Schedule BP add-back.`,
			fixTarget: { tab: "3cd", groupId: "g2", clauseNo: "22", field: "clause22Msme" },
		});
	}

	const blockerCount = issues.filter((i) => i.severity === "BLOCKER").length;
	const form3cbBlockers = issues.filter((i) => i.form === "FORM_3CB" && i.severity === "BLOCKER").length;
	const form3cdTotal = 37; // Active clauses excluding omitted 28/29
	const completedClauses = new Set(f3cd.clausesCompleted || []);
	if (f3cd.clause10aNature?.trim()) completedClauses.add("10a");
	if (f3cd.clause18Depreciation !== undefined) completedClauses.add("18");
	if (f3cd.clause22Msme) completedClauses.add("22");
	if (f3cd.clause40Ratios && f3cd.clause40Ratios.turnover > 0) completedClauses.add("40");

	return {
		reasonFor3cb3cd: `Form 3CB-3CD applies to non-corporate assessees (Proprietorship / Firm / LLP) required to get accounts audited u/s ${f3cd.clause8Section || "44AB"}.`,
		form3cbCompleted: Math.max(0, 2 - form3cbBlockers),
		form3cbTotal: 2,
		form3cdCompleted: Math.min(form3cdTotal, completedClauses.size),
		form3cdTotal,
		blockerCount,
		warningCount: issues.length - blockerCount,
		canSubmitOrDownloadJson: blockerCount === 0,
		issues,
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}

export function buildForm3cb3cdJson(payload: Form3cb3cdPayload) {
	const core = {
		CreationInfo: {
			SWVersionNo: "1.0",
			SoftwareVendor: "FintekPro Digital Platform",
			EngineVersion: TAX_AUDIT_3CD_ENGINE_VERSION,
			JSONCreationDate: isoNow().slice(0, 10),
		},
		AssessmentYear: payload.assessmentYear,
		Assessee: {
			Name: payload.assesseeName,
			PAN: String(payload.pan || "").toUpperCase(),
		},
		Form3CB: {
			BranchesCount: n(payload.form3cb?.branchesCount),
			StatementType: payload.form3cb?.statementType || "PROFIT_AND_LOSS",
			HeadOfficeAddress: payload.form3cb?.headOfficeAddress || "",
			Observations3a: (payload.form3cb?.observations3a || "").slice(0, 2000),
			AuditPeriodFrom: payload.form3cb?.auditPeriodFrom || "",
			AuditPeriodTo: payload.form3cb?.auditPeriodTo || "",
			SigningDate: payload.form3cb?.signingDate || "",
			Auditor: {
				Name: payload.form3cb?.auditorName || "",
				MembershipNo: payload.form3cb?.membershipNo || "",
				FirmRegNo: payload.form3cb?.firmRegNo || "",
				UDIN: payload.form3cb?.udin || "",
			},
			Qualifications: (payload.form3cb?.qualifications || []).map((q) => ({
				Type: q.type,
				Observation: (q.observation || "").slice(0, 1000),
			})),
		},
		Form3CD: {
			Clause4_GSTINs: payload.form3cd?.clause4Gstins || [],
			Clause8_Section: payload.form3cd?.clause8Section || "44AB(a)",
			Clause10a_NatureOfBusiness: payload.form3cd?.clause10aNature || "",
			Clause12_PresumptiveProfits: n(payload.form3cd?.clause12Presumptive),
			Clause18_AllowableDepreciation: n(payload.form3cd?.clause18Depreciation),
			Clause22_MSME_43Bh: {
				InterestInadmissibleSec23: n(payload.form3cd?.clause22Msme?.interestInadmissible23),
				TotalPayableMseSec15: n(payload.form3cd?.clause22Msme?.totalPayableMse15),
				PaidWithinTimeSec15: n(payload.form3cd?.clause22Msme?.paidWithinTime15),
				NotPaidWithinTimeInadmissible: n(payload.form3cd?.clause22Msme?.notPaidWithinTimeInadmissible),
			},
			Clause28_29_Status: "OMITTED_FROM_AY_2025_26",
			Clause30C_GAAR_Status: "ABEYANCE_TILL_2026_03_31",
			Clause31_CashTransactions: n(payload.form3cd?.clause31CashLoans),
			Clause36B_BuybackDeemedDividend: n(payload.form3cd?.clause36BBuyback),
			Clause40_Ratios: payload.form3cd?.clause40Ratios || { turnover: 0, gpRatioPct: 0, npRatioPct: 0 },
			Clause44_GSTExpenditureBreakup: payload.form3cd?.clause44GstBreakup || { registered: 0, unregistered: 0 },
		},
	};
	const digest = createHash("sha256").update(JSON.stringify(core)).digest("hex");
	return {
		payload: { Form3CB3CD: { ...core, Digest: digest } },
		fileName: `Form3CB3CD_${String(payload.pan || "ASSESSEE").toUpperCase()}_${payload.assessmentYear}.json`,
		digest,
		engine_version: TAX_AUDIT_3CD_ENGINE_VERSION,
		calculation_timestamp: isoNow(),
	};
}
