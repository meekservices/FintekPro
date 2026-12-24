import { readDb as db, db as writeDb } from "../db";
import { dailyPicks, aiPriceHistory, adminSettings } from "@shared/schema";
import { eq, and, gte, desc, sql, inArray } from "drizzle-orm";
import { aiAnalyticsEngine } from "./ai-analytics-engine";
import { aiResponseCacheService } from "./ai-response-cache-service";
import { logger } from "../logger"; // Fix #14: structured GCR-compliant logging
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { telemetryBus } from "./engine-telemetry-bus";
import { proThematicScreenerService } from "./pro-thematic-screener-service";
import { checkRiskBudget, type RiskReport } from "./portfolio-risk-guard";
import { computeGuardedPortfolioWeights, type PortfolioStockCandidate } from "../../shared/portfolio-guardrails";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { aiGovernanceEngine } from "./ai-governance";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";

/**
 * Risk-free rate sourced dynamically from canonical central_bank_policy_rates SSOT (RBI Repo Rate),
 * falling back to admin_settings('rbi_repo_rate') and DEFAULT_RBI_REPO_RATE_PCT.
 */
let _cachedRFR: { value: number; ts: number } = { value: 0.06, ts: 0 };
const RFR_CACHE_TTL_MS = 60 * 60 * 1000; // 1h
async function getRiskFreeRate(): Promise<number> {
	if (Date.now() - _cachedRFR.ts < RFR_CACHE_TTL_MS) return _cachedRFR.value;
	try {
		const { centralBankPolicyService } = await import("./macro/central-bank-policy-service");
		const rbiPolicy = await centralBankPolicyService.getActiveRate("RBI");
		if (rbiPolicy && rbiPolicy.policyRatePct > 0 && rbiPolicy.policyRatePct < 20) {
			const decimalRate = Number((rbiPolicy.policyRatePct / 100).toFixed(5));
			_cachedRFR = { value: decimalRate, ts: Date.now() };
			return decimalRate;
		}
	} catch { /* fall through to admin_settings */ }
	try {
		const row = await db
			.select({ value: adminSettings.value })
			.from(adminSettings)
			.where(eq(adminSettings.key, "rbi_repo_rate"))
			.limit(1);
		if (row.length > 0) {
			const parsed = parseFloat(String(row[0].value));
			if (isFinite(parsed) && parsed > 0 && parsed < 0.2) {
				_cachedRFR = { value: parsed, ts: Date.now() };
				return parsed;
			}
		}
	} catch { /* fall through to cached default */ }
	return _cachedRFR.value;
}

export interface AssetCandidate {
	pickId: number;
	assetId: string;
	assetName: string;
	assetClass: string;
	symbol?: string;
	isin?: string;
	sector?: string;
	expectedReturn: number;
	volatility: number;
	sharpeRatio: number;
	currentPrice: number;
	confidenceScore: number;
	regime?: string;
	returnSeries?: number[]; // Added for optimization
}

export interface OptimizedWeight {
	pickId: number;
	assetName: string;
	assetClass: string;
	weight: number;
	expectedReturn: number;
	riskContribution: number;
	marginalSharpe: number;
}

export interface PortfolioMetrics {
	expectedReturn: number;
	expectedVolatility: number;
	sharpeRatio: number;
	sortinoRatio: number;
	diversificationRatio: number;
	maxConcentration: number;
	assetClassBreakdown: Record<string, number>;
	correlationAvg: number;
}

export interface OptimizedBasket {
	weights: OptimizedWeight[];
	portfolioMetrics: PortfolioMetrics;
	regime: string;
	optimizationMethod: string;
	timestamp: string;
	/** H-04: Engine version for auditability and explainability */
	engine_version?: string;
	/** H-03: Indicates whether returns used are historical or synthetic estimates */
	data_quality?: "historical" | "synthetic";
	/** H-03: Human-readable warning when synthetic data was used */
	data_quality_warning?: string;
	constraints: {
		maxWeightPerAsset: number;
		minWeightPerAsset: number;
		maxPerAssetClass: number;
		riskFreeRate: number;
	};
	alternativePortfolios: {
		name: string;
		weights: OptimizedWeight[];
		metrics: PortfolioMetrics;
	}[];
	risk_report?: RiskReport;
	self_healed?: boolean;
	self_healing_actions?: string[];
}

export interface OptimizationConfig {
	maxWeightPerAsset?: number;
	minWeightPerAsset?: number;
	maxPerAssetClass?: number;
	riskFreeRate?: number;
	targetPositions?: number;
	regime?: string;
	riskProfile?: "conservative" | "moderate" | "aggressive" | "high" | "moderately_high" | "very_aggressive" | "all_weather";
	includeAlternatives?: boolean;
}

export const AI_PORTFOLIO_LEARNING_STATE_KEY = "ai_portfolio_optimizer_learning_state";

/**
 * Regime-aware expected return multipliers calibrated to Indian market transitions (BSE 500 historical data).
 * Supports both legacy ("volatile", "bear", "bull") and canonical AI Regime Engine aliases ("high_vol", "crisis", "black_swan", "bearish", "bullish").
 */
export const REGIME_FACTOR_MAP: Readonly<Record<string, Readonly<Record<string, number>>>> = {
	bull: {
		listed_stocks: 1.1, equity: 1.1, large_cap: 1.08, mid_cap: 1.12, small_cap: 1.15,
		debt: 0.9, gilt: 0.88, gold: 0.92, alternatives: 1.05, international: 1.08,
	},
	bear: {
		listed_stocks: 0.7, equity: 0.7, large_cap: 0.78, mid_cap: 0.65, small_cap: 0.55,
		debt: 1.2, gilt: 1.25, gold: 1.25, alternatives: 0.85, international: 0.75,
	},
	volatile: {
		listed_stocks: 0.8, equity: 0.8, large_cap: 0.85, mid_cap: 0.75, small_cap: 0.7,
		debt: 1.1, gilt: 1.15, gold: 1.2, alternatives: 0.9, international: 0.8,
	},
	normal: {},
};

/**
 * Purpose: Resolve normalized asset-class return multipliers for a given macro/volatility regime name.
 * Inputs: regime string (e.g. "high_vol", "volatile", "black_swan", "crisis", "bearish", "bullish", "normal").
 * Outputs: Map of asset class keys to return multipliers (empty object for normal/unknown).
 * Edge cases: Case-insensitive; maps AI Regime Engine labels to canonical profiles so high_vol/crisis never fall through to neutral.
 */
export function resolveRegimeAssetMultipliers(regime: string): Record<string, number> {
	const key = String(regime || "normal").trim().toLowerCase();
	if (key === "high_vol" || key === "volatile") return { ...REGIME_FACTOR_MAP.volatile };
	if (key === "bear" || key === "bearish" || key === "crisis" || key === "black_swan") {
		return { ...REGIME_FACTOR_MAP.bear };
	}
	if (key === "bull" || key === "bullish") return { ...REGIME_FACTOR_MAP.bull };
	return {};
}

/**
 * Purpose: Apply Ledoit-Wolf-style diagonal shrinkage to a symmetric covariance matrix.
 * Inputs: covMatrix (N×N covariance matrix), alpha (shrinkage weight clamped to [0, 0.5]).
 * Outputs: New shrunk N×N covariance matrix without mutating input.
 * Edge cases: Preserves diagonal variances exactly; returns empty/shallow copy for degenerate matrices.
 */
export function applyCovarianceShrinkage(covMatrix: number[][], alpha: number): number[][] {
	const a = Math.min(0.5, Math.max(0, Number.isFinite(alpha) ? alpha : 0));
	const n = covMatrix.length;
	if (n === 0) return [];
	return covMatrix.map((row, i) =>
		row.map((val, j) => (i === j ? val : val * (1 - a))),
	);
}

export interface PortfolioReturnHaircutResult {
	calibrated: boolean;
	action: "held" | "tightened" | "relaxed";
	previousHaircut: number;
	returnHaircut: number;
	reason: string;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		totalClosedPicks: number;
		overallHitRate: number;
		overallAvgReturn: number;
		expectedAvgTargetPct: number;
	};
	formula_applied: string;
}

/**
 * Purpose: Deterministically calibrate an expected-return haircut multiplier from realized POTD pick outcomes.
 * Inputs: input ({ totalClosedPicks, overallHitRate, overallAvgReturn, expectedAvgTargetPct? }), currentHaircut (default 1.0).
 * Outputs: PortfolioReturnHaircutResult with returnHaircut strictly bounded in [0.60, 1.05].
 * Edge cases: Holds currentHaircut unchanged when totalClosedPicks < 15.
 */
