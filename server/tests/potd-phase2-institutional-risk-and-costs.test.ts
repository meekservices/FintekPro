import { describe, expect, it } from "vitest";
import {
	crossAssetCovarianceEngine,
	computeCornishFisherZ,
	CATEGORY_ANNUAL_VOLATILITIES,
} from "../services/picks/cross-asset-covariance-engine";
import { volatilityPositionSizingEngine } from "../services/picks/volatility-position-sizing";
import {
	calculateIndianTransactionCost,
	processFifoSale,
} from "../core/finance/indian-transaction-cost-engine";

describe("Phase 2 Institutional Risk, Vol-Surface & Indian Cost Stack (P1)", () => {
	describe("2.1 EWMA + Ledoit-Wolf Covariance & Cornish-Fisher VaR/CVaR", () => {
		it("includes currency_derivatives volatility baseline and computes Cornish-Fisher tail adjustment", () => {
			expect(CATEGORY_ANNUAL_VOLATILITIES.currency_derivatives).toBeGreaterThan(0);
			const zNormal = 1.645;
			const zFatTail = computeCornishFisherZ(zNormal, -0.8, 3.0);
			expect(zFatTail).toBeGreaterThan(zNormal);
		});

		it("uses EWMA_LEDOIT_WOLF when empirical daily log-return series are supplied and evaluates stress scenarios + riskGate", () => {
			const makeSeries = (seed: number) =>
				Array.from({ length: 40 }, (_, i) => Math.sin(i * 0.4 + seed) * 0.015 - (i % 9 === 0 ? 0.025 : 0));

			const picks: any[] = [
				{ instrumentName: "Reliance Industries", symbol: "RELIANCE", category: "listed_stocks" },
				{ instrumentName: "TCS", symbol: "TCS", category: "listed_stocks" },
				{ instrumentName: "USDINR Futures", symbol: "USDINR", category: "currency_derivatives" },
				{ instrumentName: "Sovereign Gold Bond", symbol: "SGB", category: "sgb" },
			];

			const result = crossAssetCovarianceEngine.analyzeBasket(picks, {
				RELIANCE: makeSeries(1),
				TCS: makeSeries(2),
				USDINR: makeSeries(3),
			});

			expect(result.covarianceMethod).toBe("EWMA_LEDOIT_WOLF");
			expect(result.cornishFisherVaR95_1DayPct).toBeGreaterThan(0);
			expect(result.historicalES95_1DayPct).toBeGreaterThan(0);
			expect(result.stressScenarios).toHaveLength(3);
			expect(result.stressScenarios[2].stressedAnnualVolPct).toBeGreaterThan(result.portfolioAnnualVolatilityPct);
			expect(result.riskGate).toHaveProperty("passed");
		});
	});

	describe("2.3 Almgren-Chriss Square-Root Impact & Indian Statutory Cost/Tax Engine", () => {
		it("enforces 5% ADV participation cap and computes Almgren-Chriss impact bps", () => {
			const illiquid = volatilityPositionSizingEngine.calculateSizing("ILLIQ", 500, 475, 5_000, 1.0);
			const liquid = volatilityPositionSizingEngine.calculateSizing("LIQ", 500, 475, 5_000_000, 1.0);

			expect(illiquid.liquidityTier).toBe("ILLIQUID_CAUTION");
			expect(liquid.liquidityTier).toBe("HIGHLY_LIQUID");
			expect(illiquid.estimatedImpactCostBps).toBeGreaterThan(liquid.estimatedImpactCostBps);
			expect(illiquid.advParticipationPct!).toBeGreaterThan(5);
			expect(illiquid.recommendedWeightPct).toBeLessThan(liquid.recommendedWeightPct);
		});

		it("computes Indian CNC & F&O Options statutory charges accurately", () => {
			const cncBuy = calculateIndianTransactionCost({
				segment: "EQUITY_CNC",
				side: "BUY",
				notionalInr: 100_000,
			});
			expect(cncBuy.sttInr).toBeCloseTo(100, 1); // 0.1%
			expect(cncBuy.stampDutyInr).toBeCloseTo(15, 1); // 0.015%
			expect(cncBuy.totalAllInCostInr).toBeGreaterThan(120);

			const optSell = calculateIndianTransactionCost({
				segment: "FNO_OPTIONS",
				side: "SELL",
				notionalInr: 100_000,
			});
			expect(optSell.sttInr).toBeCloseTo(100, 1); // 0.1% on sell-side option premium
			expect(optSell.stampDutyInr).toBe(0); // buy-only
			expect(optSell.gstInr).toBeGreaterThan(0);
		});

		it("disposes lots in strict FIFO order and separates LTCG (12.5%) vs STCG (20%)", () => {
			const res = processFifoSale({
				symbol: "RELIANCE",
				sellPrice: 1500,
				unitsToSell: 15,
				sellDateIso: "2026-12-11",
				lots: [
					{ lotId: "L1", symbol: "RELIANCE", units: 10, costBasisPerUnit: 1000, purchaseDate: "2025-01-10" }, // >365d -> LTCG (+5000)
					{ lotId: "L2", symbol: "RELIANCE", units: 10, costBasisPerUnit: 1300, purchaseDate: "2026-08-01" }, // <365d -> STCG (+1000 on 5 units)
				],
			});

			expect(res.unitsSold).toBe(15);
			expect(res.realizedLtcgInr).toBe(5000);
			expect(res.realizedStcgInr).toBe(1000);
			expect(res.estimatedTaxLiabilityInr).toBeCloseTo(5000 * 0.125 + 1000 * 0.20, 2); // 625 + 200 = 825
			expect(res.remainingLots).toHaveLength(1);
			expect(res.remainingLots[0].lotId).toBe("L2");
			expect(res.remainingLots[0].units).toBe(5);
		});
	});
});
