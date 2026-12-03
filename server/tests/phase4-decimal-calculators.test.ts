import { describe, it, expect, vi } from "vitest";
import {
	computeXIRR,
	computeXIRRExplained,
	computeCAGR,
	computeMaxDrawdown,
	computeSharpe,
	XIRR_ENGINE_VERSION,
} from "../services/xirr-calculator";
import {
	calculateAccruedInterest,
	calculateCurrentYield,
	calculateBondPrice,
	calculateYieldToMaturity,
	calculateMacaulayDuration,
	calculateModifiedDuration,
	calculateConvexity,
	calculateBondAnalyticsExplained,
	BOND_CALCULATOR_ENGINE_VERSION,
} from "../bond-calculator";
import {
	indianTaxCalculator,
	INDIAN_TAX_CALCULATOR_ENGINE_VERSION,
} from "../services/indian-tax-calculator";

vi.mock("../clients/python-client", () => ({
	callPython: vi.fn().mockResolvedValue(null), // Force TS Decimal path
}));

describe("Phase 4 Decimal Precision Calculators", () => {
	describe("xirr-calculator (Decimal.js)", () => {
		it("produces deterministic XIRR with explainability and version metadata", () => {
			const flows = [
				{ date: new Date("2024-01-01"), amount: 100000 },
				{ date: new Date("2025-01-01"), amount: -112000 },
			];
			const r1 = computeXIRRExplained(flows);
			const r2 = computeXIRRExplained(flows);

			expect(r1.isConverged).toBe(true);
			expect(r1.engine_version).toBe(XIRR_ENGINE_VERSION);
			expect(r1.xirr).toBeCloseTo(0.12, 2);
			expect(r1.xirr).toBe(r2.xirr);
			expect(r1.calculation_timestamp).toBeTruthy();
			expect(r1.formula_applied).toContain("SUM");
			expect(r1.inputs_used?.cashFlowCount).toBe(2);
			expect(computeXIRR(flows)).toBe(r1.xirr);
		});

		it("computes CAGR, MaxDrawdown, and Sharpe without float drift", () => {
			expect(computeCAGR(100, 121, 2)).toBe(0.1);
			expect(computeMaxDrawdown([100, 125, 100, 150])).toBe(0.2);
			expect(computeSharpe([0.01, -0.005, 0.015, 0.002, 0.008], 0.065, 252)).toBeGreaterThan(0);
		});
	});

	describe("bond-calculator (Decimal.js fallback)", () => {
		it("computes exact bond price, current yield, YTM, duration, and convexity", async () => {
			const parPrice = calculateBondPrice({
				faceValue: 1000,
				couponRate: 8,
				yieldToMaturity: 8,
				yearsToMaturity: 5,
				frequency: "semi_annual",
			});
			expect(parPrice).toBe(1000);

			const cy = calculateCurrentYield({
				faceValue: 1000,
				currentPrice: 950,
				couponRate: 9.5,
			});
			expect(cy).toBe(10);

			const ytm = await calculateYieldToMaturity({
				faceValue: 1000,
				currentPrice: 1000,
				couponRate: 8,
				yearsToMaturity: 5,
				frequency: "semi_annual",
			});
			expect(ytm).toBeCloseTo(8, 1);

			const macDur = await calculateMacaulayDuration({
				faceValue: 1000,
				couponRate: 8,
				yieldToMaturity: 8,
				yearsToMaturity: 5,
				frequency: "semi_annual",
			});
			expect(macDur).toBeGreaterThan(3.5);
			expect(macDur).toBeLessThan(5);

			const modDur = await calculateModifiedDuration({
				macaulayDuration: macDur,
				yieldToMaturity: 8,
				frequency: "semi_annual",
			});
			expect(modDur).toBeLessThan(macDur);

			const conv = await calculateConvexity({
				faceValue: 1000,
				couponRate: 8,
				yieldToMaturity: 8,
				yearsToMaturity: 5,
				frequency: "semi_annual",
			});
			expect(conv).toBeGreaterThan(0);

			const accrued = calculateAccruedInterest({
				faceValue: 1000,
				couponRate: 7.3,
				lastCouponDate: new Date("2025-01-01"),
				settlementDate: new Date("2025-04-01"),
				frequency: "annual",
			});
			expect(accrued).toBe(18);

			const explained = await calculateBondAnalyticsExplained({
				faceValue: 1000,
				currentPrice: 1000,
				couponRate: 8,
				yearsToMaturity: 5,
				frequency: "semi_annual",
			});
			expect(explained.engine_version).toBe(BOND_CALCULATOR_ENGINE_VERSION);
			expect(explained.calculation_timestamp).toBeTruthy();
			expect(explained.ytmPct).toBeCloseTo(8, 1);
		});
	});

	describe("indian-tax-calculator (Decimal.js)", () => {
		it("preserves IEEE-free integer rounding on Cess, Surcharge Marginal Relief & Version", () => {
			const res = indianTaxCalculator.calculateComprehensive({
				assessmentYear: "2025-26",
				regime: "new",
				entityType: "individual",
				ageCategory: "below_60",
				salary: {
					basicSalary: 5175000,
					dearnessAllowance: 0,
					hraReceived: 0,
					specialAllowance: 0,
					rentPaidPerYear: 0,
					isMetroCity: false,
					ltaReceived: 0,
					employerNps80CCD2: 0,
					otherAllowances: 0,
					perquisites: 0,
					professionalTax: 0,
				},
			});
			expect(res.success).toBe(true);
			expect(res.meta.engine_version).toBe(INDIAN_TAX_CALCULATOR_ENGINE_VERSION);
			expect(res.data.totalTaxableIncome).toBe(5100000);
			// Marginal relief applies slightly above 50L threshold:
			expect(res.data.marginalReliefAmount).toBeGreaterThan(0);
			expect(res.data.healthAndEducationCess).toBe(
				Math.round((res.data.taxAfterRebate + res.data.surchargeAmount) * 0.04),
			);
		});
	});
});
