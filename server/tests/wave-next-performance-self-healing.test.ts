import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
	const readDbCalls: string[] = [];
	const primaryDbCalls: string[] = [];
	const epochStore = new Map<string, string>();
	const jsonStore = new Map<string, unknown>();
	const opsAlerts: Array<Record<string, unknown>> = [];
	const auditLogs: Array<Record<string, unknown>> = [];

	let closedPicksData: any[] = [];
	let goldenPricesData: any[] = [];
	let livePicksData: any[] = [];
	let telemetryStatuses: any[] = [];

	const makeChain = (rowsFn: () => any[], logArr: string[], label: string) => {
		const chain: any = {
			from: vi.fn((table: any) => {
				const tblName = String(table?.[Symbol.for("drizzle:Name")] ?? table?.name ?? label);
				logArr.push(`select:${tblName}`);
				chain.__table = tblName;
				return chain;
			}),
			where: vi.fn(() => chain),
			orderBy: vi.fn(() => chain),
			limit: vi.fn(async () => rowsFn()),
			then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
				let result: any[] = [];
				if (chain.__table === "golden_prices") {
					result = goldenPricesData;
				} else if (chain.__table === "daily_picks") {
					result = label === "closed" ? closedPicksData : livePicksData;
				} else {
					result = rowsFn();
				}
				return Promise.resolve(result).then(resolve, reject);
			},
		};
		return chain;
	};

	const readDbMock = {
		select: vi.fn((fields: any) => {
			if (fields && "priceDate" in fields && "price" in fields) {
				return makeChain(() => goldenPricesData, readDbCalls, "golden_prices");
			}
			if (fields && "recoPrice" in fields && "currentPrice" in fields) {
				return makeChain(() => livePicksData, readDbCalls, "live");
			}
			return makeChain(() => closedPicksData, readDbCalls, "closed");
		}),
		execute: vi.fn(async () => {
			readDbCalls.push("execute:mf_benchmark_history");
			return { rows: [] };
		}),
	};

	const primaryDbMock = {
		select: vi.fn(() => {
			primaryDbCalls.push("select:admin_settings");
			return {
				from: vi.fn().mockReturnThis(),
				where: vi.fn().mockReturnThis(),
				limit: vi.fn(async () => []),
			};
		}),
		insert: vi.fn(() => {
			primaryDbCalls.push("insert");
			return { values: vi.fn(async () => []) };
		}),
		update: vi.fn(() => {
			primaryDbCalls.push("update");
			return {
				set: vi.fn(() => ({
					where: vi.fn(async () => []),
				})),
			};
		}),
	};

	return {
		readDbCalls,
		primaryDbCalls,
		epochStore,
		jsonStore,
		opsAlerts,
		auditLogs,
		readDbMock,
		primaryDbMock,
		setClosedPicks: (v: any[]) => {
			closedPicksData = v;
		},
		setGoldenPrices: (v: any[]) => {
			goldenPricesData = v;
		},
		setLivePicks: (v: any[]) => {
			livePicksData = v;
		},
		setTelemetryStatuses: (v: any[]) => {
			telemetryStatuses = v;
		},
		getTelemetryStatuses: () => telemetryStatuses,
	};
});

vi.mock("../db", () => ({
	db: hoisted.primaryDbMock,
	readDb: hoisted.readDbMock,
	pool: { query: vi.fn(async () => ({ rows: [] })) },
}));

vi.mock("../utils/distributed-cache", () => ({
	distributedCache: {
		get: vi.fn(async (key: string) => hoisted.epochStore.get(key) ?? null),
		set: vi.fn(async (key: string, val: string) => {
			hoisted.epochStore.set(key, val);
		}),
		del: vi.fn(async (key: string) => {
			hoisted.epochStore.delete(key);
			hoisted.jsonStore.delete(key);
		}),
		getJson: vi.fn(async (key: string) => hoisted.jsonStore.get(key) ?? null),
		setJson: vi.fn(async (key: string, val: unknown) => {
			hoisted.jsonStore.set(key, val);
		}),
	},
}));

vi.mock("../utils/redis-client", () => ({
	getSharedRedis: vi.fn(async () => null),
}));

vi.mock("../utils/calibration-audit-logger", () => ({
	appendEngineCalibrationAuditLog: vi.fn(async (entry: Record<string, unknown>) => {
		hoisted.auditLogs.push(entry);
	}),
}));

vi.mock("../services/ops-alert-service", () => ({
	opsAlertService: {
		fire: vi.fn(async (alert: Record<string, unknown>) => {
			hoisted.opsAlerts.push(alert);
			return true;
		}),
	},
}));

