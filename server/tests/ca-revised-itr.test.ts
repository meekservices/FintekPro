import { describe, it, expect } from "vitest";
import {
	buildRevisedItrJson,
	checkRevisedItrEligibility,
	computeOriginalVsRevisedDelta,
	EMPTY_FIGURES,
	parseOriginalItrJson,
} from "../services/ca-revised-itr-service";

describe("Revised ITR u/s 139(5) — Eligibility & Deadline Engine", () => {
	it("marks AY 2026-27 eligible before Dec 31, 2026 with ReturnFileSec = 17", () => {
		const res = checkRevisedItrEligibility(
			"2026-27",
			"2026-07-25",
			"123456789012345",
			new Date("2026-12-21T00:00:00Z"),
		);
		expect(res.eligible).toBe(true);
		expect(res.returnFileSec).toBe(17);
		expect(res.statutoryDeadline).toBe("2026-12-31");
		expect(res.daysRemaining).toBe(11);
		expect(res.originalAckValid).toBe(true);
		expect(res.fallbackRecommendation).toBeNull();
	});

	it("marks expired AY after Dec 31 and recommends ITR-U u/s 139(8A)", () => {
		const res = checkRevisedItrEligibility(
			"2025-26",
			"2025-07-20",
			"123456789012345",
			new Date("2026-12-21T00:00:00Z"),
		);
		expect(res.eligible).toBe(false);
		expect(res.fallbackRecommendation).toContain("ITR-U");
		expect(res.fallbackRecommendation).toContain("139(8A)");
	});

	it("rejects invalid original acknowledgement numbers", () => {
		const shortAck = checkRevisedItrEligibility(
			"2026-27",
			"2026-07-25",
			"12345",
			new Date("2026-12-21T00:00:00Z"),
		);
		expect(shortAck.eligible).toBe(false);
		expect(shortAck.originalAckValid).toBe(false);

		const alphaAck = checkRevisedItrEligibility(
			"2026-27",
			"2026-07-25",
			"12345678901234A",
			new Date("2026-12-21T00:00:00Z"),
		);
		expect(alphaAck.eligible).toBe(false);
	});
});

describe("Revised ITR u/s 139(5) — Deterministic Tax Delta & KDK Mapping", () => {
	it("computes STCG 111A (20%), LTCG 112A (12.5% above 1.25L), 4% cess, and Challan 280 credit", () => {
		const report = computeOriginalVsRevisedDelta({
			taxRegime: "new",
			taxpayerCategory: "INDIVIDUAL",
			originalFigures: {
				...EMPTY_FIGURES,
				salaryIncome: 750000,
				tdsPaid: 0,
			},
			revisedFigures: {
				...EMPTY_FIGURES,
				salaryIncome: 750000,
				capitalGainsStcg111A: 100000, // 20% = 20,000
				capitalGainsLtcg112A: 225000, // taxable 1,00,000 * 12.5% = 12,500
				tdsPaid: 0,
			},
			challans280: [
				{
					bsrCode: "0002210",
					depositDate: "2026-12-21",
					serialNumber: "10042",
					amount: 10000,
				},
			],
		});

		// Original: 7.5L - 75k std ded = 6.75L => 87A rebate => tax = 0
		expect(report.originalSnapshot.totalTaxLiability).toBe(0);
		// Revised: normal slab tax 0 + STCG 20,000 + LTCG 12,500 = 32,500 + 4% cess (1,300) = 33,800
		expect(report.revisedSnapshot.stcg111ATax).toBe(20000);
		expect(report.revisedSnapshot.ltcg112ATax).toBe(12500);
		expect(report.revisedSnapshot.cess).toBe(1300);
		expect(report.revisedSnapshot.totalTaxLiability).toBe(33800);
		expect(report.newChallans280Total).toBe(10000);
		expect(report.additionalTaxPayable).toBe(23800);
		expect(report.changedFieldsCount).toBe(3); // STCG, LTCG, Self-Assessment Tax

		const changedKeys = report.kdkFieldMapping
			.filter((r) => r.changed)
			.map((r) => r.fieldKey);
		expect(changedKeys).toContain("capitalGainsStcg111A");
		expect(changedKeys).toContain("capitalGainsLtcg112A");
		expect(changedKeys).toContain("selfAssessmentTaxPaid");
	});
});

