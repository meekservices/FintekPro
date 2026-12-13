import { describe, expect, it } from "vitest";
import {
	calculateResidentTds,
	tdsEngineSelfTest,
	TDS_DIVIDEND,
	TDS_BANK_INTEREST,
	TDS_MF_INCOME,
	TDS_UNLISTED_DEBENTURE_INTEREST,
} from "../services/tds-withholding-engine";
import {
	isSlabBased,
	getProvisionalDisclaimer,
	OLD_REGIME_SURCHARGE_SLABS,
	COST_INFLATION_INDEX,
} from "../services/tax-regime-config";
import { femaComplianceService } from "../services/fema-compliance-service";

describe("Wave A — Institutional Tax, TDS & FEMA Statutory Fixes (P0)", () => {
	describe("TDS Withholding Engine (Finance Act 2025 + Self-Test)", () => {
		it("enforces Finance Act 2025 thresholds (194/194K/193 ₹10K, 194A ₹50K/₹1L) and passes self-test", () => {
			expect(TDS_DIVIDEND.thresholdPerFY).toBe(10_000);
			expect(TDS_MF_INCOME.thresholdPerFY).toBe(10_000);
			expect(TDS_UNLISTED_DEBENTURE_INTEREST.thresholdPerFY).toBe(10_000);
			expect(TDS_BANK_INTEREST.thresholdPerFY).toBe(50_000);

			const seniorBelow = calculateResidentTds("bank_interest_senior_citizen", 95_000, 95_000, true);
			expect(seniorBelow.tdsAmount).toBe(0);

			// Verify incremental Section 194H TDS with priorTds deducted (no double-deduction)
			const payout1 = calculateResidentTds("commission_brokerage", 25_000, 25_000, true, "p1", 0);
			expect(payout1.tdsAmount).toBe(500);
			const payout2 = calculateResidentTds("commission_brokerage", 10_000, 35_000, true, "p1", payout1.tdsAmount);
			expect(payout2.tdsAmount).toBe(200);

			const selfTest = tdsEngineSelfTest();
			expect(selfTest.pass).toBe(true);
		});
	});

	describe("Tax Regime Config (Section 50AA, Old Regime 37% Surcharge, CII 2026-27)", () => {
		it("classifies post-Apr-2023 debt/liquid/overnight MFs as slab-based under Section 50AA", () => {
			expect(isSlabBased("debt", new Date("2026-08-01"), new Date("2024-05-01"))).toBe(true);
			expect(isSlabBased("liquid", new Date("2026-08-01"))).toBe(true);
			expect(isSlabBased("equity", new Date("2026-08-01"))).toBe(false);
			expect(OLD_REGIME_SURCHARGE_SLABS[OLD_REGIME_SURCHARGE_SLABS.length - 1].rate).toBe(0.37);
			expect(COST_INFLATION_INDEX["2026-27"]).toBeGreaterThan(377);
			expect(() => getProvisionalDisclaimer(["debt"])).not.toThrow();
		});
	});

	describe("FEMA Compliance Service (Finance Act 2025 ₹10L TCS & Non-TCS Codes)", () => {
		it("applies ₹10L TCS threshold, 0% on Sec 80E education loans, and 0% on non-TCS purpose codes", () => {
			const below10L = femaComplianceService.calculateTCS(900_000, 0, "S0001_INVEST", false);
			expect(below10L.tcsThresholdINR).toBe(1_000_000);
			expect(below10L.tcsAmount).toBe(0);

			const eduLoan = femaComplianceService.calculateTCS(1_500_000, 0, "S0305", true);
			expect(eduLoan.tcsAmount).toBe(0);

			const nonTcsOdi = femaComplianceService.calculateTCS(2_000_000, 0, "S0001", false);
			expect(nonTcsOdi.tcsAmount).toBe(0);
		});
	});
});