export function calibratePortfolioReturnHaircut(
	input: {
		totalClosedPicks: number;
		overallHitRate: number;
		overallAvgReturn: number;
		expectedAvgTargetPct?: number;
	},
	currentHaircut = 1.0,
): PortfolioReturnHaircutResult {
	const r2 = (v: number) => Math.round(v * 100) / 100;
	const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
	const prev = clamp(r2(currentHaircut), 0.6, 1.05);
	const expectedAvgTargetPct = input.expectedAvgTargetPct ?? 12.0;
	const formula =
		"Bounded Realized-Outcome Return Haircut ∈ [0.60, 1.05]: tightens on hitRate<55% or avgReturn<0%, relaxes on hitRate>=68% & avgReturn>=8%";
	const ts = new Date().toISOString();

	if (input.totalClosedPicks < 15) {
		return {
			calibrated: false,
			action: "held",
			previousHaircut: prev,
			returnHaircut: prev,
			reason: `Insufficient closed picks (${input.totalClosedPicks}/15) — holding return haircut at ${prev.toFixed(2)}x.`,
			engine_version: "mvo-optimizer-v2.0",
			calculation_timestamp: ts,
			inputs_used: {
				totalClosedPicks: input.totalClosedPicks,
				overallHitRate: input.overallHitRate,
				overallAvgReturn: input.overallAvgReturn,
				expectedAvgTargetPct,
			},
			formula_applied: formula,
		};
	}

	let next = 0.95;
	if (input.overallAvgReturn < -2) {
		next = 0.65;
	} else if (input.overallHitRate < 45 || input.overallAvgReturn < 0) {
		next = Math.max(0.6, Math.min(prev, 0.75));
	} else if (input.overallHitRate < 55) {
		next = 0.85;
	} else if (input.overallHitRate >= 75 && input.overallAvgReturn >= expectedAvgTargetPct) {
		next = 1.05;
	} else if (input.overallHitRate >= 68 && input.overallAvgReturn >= 8) {
		next = 1.0;
	} else {
		next = 0.95;
	}

	next = clamp(r2(next), 0.6, 1.05);
	const action: PortfolioReturnHaircutResult["action"] =
		next < prev ? "tightened" : next > prev ? "relaxed" : "held";

	return {
		calibrated: action !== "held",
		action,
		previousHaircut: prev,
		returnHaircut: next,
		reason: `HitRate ${input.overallHitRate.toFixed(1)}%, avgRet ${input.overallAvgReturn.toFixed(2)}% on ${input.totalClosedPicks} closed picks -> returnHaircut ${prev.toFixed(2)}x -> ${next.toFixed(2)}x.`,
		engine_version: "mvo-optimizer-v2.0",
		calculation_timestamp: ts,
		inputs_used: {
			totalClosedPicks: input.totalClosedPicks,
			overallHitRate: input.overallHitRate,
			overallAvgReturn: input.overallAvgReturn,
			expectedAvgTargetPct,
		},
		formula_applied: formula,
	};
}

export interface OptimizationHistoryEntry {
	timestamp: string;
	sharpeRatio: number;
	volatility: number;
	diversificationRatio: number;
	selfHealed: boolean;
	riskScore: number;
	positionsCount: number;
}

const NON_EQUITY_ZERO_STT_ETF_SYMBOLS = new Set<string>([
	"GOLDBEES",
	"HDFCGOLD",
	"SETFGOLD",
	"SILVERBEES",
	"LIQUIDBEES",
	"LIQUIDETF",
	"GSEC10IETF",
]);

/**
 * Resolves decimal round-trip statutory/slippage friction drag deducted from expected return pre-MVO.
 *
 * Purpose   : Prevents MVO from overweighting high-turnover NSE delivery equities against low-friction assets.
 * Inputs    : assetClass string, optional symbol ticker for zero-STT ETF detection.
 * Outputs   : Decimal round-trip friction drag (e.g. 0.007 = 70 bps).
 * Edge cases: Unknown asset classes default to 0.0.
 */
export function resolveAssetSegmentFrictionDrag(assetClass: string, symbol?: string): number {
	const ac = String(assetClass || "").trim().toLowerCase();
	if (
		ac === "listed_stocks" ||
		ac === "equity" ||
		ac === "large_cap" ||
		ac === "mid_cap" ||
		ac === "small_cap"
	) {
		return 0.007;
	}
	if (ac === "international" || ac === "global_stocks") return 0.002;
	if (ac === "gold" || ac === "debt" || ac === "gilt" || ac === "bonds") return 0.0012;
	if (ac === "etfs") {
		const upper = String(symbol || "").toUpperCase().trim();
		return upper && NON_EQUITY_ZERO_STT_ETF_SYMBOLS.has(upper) ? 0.0012 : 0.0035;
	}
	return 0.0;
}

/**
 * Calibrates isolated expected-return haircuts per pick category from realized POTD outcomes.
 *
 * Purpose   : Prevents high-hit-rate bonds/FDs from inflating Indian equity expected returns (and vice versa).
 * Inputs    : byCategory outcome summaries, optional currentMap.
 * Outputs   : Record<category, boundedHaircut ∈ [0.60, 1.05]>.
 * Edge cases: Categories with < 15 closed picks retain their prior haircut (default 1.0).
 */
export function calibrateCategoryReturnHaircuts(
	byCategory: ReadonlyArray<{
		category: string;
		totalClosed: number;
		hitRate: number;
		avgReturn: number;
	}>,
	currentMap?: Readonly<Record<string, number>>,
): Record<string, number> {
	const next: Record<string, number> = { ...(currentMap ?? {}) };
	for (const c of byCategory) {
		if (!c.category) continue;
		const res = calibratePortfolioReturnHaircut(
			{
				totalClosedPicks: c.totalClosed,
				overallHitRate: c.hitRate,
				overallAvgReturn: c.avgReturn,
			},
			next[c.category] ?? 1.0,
		);
		next[c.category] = res.returnHaircut;
	}
	return next;
}

/**
 * Computes dynamic Ledoit-Wolf diagonal covariance shrinkage scaled by live India VIX & DMIE stress.
 *
 * Purpose   : Stabilizes MVO weights when equity correlations spike during domestic or volatility stress.
 * Inputs    : baseAlpha ∈ [0, 0.5], optional macro snapshot ({ isDegraded, indiaVix, domesticScore }).
 * Outputs   : Effective shrinkage alpha in [0, 0.5].
 * Edge cases: Returns clamped baseAlpha when macro snapshot is absent or degraded.
 */
export function computeDynamicShrinkageAlpha(
	baseAlpha: number,
	macro?: { isDegraded?: boolean; indiaVix?: number; domesticScore?: number },
): number {
	const safeBase = Math.min(0.5, Math.max(0, Number.isFinite(baseAlpha) ? baseAlpha : 0.1));
	if (!macro || macro.isDegraded) return safeBase;
	const vix = typeof macro.indiaVix === "number" && Number.isFinite(macro.indiaVix) ? macro.indiaVix : 0;
	const domScore =
		typeof macro.domesticScore === "number" && Number.isFinite(macro.domesticScore)
			? macro.domesticScore
			: null;
	if (vix > 22 || (domScore !== null && domScore < 42)) {
		return Math.max(safeBase, 0.38);
	}
	if (vix > 18 || (domScore !== null && domScore < 50)) {
		return Math.max(safeBase, 0.28);
	}
	return safeBase;
}

export class AIPortfolioOptimizer {
	private optimizationHistory: OptimizationHistoryEntry[] = [];
	private calibratedMaxSingleWeight: number = 0.25;
	private calibratedCovRidge: number = 1e-4;
	private calibratedReturnHaircut: number = 1.0;
	private calibratedCategoryHaircuts: Record<string, number> = {};
	private calibratedShrinkageAlpha: number = 0.1;

	constructor() {
		void this.hydrateLearningState();
	}

	private async hydrateLearningState(): Promise<void> {
		try {
			const rows = await db
				.select({ value: adminSettings.value })
				.from(adminSettings)
				.where(eq(adminSettings.key, AI_PORTFOLIO_LEARNING_STATE_KEY))
				.limit(1);
			const state = rows[0]?.value as
				| {
						calibratedMaxSingleWeight?: number;
						calibratedCovRidge?: number;
						calibratedReturnHaircut?: number;
						calibratedCategoryHaircuts?: Record<string, number>;
						calibratedShrinkageAlpha?: number;
						optimizationHistory?: OptimizationHistoryEntry[];
				  }
				| undefined;
			if (!state || typeof state !== "object") return;
			if (typeof state.calibratedMaxSingleWeight === "number" && state.calibratedMaxSingleWeight >= 0.1 && state.calibratedMaxSingleWeight <= 0.35) {
				this.calibratedMaxSingleWeight = state.calibratedMaxSingleWeight;
			}
			if (typeof state.calibratedCovRidge === "number" && state.calibratedCovRidge >= 1e-5 && state.calibratedCovRidge <= 1e-2) {
				this.calibratedCovRidge = state.calibratedCovRidge;
			}
			if (typeof state.calibratedReturnHaircut === "number" && state.calibratedReturnHaircut >= 0.6 && state.calibratedReturnHaircut <= 1.05) {
				this.calibratedReturnHaircut = state.calibratedReturnHaircut;
			}
			if (state.calibratedCategoryHaircuts && typeof state.calibratedCategoryHaircuts === "object" && !Array.isArray(state.calibratedCategoryHaircuts)) {
				const cleanMap: Record<string, number> = {};
				for (const [k, v] of Object.entries(state.calibratedCategoryHaircuts)) {
					if (typeof v === "number" && Number.isFinite(v) && v >= 0.6 && v <= 1.05) {
						cleanMap[k] = v;
					}
				}
				this.calibratedCategoryHaircuts = cleanMap;
			}
			if (typeof state.calibratedShrinkageAlpha === "number" && state.calibratedShrinkageAlpha >= 0 && state.calibratedShrinkageAlpha <= 0.5) {
				this.calibratedShrinkageAlpha = state.calibratedShrinkageAlpha;
			}
			if (Array.isArray(state.optimizationHistory) && this.optimizationHistory.length === 0) {
				this.optimizationHistory = state.optimizationHistory.slice(-50);
			}
		} catch {
			/* non-fatal on offline environments */
		}
	}