vi.mock("../services/engine-telemetry-bus", () => ({
	telemetryBus: {
		report: vi.fn(),
		getAllStatuses: vi.fn(() => hoisted.getTelemetryStatuses()),
		getStatus: vi.fn(() => ({ avgQualityScore: 90, health: "healthy", reportCount: 1, errorRate: 0 })),
		getAlphaSignal: vi.fn(() => ({ alphaQuality: 85, alphaLabel: "strong" })),
	},
}));

import { pickOutcomeAnalyzer } from "../services/pick-outcome-analyzer";
import { aiResponseCacheService } from "../services/ai-response-cache-service";
import { scorerCalibrationService } from "../services/scorer-calibration-service";
import { engineLearningOrchestrator } from "../services/engine-learning-orchestrator";
import {
	computeLearnedSignalPenalty,
	invalidateSignalWeightOverridesCache,
	seedSignalWeightOverridesForCache,
} from "../services/picks/signal-weight-overrides";
import { MutualFundStrategy } from "../services/picks/mutual-fund-strategy";
import { BondStrategy } from "../services/picks/bond-strategy";
import { FixedDepositStrategy } from "../services/picks/fixed-deposit-strategy";
vi.mock("../services/pro-thematic-screener-service", () => ({
	proThematicScreenerService: {
		getThemesWithStats: vi.fn(async () => []),
		evaluateAllThematicPerformance: vi.fn(async () => ({ evaluatedConstituents: 0 })),
	},
}));

vi.mock("../services/ai-xai-engine", () => ({
	aiXAIEngine: { refreshCalibrationCache: vi.fn(async () => {}) },
}));

vi.mock("../services/multi-exchange-market-service", () => ({
	multiExchangeMarketService: {
		getMultiExchangeSnapshot: vi.fn(async () => ({ success: false })),
	},
}));

vi.mock("../services/macro/global-fii-tracker-engine", () => ({
	globalFiiTrackerEngine: { getGlobalFiiReport: vi.fn(async () => ({ scorecards: [] })) },
}));

vi.mock("../services/macro/global-credit-cycle-service", () => ({
	globalCreditCycleService: {
		getCreditCycleReport: vi.fn(async () => ({ creditCycleRegime: "NORMAL", compositeCreditScore: 70 })),
	},
}));

vi.mock("../services/macro/global-macro-transmission-service", () => ({
	globalMacroTransmissionService: {
		getMacroTransmissionReport: vi.fn(async () => ({ pillars: [], overallSentiment: "neutral" })),
	},
}));

vi.mock("../services/prop-algo-paper-engine", () => ({
	propAlgoPaperEngine: {
		evaluatePropDeskLearningTelemetry: vi.fn(async () => ({
			evaluatedEngines: 0,
			paperEngines: 0,
			liveEngines: 0,
			driftFindings: [],
			calculationTimestamp: new Date().toISOString(),
		})),
	},
}));

vi.mock("../services/prop-trade-outcome-learner", () => ({
	propTradeOutcomeLearner: {
		evaluateAndPersist: vi.fn(async () => ({
			byEngine: {},
			inputs_used: { closedTradesAnalyzed: 0 },
			calculation_timestamp: new Date().toISOString(),
		})),
	},
}));

vi.mock("../services/algo-signal-engine", () => ({
	algoSignalEngine: {
		evaluateClosedSignalOutcomes: vi.fn(async () => ({
			evaluatedCount: 0,
			hitRatePct: 0,
			avgForwardReturnPct: 0,
		})),
	},
}));

vi.mock("../services/screener/fast-analytical-engine", () => ({
	fastAnalyticalEngine: {
		getStats: vi.fn(() => ({ totalStocks: 0 })),
		query: vi.fn(() => ({ items: [], executionTimeMs: 1 })),
	},
}));

vi.mock("../services/knowledge-hub-auto-heal-sentinel", () => ({
	knowledgeHubAutoHealSentinel: {
		getSentinelStatus: vi.fn(() => ({ status: "optimal", overallQualityScore: 95, totalHeals: 0, totalAudits: 1 })),
	},
}));

vi.mock("../services/model-portfolio-execution-manager", () => ({
	modelPortfolioExecutionManager: {
		getPilotExecutionMetrics: vi.fn(async () => ({ executionMode: "paper", avgSlippageBps: 0, totalOrdersFilled: 0 })),
	},
}));

vi.mock("../services/surveillance-incident-engine", () => ({
	surveillanceIncidentEngine: { getMetrics: vi.fn(() => ({ activeIncidents: 0 })) },
}));

vi.mock("../services/golden-pricing/GoldenPricingEngine", () => ({
	getGoldenPricingSnapshot: vi.fn(async () => ({})),
}));

vi.mock("../services/picks/global-stock-strategy", () => ({}));

import { ETFStrategy } from "../services/picks/etf-strategy";

