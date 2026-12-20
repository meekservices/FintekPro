import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
	const dbExecuted: string[] = [];
	const readDbExecuted: string[] = [];
	let portfoliosRows: any[] = [];
	let holdingsRows: any[] = [];

	const readDbMock = {
		execute: vi.fn(async (queryObj: any) => {
			const txt = JSON.stringify(queryObj ?? "");
			readDbExecuted.push(txt);
			if (txt.includes("bond_catalog")) {
				return {
					rows: [
						{
							id: "b-bad",
							isin: "INESYNTHETIC",
							issuerName: "Fake Issuer",
							creditRating: "AAA",
							couponRate: "22.5",
							yieldToMaturity: "23.0",
						},
						{
							id: "b-ok",
							isin: "INE020B08EP4",
							issuerName: "REC Limited",
							creditRating: "AAA",
							couponRate: "7.85",
							yieldToMaturity: "7.90",
						},
					],
				};
			}
			if (txt.includes("listed_stocks")) {
				return {
					rows: [
						{
							id: "s-ret",
							symbol: "SABTNL",
							isActive: true,
							marketCapValue: "100000000",
							marketCapCategory: "Small Cap",
						},
					],
				};
			}
			if (txt.includes("instrument_master")) {
				return { rows: [] };
			}
			return { rows: [] };
		}),
		select: vi.fn(() => {
			const chain: any = {
				from: vi.fn((table: any) => {
					chain.__table = String(table?.[Symbol.for("drizzle:Name")] ?? "");
					return chain;
				}),
				where: vi.fn(() => chain),
				limit: vi.fn(async () => {
					if (chain.__table === "portfolios") return portfoliosRows;
					if (chain.__table === "portfolio_holdings") return holdingsRows;
					if (chain.__table === "quant_governance_policy") {
						return [
							{
								id: 1,
								riskProfile: "moderate",
								useMvo: true,
								useBlackLitterman: false,
								useAiDriftPrediction: false,
								riskAversion: 2.5,
								tau: 0.05,
								tacticalBudget: 0.1,
								driftProbabilityTrigger: 0.7,
								maxAssetWeight: 0.6,
								minAssetWeight: 0.0,
								covarianceLookbackDays: 250,
								ewmaSpan: 60,
								shrinkageIntensity: 0.5,
								solverMaxIterations: 1000,
								solverTolerance: 1e-8,
							},
						];
					}
					return [];
				}),
				// biome-ignore lint/suspicious/noThenProperty: Drizzle query builders are awaitable thenables
				then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
					const rows =
						chain.__table === "portfolios"
							? portfoliosRows
							: chain.__table === "portfolio_holdings"
								? holdingsRows
								: [];
					return Promise.resolve(rows).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	const dbMock = {
		execute: vi.fn(async (queryObj: any) => {
			dbExecuted.push(JSON.stringify(queryObj ?? ""));
			return { rows: [] };
		}),
		select: readDbMock.select,
		insert: vi.fn(() => ({
			values: vi.fn(async () => []),
		})),
	};

	return {
		dbExecuted,
		readDbExecuted,
		readDbMock,
		dbMock,
		setPortfolioData(p: any[], h: any[]) {
			portfoliosRows = p;
			holdingsRows = h;
		},
	};
});

vi.mock("../db", () => ({
	db: hoisted.dbMock,
	readDb: hoisted.readDbMock,
}));

vi.mock("../services/quant/mvo-engine", () => ({
	mvoEngine: {
		run: vi.fn(async () => {
			throw new Error("Singular covariance matrix in test");
		}),
	},
}));

vi.mock("../services/market-regime-detector", () => ({
	detectRegime: vi.fn(async () => ({ regime: "bear", confidence: 0.9, volatilitySigma: 3.5 })),
}));

vi.mock("../services/macro/global-market-intelligence-engine", () => ({
	globalMarketIntelligenceEngine: {
		getIntelligenceReport: vi.fn(async () => null),
	},
}));

import { runMasterDataQuarantineAudit } from "../services/master-data-quarantine-sentinel";
import { quantOrchestrator } from "../services/quant/quant-orchestrator";
import { computePortfolioXRay } from "../services/portfolio/portfolio-xray-engine";
import { taxLossHarvestingScanner } from "../services/tax-loss-harvesting-scanner";
import { taxOrchestrator } from "../services/tax-orchestrator";
import { evaluateStockInstitutionalGuardrails } from "../services/picks/stock-strategy";
import { signalOrchestrator, SIGNAL_ORCHESTRATOR_VERSION } from "../services/signal-orchestrator";
import { telemetryBus } from "../services/engine-telemetry-bus";
import { engineLearningOrchestrator } from "../services/engine-learning-orchestrator";

describe("Wave 2 Engine Fleet Synergy & Disconnect Activation", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		hoisted.dbExecuted.length = 0;
		hoisted.readDbExecuted.length = 0;
		hoisted.setPortfolioData([], []);
	});

	it("MasterDataQuarantineSentinel scans via readDb and auto-quarantines invalid bonds & retired symbols", async () => {
		const res = await runMasterDataQuarantineAudit({ autoQuarantine: true });
		expect(hoisted.readDbExecuted.length).toBe(3);
		expect(res.data.criticalCount).toBeGreaterThanOrEqual(2);
		expect(res.data.quarantinedCount).toBeGreaterThanOrEqual(2);
		expect(hoisted.dbExecuted.some((q) => q.includes("bond_catalog"))).toBe(true);
		expect(hoisted.dbExecuted.some((q) => q.includes("listed_stocks"))).toBe(true);
	});

	it("QuantOrchestrator falls back cleanly to matrix-inversion-free HRP when MVO fails", async () => {
		const out = await quantOrchestrator.run({
			assetsData: [
				{
					category: "LARGE_CAP",
					returns: [0.01, -0.02, 0.015, 0.005, -0.01, 0.02, -0.005, 0.012, -0.008, 0.009, 0.011, -0.006],
					volatility: 0.16,
					expectedReturn: 0.12,
					currentWeight: 0.5,
				} as any,
				{
					category: "DEBT",
					returns: [0.001, 0.002, 0.001, 0.0, 0.002, 0.001, 0.0015, 0.0005, 0.002, 0.001, 0.001, 0.002],
					volatility: 0.05,
					expectedReturn: 0.07,
					currentWeight: 0.5,
				} as any,
			],
			driftMetrics: [],
			riskProfile: "moderate",
			toleranceBandPct: 5,
		});

		expect(out.usedHrp).toBe(true);
		expect(out.hrpResult).toBeDefined();
		expect(Object.keys(out.optimizedWeights)).toEqual(expect.arrayContaining(["LARGE_CAP", "DEBT"]));
		const totalWeight = Object.values(out.optimizedWeights).reduce((s, w) => s + w, 0);
		expect(totalWeight).toBeCloseTo(1, 3);
		expect(out.modelVersions.some((v) => v.startsWith("hrp@"))).toBe(true);
	});

	it("PortfolioXrayEngine computes deterministic Brinson-Fachler attribution capturing regular-plan fee drag", () => {
		const xray = computePortfolioXRay({
			equityMutualFunds: 1_000_000,
			directStocks: 0,
			debtAndFD: 400_000,
			goldAndCommodities: 100_000,
			cashAndLiquid: 0,
			riskProfile: "balanced",
		});

		expect(xray.brinsonAttribution).toBeDefined();
		expect(xray.brinsonAttribution!.sectors.length).toBe(4);
		expect(xray.brinsonAttribution!.totalSelectionEffectPct).toBeLessThan(0);
		expect(Math.abs(xray.brinsonAttribution!.reconciliationErrorPct)).toBeLessThan(0.01);
	});

	it("TaxLossHarvestingScanner & TaxOrchestrator unify Budget 2024 TLH + Sec 112A ₹1.25L exempt LTCG harvesting", async () => {
		const longAgo = new Date(Date.now() - 500 * 86_400_000).toISOString();
		hoisted.setPortfolioData(
			[{ id: "pf-tax-1", name: "Tax Test" }],
			[
				{
					id: "lot-gain",
					portfolioId: "pf-tax-1",
					symbol: "HDFCBANK",
					isin: "INE040A01034",
					assetType: "EQUITY",
					quantity: "100",
					avgPrice: "1000",
					investedValue: "100000",
					currentValue: "150000",
					purchaseDate: longAgo,
				},
				{
					id: "lot-loss",
					portfolioId: "pf-tax-1",
					symbol: "TCS",
					isin: "INE467B01029",
					assetType: "EQUITY",
					quantity: "10",
					avgPrice: "4000",
					investedValue: "40000",
					currentValue: "30000",
					purchaseDate: new Date(Date.now() - 100 * 86_400_000).toISOString(),
				},
			],
		);

		const scan = await taxLossHarvestingScanner.scanPortfolio("pf-tax-1", {
			realizedStcg: 20_000,
			realizedLtcg: 0,
		});
		expect(scan.lotOptimization).toBeDefined();
		expect(scan.exemptLtcgHarvestCount).toBe(1);
		expect(scan.lotOptimization!.taxPositionCurrentFY.netImmediateTaxSaved).toBeGreaterThan(0);

		const direct = taxOrchestrator.evaluateCapitalGainsHarvesting(
			[
				{
					lotId: "1",
					symbol: "INFY",
					assetType: "EQUITY",
					buyDate: "2024-01-01",
					buyPrice: 1200,
					quantity: 50,
					currentPrice: 1600,
				},
			],
			{ realizedStcg: 0, realizedLtcg: 0 },
			"2026-12-20",
		);
		expect(direct.recommendations[0].action).toBe("REALIZE_EXEMPT_LTCG");
	});

	it("StockStrategy institutional guardrails enforce ASM Stage II+, GSM Stage I+, and circuit-band vetoes", () => {
		const report = evaluateStockInstitutionalGuardrails({
			symbol: "RISKY",
			currentPrice: 120,
			timeHorizon: "short_term",
			broadSectorId: "financials",
			isLargeCap: false,
			averageVolume: 500_000,
			asmStage: 2,
			gsmStage: 1,
			pctFromCircuitBand: 0.3,
		});

		expect(report.passed).toBe(false);
		expect(report.checksEvaluated).toContain("EXCHANGE_SURVEILLANCE_ASM_GSM_GATE");
		expect(report.failedGuardrails).toEqual(
			expect.arrayContaining([
				"EXCHANGE_ASM_STAGE_2_VETO",
				"EXCHANGE_GSM_STAGE_1_VETO",
				"EXCHANGE_CIRCUIT_BAND_PROXIMITY_VETO",
			]),
		);
	});

	it("SignalOrchestrator emits telemetry and EngineLearningOrchestrator registers all 3 newly activated engines", async () => {
		const spy = vi.spyOn(telemetryBus, "report");
		const resolved = signalOrchestrator.resolveSignals([], []);
		expect(resolved).toEqual([]);
		expect(SIGNAL_ORCHESTRATOR_VERSION).toBe("1.1.0");
		expect(spy).toHaveBeenCalledWith(
			expect.objectContaining({
				engineId: "signal-orchestrator",
				meta: expect.objectContaining({ engineVersion: "1.1.0" }),
			}),
		);
		spy.mockRestore();

		const status = await engineLearningOrchestrator.getStatus();
		const ids = new Set(status.engines.map((e) => e.engineId));
		expect(ids.has("master-data-quarantine-sentinel")).toBe(true);
		expect(ids.has("hrp-optimizer")).toBe(true);
		expect(ids.has("performance-attribution-engine")).toBe(true);
	});
});