	private async persistLearningState(): Promise<void> {
		try {
			const payload = {
				calibratedMaxSingleWeight: this.calibratedMaxSingleWeight,
				calibratedCovRidge: this.calibratedCovRidge,
				calibratedReturnHaircut: this.calibratedReturnHaircut,
				calibratedCategoryHaircuts: this.calibratedCategoryHaircuts,
				calibratedShrinkageAlpha: this.calibratedShrinkageAlpha,
				optimizationHistory: this.optimizationHistory.slice(-50),
				updatedAt: new Date().toISOString(),
			};
			const existing = await writeDb
				.select({ id: adminSettings.id })
				.from(adminSettings)
				.where(eq(adminSettings.key, AI_PORTFOLIO_LEARNING_STATE_KEY))
				.limit(1);
			if (existing.length > 0) {
				await writeDb
					.update(adminSettings)
					.set({ value: payload as unknown as Record<string, unknown>, updatedAt: new Date() })
					.where(eq(adminSettings.key, AI_PORTFOLIO_LEARNING_STATE_KEY));
			} else {
				await writeDb.insert(adminSettings).values({
					key: AI_PORTFOLIO_LEARNING_STATE_KEY,
					value: payload as unknown as Record<string, unknown>,
					description: "Persisted closed-loop calibration state for AIPortfolioOptimizer (MVO v2.0)",
				});
			}
		} catch {
			/* non-fatal */
		}
	}

	async optimizeBasket(config?: OptimizationConfig): Promise<OptimizedBasket> {
		const cacheParams = {
			config,
			maxW: this.calibratedMaxSingleWeight,
			ridge: this.calibratedCovRidge,
			haircut: this.calibratedReturnHaircut,
			shrink: this.calibratedShrinkageAlpha,
			liveRegime: telemetryBus.getLatestRegime(),
		};
		if (typeof aiResponseCacheService.getOrComputeWithEpoch === "function") {
			return aiResponseCacheService.getOrComputeWithEpoch(
				"portfolio_optimization",
				cacheParams,
				async () => this.optimizeBasketInternal(config),
			);
		}
		return aiResponseCacheService.getOrCompute(
			"portfolio_optimization",
			cacheParams,
			async () => this.optimizeBasketInternal(config),
		);
	}

