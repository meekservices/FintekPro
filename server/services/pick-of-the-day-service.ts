import { logger } from "../logger";
import { db } from "../db";
import {
	dailyPicks,
	listedStocks,
	mutualFunds,
	bondCatalog,
	unlistedCompanies,
	companyRatios,
	companyFinancials,
	globalInstruments,
	instrumentMaster,
	sgbPrimaryIssues,
	stockFinancialMetrics,
	reits,
	invits,
	pickWatchlist,
	userNotifications,
	goldenPrices,
} from "@shared/schema";
import { eq, and, desc, gte, sql, ilike, or, asc, inArray } from "drizzle-orm";
import { unifiedAIRecommendationEngine } from "./unified-ai-recommendation-engine";
import {
	isFundInvestable,
	isETFInvestable,
	logFilteredInstrument,
} from "./regulatory-investability-service";
import {
	getEnrichedStockSnapshot,
	getEnrichedStockSnapshots,
} from "./screener/enriched-stock-data";
import type { EnrichedStockSnapshot } from "./screener/enriched-stock-data";
import { marketRegimeDetector } from "./risk";
import { aiGovernanceEngine } from "./ai-governance";
import { marketHolidayService } from "./market-holiday-service";
import { enrichPickWithRegulatoryMetadata } from "./picks/potd-regulatory-enrichment";
import { FaspAIv2Service } from "./fasp-ai-v2-service";
import { pickOutcomeAnalyzer } from "./pick-outcome-analyzer";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { scorerCalibrationService } from "./scorer-calibration-service";
import {
	isClosingAuctionWindow,
	CAS_WINDOW_DISCLAIMER,
} from "./market-session-service";
import { faspGroundingService } from "./fasp-grounding-service";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { FaspAiGuardrailService, faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import {
	isPickExpiredAt,
	isWithinHorizonPlusOneMonth,
} from "@shared/pick-signals";


// --- Strategy Imports ---
import { IPickStrategy } from "./picks/types";
import { StockStrategy } from "./picks/stock-strategy";
import { MutualFundStrategy } from "./picks/mutual-fund-strategy";
import { UnlistedStrategy } from "./picks/unlisted-strategy";
import { PreIpoStrategy } from "./picks/pre-ipo-strategy";
import { BondStrategy } from "./picks/bond-strategy";
import { DerivativeStrategy } from "./picks/derivative-strategy";
import { GlobalStockStrategy } from "./picks/global-stock-strategy";
import { ETFStrategy } from "./picks/etf-strategy";
import { SGBStrategy } from "./picks/sgb-strategy";
import { REITInvITStrategy } from "./picks/reit-invit-strategy";
import { FixedDepositStrategy } from "./picks/fixed-deposit-strategy";
import { CommodityStrategy } from "./picks/commodity-strategy";
import { CurrencyIrdStrategy } from "./picks/currency-ird-strategy";

export type PickCategory =
	| "listed_stocks"
	| "mutual_funds"
	| "bonds"
	| "unlisted"
	| "pre_ipo"
	| "global_stocks"
	| "etfs"
	| "reits_invits"
	| "fixed_deposits"
	| "sgb"
	| "derivatives"
	| "commodities"
	| "currency_derivatives";


export type PickStatus = "live" | "target_hit" | "stoploss_hit" | "expired";

/**
 * Returns true if the pick has passed its expiry window.
 * Intraday and F&O derivative calls expire at 15:30:00 IST (3:30 PM market close) on their expiry date.
 * Positional calls expire at 23:59:59 IST on their expiry date.
 */
export function isPickExpired(
	expiryDateStr?: string | null,
	timeHorizon?: string | null,
	category?: string | null,
): boolean {
	return isPickExpiredAt(expiryDateStr, timeHorizon, category);
}

const LIVE_PICKS_CACHE_KEY = "picks:live:v2";

export const SCORER_VERSION = "3.1.0";
export const SCORER_MIN_THRESHOLD = 45; // Minimum institutional grade (was 15; prevents low-score/weak picks)
/** FASP-AI protocol version applied to all pick advisory outputs */
const FASP_AI_VERSION = "FASP-AI-v3.0" as const;

// ── Fix E: Structured rationale cache ─────────────────────────────────────────
// Stores AI-generated structured advisory notes keyed by rationale text.
// Populated by extractRationaleText() when Gemini returns the new JSON schema.
const _structuredRationaleCache = new Map<string, {
	buyThesis: string;
	keyRisks: string[];
	catalysts: string[];
	timeHorizonRationale: string;
}>();

// ── Fix M: Generation telemetry log ───────────────────────────────────────────
// Rolling in-memory store of the last 7 generation run summaries.
// Exposed via GET /api/agent/picks/generation-log/:date.
interface GenerationLogEntry {
	date: string;
	startedAt: string;
	completedAt: string;
	regime: "NORMAL" | "BLACK_SWAN";
	picksGenerated: number;
	sectorGateBlocked: number;
	categoriesAttempted: string[];
	categoryResults: Record<string, { status: "success" | "skipped" | "error"; instrument?: string; sector?: string }>;
	geminiCircuitOpen: boolean;
}
const _generationLog: GenerationLogEntry[] = [];

/**
 * Returns today's date string in IST (YYYY-MM-DD).
 * Cloud Run containers run in UTC — using toISOString() would return the
 * wrong date between midnight IST and 5:30 AM UTC.
 * This helper uses pure UTC arithmetic: IST = UTC + 5h30m.
 */
function todayIST(): string {
	const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
	const nowIst = new Date(Date.now() + IST_OFFSET_MS);
	return nowIst.toISOString().split("T")[0];
}

export interface ScoreBreakdown {
	listingStageScore: number;
	pricingScore: number;
	sectorScore: number;
	governanceScore: number;
	riskAdjustment: number;
	fundamentalsScore: number;
	totalScore: number;
	scoringVersion: string;
	threshold: number;
	rankPosition?: number;
	totalCandidatesEvaluated?: number;
	eligibleCandidates?: number;
	riskBand?: "Moderate" | "Growth" | "HighConviction";
}

export interface RationaleParams {
	name: string;
	category: PickCategory | string;
	currentPrice: number;
	targetPrice: number;
	stoplossPrice?: number;
	symbol?: string;
	strategy?: string;
	outlook?: string;
	metrics?: Record<string, any>;
}

export interface PickUpdateResult {
	updated: number;
	errors: number;
	details?: string[];
}

export interface DailyPickData {
	id?: number;
	category: PickCategory;
	instrumentId?: string;
	instrumentName: string;
	isin?: string;
	symbol?: string;
	market?: string;
	exchange?: string;
	recoDate: string;
	recoPrice: number;
	targetPrice: number;
	stoplossPrice: number;
	currentPrice?: number;
	status: PickStatus;
	expiryDate: string;
	returnPct?: number;
	daysHeld?: number;
	rationale: string;
	riskLevel: string;
	suitableFor: string[];
	keyMetrics?: {
		pe?: number;
		returns1y?: number;
		returns3y?: number;
		volatility?: number;
		sharpeRatio?: number;
		yield?: number;
		rating?: string;
		[key: string]: any;
	};
	timeHorizon?: string;
	confidenceScore?: number;
	sectorCategory?: string;
	updatedAt?: Date | string;
	statusUpdatedAt?: Date | string;
	scoringBreakdown?: ScoreBreakdown;
	riskScore?: number;
	engineVersion?: string;
	calculationTimestamp?: Date;
	scoringVersion?: string;
	entryPriceGolden?: string | number;
	macroRegimeId?: number;
}

export function calculateSuggestedAllocation(
	category: string,
	riskLevel: string,
	confidenceScore?: number,
	keyMetrics?: any,
): number {
	if (keyMetrics?.suggestedAllocation != null) {
		return Number.parseFloat(keyMetrics.suggestedAllocation);
	}

	const mcap = (keyMetrics?.marketCap || "").toLowerCase();
	const risk = (riskLevel || "medium").toLowerCase();
	const confidence = confidenceScore ?? 70;
	const isStockOrFund = [
		"listed_stocks",
		"global_stocks",
		"unlisted",
		"pre_ipo",
		"mutual_funds",
		"etfs",
	].includes(category);

	if (isStockOrFund) {
		if ((mcap.includes("large") || risk === "low") && confidence >= 80)
			return 10;
		if (mcap.includes("large") || risk === "low") return 8;
		if ((mcap.includes("mid") || risk === "medium") && confidence >= 80)
			return 8;
		if (mcap.includes("mid") || risk === "medium") return 6;
		if ((mcap.includes("small") || risk === "high") && confidence >= 80)
			return 5;
		return 3;
	}

	if (risk === "low") return 10;
	if (risk === "medium") return 5;
	return 2;
}

export class PickOfTheDayService {
	private strategies: Map<PickCategory, IPickStrategy>;
	private _isGenerating = false;
	private readonly DEFAULT_VALIDITY_DAYS = 30;

	// ── Redis client (shared circuit-breaker client) ───────────────────────────
	private _redis: any = null; // kept for backwards-compat reference only
	private async getRedis(): Promise<any> {
		const { getSharedRedis } = await import("../utils/redis-client");
		return getSharedRedis();
	}

	constructor() {
		this.strategies = new Map();
	}

	private initStrategies(): void {
		if (this.strategies.size > 0) return;
		this.strategies.set("listed_stocks", new StockStrategy());
		this.strategies.set("mutual_funds", new MutualFundStrategy());
		this.strategies.set("unlisted", new UnlistedStrategy());
		this.strategies.set("pre_ipo", new PreIpoStrategy());
		this.strategies.set("bonds", new BondStrategy());
		this.strategies.set("derivatives", new DerivativeStrategy());
		this.strategies.set("global_stocks", new GlobalStockStrategy());
		this.strategies.set("etfs", new ETFStrategy());
		this.strategies.set("sgb", new SGBStrategy());
		this.strategies.set("reits_invits", new REITInvITStrategy());
		this.strategies.set("fixed_deposits", new FixedDepositStrategy());
		this.strategies.set("commodities", new CommodityStrategy());
		this.strategies.set("currency_derivatives", new CurrencyIrdStrategy());
	}

	private getStrategy(category: PickCategory): IPickStrategy {
		this.initStrategies();
		const strategy = this.strategies.get(category);
		if (!strategy)
			throw new Error(`No strategy found for category: ${category}`);
		return strategy;
	}

	async generateDailyPicks(options?: { bypassHolidayGuard?: boolean; dateOverride?: string }): Promise<DailyPickData[]> {
		const today = options?.dateOverride ?? todayIST();

		// Enforce market holiday guard rail
		if (!options?.bypassHolidayGuard && !this.isNSESessionDay(today)) {
			const holiday = marketHolidayService.getHoliday(today, "NSE");
			logger.warn(
				`🛑 [PickOfTheDay] generateDailyPicks() blocked — ${today} is an NSE market holiday (${holiday?.name || "Market Closed"}) or weekend without scheduled trading session. Daily market picks cannot be generated on non-trading days.`,
				{
					event: "PICK_GENERATION_BLOCKED_HOLIDAY",
					date: today,
					holiday: holiday?.name,
					status: "blocked",
				},
			);
			return [];
		}

		// ── BUG-4 FIX: Distributed generation lock via Redis SETNX ─────────────
		// The previous in-process `_isGenerating` flag only prevents duplicate runs
		// within a single Cloud Run instance. At 9:20 AM, Cloud Run scales to N
		// replicas — each would independently call generateDailyPicks(), burning
		// N× LLM quota. onConflictDoNothing() in savePick() silently absorbed the
		// duplicates but the waste was real.
		//
		// Fix: attempt a Redis SETNX with a 10-minute TTL. Only the first instance
		// to acquire the lock proceeds. All others return [] immediately.
		// If Redis is unavailable, fall back to the in-process flag (safe degraded mode).
		const lockKey = `picks:generating:${today}`;
		let redisLockAcquired = false;

		try {
			const redis = await this.getRedis();
			if (redis) {
				// NX = set only if Not eXists; EX = TTL in seconds (10 min)
				const acquired = await redis.set(lockKey, "1", { NX: true, EX: 600 });
				if (!acquired) {
					logger.info(
						`[PickOfTheDay] generateDailyPicks() — Redis lock already held by another instance for ${today}. Skipping duplicate.`,
						{ event: "PICK_GENERATION_LOCK_SKIP", date: today, latency_ms: 0, status: "skipped" },
					);
					return [];
				}
				redisLockAcquired = true;
			} else {
				// Redis unavailable — fall back to in-process guard
				if (this._isGenerating) {
					logger.warn("[PickOfTheDay] generateDailyPicks() called while already running (in-process lock) — skipping duplicate.");
					return [];
				}
			}
		} catch {
			// Redis error — fall back to in-process guard
			if (this._isGenerating) {
				logger.warn("[PickOfTheDay] generateDailyPicks() called while already running (in-process lock, Redis error) — skipping duplicate.");
				return [];
			}
		}

		this._isGenerating = true;
		try {
			return await this._doGenerateDailyPicks(today);
		} finally {
			this._isGenerating = false;
			// Release Redis lock on completion so force-generate can re-run same day
			if (redisLockAcquired) {
				try {
					const redis = await this.getRedis();
					if (redis) await redis.del(lockKey);
				} catch { /* non-fatal — TTL will expire it */ }
			}
		}
	}

	/** Internal: the actual generation logic. Always call via generateDailyPicks(). */
	private async _doGenerateDailyPicks(targetDate?: string): Promise<DailyPickData[]> {
		const today = targetDate ?? todayIST();
		// BUG-1 FIX: capture wall-clock start for accurate generation latency.
		// Previously latencyMs was computed as (Date.now() - midnight IST) which
		// always produced ~33,000,000 ms at 9:20 AM, corrupting telemetry.
		const genStart = Date.now();
		logger.info(
			`[PickOfTheDay] Starting daily pick generation (v${SCORER_VERSION}) for ${today}...`,
		);
		const generated: DailyPickData[] = [];

		// 0. FAIL Global AI Kill-Switch (SEBI AI/ML compliance): halt batch advisory generation
		// immediately when compliance has engaged the emergency switch. Lazy import avoids pulling
		// aiService / DB pools into module load. Only an explicit KILL_SWITCH_ENGAGED state blocks
		// (a DB-unavailable fallback is not treated as a compliance-initiated halt here).
		try {
			const { failOrchestrator } = await import("./fail-orchestrator");
			const failState = await failOrchestrator.getSystemState();
			if (failState?.isGloballyDisabled && failState.statusOverride === "KILL_SWITCH_ENGAGED") {
				logger.error(
					JSON.stringify({
						event: "POTD_BLOCKED_BY_GLOBAL_AI_KILL_SWITCH",
						user_id: "system",
						latency_ms: Date.now() - genStart,
						status: "blocked",
						reason: failState.lastTriggerReason ?? null,
					}),
				);
				return generated;
			}
		} catch {
			/* non-fatal: kill-switch state unreadable — downstream per-pick gates still apply */
		}

		// 1. Systemic Resilience Check: Detect Black Swan Regime
		const isBlackSwan = marketRegimeDetector.detectBlackSwanEvent();

		// SOP §3.2 & RISK_POLICY §3.2 Emergency Circuit Breakers:
		// 1. 10σ Black Swan Event OR
		// 2. India VIX > 35 (extreme systemic volatility)
		let isVixBreached = false;
		let liveVixValue = 0;
		try {
			const { inProcessMarketSnapshotStore } = await import("./market-brief-engine");
			const briefSnap = await inProcessMarketSnapshotStore.getSnapshot("india", false);
			liveVixValue = briefSnap?.multiExchange?.volatilityPulse?.indiaVix ?? 0;
			if (liveVixValue > 35) {
				isVixBreached = true;
				logger.warn(
					`🛑 [PickOfTheDay] SOP §3.2 Circuit Breaker Tripped: India VIX elevated at ${liveVixValue.toFixed(1)} (>35 threshold). Halting momentum-driven buying; switching to Risk-Off defensive regime.`,
					{ event: "VIX_CIRCUIT_BREAKER_TRIPPED", indiaVix: liveVixValue },
				);
			}
		} catch {
			/* non-fatal fallback */
		}

		// ── Engine Telemetry Bus + Central Macro Context Bus (CMCB v1.0) ──
		// Unifies AIRegimeDetectionEngine telemetry with CMCB top-down macro tripwires.
		const sharedRegime = telemetryBus.getLatestRegime();
		const centralMacro = await Promise.race([
			centralMacroContextBus.getLiveContext(false),
			new Promise<ReturnType<typeof centralMacroContextBus.getSynchronousSnapshot>>((resolve) =>
				setTimeout(() => resolve(centralMacroContextBus.getSynchronousSnapshot()), 3000),
			),
		]);
		const hasCriticalNegativeTripwire = centralMacro.tripwires.some(
			(t) => t.status === "BREACH_CRITICAL" && t.impactOnIndia === "HEADWIND",
		);
		const regimeForContext = (isBlackSwan || isVixBreached || hasCriticalNegativeTripwire)
			? "BLACK_SWAN"
			: centralMacro.macroRegime === "GLOBAL_RISK_OFF" || centralMacro.macroRegime === "LIQUIDITY_CONTRACTION"
				? "bear"
				: (sharedRegime !== "unknown" ? sharedRegime : "NORMAL");

		// ── Alpha Self-Calibration: fetch calibrated min threshold ──
		const calibratedMinThreshold = await scorerCalibrationService.getMinThreshold();
		logger.info(`[PickOfTheDay] Calibrated SCORER_MIN_THRESHOLD: ${calibratedMinThreshold} (default: ${SCORER_MIN_THRESHOLD})`);

		// BUG-2 FIX: track category-level errors so telemetry errorCount is truthful.
		let categoryErrors = 0;
		// PM-1 FIX: track per-generation sector gate blocks for the generation log.
		let sectorGateBlocked = 0;
		const categoryResults: GenerationLogEntry["categoryResults"] = {};

		// ── Tier-0 Upgrade: Macro Regime Classification & Tactical Category Weighting ──
		let macroRegimeData: any = null;
		try {
			const { macroRegimeClassifier } = await import("./picks/macro-regime-classifier");
			macroRegimeData = await macroRegimeClassifier.classifyFromLiveSsot({
				indiaVix: liveVixValue > 0 ? liveVixValue : undefined,
			});
			logger.info(
				`🌐 [PickOfTheDay] Tier-0 Macro Regime Detected: ${macroRegimeData.regime} (Confidence: ${macroRegimeData.confidenceScore}%, Provenance: ${macroRegimeData.provenance_tier}) — ${macroRegimeData.rationale}`,
			);
		} catch (regimeErr) {
			logger.warn(`[PickOfTheDay] Macro regime classification fallback (non-fatal): ${regimeErr}`);
		}

		// Ordered by priority. pre_ipo runs after unlisted so both get fresh picks.
		let categories: PickCategory[] = [
			"listed_stocks",
			"mutual_funds",
			"bonds",
			"unlisted",
			"pre_ipo",
			"global_stocks",
			"etfs",
			"reits_invits",
			"sgb",
			"fixed_deposits",
			"derivatives",
			"commodities",
			"currency_derivatives",
		];

		if (macroRegimeData?.categoryWeightMultipliers) {
			const multipliers = macroRegimeData.categoryWeightMultipliers;
			// Sort categories dynamically so macro-overweighted asset classes are evaluated first
			categories.sort((a, b) => (multipliers[b] ?? 1.0) - (multipliers[a] ?? 1.0));
		}

		if (isBlackSwan || isVixBreached) {
			logger.warn(
				`🛑 [PickOfTheDay] Extreme volatility guardrail active (Black Swan: ${isBlackSwan}, VIX Breached: ${isVixBreached} [${liveVixValue.toFixed(1)}]). Pivoting to Defensive Advisory mode.`,
			);
			// Restriction: Only safe-haven/defensive assets allowed during systemic instability
			categories = ["sgb", "bonds", "fixed_deposits", "mutual_funds"];
		}

		for (const category of categories) {
			try {
				const strategy = this.getStrategy(category);
				const recentIds = await this.getRecentlyPickedIds(category);

				// PM-1 FIX: per-strategy stopwatch so slow strategies are visible in logs.
				const stratStart = Date.now();
				const result = await strategy.generate({
					today,
					regime: regimeForContext,
					recentIds,
					service: this,
					// Pass calibrated threshold so stock-strategy can gate properly
					minThreshold: calibratedMinThreshold,
				});
				const stratLatencyMs = Date.now() - stratStart;

				// StockStrategy now returns DailyPickData[] (one per sector).
				// All other strategies still return DailyPickData | null.
				const picks: DailyPickData[] = Array.isArray(result)
					? result
					: result
						? [result]
						: [];

				for (let pick of picks) {
					pick = enrichPickWithRegulatoryMetadata(pick);
					// ── FASP-AI v2.0: Compute multi-factor confidence ──────────────────────
					const rawScore = Math.max(pick.confidenceScore ?? 60, 60);
					const confidence = FaspAIv2Service.computeConfidence({
						responseLength: (pick.rationale ?? "").length,
						hasStructuredData: true,
						factorCount: 4 + (pick.sectorCategory ? 1 : 0) + (pick.timeHorizon ? 1 : 0),
						// userSegment always "retail" for FASP-AI governance scoring —
						// role-adaptive depth is handled by advisory-output-formatter at the API layer
						userSegment: "retail",
						marketVolatility: isBlackSwan ? "high" : (sharedRegime === "high_vol" ? "high" : "normal"),
					});

					const governanceOutput = {
						recommendation: pick.rationale,
						// Governance engine expects 0–1 scale (AAGE uses >=0.6 floor)
						confidence_score: rawScore / 100,
						factors_considered: [
							`category: ${pick.category}`,
							`riskLevel: ${pick.riskLevel}`,
							`recoPrice: ${pick.recoPrice}`,
							`targetPrice: ${pick.targetPrice}`,
							...(pick.sectorCategory ? [`sector: ${pick.sectorCategory}`] : []),
							...(pick.timeHorizon ? [`horizon: ${pick.timeHorizon}`] : []),
							...((pick.keyMetrics as any)?.broadSectorLabel
								? [`broadSector: ${(pick.keyMetrics as any).broadSectorLabel}`]
								: []),
						],
						// FASP-AI v2.0 metadata
						model_version: FASP_AI_VERSION,
						scorer_version: SCORER_VERSION,
						engine_version: "fasp-engine-v3.0",
						base_model: "groq/llama-3.3-70b-versatile",
						sebi_circular_ref: FaspAIv2Service.getSebiRef("stock_pick"),
						confidence_threshold: confidence.threshold,
						meets_threshold: confidence.meetsThreshold,
						human_review_required: confidence.humanReviewRequired,
						timestamp: new Date().toISOString(),
					};

					const aageCheck = await aiGovernanceEngine.validateAndResolve({
						user_id: "SYSTEM_ADVISORY",
						query: `Generate ${category} pick for ${today}`,
						ai_output: governanceOutput,
						user_profile: {
							risk_profile: (category === "derivatives" || category === "commodities"
								? "aggressive"
								: isBlackSwan
									? "conservative"
									: "moderate") as any,
							investment_horizon: category === "derivatives" ? "short" : "medium",
							kyc_status: "verified",
							user_segment: "retail",
						},
						trace_id: `POTD-${category}-${(pick.keyMetrics as any)?.broadSector ?? "all"}-${today}`,
					});

					if (aageCheck.decision === "BLOCK") {
						logger.warn(
							`⚠️ [PickOfTheDay] Governance Block for ${pick.instrumentName}: ${aageCheck.audit_id}`,
						);
						continue;
					}

					// If modified by AAGE (e.g. disclaimer or risk notes attached), update rationale
					if (
						aageCheck.decision === "MODIFY" &&
						aageCheck.final_output &&
						"recommendation" in aageCheck.final_output &&
						typeof aageCheck.final_output.recommendation === "string"
					) {
						pick.rationale = aageCheck.final_output.recommendation;
					}

					// ── FASP-AI v1.0 Regulatory Guardrail & Scrubbing Gate ─────────────
					// Scrubs prohibited deterministic language, attaches mandatory SEBI/FASP-AI
					// disclaimer, populates explainability metadata, and records telemetry log.
					const guardrailAudit = faspAiGuardrailService.auditOutbound(pick.rationale, {
						userId: "SYSTEM_ADVISORY",
						riskProfile: pick.riskLevel,
						investmentHorizon: pick.timeHorizon,
						factorsConsidered: [
							`category: ${pick.category}`,
							`riskLevel: ${pick.riskLevel}`,
							`recoPrice: ${pick.recoPrice}`,
							`targetPrice: ${pick.targetPrice}`,
							`stoplossPrice: ${pick.stoplossPrice}`,
							...(pick.sectorCategory ? [`sector: ${pick.sectorCategory}`] : []),
							...(pick.timeHorizon ? [`horizon: ${pick.timeHorizon}`] : []),
						],
						confidenceScore: pick.confidenceScore,
						modelVersion: pick.engineVersion || "FASP-AI-v2.0",
					});
					pick.rationale = guardrailAudit.scrubbedText;
					pick.engineVersion = guardrailAudit.explainability.engine_version;
					pick.calculationTimestamp = new Date(guardrailAudit.explainability.calculation_timestamp);
					if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
						(pick.keyMetrics as any).engine_version = pick.engineVersion;
						(pick.keyMetrics as any).calculation_timestamp = guardrailAudit.explainability.calculation_timestamp;
						(pick.keyMetrics as any).fasp_ai_audit = {
							approved: guardrailAudit.approved,
							violations: guardrailAudit.deterministicViolations,
							explainability: guardrailAudit.explainability,
						};
					}

					// ── Signal Quality Gate ─────────────────────────────────────────────
					// Only publish BUY / STRONG_BUY picks to the daily_picks feed.
					// HOLD signals are valid research signals but NOT actionable picks —
					// they belong in the research watchlist, not the picks feed.
					const pickSignal: string = (pick.keyMetrics as any)?.signal
						?? (pick.keyMetrics as any)?.recommendation
						?? "buy"; // default to buy if not tagged (legacy picks)

					const isActionable =
						pickSignal === "strong_buy" || pickSignal === "buy";

					if (!isActionable) {
						logger.info(
							`[PickOfTheDay] Skipping non-actionable pick ${pick.instrumentName} (signal: ${pickSignal}) — redirected to watchlist`,
							{ instrument: pick.instrumentName, signal: pickSignal, category },
						);
						continue; // skip saving to daily_picks
					}

					// ── Minimum Upside Filter ──────────────────────────────────────────
					// A pick must have meaningful upside to justify BUY rating.
					// Calibrated to align with strategy models (swing equities 8-15%, debt 4%, options 15%).
					const minUpsidePct: Partial<Record<PickCategory, number>> = {
						listed_stocks:   8, // NSE equities: swing threshold ≥8%
						global_stocks:  10, // overseas equities: ≥10%
						etfs:            8, // ETFs: index-linked ≥8%
						reits_invits:    8, // REIT/InvIT: yield + capital appreciation ≥8%
						mutual_funds:    8, // MFs: 8% minimum meaningful alpha
						derivatives:    15, // derivatives: high conviction required (≥15% profit target)
						unlisted:       15, // unlisted: illiquid premium demanded (≥15%)
						pre_ipo:        15, // pre-IPO: growth premium ≥15%
						bonds:           4, // bonds: yield-based
						fixed_deposits:  4, // FDs: YTM-based
						sgb:             4, // SGB: sovereign, yield + gold appreciation
						commodities:     4, // commodities: MCX/NCDEX high-conviction swing ≥4%
					};
					// Debt/liquid/conservative funds have lower expected yield (4%) compared to equity (8%)
					const isDebtOrConservativeFund = category === "mutual_funds" && (
						(pick.sectorCategory || "").toLowerCase().includes("debt") ||
						(pick.sectorCategory || "").toLowerCase().includes("bond") ||
						(pick.sectorCategory || "").toLowerCase().includes("liquid") ||
						(pick.sectorCategory || "").toLowerCase().includes("conservative") ||
						(pick.instrumentName || "").toLowerCase().includes("bond") ||
						(pick.instrumentName || "").toLowerCase().includes("debt")
					);
					const defaultMinUpside = isDebtOrConservativeFund ? 4 : (minUpsidePct[category] ?? 8);
					// Intraday equity calls have realistic 1.5% - 3.0% targets and must not be blocked by 8% positional swing gate
					const minUpside = pick.timeHorizon === "intraday" ? 1.5 : defaultMinUpside;
					const recoP = Number(pick.recoPrice ?? 0);
					const targetP = Number(pick.targetPrice ?? 0);
					const currentP = Number(pick.currentPrice ?? recoP);
					const isCreditStrategy = (pick.keyMetrics as any)?.isCreditStrategy === true ||
						(category === "derivatives" && targetP < recoP && recoP > 0);
					const upsidePct = isCreditStrategy
						? ((recoP - targetP) / recoP) * 100
						: (recoP > 0 ? ((targetP - recoP) / recoP) * 100 : 99);

					// ── Guardrail 0: Boundary Invariant Gate ─────────────────────────
					// For Long positions: stoplossPrice MUST be strictly less than currentPrice,
					// and currentPrice MUST be strictly less than targetPrice.
					// For Credit positions: targetPrice MUST be strictly less than currentPrice (decay target),
					// and currentPrice MUST be strictly less than stoplossPrice (expansion stop).
					const stoplossP = Number(pick.stoplossPrice ?? 0);
					if (!isCreditStrategy) {
						if (
							(targetP > 0 && stoplossP > 0 && targetP <= stoplossP) ||
							(stoplossP > 0 && currentP > 0 && stoplossP >= currentP) ||
							(targetP > 0 && currentP > 0 && targetP <= currentP)
						) {
							logger.warn(
								`[PickOfTheDay] ⚠️ Invariant Violation for ${pick.instrumentName} (Debit/Long): SL(₹${stoplossP}) >= Target(₹${targetP}) or inverted relative to CMP(₹${currentP}). Rejecting pick.`,
								{ instrument: pick.instrumentName, currentPrice: currentP, targetPrice: targetP, stoplossPrice: stoplossP, category },
							);
							continue;
						}
					} else {
						// For Credit Strategies: Target (decay) < CMP < Stoploss (expansion)
						if (
							(targetP > 0 && stoplossP > 0 && targetP >= stoplossP) ||
							(targetP > 0 && currentP > 0 && targetP >= currentP) ||
							(stoplossP > 0 && currentP > 0 && stoplossP <= currentP)
						) {
							logger.warn(
								`[PickOfTheDay] ⚠️ Invariant Violation for ${pick.instrumentName} (Credit): Target(₹${targetP}) >= SL(₹${stoplossP}) or inverted relative to CMP(₹${currentP}). Rejecting pick.`,
								{ instrument: pick.instrumentName, currentPrice: currentP, targetPrice: targetP, stoplossPrice: stoplossP, category },
							);
							continue;
						}
					}

					// ── Guardrail 1: Target Already Achieved Gate ──────────────────────
					// Never publish a recommendation if current price has already reached the profit target.
					// For Longs: target achieved when currentPrice >= targetPrice.
					// For Credit strategies: target achieved when currentPrice <= targetPrice.
					const targetAchieved = isCreditStrategy
						? (targetP > 0 && currentP <= targetP)
						: (targetP > 0 && currentP >= targetP);
					if (targetAchieved) {
						logger.warn(
							`[PickOfTheDay] Target already achieved or breached for ${pick.instrumentName} (LTP: ₹${currentP}, Target: ₹${targetP}, isCredit: ${isCreditStrategy}). Rejecting stale pick.`,
							{ instrument: pick.instrumentName, currentPrice: currentP, targetPrice: targetP, category },
						);
						continue;
					}

					// ── Guardrail 2: Stop Loss Already Breached Gate ───────────────────
					// For Longs: SL breached when currentPrice drops to or below stoplossPrice.
					// For Credit strategies: SL breached when currentPrice rises to or above stoplossPrice.
					const slBreached = isCreditStrategy
						? (stoplossP > 0 && currentP >= stoplossP)
						: (stoplossP > 0 && currentP <= stoplossP);
					if (slBreached) {
						logger.warn(
							`[PickOfTheDay] Current price has already breached stop loss for ${pick.instrumentName} (LTP: ₹${currentP}, StopLoss: ₹${stoplossP}, isCredit: ${isCreditStrategy}). Rejecting candidate.`,
							{ instrument: pick.instrumentName, currentPrice: currentP, stoplossPrice: stoplossP, category },
						);
						continue;
					}

					// ── Guardrail 3: Live Remaining Upside Gate ────────────────────────
					const liveRemainingUpsidePct = !isCreditStrategy && currentP > 0
						? ((targetP - currentP) / currentP) * 100
						: upsidePct;

					if (upsidePct < minUpside || (!isCreditStrategy && liveRemainingUpsidePct < minUpside)) {
						logger.info(
							`[PickOfTheDay] Skipping low-upside pick ${pick.instrumentName} (reco upside: ${upsidePct.toFixed(1)}%, live upside: ${liveRemainingUpsidePct.toFixed(1)}% < min ${minUpside}%)`,
							{ instrument: pick.instrumentName, upsidePct, liveRemainingUpsidePct, minUpside, category },
						);
						continue;
					}

					// ── Guardrail 4: Centralized Risk-to-Reward Floor (>= 1.50x) ─────────
					const DIRECTIONAL_RR_CATEGORIES = new Set<PickCategory>([
						"listed_stocks",
						"global_stocks",
						"etfs",
						"commodities",
						"derivatives",
						"reits_invits",
						"currency_derivatives",
					]);
					if (
						DIRECTIONAL_RR_CATEGORIES.has(category) &&
						targetP > 0 &&
						stoplossP > 0 &&
						recoP > 0
					) {
						const rewardPerUnit = isCreditStrategy ? recoP - targetP : targetP - recoP;
						const riskPerUnit = isCreditStrategy ? stoplossP - recoP : recoP - stoplossP;
						const rrRatio = riskPerUnit > 0 ? rewardPerUnit / riskPerUnit : 0;
						if (rrRatio < 1.49) {
							logger.warn(
								`[PickOfTheDay] Guardrail 4 R:R VETO for ${pick.instrumentName}: R:R ${rrRatio.toFixed(2)}x < 1.50x minimum floor`,
								{ instrument: pick.instrumentName, rrRatio, category },
							);
							continue;
						}
					}

					// ── Guardrail 5: Extreme Volatility / VIX Black Swan Hard Gate ────────
					if (isBlackSwan || isVixBreached) {
						if (pick.timeHorizon === "intraday") {
							logger.warn(
								`[PickOfTheDay] Guardrail 5 VIX/Black-Swan VETO: Blocking intraday pick ${pick.instrumentName} (VIX=${liveVixValue.toFixed(1)})`,
								{ instrument: pick.instrumentName, category, liveVixValue },
							);
							continue;
						}
						if (
							(category === "derivatives" || category === "commodities") &&
							!isCreditStrategy &&
							(pick.confidenceScore ?? 0) < 75
						) {
							logger.warn(
								`[PickOfTheDay] Guardrail 5 VIX/Black-Swan VETO: Blocking unhedged/sub-75 confidence ${category} pick ${pick.instrumentName}`,
								{ instrument: pick.instrumentName, category, confidenceScore: pick.confidenceScore },
							);
							continue;
						}
					}

					// ── Guardrail 6: Confidence Floor (>= 60) & Centralized UICS Quarantine Gate ──
					if ((pick.confidenceScore ?? 0) < 60) {
						logger.warn(
							`[PickOfTheDay] Guardrail 6 Confidence VETO: ${pick.instrumentName} confidence ${pick.confidenceScore ?? 0}% < 60% floor`,
							{ instrument: pick.instrumentName, category, confidenceScore: pick.confidenceScore },
						);
						continue;
					}
					if (pick.symbol) {
						try {
							const uicsBuyCheck = await unifiedInstrumentConsensusService.isBuyAllowed(pick.symbol);
							if (!uicsBuyCheck.allowed) {
								logger.warn(
									`[PickOfTheDay] Guardrail 6 UICS Quarantine VETO: ${pick.symbol} blocked (${uicsBuyCheck.reason || "quarantined"})`,
									{ instrument: pick.instrumentName, symbol: pick.symbol, category },
								);
								continue;
							}
						} catch {
							// Fail-open only if UICS lookup itself throws transient DB error
						}
					}

					// ── Add portfolio_signal metadata ─────────────────────────────────
					// Gives portfolio construction engine precise signals beyond BUY/HOLD.
					const portfolioSignal = {
						action:
							pickSignal === "strong_buy" ? "accumulate" : "initiate",
						allocation_bias:
							pickSignal === "strong_buy" ? "overweight" : "neutral",
						conviction: pickSignal === "strong_buy" ? "high" : "medium",
						portfolio_category:
							pickSignal === "strong_buy" ? "core" : "tactical",
						upside_pct: Math.round(upsidePct * 10) / 10,
						min_upside_threshold: minUpside,
						fintekpro_rating:
							pickSignal === "strong_buy" ? 5 : 4,
						suitable_for:
							pickSignal === "strong_buy"
								? ["equity_growth", "hni_aggressive", "retail_high_risk"]
								: ["equity_growth", "retail_moderate"],
					};
					// Attach portfolio signal and raw quant score to keyMetrics
					if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
						(pick.keyMetrics as any).portfolio_signal = portfolioSignal;

						// ── NSE/BSE CAS Window Caution (effective Aug 3, 2026) ───────────────
						// For listed_stocks picks generated during the Closing Auction Session
						// (3:15–3:35 PM IST), the reco price on the screen may differ from the
						// final closing price set by the auction. Attach a caution flag.
						// This is informational only — picks are NEVER blocked by this.
						if (category === "listed_stocks" && isClosingAuctionWindow()) {
							(pick.keyMetrics as any).casWindowCaution = CAS_WINDOW_DISCLAIMER;
							logger.warn(
								`[PickOfTheDay] CAS Window: pick generated during auction session for ${pick.instrumentName}`,
								{
									event: "PICK_GENERATED_DURING_CAS_WINDOW",
									instrument: pick.instrumentName,
									symbol: pick.symbol,
									category,
									regulatory_ref: "NSE/BSE Circular Aug 2026",
								},
							);
						}

						// ── Fix A: rawQuantScore — strategy-sourced value takes priority ────────
						// stock-strategy sets rawQuantScore directly (pre-governance-floor).
						// For bonds/MFs that don't set it, fall back to the confidenceScore proxy.
						const km = pick.keyMetrics as any;
						if (km.rawQuantScore == null) {
							const rawQ = Math.min(
								100,
								Math.max(0, Math.round(((pick.confidenceScore ?? 60) - 60) / 40 * 100)),
							);
							km.rawQuantScore = rawQ;
						}
						if (km.qualityTier == null) {
							const rq = km.rawQuantScore as number;
							km.qualityTier =
								rq >= 80 ? "Premium"
								: rq >= 60 ? "Strong"
								: rq >= 40 ? "Good"
								: "Weak";
						}
					}

					// ── Dedup guard: prevent duplicate same-name picks per category per day ──
					// Protects against derivative/SGB races where both generate() and
					// generateFallbackPick() produce the same instrumentName on the same day.
					const isDuplicate = generated.some(
						(g) => g.category === pick.category && g.instrumentName === pick.instrumentName,
					);
					if (isDuplicate) {
						logger.info(
							`[PickOfTheDay] Dedup: skipping duplicate ${pick.category} pick "${pick.instrumentName}"`,
						);
						continue;
					}

					// ── Phase 2: Google Search Grounding Check for breaking adverse news ────
					if (category === "listed_stocks" || category === "unlisted" || category === "pre_ipo") {
						try {
							const { pickNewsGrounding } = await import("./picks/pick-news-grounding");
							const groundCheck = await pickNewsGrounding.verifyCandidate(
								pick.instrumentName,
								pick.symbol || pick.instrumentName,
								category,
							);
							(pick.keyMetrics as any).newsGrounding = groundCheck;
							if (groundCheck.verdict === "DISQUALIFIED") {
								logger.warn(
									`⚠️  [PickOfTheDay] VETOED by Google Search Grounding: ${pick.instrumentName} (${pick.symbol}) — ${groundCheck.summary}`,
									{ event: "PICK_VETOED_NEWS_GROUNDING", symbol: pick.symbol, reason: groundCheck.summary },
								);
								continue;
							}
						} catch (groundErr) {
							logger.warn(`[PickOfTheDay] Grounding check error for ${pick.instrumentName} (non-fatal): ${groundErr}`);
						}
					}

					// ── Fix B: Broad-sector diversity gate ───────────────────────────────
					// For listed_stocks only: cap at 1 pick per broad sector per day to
					// prevent IT/Financials concentration when multiple sectors score high.
					// Must execute BEFORE savePick() to avoid persisting ghost/duplicate DB rows.
					const bsl = (pick.keyMetrics as any)?.broadSectorLabel as string | undefined;
					if (category === "listed_stocks" && bsl) {
						const alreadyHasSector = generated.some(
							(g) =>
								g.category === "listed_stocks" &&
								(g.keyMetrics as any)?.broadSectorLabel === bsl,
						);
						if (alreadyHasSector) {
							sectorGateBlocked++;
							logger.info(
								`⚠️  [PickOfTheDay] Sector gate: skipping ${pick.instrumentName} ` +
								`(broad sector "${bsl}" already represented today)`,
							);
							continue;
						}
					}

					// ── Market Holiday & Cutoff Guard Rail: Intraday Calls Forbidden on Holidays or Past 3:15 PM IST ──
					const isMarketTradingDay = this.isNSETradingDay(today);
					const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
					const nowIST = new Date(Date.now() + IST_OFFSET_MS);
					const currentHourIST = nowIST.getUTCHours();
					const currentMinIST = nowIST.getUTCMinutes();
					const isPastIntradayCutoff =
						currentHourIST > 15 || (currentHourIST === 15 && currentMinIST > 15);

					if (pick.timeHorizon === "intraday") {
						if (!isMarketTradingDay || isPastIntradayCutoff) {
							const reason = !isMarketTradingDay ? "NSE closed (holiday/weekend)" : "past 3:15 PM IST market cutoff";
							logger.warn(
								`⚠️ [PickOfTheDay] Intraday guard rail triggered (${reason}): suppressed intraday call for ${pick.instrumentName} (${pick.symbol}) on ${today}. Converting to ultra_short_term with 7-day validity.`,
								{
									event: "INTRADAY_GUARDRAIL_APPLIED",
									reason,
									user_id: "SYSTEM",
									instrument: pick.instrumentName,
									symbol: pick.symbol,
									date: today,
									latency_ms: 0,
									status: "guardrail_applied",
								},
							);
							pick.timeHorizon = "ultra_short_term";
							const exp = new Date(Date.now() + IST_OFFSET_MS + 7 * 86400000);
							pick.expiryDate = exp.toISOString().split("T")[0];
						}
					}

					// ── Cross-Asset Concentration Agent ──────────────────────────────────
					try {
						const { evaluateCrossAssetConcentration } = await import("./picks/cross-asset-concentration-agent");
						let crossAsset = evaluateCrossAssetConcentration(pick, generated);
						if (!crossAsset.allowed && category === "derivatives" && pick.symbol !== "NIFTY") {
							// Self-Healing: if a sector-specific derivative (e.g. BANKNIFTY) breached concentration,
							// fall back to the broad-index benchmark (NIFTY) to avoid dropping the asset class entirely.
							try {
								logger.info(
									`⚠️ [PickOfTheDay] Derivative candidate ${pick.instrumentName} blocked by concentration (${crossAsset.reason}). Retrying with benchmark NIFTY...`,
								);
								const rawAlt = await (strategy as any).generate(
									{
										today,
										regime: regimeForContext,
										recentIds,
										service: this,
										minThreshold: calibratedMinThreshold,
									},
									"NIFTY",
								);
								const altPick = Array.isArray(rawAlt) ? rawAlt[0] : rawAlt;
								if (altPick) {
									const altCross = evaluateCrossAssetConcentration(altPick, generated);
									if (altCross.allowed) {
										logger.info(
											`✅ [PickOfTheDay] Successfully swapped to benchmark compliant derivative: ${altPick.instrumentName}`,
										);
										pick = altPick;
										crossAsset = altCross;
									}
								}
							} catch (altErr) {
								logger.warn(`[PickOfTheDay] Derivative concentration fallback to NIFTY failed: ${altErr}`);
							}
						}

						if (!crossAsset.allowed) {
							sectorGateBlocked++;
							logger.info(`⚠️ [PickOfTheDay] ${crossAsset.reason}`, {
								event: "CROSS_ASSET_CONCENTRATION_BLOCKED",
								instrument: pick.instrumentName,
								category,
								theme: crossAsset.normalizedTheme,
							});
							continue;
						}
						if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
							(pick.keyMetrics as any).cross_asset_concentration = crossAsset;
						}
						if (crossAsset.penaltyApplied > 0) {
							pick.confidenceScore = Math.max(
								calibratedMinThreshold,
								(pick.confidenceScore ?? 65) - crossAsset.penaltyApplied,
							);
						}
					} catch (crossErr) {
						logger.warn(`[PickOfTheDay] Cross-asset concentration check skipped (non-fatal): ${crossErr}`);
					}

					// ── Bear-Case Critique Agent (Devil's Advocate) ──────────────────────
					let blockedByBearCase = false;
					try {
						const { runBearCaseCritique } = await import("./picks/bear-case-critique-agent");
						const critique = await runBearCaseCritique(pick, {
							useAi: false,
							minConfidenceFloor: calibratedMinThreshold,
						});
						pick.confidenceScore = critique.adjustedConfidence;
						if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
							if (critique.downgradedSignal) {
								(pick.keyMetrics as any).signal = critique.finalSignal;
							}
							(pick.keyMetrics as any).bear_case_critique = critique;
						}
						if (critique.flags.length > 0) {
							logger.info(
								`🔍 [PickOfTheDay] Bear-case critique for ${pick.instrumentName}: ${critique.flags.join("; ")}${critique.downgradedSignal ? " (downgraded strong_buy -> buy)" : ""}`,
							);
						}
						const hasSubOptimalRr = critique.flags.some((f) =>
							f.startsWith("Sub-optimal R:R ratio"),
						);
						if (hasSubOptimalRr) {
							sectorGateBlocked++;
							blockedByBearCase = true;
							logger.warn(
								`🛑 [PickOfTheDay] Institutional R:R Gate VETO: rejecting ${pick.instrumentName} (${category}) — ${critique.flags.find((f) => f.startsWith("Sub-optimal R:R ratio"))}`,
								{
									event: "PICK_REJECTED_SUBOPTIMAL_RR",
									category,
									instrument: pick.instrumentName,
									symbol: pick.symbol,
									flags: critique.flags,
								},
							);
						}
					} catch (critiqueErr) {
						logger.warn(`[PickOfTheDay] Bear-case critique skipped (non-fatal): ${critiqueErr}`);
					}
					if (blockedByBearCase) {
						continue;
					}

					await this.savePick(pick);

					// ── Phase 3: GCS Automated 1-Page PDF Investment Note ────────────────
					try {
						const { pickPdfGenerator } = await import("./picks/pick-pdf-generator");
						const pdfResult = await pickPdfGenerator.generateAndUploadPickPDF(pick);
						if (pdfResult?.url) {
							(pick.keyMetrics as any).pdfUrl = pdfResult.url;
							// Always persist the raw GCS storage path so the backend proxy
							// can generate a fresh signed URL regardless of what pdfUrl holds.
							(pick.keyMetrics as any).pdfStoragePath = pdfResult.storagePath;
							// Re-persist updated keyMetrics containing the PDF references
							await this.savePick(pick);
						}
					} catch (pdfErr) {
						logger.warn(`[PickOfTheDay] GCS PDF generation failed for ${pick.instrumentName} (non-fatal): ${pdfErr}`);
					}

					// ── FASP-AI v2.0: Persist to immutable advisory audit trail ──────────
					FaspAIv2Service.logAdvisoryOutput({
						advisoryType: "stock_pick",
						inputContext: {
							category,
							instrument: pick.instrumentName,
							sector: pick.sectorCategory,
							date: today,
							scorer_version: SCORER_VERSION,
							is_black_swan: isBlackSwan,
						},
						userSegment: "retail",
						recommendation: pick.rationale ?? `${pick.instrumentName} — ${pick.category} pick for ${today}`,
						outputSnapshot: governanceOutput,
						meta: FaspAIv2Service.buildMeta(confidence, "stock_pick"),
					}).catch((err: Error) =>
						logger.warn(`[FASP-AI v2] Advisory log failed for ${pick.instrumentName}: ${err.message}`),
					);

					generated.push(pick);
					const sectorTag = bsl ? ` [${bsl}]` : "";
					logger.info(
						`✅ [PickOfTheDay] Generated ${category}${sectorTag} pick: ${pick.instrumentName}`,
					);
				}
				// PM-1 FIX: log per-strategy latency AFTER the inner picks loop
				const picksThisCategory = picks.length;
				logger.info(`[PickOfTheDay] Strategy complete`, {
					event:         "PICK_STRATEGY_COMPLETED",
					category,
					picks_generated: picksThisCategory,
					latency_ms:    stratLatencyMs,
					regime:        regimeForContext,
					status:        picksThisCategory > 0 ? "success" : "no_pick",
				});
				categoryResults[category] = {
					status: picksThisCategory > 0 ? "success" : "skipped",
					instrument: picks[0]?.instrumentName,
					sector: picks[0]?.sectorCategory,
				};
			} catch (error) {
				categoryErrors++; // BUG-2 FIX
				categoryResults[category] = { status: "error" };
				logger.error(
					`❌ [PickOfTheDay] Failed to generate ${category} pick:`,
					error instanceof Error ? error : new Error(String(error)),
				);
			}
		}

		// ── Tier-0 Upgrade: Cross-Asset Covariance & Portfolio Risk Decomposition ──
		if (generated.length > 1) {
			try {
				const { crossAssetCovarianceEngine } = await import("./picks/cross-asset-covariance-engine");
				const covarianceReport = crossAssetCovarianceEngine.analyzeBasket(generated);
				logger.info(
					`📊 [PickOfTheDay] Tier-0 Basket Covariance Analysis complete: DR=${covarianceReport.diversificationRatio}x (${covarianceReport.diversificationTier}), 1-Day 95% VaR=${covarianceReport.parametricVaR95_1DayPct}%, CVaR=${covarianceReport.conditionalVaR95_1DayPct}%`,
				);
				for (const pick of generated) {
					const contrib = covarianceReport.assetContributions.find(
						(c) => c.instrumentName === pick.instrumentName,
					);
					if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
						(pick.keyMetrics as any).covarianceRisk = {
							diversificationRatio: covarianceReport.diversificationRatio,
							diversificationTier: covarianceReport.diversificationTier,
							portfolioAnnualVolatilityPct: covarianceReport.portfolioAnnualVolatilityPct,
							parametricVaR95_1DayPct: covarianceReport.parametricVaR95_1DayPct,
							conditionalVaR95_1DayPct: covarianceReport.conditionalVaR95_1DayPct,
							assetRiskContribution: contrib,
						};
						if (macroRegimeData) {
							(pick.keyMetrics as any).macroRegime = {
								regime: macroRegimeData.regime,
								confidenceScore: macroRegimeData.confidenceScore,
								rationale: macroRegimeData.rationale,
							};
						}
						await this.savePick(pick);
					}
				}
			} catch (covErr) {
				logger.warn(`[PickOfTheDay] Basket covariance analysis failed (non-fatal): ${covErr}`);
			}
		}

		const picksCount = generated.length;
		// BUG-1 FIX: use genStart captured at the top of this method.
		// Old formula (Date.now() - midnight IST) always returned ~33M ms at 9:20 AM.
		const generationLatencyMs = Date.now() - genStart;

		// ── Telemetry Bus: report picks generation quality ──
		telemetryBus.report({
			engineId: "pick-of-the-day",
			engineName: "Pick of the Day Engine",
			category: "Alpha Generation",
			reportedAt: new Date().toISOString(),
			latencyMs: generationLatencyMs,
			qualityScore: Math.min(100, Math.round((picksCount / 10) * 100)), // 10 cats = 100%
			itemsProcessed: picksCount,
			errorCount: categoryErrors, // BUG-2 FIX: was hardcoded 0
			meta: {
				regime: regimeForContext,
				isBlackSwan,
				calibratedMinThreshold,
				date: today,
				scorerVersion: SCORER_VERSION,
			},
		});

		// MON-2 FIX: populate _generationLog so GET /generation-log returns real data.
		// Previously _generationLog.push() was never called anywhere in this file —
		// the ops endpoint always returned data: [].
		const logEntry: GenerationLogEntry = {
			date: today,
			startedAt: new Date(Date.now() - generationLatencyMs).toISOString(),
			completedAt: new Date().toISOString(),
			regime: isBlackSwan ? "BLACK_SWAN" : "NORMAL",
			picksGenerated: picksCount,
			sectorGateBlocked,
			categoriesAttempted: categories,
			categoryResults,
			geminiCircuitOpen: categoryErrors > 0,
		};
		_generationLog.push(logEntry);
		if (_generationLog.length > 7) _generationLog.shift(); // keep rolling 7

		// ── Phase 3: Redis cache pre-warming & FCM push broadcast ────────────
		try {
			// 1. Pre-warm Redis cache for instant sub-20ms market open page loads
			const redis = await this.getRedis();
			if (redis) {
				const cacheKey = `picks:daily:${today}`;
				await redis.setEx(cacheKey, 86400, JSON.stringify(generated));
				await redis.del("picks:live");
				await redis.del(LIVE_PICKS_CACHE_KEY);
				logger.info(`[PickOfTheDay] Pre-warmed Redis cache key: ${cacheKey}`);
			}
		} catch (cacheErr) {
			logger.warn(`[PickOfTheDay] Redis cache pre-warm failed (non-fatal): ${cacheErr}`);
		}

		try {
			// 2. Broadcast push notification via FCM to active agents/advisors
			const topPick = generated.find((p) => p.category === "listed_stocks") || generated[0];
			if (topPick) {
				const { notify } = await import("./fcm-notification-service");
				const { users } = await import("@shared/schema");
				const { sql } = await import("drizzle-orm");
				const agentRows = await db
					.select({ id: users.id })
					.from(users)
					.where(sql`'agent' = ANY(${users.roles})`)
					.limit(200);
				const agentIds = agentRows.map((a) => String(a.id));
				if (agentIds.length > 0) {
					const upside =
						topPick.recoPrice > 0
							? Math.round(((topPick.targetPrice - topPick.recoPrice) / topPick.recoPrice) * 100)
							: 10;
					notify.broadcastNewPick(
						agentIds,
						topPick.symbol || topPick.instrumentName,
						`Target ₹${Number(topPick.targetPrice).toLocaleString()} (+${upside}%)`,
					);
					logger.info(`[PickOfTheDay] Sent FCM push notification to ${agentIds.length} agents for top pick ${topPick.symbol}`);
				}
			}
		} catch (fcmErr) {
			logger.warn(`[PickOfTheDay] FCM broadcast failed (non-fatal): ${fcmErr}`);
		}

		try {
			// 3. Synchronize POTD Tactical Alpha Model Portfolio ('potd-tactical-alpha')
			// Automatically feeds today's high-conviction picks into the algo portfolio
			// and executes paper-trading rebalance to track live execution quality.
			const { modelPortfolioAlgoService } = await import("./model-portfolio-algo-service");
			const syncResult = await modelPortfolioAlgoService.syncModelPortfolioWithPotd(
				"potd-tactical-alpha",
				generated,
				"potd_engine",
			);
			logger.info(`[PickOfTheDay] POTD Model Portfolio sync: ${syncResult.message}`, {
				event: "POTD_MODEL_PORTFOLIO_SYNC_COMPLETED",
				portfolio_id: "potd-tactical-alpha",
				rebalanced: syncResult.rebalanced,
			});
		} catch (syncErr: any) {
			logger.warn(`[PickOfTheDay] POTD Model Portfolio sync failed (non-fatal): ${syncErr?.message}`);
		}

		return generated;
	}

	async syncPickPrices(): Promise<PickUpdateResult> {
		return this.refreshLivePicks();
	}

	// ── Fix M: Generation log accessor ────────────────────────────────────────
	/** Returns the last N generation run summaries (newest first). Max 7 stored. */
	public getGenerationLog(limit = 7): GenerationLogEntry[] {
		return _generationLog.slice(-limit).reverse();
	}

	// ── Fix N: T-1 async pre-generation ───────────────────────────────────────
	/**
	 * Runs a dry-run pick scoring cycle the evening before (T-1).
	 * Pre-scores all candidates, warms the AI alpha cache, but does NOT persist picks.
	 * Subsequent morning generation completes in ~5s instead of 30-60s.
	 */
	public async triggerPreGeneration(): Promise<{ cached: number; durationMs: number }> {
		const start = Date.now();
		logger.info("[PickOfTheDay] T-1 pre-generation dry run started...");
		let cached = 0;
		try {
			// Warm AI alpha boost for all likely stock candidates (top 40 per sector)
			const strategy = this.getStrategy("listed_stocks");
			if ("preWarmAIAlpha" in strategy && typeof (strategy as any).preWarmAIAlpha === "function") {
				cached = await (strategy as any).preWarmAIAlpha();
			}
			const durationMs = Date.now() - start;
			logger.info(`[PickOfTheDay] T-1 pre-generation complete: ${cached} symbols cached in ${durationMs}ms`);
			return { cached, durationMs };
		} catch (err) {
			logger.warn(`[PickOfTheDay] T-1 pre-generation failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
			return { cached, durationMs: Date.now() - start };
		}
	}

	/**
	 * Categories where no live exchange price is available.
	 * For these, returnPct is estimated from the annualised target yield accrued
	 * over daysHeld (simple daily accrual: yieldPa * daysHeld / 365).
	 * This gives users a meaningful current return rather than always showing 0%.
	 */
	private static readonly NO_LIVE_PRICE_CATEGORIES: ReadonlySet<PickCategory> = new Set([
		"bonds",
		"sgb",
		"fixed_deposits",
		"unlisted",
		"pre_ipo",
		"derivatives",
	] as PickCategory[]);

	/**
	 * Estimates returnPct for instruments without a live exchange price.
	 * Uses the pick's total return over its tenure and accrues linearly over daysHeld.
	 * Supports both long investments and credit/short option strategies.
	 *
	 * @param recoPrice   - Price at recommendation (number)
	 * @param targetPrice - Target price (used as proxy for yield basis)
	 * @param daysHeld    - Days since recommendation
	 * @param pick        - Optional pick object containing expiryDate, recoDate, and keyMetrics
	 */
	private estimateYieldReturn(recoPrice: number, targetPrice: number, daysHeld: number, pick?: any): number {
		if (recoPrice <= 0 || targetPrice <= 0 || daysHeld <= 0) return 0;
		const isCredit = (pick?.keyMetrics as any)?.isCreditStrategy === true ||
			(pick?.category === "derivatives" && targetPrice < recoPrice);

		// Determine total tenure in days
		let totalDays = 365;
		if (pick?.expiryDate && pick?.recoDate) {
			const expMs = new Date(pick.expiryDate).getTime();
			const recoMs = new Date(pick.recoDate).getTime();
			const diff = Math.floor((expMs - recoMs) / (1000 * 60 * 60 * 24));
			if (diff > 0) totalDays = diff;
		}

		// Total expected return percentage over full tenure
		const totalReturnPct = isCredit
			? ((recoPrice - targetPrice) / recoPrice) * 100
			: ((targetPrice - recoPrice) / recoPrice) * 100;

		// Accrue linearly over days held up to total tenure
		const fractionHeld = Math.min(1.0, daysHeld / totalDays);
		const accrued = totalReturnPct * fractionHeld;
		return Number(accrued.toFixed(2));
	}

	async refreshLivePicks(): Promise<PickUpdateResult> {
		let updated = 0;
		let errors = 0;
		const details: string[] = [];

		try {
			// BUG-6 FIX: cycle live picks by oldest-updated so all active picks are regularly refreshed
			const livePicks = await db
				.select()
				.from(dailyPicks)
				.where(eq(dailyPicks.status, "live"))
				.orderBy(asc(dailyPicks.updatedAt), desc(dailyPicks.recoDate))
				.limit(300);
			logger.info(
				`[PickOfTheDay] Syncing prices for ${livePicks.length} live picks...`,
			);

			for (const pick of livePicks) {
				try {
					const category = pick.category as PickCategory;
					const strategy = this.getStrategy(category);

					const recoDate = new Date(pick.recoDate);
					const daysHeld = Math.floor(
						(Date.now() - recoDate.getTime()) / (1000 * 60 * 60 * 24),
					);

					// ── Fix 1: Expiry check runs unconditionally with market-hours awareness ──
					// Intraday & F&O derivative calls expire at 15:30 IST on expiry date; positional calls at 23:59:59 IST.
					const isExpired = isPickExpired(pick.expiryDate, pick.timeHorizon, pick.category);

					let livePrice: number | null = null;
					let dayHigh: number | undefined;
					let dayLow: number | undefined;

					if (strategy.getLiveQuote) {
						const quote = await strategy.getLiveQuote(
							pick.instrumentId || pick.symbol || "",
							pick,
						);
						if (quote) {
							livePrice = quote.price;
							dayHigh = quote.dayHigh;
							dayLow = quote.dayLow;
						}
					}
					if (livePrice == null) {
						livePrice = await strategy.getLivePrice(
							pick.instrumentId || pick.symbol || "",
							pick,
						);
					}

					// Non-live yield categories (FDs, unlisted, bonds) accrue yield monotonically
					// and must not be subjected to equity-style stoploss triggers.
					// Note: SGB has live gold/exchange pricing when available; falls back to yield accrual only if no live price exists.
					const isNonLiveYieldCategory =
						(PickOfTheDayService.NO_LIVE_PRICE_CATEGORIES.has(category) && category !== "derivatives" && category !== "sgb") ||
						(category === "sgb" && livePrice == null);

					if (livePrice != null && !isNonLiveYieldCategory) {
						// ── Exchange-traded instrument: use actual live price ──────────────
						const recoPrice = Number.parseFloat(pick.recoPrice);
						const targetPrice = Number.parseFloat(pick.targetPrice);
						let stoplossPrice = Number.parseFloat(pick.stoplossPrice);

						// Price sanity guardrail: ignore corrupted non-finite numbers
						if (
							!Number.isFinite(recoPrice) ||
							recoPrice <= 0 ||
							!Number.isFinite(targetPrice) ||
							!Number.isFinite(stoplossPrice) ||
							!Number.isFinite(livePrice) ||
							livePrice <= 0
						) {
							logger.warn(
								`[PickOfTheDay] Invalid price parameters for pick ${pick.id} (${pick.instrumentName}), skipping refresh`,
							);
							continue;
						}

						const isCreditStrategy = (pick.keyMetrics as any)?.isCreditStrategy === true ||
							(category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);

						const returnPct = isCreditStrategy
							? ((recoPrice - livePrice) / recoPrice) * 100
							: ((livePrice - recoPrice) / recoPrice) * 100;

						// ── Dynamic Multi-Tier Profit-Locking Trailing Stop ─────────────────
						let stoplossAdjusted = false;
						if (isCreditStrategy) {
							const targetDrop = recoPrice - targetPrice;
							const decayAchieved = recoPrice - livePrice;
							const halfTargetDecay = targetDrop > 0 && decayAchieved >= (targetDrop * 0.5);
							const threeQuarterTargetDecay = targetDrop > 0 && decayAchieved >= (targetDrop * 0.75);

							// Tier 1: At 4% gain OR >= 50% of target decay achieved, move SL to breakeven + 0.5%
							if ((returnPct >= 4.0 || halfTargetDecay) && stoplossPrice > recoPrice * 1.005) {
								stoplossPrice = Math.round(recoPrice * 1.005 * 100) / 100;
								stoplossAdjusted = true;
							}
							// Tier 2: At >= 8% gain OR >= 75% target decay, trail SL to protect 50% of profit
							const halfProfitSL = recoPrice * (1 - (returnPct * 0.5) / 100);
							if ((returnPct >= 8.0 || threeQuarterTargetDecay) && stoplossPrice > halfProfitSL) {
								stoplossPrice = Math.round(halfProfitSL * 100) / 100;
								stoplossAdjusted = true;
							}
							// Safety Invariant: Trailing stop for credit strategy must remain above target
							if (stoplossPrice <= targetPrice * 1.01) {
								stoplossPrice = Math.round(targetPrice * 1.01 * 100) / 100;
							}
						} else {
							const targetUpside = targetPrice - recoPrice;
							const gainAchieved = livePrice - recoPrice;
							const halfTargetGain = targetUpside > 0 && gainAchieved >= (targetUpside * 0.5);
							const threeQuarterTargetGain = targetUpside > 0 && gainAchieved >= (targetUpside * 0.75);

							// Tier 1: At 4% gain OR >= 50% of target upside achieved, move SL to breakeven (recoPrice - 0.5% buffer)
							if ((returnPct >= 4.0 || halfTargetGain) && stoplossPrice < recoPrice * 0.995) {
								stoplossPrice = Math.round(recoPrice * 0.995 * 100) / 100;
								stoplossAdjusted = true;
							}
							// Tier 2: At >= 8% gain OR >= 75% of target upside, trail SL to protect 50% of peak gains
							const halfGainSL = recoPrice * (1 + (returnPct * 0.5) / 100);
							if ((returnPct >= 8.0 || threeQuarterTargetGain) && stoplossPrice < halfGainSL) {
								stoplossPrice = Math.round(halfGainSL * 100) / 100;
								stoplossAdjusted = true;
							}
							// Safety Invariant: Trailing stop for long positions must never cross target
							if (stoplossPrice >= targetPrice * 0.99) {
								stoplossPrice = Math.round(targetPrice * 0.99 * 100) / 100;
							}
						}

						let newStatus: PickStatus = isExpired ? "expired" : "live";

						let hitTarget = false;
						let hitStoploss = false;

						// Guardrail: on Day 0 for positional swings, whole-session dayHigh/dayLow reflects
						// morning ticks before the recommendation was generated.
						// FOR INTRADAY PICKS: dayHigh/dayLow from live quote represents the active trading session
						// and MUST be evaluated for target and stoploss hits.
						const isIntraday = pick.timeHorizon === "intraday";
						const useIntradayExtremes = daysHeld > 0 || isIntraday;

						if (isCreditStrategy) {
							// Option selling: target is hit when price drops to or below targetPrice (or dayLow <= targetPrice)
							hitTarget = (useIntradayExtremes && dayLow != null && dayLow <= targetPrice) || livePrice <= targetPrice;
							// Stoploss is hit when price rises to or above stoplossPrice (or dayHigh >= stoplossPrice)
							hitStoploss = (useIntradayExtremes && dayHigh != null && dayHigh >= stoplossPrice) || livePrice >= stoplossPrice;
						} else {
							// Long position: target is hit when price rises to or above targetPrice
							hitTarget = (useIntradayExtremes && dayHigh != null && dayHigh >= targetPrice) || livePrice >= targetPrice;
							// Stoploss is hit when price drops to or below stoplossPrice (intraday low supported on held days)
							hitStoploss = (useIntradayExtremes && dayLow != null && dayLow <= stoplossPrice) || livePrice <= stoplossPrice;
						}

						if (hitStoploss && hitTarget) {
							// High-volatility session: evaluate conservatively (downside triggered first)
							newStatus = "stoploss_hit";
						} else if (hitTarget) {
							newStatus = "target_hit";
						} else if (hitStoploss) {
							newStatus = "stoploss_hit";
						} else if (isExpired) {
							// On expiry: if position closed with meaningful profit, record as target_hit win
							// Intraday: >= 1.0% (positive return), Mutual funds: >= 3%, Equities/Derivatives: >= 5%
							const minWinPct = isIntraday ? 1.0 : category === "mutual_funds" ? 3.0 : 5.0;
							if (returnPct >= minWinPct) {
								newStatus = "target_hit";
							} else if (isIntraday && returnPct <= -0.8) {
								newStatus = "stoploss_hit";
							} else {
								newStatus = "expired";
							}
						}

						// ── Intraday Execution Exit Price Guardrail ─────────────────────
						// When target or stoploss is triggered, record the true execution exit price
						// rather than an end-of-day retraced live price.
						let exitPrice = livePrice;
						let exitReturnPct = returnPct;

						if (newStatus === "target_hit") {
							exitPrice = isCreditStrategy
								? (useIntradayExtremes && dayLow != null && dayLow <= targetPrice ? targetPrice : Math.min(livePrice, targetPrice))
								: (useIntradayExtremes && dayHigh != null && dayHigh >= targetPrice ? targetPrice : Math.max(livePrice, targetPrice));
							exitReturnPct = isCreditStrategy
								? ((recoPrice - exitPrice) / recoPrice) * 100
								: ((exitPrice - recoPrice) / recoPrice) * 100;
						} else if (newStatus === "stoploss_hit") {
							exitPrice = isCreditStrategy
								? (useIntradayExtremes && dayHigh != null && dayHigh >= stoplossPrice ? stoplossPrice : Math.max(livePrice, stoplossPrice))
								: (useIntradayExtremes && dayLow != null && dayLow <= stoplossPrice ? stoplossPrice : Math.min(livePrice, stoplossPrice));
							exitReturnPct = isCreditStrategy
								? ((recoPrice - exitPrice) / recoPrice) * 100
								: ((exitPrice - recoPrice) / recoPrice) * 100;
						}

						// ── Algorithmic Trailing Exit & Profit Protection Evaluation ─────────
						let exitAnalysis = null;
						if (category === "listed_stocks" || category === "etfs" || category === "global_stocks") {
							try {
								const { evaluateExitStrategy } = await import("./picks/exit-strategy-engine");
								exitAnalysis = evaluateExitStrategy({
									symbol: pick.symbol || pick.instrumentName,
									entryDate: pick.recoDate,
									entryPrice: recoPrice,
									currentPrice: livePrice,
									quantity: 1,
									target1Price: targetPrice,
									initialStopLossPrice: stoplossPrice,
									bars: [
										{ high: dayHigh ?? livePrice, low: dayLow ?? livePrice, close: livePrice },
									],
									holdingDays: daysHeld,
								});
							} catch { /* non-fatal */ }
						}

						// ── Tier-0 Upgrade: Real-Time Alpha Decay & Trailing Thesis Surveillance ──
						let alphaDecayResult = null;
						try {
							const { alphaDecaySurveillanceEngine } = await import("./picks/alpha-decay-surveillance-engine");
							alphaDecayResult = alphaDecaySurveillanceEngine.evaluate(pick, livePrice, { daysHeldOverride: daysHeld });
							if (
								alphaDecayResult.recommendedAction === "TIGHTEN_STOPLOSS" &&
								alphaDecayResult.updatedTrailingStopLoss != null
							) {
								const newSl = alphaDecayResult.updatedTrailingStopLoss;
								if (!isCreditStrategy && newSl > stoplossPrice && newSl < livePrice) {
									stoplossPrice = newSl;
									stoplossAdjusted = true;
								} else if (isCreditStrategy && newSl < stoplossPrice && newSl > livePrice) {
									stoplossPrice = newSl;
									stoplossAdjusted = true;
								}
							}
						} catch { /* non-fatal */ }

						const updatedKeyMetrics = {
							...((pick.keyMetrics as any) || {}),
							...(exitAnalysis ? { exitStrategy: exitAnalysis } : {}),
							...(alphaDecayResult ? { alphaDecaySurveillance: alphaDecayResult } : {}),
						};

						await db
							.update(dailyPicks)
							.set({
								currentPrice: exitPrice.toString(),
								returnPct: exitReturnPct.toFixed(2),
								...(stoplossAdjusted ? { stoplossPrice: stoplossPrice.toString() } : {}),
								daysHeld,
								status: newStatus,
								keyMetrics: updatedKeyMetrics,
								updatedAt: new Date(),
								...(newStatus !== pick.status
									? { statusUpdatedAt: new Date() }
									: {}),
							})
							.where(eq(dailyPicks.id, pick.id));

						updated++;
						if (newStatus !== pick.status) {
							details.push(
								`${pick.instrumentName}: ${pick.status} -> ${newStatus} @ ₹${exitPrice}`,
							);
						}

						if (newStatus !== "live" && newStatus !== pick.status) {
							await this.notifyWatchlistSubscribers(
								pick,
								newStatus,
								exitPrice,
								exitReturnPct,
							);
							// BUG-4 FIX: Fire pick-outcome-analyzer after every status change.
							// Previously pickOutcomeAnalyzer was imported but NEVER called anywhere in
							// the pipeline — the efficacy feedback loop was entirely dead code.
							// Now: trigger a non-blocking weekly analysis after each status transition.
							// analyzeRecentOutcomes() is idempotent and rate-limited internally.
							pickOutcomeAnalyzer.analyzeOutcomes(30).catch((e: Error) =>
								logger.warn(`[PickOfTheDay] Outcome analysis non-fatal error: ${e.message}`)
							);
						}
					} else {
						// ── Non-live price categories (bonds/SGB/unlisted/FD/REIT/derivatives) ─────────────
						// Compute yield-based return so the user sees meaningful progress,
						// and correctly settle picks past their expiry date based on accrued tenure yield.
						const recoPrice = Number.parseFloat(pick.recoPrice);
						const targetPrice = Number.parseFloat(pick.targetPrice);
						// Estimated accrued yield (tenure-based linear daily accrual)
						const estimatedReturn = this.estimateYieldReturn(recoPrice, targetPrice, daysHeld, pick);

						let newStatus: PickStatus = pick.status;
						if (isExpired) {
							const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true ||
								(category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);
							const expectedTargetReturn = isCredit
								? ((recoPrice - targetPrice) / recoPrice) * 100
								: (recoPrice > 0 ? ((targetPrice - recoPrice) / recoPrice) * 100 : 0);

							// Fixed income/gold/credit: if accrued at least 85% of tenure target, or delivered >= 3.5% annualized yield
							const minWinReturn = (category === "bonds" || category === "fixed_deposits" || category === "sgb") ? 3.5 : 5.0;
							const reachedTargetYield = (expectedTargetReturn > 0 && estimatedReturn >= expectedTargetReturn * 0.85) ||
								estimatedReturn >= minWinReturn;

							newStatus = reachedTargetYield ? "target_hit" : "expired";
						} else if (pick.status === "live") {
							newStatus = "live";
						}

						const needsUpdate =
							newStatus !== pick.status || // status transition (expiry / target reached)
							PickOfTheDayService.NO_LIVE_PRICE_CATEGORIES.has(category); // yield accrual

						if (needsUpdate) {
							const accruedPrice = (recoPrice * (1 + estimatedReturn / 100)).toFixed(2);
							await db
								.update(dailyPicks)
								.set({
									currentPrice: accruedPrice,
									returnPct: estimatedReturn.toFixed(2),
									daysHeld,
									status: newStatus,
									updatedAt: new Date(),
									...(newStatus !== pick.status
										? { statusUpdatedAt: new Date() }
										: {}),
								})
								.where(eq(dailyPicks.id, pick.id));

							updated++;
							if (newStatus !== pick.status) {
								details.push(
									`${pick.instrumentName}: ${pick.status} -> ${newStatus} (yield-based, no live price)`,
								);
								logger.info(
									`[PickOfTheDay] No-price expiry: ${pick.instrumentName} (${category}) -> ${newStatus} after ${daysHeld}d`,
									{ event: "PICK_EXPIRED_NO_PRICE", user_id: "SYSTEM", latency_ms: 0, status: "success" },
								);
								if (newStatus !== "live") {
									void this.notifyWatchlistSubscribers(
										pick,
										newStatus,
										Number.parseFloat(accruedPrice),
										estimatedReturn,
									);
									void pickOutcomeAnalyzer.analyzeOutcomes(30).catch((e: Error) =>
										logger.warn(`[PickOfTheDay] Outcome analysis non-fatal error: ${e.message}`)
									);
								}
							}
						}
					}
				} catch (err) {
					logger.error(
						`[PickOfTheDay] Sync failure for ${pick.instrumentName}:`,
						err instanceof Error ? err : new Error(String(err)),
					);
					errors++;
				}
			}
			return { updated, errors, details };
		} catch (error) {
			logger.error("[PickOfTheDay] Error in refreshLivePicks:", error instanceof Error ? error : new Error(String(error)));
			return { updated, errors, details };
		} finally {
			// BUG-3 FIX: Invalidate the picks:live Redis cache after any status updates.
			// Previously, picks marked as stoploss_hit/target_hit/expired were still served
			// as 'live' from the Redis cache for up to 4 hours — a regulatory compliance risk.
			// Now: always invalidate if anything changed, forcing the next getLivePicks() to re-read DB.
			if (updated > 0) {
				try {
					const redis = await this.getRedis();
					if (redis) {
						await redis.del("picks:live");
						await redis.del(LIVE_PICKS_CACHE_KEY);
						logger.info("[PickOfTheDay] Invalidated picks:live Redis cache after status updates", {
							event: "PICKS_LIVE_CACHE_INVALIDATED", updated, latency_ms: 0, status: "success",
						});
					}
				} catch { /* non-fatal */ }
			}
		}
	}

	/**
	 * 3:25 PM IST Intraday Auto-Square-Off:
	 * Finds all live picks with timeHorizon === "intraday" for today,
	 * fetches their latest market prices, and evaluates their final status:
	 *   - If returnPct >= 1.0 (or hitTarget): "target_hit"
	 *   - If returnPct <= -0.8 (or hitStoploss): "stoploss_hit"
	 *   - Otherwise: "expired" (closed at break-even)
	 */
	async squareOffIntradayPicks(): Promise<{ squaredOff: number; details: string[] }> {
		const today = todayIST();
		const liveIntradayPicks = await db
			.select()
			.from(dailyPicks)
			.where(
				and(
					eq(dailyPicks.status, "live"),
					eq(dailyPicks.timeHorizon, "intraday"),
				),
			);

		logger.info(`⚡ [PickOfTheDay] Squaring off ${liveIntradayPicks.length} live intraday picks for ${today}...`);
		const details: string[] = [];
		let squaredOff = 0;

		for (const pick of liveIntradayPicks) {
			try {
				const strategy = this.getStrategy(pick.category as PickCategory);
				let livePrice: number | null = null;
				let dayHigh: number | undefined;
				let dayLow: number | undefined;

				if (strategy.getLiveQuote) {
					const quote = await strategy.getLiveQuote(pick.instrumentId || pick.symbol || "", pick);
					if (quote) {
						livePrice = quote.price;
						dayHigh = quote.dayHigh;
						dayLow = quote.dayLow;
					}
				}
				if (livePrice == null) {
					livePrice = await strategy.getLivePrice(pick.instrumentId || pick.symbol || "", pick);
				}
				const recoPrice = Number.parseFloat(pick.recoPrice);
				const targetPrice = Number.parseFloat(pick.targetPrice);
				const stoplossPrice = Number.parseFloat(pick.stoplossPrice);
				const currentP = (livePrice != null && livePrice > 0) ? livePrice : Number.parseFloat(pick.currentPrice || pick.recoPrice);

				const isCreditStrategy = (pick.keyMetrics as any)?.isCreditStrategy === true ||
					(pick.category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);

				const returnPct = isCreditStrategy
					? Number.parseFloat((((recoPrice - currentP) / recoPrice) * 100).toFixed(2))
					: Number.parseFloat((((currentP - recoPrice) / recoPrice) * 100).toFixed(2));

				const hitTarget = isCreditStrategy
					? ((dayLow != null && dayLow <= targetPrice) || currentP <= targetPrice)
					: ((dayHigh != null && dayHigh >= targetPrice) || currentP >= targetPrice);

				const hitStoploss = isCreditStrategy
					? ((dayHigh != null && dayHigh >= stoplossPrice) || currentP >= stoplossPrice)
					: ((dayLow != null && dayLow <= stoplossPrice) || currentP <= stoplossPrice);

				let finalStatus: PickStatus = "expired";
				let exitPrice = currentP;

				if (hitStoploss && hitTarget) {
					finalStatus = "stoploss_hit";
					exitPrice = stoplossPrice;
				} else if (hitTarget) {
					finalStatus = "target_hit";
					exitPrice = isCreditStrategy ? Math.min(currentP, targetPrice) : Math.max(currentP, targetPrice);
				} else if (hitStoploss) {
					finalStatus = "stoploss_hit";
					exitPrice = isCreditStrategy ? Math.max(currentP, stoplossPrice) : Math.min(currentP, stoplossPrice);
				} else if (returnPct >= 1.0) {
					finalStatus = "target_hit";
					exitPrice = currentP;
				} else if (returnPct <= -0.8) {
					finalStatus = "stoploss_hit";
					exitPrice = currentP;
				}

				const finalReturnPct = isCreditStrategy
					? Number.parseFloat((((recoPrice - exitPrice) / recoPrice) * 100).toFixed(2))
					: Number.parseFloat((((exitPrice - recoPrice) / recoPrice) * 100).toFixed(2));

				await db
					.update(dailyPicks)
					.set({
						currentPrice: exitPrice.toString(),
						returnPct: finalReturnPct.toFixed(2),
						status: finalStatus,
						statusUpdatedAt: new Date(),
						daysHeld: 0,
						updatedAt: new Date(),
					})
					.where(eq(dailyPicks.id, pick.id));

				squaredOff++;
				const msg = `[AutoSquareOff] ${pick.symbol || pick.instrumentName}: ${pick.status} -> ${finalStatus} (Entry: ₹${recoPrice}, Exit: ₹${exitPrice}, P&L: ${finalReturnPct}%)`;
				details.push(msg);
				logger.info(`⚡ ${msg}`, {
					event: "INTRADAY_AUTO_SQUARE_OFF",
					pick_id: pick.id,
					symbol: pick.symbol,
					reco_price: recoPrice,
					exit_price: exitPrice,
					return_pct: finalReturnPct,
					status: finalStatus,
					hit_target: hitTarget,
					hit_stoploss: hitStoploss,
					timestamp: new Date().toISOString(),
				});
			} catch (err: any) {
				logger.error(`[AutoSquareOff] Failed for pick ${pick.id}:`, err?.message || err);
			}
		}

		if (squaredOff > 0) {
			void pickOutcomeAnalyzer.analyzeOutcomes(30).catch((e: Error) =>
				logger.warn(`[AutoSquareOff] Outcome analysis non-fatal error: ${e.message}`)
			);
			try {
				const redis = await this.getRedis();
				if (redis) {
					await redis.del("picks:live");
					await redis.del(LIVE_PICKS_CACHE_KEY);
					await redis.del(`picks:daily:${today}`);
				}
			} catch { /* non-fatal */ }
		}

		return { squaredOff, details };
	}

	/**
	 * Returns today's picks with Redis 24h cache.
	 * Cache key: `picks:daily:{YYYY-MM-DD}` (IST date).
	 * Cache TTL: 86400s (24h) — picks are stable for the full trading day.
	 * Falls back to DB read if Redis is unavailable.
	 */
	async getTodaysPicks(dateOverride?: string): Promise<DailyPickData[]> {
		const today = dateOverride ?? todayIST();
		const cacheKey = `picks:daily:${today}`;

		// If today is an NSE market holiday or weekend without a scheduled session,
		// do not serve holiday picks — clear any stale holiday cache and return empty array
		// so caller falls back to the most recent trading session
		if (!this.isNSESessionDay(today)) {
			try {
				const redis = await this.getRedis();
				if (redis) await redis.del(cacheKey);
			} catch { /* non-fatal */ }

			logger.info(
				`[PickService] getTodaysPicks() — ${today} is an NSE market holiday or non-trading day. Returning empty array for previous session fallback.`,
				{ event: "TODAY_PICKS_HOLIDAY_EMPTY", date: today },
			);
			return [];
		}

		// Cache read
		try {
			const redis = await this.getRedis();
			if (redis) {
				const cached = await redis.get(cacheKey);
				if (cached) {
					const parsed = JSON.parse(cached) as DailyPickData[];
					const hasValidIds = Array.isArray(parsed) && parsed.length > 0 && parsed.every((p) => p.id != null);
					if (hasValidIds) {
						logger.info("[PickService] getTodaysPicks Redis HIT", {
							event: "PICKS_CACHE_HIT", user_id: "system",
							date: today, latency_ms: 0, status: "success",
						});
						return parsed;
					}
					// Stale or incomplete cache without IDs — evict and fall through to DB
					await redis.del(cacheKey);
				}
			}
		} catch { /* cache miss is fine */ }

		// DB read
		const picks = await db
			.select()
			.from(dailyPicks)
			.where(eq(dailyPicks.recoDate, today))
			.orderBy(desc(dailyPicks.id));

		// Dedup guard: keep only the latest pick per (category, identifier)
		// For derivatives, identifier includes instrumentId / instrumentName to preserve distinct strategy calls
		const seen = new Map<string, (typeof picks)[0]>();
		for (const p of picks) {
			const identifier = (p.category === "derivatives"
				? (p.instrumentId || p.instrumentName || p.symbol || String(p.id ?? ""))
				: (p.symbol || p.instrumentName || String(p.id ?? ""))).trim().toLowerCase();
			const key = `${p.category}|||${identifier}`;
			if (!seen.has(key)) seen.set(key, p);
		}
		const result = Array.from(seen.values()).map((p) => this.transformPick(p));

		// Self-healing trigger: If today is a market session day, we are past the 8:45 AM IST window,
		// and fewer than MIN_PICKS_THRESHOLD exist, asynchronously trigger catchUpIfNeeded() to auto-generate picks.
		if (result.length < 4 && this.isNSESessionDay(today)) {
			const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
			const nowIST = new Date(Date.now() + IST_OFFSET_MS);
			const timeInMin = nowIST.getUTCHours() * 60 + nowIST.getUTCMinutes();
			if (timeInMin >= 525) { // 8:45 AM IST or later
				this.catchUpIfNeeded().catch((err) =>
					logger.error("[PickService] Async catchUpIfNeeded error in getTodaysPicks:", err instanceof Error ? err : new Error(String(err)))
				);
			}
		}

		// Cache write (24h TTL — auto-expires at midnight next day)
		if (result.length > 0) {
			try {
				const redis = await this.getRedis();
				if (redis) {
					await redis.setEx(cacheKey, 86400, JSON.stringify(result));
				}
			} catch { /* non-fatal */ }
		}

		return result;
	}

	/**
	 * Returns all live and post-horizon retained picks (through recommended horizon + 1 month)
	 * with Redis 4h cache. Cache key: `picks:live:v2` — refreshed every 4h or on pick updates.
	 */
	async getLivePicks(): Promise<DailyPickData[]> {
		const cacheKey = LIVE_PICKS_CACHE_KEY;

		// Cache read
		try {
			const redis = await this.getRedis();
			if (redis) {
				const cached = await redis.get(cacheKey);
				if (cached) {
					logger.info("[PickService] getLivePicks Redis HIT", {
						event: "LIVE_PICKS_CACHE_HIT", user_id: "system",
						latency_ms: 0, status: "success",
					});
					return JSON.parse(cached) as DailyPickData[];
				}
			}
		} catch { /* cache miss is fine */ }

		// DB read — retain live + expired/closed picks within (recommended horizon + 1 calendar month)
		const picks = await db
			.select()
			.from(dailyPicks)
			.where(
				and(
					inArray(dailyPicks.status, ["live", "expired", "target_hit", "stoploss_hit"]),
					sql`COALESCE(${dailyPicks.expiryDate}, ${dailyPicks.recoDate}) >= CURRENT_DATE - INTERVAL '35 days'`,
					sql`${dailyPicks.recoDate} >= CURRENT_DATE - INTERVAL '14 months'`,
				),
			)
			.orderBy(desc(dailyPicks.recoDate), desc(dailyPicks.id));

		// Dedup guard: keep only the latest pick per (category, identifier).
		const seen = new Map<string, (typeof picks)[0]>();
		for (const pick of picks) {
			const idKey = (pick.category === "derivatives"
				? (pick.instrumentId || pick.instrumentName || pick.symbol || String(pick.id ?? ""))
				: (pick.symbol || pick.instrumentName || String(pick.id ?? ""))).trim().toLowerCase();
			const key = `${pick.category}|||${idKey}`;
			if (!seen.has(key)) seen.set(key, pick); // already DESC by recoDate, id
		}

		const transformed = Array.from(seen.values())
			.map((p) => this.transformPick(p))
			.filter((p) => isWithinHorizonPlusOneMonth(p));

		// Surface active live picks first, then target_hit / expired / stoploss_hit within retention window
		const statusRank: Record<string, number> = {
			live: 0,
			target_hit: 1,
			expired: 2,
			stoploss_hit: 3,
		};
		const result = transformed.sort((a, b) => {
			const sr = (statusRank[a.status] ?? 4) - (statusRank[b.status] ?? 4);
			if (sr !== 0) return sr;
			return String(b.recoDate).localeCompare(String(a.recoDate));
		});

		// Cache write (4h TTL)
		try {
			const redis = await this.getRedis();
			if (redis) {
				await redis.setEx(cacheKey, 4 * 3600, JSON.stringify(result));
			}
		} catch { /* non-fatal */ }

		return result;
	}

	/**
	 * Explicitly purges POTD cached data across Redis / distributed cache keys.
	 */
	public async invalidatePicksCache(dateOverride?: string): Promise<void> {
		try {
			const redis = await this.getRedis();
			if (redis) {
				await redis.del("picks:live");
				await redis.del(LIVE_PICKS_CACHE_KEY);
				const today = dateOverride ?? todayIST();
				await redis.del(`picks:daily:${today}`);
				logger.info("[PickOfTheDay] Explicitly invalidated picks cache", {
					event: "PICKS_CACHE_INVALIDATED",
					status: "success",
				});
			}
		} catch {
			/* non-fatal */
		}
	}

	async getPickHistory(
		category?: PickCategory,
		limit: number = 50,
	): Promise<DailyPickData[]> {
		const t0 = Date.now();
		const conditions = [];
		if (category) {
			conditions.push(eq(dailyPicks.category, category));
		}

		const picks = await db
			.select()
			.from(dailyPicks)
			.where(conditions.length > 0 ? and(...conditions) : undefined)
			.orderBy(desc(dailyPicks.recoDate))
			.limit(limit);
		const result = picks.map((p) => this.transformPick(p));
		// PM-3 FIX: structured log for usage tracking and latency alerting
		logger.info("[PickOfTheDay] Pick history fetched", {
			event:      "PICK_HISTORY_FETCHED",
			user_id:    "SYSTEM",
			category:   category ?? "all",
			count:      result.length,
			limit,
			latency_ms: Date.now() - t0,
			status:     "success",
		});
		return result;
	}

	/**
	 * BUG-5 FIX: Replace full table scan with SQL aggregation.
	 * Previous implementation did `db.select().from(dailyPicks)` with no LIMIT,
	 * loading every row into Node memory. Called by 3 hot paths:
	 *   - GET /api/picks/stats (every advisor dashboard load)
	 *   - GET /api/admin/engines/health (every health check)
	 *   - POST /api/admin/engines/self-heal (every recovery attempt)
	 * With SQL aggregation, only a single aggregated row is returned from DB.
	 */
	async getPerformanceStats(): Promise<{
		totalPicks: number;
		livePicks: number;
		targetHits: number;
		stoplossHits: number;
		expired: number;
		hitRate: number;
		avgReturn: number;
		byCategory: Record<string, { total: number; hits: number; hitRate: number; avgReturn: number }>;
	}> {
		// Single aggregation query: totals + per-status counts (no varchar casting in SQL)
		const aggRes = await db.execute(sql`
			SELECT
				COUNT(*)::int                                                          AS total_picks,
				COUNT(*) FILTER (WHERE status = 'live')::int                           AS live_picks,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int                     AS target_hits,
				COUNT(*) FILTER (WHERE status = 'stoploss_hit')::int                   AS stoploss_hits,
				COUNT(*) FILTER (WHERE status = 'expired')::int                        AS expired_count,
				COUNT(*) FILTER (WHERE status <> 'live')::int                          AS total_closed
			FROM daily_picks
		`) as any;

		const r = ((aggRes?.rows ?? aggRes) as any[])[0] ?? {};
		const totalPicks   = Number(r.total_picks   ?? 0);
		const livePicks    = Number(r.live_picks     ?? 0);
		const targetHits   = Number(r.target_hits    ?? 0);
		const stoplossHits = Number(r.stoploss_hits  ?? 0);
		const expiredCount = Number(r.expired_count  ?? 0);
		const totalClosed  = Number(r.total_closed   ?? 0);

		if (totalPicks === 0) {
			return { totalPicks: 0, livePicks: 0, targetHits: 0, stoplossHits: 0,
				expired: 0, hitRate: 0, avgReturn: 0, byCategory: {} };
		}

		// Per-category counts query (clean int aggregations)
		const catRows = await db.execute(sql`
			SELECT
				category,
				COUNT(*) FILTER (WHERE status <> 'live')::int                          AS total,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int                     AS hits
			FROM daily_picks
			GROUP BY category
		`) as any;

		// Fetch closed returns safely to parse in JS
		const returnRows = await db.execute(sql`
			SELECT category, return_pct
			FROM daily_picks
			WHERE status <> 'live'
			  AND return_pct IS NOT NULL
		`) as any;

		let totalReturnSum = 0;
		let totalReturnCount = 0;
		const catReturnMap: Record<string, { sum: number; count: number }> = {};

		for (const row of ((returnRows.rows ?? returnRows) as any[])) {
			const cleaned = String(row.return_pct ?? "").replace(/[% ,+]/g, "").trim();
			const val = Number.parseFloat(cleaned);
			if (Number.isFinite(val)) {
				totalReturnSum += val;
				totalReturnCount += 1;
				if (!catReturnMap[row.category]) {
					catReturnMap[row.category] = { sum: 0, count: 0 };
				}
				catReturnMap[row.category].sum += val;
				catReturnMap[row.category].count += 1;
			}
		}

		const avgReturn = totalReturnCount > 0 ? Number((totalReturnSum / totalReturnCount).toFixed(2)) : 0;
		const hitRate   = totalClosed > 0 ? Number(((targetHits / totalClosed) * 100).toFixed(2)) : 0;

		const byCategory: Record<string, { total: number; hits: number; hitRate: number; avgReturn: number }> = {};
		for (const row of ((catRows.rows ?? catRows) as any[])) {
			const total = Number(row.total ?? 0);
			const hits  = Number(row.hits  ?? 0);
			const catStats = catReturnMap[row.category];
			const catAvg = catStats && catStats.count > 0 ? Number((catStats.sum / catStats.count).toFixed(2)) : 0;
			byCategory[row.category] = {
				total,
				hits,
				hitRate:   total > 0 ? Number(((hits / total) * 100).toFixed(2)) : 0,
				avgReturn: catAvg,
			};
		}

		return { totalPicks, livePicks, targetHits, stoplossHits,
			expired: expiredCount, hitRate, avgReturn, byCategory };
	}

	async updatePickStatuses(): Promise<PickUpdateResult> {
		const result = await this.refreshLivePicks();

		// ── Fix 8: Weekly pick outcome feedback loop ─────────────────────────────
		// Every Sunday, run a 90-day outcome analysis to compute per-signal lift
		// scores. Non-blocking — runs in the background after EOD price sync.
		// Results are logged to the advisory audit trail for human review.
		const today = new Date();
		if (today.getDay() === 0) { // 0 = Sunday
			void pickOutcomeAnalyzer.analyzeOutcomes(90).catch((err) =>
				logger.warn(
					`[PickOfTheDay] Weekly outcome analysis failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`,
				),
			);
		}

		return result;
	}

	async getRecentlyPickedIds(category: PickCategory): Promise<Set<string>> {
		const cutoff = new Date();
		cutoff.setDate(cutoff.getDate() - 30); // 30 days lookback to prevent monthly repetition
		const cutoffDate = cutoff.toISOString().split("T")[0];

		const recent = await db
			.select({
				instrumentId: dailyPicks.instrumentId,
				symbol: dailyPicks.symbol,
				instrumentName: dailyPicks.instrumentName,
				isin: dailyPicks.isin,
			})
			.from(dailyPicks)
			.where(
				and(
					eq(dailyPicks.category, category),
					or(
						gte(dailyPicks.recoDate, cutoffDate),
						eq(dailyPicks.status, "live"),
					),
				),
			);

		const ids = new Set<string>();
		const addId = (val?: string | null) => {
			if (!val) return;
			const trimmed = val.trim();
			if (!trimmed) return;
			ids.add(trimmed);
			ids.add(trimmed.toLowerCase());
			ids.add(trimmed.toUpperCase());
		};

		recent.forEach((r) => {
			addId(r.instrumentId);
			addId(r.symbol);
			addId(r.instrumentName);
			addId(r.isin);
		});

		// ── Fix J: Cross-sector same-day symbol dedup ─────────────────────────
		// For listed_stocks: also exclude any symbol/name already picked TODAY in ANY
		// other broad sector (prevents RELIANCE appearing in both Energy + Conglomerate).
		if (category === "listed_stocks") {
			const today = todayIST();
			const todayAllStock = await db
				.select({
					instrumentId: dailyPicks.instrumentId,
					symbol: dailyPicks.symbol,
					instrumentName: dailyPicks.instrumentName,
					isin: dailyPicks.isin,
				})
				.from(dailyPicks)
				.where(
					and(
						eq(dailyPicks.category, "listed_stocks"),
						eq(dailyPicks.recoDate, today),
					),
				);
			todayAllStock.forEach((r) => {
				addId(r.instrumentId);
				addId(r.symbol);
				addId(r.instrumentName);
				addId(r.isin);
			});
		}

		return ids;
	}

	async generateRationale(params: RationaleParams): Promise<string> {
		// Single-pass fast AI call (uses OPTIMIZED speed chain so healthy fast providers respond in <1.5s)
		// with hard 4.5s deadline and instant deterministic fallback (avoids 10.5s retry stalls).
		try {
			const { AICapability } = await import("./ai-service");
			const prompt = this.buildRationalePrompt(params);
			const category = params.category || "stocks";
			const runPromptPromise = unifiedAIRecommendationEngine.runPrompt<string>({
				prompt,
				category,
				capability: AICapability.OPTIMIZED,
				responseParser: (text: string) => text,
				fallback: () => this.generateFallbackRationale(params),
			});
			const { result } = await Promise.race([
				runPromptPromise,
				new Promise<{ result: string; modelUsed: any; cacheHit: boolean }>((_, reject) =>
					setTimeout(() => reject(new Error("AI rationale generation timeout (4500ms)")), 4500),
				),
			]);
			const rawResult = result || this.generateFallbackRationale(params);
			const resultStr =
				typeof rawResult === "string" ? rawResult : JSON.stringify(rawResult);
			return this.extractRationaleText(resultStr);
		} catch (error) {
			const errorMsg = error instanceof Error ? error.message : String(error);
			logger.warn(
				`[PickOfTheDay] AI rationale fast-fallback (${errorMsg}) — using deterministic institutional rationale`,
				{ event: "AI_RATIONALE_FALLBACK", attempt: 1, error: errorMsg, retryable: false },
			);
			return this.generateFallbackRationale(params);
		}
	}

	private buildRationalePrompt(params: RationaleParams): string {
		const currentPrice = params.currentPrice ?? 0;
		const targetPrice = params.targetPrice ?? 0;
		const isCredit = (params.metrics as any)?.isCreditStrategy === true ||
			(params.category === "derivatives" && targetPrice < currentPrice && currentPrice > 0);
		const upside = isCredit
			? Math.round(((currentPrice - targetPrice) / currentPrice) * 100)
			: (currentPrice > 0 ? Math.round((targetPrice / currentPrice - 1) * 100) : 0);
		const targetLabel = isCredit ? `${upside}% profit target on theta/premium decay` : `${upside}% upside`;

		return `Generate a structured investment rationale for today's pick.
Return ONLY valid JSON — no markdown, no extra text.

Product: ${params.name}
Category: ${params.category}
Current Price: ₹${currentPrice}
Target Price: ₹${targetPrice} (${targetLabel})
Metrics: ${JSON.stringify(params.metrics || {})}

Respond with this exact JSON schema:
{
  "rationale": "<2-sentence buy thesis — the advisor's headline take>",
  "buyThesis": "<1-2 sentences on the primary investment case>",
  "keyRisks": ["<risk 1>", "<risk 2>"],
  "catalysts": ["<catalyst 1>", "<catalyst 2>"],
  "timeHorizonRationale": "<why this is a short/medium/long term pick>"
}

Rules: Be specific. No generic phrases. Risk disclosure tone. Max 20 words per list item.`;
	}

	private generateFallbackRationale(params: RationaleParams): string {
		const currentPrice = params.currentPrice ?? 0;
		const targetPrice = params.targetPrice ?? 0;
		const isCredit = (params.metrics as any)?.isCreditStrategy === true ||
			(params.category === "derivatives" && targetPrice < currentPrice && currentPrice > 0);
		const upside = isCredit
			? Math.round(((currentPrice - targetPrice) / currentPrice) * 100)
			: (currentPrice > 0 ? Math.round((targetPrice / currentPrice - 1) * 100) : 0);

		let text = "";
		if (params.category === "derivatives") {
			const legs = (params.metrics as any)?.legs;
			const legsSummary = Array.isArray(legs)
				? legs.map((l: any) => `${String(l.action).toUpperCase()} ${l.quantity ?? 1}x ${l.type} @${l.strikePrice}`).join(" | ")
				: "";
			const stratType = isCredit ? "Option Seller (Credit Strategy)" : "Option Buyer (Debit Strategy)";
			const legsText = legsSummary ? ` Strategy Legs: ${legsSummary}.` : "";
			text = `${params.name} is selected under institutional ${stratType} framework based on implied volatility alignment (${(params.metrics as any)?.iv ?? 18}%) and favorable risk-reward.${legsText} Target profit is ${upside}% with systematic stop-loss and predefined risk boundaries.`;
		} else if (params.category === "commodities") {
			const exchange = (params.metrics as any)?.exchange ?? "MCX";
			const deliveryCenter = (params.metrics as any)?.deliveryCenter ? ` Delivery / Mandi center: ${(params.metrics as any)?.deliveryCenter}.` : "";
			const macroImplication = (params.metrics as any)?.macroImplication ? ` Macro catalyst: ${(params.metrics as any)?.macroImplication}` : "";
			text = `${params.name} (${exchange}) is selected as today's institutional commodity pick under our multi-exchange quantitative framework. Favorable momentum, technical trend alignment, and supply-demand fundamentals indicate an expected upside target of ${upside}% with strict 2:1 risk-reward discipline.${deliveryCenter}${macroImplication}`;
		} else {
			text = `${params.name} is selected as today's top pick based on strong fundamentals and a potential upside of ${upside}% from current levels. The technical outlook remains positive with favorable risk-reward indicators.`;
		}

		return `${text}\n\n---\n*${FaspAiGuardrailService.MANDATORY_DISCLAIMER}*`;
	}

	private extractRationaleText(raw: unknown): string {
		// Guard: coerce non-string inputs (e.g. AI engine returning object) to string
		const rawStr = typeof raw === "string" ? raw : JSON.stringify(raw) ?? "";
		const text = rawStr
			.replace(/^```[\w]*\n?/gm, "")
			.replace(/```$/gm, "")
			.trim();
		if (text.startsWith("{")) {
			try {
				const parsed = JSON.parse(text);
				// ── Fix E: cache structured fields for advisor dashboard ──────────
				const rationaleValue =
					parsed.rationale ??
					parsed.investmentRationale ??
					parsed.investment_rationale ??
					parsed.content ??
					parsed.recommendation ??
					parsed.summary ??
					parsed.description ??
					parsed.text ??
					parsed.analysis ??
					null;
				const rationaleStr = (rationaleValue !== null ? String(rationaleValue) : text).trim();
				// Store structured advisory note keyed by rationale text (M-06: LRU cap at 500)
				if (parsed.buyThesis || parsed.keyRisks || parsed.catalysts) {
					if (_structuredRationaleCache.size >= 500) {
						const firstKey = _structuredRationaleCache.keys().next().value;
						if (firstKey !== undefined) _structuredRationaleCache.delete(firstKey);
					}
					_structuredRationaleCache.set(rationaleStr, {
						buyThesis: parsed.buyThesis ?? rationaleStr,
						keyRisks: Array.isArray(parsed.keyRisks) ? parsed.keyRisks : [],
						catalysts: Array.isArray(parsed.catalysts) ? parsed.catalysts : [],
						timeHorizonRationale: parsed.timeHorizonRationale ?? "",
					});
				}
				const { sanitized } = faspGroundingService.sanitizeAndValidateCompliance(rationaleStr);
				return sanitized;
			} catch {
				const { sanitized } = faspGroundingService.sanitizeAndValidateCompliance(text);
				return sanitized;
			}
		}
		const { sanitized } = faspGroundingService.sanitizeAndValidateCompliance(text);
		return sanitized;
	}

	/** Fix E: Returns structured rationale for a pick (if AI returned one). */
	public getStructuredRationale(rationaleText: string): {
		buyThesis: string;
		keyRisks: string[];
		catalysts: string[];
		timeHorizonRationale: string;
	} | null {
		return _structuredRationaleCache.get(rationaleText) ?? null;
	}

	/**
	 * Normalise timeHorizon values to canonical set: intraday | ultra_short_term | short_term | medium_term | long_term
	 * Handles legacy values (short, medium, long, ultra_short, null, undefined).
	 */
	private normaliseHorizon(raw?: string | null): string {
		if (!raw) return "medium_term";
		const map: Record<string, string> = {
			intraday:         "intraday",
			ultra_short_term: "ultra_short_term",
			ultra_short:      "ultra_short_term",
			short_term:       "short_term",
			short:            "short_term",
			medium_term:      "medium_term",
			medium:           "medium_term",
			long_term:        "long_term",
			long:             "long_term",
		};
		return map[raw.toLowerCase().trim()] ?? "medium_term";
	}

	private async savePick(pick: DailyPickData): Promise<void> {
		// Idempotent upsert: check if this pick already exists for today & category
		const matchConditions = [
			eq(dailyPicks.category, pick.category),
			eq(dailyPicks.recoDate, pick.recoDate),
		];

		const identityOrs = [eq(dailyPicks.instrumentName, pick.instrumentName)];
		if (pick.instrumentId) identityOrs.push(eq(dailyPicks.instrumentId, pick.instrumentId));
		// For single-instrument categories (e.g. 1 pick per stock/MF per day), symbol match prevents duplicate recommendations.
		// For derivatives, multiple calls can exist on the same underlying (e.g. Intraday vs Weekly on NIFTY) with distinct instrumentId/instrumentName.
		if (pick.category !== "derivatives" && pick.symbol) {
			identityOrs.push(eq(dailyPicks.symbol, pick.symbol));
		}

		const existing = await db
			.select({ id: dailyPicks.id })
			.from(dailyPicks)
			.where(and(...matchConditions, or(...identityOrs)))
			.limit(1);

		if (existing.length > 0) {
			pick.id = existing[0].id;
			// Update the existing pick in place (e.g. attaching pdfUrl or fresh metrics)
			await db
				.update(dailyPicks)
				.set({
					instrumentId: pick.instrumentId ?? null,
					instrumentName: pick.instrumentName,
					isin: pick.isin ?? null,
					symbol: pick.symbol ?? null,
					market: pick.market ?? null,
					exchange: pick.exchange ?? null,
					recoPrice: pick.recoPrice.toString(),
					targetPrice: pick.targetPrice.toString(),
					stoplossPrice: pick.stoplossPrice.toString(),
					currentPrice: (pick.currentPrice ?? pick.recoPrice).toString(),
					status: pick.status,
					expiryDate: pick.expiryDate,
					rationale: pick.rationale,
					riskLevel: pick.riskLevel,
					suitableFor: pick.suitableFor ?? ["Balanced"],
					keyMetrics: pick.keyMetrics ?? {},
					timeHorizon: this.normaliseHorizon(pick.timeHorizon),
					confidenceScore: pick.confidenceScore ?? 70,
					sectorCategory: pick.sectorCategory ?? null,
					scoringVersion: pick.scoringVersion ?? "1.0.0",
					scoringBreakdown: pick.scoringBreakdown ?? (pick.keyMetrics as any)?.scoreBreakdown ?? (pick.keyMetrics as any)?.scoringBreakdown ?? null,
					riskScore: pick.riskScore ?? null,
					engineVersion: pick.engineVersion ?? "FASP-AI-v2.0",
					calculationTimestamp: pick.calculationTimestamp ?? new Date(),
					updatedAt: new Date(),
				})
				.where(eq(dailyPicks.id, existing[0].id));
			return;
		}

		const [inserted] = await db
			.insert(dailyPicks)
			.values({
				category: pick.category,
				instrumentId: pick.instrumentId ?? null,
				instrumentName: pick.instrumentName,
				isin: pick.isin ?? null,
				symbol: pick.symbol ?? null,
				market: pick.market ?? null,
				exchange: pick.exchange ?? null,
				recoDate: pick.recoDate,
				recoPrice: pick.recoPrice.toString(),
				targetPrice: pick.targetPrice.toString(),
				stoplossPrice: pick.stoplossPrice.toString(),
				currentPrice: (pick.currentPrice ?? pick.recoPrice).toString(),
				status: pick.status,
				expiryDate: pick.expiryDate,
				rationale: pick.rationale,
				riskLevel: pick.riskLevel,
				suitableFor: pick.suitableFor ?? ["Balanced"],
				keyMetrics: pick.keyMetrics ?? {},
				timeHorizon: this.normaliseHorizon(pick.timeHorizon),
				confidenceScore: pick.confidenceScore ?? 70,
				sectorCategory: pick.sectorCategory ?? null,
				scoringVersion: pick.scoringVersion ?? "1.0.0",
				scoringBreakdown: pick.scoringBreakdown ?? (pick.keyMetrics as any)?.scoreBreakdown ?? (pick.keyMetrics as any)?.scoringBreakdown ?? null,
				riskScore: pick.riskScore ?? null,
				engineVersion: pick.engineVersion ?? "FASP-AI-v2.0",
				calculationTimestamp: pick.calculationTimestamp ?? new Date(),
				entryPriceGolden: (pick.entryPriceGolden ?? pick.recoPrice).toString(),
				generatedBy: "ai",
				updatedAt: new Date(),
			})
			.onConflictDoNothing()
			.returning({ id: dailyPicks.id });

		if (inserted?.id) {
			pick.id = inserted.id;
		} else {
			const recheck = await db
				.select({ id: dailyPicks.id })
				.from(dailyPicks)
				.where(and(...matchConditions, or(...identityOrs)))
				.limit(1);
			if (recheck[0]?.id) {
				pick.id = recheck[0].id;
			}
		}
	}


	private async notifyWatchlistSubscribers(
		pick: typeof dailyPicks.$inferSelect,
		newStatus: PickStatus,
		currentPrice: number,
		returnPct: number,
	): Promise<void> {
		try {
			const subscribers = await db
				.select({ userId: pickWatchlist.userId })
				.from(pickWatchlist)
				.where(eq(pickWatchlist.pickId, pick.id));
			if (subscribers.length === 0) return;

			const title = `${newStatus.toUpperCase()}: ${pick.instrumentName}`;
			const message = `${pick.instrumentName} has hit its ${newStatus.replace("_", " ")} at ₹${currentPrice.toLocaleString()} with a ${returnPct.toFixed(1)}% return.`;

			// BUG-7 FIX: Replace serial per-subscriber INSERTs with a single batched INSERT.
			// Old code: 1 round-trip per subscriber → 200 subscribers = 200 sequential DB writes
			// at 4 PM EOD, blocking the whole refresh loop.
			const notificationValues = subscribers.map((sub) => ({
				userId:     sub.userId,
				type:       (newStatus === "target_hit" ? "info" : "alert") as "info" | "alert",
				title,
				message,
				actionUrl:  "/agent/picks",
				priority:   (newStatus === "stoploss_hit" ? "high" : "medium") as "high" | "medium",
			}));
			await db.insert(userNotifications).values(notificationValues);
		} catch (error) {
			logger.error(`[PickOfTheDay] Notification failure:`, error instanceof Error ? error : new Error(String(error)));
		}
	}

	private transformPick(pick: typeof dailyPicks.$inferSelect): DailyPickData {
		const rawMetrics = (pick.keyMetrics as any) || {};
		const suggestedAllocation =
			rawMetrics.suggestedAllocation != null
				? Number.parseFloat(rawMetrics.suggestedAllocation)
				: calculateSuggestedAllocation(
						pick.category,
						pick.riskLevel || "medium",
						pick.confidenceScore || 70,
						rawMetrics,
					);

		const engineVersion = pick.engineVersion ?? (rawMetrics.engine_version as string | undefined) ?? "FASP-AI-v2.0";
		const calculationTimestamp = pick.calculationTimestamp ?? (rawMetrics.calculation_timestamp ? new Date(rawMetrics.calculation_timestamp) : (pick.createdAt ?? new Date()));

		const keyMetrics = {
			...rawMetrics,
			suggestedAllocation,
			engine_version: engineVersion,
			calculation_timestamp: calculationTimestamp instanceof Date ? calculationTimestamp.toISOString() : String(calculationTimestamp),
		};

		let instrumentName = pick.instrumentName;
		let symbol = pick.symbol ?? undefined;
		let isin = pick.isin ?? undefined;
		const canonical = resolveCanonicalEquityIdentity({
			isin: pick.isin,
			symbol: pick.symbol,
			name: pick.instrumentName,
		});
		if (canonical) {
			instrumentName = canonical.name;
			symbol = canonical.symbol;
			if (!isin || canonical.isin) {
				isin = canonical.isin;
			}
		}

		// Granules ISIN correction & price anomaly guard (prevent Grasim ~₹2882 typo)
		const symUpper = symbol?.toUpperCase() ?? pick.symbol?.toUpperCase();
		let recoPrice = Number.parseFloat(pick.recoPrice);
		let targetPrice = Number.parseFloat(pick.targetPrice);
		let stoplossPrice = Number.parseFloat(pick.stoplossPrice);
		let currentPrice = pick.currentPrice
			? Number.parseFloat(pick.currentPrice)
			: undefined;
		let returnPct = pick.returnPct ? Number.parseFloat(pick.returnPct) : undefined;
		let status = pick.status;

		if (symUpper === "GRANULES") {
			isin = "INE101D01020";
			if (currentPrice && currentPrice > 2000) {
				currentPrice = 836;
			}
			if (recoPrice > 2000) {
				recoPrice = 836;
				targetPrice = 920;
				stoplossPrice = 795;
				returnPct = 0;
				if (status === "target_hit" || status === "stoploss_hit") {
					status = "live";
				}
			}
		}

		return {
			id: pick.id,
			category: pick.category,
			instrumentId: pick.instrumentId ?? undefined,
			instrumentName,
			isin,
			symbol,
			market: pick.market ?? undefined,
			exchange: pick.exchange ?? undefined,
			recoDate: pick.recoDate,
			recoPrice,
			targetPrice,
			stoplossPrice,
			currentPrice,
			status,
			expiryDate: pick.expiryDate,
			returnPct,
			daysHeld: pick.daysHeld ?? undefined,
			rationale: pick.rationale,
			riskLevel: pick.riskLevel || "medium",
			suitableFor: pick.suitableFor || [],
			keyMetrics,
			timeHorizon: pick.timeHorizon || "medium_term",
			confidenceScore: pick.confidenceScore || 70,
			sectorCategory: pick.sectorCategory ?? undefined,
			scoringBreakdown: pick.scoringBreakdown as ScoreBreakdown | undefined,
			riskScore: pick.riskScore ?? undefined,
			engineVersion,
			calculationTimestamp: calculationTimestamp instanceof Date ? calculationTimestamp : new Date(calculationTimestamp),
			entryPriceGolden: pick.entryPriceGolden ? Number.parseFloat(pick.entryPriceGolden) : undefined,
			macroRegimeId: pick.macroRegimeId ?? undefined,
			updatedAt: pick.updatedAt ?? undefined,
			statusUpdatedAt: pick.statusUpdatedAt ?? undefined,
		};
	}

	async getMostRecentPicks(): Promise<DailyPickData[]> {
		const distinctDates = await db
			.selectDistinct({ recoDate: dailyPicks.recoDate })
			.from(dailyPicks)
			.where(
				and(
					eq(dailyPicks.status, "live"),
					gte(dailyPicks.expiryDate, sql`CURRENT_DATE`),
				),
			)
			.orderBy(desc(dailyPicks.recoDate))
			.limit(10);

		// Find the first date in descending order that was an actual NSE trading or special session day
		const validDateRow = distinctDates.find(
			(d) => d.recoDate && this.isNSESessionDay(d.recoDate),
		);
		const recoDate = validDateRow?.recoDate || distinctDates[0]?.recoDate;
		if (!recoDate) return [];
		const picks = await db
			.select()
			.from(dailyPicks)
			.where(
				and(
					eq(dailyPicks.recoDate, recoDate),
					eq(dailyPicks.status, "live"),
					gte(dailyPicks.expiryDate, sql`CURRENT_DATE`),
				),
			)
			.orderBy(desc(dailyPicks.id));

		// Dedup guard: keep only the latest pick per (category, identifier)
		// For derivatives, identifier includes instrumentId / instrumentName to preserve distinct strategy calls
		const seen = new Map<string, (typeof picks)[0]>();
		for (const p of picks) {
			const identifier = (p.category === "derivatives"
				? (p.instrumentId || p.instrumentName || p.symbol || String(p.id ?? ""))
				: (p.symbol || p.instrumentName || String(p.id ?? ""))).trim().toLowerCase();
			const key = `${p.category}|||${identifier}`;
			if (!seen.has(key)) seen.set(key, p);
		}
		return Array.from(seen.values()).map((p) => this.transformPick(p));
	}

	/**
	 * Returns true if the given IST date is a market trading day (weekday + no NSE holiday).
	 * Date is expressed as YYYY-MM-DD string in IST.
	 */
	private isNSETradingDay(istDateStr: string): boolean {
		try {
			return marketHolidayService.isTradingDay(istDateStr, "NSE");
		} catch {
			// If holiday service fails for any reason, default to true (safe fallback)
			return true;
		}
	}

	private hasNSESpecialSession(istDateStr: string): boolean {
		try {
			return marketHolidayService.hasSpecialSession(istDateStr, "NSE");
		} catch {
			return false;
		}
	}

	private isNSESessionDay(istDateStr: string): boolean {
		return this.isNSETradingDay(istDateStr) || this.hasNSESpecialSession(istDateStr);
	}

	async startDailyScheduler(): Promise<void> {
		await this.catchUpIfNeeded();

		/**
		 * Returns milliseconds from now until the next occurrence of [hour]:[minute] IST.
		 * If that time has already passed today, it targets tomorrow.
		 */
		function msUntilIst(hour: number, minute = 0): number {
			// Compute IST offset: UTC+5:30 = 330 minutes
			const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
			const nowUtcMs = Date.now();
			const nowIstMs = nowUtcMs + IST_OFFSET_MS;

			// Build target time in IST as a UTC timestamp
			const nowIstDate = new Date(nowIstMs);

			// Recalculate properly: target in UTC = IST target - 5h30m
			const targetHourUtc = hour - 5;
			const targetMinUtc = minute - 30;
			const borrowHour = targetMinUtc < 0 ? 1 : 0;
			const finalMinUtc = targetMinUtc < 0 ? targetMinUtc + 60 : targetMinUtc;
			const finalHourUtc = targetHourUtc - borrowHour;

			const targetDate = new Date(
				Date.UTC(
					nowIstDate.getUTCFullYear(),
					nowIstDate.getUTCMonth(),
					nowIstDate.getUTCDate(),
					finalHourUtc,
					finalMinUtc,
					0,
					0,
				),
			);

			// If the target has already passed today (UTC), push to tomorrow
			if (targetDate.getTime() <= nowUtcMs) {
				targetDate.setUTCDate(targetDate.getUTCDate() + 1);
			}

			return targetDate.getTime() - nowUtcMs;
		}

		// ── 9:20 AM IST ── Generate fresh daily picks.
		// Deliberately fires AFTER the NSE pre-open session (9:00–9:15 AM) closes
		// and normal trading has settled for ~5 minutes, so recoPrice reflects
		// actual traded prices rather than indicative pre-open quotes.
		const scheduleNextGeneration = () => {
			const delayMs = msUntilIst(9, 20);
			logger.info(
				`📅 [PickOfTheDay] Next generation scheduled in ${Math.round(delayMs / 60000)} min (9:20 AM IST — post pre-open)`,
			);
			setTimeout(() => {
				const todayStr = todayIST();
				if (this.isNSESessionDay(todayStr)) {
					logger.info(`📅 [PickOfTheDay] Market is open today (${todayStr}). Generating picks...`);
					this.generateDailyPicks().catch((err) =>
						logger.error("[PickOfTheDay] 9AM generation error:", err instanceof Error ? err : new Error(String(err))),
					);
				} else {
					logger.info(`📅 [PickOfTheDay] Market is CLOSED today (${todayStr}) — skipping pick generation.`);
				}
				// Schedule the next day's generation
				scheduleNextGeneration();
			}, delayMs);
		};
		scheduleNextGeneration();

		// ── Special Session Scheduler (e.g. Muhurat Trading on Diwali) ──
		const scheduleSpecialSessionGeneration = () => {
			const todayStr = todayIST();
			const specialSession = marketHolidayService.getSpecialSession(todayStr, "NSE");
			if (specialSession) {
				const [startH, startM] = specialSession.startTime.split(":").map(Number);
				// Schedule 30 mins before special session start (e.g. 17:45 IST for 18:15 IST session)
				let genHour = startH;
				let genMin = startM - 30;
				if (genMin < 0) {
					genHour -= 1;
					genMin += 60;
				}
				const delayMs = msUntilIst(genHour, genMin);
				logger.info(
					`📅 [PickOfTheDay] Special session (${specialSession.name}) detected on ${todayStr}! Scheduling pick generation in ${Math.round(delayMs / 60000)} min (${genHour.toString().padStart(2, "0")}:${genMin.toString().padStart(2, "0")} IST).`,
				);
				setTimeout(() => {
					logger.info(`✨ [PickOfTheDay] Special session pick generation firing for ${specialSession.name}...`);
					this.generateDailyPicks().catch((err) =>
						logger.error("[PickOfTheDay] Special session generation error:", err instanceof Error ? err : new Error(String(err))),
					);
				}, delayMs);
			}
		};
		scheduleSpecialSessionGeneration();

		// ── 4:00 PM IST ── Refresh live prices after market close (market days only)
		const scheduleEODRefresh = () => {
			const delayMs = msUntilIst(16, 0);
			setTimeout(() => {
				if (this.isNSESessionDay(todayIST())) {
					this.refreshLivePicks().catch((err) =>
						logger.error("[PickOfTheDay] 4PM refresh error:", err instanceof Error ? err : new Error(String(err))),
					);
				}
				scheduleEODRefresh();
			}, delayMs);
		};
		scheduleEODRefresh();

		// ── 11:00 AM IST ── Early-morning price refresh (Fix 4: catches opening volatility)
		const scheduleMorningRefresh = () => {
			const delayMs = msUntilIst(11, 0);
			setTimeout(() => {
				if (this.isNSESessionDay(todayIST())) {
					this.refreshLivePicks().catch((err) =>
						logger.error("[PickOfTheDay] 11AM refresh error:", err instanceof Error ? err : new Error(String(err))),
					);
				}
				scheduleMorningRefresh();
			}, delayMs);
		};
		scheduleMorningRefresh();

		// ── 12:30 PM IST ── Mid-day price refresh (market days only)
		const scheduleMidDayRefresh = () => {
			const delayMs = msUntilIst(12, 30);
			setTimeout(() => {
				if (this.isNSESessionDay(todayIST())) {
					this.refreshLivePicks().catch((err) =>
						logger.error("[PickOfTheDay] 12:30PM refresh error:", err instanceof Error ? err : new Error(String(err))),
					);
				}
				scheduleMidDayRefresh();
			}, delayMs);
		};
		scheduleMidDayRefresh();

		// ── 2:30 PM IST ── Mid-afternoon price refresh (market days only)
		const scheduleMidAfternoonRefresh = () => {
			const delayMs = msUntilIst(14, 30);
			setTimeout(() => {
				if (this.isNSESessionDay(todayIST())) {
					this.refreshLivePicks().catch((err) =>
						logger.error("[PickOfTheDay] 2:30PM refresh error:", err instanceof Error ? err : new Error(String(err))),
					);
				}
				scheduleMidAfternoonRefresh();
			}, delayMs);
		};
		scheduleMidAfternoonRefresh();

		// ── 3:25 PM IST ── Intraday Auto-Square-Off (NSE trading days only)
		// Squares off all open intraday calls 5 minutes before normal market close (3:30 PM),
		// matching SEBI/broker auto-square-off discipline.
		const scheduleIntradaySquareOff = () => {
			const delayMs = msUntilIst(15, 25);
			logger.info(
				`📅 [PickOfTheDay] Intraday auto-square-off scheduled in ${Math.round(delayMs / 60000)} min (3:25 PM IST)`,
			);
			setTimeout(() => {
				if (this.isNSESessionDay(todayIST())) {
					logger.info(`⚡ [PickOfTheDay] Executing 3:25 PM IST Intraday Auto-Square-Off...`);
					this.squareOffIntradayPicks().catch((err) =>
						logger.error("[PickOfTheDay] 3:25PM Intraday square-off error:", err instanceof Error ? err : new Error(String(err))),
					);
				}
				scheduleIntradaySquareOff();
			}, delayMs);
		};
		scheduleIntradaySquareOff();

		// ── Market Hours Live Heartbeat (every 60s between 9:15 AM and 3:30 PM IST) ──
		const MARKET_HOURS_MONITOR_INTERVAL_MS = 60 * 1000;
		setInterval(async () => {
			try {
				const now = new Date(Date.now() + 5.5 * 3600 * 1000);
				const hours = now.getUTCHours();
				const minutes = now.getUTCMinutes();
				const timeVal = hours * 60 + minutes;
				// Active market window: 9:15 AM (555m) to 3:30 PM (930m) IST
				const isMarketHours = timeVal >= 555 && timeVal <= 930;
				if (isMarketHours && this.isNSESessionDay(todayIST())) {
					// Sync prices for all live picks during active exchange hours
					const liveCount = await db
						.select({ count: sql<number>`COUNT(*)` })
						.from(dailyPicks)
						.where(eq(dailyPicks.status, "live"));
					if (Number(liveCount[0]?.count || 0) > 0) {
						logger.info(`⚡ [PickOfTheDay] Market heartbeat: syncing live quotes for ${liveCount[0].count} active picks...`);
						await this.refreshLivePicks();
					}
				}
			} catch (heartbeatErr) {
				// Non-fatal background monitor
			}
		}, MARKET_HOURS_MONITOR_INTERVAL_MS);

		logger.info(
			`📅 [PickOfTheDay] Market-aware scheduler started: Gen@9:20AM, Refresh@11AM+12:30PM+2:30PM, SquareOff@3:25PM, EOD@4:00PM IST`,
		);

		// ── Auto-heal: every 6 hours ── Catch any generation failures silently
		// If picks are still below threshold mid-day (e.g. strategy failed at 9 AM),
		// this loop will regenerate them without any admin action.
		const AUTO_HEAL_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
		setInterval(async () => {
			try {
				logger.info("[PickOfTheDay] Auto-heal check running...");
				await this.catchUpIfNeeded();
			} catch (err) {
				logger.error("[PickOfTheDay] Auto-heal error:", err instanceof Error ? err : new Error(String(err)));
			}
		}, AUTO_HEAL_INTERVAL_MS);
	}

	/**
	 * Generates picks on startup if today has none OR fewer than 4 picks (partial failure recovery).
	 * Also handles the edge case where the 9 AM scheduler fired but some strategies failed.
	 * Skips generation entirely on non-trading days and NSE market holidays.
	 */
	public async catchUpIfNeeded(): Promise<void> {
		const today = todayIST(); // IST date — consistent with how picks are stored

		// ── Market day guard ──────────────────────────────────────────────────────
		// Do NOT generate picks on non-session weekends or full NSE holidays.
		// If today is a normal trading day OR has a special session (e.g. Muhurat Trading), allow generation!
		if (!this.isNSESessionDay(today)) {
			const dayOfWeek = new Date().toLocaleDateString("en-US", {
				weekday: "long",
				timeZone: "Asia/Kolkata",
			});
			logger.info(
				`📅 [PickOfTheDay] Skipping catch-up — ${today} is not a trading or special session day (${dayOfWeek}).`,
			);
			return;
		}

		// Pre-market guard: Cloud Run Job runs at 8:45 AM IST prior to market open.
		// On early morning container boot (e.g. 4 AM / 6 AM IST), do not catch up prematurely.
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const nowIST = new Date(Date.now() + IST_OFFSET_MS);
		const currentHourIST = nowIST.getUTCHours();
		const currentMinIST = nowIST.getUTCMinutes();
		const timeInMinIST = currentHourIST * 60 + currentMinIST;

		if (timeInMinIST < 525) { // Before 8:45 AM IST
			logger.info(
				`📅 [PickOfTheDay] Skipping startup catch-up — currently ${currentHourIST}:${currentMinIST.toString().padStart(2, "0")} IST (before 8:45 AM market opening window). Scheduled generator will run.`,
			);
			return;
		}

		const existing = await db
			.select({ count: sql<number>`COUNT(*)` })
			.from(dailyPicks)
			.where(eq(dailyPicks.recoDate, today));
		const existingCount = Number(existing[0]?.count || 0);

		// Regenerate if: no picks at all, or fewer than 4 (indicates partial failure).
		// With StockStrategy generating 5 sector picks, a healthy day has ≥10 picks.
		// Lowered from 8 → 4 to allow partial recovery: if only stocks exist and
		// MF/Bond/FD/SGB/REIT are missing, this will trigger regeneration.
		const MIN_PICKS_THRESHOLD = 4;
		if (existingCount < MIN_PICKS_THRESHOLD) {
			logger.info(
				`🔄 [PickOfTheDay] Startup catch-up: only ${existingCount} picks found for ${today} (threshold: ${MIN_PICKS_THRESHOLD}). Generating missing picks...`,
			);
			await this.generateDailyPicks();
			return;
		}

		// Additionally check per-category coverage — if any critical category
		// has 0 picks for today, regenerate to fill the gap.
		const categoryCounts = await db
			.select({ category: dailyPicks.category, cnt: sql<number>`COUNT(*)` })
			.from(dailyPicks)
			.where(eq(dailyPicks.recoDate, today))
			.groupBy(dailyPicks.category);

		const existingCategories = new Set(categoryCounts.map((r) => r.category));
		const criticalCategories: PickCategory[] = [
			"listed_stocks",
			"mutual_funds",
			"bonds",
			"fixed_deposits",
			"sgb",
		];
		const missingCritical = criticalCategories.filter(
			(c) => !existingCategories.has(c),
		);

		const isMarketTradingDay = this.isNSETradingDay(today);
		const missingDerivativesOnTradingDay = isMarketTradingDay && !existingCategories.has("derivatives");

		if (missingCritical.length >= 2 || missingDerivativesOnTradingDay) {
			// 2+ critical categories are missing OR derivatives is missing on a market trading day
			const reason = missingDerivativesOnTradingDay
				? `trading day missing 'derivatives' pick`
				: `missing ${missingCritical.length} critical categories: [${missingCritical.join(", ")}]`;
			logger.info(
				`🔄 [PickOfTheDay] Catch-up triggered (${reason}). existingCount=${existingCount}. Triggering regeneration...`,
			);
			await this.generateDailyPicks();
		} else {
			logger.info(
				`✅ [PickOfTheDay] ${existingCount} picks across ${existingCategories.size} categories for ${today}. OK.`,
			);
		}
	}

	private async scheduledGenerate(): Promise<void> {
		await this.generateDailyPicks();
	}
}

export const pickOfTheDayService = new PickOfTheDayService();