describe("Revised ITR u/s 139(5) — Original JSON Parser & Surgical Patch Export", () => {
	const sampleOriginal = {
		ITR: {
			ITR2: {
				AssessmentYear: "2026-27",
				FormName: "ITR-2",
				PersonalInfo: {
					PAN: "ABCPE1234F",
					AssesseeName: { FirstName: "Priya", SurNameOrOrgName: "Nair" },
				},
				FilingStatus: {
					ReturnFileSec: 11,
					ReceiptNo: "987654321012345",
					OrigRetFiledDate: "2026-07-24",
					OptOutNewTaxRegime: "N",
				},
				BankAccountDtls: [
					{
						BankName: "HDFC BANK",
						IFSCCode: "HDFC0000123",
						BankAccountNo: "123456789012",
						UseForRefund: "Y",
					},
				],
				ScheduleS: { GrossSalary: 1200000, StandardDeduction: 75000 },
				ScheduleOS: { InterestSavingsBank: 12000, DividendGross: 8000 },
				ScheduleTDS1: { TotalTdsSal: 70000 },
			},
		},
	};

	it("parses original ITR JSON metadata and figures accurately", () => {
		const { extractedOriginal, classification } =
			parseOriginalItrJson(sampleOriginal);
		expect(extractedOriginal.originalAckNumber).toBe("987654321012345");
		expect(extractedOriginal.originalFilingDate).toBe("2026-07-24");
		expect(extractedOriginal.taxRegime).toBe("new");
		expect(extractedOriginal.figures.salaryIncome).toBe(1200000);
		expect(extractedOriginal.figures.dividendIncome).toBe(8000);
		expect(extractedOriginal.figures.interestIncome).toBe(12000);
		expect(extractedOriginal.figures.tdsPaid).toBe(70000);
		expect(classification.taxpayerCategory).toBe("INDIVIDUAL");
	});

	it("patches original JSON surgically preserving BankAccountDtls and appending Challan 280", () => {
		const res = buildRevisedItrJson({
			pan: "ABCPE1234F",
			assesseeName: "Priya Nair",
			assessmentYear: "2026-27",
			itrFormType: "ITR-2",
			originalAckNumber: "987654321012345",
			originalFilingDate: "2026-07-24",
			taxRegime: "new",
			reasonForRevision: "Missed dividend income",
			originalRawJson: sampleOriginal,
			originalFigures: {
				...EMPTY_FIGURES,
				salaryIncome: 1200000,
				interestIncome: 12000,
				dividendIncome: 8000,
				tdsPaid: 70000,
			},
			revisedFigures: {
				...EMPTY_FIGURES,
				salaryIncome: 1200000,
				interestIncome: 12000,
				dividendIncome: 38000,
				tdsPaid: 70000,
			},
			challans280: [
				{
					bsrCode: "0002210",
					depositDate: "2026-12-21",
					serialNumber: "55123",
					amount: 5000,
				},
			],
			referenceDate: new Date("2026-12-21T00:00:00Z"),
		});

		expect(res.mode).toBe("SURGICAL_PATCH");
		expect(res.eligibility.eligible).toBe(true);
		const itr2 = (res.revisedItrJson as { ITR: { ITR2: Record<string, any> } })
			.ITR.ITR2;
		expect(itr2.FilingStatus.ReturnFileSec).toBe(17);
		expect(itr2.FilingStatus.ReceiptNo).toBe("987654321012345");
		expect(itr2.FilingStatus.OrigRetFiledDate).toBe("2026-07-24");
		expect(itr2.ScheduleOS.DividendGross).toBe(38000);
		expect(itr2.ScheduleIT.TaxPayment).toHaveLength(1);
		expect(itr2.ScheduleIT.TaxPayment[0].Amt).toBe(5000);
		// Untouched node preserved
		expect(itr2.BankAccountDtls[0].IFSCCode).toBe("HDFC0000123");
		expect(res.clientApprovalSummary).toContain("Revised ITR Summary u/s 139(5)");
	});

	it("generates a clean ITD schema JSON when no original JSON is provided", () => {
		const res = buildRevisedItrJson({
			pan: "AAAHR1234K",
			assesseeName: "Sharma HUF",
			assessmentYear: "2026-27",
			originalAckNumber: "111222333444555",
			originalFilingDate: "2026-07-30",
			taxRegime: "old",
			originalFigures: EMPTY_FIGURES,
			revisedFigures: { ...EMPTY_FIGURES, interestIncome: 450000 },
			referenceDate: new Date("2026-12-21T00:00:00Z"),
		});

		expect(res.mode).toBe("CLEAN_SCHEMA");
		expect(res.formType).toBe("ITR-2");
		const itr2 = (res.revisedItrJson as { ITR: { ITR2: Record<string, any> } })
			.ITR.ITR2;
		expect(itr2.FilingStatus.ReturnFileSec).toBe(17);
		expect(itr2.FilingStatus.OptOutNewTaxRegime).toBe("Y");
		expect(itr2.PersonalInfo.Status).toBe("H");
		expect(res.suggestedFilename).toBe("ITR2_Revised_139_5_AY2026-27.json");
	});
});