	private async optimizeBasketInternal(
		config?: OptimizationConfig,
	): Promise<OptimizedBasket> {
		const t0 = Date.now();
		const cfg = {
			maxWeightPerAsset: config?.maxWeightPerAsset ?? this.calibratedMaxSingleWeight,
			minWeightPerAsset: config?.minWeightPerAsset ?? 0.02,
			maxPerAssetClass: config?.maxPerAssetClass ?? 0.4,
			riskFreeRate: config?.riskFreeRate ?? (await getRiskFreeRate()),
			targetPositions: config?.targetPositions ?? 10,
			regime: config?.regime ?? "normal",
			riskProfile: config?.riskProfile ?? "moderate",
			includeAlternatives: config?.includeAlternatives ?? true,
		};

		const livePicks = await db
			.select()
			.from(dailyPicks)
			.where(eq(dailyPicks.status, "live"))
			.orderBy(desc(dailyPicks.recoDate));

		if (livePicks.length === 0) {
			return {
				weights: [],
				portfolioMetrics: {
					expectedReturn: 0,
					expectedVolatility: 0,
					sharpeRatio: 0,
					sortinoRatio: 0,
					diversificationRatio: 1,
					maxConcentration: 0,
					assetClassBreakdown: {},
					correlationAvg: 0,
				},
				regime: cfg.regime,
				optimizationMethod: "none",
				timestamp: new Date().toISOString(),
				constraints: {
					maxWeightPerAsset: cfg.maxWeightPerAsset,
					minWeightPerAsset: cfg.minWeightPerAsset,
					maxPerAssetClass: cfg.maxPerAssetClass,
					riskFreeRate: cfg.riskFreeRate,
				},
				alternativePortfolios: [],
			};
		}

		const candidates = await this.computeAssetMetrics(livePicks, cfg.riskFreeRate);

		if (candidates.length === 0) {
			return {
				weights: [],
				portfolioMetrics: {
					expectedReturn: 0,
					expectedVolatility: 0,
					sharpeRatio: 0,
					sortinoRatio: 0,
					diversificationRatio: 1,
					maxConcentration: 0,
					assetClassBreakdown: {},
					correlationAvg: 0,
				},
				regime: cfg.regime,
				optimizationMethod: "none",
				timestamp: new Date().toISOString(),
				constraints: {
					maxWeightPerAsset: cfg.maxWeightPerAsset,
					minWeightPerAsset: cfg.minWeightPerAsset,
					maxPerAssetClass: cfg.maxPerAssetClass,
					riskFreeRate: cfg.riskFreeRate,
				},
				alternativePortfolios: [],
			};
		}

		// Fix 11: Apply regime-aware expected return multipliers before candidate ranking.
		// Supports canonical AI Regime Engine names ("high_vol", "crisis", "black_swan") and legacy aliases.
		let regime = (cfg.regime ?? "normal").toLowerCase();
		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
		// Cross-Engine Synergy: Pull shared macro regime if regime is default "normal"
		if (regime === "normal") {
			const sharedRegime = telemetryBus.getLatestRegime();
			if (sharedRegime && sharedRegime !== "unknown") {
				regime = sharedRegime.toLowerCase();
				cfg.regime = regime;
			} else if (macroCtx.macroRegime === "GLOBAL_RISK_OFF" || macroCtx.macroRegime === "LIQUIDITY_CONTRACTION") {
				regime = "bear";
				cfg.regime = regime;
			}
		}
		const regimeFactor = resolveRegimeAssetMultipliers(regime);
		const macroMvoTilts = macroCtx.fleetDirectives?.mvoAssetTilts ?? {};

		// Cross-Engine Synergy: Ingest thematic screener synergy map for high-conviction candidate boost
		let synergyMap = new Map<string, any>();
		try {
			synergyMap = await proThematicScreenerService.getThematicSynergyMap();
		} catch (err: any) {
			logger.warn("[AIPortfolioOptimizer] Failed to fetch thematic synergy map (non-fatal)", {
				error: err?.message,
			});
		}

		// Clone candidates with canonical identity, regime factor, learned return haircut, CMCB macro tilts,
		// and thematic screener synergy conviction, then recompute Sharpe ratio BEFORE top-N ranking.
		const adjustedCandidates = candidates.map(c => {
			const rFactor = regimeFactor[c.assetClass] ?? 1.0;
			let synergyMultiplier = 1.0;
			const canonical = resolveCanonicalEquityIdentity({ symbol: c.symbol });
			const sym = (canonical?.symbol || c.symbol || "").toUpperCase();
			const syn = (sym && synergyMap.get(sym)) || ((c.symbol && synergyMap.get(c.symbol.toUpperCase())) ?? null);
			if (syn?.scoreBonus && syn.scoreBonus > 0) {
				// Apply synergy conviction bonus: e.g. 10 pt bonus adds up to 10% expected return conviction
				synergyMultiplier = 1.0 + Math.min(syn.scoreBonus / 100, 0.15);
			}
			const macroTiltPct =
				c.assetClass === "listed_stocks" || c.assetClass === "equity" || c.assetClass === "large_cap" || c.assetClass === "mid_cap" || c.assetClass === "small_cap"
					? (macroMvoTilts.Domestic_Equities ?? 0)
					: c.assetClass === "international"
						? (macroMvoTilts.US_Equities ?? 0)
						: c.assetClass === "gold"
							? (macroMvoTilts.Sovereign_Gold ?? 0)
							: c.assetClass === "debt" || c.assetClass === "gilt"
								? (macroMvoTilts.Fixed_Income ?? 0)
								: 0;
			const macroFactor = Math.max(0.85, Math.min(1.15, 1 + macroTiltPct / 100));
			const catHaircut =
				this.calibratedCategoryHaircuts[c.assetClass] ?? this.calibratedReturnHaircut;
			const frictionDrag = resolveAssetSegmentFrictionDrag(c.assetClass, sym || c.symbol);
			const adjustedExpectedReturn = Math.max(
				-0.5,
				c.expectedReturn * rFactor * synergyMultiplier * macroFactor * catHaircut - frictionDrag,
			);
			const adjustedSharpe =
				c.volatility > 0
					? (adjustedExpectedReturn - cfg.riskFreeRate) / c.volatility
					: 0;
			return {
				...c,
				symbol: sym || c.symbol,
				expectedReturn: adjustedExpectedReturn,
				sharpeRatio: adjustedSharpe,
			};
		});

		const selected = adjustedCandidates
			.sort((a, b) => b.sharpeRatio - a.sharpeRatio)
			.slice(0, cfg.targetPositions);

		// Optimization: Reuse returnSeries fetched during metrics computation
		const returnSeriesArr: number[][] = [];
		// H-03: Track which assets use synthetic returns (no pre-fetched returnSeries in candidate)
		const syntheticAssetIds: string[] = [];
		for (const c of selected) {
			if (c.returnSeries) {
				returnSeriesArr.push(c.returnSeries);
			} else {
				const series = await this.fetchReturnSeries(c.assetId, c.assetClass);
				returnSeriesArr.push(series);
				syntheticAssetIds.push(c.assetId);
			}
		}

		const rawCovMatrix =
			aiAnalyticsEngine.computeCovarianceMatrix(returnSeriesArr);
		const dynamicShrinkageAlpha = computeDynamicShrinkageAlpha(
			this.calibratedShrinkageAlpha,
			macroCtx,
		);
		const covMatrix = applyCovarianceShrinkage(rawCovMatrix, dynamicShrinkageAlpha);

		// H-03: Track data quality — if any selected asset fell back to synthetic returns
		const usedSynthetic = syntheticAssetIds.length > 0;

		let optimizedWeights = this.optimizeWeights(selected, covMatrix, cfg);
		let portfolioMetrics = this.computePortfolioMetrics(
			optimizedWeights,
			selected,
			covMatrix,
			cfg.riskFreeRate,
		);

		// ── Risk Budget Gate & Autonomous Self-Healing ──────────────────────────
		const riskProfile = cfg.riskProfile;
		const proposedHoldings = optimizedWeights.map((w, idx) => {
			const cand = selected[idx];
			return {
				name: w.assetName,
				weight: w.weight * 100, // percentage 0-100 for checkRiskBudget
				sector: cand?.sector || cand?.assetClass || "General",
				type: cand?.assetClass || "listed_stocks",
				currentReturn: cand?.expectedReturn ? cand.expectedReturn * 100 : null,
				sharpe: cand?.sharpeRatio || null,
				beta: 1.0,
			};
		});

		let riskReport = checkRiskBudget("ai-portfolio-basket", riskProfile, proposedHoldings);
		let selfHealed = false;
		const selfHealingActions: string[] = [];

		if (!riskReport.approved) {
			selfHealed = true;
			selfHealingActions.push(
				`Initial MVO allocation breached risk budget: ${riskReport.hardBreaches.map(b => b.message).join("; ")}`,
			);

			// Apply autonomous self-healing: clamp to SEBI 5-Tier concentration & inverse-volatility guardrails
			const stockCandidates: PortfolioStockCandidate[] = selected.map(s => ({
				id: s.pickId,
				symbol: s.symbol || s.assetId,
				companyName: s.assetName,
				sector: s.sector || s.assetClass || "General",
				confidence: Math.round(s.confidenceScore || 70),
				volatility: s.volatility,
			}));

			const guardedWeightsMap = computeGuardedPortfolioWeights(stockCandidates, riskProfile);
			for (let i = 0; i < optimizedWeights.length; i++) {
				const candId = String(selected[i].pickId);
				const guardedPct = guardedWeightsMap[candId] ?? (100 / optimizedWeights.length);
				optimizedWeights[i].weight = Math.round((guardedPct / 100) * 10000) / 10000;
			}

			// Normalize to exact 1.0 sum
			const sumW = optimizedWeights.reduce((acc, w) => acc + w.weight, 0);
			if (sumW > 0) {
				optimizedWeights.forEach(w => { w.weight = w.weight / sumW; });
			}

			// Recompute metrics with guarded weights
			portfolioMetrics = this.computePortfolioMetrics(
				optimizedWeights,
				selected,
				covMatrix,
				cfg.riskFreeRate,
			);

			// Re-check risk budget post-healing
			const guardedHoldings = optimizedWeights.map((w, idx) => {
				const cand = selected[idx];
				return {
					name: w.assetName,
					weight: w.weight * 100,
					sector: cand?.sector || cand?.assetClass || "General",
					type: cand?.assetClass || "listed_stocks",
					currentReturn: cand?.expectedReturn ? cand.expectedReturn * 100 : null,
					sharpe: cand?.sharpeRatio || null,
					beta: 1.0,
				};
			});
			riskReport = checkRiskBudget("ai-portfolio-basket", riskProfile, guardedHoldings);
			selfHealingActions.push(
				`Autonomous self-healing applied: Clamped to SEBI/APRE §5.2 concentration guardrails. New risk score: ${riskReport.riskScore}/100 (Approved: ${riskReport.approved})`,
			);
		}

		// Record in optimization history for rolling self-learning
		this.optimizationHistory.push({
			timestamp: new Date().toISOString(),
			sharpeRatio: portfolioMetrics.sharpeRatio,
			volatility: portfolioMetrics.expectedVolatility,
			diversificationRatio: portfolioMetrics.diversificationRatio,
			selfHealed,
			riskScore: riskReport.riskScore,
			positionsCount: optimizedWeights.length,
		});
		if (this.optimizationHistory.length > 100) {
			this.optimizationHistory.shift();
		}

		// Emit fleet telemetry
		const latencyMs = Date.now() - t0;
		telemetryBus.report({
			engineId: "ai-portfolio-optimizer",
			engineName: "AI Portfolio Optimizer & MVO Engine",
			category: "Portfolio",
			reportedAt: new Date().toISOString(),
			latencyMs,
			qualityScore: Math.max(10, Math.min(100, Math.round(100 - (riskReport.riskScore * 0.4)))),
			itemsProcessed: optimizedWeights.length,
			errorCount: 0,
			meta: {
				regime: cfg.regime,
				macroRegime: macroCtx.macroRegime,
				sharpeRatio: portfolioMetrics.sharpeRatio,
				diversificationRatio: portfolioMetrics.diversificationRatio,
				selfHealed,
				riskApproved: riskReport.approved,
				riskScore: riskReport.riskScore,
			},
		});

		const alternativePortfolios: OptimizedBasket["alternativePortfolios"] = [];

		if (cfg.includeAlternatives) {
			const minVarWeights = this.computeMinVarianceWeights(
				selected,
				covMatrix,
				cfg,
			);
			const minVarMetrics = this.computePortfolioMetrics(
				minVarWeights,
				selected,
				covMatrix,
				cfg.riskFreeRate,
			);
			alternativePortfolios.push({
				name: "Minimum Variance",
				weights: minVarWeights,
				metrics: minVarMetrics,
			});

			const eqWeights = this.computeEqualWeights(selected);
			const eqMetrics = this.computePortfolioMetrics(
				eqWeights,
				selected,
				covMatrix,
				cfg.riskFreeRate,
			);
			alternativePortfolios.push({
				name: "Equal Weight",
				weights: eqWeights,
				metrics: eqMetrics,
			});
		}

		const summaryText = `Portfolio optimization (${cfg.regime} regime): Sharpe ${portfolioMetrics.sharpeRatio.toFixed(2)}, Expected Return ${(portfolioMetrics.expectedReturn * 100).toFixed(1)}%, Volatility ${(portfolioMetrics.expectedVolatility * 100).toFixed(1)}%.`;
		const guardrailAudit = faspAiGuardrailService.auditOutbound(summaryText, {
			userId: "SYSTEM",
			riskProfile: cfg.regime,
			factorsConsidered: ["Expected Return", "Covariance Matrix", "Sharpe Ratio", "Risk Guard Budget"],
			formulaApplied: "max-sharpe-gradient-ascent",
			modelVersion: "mvo-optimizer-v2.0",
		});

		const govDecision = await aiGovernanceEngine.validateAndResolve({
			user_id: (cfg as any).userId || "SYSTEM",
			query: "portfolio_optimization",
			ai_output: {
				recommendation: guardrailAudit.scrubbedText,
				confidence_score: Math.min(1, guardrailAudit.explainability.confidence_score / 100),
				factors_considered: guardrailAudit.explainability.factors_considered,
				model_version: "mvo-optimizer-v2.0",
			},
			user_profile: {
				risk_profile: (cfg as any).riskProfile || "medium",
				investment_horizon: (cfg as any).investmentHorizon || "long",
				kyc_status: (cfg as any).kycStatus || "verified",
				user_segment: (cfg as any).userSegment || "retail",
			},
		});

		if (govDecision.decision === "BLOCK") {
			throw new Error(
				`AAGE_GOVERNANCE_BLOCKED: Portfolio optimization blocked by AI Governance (${govDecision.violations.map((v) => v.message).join(" | ")})`,
			);
		}

		return {
			weights: optimizedWeights,
			portfolioMetrics,
			regime: cfg.regime,
			optimizationMethod: "max-sharpe-gradient-ascent",
			timestamp: new Date().toISOString(),
			engine_version: "mvo-optimizer-v2.0",
			data_quality: usedSynthetic ? "synthetic" : "historical",
			data_quality_warning: usedSynthetic
				? `${syntheticAssetIds.length} asset(s) used synthetic return estimates due to missing historical data. Human advisor review required.`
				: undefined,
			governanceDecision: govDecision.decision,
			humanAdvisorReviewRequired: usedSynthetic || govDecision.decision === "MODIFY",
			confidence_score: Math.min(1, guardrailAudit.explainability.confidence_score / 100),
			factors_considered: guardrailAudit.explainability.factors_considered,
			advisoryDisclaimer:
				"SEBI FASP-AI Disclosure: Portfolio optimization is a decision-support tool only and does not guarantee future returns. Investments in securities market are subject to market risks; confirm suitability with a SEBI-registered advisor before execution.",
			constraints: {
				maxWeightPerAsset: cfg.maxWeightPerAsset,
				minWeightPerAsset: cfg.minWeightPerAsset,
				maxPerAssetClass: cfg.maxPerAssetClass,
				riskFreeRate: cfg.riskFreeRate,
			},
			alternativePortfolios,
			risk_report: riskReport,
			self_healed: selfHealed,
			self_healing_actions: selfHealingActions.length > 0 ? selfHealingActions : undefined,
		} as any;
	}

