import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import {
	DIY_ITR_ENGINE_VERSION,
	DIY_ITR_FASP_MODEL_VERSION,
	evaluateDiyNoticeSafeReadiness,
	parseDiyItdPrefillJson,
	recommendDiyFormFromLifeEvents,
} from "../core/diy-itr-notice-safe-engine";
import { packageDiyCompanionExtensionZip } from "../services/diy-itr-assistant-service";

describe("Wave B — FintekPro DIY Self-Filing Engine & Guided Chrome Assistant", () => {
	it("recommends the right ITR form in plain English from life-event toggles", () => {
		const salaried = recommendDiyFormFromLifeEvents({ hasSalary: true, totalIncomeInr: 1200000 });
		expect(salaried.recommendedForm).toBe("ITR-1");
		expect(salaried.engine_version).toBe(DIY_ITR_ENGINE_VERSION);

		const investor = recommendDiyFormFromLifeEvents({
			hasSalary: true,
			hasStocksOrMutualFunds: true,
			totalIncomeInr: 1500000,
		});
		expect(investor.recommendedForm).toBe("ITR-2");

		const freelancer = recommendDiyFormFromLifeEvents({
			hasFreelanceOrBusiness: true,
			isPresumptive44AD44ADA: true,
			totalIncomeInr: 2000000,
		});
		expect(freelancer.recommendedForm).toBe("ITR-4");

		const usStocks = recommendDiyFormFromLifeEvents({
			hasSalary: true,
			hasForeignStocksOrAssets: true,
		});
		expect(usStocks.recommendedForm).toBe("ITR-2");
		expect(usStocks.plainEnglishReason).toMatch(/foreign/i);
	});

	it("parses Income Tax prefill.json with masked PAN and masked refund bank account", () => {
		const parsed = parseDiyItdPrefillJson(
			{
				personalInfo: {
					pan: "ABCPD1234F",
					assesseeName: { firstName: "Neha", lastName: "Kapoor" },
				},
				assessmentYear: "2026-27",
				insights: { salaryIncome: 1100000, interestIncome: 25000, dividendIncome: 5000 },
				tdsOnSalaries: { TotalTDSonSalaries: 65000 },
				deductions: { section80C: 150000, section80D: 25000 },
				bankAccountDtls: [
					{
						IFSCCode: "ICIC0000123",
						BankName: "ICICI BANK",
						BankAccountNo: "123456789012",
						UseForRefund: "Y",
					},
				],
			},
			"2026-12-30T07:30:00.000Z",
		);
		expect(parsed.panMasked).toBe("ABCPD****F");
		expect(parsed.salaryDetails.grossSalary).toBe(1100000);
		expect(parsed.otherIncomeDetails.interestIncome).toBe(25000);
		expect(parsed.taxPaymentDetails.tdsCredits).toBe(65000);
		expect(parsed.bankDetails.ifscCode).toBe("ICIC0000123");
		expect(parsed.bankDetails.accountMasked).toBe("****9012");
	});

	it("flags blockers, attaches FASP-AI v1.0 disclaimers, and leaks zero raw PAN or account number", () => {
		const res = evaluateDiyNoticeSafeReadiness({
			itrForm: "ITR-1",
			assessmentYear: "2026-27",
			pan: "ABCPD1234F",
			grossTotalIncome: 0,
			tdsCredits: 35000,
			section80C: 200000,
			hasCapitalGains: true,
			bankDetails: { ifscCode: "HDFC0001234", accountNumber: "50100123456789" },
			ifscEvidence: { status: "VERIFIED_LIVE", bankName: "HDFC BANK", branch: "FORT" },
			calculationTimestamp: "2026-12-30T07:30:00.000Z",
		});

		expect(res.readyForUpload).toBe(false);
		expect(res.readinessScore).toBeLessThanOrEqual(49);
		expect(res.verifiedBankName).toBe("HDFC BANK (FORT)");
		expect(res.model_version).toBe(DIY_ITR_FASP_MODEL_VERSION);
		expect(res.disclaimers.length).toBeGreaterThanOrEqual(2);
		expect(res.checks.some((c) => c.code === "DEFECTIVE_139_9_TDS_WITHOUT_INCOME")).toBe(true);
		expect(res.checks.some((c) => c.code === "SEC_80C_OVER_LIMIT")).toBe(true);
		expect(res.checks.some((c) => c.code === "ITR1_COMPLEX_INCOME")).toBe(true);
		expect(JSON.stringify(res)).not.toContain("ABCPD1234F");
		expect(JSON.stringify(res)).not.toContain("50100123456789");
	});

	it("packages Manifest V3 FintekPro Easy ITR Assistant zip with zero bypass code", () => {
		const pkg = packageDiyCompanionExtensionZip();
		expect(pkg.fileName).toBe("fintekpro-itr-companion.zip");
		expect(pkg.includedFiles).toEqual(["manifest.json", "popup.html", "popup.js", "content-itd.js"]);
		const unzipped = unzipSync(new Uint8Array(pkg.buffer));
		const manifest = JSON.parse(strFromU8(unzipped["manifest.json"]));
		expect(manifest.manifest_version).toBe(3);
		const contentJs = strFromU8(unzipped["content-itd.js"]);
		expect(contentJs).toContain("FINTEKPRO_ATTACH_DIY_ITR_JSON");
		expect(contentJs).toContain("isAuthScreen");
		expect(contentJs).not.toMatch(/captcha\.click|solveCaptcha|bypassOtp/i);
	});
});
