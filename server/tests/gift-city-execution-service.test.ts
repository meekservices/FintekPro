import { describe, it, expect } from "vitest";
import {
	giftCityExecutionService,
	GIFT_CITY_ENGINE_VERSION,
} from "../services/gift-city-execution-service";

describe("GIFT City (IFSC) Inbound & Outbound Policy & Execution Service", () => {
	it("applies Finance Act 2025 ₹10,00,000 TCS threshold accurately on outbound LRS", () => {
		// ₹8,50,000 (USD 10,000 @ ₹85) -> completely below ₹10L threshold -> 0 TCS
		const below = giftCityExecutionService.generateLrsRemittancePackage({
			remittanceAmountUSD: 10_000,
			fxRate: 85,
			fyUtilizationINR: 0,
			purposeCode: "S0023",
		});
		expect(below.engine_version).toBe(GIFT_CITY_ENGINE_VERSION);
		expect(below.tcsDetails.thresholdINR).toBe(1_000_000);
		expect(below.tcsDetails.tcsPayableINR).toBe(0);
		expect(below.tcsDetails.tcsRatePercent).toBe(0);

		// ₹17,00,000 (USD 20,000 @ ₹85) -> ₹10L exempt + ₹7L taxable @ 20% = ₹1,40,000 TCS
		const above = giftCityExecutionService.generateLrsRemittancePackage({
			remittanceAmountUSD: 20_000,
			fxRate: 85,
			fyUtilizationINR: 0,
			purposeCode: "S0001",
		});
		expect(above.tcsDetails.amountBelowThresholdINR).toBe(1_000_000);
		expect(above.tcsDetails.amountAboveThresholdINR).toBe(700_000);
		expect(above.tcsDetails.tcsPayableINR).toBe(140_000);
		expect(above.tcsDetails.tcsRatePercent).toBe(20);
	});

	it("hard-blocks FEMA Schedule III prohibited flows and LRS > $250,000 cap", () => {
		expect(() =>
			giftCityExecutionService.generateLrsRemittancePackage({
				remittanceAmountUSD: 5_000,
				fxRate: 85,
				purposeCode: "S0001",
				assetCategory: "overseas_crypto_vda",
			}),
		).toThrow(/FEMA_PROHIBITED_FLOW/);

		expect(() =>
			giftCityExecutionService.generateLrsRemittancePackage({
				remittanceAmountUSD: 5_000,
				fxRate: 85,
				purposeCode: "S9999",
			}),
		).toThrow(/INVALID_LRS_PURPOSE_CODE/);

		expect(() =>
			giftCityExecutionService.generateLrsRemittancePackage({
				remittanceAmountUSD: 260_000,
				fxRate: 85,
				purposeCode: "S0001",
			}),
		).toThrow(/LRS_ANNUAL_CAP_EXCEEDED/);
	});

	it("evaluates Inbound Rule 114AAB PAN exemption & IFSCA AML/UBO requirements", () => {
		const eligible = giftCityExecutionService.assessInboundRule114AabEligibility({
			isNonResident: true,
			investingExclusivelyInIfscSpecifiedFund: true,
			hasOtherTaxableIndianIncome: false,
			hasForeignTin: true,
			hasFatcaCrsSelfCert: true,
			isEntity: false,
		});
		expect(eligible.canOnboardInbound).toBe(true);
		expect(eligible.panExemptionEligible).toBe(true);

		const missingUbo = giftCityExecutionService.assessInboundRule114AabEligibility({
			isNonResident: true,
			investingExclusivelyInIfscSpecifiedFund: true,
			hasOtherTaxableIndianIncome: false,
			hasForeignTin: true,
			hasFatcaCrsSelfCert: true,
			isEntity: true,
			uboDisclosedAbove10Pct: false,
		});
		expect(missingUbo.canOnboardInbound).toBe(false);
		expect(missingUbo.panExemptionEligible).toBe(false);
	});

	it("tracks RBI LRS-IFSC 180-day unutilized FCA repatriation stages accurately", () => {
		const creditDate = new Date("2026-01-01T00:00:00Z");

		expect(
			giftCityExecutionService.evaluateFcaRepatriationStatus(
				creditDate,
				50_000,
				new Date("2026-04-01T00:00:00Z"), // 90 days
			).status,
		).toBe("OK");

		expect(
			giftCityExecutionService.evaluateFcaRepatriationStatus(
				creditDate,
				50_000,
				new Date("2026-06-05T00:00:00Z"), // 155 days
			).status,
		).toBe("WARNING_150D");

		expect(
			giftCityExecutionService.evaluateFcaRepatriationStatus(
				creditDate,
				50_000,
				new Date("2026-06-25T00:00:00Z"), // 175 days
			).status,
		).toBe("ESCALATE_170D");

		expect(
			giftCityExecutionService.evaluateFcaRepatriationStatus(
				creditDate,
				50_000,
				new Date("2026-07-05T00:00:00Z"), // 185 days
			).status,
		).toBe("REPATRIATION_REQUIRED_180D");
	});
});
