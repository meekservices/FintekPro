import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { COST_INFLATION_INDEX } from "../services/tax-regime-config";
import { sandboxITRService } from "../sandbox-itr-service";
import { indianTaxCalculator } from "../services/indian-tax-calculator";
import {
	buildCpcLifecycleTimeline,
	buildStandard24RowComputation,
	computeGranular234BAnd234CSchedules,
	computeReturnVersionDiff,
	computeTaxCreditReconciliation,
	computeThreeColumnAdvanceTaxPlan,
	computeYoYComparison,
	evaluateItrUEligibility,
	getDualActMetadata,
} from "../core/itr-cockpit-engine";
import {
	buildComputationDocumentModel,
	renderComputationDocx,
	renderComputationPdf,
} from "../core/itr-computation-exporter";
import { buildCbdtItrJson } from "../core/cbdt-itr-json-builder";
import { itrCockpitService } from "../services/itr-cockpit-service";

describe("ITR Stabilization, 360° Cockpit Engine & Exporters", () => {
	it("uses official CBDT FY 2025-26 Cost Inflation Index (376) across modules", async () => {
		expect(COST_INFLATION_INDEX["2025-26"]).toBe(376);
		const res = await sandboxITRService.calculateIndexedCost([
			{
				acquisitionCost: 100000,
				acquisitionYear: "2001-02",
				saleYear: "2025-26",
			},
		]);
		expect(res.success).toBe(true);
		expect(res.data.items[0].cii_sale_year).toBe(376);
		expect(res.data.items[0].indexed_cost).toBe(376000);
	});

	it("honors both regime and taxRegime in calculateTaxFromWizard", () => {
		const base = {
			assessmentYear: "2026-27",
			entityType: "individual",
			salaryIncome: 1500000,
			housePropertyIncome: 0,
			capitalGainsSTCG: 0,
			capitalGainsLTCG: 0,
			capitalGainsExemptions: 0,
			businessIncome: 0,
			interestIncome: 0,
			dividendIncome: 0,
			otherIncome: 0,
			section80C: 150000,
			section80D: 25000,
			section80G: 0,
			section80E: 0,
			section80TTA: 0,
			otherDeductions: 0,
			tdsDeducted: 0,
			advanceTaxPaid: 0,
			selfAssessmentTax: 0,
			standardDeduction: 75000,
			professionalTax: 0,
			homeLoanInterest: 0,
		};
		const oldRes = indianTaxCalculator.calculateTaxFromWizard({
			...base,
			taxRegime: "old",
		});
		const newRes = indianTaxCalculator.calculateTaxFromWizard({
			...base,
			taxRegime: "new",
		});
		expect(oldRes.success && newRes.success).toBe(true);
		expect(oldRes.data?.taxLiability).not.toBe(newRes.data?.taxLiability);
	});

	it("applies Sec 234C 12%/36% safe harbors, Sec 234A, Sec 234F, and entity slabs", () => {
		const safeHarborRes = indianTaxCalculator.calculateComprehensive({
			assessmentYear: "2025-26",
			regime: "new",
			entityType: "individual",
			ageCategory: "below_60",
			salary: {
				basicSalary: 2000000,
				dearnessAllowance: 0,
				hraReceived: 0,
				rentPaidPerYear: 0,
				isMetroCity: false,
				specialAllowance: 0,
				ltaReceived: 0,
				employerNps80CCD2: 0,
				otherAllowances: 0,
				perquisites: 0,
				professionalTax: 0,
			},
			taxesPaid: {
				tdsSalary: 0,
				tdsOtherThanSalary: 0,
				tcsDeducted: 0,
				// Gross tax ~2,86,000 => 12% = 34,320; 36% = 1,02,960; 75% = 2,14,500; 100% = 2,86,000
				advanceTaxQ1: 35000,
				advanceTaxQ2: 70000,
				advanceTaxQ3: 110000,
				advanceTaxQ4: 75000,
				selfAssessmentTax: 0,
				monthsLateFiling: 0,
				isBelatedReturn: false,
			},
		});
		expect(safeHarborRes.data.interestSec234C).toBe(0);
		expect(safeHarborRes.data.interestSec234B).toBe(0);

		const lateRes = indianTaxCalculator.calculateComprehensive({
			assessmentYear: "2026-27",
			regime: "new",
			entityType: "individual",
			ageCategory: "below_60",
			salary: {
				basicSalary: 2000000,
				dearnessAllowance: 0,
				hraReceived: 0,
				rentPaidPerYear: 0,
				isMetroCity: false,
				specialAllowance: 0,
				ltaReceived: 0,
				employerNps80CCD2: 0,
				otherAllowances: 0,
				perquisites: 0,
				professionalTax: 0,
			},
			taxesPaid: {
				tdsSalary: 0,
				tdsOtherThanSalary: 0,
				tcsDeducted: 0,
				advanceTaxQ1: 0,
				advanceTaxQ2: 0,
				advanceTaxQ3: 0,
				advanceTaxQ4: 0,
				selfAssessmentTax: 0,
				monthsLateFiling: 2,
				isBelatedReturn: true,
			},
		});
		expect(lateRes.data.interestSec234A).toBeGreaterThan(0);
		expect(lateRes.data.feeSec234F).toBe(5000);

		const firmRes = indianTaxCalculator.calculateComprehensive({
			assessmentYear: "2026-27",
			regime: "new",
			entityType: "partnership_firm",
			ageCategory: "below_60",
			business: {
				netProfit: 1000000,
				presumptiveSection: "none",
				grossReceiptsOrTurnover: 5000000,
			},
		});
		// Firm flat 30% of 10L = 3L + 4% cess = 3,12,000
		expect(firmRes.data.normalSlabTax).toBe(300000);
		expect(firmRes.data.totalTaxLiability).toBe(312000);
	});

	it("allows ITR-1 eligibility for LTCG u/s 112A <= 1.25L without brought-forward losses", () => {
		const eligible = sandboxITRService.getSuitableITRForm(
			{
				salaryIncome: 800000,
				businessIncome: 0,
				capitalGains: 100000,
				ltcg112A: 100000,
				hasBroughtForwardCapitalLoss: false,
				otherIncome: 0,
				interestIncome: 10000,
				rentalIncome: 0,
				dividendIncome: 0,
			} as any,
			"individual",
		);
		expect(eligible.form).toBe("ITR-1");

		const ineligible = sandboxITRService.getSuitableITRForm(
			{
				salaryIncome: 800000,
				businessIncome: 0,
				capitalGains: 200000,
				ltcg112A: 200000,
				otherIncome: 0,
				interestIncome: 10000,
				rentalIncome: 0,
				dividendIncome: 0,
			} as any,
			"individual",
		);
		expect(ineligible.form).toBe("ITR-2");
	});

	it("generates Dual-Act metadata (IT Act 1961 / 2025)", () => {
		const meta27 = getDualActMetadata("2027-28");
		expect(meta27.usesTaxYearTerminology).toBe(true);
		expect(meta27.taxYearLabel).toBe("TY 2026-27");
		expect(meta27.sections.sec234C.act2025).toBe("Sec 425");
		expect(meta27.sections.sec44AD.act2025).toBe("Sec 58");
	});

	it("computes YoY variance, multi-return diff, tax-credit recon, ITR-U window & CPC timeline", () => {
		const cur = {
			assessmentYear: "2026-27",
			salary: 1500000,
			otherSources: 50000,
			tdsTcsTotal: 120000,
			advanceTax: 10000,
			taxPayableOnIncome: 140000,
			cess: 5600,
		};
		const prev = {
			assessmentYear: "2025-26",
			salary: 1200000,
			otherSources: 30000,
			tdsTcsTotal: 90000,
			taxPayableOnIncome: 100000,
			cess: 4000,
		};
		expect(buildStandard24RowComputation(cur).length).toBeGreaterThanOrEqual(24);
		const yoy = computeYoYComparison(cur, prev);
		const salRow = yoy.rows.find((r) => r.key === "salary");
		expect(salRow?.difference).toBe(300000);

		const vDiff = computeReturnVersionDiff({
			original: prev,
			revised: cur,
		});
		expect(vDiff.hasRevised).toBe(true);
		expect(vDiff.incomeVsTaxSeries.length).toBe(2);

		const recon = computeTaxCreditReconciliation(
			{ advanceTax: 10000, tdsBySection: { "192": 120000, "194A": 5000 } },
			{ advanceTax: 10000, tdsBySection: { "192": 120000, "194A": 0 } },
		);
		expect(recon.hasUnclaimedCreditAlert).toBe(true);
		expect(recon.unclaimedDeltaInr).toBe(5000);

		const itru = evaluateItrUEligibility("2025-26", "2026-12-23");
		expect(itru.eligible).toBe(true);
		expect(itru.availableUntil).toBe("2030-03-31");
		expect(itru.additionalTaxRatePercent).toBe(25);

		const timeline = buildCpcLifecycleTimeline({
			filedAt: "2026-07-15T10:00:00Z",
			verifiedAt: "2026-07-15T11:00:00Z",
			processingStartedAt: "2026-07-28T10:00:00Z",
			processedAt: "2026-07-28T18:00:00Z",
			status: "processed",
		});
		expect(timeline[2].elapsedLabel).toBe("same day");
		expect(timeline[3].elapsedLabel).toBe("13 days");
	});

	it("builds granular 234B/234C schedules and 3-column Advance Tax plan", () => {
		const sched = computeGranular234BAnd234CSchedules({
			assessmentYear: "2026-27",
			normalIncomeTax: 200000,
			tdsTcsCredit: 50000,
			advanceTaxPaidByCutoff: { jun15: 0, sep15: 0, dec15: 0, mar15: 0 },
		});
		expect(sched.section234CCutoffs.length).toBe(5);
		expect(sched.totalInterest234C).toBeGreaterThan(0);
		expect(sched.totalInterest234B).toBeGreaterThan(0);

		const plan = computeThreeColumnAdvanceTaxPlan({
			assessmentYear: "2027-28",
			autoFillFromPy: true,
			include234CInterest: true,
			lines: [{ head: "Salary", pyIncome: 1800000, ytdAisIncome: 900000, estimatedIncome: 0 }],
			estimatedTdsTcs: 50000,
			oldRegimeDeductions: 150000,
		});
		expect(plan.resolvedLines[0].estimatedIncome).toBe(1800000);
		expect(plan.dualAct.usesTaxYearTerminology).toBe(true);
		expect(plan.newRegime.installments.length).toBe(4);
	});

	it("exports valid PDF and OOXML DOCX computation documents", async () => {
		const model = buildComputationDocumentModel({
			assesseeName: "Test Taxpayer",
			panMasked: "ABXXX1234F",
			assessmentYear: "2026-27",
			itrForm: "ITR-2",
			taxRegime: "new",
			incomeHeads: {
				grossSalary: 1500000,
				standardDeduction: 75000,
				netSalary: 1425000,
				houseProperty: 0,
				businessProfession: 0,
				capitalGainsStcg: 50000,
				capitalGainsLtcg: 100000,
				otherSources: 25000,
			},
			deductionsChapter6A: [],
			slabBreakdown: [
				{ slabRange: "₹4L–₹8L", ratePercent: 5, taxableAmount: 400000, taxAmount: 20000 },
			],
			specialRateBreakdown: [],
			taxSummary: {
				grossTotalIncome: 1600000,
				totalDeductions: 0,
				totalIncomeRounded288A: 1600000,
				normalSlabTax: 93750,
				specialRateTax: 10000,
				rebate87A: 0,
				surcharge: 0,
				cess: 4150,
				grossTaxLiability: 107900,
				tdsTcsCredit: 80000,
				advanceTaxPaid: 10000,
				selfAssessmentTaxPaid: 0,
				interest234A: 0,
				interest234B: 0,
				interest234C: 0,
				fee234F: 0,
				netTaxPayable: 17900,
				netRefundDue: 0,
			},
		});

		const pdfBuf = await renderComputationPdf(model, { mode: "main", fontSize: "md" });
		expect(pdfBuf.subarray(0, 5).toString("utf-8")).toBe("%PDF-");

		const docxBuf = renderComputationDocx(model, { mode: "main", fontSize: "md" });
		expect(docxBuf.subarray(0, 2).toString("utf-8")).toBe("PK");
		const entries = unzipSync(new Uint8Array(docxBuf));
		expect(entries["word/document.xml"]).toBeDefined();
		const docXml = strFromU8(entries["word/document.xml"]);
		expect(docXml).toContain("COMPUTATION OF TOTAL INCOME");
		expect(docXml).toContain("Test Taxpayer");
	});

	it("builds deterministic CBDT-aligned ITR JSON with SHA-256 Digest and signatory capacity", () => {
		const out = buildCbdtItrJson({
			pan: "ABCDE1234F",
			assessmentYear: "2026-27",
			itrForm: "ITR-2",
			name: "Test Taxpayer",
			taxRegime: "new",
			signatoryCapacity: "Representative",
			data: {
				salaryDetails: { grossSalary: 1400000, standardDeduction: 75000 },
				capitalGainsDetails: { shortTermGains: 25000, longTermGains: 150000 },
			},
		});
		const jsonText = JSON.stringify(out.payload);
		expect(jsonText).not.toContain("Aboression");
		expect(out.digest).toMatch(/^[a-f0-9]{64}$/);
		const formNode = (out.payload as any).ITR["ITR-2"];
		expect(formNode.Verification.Capacity).toBe("Representative");
		expect(formNode.ScheduleCG.AccruOrRecOfCG).toBeDefined();
		expect(formNode.Digest).toBe(out.digest);
	});

	it("auto-hydrates statutory tax and slab breakdown in buildComputationPreview when taxSummary is zeroed", () => {
		const model = itrCockpitService.buildComputationPreview({
			assesseeName: "Salaried Taxpayer",
			panMasked: "ABXXX9876C",
			assessmentYear: "2026-27",
			itrForm: "ITR-1",
			taxRegime: "new",
			incomeHeads: {
				grossSalary: 1500000,
				standardDeduction: 75000,
				netSalary: 1425000,
				houseProperty: 0,
				businessProfession: 0,
				capitalGainsStcg: 0,
				capitalGainsLtcg: 0,
				otherSources: 0,
			},
			deductionsChapter6A: [],
			slabBreakdown: [],
			specialRateBreakdown: [],
			taxSummary: {
				grossTotalIncome: 1425000,
				totalDeductions: 0,
				totalIncomeRounded288A: 1425000,
				normalSlabTax: 0,
				specialRateTax: 0,
				rebate87A: 0,
				surcharge: 0,
				cess: 0,
				grossTaxLiability: 0,
				tdsTcsCredit: 50000,
				advanceTaxPaid: 0,
				selfAssessmentTaxPaid: 0,
				interest234A: 0,
				interest234B: 0,
				interest234C: 0,
				fee234F: 0,
				netTaxPayable: 0,
				netRefundDue: 0,
			},
		});
		expect(model.slabBreakdown.length).toBeGreaterThan(0);
		expect(model.taxSummary.normalSlabTax).toBeGreaterThan(0);
		expect(model.taxSummary.grossTaxLiability).toBeGreaterThan(0);
		expect(model.taxSummary.netTaxPayable).toBeGreaterThan(0);
	});
});
