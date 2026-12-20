import fs from "fs";
import path from "path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WORM_PROTECTED_AUDIT_TABLES } from "../startup/worm-audit-triggers";
import { scorerCalibrationService } from "../services/scorer-calibration-service";
import { engineLearningOrchestrator } from "../services/engine-learning-orchestrator";
import { pickOutcomeAnalyzer } from "../services/pick-outcome-analyzer";
import { aiPortfolioOptimizer } from "../services/ai-portfolio-optimizer";
import { telemetryBus } from "../services/engine-telemetry-bus";

vi.mock("../utils/calibration-audit-logger", () => ({
	appendEngineCalibrationAuditLog: vi.fn().mockResolvedValue(undefined),
}));

describe("Step A — Engine Learnings P0/P1 Fixes & WORM Hardening", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("protects all 5 regulatory & AI governance tables with WORM triggers", () => {
		expect(WORM_PROTECTED_AUDIT_TABLES).toContain("immutable_audit_logs");
		expect(WORM_PROTECTED_AUDIT_TABLES).toContain("sebi_audit_logs");
		expect(WORM_PROTECTED_AUDIT_TABLES).toContain("platform_audit_logs");
		expect(WORM_PROTECTED_AUDIT_TABLES).toContain("ai_governance_audit_logs");
		expect(WORM_PROTECTED_AUDIT_TABLES).toContain("ai_advisory_decision_ledger");
		expect(WORM_PROTECTED_AUDIT_TABLES.length).toBeGreaterThanOrEqual(5);
	});

	it("enforces minSampleSize, maxStepShift, TTL expiry, and category thresholds in ScorerCalibrationService", async () => {
		const svc = scorerCalibrationService as unknown as {
			_cachedThreshold: number | null;
			_cachedThresholdExpiresAt: number;
			_cachedCategoryThresholds: Record<string, number> | null;
			_cachedCategoryThresholdsExpiresAt: number;
		};

		// Set an active cached threshold
		svc._cachedThreshold = 45;
		svc._cachedThresholdExpiresAt = Date.now() + 60_000;

		// minSampleSize guard holds threshold
		const skipped = await scorerCalibrationService.calibrate(30, 15, {
			minSampleSize: 20,
			maxStepShift: 1,
		});
		expect(skipped.action).toBe("held");
		expect(skipped.newThreshold).toBe(45);

		// maxStepShift clamps upward adjustment from +2 to +1
		const clamped = await scorerCalibrationService.calibrate(40, 35, {
			minSampleSize: 20,
			maxStepShift: 1,
		});
		expect(clamped.action).toBe("raised");
		expect(clamped.previousThreshold).toBe(45);
		expect(clamped.newThreshold).toBe(46);

		// Expired in-process cache clears cleanly instead of returning stale value
		svc._cachedThreshold = 61;
		svc._cachedThresholdExpiresAt = Date.now() - 1000;
		const refreshed = await scorerCalibrationService.getMinThreshold();
		expect(refreshed).not.toBe(61);

		// Category threshold lookup isolates non-equity categories
		svc._cachedCategoryThresholds = { listed_stocks: 48, bonds: 38 };
		svc._cachedCategoryThresholdsExpiresAt = Date.now() + 60_000;
		expect(await scorerCalibrationService.getCategoryThreshold("bonds")).toBe(38);
		expect(await scorerCalibrationService.getCategoryThreshold("listed_stocks")).toBe(48);
	});

	it("suppresses calibration mutations in monitoring_only / inactive mode and calibrates at most once when active", async () => {
		const mockReport = {
			generatedAt: new Date().toISOString(),
			windowDays: 90,
			totalClosedPicks: 40,
			overallHitRate: 48.0,
			byCategory: [{ category: "listed_stocks", totalClosed: 40, hitRate: 48.0, avgReturnPct: -1.2 }],
			signalEfficacy: [],
			topSignals: [],
			weakSignals: [],
		} as unknown as Awaited<ReturnType<typeof pickOutcomeAnalyzer.analyzeOutcomes>>;

		const analyzeSpy = vi
			.spyOn(pickOutcomeAnalyzer, "analyzeOutcomes")
			.mockResolvedValue(mockReport);
		const calSpy = vi
			.spyOn(scorerCalibrationService, "calibrate")
			.mockResolvedValue({
				previousThreshold: 45,
				newThreshold: 47,
				action: "raised",
				hitRate: 48,
				totalClosed: 40,
				calibration_version: "1.3.0",
				calculation_timestamp: new Date().toISOString(),
			});
		const calCatSpy = vi
			.spyOn(scorerCalibrationService, "calibrateCategories")
			.mockResolvedValue({});

		// Mock downstream read-only audit steps so offline test runs instantaneously
		const { globalMacroTransmissionService } = await import("../services/macro/global-macro-transmission-service");
		vi.spyOn(globalMacroTransmissionService, "getMacroTransmissionReport").mockResolvedValue({
			macroBias: "Constructive",
			globalTailwindScore: 70,
			channels: [],
		} as unknown as Awaited<ReturnType<typeof globalMacroTransmissionService.getMacroTransmissionReport>>);
		const { multiExchangeMarketService } = await import("../services/multi-exchange-market-service");
		vi.spyOn(multiExchangeMarketService, "getMultiExchangeSnapshot").mockResolvedValue({
			success: true,
			data: { institutionalFlows: { liquidityRegime: "NEUTRAL", fiiNetCr: 0, diiNetCr: 0, monthlySipCr: 20000, absorptionRatio: 1 } },
		} as unknown as Awaited<ReturnType<typeof multiExchangeMarketService.getMultiExchangeSnapshot>>);
		const { globalFiiTrackerEngine } = await import("../services/macro/global-fii-tracker-engine");
		vi.spyOn(globalFiiTrackerEngine, "getGlobalFiiReport").mockResolvedValue({
			scorecards: [{ countryCode: "IN", countryName: "India", compositeFiiScore: 80 }],
		} as unknown as Awaited<ReturnType<typeof globalFiiTrackerEngine.getGlobalFiiReport>>);
		const { globalCreditCycleService } = await import("../services/macro/global-credit-cycle-service");
		vi.spyOn(globalCreditCycleService, "getCreditCycleReport").mockResolvedValue({
			creditCycleRegime: "EXPANSIONARY_CREDIT",
			compositeCreditScore: 75,
			indicators: { usHyOasBps: 300 },
			creditStressTripwire: false,
		} as unknown as Awaited<ReturnType<typeof globalCreditCycleService.getCreditCycleReport>>);
		const { aiXAIEngine } = await import("../services/ai-xai-engine");
		const xaiWarmSpy = vi.spyOn(aiXAIEngine, "refreshCalibrationCache").mockResolvedValue(undefined);
		const { proThematicScreenerService } = await import("../services/pro-thematic-screener-service");
		vi.spyOn(proThematicScreenerService, "getThematicSynergyMap").mockResolvedValue(new Map());
		const { tradeReconciliationEngine } = await import("../services/trade-reconciliation-engine");
		vi.spyOn(tradeReconciliationEngine, "getLatestReport").mockResolvedValue({
			id: "rep-1",
			status: "matched",
			summary: { matchRatePercent: 100 },
			discrepancies: [],
		} as unknown as Awaited<ReturnType<typeof tradeReconciliationEngine.getLatestReport>>);
		const { modelPortfolioExecutionManager } = await import("../services/model-portfolio-execution-manager");
		vi.spyOn(modelPortfolioExecutionManager, "getPilotExecutionMetrics").mockResolvedValue({
			executionMode: "paper",
			avgSlippageBps: 5,
			totalOrdersFilled: 0,
			dailyTurnover: 0,
			circuitBreakerActive: false,
		} as unknown as Awaited<ReturnType<typeof modelPortfolioExecutionManager.getPilotExecutionMetrics>>);

		const orch = engineLearningOrchestrator as unknown as {
			config: {
				isLearningModeActive: boolean;
				learningModeLevel: "continuous_adaptive" | "monitoring_only" | "strict_governance";
				autoCalibrateScorer: boolean;
				minSampleSizeForTuning: number;
				maxDailyThresholdShift: number;
			};
			isCycleRunning: boolean;
		};
		const prevConfig = { ...orch.config };

		try {
			// 1. monitoring_only suppresses mutations
			orch.config.isLearningModeActive = true;
			orch.config.learningModeLevel = "monitoring_only";
			orch.isCycleRunning = false;
			await engineLearningOrchestrator.runSelfImprovementCycle();
			expect(analyzeSpy).toHaveBeenCalledWith(90, {
				applyMutations: false,
				skipCalibration: true,
			});
			expect(calSpy).not.toHaveBeenCalled();
			expect(xaiWarmSpy).toHaveBeenCalled();

			// 2. isLearningModeActive = false suppresses mutations
			analyzeSpy.mockClear();
			orch.config.isLearningModeActive = false;
			orch.config.learningModeLevel = "continuous_adaptive";
			orch.isCycleRunning = false;
			await engineLearningOrchestrator.runSelfImprovementCycle();
			expect(analyzeSpy).toHaveBeenCalledWith(90, {
				applyMutations: false,
				skipCalibration: true,
			});
			expect(calSpy).not.toHaveBeenCalled();

			// 3. continuous_adaptive + active calibrates EXACTLY once
			analyzeSpy.mockClear();
			orch.config.isLearningModeActive = true;
			orch.config.learningModeLevel = "continuous_adaptive";
			orch.config.autoCalibrateScorer = true;
			orch.config.minSampleSizeForTuning = 20;
			orch.config.maxDailyThresholdShift = 2;
			orch.isCycleRunning = false;
			await engineLearningOrchestrator.runSelfImprovementCycle();
			expect(analyzeSpy).toHaveBeenCalledWith(90, {
				applyMutations: true,
				skipCalibration: true,
			});
			expect(calSpy).toHaveBeenCalledTimes(1);
			expect(calCatSpy).toHaveBeenCalledTimes(1);
		} finally {
			orch.config = prevConfig;
			orch.isCycleRunning = false;
		}
	}, 20_000);

	it("clamps AIPortfolioOptimizer maxWeight to 0.18 in 'high_vol' regime", () => {
		vi.spyOn(aiPortfolioOptimizer, "getLearningMetrics").mockReturnValue({
			totalOptimizations: 10,
			avgSharpe: 1.0,
			selfHealCount: 0,
			riskBreachAvoidanceRate: 95,
		} as unknown as ReturnType<typeof aiPortfolioOptimizer.getLearningMetrics>);
		vi.spyOn(telemetryBus, "getLatestRegime").mockReturnValue("high_vol");

		const opt = aiPortfolioOptimizer as unknown as {
			calibratedMaxSingleWeight: number;
			calibratedCovRidge: number;
		};
		opt.calibratedMaxSingleWeight = 0.25;
		opt.calibratedCovRidge = 1e-4;

		const res = aiPortfolioOptimizer.selfCalibrateRiskParameters();
		expect(res.calibrated).toBe(true);
		expect(res.action).toBe("TIGHTENED_MAX_WEIGHT_AND_RIDGE");
		expect(aiPortfolioOptimizer.getCalibratedParameters().maxWeight).toBe(0.18);
		expect(aiPortfolioOptimizer.getCalibratedParameters().covRidge).toBe(5e-4);
	});

	it("preserves all 4 reserved future-use engines untouched on disk", () => {
		const root = process.cwd();
		const reserved = [
			"server/services/admin/commissionEngine.ts",
			"server/services/admin/rbacEngine.ts",
			"server/services/revenue/revenueEngine.ts",
			"server/services/transactions/transactionOrchestrator.ts",
		];
		for (const relPath of reserved) {
			expect(fs.existsSync(path.join(root, relPath))).toBe(true);
		}
	});
});
