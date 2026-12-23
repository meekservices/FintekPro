import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import {
	FORM_3CD_CLAUSE_GROUPS,
	buildForm3cb3cdJson,
	computeClause40RatiosFromFS,
	computeDualFinancialStatements,
	exportClause35ToScheduleQD,
	generateAccountingPolicies,
	parseTrialBalanceFile,
	validateForm3CB3CD,
} from "../core/tax-audit-3cd-engine";
import {
	renderForm3cdDocx,
	renderForm3cdPdf,
} from "../core/tax-audit-exporter";

describe("P2 Tax Audit (Form 3CB-3CD), Trial Balance & Dual Financial Statements", () => {
	it("includes AY 2026-27 44-clause catalog with omitted Cl. 28/29, abeyance Cl. 30C, and Cl. 36B", () => {
		const allClauses = FORM_3CD_CLAUSE_GROUPS.flatMap((g) => g.clauses);
		expect(FORM_3CD_CLAUSE_GROUPS.length).toBe(4);
		expect(allClauses.find((c) => c.clauseNo === "28")?.status).toBe("OMITTED");
		expect(allClauses.find((c) => c.clauseNo === "29")?.status).toBe("OMITTED");
		expect(allClauses.find((c) => c.clauseNo === "30C")?.status).toBe("ABEYANCE");
		expect(allClauses.find((c) => c.clauseNo === "36B")?.status).toBe("ACTIVE");
	});

	it("parses Trial Balance CSV, computes Dual FS with live BS diff, bad debt flag & Clause 40 ratios", async () => {
		const csv = [
			"Ledger,Group,CY,PY,Side",
			"Capital Account,Equity,500000,400000,CR",
			"Sundry Creditors,Payables,100000,80000,CR",
			"Cash & Bank,Assets,600000,480000,DR",
			"Consulting Revenue,Income,1000000,800000,CR",
			"Direct Purchases,Expense,400000,320000,DR",
			"Salary Expense,Expense,200000,150000,DR",
			"Bad Debts Written Off,Expense,125000,0,DR",
		].join("\n");

		const ledgers = await parseTrialBalanceFile(Buffer.from(csv, "utf-8"), "tb.csv");
		expect(ledgers.length).toBe(7);

		const fs = computeDualFinancialStatements(ledgers);
		expect(fs.schedule3.cyBalanceSheetDiff).toBe(0);
		expect(fs.schedule3.pyBalanceSheetDiff).toBe(0);
		expect(fs.itrPartA.trading.grossProfitCy).toBe(600000);
		expect(fs.itrPartA.notes.badDebtsGe1LRequiringPan.length).toBe(1);

		const ratios = computeClause40RatiosFromFS(fs);
		expect(ratios.currentYear.totalTurnover).toBe(1000000);
		expect(ratios.currentYear.grossProfitRatioPct).toBe(60);
	});

	it("generates AS and Ind AS accounting policies deterministically", () => {
		const asPol = generateAccountingPolicies({ framework: "AS", responseStyle: "detailed", assesseeName: "Acme Consultants" });
		const indPol = generateAccountingPolicies({ framework: "INDAS", responseStyle: "concise", assesseeName: "Acme Consultants" });
		expect(asPol.sections.length).toBe(6);
		expect(asPol.sections[0].body).toContain("ICAI Accounting Standards (AS)");
		expect(indPol.sections[0].body).toContain("Ind AS");
	});

	it("truncates Clause 35 -> Schedule QD strictly at 20 rows", () => {
		const rows = Array.from({ length: 24 }, (_, i) => ({ itemName: `SKU-${i + 1}` }));
		const qd = exportClause35ToScheduleQD(rows);
		expect(qd.exportedRows).toBe(20);
		expect(qd.truncatedRows).toBe(4);
	});

	it("validates Form 3CB-3CD blockers, TO FIX targets, JSON SHA-256 Digest & PDF/DOCX exports", async () => {
		const incomplete = {
			assesseeName: "Test Firm",
			pan: "ABCDE1234F",
			assessmentYear: "2026-27",
			form3cb: {},
			form3cd: {},
		};
		const resBad = validateForm3CB3CD(incomplete);
		expect(resBad.canSubmitOrDownloadJson).toBe(false);
		expect(resBad.blockerCount).toBe(3);

		const complete = {
			assesseeName: "Test Firm",
			pan: "ABCDE1234F",
			assessmentYear: "2026-27",
			form3cb: {
				auditorName: "CA Demo",
				membershipNo: "123456",
				firmRegNo: "001234W",
				signingDate: "2026-09-28",
				udin: "26123456AAAAAA1234",
			},
			form3cd: {
				clause10aNature: "Software Consulting (14001)",
				clause18Depreciation: 70000,
				clause22Msme: {
					interestInadmissible23: 0,
					totalPayableMse15: 150000,
					paidWithinTime15: 100000,
					notPaidWithinTimeInadmissible: 50000,
				},
				clause36BBuyback: 25000,
				clause40Ratios: { turnover: 1000000, gpRatioPct: 60, npRatioPct: 27.5 },
			},
		};
		const resGood = validateForm3CB3CD(complete);
		expect(resGood.canSubmitOrDownloadJson).toBe(true);
		expect(resGood.blockerCount).toBe(0);

		const jsonOut = buildForm3cb3cdJson(complete);
		expect(jsonOut.digest).toMatch(/^[a-f0-9]{64}$/);
		expect((jsonOut.payload as any).Form3CB3CD.Form3CD.Clause22_MSME_43Bh.NotPaidWithinTimeInadmissible).toBe(50000);
		expect((jsonOut.payload as any).Form3CB3CD.Form3CD.Clause36B_BuybackDeemedDividend).toBe(25000);

		const pdfBuf = await renderForm3cdPdf(complete);
		expect(pdfBuf.subarray(0, 5).toString("utf-8")).toBe("%PDF-");

		const docxBuf = renderForm3cdDocx(complete);
		expect(docxBuf.subarray(0, 2).toString("utf-8")).toBe("PK");
		const entries = unzipSync(new Uint8Array(docxBuf));
		expect(strFromU8(entries["word/document.xml"])).toContain("FORM 3CB &amp; FORM 3CD");
	});
});