	async computeAssetMetrics(picks: any[], riskFreeRate: number = 0.065): Promise<AssetCandidate[]> {
		const candidates: AssetCandidate[] = [];
		const assetIds = picks.map(
			(p) => p.instrumentId || p.symbol || `pick-${p.id}`,
		);

		// ── Upstox Upgrade 1: Pre-fetch live batch quotes for candidate picks ────────
		if (upstoxMarketDataService.isReady()) {
			const symbolsToPrice = picks
				.map((p) => p.symbol)
				.filter((s): s is string => typeof s === "string" && s.trim().length > 0 && !s.startsWith("INE"));
			if (symbolsToPrice.length > 0) {
				try {
					const batchRes = await upstoxMarketDataService.getBatchQuotes(symbolsToPrice, "NSE");
					if (batchRes.success && batchRes.data) {
						for (const pick of picks) {
							if (!pick.symbol) continue;
							const q = batchRes.data.get(pick.symbol.toUpperCase());
							if (q?.last_price && q.last_price > 0) {
								pick.currentPrice = String(q.last_price);
							}
						}
					}
				} catch (err: any) {
					logger.warn("[AIPortfolioOptimizer] Upstox batch pricing non-fatal error", { error: err?.message });
				}
			}
		}

		// Batch fetch return series for all picks (with Upstox historical candle fallback)
		const returnSeriesMap = await this.fetchReturnSeriesBatch(picks);

		for (const pick of picks) {
			try {
				const currentPrice = Number.parseFloat(
					pick.currentPrice || pick.recoPrice || "0",
				);
				const targetPrice = Number.parseFloat(pick.targetPrice || "0");
				const stoplossPrice = Number.parseFloat(pick.stoplossPrice || "0");

				if (currentPrice <= 0) continue;

				const expectedReturn =
					targetPrice > 0 ? (targetPrice - currentPrice) / currentPrice : 0;

				const assetId = pick.instrumentId || pick.symbol || `pick-${pick.id}`;
				const assetClass = pick.category || "listed_stocks";

				const returnSeries =
					returnSeriesMap.get(assetId) || this.generateSyntheticReturns(90, assetId);

				let volatility = 0.2;
				if (returnSeries.length >= 5) {
					const dailyStdDev = this.stdDev(returnSeries);
					volatility = dailyStdDev * Math.sqrt(252);
				} else if (targetPrice > 0 && stoplossPrice > 0) {
					const upside = (targetPrice - currentPrice) / currentPrice;
					const downside = (currentPrice - stoplossPrice) / currentPrice;
					volatility = ((upside + downside) / 2) * Math.sqrt(252 / 30);
				}

				volatility = Math.max(volatility, 0.05);

				const sharpeRatio =
					volatility > 0 ? (expectedReturn - riskFreeRate) / volatility : 0;
				const confidenceScore = pick.confidenceScore || 70;
				const sector = pick.sectorCategory || pick.category || "General";

				candidates.push({
					pickId: pick.id,
					assetId,
					assetName: pick.instrumentName || "Unknown",
					assetClass,
					symbol: pick.symbol || undefined,
					isin: pick.isin || undefined,
					sector,
					expectedReturn,
					volatility,
					sharpeRatio,
					currentPrice,
					confidenceScore,
					returnSeries, // Save for reuse
				});
			} catch (err) {
				// Fix #14: use structured logger instead of console.warn (GCR v1.0 observability)
				logger.warn("[AIPortfolioOptimizer] Failed to compute metrics for pick", {
					event:   "PICK_METRICS_COMPUTE_FAILED",
					user_id: "system",
					pick_id: pick.id,
					error:   err instanceof Error ? err.message : String(err),
					status:  "warn",
				});
			}
		}

		return candidates;
	}

	private async fetchReturnSeriesBatch(
		picks: any[],
		days: number = 90,
	): Promise<Map<string, number[]>> {
		const results = new Map<string, number[]>();
		const assetIds = picks.map((p) => p.instrumentId || p.symbol || `pick-${p.id}`);

		try {
			const cutoffDate = new Date();
			cutoffDate.setDate(cutoffDate.getDate() - days);
			const cutoff = cutoffDate.toISOString().split("T")[0];

			const allPriceData = await db
				.select({
					assetId: aiPriceHistory.assetId,
					close: aiPriceHistory.close,
					priceDate: aiPriceHistory.priceDate,
				})
				.from(aiPriceHistory)
				.where(
					and(
						inArray(aiPriceHistory.assetId, assetIds),
						gte(aiPriceHistory.priceDate, cutoff),
					),
				)
				.orderBy(aiPriceHistory.priceDate);

			// Group by assetId
			const groupedData = new Map<string, any[]>();
			for (const data of allPriceData) {
				if (!groupedData.has(data.assetId)) {
					groupedData.set(data.assetId, []);
				}
				groupedData.get(data.assetId)!.push(data);
			}

			// 1. Populate from DB price history
			for (const assetId of assetIds) {
				const priceData = groupedData.get(assetId) || [];
				if (priceData.length >= 5) {
					const prices = priceData.map((p) => Number.parseFloat(p.close));
					results.set(assetId, aiAnalyticsEngine.pricesToReturns(prices));
				}
			}

			// 2. Upstox Upgrade: For symbols with < 5 DB records, fetch real historical daily candles
			if (upstoxMarketDataService.isReady()) {
				const toDateStr = new Date().toISOString().split("T")[0];
				const fromDateStr = cutoff;

				for (const pick of picks) {
					const assetId = pick.instrumentId || pick.symbol || `pick-${pick.id}`;
					if (results.has(assetId)) continue; // Already has DB history

					const symbol = pick.symbol;
					if (symbol && typeof symbol === "string" && !symbol.startsWith("INE") && symbol.length >= 2) {
						try {
							const candleRes = await upstoxMarketDataService.getHistoricalData(
								symbol.toUpperCase(),
								"day",
								fromDateStr,
								toDateStr,
								"NSE"
							);
							if (candleRes.success && Array.isArray(candleRes.data) && candleRes.data.length >= 5) {
								const closes = [...candleRes.data]
									.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
									.map((c) => c.close)
									.filter((c) => Number.isFinite(c) && c > 0);
								if (closes.length >= 5) {
									results.set(assetId, aiAnalyticsEngine.pricesToReturns(closes));
									logger.info(`[AIPortfolioOptimizer] Upstox loaded ${closes.length} real historical candles for ${symbol}`);
								}
							}
						} catch (candleErr: any) {
							// H-03: Log synthetic fall-through so data_quality field reflects true data source
							logger.warn("[AIPortfolioOptimizer] Candle fetch failed — using synthetic returns", {
								event: "SYNTHETIC_RETURN_FALLBACK",
								user_id: "system",
								symbol,
								error: candleErr instanceof Error ? candleErr.message : String(candleErr),
								status: "warn",
							});
						}
					}
				}
			}
		} catch (err) {
			// Fix #14: structured GCR-compliant log
			logger.warn("[AIPortfolioOptimizer] Error fetching return series batch", {
				event:   "RETURN_SERIES_BATCH_FETCH_FAILED",
				user_id: "system",
				error:   err instanceof Error ? err.message : String(err),
				status:  "warn",
			});
		}
		return results;
	}

	/**
	 * U-02: Estimate the condition number of a symmetric matrix using ratio of max/min diagonal.
	 * A condition number > 1e8 indicates near-singularity — apply ridge regularization.
	 * @param matrix - Square symmetric covariance matrix
	 * @returns Approximate condition number
	 */
	private estimateConditionNumber(matrix: number[][]): number {
		const diag = matrix.map((row, i) => row[i] ?? 0);
		const maxD = Math.max(...diag);
		const minD = Math.min(...diag.filter((d) => d > 0));
		if (!isFinite(minD) || minD === 0) return Infinity;
		return maxD / minD;
	}

