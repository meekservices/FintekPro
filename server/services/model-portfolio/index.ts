/**
 * @module model-portfolio
 * @description Consolidated 4-Pillar Domain Facade for FintekPro Model Portfolio Engines.
 *
 * Unifies the 10 model-portfolio services into 4 clean, non-circular domain pillars
 * while preserving 100% backwards compatibility with existing top-level service imports:
 *
 *   1. Quant & Optimizer  — Drift detection (CMCB-aware), TWRR, Cornish-Fisher risk,
 *                           blended benchmarks, drawdown circuit breaker, alpha-gap optimizer.
 *   2. Data & Metrics     — Relational holdings, NAV history, CAGR/TWRR persistence,
 *                           institutional factsheets, alpha-score fund selection.
 *   3. Execution          — Autonomous algo sweep (4-way parallel), multi-phase execution
 *                           manager (Paper / Live Pilot / Retail / PMS), integer share sizing.
 *   4. Governance         — SEBI investment tier configs, suitability & institutional seeding.
 *
 * Compliance: GCR v1.0 / FASP-AI v3.0
 */

// ── Pillar 1: Quant & Optimizer ──────────────────────────────────────────────
export {
	ENGINE_VERSION as MODEL_PORTFOLIO_QUANT_VERSION,
	getDriftThreshold,
	computeTWRR,
	computeBlendedBenchmark,
	checkDrawdownCircuitBreaker,
	checkPortfolioSuitability,
	computeCornishFisherRisk,
	computePortfolioDrift,
	scorePortfolioAlpha,
	runPortfolioRebalance,
	buildInvestAllocation,
	runNightlyModelPortfolioRebalance,
} from "../model-portfolio-quant-service";

export {
	OPTIMIZER_MODEL_VERSION,
	analyzeAlphaGaps,
	generateOptimizationSuggestions,
	applyApprovedReplacements,
} from "../model-portfolio-optimizer";

// ── Pillar 2: Data, Holdings, NAV & Factsheets ───────────────────────────────
export {
	computeNativePortfolioMetrics,
	computePortfolioCagrFromDB,
	computeAndPersistAllPortfolioCAGRs,
	refreshAllModelPortfolioMetrics,
	startModelPortfolioMetricsScheduler,
	selectTopFundsByAlphaScore,
	syncModelPortfolioHoldingsTable,
	refreshModelPortfolioHoldingsAndRebalance,
	startModelPortfolioHoldingsRebalanceScheduler,
	computeAiDecisionOutcomes,
	computeAndPersistAllPortfolioTWRRPeriods,
	computeAndPersistDividendYields,
} from "../model-portfolio-metrics-service";

export {
	migrateHoldingsToRelationalTable,
	getHoldingsForPortfolio,
	refreshHoldingNAV,
	refreshAllHoldingNAVs,
	computePortfolioHoldingDrift,
	getTopFundsByAlphaScore,
	ensureHoldingsRelationalTablePopulated,
} from "../model-portfolio-holdings-service";

export {
	computeAndStorePortfolioNavHistory,
	refreshAllPortfolioNavHistory,
	getPortfolioNavHistory,
} from "../model-portfolio-nav-service";

export {
	ModelPortfolioFactsheetService,
	modelPortfolioFactsheetService,
} from "../model-portfolio-factsheet-service";

// ── Pillar 3: Execution & Share Sizing ───────────────────────────────────────
export {
	ALGO_ENGINE_VERSION,
	ALGO_DISCLAIMER,
	ModelPortfolioAlgoService,
	modelPortfolioAlgoService,
} from "../model-portfolio-algo-service";

export {
	ModelPortfolioExecutionManager,
	modelPortfolioExecutionManager,
} from "../model-portfolio-execution-manager";

export { calculateIntegerShareAllocation } from "../model-portfolio-share-sizing";

// ── Pillar 4: Governance & SEBI Tiers ────────────────────────────────────────
export {
	SEBI_TIER_CONFIGS,
	validateInvestmentTierCompliance,
	getTierComparisonMatrix,
	allPortfoliosToSeed,
	getInstitutionalPortfolioDefinition,
	seedInstitutionalModelPortfolios,
} from "../model-portfolio-tier-service";