describe("Wave Next — Performance Offload, Epoch Caching, Drift Breakers & Multi-Asset Learning", () => {
	beforeEach(() => {
		hoisted.readDbCalls.length = 0;
		hoisted.primaryDbCalls.length = 0;
		hoisted.epochStore.clear();
		hoisted.jsonStore.clear();
		hoisted.opsAlerts.length = 0;
		hoisted.auditLogs.length = 0;
		hoisted.setClosedPicks([]);
		hoisted.setGoldenPrices([]);
		hoisted.setLivePicks([]);
		hoisted.setTelemetryStatuses([]);
		aiResponseCacheService.clear();
		aiResponseCacheService.invalidateCalibrationEpochCache();
		invalidateSignalWeightOverridesCache();
		(scorerCalibrationService as any)._cachedThreshold = 45;
		(scorerCalibrationService as any)._cachedThresholdExpiresAt = 0;
		scorerCalibrationService.clearProtectiveClamp("broken-engine");
	});

	it("Item A & E: PickOutcomeAnalyzer reads from readDb, computes date-matched NIFTY 50 alpha, and tracks open underwater MTM", async () => {
		hoisted.setClosedPicks([
			{
				id: 1,
				category: "listed_stocks",
				status: "target_hit",
				recoDate: "2026-11-01",
				statusUpdatedAt: new Date("2026-11-15T10:00:00Z"),
				expiryDate: "2026-12-01",
				returnPct: "10.00",
				daysHeld: 14,
				keyMetrics: { pe: 18, roic: 25 },
				confidenceScore: 80,
			},
		]);
		hoisted.setGoldenPrices([
			{ priceDate: "2026-11-01", price: "24000" },
			{ priceDate: "2026-11-15", price: "24480" }, // +2.0% NIFTY 50 return
		]);
		hoisted.setLivePicks([
			{ recoPrice: "100", currentPrice: "95", returnPct: null }, // -5%
			{ recoPrice: "200", currentPrice: "194", returnPct: "-3.00" }, // -3%
			{ recoPrice: "150", currentPrice: "160", returnPct: "6.67" }, // profitable
		]);

		const report = await pickOutcomeAnalyzer.analyzeOutcomes(90, {
			applyMutations: false,
			skipCalibration: true,
		});

		// Item A: Analytical SELECTs routed to readDb; adminSettings persistence written to primary db
		expect(hoisted.readDbCalls.length).toBeGreaterThanOrEqual(3);
		expect(hoisted.primaryDbCalls.some((c) => c === "insert" || c === "update")).toBe(true);

		// Item E: Excess alpha = 10.0% - 2.0% = +8.0%
		expect(report.benchmarkSource).toBe("golden_prices_idx_nifty_50");
		expect(report.alphaLiftPct).toBeCloseTo(8.0, 2);

		// Open underwater MTM: 2 of 3 live picks negative, avg (-5 + -3)/2 = -4.0%
		expect(report.openLivePicksCount).toBe(3);
		expect(report.openUnderwaterPicksCount).toBe(2);
		expect(report.openUnrealizedDrawdownPct).toBeCloseTo(-4.0, 2);
	});

	it("Item B: aiResponseCacheService invalidates in O(1) when scorer:calibration_epoch changes and skips empty responses", async () => {
		hoisted.epochStore.set("scorer:calibration_epoch", "epoch-1");
		const fetcher = vi.fn(async () => [{ symbol: "TCS" }]);

		const first = await aiResponseCacheService.getOrComputeWithEpoch(
			"mf_recommendation",
			{ category: "Equity" },
			fetcher,
			(r) => r.length > 0,
		);
		const second = await aiResponseCacheService.getOrComputeWithEpoch(
			"mf_recommendation",
			{ category: "Equity" },
			fetcher,
			(r) => r.length > 0,
		);
		expect(first).toEqual([{ symbol: "TCS" }]);
		expect(second).toEqual([{ symbol: "TCS" }]);
		expect(fetcher).toHaveBeenCalledTimes(1);

		// Advance epoch — cache must miss automatically
		hoisted.epochStore.set("scorer:calibration_epoch", "epoch-2");
		aiResponseCacheService.invalidateCalibrationEpochCache();

		await aiResponseCacheService.getOrComputeWithEpoch(
			"mf_recommendation",
			{ category: "Equity" },
			fetcher,
			(r) => r.length > 0,
		);
		expect(fetcher).toHaveBeenCalledTimes(2);

		// Empty array must not be cached when shouldCache rejects it
		const emptyFetcher = vi.fn(async () => [] as Array<{ symbol: string }>);
		await aiResponseCacheService.getOrComputeWithEpoch(
			"mf_recommendation",
			{ category: "Empty" },
			emptyFetcher,
			(r) => r.length > 0,
		);
		await aiResponseCacheService.getOrComputeWithEpoch(
			"mf_recommendation",
			{ category: "Empty" },
			emptyFetcher,
			(r) => r.length > 0,
		);
		expect(emptyFetcher).toHaveBeenCalledTimes(2);
	});

	it("Item C: critical drift trips +5 pt protective clamp, fires opsAlertService, deduplicates alerts, and releases on recovery", async () => {
		hoisted.setTelemetryStatuses([
			{
				engineId: "broken-engine",
				engineName: "Broken Engine",
				category: "Alpha Generation",
				reportCount: 5,
				health: "critical",
				avgQualityScore: 32,
				errorRate: 0.4,
				lastReportedAt: new Date().toISOString(),
			},
		]);

		expect(await scorerCalibrationService.getEffectiveThreshold()).toBe(45);
		expect(await scorerCalibrationService.getMinThreshold()).toBe(45);

		await engineLearningOrchestrator.runSelfImprovementCycle();

		expect(hoisted.opsAlerts.length).toBe(1);
		expect(hoisted.opsAlerts[0].severity).toBe("CRITICAL");
		// Base _cachedThreshold remains 45; effective threshold rises +5 to 50
		expect((scorerCalibrationService as any)._cachedThreshold).toBe(45);
		expect(await scorerCalibrationService.getEffectiveThreshold()).toBe(50);
		expect(await scorerCalibrationService.getCategoryThreshold("listed_stocks")).toBe(50);
		expect(
			hoisted.auditLogs.some((l) => l.action === "ENGINE_DRIFT_CIRCUIT_BREAKER_TRIPPED"),
		).toBe(true);

		// Healthy recovery releases the +5 pt clamp automatically
		hoisted.setTelemetryStatuses([
			{
				engineId: "broken-engine",
				engineName: "Broken Engine",
				category: "Alpha Generation",
				reportCount: 10,
				health: "healthy",
				avgQualityScore: 92,
				errorRate: 0.01,
				lastReportedAt: new Date().toISOString(),
			},
		]);
		await engineLearningOrchestrator.runSelfImprovementCycle();
		expect(await scorerCalibrationService.getEffectiveThreshold()).toBe(45);
		expect(
			hoisted.auditLogs.some((l) => l.action === "ENGINE_DRIFT_CIRCUIT_BREAKER_RELEASED"),
		).toBe(true);
	});

	it("Item D: shared multi-asset signal weight overrides attenuate MF, Bond, FD, and ETF scores when active", () => {
		const mfStrategy = new MutualFundStrategy();
		const bondStrategy = new BondStrategy();
		const fdStrategy = new FixedDepositStrategy();

		const sampleFund = {
			crisilRating: "5",
			returns3y: "22",
			returns1y: "25",
			expenseRatio: "1.1",
			category: "Large Cap Fund",
		};
		const sampleBond = {
			issuerName: "REC Limited",
			yieldToMaturity: "8.5",
			creditRating: "AAA",
			maturityDate: new Date(Date.now() + 3 * 365 * 86_400_000).toISOString().slice(0, 10),
			faceValue: "1000",
			securityType: "Senior Secured",
		};
		const sampleFd = {
			name: "HDFC Bank FD",
			issuer: "HDFC Bank",
			interestRate: "8.2",
			tenureMonths: 24,
			isBank: true,
		};
		const sampleEtf = {
			name: "Nifty 50 ETF",
			lastPrice: "250",
			volume: "50000",
			expenseRatio: "0.05",
			issuer: "Nippon",
		};

		const etfStrategy = new ETFStrategy();
		const mfBase = mfStrategy.score(sampleFund);
		const bondBase = bondStrategy.score(sampleBond);
		const fdBase = fdStrategy.score(sampleFd);
		const etfBase = etfStrategy.score(sampleEtf);

		seedSignalWeightOverridesForCache({
			returns3y: 0.8,
			returns1y: 0.8,
			ytm: 0.8,
			interestRate: 0.8,
			estimatedTurnoverInr: 0.8,
			expenseRatio: 0.8,
		});

		expect(mfStrategy.score(sampleFund)).toBeLessThan(mfBase);
		expect(bondStrategy.score(sampleBond)).toBeLessThan(bondBase);
		expect(fdStrategy.score(sampleFd)).toBeLessThan(fdBase);
		expect(etfStrategy.score(sampleEtf)).toBeLessThan(etfBase);
		expect(
			computeLearnedSignalPenalty(
				[{ signal: "returns3y", isActive: true, weightPts: 15 }],
				8,
				{ returns3y: 1.2 }, // offensive boost ignored per FASP-AI v3.0
			),
		).toBe(0);
	});

	it("Reserved files remain present and safe for future use", () => {
		const reserved = [
			"server/services/admin/commissionEngine.ts",
			"server/services/admin/rbacEngine.ts",
			"server/services/revenue/revenueEngine.ts",
			"server/services/transactions/transactionOrchestrator.ts",
		];
		for (const rel of reserved) {
			expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
		}
	});
});