	optimizeWeights(
		candidates: AssetCandidate[],
		covMatrix: number[][],
		config: OptimizationConfig,
	): OptimizedWeight[] {
		const n = candidates.length;
		if (n === 0) return [];

		const maxWeight = config.maxWeightPerAsset ?? 0.25;
		const minWeight = config.minWeightPerAsset ?? 0.02;
		const riskFreeRate = config.riskFreeRate ?? 0.065;
		const maxIterations = 100;
		const convergenceThreshold = 0.001;
		// Fix 12: Adaptive learning rate — was fixed at 0.01 which can diverge for highly
		// correlated assets (gradient explodes) or converge too slowly for uncorrelated ones.
		// Now starts at 0.05, halves on regression, grows slowly on improvement.
		let learningRate = 0.05;
		const delta = 0.001;

		let weights = new Array(n).fill(1 / n);

		// U-02: Covariance matrix condition guard — apply ridge regularization if near-singular
		const conditionNumber = this.estimateConditionNumber(covMatrix);
		if (conditionNumber > 1e8) {
			logger.warn("[AIPortfolioOptimizer] Near-singular covariance matrix — applying ridge regularization", {
				event: "COV_MATRIX_RIDGE_REGULARIZATION",
				user_id: "system",
				condition_number: conditionNumber,
				ridge_epsilon: this.calibratedCovRidge,
				status: "warn",
			});
			const epsilon = this.calibratedCovRidge;
			for (let i = 0; i < n; i++) {
				if (covMatrix[i]) covMatrix[i][i] = (covMatrix[i][i] ?? 0) + epsilon;
			}
		}

		let prevSharpe = this.portfolioSharpe(
			weights,
			candidates,
			covMatrix,
			riskFreeRate,
		);

		let noImprovementCount = 0; // Fix 12: early-exit convergence guard

		for (let iter = 0; iter < maxIterations; iter++) {
			const marginalSharpes: number[] = [];

			for (let i = 0; i < n; i++) {
				const wPlus = [...weights];
				wPlus[i] += delta;
				const sumPlus = wPlus.reduce((a, b) => a + b, 0);
				const normalizedPlus = wPlus.map((w) => w / sumPlus);

				const sharpePlus = this.portfolioSharpe(
					normalizedPlus,
					candidates,
					covMatrix,
					riskFreeRate,
				);
				marginalSharpes.push((sharpePlus - prevSharpe) / delta);
			}

			const avgMarginal = marginalSharpes.reduce((a, b) => a + b, 0) / n;

			for (let i = 0; i < n; i++) {
				weights[i] += learningRate * (marginalSharpes[i] - avgMarginal);
			}

			weights = weights.map((w) => Math.max(w, 0.001));
			const sum = weights.reduce((a, b) => a + b, 0);
			weights = weights.map((w) => w / sum);

			weights = this.applyConstraints(weights, candidates, config);

			const currentSharpe = this.portfolioSharpe(
				weights,
				candidates,
				covMatrix,
				riskFreeRate,
			);
			if (Math.abs(currentSharpe - prevSharpe) < convergenceThreshold) {
				break;
			}
			// Fix 12: Adaptive LR — backtrack on regression, cautiously grow on improvement
			if (currentSharpe < prevSharpe) {
				learningRate = Math.max(learningRate * 0.5, 0.0005); // halve on regression
				noImprovementCount++;
			} else {
				learningRate = Math.min(learningRate * 1.05, 0.1); // grow slowly
				noImprovementCount = 0;
			}
			if (noImprovementCount >= 10) break; // Fix 12: early-exit after 10 consecutive no-improve
			prevSharpe = currentSharpe;
		}

		return candidates.map((c, i) => {
			const portVar = aiAnalyticsEngine.computePortfolioVariance(
				weights,
				covMatrix,
			);
			const portVol = Math.sqrt(Math.max(portVar, 0));

			let riskContribution = 0;
			if (portVol > 0 && covMatrix[i]) {
				let marginalRisk = 0;
				for (let j = 0; j < n; j++) {
					marginalRisk += weights[j] * (covMatrix[i]?.[j] ?? 0);
				}
				riskContribution = (weights[i] * marginalRisk) / (portVol * portVol);
			}

			const portReturn = weights.reduce(
				(sum, w, idx) => sum + w * candidates[idx].expectedReturn,
				0,
			);
			const marginalSharpe =
				portVol > 0 ? (c.expectedReturn - riskFreeRate) / portVol : 0;

			return {
				pickId: c.pickId,
				assetName: c.assetName,
				assetClass: c.assetClass,
				weight: Math.round(weights[i] * 10000) / 10000,
				expectedReturn: c.expectedReturn,
				riskContribution: Math.round(riskContribution * 10000) / 10000,
				marginalSharpe: Math.round(marginalSharpe * 10000) / 10000,
			};
		});
	}

	computeMinVarianceWeights(
		candidates: AssetCandidate[],
		covMatrix: number[][],
		config: OptimizationConfig,
	): OptimizedWeight[] {
		const n = candidates.length;
		if (n === 0) return [];

		const maxIterations = 100;
		const convergenceThreshold = 0.0001;
		// BUG-5 FIX: Apply adaptive learning rate — same fix as max-Sharpe optimizer.
		// Fixed learningRate=0.01 diverges for correlated assets, producing sub-optimal min-variance portfolios.
		let learningRate = 0.01;
		let noImprovementCount = 0;
		const delta = 0.001;

		let weights = new Array(n).fill(1 / n);
		let prevVar = aiAnalyticsEngine.computePortfolioVariance(
			weights,
			covMatrix,
		);

		for (let iter = 0; iter < maxIterations; iter++) {
			const marginalVars: number[] = [];

			for (let i = 0; i < n; i++) {
				const wPlus = [...weights];
				wPlus[i] += delta;
				const sumPlus = wPlus.reduce((a, b) => a + b, 0);
				const normalizedPlus = wPlus.map((w) => w / sumPlus);

				const varPlus = aiAnalyticsEngine.computePortfolioVariance(
					normalizedPlus,
					covMatrix,
				);
				marginalVars.push((varPlus - prevVar) / delta);
			}

			const avgMarginal = marginalVars.reduce((a, b) => a + b, 0) / n;

			for (let i = 0; i < n; i++) {
				weights[i] -= learningRate * (marginalVars[i] - avgMarginal);
			}

			weights = weights.map((w) => Math.max(w, 0.001));
			const sum = weights.reduce((a, b) => a + b, 0);
			weights = weights.map((w) => w / sum);

			weights = this.applyConstraints(weights, candidates, config);

			const currentVar = aiAnalyticsEngine.computePortfolioVariance(
				weights,
				covMatrix,
			);
			if (Math.abs(currentVar - prevVar) < convergenceThreshold) {
				break;
			}
			// BUG-5 FIX: Adaptive LR backtrack on variance regression, grow slowly on improvement
			if (currentVar > prevVar) {
				learningRate = Math.max(learningRate * 0.5, 0.0002);
				noImprovementCount++;
			} else {
				learningRate = Math.min(learningRate * 1.05, 0.05);
				noImprovementCount = 0;
			}
			if (noImprovementCount >= 10) break;
			prevVar = currentVar;
		}

		const riskFreeRate = config.riskFreeRate ?? 0.065;
		const portVar = aiAnalyticsEngine.computePortfolioVariance(
			weights,
			covMatrix,
		);
		const portVol = Math.sqrt(Math.max(portVar, 0));

		return candidates.map((c, i) => {
			let riskContribution = 0;
			if (portVol > 0 && covMatrix[i]) {
				let marginalRisk = 0;
				for (let j = 0; j < n; j++) {
					marginalRisk += weights[j] * (covMatrix[i]?.[j] ?? 0);
				}
				riskContribution = (weights[i] * marginalRisk) / (portVol * portVol);
			}

			const marginalSharpe =
				portVol > 0 ? (c.expectedReturn - riskFreeRate) / portVol : 0;

			return {
				pickId: c.pickId,
				assetName: c.assetName,
				assetClass: c.assetClass,
				weight: Math.round(weights[i] * 10000) / 10000,
				expectedReturn: c.expectedReturn,
				riskContribution: Math.round(riskContribution * 10000) / 10000,
				marginalSharpe: Math.round(marginalSharpe * 10000) / 10000,
			};
		});
	}

	computeEqualWeights(candidates: AssetCandidate[]): OptimizedWeight[] {
		const n = candidates.length;
		if (n === 0) return [];
		const weight = Math.round((1 / n) * 10000) / 10000;

		return candidates.map((c) => ({
			pickId: c.pickId,
			assetName: c.assetName,
			assetClass: c.assetClass,
			weight,
			expectedReturn: c.expectedReturn,
			riskContribution: weight,
			marginalSharpe: 0,
		}));
	}

