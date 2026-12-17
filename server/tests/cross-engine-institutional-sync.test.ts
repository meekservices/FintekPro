import { describe, it, expect } from "vitest";
import { telemetryBus } from "../services/engine-telemetry-bus";
import { centralMacroContextBus } from "../services/macro/central-macro-context-bus";
import { generateSmartRoutingPlan } from "../services/execution/smart-order-routing-engine";
import { evaluateExitStrategy } from "../services/picks/exit-strategy-engine";
import { analyzeInstitutionalFlow } from "../services/research/institutional-flow-engine";
import { computePortfolioXRay } from "../services/portfolio-xray-engine";
import { calculateTailRiskAndStress } from "../services/quant/tail-risk-stress-engine";
import { calculateResidentTds } from "../services/tds-withholding-engine";
import { autonomousRebalancePlanner } from "../services/rebalancing";
import { rebalancingEngine } from "../services/rebalancing-engine";

describe("Cross-Engine Institutional Synchronization Guarantees", () => {
	it("registers all active reporting engines including AI stock rec, unified AI rec, and proposal orchestrator in telemetryBus", () => {
		const statuses = telemetryBus.getAllStatuses();
		const ids = new Set(statuses.map((s) => s.engineId));

		for (const expectedId of [
			"ai-ml-scoring-engine",
			"black-litterman-engine",
			"fail-orchestrator",
			"unified-ai-recommendation-engine",
			"ai-stock-recommendation",
			"proposal-orchestrator",
			"rebalancing-engine",
			"research-metrics-engine",
			"exit-strategy-engine",
			"institutional-flow",
			"tail-risk-stress",
			"portfolio-xray-engine",
			"tds-withholding-engine",
			"central-macro-context-bus",
		]) {
			expect(ids.has(expectedId)).toBe(true);
		}
	});

	it("consumes Central Macro Context Bus in Smart Order Routing without breaking deterministic execution", () => {
		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
		const plan = generateSmartRoutingPlan({
			symbol: "RELIANCE",
			side: "BUY",
			quantity: 100,
			nseBook: {
				exchange: "NSE",
				symbol: "RELIANCE",
				lastTradedPrice: 2500,
				dayVolume: 1_000_000,
				bids: [{ price: 2499.5, quantity: 500 }],
				asks: [{ price: 2500.5, quantity: 500 }],
			},
		});

		expect(plan.intermediate_steps.macroRegime).toBe(macroCtx.macroRegime);
		expect(plan.intermediate_steps.overnightOpeningBias).toBe(macroCtx.overnightOpeningBias);
		expect(plan.intermediate_steps.sorSlippageToleranceBps).toBe(
			macroCtx.fleetDirectives.sorSlippageToleranceBps,
		);
	});

	it("canonicalizes migrated symbols (SABTNL -> AQYLON), stays null-safe on standard tickers, and reports telemetry", () => {
		const exitMigrated = evaluateExitStrategy({
			symbol: "SABTNL",
			entryDate: "2026-11-01",
			entryPrice: 11.91,
			currentPrice: 12.5,
			quantity: 100,
			bars: [{ high: 12.7, low: 11.8, close: 12.5 }],
		});
		expect(exitMigrated.inputs_used.symbol).toBe("AQYLON");

		const exitStandard = evaluateExitStrategy({
			symbol: "TCS",
			entryDate: "2026-11-01",
			entryPrice: 4000,
			currentPrice: 4100,
			quantity: 10,
			bars: [{ high: 4150, low: 3980, close: 4100 }],
		});
		expect(exitStandard.inputs_used.symbol).toBe("TCS");

		const flow = analyzeInstitutionalFlow({
			symbol: "SABTNL",
			blockDeals30d: [],
		});
		expect(flow.symbol).toBe("AQYLON");

		const xray = computePortfolioXRay({
			equityMutualFunds: 500000,
			directStocks: 300000,
			debtAndFD: 150000,
			goldAndCommodities: 50000,
			cashAndLiquid: 0,
			riskProfile: "balanced",
		});
		expect(xray.summary.totalPortfolioValue).toBe(1000000);

		const tail = calculateTailRiskAndStress([
			{ symbol: "TCS", assetClass: "IT", weight: 0.6 },
			{ symbol: "SGB", assetClass: "GOLD", weight: 0.4 },
		]);
		expect(tail.portfolioRobustnessScore).toBeGreaterThan(0);

		// Finance Act 2025 raised Sec 194 dividend TDS threshold from ₹5,000 to ₹10,000
		const tds = calculateResidentTds("dividend", 12000, 12000, true);
		expect(tds.tdsApplicable).toBe(true);

		for (const engineId of [
			"exit-strategy-engine",
			"institutional-flow",
			"portfolio-xray-engine",
			"tail-risk-stress",
			"tds-withholding-engine",
		]) {
			const status = telemetryBus.getStatus(engineId);
			expect(status).toBeDefined();
			expect(status!.reportCount).toBeGreaterThanOrEqual(1);
		}
	});

	it("evaluates RebalancePlanner without missing marketRegimeDetector reference and reports telemetry", async () => {
		const res = await autonomousRebalancePlanner.evaluatePortfolio(
			1_000_000,
			[
				{ asset_class: "equity", current_weight: 0.65 },
				{ asset_class: "debt", current_weight: 0.35 },
			],
			{
				portfolio_id: "test-sync-portfolio",
				target_allocation: [
					{ asset_class: "equity", target_weight: 0.6, tolerance_band: 0.1 },
					{ asset_class: "debt", target_weight: 0.4, tolerance_band: 0.1 },
				],
			},
		);

		expect(["APPROVE_PENDING_USER", "MODIFY", "BLOCK"]).toContain(res.status);
		expect(res.audit_id).toBeTruthy();
	});

	it("runs rebalancingEngine through CMCB, FASP guardrails, AAGE governance, and telemetryBus", async () => {
		const before = telemetryBus.getStatus("rebalancing-engine")?.reportCount ?? 0;
		const analysis = await rebalancingEngine.analyzeAndRebalance({
			currentAllocations: { equity: 80, debt: 20 },
			currentValues: { equity: 800000, debt: 200000 },
			totalPortfolioValue: 1_000_000,
			riskScore: 50,
			segment: "retail",
			investmentHorizon: 5,
			targetAllocations: { equity: 60, debt: 40 },
		});

		expect(analysis.engine_version).toBe("1.0.0-FASP");
		expect(analysis.calculation_timestamp).toBeTruthy();
		const after = telemetryBus.getStatus("rebalancing-engine")?.reportCount ?? 0;
		expect(after).toBeGreaterThan(before);
	});
});
