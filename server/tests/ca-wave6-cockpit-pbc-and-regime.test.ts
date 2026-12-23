import { describe, expect, it } from "vitest";
import {
	compareOldVsNewTaxRegime,
	computeDomesticCgScheduleMatrix,
	maskDetectedPan,
	parseDomesticBrokerCgCsv,
	parseForm16Statement,
} from "../core/ca-form16-and-domestic-cg-engine";
import {
	domesticCgMatrixSchema,
	publicPbcDocUploadSchema,
	regimeComparisonSchema,
} from "@shared/ca-wave6-validation";

describe("CA Wave 6 — Form 16, Domestic CG Matrix & Old vs New Regime Engine", () => {
	it("masks any valid 10-char PAN safely", () => {
		expect(maskDetectedPan("ABCDE1234F")).toBe("ABXXXXX34F");
		expect(maskDetectedPan("invalid")).toBe("XXXXXXX");
	});

	it("parses Form 16 Part A & B text with masked employee PAN", () => {
		const sample = `
			TRACES FORM NO. 16
			Assessment Year: 2026-27
			Name and address of the Employer: Acme Technologies Pvt Ltd
			TAN of Deductor: BLRA12345B
			PAN of Employee: XYZPK4567M
			Salary as per provisions contained in section 17(1): 24,00,000
			Value of perquisites under section 17(2): 2,00,000
			Profits in lieu of salary under section 17(3): 0
			Total amount of exemption claimed under section 10: 1,80,000
			Standard deduction under section 16(ia): 75,000
			Tax on employment 16(iii): 2,400
			Deduction under section 80C: 1,50,000
			Deduction under section 80CCD(2): 1,20,000
			Deduction under section 80D: 25,000
			Total amount of tax deducted at source u/s 192: 3,40,000
		`;
		const out = parseForm16Statement(sample);
		expect(out.engine_version).toBe("CA_FORM16_DOMESTIC_CG_V1.0");
		expect(out.assessmentYear).toBe("2026-27");
		expect(out.employerTan).toBe("BLRA12345B");
		expect(out.employeeMaskedPan).toBe("XYXXXXX67M");
		expect(out.grossSalaryTotal).toBe(2_600_000);
		expect(out.exemptAllowancesSec10).toBe(180_000);
		expect(out.standardDeductionSec16ia).toBe(75_000);
		expect(out.professionalTaxSec16iii).toBe(2_400);
		expect(out.sec80C).toBe(150_000);
		expect(out.sec80CCD2EmployerNps).toBe(120_000);
		expect(out.sec80D).toBe(25_000);
		expect(out.tdsDeductedSec192).toBe(340_000);
		expect(out.explainability.intermediate_steps.length).toBeGreaterThan(0);
	});

	it("parses broker CG CSV, applies s.112A grandfathering, and buckets across 5 Table F periods", () => {
		const csv = [
			"symbol,isin,asset_type,buy_date,sell_date,quantity,buy_value,sell_value,fmv_31jan2018,expenses",
			"INFY,INE009A01021,LISTED_EQUITY_STT,2017-05-10,2025-05-20,100,40000,190000,60000,0",
			"TCS,INE467B01029,LISTED_EQUITY_STT,2025-01-10,2025-07-10,10,50000,70000,0,0",
			"RELIANCE,INE002A01018,LISTED_EQUITY_STT,2023-01-01,2025-10-15,50,100000,150000,0,0",
			"DEBTFUNDA,INF109K01001,DEBT_MF_POST_APR2023,2023-06-01,2026-01-20,100,20000,28000,0,0",
			"PRIVCO,,UNLISTED_OR_FOREIGN,2022-01-01,2026-03-25,10,100000,200000,0,0",
		].join("\n");

		const parsed = parseDomesticBrokerCgCsv(csv);
		expect(parsed.transactions).toHaveLength(5);
		expect(parsed.warnings).toHaveLength(0);

		const matrix = computeDomesticCgScheduleMatrix({
			financialYear: "2025-26",
			transactions: parsed.transactions,
		});

		// INFY grandfathered from 40k to 60k -> gain = 130,000; RELIANCE = 50,000 -> total LTCG 112A = 180,000
		expect(matrix.totals.grandfatheredTxCount).toBe(1);
		expect(matrix.totals.ltcg112aGross).toBe(180_000);
		expect(matrix.totals.ltcg112aExemptionApplied).toBe(125_000);
		expect(matrix.totals.ltcg112aTaxable).toBe(55_000);
		expect(matrix.totals.stcg111a).toBe(20_000);
		expect(matrix.totals.stcgOtherSlab).toBe(8_000);
		expect(matrix.totals.ltcgOther12_5).toBe(100_000);

		// Verify placement across all 5 Table F periods
		expect(matrix.periods.map((p) => p.txCount)).toEqual([1, 1, 1, 1, 1]);
		// Tax = 20% * 20k (4k) + 12.5% * 55k (6,875) + 12.5% * 100k (12,500) = 23,375
		expect(matrix.totals.estimatedSpecialRateTaxExclCess).toBe(23_375);
	});

	it("gives Resident <= ₹12L New Regime s.87A rebate while still taxing special-rate 111A CG", () => {
		const out = compareOldVsNewTaxRegime(
			regimeComparisonSchema.parse({
				assessmentYear: "2026-27",
				taxpayerCategory: "INDIVIDUAL",
				residentialStatus: "RESIDENT",
				grossSalary: 1_250_000, // net salary = 1,175,000 <= 12L
				stcg111a: 100_000, // taxed @ 20% = 20,000 (not offset by 87A)
			}),
		);
		expect(out.newRegime.normalTaxableIncome).toBe(1_175_000);
		expect(out.newRegime.rebate87A).toBe(out.newRegime.slabTaxOnNormalIncome);
		expect(out.newRegime.specialRateCgTax).toBe(20_000);
		expect(out.newRegime.grossTaxLiability).toBe(20_800); // 20k + 4% cess
		expect(out.recommendedRegime).toBe("NEW_REGIME");
		expect(out.disclaimers.length).toBeGreaterThan(0);
	});

	it("excludes NRI from s.87A rebate and flags Form 10-IEA when Old Regime wins with business income", () => {
		const nri = compareOldVsNewTaxRegime(
			regimeComparisonSchema.parse({
				taxpayerCategory: "INDIVIDUAL",
				residentialStatus: "NRI",
				grossSalary: 1_000_000,
			}),
		);
		expect(nri.newRegime.rebate87A).toBe(0);
		expect(nri.oldRegime.rebate87A).toBe(0);

		const biz = compareOldVsNewTaxRegime(
			regimeComparisonSchema.parse({
				hasBusinessIncome: true,
				grossSalary: 1_600_000,
				exemptAllowancesSec10: 400_000,
				homeLoanInterestSelfOccupied: 200_000,
				sec80C: 150_000,
				sec80CCD1B: 50_000,
				sec80D: 75_000,
			}),
		);
		expect(biz.recommendedRegime).toBe("OLD_REGIME");
		expect(biz.form10IeaRequired).toBe(true);
		expect(biz.model_version).toBe("CA_REGIME_COMP_V1.0");
		expect(biz.confidence_score).toBeGreaterThan(0.5);
	});

	it("validates Wave 6 upload & CG matrix schemas strictly", () => {
		expect(() =>
			publicPbcDocUploadSchema.parse({
				docId: "form_16",
				fileName: "Form16.pdf",
				fileSizeBytes: 16 * 1024 * 1024, // exceeds 15MB cap
			}),
		).toThrow();

		expect(
			publicPbcDocUploadSchema.parse({
				docId: "form_16",
				fileName: "Form16.pdf",
				fileSizeBytes: 250_000,
				sha256Checksum: "a".repeat(64),
			}).docId,
		).toBe("form_16");

		expect(() =>
			domesticCgMatrixSchema.parse({
				financialYear: "2025-26",
			}),
		).toThrow();
	});
});