	computePortfolioMetrics(
		weights: OptimizedWeight[],
		candidates: AssetCandidate[],
		covMatrix: number[][],
		riskFreeRate: number,
	): PortfolioMetrics {
		const n = candidates.length;
		if (n === 0) {
			return {
				expectedReturn: 0,
				expectedVolatility: 0,
				sharpeRatio: 0,
				sortinoRatio: 0,
				diversificationRatio: 1,
				maxConcentration: 0,
				assetClassBreakdown: {},
				correlationAvg: 0,
			};
		}

		const w = weights.map((wt) => wt.weight);

		const expectedReturn = w.reduce(
			(sum, wi, i) => sum + wi * candidates[i].expectedReturn,
			0,
		);

		const portVar = aiAnalyticsEngine.computePortfolioVariance(w, covMatrix);
		const expectedVolatility = Math.sqrt(Math.max(portVar, 0));

		const sharpeRatio =
			expectedVolatility > 0
				? (expectedReturn - riskFreeRate) / expectedVolatility
				: 0;

		// Compute true portfolio downside deviation from historical daily return series when available
		const minSeriesLen = candidates.reduce((minLen, c) => {
			const len = Array.isArray(c.returnSeries) ? c.returnSeries.length : 0;
			return Math.min(minLen, len);
		}, Number.POSITIVE_INFINITY);
		let sortinoRatio = sharpeRatio;
		if (Number.isFinite(minSeriesLen) && minSeriesLen >= 5) {
			const dailyRf = riskFreeRate / 252;
			let downSqSum = 0;
			for (let t = 0; t < minSeriesLen; t++) {
				let portDailyRet = 0;
				for (let i = 0; i < n; i++) {
					portDailyRet += w[i] * (candidates[i].returnSeries?.[t] ?? 0);
				}
				const downDiff = Math.min(0, portDailyRet - dailyRf);
				downSqSum += downDiff * downDiff;
			}
			const annualizedDownsideVol = Math.sqrt((downSqSum / minSeriesLen) * 252);
			sortinoRatio =
				annualizedDownsideVol > 1e-6
					? (expectedReturn - riskFreeRate) / annualizedDownsideVol
					: sharpeRatio;
		} else {
			const downside = candidates.map((c, i) => {
				const dr = c.expectedReturn < 0 ? c.expectedReturn : 0;
				return w[i] * dr;
			});
			const downsideVar = downside.reduce((s, d) => s + d * d, 0);
			const downsideVol = Math.sqrt(downsideVar);
			sortinoRatio =
				downsideVol > 0
					? (expectedReturn - riskFreeRate) / downsideVol
					: sharpeRatio;
		}

		const volatilities = candidates.map((c) => c.volatility);
		const diversificationRatio = this.computeDiversificationRatio(
			w,
			volatilities,
			expectedVolatility,
		);

		const maxConcentration = Math.max(...w);

		const assetClassBreakdown: Record<string, number> = {};
		for (let i = 0; i < n; i++) {
			const cls = candidates[i].assetClass;
			assetClassBreakdown[cls] = (assetClassBreakdown[cls] || 0) + w[i];
		}

		let correlationSum = 0;
		let correlationCount = 0;
		for (let i = 0; i < n; i++) {
			for (let j = i + 1; j < n; j++) {
				const vi = Math.sqrt(Math.max(covMatrix[i]?.[i] ?? 0, 0));
				const vj = Math.sqrt(Math.max(covMatrix[j]?.[j] ?? 0, 0));
				if (vi > 0 && vj > 0) {
					const corr = (covMatrix[i]?.[j] ?? 0) / (vi * vj);
					correlationSum += Math.max(-1, Math.min(1, corr));
					correlationCount++;
				}
			}
		}
		const correlationAvg =
			correlationCount > 0 ? correlationSum / correlationCount : 0;

		return {
			expectedReturn: Math.round(expectedReturn * 10000) / 10000,
			expectedVolatility: Math.round(expectedVolatility * 10000) / 10000,
			sharpeRatio: Math.round(sharpeRatio * 10000) / 10000,
			sortinoRatio: Math.round(sortinoRatio * 10000) / 10000,
			diversificationRatio: Math.round(diversificationRatio * 10000) / 10000,
			maxConcentration: Math.round(maxConcentration * 10000) / 10000,
			assetClassBreakdown,
			correlationAvg: Math.round(correlationAvg * 10000) / 10000,
		};
	}

	computeDiversificationRatio(
		weights: number[],
		volatilities: number[],
		portfolioVol: number,
	): number {
		if (portfolioVol <= 0) return 1;
		const weightedAvgVol = weights.reduce(
			(sum, w, i) => sum + w * (volatilities[i] || 0),
			0,
		);
		return weightedAvgVol / portfolioVol;
	}

	async getDiversificationScore(pickIds?: number[]): Promise<{
		score: number;
		breakdown: Record<string, number>;
		recommendations: string[];
	}> {
		let picks;
		if (pickIds && pickIds.length > 0) {
			picks = await db
				.select()
				.from(dailyPicks)
				.where(inArray(dailyPicks.id, pickIds));
		} else {
			picks = await db
				.select()
				.from(dailyPicks)
				.where(eq(dailyPicks.status, "live"));
		}

		if (picks.length === 0) {
			return {
				score: 0,
				breakdown: {},
				recommendations: ["No active picks found. Generate daily picks first."],
			};
		}

		const assetClassCounts: Record<string, number> = {};
		for (const pick of picks) {
			const cls = pick.category || "unknown";
			assetClassCounts[cls] = (assetClassCounts[cls] || 0) + 1;
		}

		const totalPicks = picks.length;
		const breakdown: Record<string, number> = {};
		for (const [cls, count] of Object.entries(assetClassCounts)) {
			breakdown[cls] = Math.round((count / totalPicks) * 100);
		}

		const numClasses = Object.keys(assetClassCounts).length;
		const maxPossibleClasses = 9;
		const classScore = Math.min((numClasses / maxPossibleClasses) * 100, 100);

		const concentrations = Object.values(assetClassCounts).map(
			(c) => c / totalPicks,
		);
		const herfindahl = concentrations.reduce((s, c) => s + c * c, 0);
		const concentrationScore = (1 - herfindahl) * 100;

		const countScore = Math.min((totalPicks / 10) * 100, 100);

		const score = Math.round(
			classScore * 0.4 + concentrationScore * 0.4 + countScore * 0.2,
		);

		const recommendations: string[] = [];
		if (numClasses < 4) {
			recommendations.push(
				"Consider adding more asset classes for better diversification.",
			);
		}
		if (herfindahl > 0.3) {
			recommendations.push(
				"Portfolio is concentrated in few asset classes. Spread allocation more evenly.",
			);
		}
		if (totalPicks < 5) {
			recommendations.push(
				"Increase the number of positions for better risk distribution.",
			);
		}

		const missingClasses = [
			"listed_stocks",
			"mutual_funds",
			"bonds",
			"global_stocks",
			"etfs",
		].filter((cls) => !assetClassCounts[cls]);
		if (missingClasses.length > 0) {
			recommendations.push(
				`Consider adding picks from: ${missingClasses.join(", ")}`,
			);
		}

		if (recommendations.length === 0) {
			recommendations.push(
				"Portfolio is well-diversified across asset classes.",
			);
		}

		return { score: Math.min(score, 100), breakdown, recommendations };
	}

	private async fetchReturnSeries(
		assetId: string,
		assetClass: string,
		days: number = 90,
	): Promise<number[]> {
		try {
			const cutoffDate = new Date();
			cutoffDate.setDate(cutoffDate.getDate() - days);
			const cutoff = cutoffDate.toISOString().split("T")[0];

			const priceData = await db
				.select({
					close: aiPriceHistory.close,
					priceDate: aiPriceHistory.priceDate,
				})
				.from(aiPriceHistory)
				.where(
					and(
						eq(aiPriceHistory.assetId, assetId),
						gte(aiPriceHistory.priceDate, cutoff),
					),
				)
				.orderBy(aiPriceHistory.priceDate);

			if (priceData.length >= 5) {
				const prices = priceData.map((p) => Number.parseFloat(p.close));
				return aiAnalyticsEngine.pricesToReturns(prices);
			}

			return this.generateSyntheticReturns(days, assetId);
		} catch (err) {
			// Fix #14: structured GCR-compliant log
			logger.warn("[AIPortfolioOptimizer] Error fetching return series for asset", {
				event:    "RETURN_SERIES_FETCH_FAILED",
				user_id:  "system",
				asset_id: assetId,
				error:    err instanceof Error ? err.message : String(err),
				status:   "warn",
			});
			return this.generateSyntheticReturns(days);
		}
	}

	private generateSyntheticReturns(days: number, assetId?: string): number[] {
		// BUG-1 FIX: Replace Math.random() (non-deterministic) with a seeded LCG
		// (Linear Congruential Generator) keyed by assetId.
		// GCR Rule: "Same input → same output ALWAYS (no hidden randomness)."
		// The previous implementation produced a different covariance matrix every call,
		// causing weight allocations to fluctuate with no signal for assets without DB history.
		//
		// Seed derivation: sum char codes of assetId (or 42 fallback) → always reproducible.
		let seed = 0;
		const idStr = assetId ?? "default";
		for (let i = 0; i < idStr.length; i++) seed += idStr.charCodeAt(i);
		seed = seed || 42;

		// Lehmer LCG (park-miller variant): period 2^31 - 1
		const lcgNext = (): number => {
			seed = (seed * 48271) % 2147483647;
			return seed / 2147483647; // normalize to (0, 1)
		};

		const dailyMean = 0.0004;
		const dailyStd = 0.015;
		const returns: number[] = [];
		for (let i = 0; i < days - 1; i++) {
			// Box-Muller transform using deterministic LCG
			const u1 = Math.max(1e-10, lcgNext()); // guard against log(0)
			const u2 = lcgNext();
			const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
			returns.push(dailyMean + dailyStd * z);
		}
		return returns;
	}

