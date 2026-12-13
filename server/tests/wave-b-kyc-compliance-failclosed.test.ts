import { describe, expect, it } from "vitest";
import { MockEkycProvider } from "../services/base-ekyc/mock-ekyc-provider";
import { regulatoryProhibitionEngine } from "../services/regulatory-prohibition-engine";
import { riskEngine } from "../services/compliance/riskEngine";

describe("Wave B — KYC, Kill-Switch & SEBI Fail-Closed Security (P0)", () => {
	it("hard-blocks MockEkycProvider in production environments", () => {
		const prevNodeEnv = process.env.NODE_ENV;
		try {
			process.env.NODE_ENV = "production";
			expect(() => new MockEkycProvider()).toThrow("SECURITY_VIOLATION");
		} finally {
			process.env.NODE_ENV = prevNodeEnv;
		}
	});

	it("fails closed on AUA advisory fee when auaAmount is omitted or zero", () => {
		const res = regulatoryProhibitionEngine.checkAdvisoryFee({
			feeMode: "aua",
			proposedAnnualFee: 50_000,
			auaAmount: 0,
			advanceBillingMonths: 3,
			isSebiRegisteredIA: true,
		} as any);
		expect(res.passed).toBe(false);
		expect(res.violations.some((v) => v.ruleCode === "PROHIBIT_EXCESSIVE_ADVISORY_FEE")).toBe(true);
	});

	it("fails closed on malformed riskProfileAssessmentDate in RiskEngine", async () => {
		await expect(
			riskEngine.evaluatePreTradeRisk({
				userId: "u-test",
				symbol: "RELIANCE",
				action: "BUY",
				quantity: 1,
				price: 1300,
				currency: "INR",
				riskProfileAssessmentDate: "not-a-date",
			} as any),
		).rejects.toThrow("SEBI_RISK_PROFILE_INVALID_DATE");
	});
});
