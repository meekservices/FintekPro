import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
	const insertedRows: Array<Record<string, unknown>> = [];
	const updatedTables: Array<{ table: string; values: unknown }> = [];
	const telemetryReports: Array<Record<string, unknown>> = [];
	const uicsIsBuyAllowed = vi.fn(async (_symbol: string) => ({
		allowed: true,
		consensusStatus: "approved" as const,
	}));
	const uicsGetConsensus = vi.fn(async (_symbol: string) => null as any);
	const uicsEvaluateConsensus = vi.fn(async (_params: unknown) => ({}));
	const getEnrichedStockSnapshot = vi.fn(async (_symbol: string) => null as any);

	const readDbState = {
		goldenPricesRows: [] as any[],
		algoSignalsRows: [] as any[],
		dailyPicksRows: [] as any[],
	};

	const dbState = {
		modelPortfoliosRows: [] as any[],
		listedStocksRows: [] as any[],
	};

	const readDbMock = {
		select: vi.fn((_fields?: any) => {
			const chain: any = {
				from: vi.fn((table: any) => {
					const name = String(table?.[Symbol.for("drizzle:Name")] ?? "");
					chain.__table = name;
					return chain;
				}),
				where: vi.fn(() => chain),
				orderBy: vi.fn(() => chain),
				limit: vi.fn(async () => {
					if (chain.__table === "golden_prices") return readDbState.goldenPricesRows;
					if (chain.__table === "algo_signals") return readDbState.algoSignalsRows;
					if (chain.__table === "daily_picks") return readDbState.dailyPicksRows;
					return [];
				}),
				// biome-ignore lint/suspicious/noThenProperty: Drizzle query builders are awaitable thenables
				then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
					let rows: any[] = [];
					if (chain.__table === "golden_prices") rows = readDbState.goldenPricesRows;
					else if (chain.__table === "algo_signals") rows = readDbState.algoSignalsRows;
					else if (chain.__table === "daily_picks") rows = readDbState.dailyPicksRows;
					return Promise.resolve(rows).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	const dbMock = {
		select: vi.fn((_fields?: any) => {
			const chain: any = {
				from: vi.fn((table: any) => {
					const name = String(table?.[Symbol.for("drizzle:Name")] ?? "");
					chain.__table = name;
					return chain;
				}),
				where: vi.fn(() => chain),
				orderBy: vi.fn(() => chain),
				limit: vi.fn(async () => {
					if (chain.__table === "model_portfolios") return dbState.modelPortfoliosRows;
					if (chain.__table === "listed_stocks") return dbState.listedStocksRows;
					if (chain.__table === "algo_signals") return readDbState.algoSignalsRows;
					return [];
				}),
				// biome-ignore lint/suspicious/noThenProperty: Drizzle query builders are awaitable thenables
				then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
					let rows: any[] = [];
					if (chain.__table === "model_portfolios") rows = dbState.modelPortfoliosRows;
					else if (chain.__table === "listed_stocks") rows = dbState.listedStocksRows;
					else if (chain.__table === "algo_signals") rows = readDbState.algoSignalsRows;
					return Promise.resolve(rows).then(resolve, reject);
				},
			};
			return chain;
		}),
		insert: vi.fn(() => ({
			values: vi.fn(async (rows: any) => {
				if (Array.isArray(rows)) insertedRows.push(...rows);
				else insertedRows.push(rows);
				return [];
			}),
		})),
		update: vi.fn((table: any) => ({
			set: vi.fn((values: unknown) => {
				const name = String(table?.[Symbol.for("drizzle:Name")] ?? "");
				updatedTables.push({ table: name, values });
				return {
					where: vi.fn(async () => []),
				};
			}),
		})),
	};

	const alpacaTradingMock = {
		getHistoricalBars: vi.fn(async () => [] as any[]),
		getLatestSnapshots: vi.fn(async () => ({})),
		getLatestQuotes: vi.fn(async () => ({})),
	};

	const alpacaLegacyMock = {
		getBars: vi.fn(async () => new Map<string, any[]>()),
	};

	const upstoxMock = {
		isReady: vi.fn(() => false),
		getHistoricalData: vi.fn(async () => ({ success: false, data: [] })),
		getBatchQuotes: vi.fn(async () => ({ success: false, data: new Map() })),
	};

	return {
		insertedRows,
		updatedTables,
		telemetryReports,
		uicsIsBuyAllowed,
		uicsGetConsensus,
		uicsEvaluateConsensus,
		getEnrichedStockSnapshot,
		readDbState,
		dbState,
		readDbMock,
		dbMock,
		alpacaTradingMock,
		alpacaLegacyMock,
		upstoxMock,
	};
});

vi.mock("../db", () => ({
	db: hoisted.dbMock,
	readDb: hoisted.readDbMock,
}));

vi.mock("../services/unified-instrument-consensus-service", () => ({
	unifiedInstrumentConsensusService: {
		isBuyAllowed: hoisted.uicsIsBuyAllowed,
		getConsensus: hoisted.uicsGetConsensus,
		evaluateConsensus: hoisted.uicsEvaluateConsensus,
	},
}));

vi.mock("../services/screener/enriched-stock-data", () => ({
	getEnrichedStockSnapshot: hoisted.getEnrichedStockSnapshot,
	getEnrichedStockSnapshots: vi.fn(async () => new Map()),
}));

vi.mock("../services/alpaca/core/alpacaAuthManager", () => ({
	alpacaAuthManager: {
		isTradingApiConfigured: true,
		getMarketDataUrl: () => "https://data.alpaca.markets/v2",
	},
}));

vi.mock("../services/alpaca/core/alpacaMarketDataService", () => ({
	alpacaMarketDataService: hoisted.alpacaTradingMock,
}));

vi.mock("../services/alpaca-market-data-service", () => ({
	alpacaMarketDataService: hoisted.alpacaLegacyMock,
}));

vi.mock("../services/upstox-market-data-service", () => ({
	upstoxMarketDataService: hoisted.upstoxMock,
}));

vi.mock("../middleware/audit-trail", () => ({
	auditLog: vi.fn(async () => {}),
}));

vi.mock("../services/macro/central-macro-context-bus", () => ({
	centralMacroContextBus: {
		getSynchronousSnapshot: () => ({
			isDegraded: false,
			macroRegime: "GOLDILOCKS",
			tripwires: [],
		}),
	},
}));

vi.mock("../services/market-regime-detector", () => ({
	detectRegime: vi.fn(async () => ({ regime: "bull", confidence: 0.85, volatilitySigma: 1.0 })),
}));

vi.mock("../services/model-portfolio-optimizer", () => ({
	analyzeAlphaGaps: vi.fn(async () => []),
	getCalibratedOptimizerConfigSync: vi.fn(() => ({ minConfidenceForReplace: 0.6 })),
	generateOptimizationSuggestions: vi.fn(async () => [
		{
			portfolioId: "pf-1",
			portfolioName: "Core Equity",
			alphaDragHolding: { name: "TCS", symbol: "TCS", rank: 1, weight: 20, currentReturn: -4 },
			alternatives: [
				{ name: "Blocked Corp", symbol: "BADCO", isin: "INE000A01001", expectedReturn: 18 },
				{ name: "HDFC Bank", symbol: "HDFCBANK", isin: "INE040A01034", expectedReturn: 15 },
				{ name: "ICICI Bank", symbol: "ICICIBANK", isin: "INE090A01021", expectedReturn: 14 },
			],
			confidence_score: 85,
			factors_considered: ["alpha_drag"],
			weightChangePct: 5,
		},
	]),
	OPTIMIZER_MODEL_VERSION: "opt-test",
}));

vi.mock("../services/portfolio-risk-guard", () => ({
	checkRiskBudget: vi.fn(() => ({ approved: true, hardBreaches: [], softWarnings: [] })),
	buildPortfolioRiskSummary: vi.fn(() => ({})),
}));

vi.mock("../services/model-portfolio-quant-service", () => ({
	checkDrawdownCircuitBreaker: vi.fn(() => ({ tripped: false, threshold: -15, message: "ok" })),
}));

vi.mock("../services/model-portfolio-metrics-service", () => ({
	selectTopFundsByAlphaScore: vi.fn(async () => []),
}));

vi.mock("../services/quant/portfolio-risk-engine", () => ({}));

import { algoSignalEngine } from "../services/algo-signal-engine";
import { telemetryBus } from "../services/engine-telemetry-bus";
import { engineLearningOrchestrator } from "../services/engine-learning-orchestrator";
import { propAlgoPaperEngine } from "../services/prop-algo-paper-engine";
import { autoApplyHighConfidenceSwaps } from "../services/portfolio-rebalance-scheduler";
import { getEnrichedRebalanceReasons } from "../services/rebalancing-engine";

function makeUptrendBars(count = 55) {
	// Steady uptrend with mild alternating pullbacks + healthy dip into RSI ~55 so SMA20 > SMA50 and BUY fires cleanly
	return Array.from({ length: count }, (_, i) => {
		const wave = i % 3 === 0 ? -1.2 : 1.4;
		const close = 100 + i * 0.9 + wave;
		return { c: close, h: close + 1.8, l: close - 1.8, v: i > count - 6 ? 2_800_000 : 1_000_000 };
	});
}

describe("Wave Engine Synergy & Pre-Open Hardening", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		hoisted.insertedRows.length = 0;
		hoisted.updatedTables.length = 0;
		hoisted.telemetryReports.length = 0;
		hoisted.readDbState.goldenPricesRows = [];
		hoisted.readDbState.algoSignalsRows = [];
		hoisted.readDbState.dailyPicksRows = [];
		hoisted.dbState.modelPortfoliosRows = [];
		hoisted.dbState.listedStocksRows = [];
		hoisted.uicsIsBuyAllowed.mockResolvedValue({
			allowed: true,
			consensusStatus: "approved",
		});
		hoisted.uicsGetConsensus.mockResolvedValue(null);
		hoisted.getEnrichedStockSnapshot.mockResolvedValue(null);
	});

	it("AlgoSignalEngine supports null system-desk userId, downgrades UICS-quarantined BUY to watch, and reports to telemetryBus", async () => {
		hoisted.alpacaTradingMock.getHistoricalBars.mockResolvedValue(makeUptrendBars(55));
		hoisted.uicsIsBuyAllowed.mockImplementation(async (sym: string) =>
			sym === "AAPL"
				? { allowed: false, consensusStatus: "quarantined" as const, reason: "Research SELL quarantine" }
				: { allowed: true, consensusStatus: "approved" as const },
		);

		const reportSpy = vi.spyOn(telemetryBus, "report");
		const signals = await algoSignalEngine.generateSignals(["AAPL", "MSFT"], null, "moderate", "short");

		expect(signals.length).toBeGreaterThanOrEqual(1);
		const aapl = signals.find((s) => s.symbol === "AAPL");
		const msft = signals.find((s) => s.symbol === "MSFT");
		expect(msft?.signal).toBe("buy");
		expect(aapl?.signal).toBe("watch");
		expect((aapl?.factors as Record<string, unknown>)?.uicsQuarantineReason).toBe(
			"Research SELL quarantine",
		);
		expect(hoisted.insertedRows.every((r) => r.userId === null)).toBe(true);
		expect(reportSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				engineId: "long-short-algo",
				meta: expect.objectContaining({ deskMode: true }),
			}),
		);
		reportSpy.mockRestore();
	});

	it("PropAlgoPaperEngine short-circuits refreshDeskAlgoSignalsIfStale when fresh <2h signals exist", async () => {
		hoisted.readDbState.algoSignalsRows = [{ symbol: "AAPL" }];
		const genSpy = vi.spyOn(algoSignalEngine, "generateSignals");

		const res = await propAlgoPaperEngine.refreshDeskAlgoSignalsIfStale("us");
		expect(res).toEqual({ refreshed: 0, skippedFresh: true });
		expect(genSpy).not.toHaveBeenCalled();
		genSpy.mockRestore();
	});

	it("PropAlgoPaperEngine resolves Tier-1.5 golden_prices fallback with USD->INR conversion", async () => {
		hoisted.alpacaTradingMock.getLatestSnapshots.mockRejectedValue(new Error("down"));
		hoisted.alpacaTradingMock.getLatestQuotes.mockRejectedValue(new Error("down"));
		hoisted.readDbState.goldenPricesRows = [
			{
				symbol: "AAPL",
				price: "200.00",
				changePercent: "1.5",
				isin: "US0378331005",
				currency: "USD",
				priceDate: new Date().toISOString().split("T")[0],
			},
			{
				symbol: "RELIANCE",
				price: "2500.00",
				changePercent: "-0.4",
				isin: "INE002A01018",
				currency: "INR",
				priceDate: new Date().toISOString().split("T")[0],
			},
		];

		const priceMap = await (propAlgoPaperEngine as any).fetchLivePrices(["AAPL", "RELIANCE"]);
		expect(priceMap.get("AAPL")?.price).toBeGreaterThan(15_000);
		expect(priceMap.get("AAPL")?.dayChangePct).toBe(1.5);
		expect(priceMap.get("RELIANCE")?.price).toBe(2500);
		expect(priceMap.get("RELIANCE")?.isin).toBe("INE002A01018");
	});

	it("PortfolioRebalanceScheduler defers active POTD convictions (POTD_BUY_REBAL_SELL)", async () => {
		hoisted.dbState.modelPortfoliosRows = [
			{
				id: "pf-1",
				name: "Core Equity",
				riskProfile: "moderate",
				maxDrawdown: "-2",
				maxDrawdownThreshold: "-15",
				circuitBreakerTripped: false,
				holdings: [{ name: "TCS", symbol: "TCS", rank: 1, weight: 20, currentReturn: -4 }],
			},
		];
		hoisted.readDbState.dailyPicksRows = [{ symbol: "TCS", isin: "INE467B01029" }];

		const results = await autoApplyHighConfidenceSwaps(["pf-1"]);
		expect(results.length).toBe(1);
		expect(results[0].swapsApplied).toBe(0);
		expect(results[0].holdingsChanged.length).toBe(0);
	});

	it("PortfolioRebalanceScheduler filters out UICS-quarantined replacements and prefers POTD tie-breaker", async () => {
		hoisted.dbState.modelPortfoliosRows = [
			{
				id: "pf-1",
				name: "Core Equity",
				riskProfile: "moderate",
				maxDrawdown: "-2",
				maxDrawdownThreshold: "-15",
				circuitBreakerTripped: false,
				holdings: [{ name: "TCS", symbol: "TCS", rank: 1, weight: 20, currentReturn: -4 }],
			},
		];
		hoisted.readDbState.dailyPicksRows = [{ symbol: "ICICIBANK", isin: "INE090A01021" }];
		hoisted.uicsIsBuyAllowed.mockImplementation(async (sym: string) => ({
			allowed: sym !== "BADCO",
			consensusStatus: sym === "BADCO" ? ("quarantined" as const) : ("approved" as const),
		}));

		const results = await autoApplyHighConfidenceSwaps(["pf-1"]);
		expect(results[0].swapsApplied).toBe(1);
		const updateCall = hoisted.updatedTables.find((u) => u.table === "model_portfolios");
		const updatedHoldings = (updateCall?.values as any)?.holdings;
		expect(updatedHoldings[0].symbol).toBe("ICICIBANK");
	});

	it("RebalancingEngine.getEnrichedRebalanceReasons surfaces UICS quarantine and Algo SELL even when snapshot is null", async () => {
		hoisted.getEnrichedStockSnapshot.mockResolvedValue(null);
		hoisted.uicsGetConsensus.mockResolvedValue({
			consensusStatus: "quarantined",
			primaryRating: "SELL",
			quarantineReason: "Governance red flag",
		});
		hoisted.readDbState.algoSignalsRows = [
			{ strategy: "momentum", confidenceScore: 82 },
		];

		const reasons = await getEnrichedRebalanceReasons("BADCO");
		expect(reasons.some((r) => r.includes("Cross-Engine UICS Alert"))).toBe(true);
		expect(reasons.some((r) => r.includes("Governance red flag"))).toBe(true);
		expect(reasons.some((r) => r.includes("Algo Signal Engine SELL"))).toBe(true);
	});

	it("EngineTelemetryBus normalizes long-short-algo-engine alias and EngineLearningOrchestrator includes new fleet definitions", async () => {
		telemetryBus.report({
			engineId: "long-short-algo-engine",
			engineName: "Long-Short Strategy & Algorithmic Signal Engine",
			category: "Alpha Generation",
			reportedAt: new Date().toISOString(),
			latencyMs: 120,
			qualityScore: 95,
			itemsProcessed: 5,
			errorCount: 0,
		});

		const statuses = telemetryBus.getAllStatuses();
		expect(statuses.some((s) => s.engineId === "long-short-algo")).toBe(true);
		expect(statuses.some((s) => s.engineId === "long-short-algo-engine")).toBe(false);

		const learningState = await engineLearningOrchestrator.getStatus();
		const ids = new Set(learningState.engines.map((e) => e.engineId));
		expect(ids.has("picks-data-quality-sentinel")).toBe(true);
		expect(ids.has("signal-orchestrator")).toBe(true);
		expect(ids.has("alpha-strategy-baskets")).toBe(true);
		expect(ids.has("portfolio-pre-trade-risk")).toBe(true);
	});
});
