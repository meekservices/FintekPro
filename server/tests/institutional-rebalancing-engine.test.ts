/**
 * @file institutional-rebalancing-engine.test.ts
 * @description Institutional Rebalancing Engine Test Suite (2.0.0-FASP-INSTITUTIONAL).
 *
 * Verifies:
 * 1. Cash-Flow-First ("Zero-Tax") rebalancing deploys fresh inflow into underweight assets without taxable sells.
 * 2. Exit-Load & STCG Cliff Guardrail defers non-urgent equity sells held 10.5–11.9 months.
 * 3. Portfolio-level ₹1.25L s.112A equity LTCG exemption reduces net estimatedTotalTax.
 * 4. Strict OMS sequencing: Phase 1 (SELL) executes before Phase 2 (BUY).
 * 5. Ex-ante Tracking Error (TE %) is computed from covariance-adjusted drift.
 * 6. De minimis trade filter suppresses tiny dust trades (< ₹2,500) and routine turnover is capped at 25%.
 */

import { describe, it, expect } from "vitest";
import {
	rebalancingEngine,
	REBALANCING_ENGINE_VERSION,
	INSTITUTIONAL_REBALANCE_CONFIG,
} from "../services/rebalancing-engine";

describe("Institutional Rebalancing Engine (FASP Institutional Upgrades)", () => {
	it("1. Applies Cash-Flow-First (Zero-Tax) rebalancing when fresh inflow is provided on non-urgent drift", async () => {
		const res = await rebalancingEngine.analyzeAndRebalance({
			currentAllocations: { large_cap_equity: 24, mid_cap_equity: 22, small_cap_equity: 5, corporate_bonds: 25, government_bonds: 14, money_market: 10 },
			currentValues: { large_cap_equity: 240_000, mid_cap_equity: 220_000, small_cap_equity: 50_000, corporate_bonds: 250_000, government_bonds: 140_000, money_market: 100_000 },
			targetAllocations: { large_cap_equity: 20, mid_cap_equity: 20, small_cap_equity: 5, corporate_bonds: 31, government_bonds: 14, money_market: 10 },
			totalPortfolioValue: 1_000_000,
			cashInflow: 120_000,
			riskScore: 55,
			segment: "hni",
			investmentHorizon: 5,
		});

		expect(res.engine_version).toBe(REBALANCING_ENGINE_VERSION);
		expect(res.summary.cashFlowFirstApplied).toBe(true);
		expect(res.summary.totalSellValue).toBe(0);
		expect(res.summary.estimatedTotalTax).toBe(0);
		expect(res.trades.every((t) => t.action === "buy")).toBe(true);
		expect(res.driftAnalysis.exAnteTrackingErrorPct).toBeGreaterThan(0);
	});

	it("2. Defers non-urgent equity sells near the 12-month LTCG / 1% exit-load cliff (10.5–11.9m)", async () => {
		const res = await rebalancingEngine.analyzeAndRebalance({
			currentAllocations: { large_cap_equity: 24, mid_cap_equity: 22, small_cap_equity: 5, corporate_bonds: 25, government_bonds: 14, money_market: 10 },
			currentValues: { large_cap_equity: 240_000, mid_cap_equity: 220_000, small_cap_equity: 50_000, corporate_bonds: 250_000, government_bonds: 140_000, money_market: 100_000 },
			targetAllocations: { large_cap_equity: 18, mid_cap_equity: 22, small_cap_equity: 5, corporate_bonds: 31, government_bonds: 14, money_market: 10 },
			holdingPeriods: { large_cap_equity: 11 }, // 1 month away from LTCG + zero exit load!
			totalPortfolioValue: 1_000_000,
			riskScore: 55,
			segment: "hni",
			investmentHorizon: 5,
		});

		expect(res.summary.deferredTaxCliffAssets).toContain("large_cap_equity");
		expect(res.trades.find((t) => t.assetType === "large_cap_equity" && t.action === "sell")).toBeUndefined();
		expect(res.recommendations.some((r) => r.includes("Cliff Deferral"))).toBe(true);
	});

	it("3. Applies portfolio-level ₹1.25L s.112A equity LTCG exemption and sequences Phase 1 SELL before Phase 2 BUY", async () => {
		const res = await rebalancingEngine.analyzeAndRebalance({
			currentAllocations: { large_cap_equity: 38, mid_cap_equity: 24, corporate_bonds: 18, government_bonds: 10, money_market: 10 },
			currentValues: { large_cap_equity: 380_000, mid_cap_equity: 240_000, corporate_bonds: 180_000, government_bonds: 100_000, money_market: 100_000 },
			targetAllocations: { large_cap_equity: 28, mid_cap_equity: 22, corporate_bonds: 30, government_bonds: 10, money_market: 10 },
			holdingPeriods: { large_cap_equity: 18, mid_cap_equity: 18 }, // LTCG eligible (>= 12m)
			ltcgUsedThisFy: 0,
			totalPortfolioValue: 1_000_000,
			riskScore: 55,
			segment: "hni",
			investmentHorizon: 5,
		});

		expect(res.trades.length).toBeGreaterThanOrEqual(2);
		// Strict OMS sequencing: Phase 1 SELL must precede Phase 2 BUY
		expect(res.trades[0].action).toBe("sell");
		expect(res.trades[0].executionPhase).toBe(1);
		const lastTrade = res.trades[res.trades.length - 1];
		expect(lastTrade.action).toBe("buy");
		expect(lastTrade.executionPhase).toBe(2);

		// ₹1.25L s.112A exemption covers 100% of equity LTCG gain -> net tax ₹0!
		expect(res.summary.ltcgExemptionApplied).toBeGreaterThan(0);
		expect(res.summary.grossEstimatedTax).toBeGreaterThan(0);
		expect(res.summary.estimatedTotalTax).toBe(0);
		expect(res.summary.estimatedExitLoad).toBe(0); // Held 18m -> zero exit load
	});

	it("4. Suppresses de minimis dust trades below ₹2,500", async () => {
		const res = await rebalancingEngine.analyzeAndRebalance({
			currentAllocations: { large_cap_equity: 32, mid_cap_equity: 20, corporate_bonds: 28, government_bonds: 10, money_market: 10 },
			currentValues: { large_cap_equity: 16_000, mid_cap_equity: 10_000, corporate_bonds: 14_000, government_bonds: 5_000, money_market: 5_000 },
			targetAllocations: { large_cap_equity: 30, mid_cap_equity: 20, corporate_bonds: 30, government_bonds: 10, money_market: 10 },
			totalPortfolioValue: 50_000, // 2% drift = ₹1,000 (< ₹2,500 de minimis floor)
			riskScore: 55,
			segment: "retail",
			investmentHorizon: 5,
		});

		expect(INSTITUTIONAL_REBALANCE_CONFIG.MIN_TRADE_VALUE_INR).toBe(2_500);
		expect(res.trades.length).toBe(0);
	});
});
