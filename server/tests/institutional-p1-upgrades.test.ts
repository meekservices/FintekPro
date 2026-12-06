import { describe, it, expect } from "vitest";
import {
	calculateTwrr,
	calculateModifiedDietz,
	calculateBrinsonFachlerAttribution,
} from "../services/quant/performance-attribution-engine";
import { optimizeHierarchicalRiskParity } from "../services/quant/hrp-optimizer";
import { computePortfolioXRay, portfolioXrayEngine } from "../services/portfolio-xray-engine";

describe("Institutional P1 Engine Upgrades (GIPS Attribution, HRP & SSOT)", () => {
	describe("1. GIPS Time-Weighted Rate of Return (TWRR) & Modified Dietz", () => {
		it("geometrically links sub-periods without external cash-flow distortion", () => {
			// Period 1: ₹10L -> ₹11L (+10%)
			// Period 2: Client injects ₹9L (base = ₹20L) -> ₹22L (+10%)
			// Cumulative TWRR must be (1.10 * 1.10) - 1 = 21.00%
			const res = calculateTwrr(
				[
					{ periodId: "H1", startValue: 1_000_000, endValue: 1_100_000 },
					{ periodId: "H2", startValue: 1_100_000, netCashFlow: 900_000, endValue: 2_200_000 },
				],
				365,
				"2026-12-06T12:00:00.000Z",
			);

			expect(res.data.cumulativeTwrrPct).toBeCloseTo(21.0, 2);
			expect(res.data.annualizedTwrrPct).toBeCloseTo(21.0, 2);
			expect(res.engine_version).toBe("1.0.0");
			expect(res.calculation_timestamp).toBe("2026-12-06T12:00:00.000Z");
		});

		it("computes Modified Dietz return accurately for mid-period inflows", () => {
			// Start ₹1,00,000, mid-month (day 15 of 30) inflow ₹1,00,000, end ₹2,15,000
			// Gain = 15,000; Weighted Capital = 100,000 + 0.5 * 100,000 = 150,000 -> 10.00%
			const res = calculateModifiedDietz(100_000, 215_000, 30, [{ amount: 100_000, dayOfPeriod: 15 }]);
			expect(res.data.returnPct).toBeCloseTo(10.0, 2);
			expect(res.data.weightedAverageCapital).toBe(150_000);
			expect(res.data.gainAmount).toBe(15_000);
		});
	});

	describe("2. Brinson-Fachler Performance Attribution", () => {
		it("reconciles Allocation + Selection + Interaction to exact Active Return", () => {
			const res = calculateBrinsonFachlerAttribution(
				[
					{ sector: "Banking", portfolioWeight: 0.40, benchmarkWeight: 0.35, portfolioReturn: 0.16, benchmarkReturn: 0.12 },
					{ sector: "IT", portfolioWeight: 0.30, benchmarkWeight: 0.25, portfolioReturn: 0.22, benchmarkReturn: 0.18 },
					{ sector: "Pharma", portfolioWeight: 0.20, benchmarkWeight: 0.15, portfolioReturn: 0.14, benchmarkReturn: 0.15 },
					{ sector: "Energy", portfolioWeight: 0.10, benchmarkWeight: 0.25, portfolioReturn: 0.06, benchmarkReturn: 0.08 },
				],
				"2026-12-06T12:00:00.000Z",
			);

			const d = res.data;
			expect(Math.abs(d.reconciliationErrorPct)).toBeLessThan(0.001);
			expect(d.totalActiveReturnPct).toBeGreaterThan(0);
			expect(d.totalAllocationEffectPct).toBeGreaterThan(0); // underweighted Energy (8%), overweighted IT (18%)
			expect(d.totalSelectionEffectPct).toBeGreaterThan(0); // outperformed in Banking & IT
			expect(d.sectors.length).toBe(4);
		});
	});

	describe("3. Hierarchical Risk Parity (HRP) Optimizer", () => {
		it("allocates higher weights to lower-volatility defensive assets and sums to 100%", () => {
			const assets = ["NIFTY50", "MIDCAP150", "GILT_DEBT", "GOLD_ETF"];
			// High-vol equities (20%, 28%), low-vol debt (5%) & gold (12%)
			const cov = [
				[0.0400, 0.0448, 0.0005, -0.0024],
				[0.0448, 0.0784, 0.0007, -0.0034],
				[0.0005, 0.0007, 0.0025, 0.0006],
				[-0.0024, -0.0034, 0.0006, 0.0144],
			];

			const res = optimizeHierarchicalRiskParity({
				assets,
				covarianceMatrix: cov,
				calculationTimestamp: "2026-12-06T12:00:00.000Z",
			});

			const w = res.data.weights;
			const sum = Object.values(w).reduce((a, b) => a + b, 0);
			expect(sum).toBeCloseTo(1.0, 4);
			// Debt must receive larger allocation than high-vol Midcap
			expect(w["GILT_DEBT"]).toBeGreaterThan(w["MIDCAP150"]);
			expect(res.data.orderedAssets.length).toBe(4);
			expect(res.data.portfolioVolatilityPct).toBeLessThan(10);
		});

		it("remains numerically stable on singular (perfectly collinear) covariance matrices and enforces maxWeight", () => {
			// Two identical assets (rank-deficient / singular covariance matrix where MVO inversion fails)
			const singularCov = [
				[0.04, 0.04, 0.0],
				[0.04, 0.04, 0.0],
				[0.0, 0.0, 0.01],
			];

			const res = optimizeHierarchicalRiskParity({
				assets: ["STOCK_A", "STOCK_A_DUP", "BOND_B"],
				covarianceMatrix: singularCov,
				maxWeight: 0.45,
			});

			for (const weight of Object.values(res.data.weights)) {
				expect(Number.isFinite(weight)).toBe(true);
				expect(weight).toBeLessThanOrEqual(0.4501);
			}
			const total = Object.values(res.data.weights).reduce((a, b) => a + b, 0);
			expect(total).toBeCloseTo(1.0, 4);
		});
	});

	describe("4. Portfolio X-Ray Canonical SSOT Entrypoint", () => {
		it("exposes both computePortfolioXRay and portfolioXrayEngine from single canonical module", () => {
			expect(typeof computePortfolioXRay).toBe("function");
			expect(portfolioXrayEngine).toBeDefined();
		});
	});
});
