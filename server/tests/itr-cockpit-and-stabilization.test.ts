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
	evaluateSelfEmployedCompliance,
	getDualActMetadata,
} from "../core/itr-cockpit-engine";
import {
	buildComputationDocumentModel,
	renderComputationDocx,
	renderComputationPdf,
} from "../core/itr-computation-exporter";
import { buildCbdtItrJson } from "../core/cbdt-itr-json-builder";
import { itrCockpitService } from "../services/itr-cockpit-service";
import {
	computeSec32DepreciationSchedule,
	computeVdaSchedule115BBH,
	consolidateScheduleBP,
	getBlankBrokerPnlCsvTemplate,
	parseDomesticBrokerPnl,
	reconcileGstVsAisTurnover,
	validateScheduleQD,
} from "../core/itr-self-employed-engine";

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

	it("supports self-employed 44AD/44ADA deemed profit, Sec 211(1)(b) single Mar 15 rule, 80GG & 80CCD(1)", () => {
		const res44AD = indianTaxCalculator.calculateComprehensive({
			assessmentYear: "2026-27",
			regime: "new",
			entityType: "individual",
			ageCategory: "below_60",
			business: {
				netProfit: 0,
				presumptiveSection: "44AD",
				grossReceiptsOrTurnover: 25000000, // ₹2.5 Cr digital => 6% = ₹15,00,000
				digitalReceiptsPercent: 100,
			},
			taxesPaid: {
				tdsSalary: 0,
				tdsOtherThanSalary: 0,
				tcsDeducted: 0,
				advanceTaxQ1: 0,
				advanceTaxQ2: 0,
				advanceTaxQ3: 0,
				advanceTaxQ4: 150000, // Single Mar 15 payment covers full liability
				selfAssessmentTax: 0,
			},
		});
		expect(res44AD.data.netBusinessIncome).toBe(1500000);
		expect(res44AD.data.salaryStandardDeduction).toBe(0);
		expect(res44AD.data.interestSec234C).toBe(0); // Exempt Q1-Q3 u/s 211(1)(b)

		const resOldSelfEmp = indianTaxCalculator.calculateComprehensive({
			assessmentYear: "2026-27",
			regime: "old",
			entityType: "individual",
			ageCategory: "below_60",
			business: {
				netProfit: 0,
				presumptiveSection: "44ADA",
				grossReceiptsOrTurnover: 4000000, // 50% = ₹20,00,000
			},
			deductions: {
				section80C: 50000,
				section80DSelf: 0,
				section80DParents: 0,
				isParentsSeniorCitizen: false,
				section80CCD1B_NPS: 0,
				section80E_EducationLoan: 0,
				section80G_Donations: 0,
				section80TTA_Savings: 0,
				section80TTB_SeniorSavings: 0,
				section80GG_RentPaid: 300000, // Capped at ₹60,000
				section80CCD1_SelfEmployedNps: 100000, // Combines with 80C to hit ₹1,50,000 cap
				otherDeductions: 0,
			},
		});
		expect(resOldSelfEmp.data.netBusinessIncome).toBe(2000000);
		expect(resOldSelfEmp.data.totalEligibleDeductions).toBe(210000); // 1.5L (80CCE) + 60k (80GG)
	});

	it("evaluates Sec 44AD/44ADA/44AB compliance and generates single Mar 15 Advance Tax schedules", () => {
		const comp = evaluateSelfEmployedCompliance({
			turnover: 25000000,
			businessType: "business",
			isPresumptive: true,
			cashReceiptsPercent: 2,
			cashPaymentsPercent: 2,
			declaredProfit: 1500000,
			taxRegime: "old",
			form10IeaFiled: false,
			assessmentYear: "2026-27",
		});
		expect(comp.presumptiveEligible).toBe(true);
		expect(comp.presumptiveLimitInr).toBe(30000000);
		expect(comp.minDeemedProfitRatePercent).toBe(6);
		expect(comp.advanceTaxRule).toBe("SINGLE_MARCH_15");
		expect(comp.form10IeaRequired).toBe(true);
		expect(comp.form10IeaWarning).not.toBeNull();
		expect(comp.recommendedForm).toBe("ITR-4");

		const auditComp = evaluateSelfEmployedCompliance({
			turnover: 8000000,
			businessType: "profession",
			isPresumptive: false,
			assessmentYear: "2026-27",
		});
		expect(auditComp.auditRequired44AB).toBe(true);
		expect(auditComp.filingDueDate).toBe("2026-10-31");
		expect(auditComp.auditReportDueDate).toBe("2026-09-30");

		const sched = computeGranular234BAnd234CSchedules({
			assessmentYear: "2026-27",
			normalIncomeTax: 200000,
			tdsTcsCredit: 0,
			advanceTaxPaidByCutoff: { jun15: 0, sep15: 0, dec15: 0, mar15: 208000 },
			isPresumptive44ADOr44ADA: true,
		});
		expect(sched.totalInterest234C).toBe(0);

		const plan = computeThreeColumnAdvanceTaxPlan({
			assessmentYear: "2027-28",
			isPresumptive44ADOr44ADA: true,
			include234CInterest: true,
			lines: [{ head: "Business & Profession", pyIncome: 1800000, ytdAisIncome: 900000, estimatedIncome: 1800000 }],
		});
		expect(plan.newRegime.installments.length).toBe(1);
		expect(plan.newRegime.taxableIncome).toBe(1800000); // Zero salary std deduction!
	});

	it("emits ScheduleBP, Schedule44AD, PartA_BS and PartA_PL for ITR-3/ITR-4 JSON exports", () => {
		const out = buildCbdtItrJson({
			pan: "ABCDE1234F",
			assessmentYear: "2026-27",
			itrForm: "ITR-3",
			name: "Freelancer",
			taxRegime: "old",
			form10IEAAckNo: "112233445566778",
			data: {
				businessIncome: 1800000,
				businessDetails: {
					isPresumptive: true,
					businessType: "business",
					grossTurnover: 25000000,
					presumptiveIncome44AD: 1500000,
				},
				balanceSheet: { fixedAssets: 200000, capital: 500000 },
				profitLoss: { grossRevenue: 25000000, depreciation: 50000 },
				foIncome: { futuresGains: 100000, optionsGains: -20000, intradayGains: 30000, isSpeculative: true },
				gstin: "27ABCDE1234F1Z5",
			},
		});
		const node = (out.payload as any).ITR["ITR-3"];
		expect(node.ScheduleBP).toBeDefined();
		expect(node.ScheduleBP.NetProfitOrLossFromSpeculative).toBe(30000);
		expect(node.Schedule44AD.GrossTurnover).toBe(25000000);
		expect(node.PartA_BS.FixedAssets).toBe(200000);
		expect(node.PartA_PL.GrossRevenue).toBe(25000000);
		expect(node.ScheduleGST.GSTIN).toBe("27ABCDE1234F1Z5");
		expect(node.FilingStatus.Form10IEADetails.AckNo).toBe("112233445566778");
	});

	it("consolidates multi-business Schedule BP across all 6 income types", () => {
		const res = consolidateScheduleBP([
			{ id: "b1", name: "SaaS Consulting", sector: "IT", businessCode: "14001", incomeType: "regular", netProfit: 800000 },
			{ id: "b2", name: "Advisory Practice", sector: "Prof", businessCode: "16007", incomeType: "presumptive", presumptiveSection: "44ADA", turnover: 2000000, netProfit: 0 },
			{ id: "b3", name: "Intraday Trades", sector: "Fin", businessCode: "13001", incomeType: "speculative", netProfit: -50000 },
			{ id: "b4", name: "LLP Partner", sector: "Prof", businessCode: "16002", incomeType: "partner_remuneration", partnerRemuneration: 400000, partnerInterest: 50000, partnerExemptProfitShare: 300000 },
			{ id: "b5", name: "Small Shop", sector: "Trading", businessCode: "09005", incomeType: "no_accounts", grossProfit: 350000, expenses: 150000 },
			{ id: "b6", name: "Cold Chain", sector: "Mfg", businessCode: "01001", incomeType: "specified_35ad", netProfit: 500000, capexDeduction35AD: 200000 },
		]);
		expect(res.totalBusinesses).toBe(6);
		expect(res.presumptiveProfit).toBe(1000000);
		expect(res.partnerTaxableIncome).toBe(450000);
		expect(res.exemptPartnerProfitToScheduleEI).toBe(300000);
		expect(res.noAccountsProfit).toBe(200000);
		expect(res.specified35ADNetProfit).toBe(300000);
		expect(res.totalNonSpeculativeProfit).toBe(2750000);
		expect(res.requiresItr3).toBe(true);
		expect(res.warnings.length).toBeGreaterThan(0); // speculative loss warning
	});

	it("enforces VDA 115BBH 30% flat tax without loss set-off and Sec 32 depreciation split", () => {
		const vda = computeVdaSchedule115BBH([
			{ acquisitionDate: "2026-01-01", transferDate: "2026-06-01", costOfAcquisition: 100000, saleConsideration: 150000 },
			{ acquisitionDate: "2026-02-01", transferDate: "2026-07-01", costOfAcquisition: 80000, saleConsideration: 40000 },
		]);
		expect(vda.totalTaxableVdaIncome).toBe(50000);
		expect(vda.totalDisallowedLosses).toBe(40000);
		expect(vda.flatTax30Percent).toBe(15000);
		expect(vda.totalTaxPayable).toBe(15600);

		const dep = computeSec32DepreciationSchedule([
			{ id: "d1", blockName: "Computers", ratePercent: 40, openingWdv: 100000, additionsGe180Days: 50000, additionsLt180Days: 50000, saleValue: 0 },
			{ id: "d2", blockName: "Furniture", ratePercent: 10, openingWdv: 50000, additionsGe180Days: 0, additionsLt180Days: 0, saleValue: 80000 },
		]);
		// Computers: full = 150k * 40% = 60k; half = 50k * 20% = 10k => total 70k, closing = 130k
		expect(dep.blocks[0].totalAllowableDepreciation).toBe(70000);
		expect(dep.blocks[0].closingWdv).toBe(130000);
		// Furniture: sold for 80k > 50k => Sec 50 STCG = 30k
		expect(dep.blocks[1].sec50ShortTermCapitalGain).toBe(30000);
		expect(dep.totalSec50Stcg).toBe(30000);
	});

	it("reconciles multi-GSTIN turnover, flags Schedule QD >20 rows, parses broker CSV, and emits JSON schedules", async () => {
		const gst = reconcileGstVsAisTurnover(
			[{ gstin: "27abcde1234f1z5", state: "MH", gstReturnTurnover: 5000000, aisGstTurnover: 4800000 }],
			5000000,
		);
		expect(gst.totalGstReturn).toBe(5000000);
		expect(gst.rows[0].gstin).toBe("27ABCDE1234F1Z5");

		const qdRows = Array.from({ length: 22 }, (_, i) => ({
			itemName: `Item ${i + 1}`,
			unit: "Nos",
			openingStock: 10,
			purchases: 5,
			sales: 8,
			closingStock: 7,
		}));
		const qd = validateScheduleQD({ trading: qdRows });
		expect(qd.overflowCount).toBe(2);
		expect(qd.trading[20].exceedsJsonLimit).toBe(true);

		const csvBuf = Buffer.from(getBlankBrokerPnlCsvTemplate(), "utf-8");
		const pnl = await parseDomesticBrokerPnl(csvBuf, "sample_broker.csv");
		expect(pnl.detectedRows).toBe(4);
		expect(pnl.fnoNonSpeculativePnl).toBeGreaterThan(0);

		const built = buildCbdtItrJson({
			pan: "ABCDE1234F",
			assessmentYear: "2026-27",
			itrForm: "ITR-3",
			data: {
				businessIncome: 500000,
				gstEntries: [{ gstin: "27ABCDE1234F1Z5", state: "MH", gstReturnTurnover: 5000000, aisGstTurnover: 5000000 }],
				scheduleQD: { trading: qdRows },
				vdaEntries: [{ acquisitionDate: "2026-01-01", transferDate: "2026-05-01", costOfAcquisition: 10000, saleConsideration: 25000 }],
			},
		});
		const node = (built.payload as any).ITR["ITR-3"];
		expect(node.ScheduleVDA.IncomeFromVDADtls[0].IncomeFromTransferVDA).toBe(15000);
		expect(node.ScheduleQD.TradingConcern.length).toBe(20); // strictly capped at 20!
		expect(Array.isArray(node.ScheduleGST)).toBe(true);
	});
});
