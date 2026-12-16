import { describe, it, expect } from "vitest";
import {
	taxEstimationEngine,
	TAX_ESTIMATION_ENGINE_VERSION,
} from "../services/tax/index";
import {
	OptimizerMathEngine,
	OPTIMIZER_MATH_ENGINE_VERSION,
} from "../core/optimizer/index";

describe("Wave 2 — TaxEstimationEngine (FA 2024/2025 Decimal.js)", () => {
	it("computes Sec 111A 20% STCG, Sec 112A 12.5% LTCG above ₹1.25L exemption, and 4% cess deterministically", () => {
		const report = taxEstimationEngine.estimateRebalanceImpact([
			{
				asset_class: "equity",
				action: "SELL",
				estimated_gain_val: 50_000,
				is_long_term: false,
			},
			{
				asset_class: "equity",
				action: "SELL",
				estimated_gain_val: 225_000,
				is_long_term: true,
			},
			{
				asset_class: "equity",
				action: "SELL",
				estimated_gain_val: -10_000,
				is_long_term: false,
			},
			{
				asset_class: "debt",
				action: "BUY",
				estimated_gain_val: 50_000,
				is_long_term: false,
			},
		]);

		// Effective STCG = 50,000 - 10,000 = 40,000 → 20% = 8,000
		// Taxable LTCG = 225,000 - 125,000 = 100,000 → 12.5% = 12,500
		// Base tax = 20,500; 4% cess = 820; Total = 21,320
		expect(report.short_term_gains).toBe(50_000);
		expect(report.long_term_gains).toBe(225_000);
		expect(report.harvested_losses).toBe(10_000);
		expect(report.taxable_ltcg_after_exemption).toBe(100_000);
		expect(report.health_and_education_cess).toBe(820);
		expect(report.total_projected_liability).toBe(21_320);
		expect(report.net_tax_impact_score).toBe(80);
		expect(report.engine_version).toBe(TAX_ESTIMATION_ENGINE_VERSION);
		expect(report.calculation_timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(report.intermediate_steps.length).toBeGreaterThanOrEqual(5);
	});

	it("applies full ₹1,25,000 Sec 112A exemption when LTCG is below threshold", () => {
		const report = taxEstimationEngine.estimateRebalanceImpact([
			{
				asset_class: "equity",
				action: "SELL",
				estimated_gain_val: 100_000,
				is_long_term: true,
			},
		]);

		expect(report.taxable_ltcg_after_exemption).toBe(0);
		expect(report.total_projected_liability).toBe(0);
		expect(report.net_tax_impact_score).toBe(10);
	});
});

describe("Wave 2 — OptimizerMathEngine (Decimal.js)", () => {
	const optimizer = new OptimizerMathEngine();

	it("produces deterministic Mean-Variance weights summing to 1.0000 with metadata", () => {
		const weights = optimizer.generateMeanVarianceAllocation(
			[
				{ id: "equity", expectedReturn: 12, volatility: 18 },
				{ id: "debt", expectedReturn: 7, volatility: 5 },
				{ id: "gold", expectedReturn: 8, volatility: 12 },
			],
			10,
		);

		const sum = weights.reduce((acc, w) => acc + w.weight, 0);
		expect(Number(sum.toFixed(4))).toBe(1);
		for (const w of weights) {
			expect(w.engine_version).toBe(OPTIMIZER_MATH_ENGINE_VERSION);
			expect(w.calculation_timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		}
	});

	it("produces deterministic Risk Parity weights summing to 1.0000 and handles empty input", () => {
		expect(optimizer.generateRiskParityAllocation([])).toEqual([]);

		const weights = optimizer.generateRiskParityAllocation([
			{ id: "equity", expectedReturn: 12, volatility: 20 },
			{ id: "debt", expectedReturn: 7, volatility: 5 },
			{ id: "gold", expectedReturn: 8, volatility: 10 },
		]);

		const sum = weights.reduce((acc, w) => acc + w.weight, 0);
		expect(Number(sum.toFixed(4))).toBe(1);
		// Lower volatility asset (debt) must get the highest risk-parity weight
		const debt = weights.find((w) => w.asset_class === "debt")!;
		const equity = weights.find((w) => w.asset_class === "equity")!;
		expect(debt.weight).toBeGreaterThan(equity.weight);
	});
});