	private applyConstraints(
		weights: number[],
		candidates: AssetCandidate[],
		config: OptimizationConfig,
	): number[] {
		const maxWeight = config.maxWeightPerAsset ?? 0.25;
		const minWeight = config.minWeightPerAsset ?? 0.02;
		const maxPerAssetClass = config.maxPerAssetClass ?? 0.4;
		const n = weights.length;

		let result = [...weights];

		for (let i = 0; i < n; i++) {
			if (result[i] > maxWeight) {
				result[i] = maxWeight;
			}
			if (result[i] < minWeight) {
				result[i] = minWeight;
			}
		}

		const classWeights: Record<string, { total: number; indices: number[] }> =
			{};
		for (let i = 0; i < n; i++) {
			const cls = candidates[i].assetClass;
			if (!classWeights[cls]) {
				classWeights[cls] = { total: 0, indices: [] };
			}
			classWeights[cls].total += result[i];
			classWeights[cls].indices.push(i);
		}

		for (const [cls, data] of Object.entries(classWeights)) {
			if (data.total > maxPerAssetClass) {
				const scaleFactor = maxPerAssetClass / data.total;
				for (const idx of data.indices) {
					result[idx] *= scaleFactor;
				}
			}
		}

		const sum = result.reduce((a, b) => a + b, 0);
		if (sum > 0) {
			result = result.map((w) => w / sum);
		}

		return result;
	}

	private portfolioSharpe(
		weights: number[],
		candidates: AssetCandidate[],
		covMatrix: number[][],
		riskFreeRate: number,
	): number {
		const portReturn = weights.reduce(
			(sum, w, i) => sum + w * candidates[i].expectedReturn,
			0,
		);
		const portVar = aiAnalyticsEngine.computePortfolioVariance(
			weights,
			covMatrix,
		);
		const portVol = Math.sqrt(Math.max(portVar, 0));
		if (portVol === 0) return 0;
		return (portReturn - riskFreeRate) / portVol;
	}

	private stdDev(arr: number[]): number {
		if (arr.length < 2) return 0;
		const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
		const variance =
			arr.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) /
			(arr.length - 1);
		return Math.sqrt(variance);
	}

	/**
	 * Allows recording optimization metrics into rolling history for self-learning analysis.
	 */
	recordOptimizationMetrics(entry: {
		sharpeRatio: number;
		volatility: number;
		diversificationRatio: number;
		selfHealed: boolean;
		riskScore: number;
		positionsCount: number;
	}): void {
		this.optimizationHistory.push({
			timestamp: new Date().toISOString(),
			...entry,
		});
		if (this.optimizationHistory.length > 100) {
			this.optimizationHistory.shift();
		}
	}

	/**
	 * Returns rolling quantitative learning and self-healing telemetry metrics.
	 */
	getLearningMetrics(): {
		totalOptimizations: number;
		avgSharpe: number;
		avgDiversification: number;
		selfHealCount: number;
		riskBreachAvoidanceRate: number;
		currentCalibratedMaxWeight: number;
		currentCalibratedRidge: number;
		currentReturnHaircut: number;
		currentShrinkageAlpha: number;
		historySize: number;
	} {
		const count = this.optimizationHistory.length;
		if (count === 0) {
			return {
				totalOptimizations: 0,
				avgSharpe: 0,
				avgDiversification: 1,
				selfHealCount: 0,
				riskBreachAvoidanceRate: 100,
				currentCalibratedMaxWeight: this.calibratedMaxSingleWeight,
				currentCalibratedRidge: this.calibratedCovRidge,
				currentReturnHaircut: this.calibratedReturnHaircut,
				currentShrinkageAlpha: this.calibratedShrinkageAlpha,
				historySize: 0,
			};
		}

		const totalSharpe = this.optimizationHistory.reduce(
			(s, h) => s + (Number.isFinite(h.sharpeRatio) ? h.sharpeRatio : 0),
			0,
		);
		const totalDiv = this.optimizationHistory.reduce(
			(s, h) => s + (Number.isFinite(h.diversificationRatio) ? h.diversificationRatio : 1),
			0,
		);
		const selfHealCount = this.optimizationHistory.filter((h) => h.selfHealed).length;
		const safeCount = this.optimizationHistory.filter((h) => h.riskScore <= 50).length;

		return {
			totalOptimizations: count,
			avgSharpe: Math.round((totalSharpe / count) * 100) / 100,
			avgDiversification: Math.round((totalDiv / count) * 100) / 100,
			selfHealCount,
			riskBreachAvoidanceRate: Math.round((safeCount / count) * 100),
			currentCalibratedMaxWeight: this.calibratedMaxSingleWeight,
			currentCalibratedRidge: this.calibratedCovRidge,
			currentReturnHaircut: this.calibratedReturnHaircut,
			currentShrinkageAlpha: this.calibratedShrinkageAlpha,
			historySize: count,
		};
	}

	/**
	 * Purpose: Calibrate expected-return haircut multiplier from realized POTD pick outcomes and persist state.
	 * Inputs: report ({ totalClosedPicks, overallHitRate, overallAvgReturn }).
	 * Outputs: PortfolioReturnHaircutResult.
	 * Edge cases: Holds current haircut when totalClosedPicks < 15.
	 */
	calibrateFromPickOutcomes(report: {
		totalClosedPicks: number;
		overallHitRate: number;
		overallAvgReturn: number;
		byCategory?: ReadonlyArray<{
			category: string;
			totalClosed: number;
			hitRate: number;
			avgReturn: number;
		}>;
	}): PortfolioReturnHaircutResult {
		const res = calibratePortfolioReturnHaircut(report, this.calibratedReturnHaircut);
		let shouldPersist = false;
		if (res.calibrated) {
			this.calibratedReturnHaircut = res.returnHaircut;
			shouldPersist = true;
		}
		if (Array.isArray(report.byCategory) && report.byCategory.length > 0) {
			this.calibratedCategoryHaircuts = calibrateCategoryReturnHaircuts(
				report.byCategory,
				this.calibratedCategoryHaircuts,
			);
			shouldPersist = true;
		}
		if (shouldPersist) {
			void this.persistLearningState();
		}
		return res;
	}

	/**
	 * Self-healing and dynamic risk parameter calibration invoked periodically
	 * by EngineLearningOrchestrator or on-demand after regime shifts.
	 */
	selfCalibrateRiskParameters(): {
		calibrated: boolean;
		action: string;
		reason: string;
	} {
		const metrics = this.getLearningMetrics();
		if (metrics.totalOptimizations < 3) {
			return {
				calibrated: false,
				action: "held",
				reason: `Insufficient sample size (${metrics.totalOptimizations}/3 optimizations)`,
			};
		}

		const sharedRegime = telemetryBus.getLatestRegime();
		let action = "held";
		let reason = "MVO parameters aligned with rolling risk-return profile";
		let calibrated = false;

		// Tighten risk in turbulent regimes (matches both AI Regime Engine "high_vol" and legacy "volatile") or if risk breach avoidance dropped
		const normRegime = String(sharedRegime || "").toLowerCase();
		const isTurbulentRegime =
			normRegime === "high_vol" ||
			normRegime === "volatile" ||
			normRegime === "bear" ||
			normRegime === "bearish" ||
			normRegime === "crisis" ||
			normRegime === "black_swan";
		if (isTurbulentRegime || metrics.riskBreachAvoidanceRate < 70) {
			if (this.calibratedMaxSingleWeight > 0.18) {
				this.calibratedMaxSingleWeight = 0.18;
				this.calibratedCovRidge = 5e-4; // Amplify ridge to safeguard matrix stability
				this.calibratedShrinkageAlpha = 0.25; // Stronger diagonal shrinkage in turbulent correlations
				calibrated = true;
				action = "TIGHTENED_MAX_WEIGHT_AND_RIDGE";
				reason = `Regime=${sharedRegime}, avoidanceRate=${metrics.riskBreachAvoidanceRate}%. Clamped max asset weight to 18%, amplified ridge & covariance shrinkage (0.25).`;
			}
		} else if (metrics.avgSharpe >= 1.2 && metrics.riskBreachAvoidanceRate >= 90) {
			if (this.calibratedMaxSingleWeight < 0.25) {
				this.calibratedMaxSingleWeight = 0.25;
				this.calibratedCovRidge = 1e-4;
				this.calibratedShrinkageAlpha = 0.1;
				calibrated = true;
				action = "RESTORED_STANDARD_WEIGHT_CAP";
				reason = `Strong rolling Sharpe (${metrics.avgSharpe}) and 0-drift compliance (${metrics.riskBreachAvoidanceRate}%). Restored 25% single-asset cap and 0.10 shrinkage.`;
			}
		}

		if (calibrated) {
			void this.persistLearningState();
		}

		return { calibrated, action, reason };
	}

	getCalibratedParameters(): {
		maxWeight: number;
		covRidge: number;
		returnHaircut: number;
		categoryHaircuts: Record<string, number>;
		shrinkageAlpha: number;
	} {
		return {
			maxWeight: this.calibratedMaxSingleWeight,
			covRidge: this.calibratedCovRidge,
			returnHaircut: this.calibratedReturnHaircut,
			categoryHaircuts: { ...this.calibratedCategoryHaircuts },
			shrinkageAlpha: this.calibratedShrinkageAlpha,
		};
	}
}

export const aiPortfolioOptimizer = new AIPortfolioOptimizer();
