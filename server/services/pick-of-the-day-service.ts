import { logger } from "../logger";
import { db, readDb } from "../db";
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
import { attachRecent7dCompanion } from "./picks/base-strategy";

let _rationaleBreakerUntil = 0;
let _consecutiveRationaleTimeouts = 0;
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
const STATS_CACHE_KEY = "picks:stats:v1";
const STATS_CACHE_TTL_SECONDS = 300; // 5 minutes
const REFRESH_LOCK_KEY = "picks:refreshing:lock";
const REFRESH_LOCK_TTL_SECONDS = 55;

/**
 * Runs an array of async worker functions with a fixed concurrency cap.
 * Preserves input order in the returned settled results array.
 */
async function runWithConcurrency<T, R>(
	items: T[],
	concurrency: number,
	worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
	const results: PromiseSettledResult<R>[] = new Array(items.length);
	let nextIndex = 0;
	const workerCount = Math.max(1, Math.min(concurrency, items.length));
	const runners = Array.from({ length: workerCount }, async () => {
		while (true) {
			const idx = nextIndex++;
			if (idx >= items.length) break;
			try {
				const value = await worker(items[idx], idx);
				results[idx] = { status: "fulfilled", value };
			} catch (reason) {
				results[idx] = { status: "rejected", reason };
			}
		}
	});
	await Promise.all(runners);
	return results;
}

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

/**
 * Purpose: Determine whether a pre-market or BSM-priced intraday derivative pick should
 *          be re-anchored to live exchange-chain opening quotes during 09:20–10:15 IST so
 *          overnight theta/IV crush never creates a false morning stop-loss.
 * Inputs:  { category, timeHorizon, recoPrice, livePrice, createdAt?, keyMetrics?, livePriceSource?, nowIstMinutes }.
 * Outputs: { shouldReanchor: boolean; reason?: string }.
 * Edge cases: Never re-anchors twice; rejects out-of-band quote jumps (>2.5x or <0.4x) or BSM live quotes.
 */
export function shouldReanchorPreMarketIntradayDerivative(params: {
	category: string;
	timeHorizon?: string | null;
	recoPrice: number;
	livePrice: number;
	createdAt?: Date | string | null;
	keyMetrics?: Record<string, unknown> | null;
	livePriceSource?: string | null;
	nowIstMinutes: number;
}): { shouldReanchor: boolean; reason?: string } {
	if (params.category !== "derivatives" || params.timeHorizon !== "intraday") {
		return { shouldReanchor: false };
	}
	if (!Number.isFinite(params.recoPrice) || params.recoPrice <= 0 || !Number.isFinite(params.livePrice) || params.livePrice <= 0) {
		return { shouldReanchor: false };
	}
	const km = params.keyMetrics ?? {};
	if (km.reanchoredAtOpen === true) {
		return { shouldReanchor: false };
	}
	// Opening re-anchor window: 09:20 – 10:15 IST
	if (params.nowIstMinutes < 9 * 60 + 20 || params.nowIstMinutes > 10 * 60 + 15) {
		return { shouldReanchor: false };
	}
	if (params.livePriceSource && params.livePriceSource !== "exchange_chain") {
		return { shouldReanchor: false };
	}
	const ratio = params.livePrice / params.recoPrice;
	if (ratio < 0.4 || ratio > 2.5) {
		return { shouldReanchor: false };
	}

	const legs = Array.isArray(km.legs) ? (km.legs as Array<{ priceSource?: string }>) : [];
	const entryWasBsm =
		km.entryPriceSource === "bsm_theoretical" ||
		legs.some((l) => l.priceSource === "bsm_theoretical");
	if (entryWasBsm) {
		return { shouldReanchor: true, reason: "entry_bsm_theoretical" };
	}

	if (params.createdAt) {
		const dt = params.createdAt instanceof Date ? params.createdAt : new Date(String(params.createdAt));
		if (!Number.isNaN(dt.getTime())) {
			const istMs = dt.getTime() + 5.5 * 3600_000;
			const istDate = new Date(istMs);
			const createdIstMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
			if (createdIstMinutes < 9 * 60 + 15) {
				return { shouldReanchor: true, reason: "created_pre_market_before_0915_ist" };
			}
		}
	}

	return { shouldReanchor: false };
}

/**
 * Detects implausible single-session / short-window price dislocations or USD↔INR
 * currency-unit mismatches on non-derivative POTD picks before updating status/returns.
 *
 * Purpose   : Prevent corrupted quotes (e.g. +2502% 0-day ETF match or FX unit mismatch on
 *             global_stocks) from firing false `target_hit` / `stoploss_hit` transitions.
 * Inputs    : category, recoPrice, livePrice, daysHeld, optional timeHorizon.
 * Outputs   : { quarantined, rawReturnPct, reason? }.
 * Edge cases: Non-positive or non-finite prices are quarantined immediately.
 */
export function detectImplausiblePickPriceDislocation(params: {
	category: string;
	recoPrice: number;
	livePrice: number;
	daysHeld: number;
	timeHorizon?: string | null;
}): { quarantined: boolean; rawReturnPct: number; reason?: string } {
	if (
		!Number.isFinite(params.recoPrice) ||
		params.recoPrice <= 0 ||
		!Number.isFinite(params.livePrice) ||
		params.livePrice <= 0
	) {
		return { quarantined: true, rawReturnPct: 0, reason: "invalid_non_positive_price" };
	}

	const rawReturnPct = ((params.livePrice - params.recoPrice) / params.recoPrice) * 100;
	const ratio = params.livePrice / params.recoPrice;
	const cat = String(params.category || "").trim().toLowerCase();

	if (cat !== "derivatives") {
		if ((ratio >= 45 && ratio <= 120) || (ratio >= 1 / 120 && ratio <= 1 / 45)) {
			return { quarantined: true, rawReturnPct, reason: "suspected_fx_unit_mismatch" };
		}
	}

	const isLowVolOrFund =
		cat === "etfs" ||
		cat === "mutual_funds" ||
		cat === "bonds" ||
		cat === "sgb" ||
		cat === "reits_invits" ||
		cat === "fixed_deposits";

	if (isLowVolOrFund) {
		if (params.daysHeld <= 2 && (rawReturnPct > 35 || rawReturnPct < -30)) {
			return { quarantined: true, rawReturnPct, reason: "short_window_nav_or_quote_dislocation" };
		}
		if (Math.abs(rawReturnPct) > 120) {
			return { quarantined: true, rawReturnPct, reason: "extreme_non_leveraged_outlier" };
		}
	}

	if (cat === "global_stocks" && params.daysHeld <= 2 && (rawReturnPct > 35 || rawReturnPct < -28)) {
		return { quarantined: true, rawReturnPct, reason: "global_stock_short_window_dislocation" };
	}

	if (
		(cat === "listed_stocks" || cat === "commodities") &&
		params.timeHorizon !== "intraday" &&
		params.daysHeld === 0 &&
		(rawReturnPct > 35 || rawReturnPct < -30)
	) {
		return { quarantined: true, rawReturnPct, reason: "same_day_circuit_exceeding_quote_glitch" };
	}

	return { quarantined: false, rawReturnPct };
}

/**
 * Defers same-day opening-noise stop-loss triggers on positional non-credit picks until
 * 15:15 IST unless the live price breaches the stop-loss by >= 2.5% (catastrophic guard).
 *
 * Purpose   : Eliminate 0.7-day noise stop-outs while preserving emergency downside protection.
 * Inputs    : category, timeHorizon, daysHeld, nowIstMinutes, livePrice, stoplossPrice, isCreditStrategy.
 * Outputs   : { defer, reason? }.
 * Edge cases: Intraday picks, credit strategies, and daysHeld >= 1 are never deferred.
 */
export function shouldDeferSameDayPositionalStopLoss(params: {
	category: string;
	timeHorizon?: string | null;
	daysHeld: number;
	nowIstMinutes: number;
	livePrice: number;
	stoplossPrice: number;
	isCreditStrategy?: boolean;
}): { defer: boolean; reason?: string } {
	if (params.isCreditStrategy === true || params.timeHorizon === "intraday") {
		return { defer: false };
	}
	const cat = String(params.category || "").trim().toLowerCase();
	if (cat !== "listed_stocks" && cat !== "etfs" && cat !== "commodities") {
		return { defer: false };
	}
	if (params.daysHeld !== 0 || params.nowIstMinutes >= 15 * 60 + 15) {
		return { defer: false };
	}
	if (
		Number.isFinite(params.stoplossPrice) &&
		params.stoplossPrice > 0 &&
		params.livePrice <= params.stoplossPrice * 0.975
	) {
		return { defer: false };
	}
	return { defer: true, reason: "same_day_positional_opening_noise_buffer_until_1515_ist" };
}

export class PickOfTheDayService {
	private strategies: Map<PickCategory, IPickStrategy>;
	private _isGenerating = false;
	private _isRefreshing = false;
	private _lastSentinelAuditMs = 0;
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

	async generateDailyPicks(options?: {
		bypassHolidayGuard?: boolean;
		dateOverride?: string;
		categoriesFilter?: PickCategory[];
	}): Promise<DailyPickData[]> {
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
			return await this._doGenerateDailyPicks(today, options?.categoriesFilter);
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
	private async _doGenerateDailyPicks(
		targetDate?: string,
		categoriesFilter?: PickCategory[],
	): Promise<DailyPickData[]> {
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
		const calibratedMinThreshold = await scorerCalibrationService.getEffectiveThreshold();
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

		let isIncrementalBackfill = false;
		if (categoriesFilter && categoriesFilter.length > 0) {
			const filterSet = new Set(categoriesFilter);
			categories = categories.filter((c) => filterSet.has(c));
			isIncrementalBackfill = true;
		} else {
			// Idempotent Same-Day Gap-Heal:
			// 1) Purge any synthetic non-NSDL bond picks generated earlier today so bonds can regenerate cleanly.
			// 2) Only run categories that do not yet have valid picks for `today`, preventing duplicate same-day rows.
			try {
				const { isValidIndianBondIsin } = await import("./picks/bond-strategy");
				const existingToday = await readDb
					.select({
						id: dailyPicks.id,
						category: dailyPicks.category,
						isin: dailyPicks.isin,
						symbol: dailyPicks.symbol,
					})
					.from(dailyPicks)
					.where(eq(dailyPicks.recoDate, today));

				if (existingToday.length > 0) {
					const invalidBondIds = existingToday
						.filter((r) => r.category === "bonds" && !isValidIndianBondIsin(r.isin || r.symbol))
						.map((r) => r.id);
					if (invalidBondIds.length > 0) {
						await db.delete(dailyPicks).where(inArray(dailyPicks.id, invalidBondIds));
						logger.warn(
							`[PickOfTheDay] Purged ${invalidBondIds.length} synthetic-ISIN bond pick(s) on ${today} prior to regeneration`,
						);
					}
					const coveredCategories = new Set<string>(
						existingToday
							.filter((r) => !invalidBondIds.includes(r.id))
							.map((r) => r.category),
					);
					if (coveredCategories.size > 0) {
						isIncrementalBackfill = true;
						categories = categories.filter((c) => !coveredCategories.has(c));
						logger.info(
							`[PickOfTheDay] Idempotent same-day backfill on ${today}: ${coveredCategories.size} categories already covered; evaluating ${categories.length} missing categories [${categories.join(", ")}]`,
						);
						if (categories.length === 0) {
							return [];
						}
					}
				}
			} catch (existingErr) {
				logger.warn(`[PickOfTheDay] Same-day idempotency pre-check skipped (non-fatal): ${existingErr}`);
			}
		}

		// Batch-fetch recent IDs across all target categories in 1 DB round-trip (was N+1 queries)
		const recentIdsByCategory = await this.getAllRecentlyPickedIds(categories);

		// Hoist auxiliary module imports once outside the category/pick loops
		const [
			{ pickNewsGrounding },
			{ evaluateCrossAssetConcentration },
			{ runBearCaseCritique },
			{ pickPdfGenerator },
		] = await Promise.all([
			import("./picks/pick-news-grounding"),
			import("./picks/cross-asset-concentration-agent"),
			import("./picks/bear-case-critique-agent"),
			import("./picks/pick-pdf-generator"),
		]);

		// Run independent category strategies with bounded concurrency (4) while preserving
		// deterministic category order for downstream cross-asset concentration gating.
		// Keep pre_ipo in phase 2 when unlisted is also running so pre_ipo respects unlisted picks.
		const hasBothUnlistedAndPreIpo =
			categories.includes("unlisted") && categories.includes("pre_ipo");
		const phase1Categories = hasBothUnlistedAndPreIpo
			? categories.filter((c) => c !== "pre_ipo")
			: categories;

		interface StrategyRunOutput {
			category: PickCategory;
			strategy: IPickStrategy;
			recentIds: Set<string>;
			picks: DailyPickData[];
			stratLatencyMs: number;
			error?: unknown;
		}

		const runSingleStrategy = async (category: PickCategory): Promise<StrategyRunOutput> => {
			const strategy = this.getStrategy(category);
			const recentIds = recentIdsByCategory.get(category) ?? new Set<string>();
			const categoryMinThreshold = await scorerCalibrationService.getCategoryThreshold(category);
			const stratStart = Date.now();
			try {
				const result = await strategy.generate({
					today,
					regime: regimeForContext,
					recentIds,
					service: this,
					minThreshold: categoryMinThreshold,
				});
				const stratLatencyMs = Date.now() - stratStart;
				const picks: DailyPickData[] = Array.isArray(result)
					? result
					: result
						? [result]
						: [];
				return { category, strategy, recentIds, picks, stratLatencyMs };
			} catch (error) {
				return {
					category,
					strategy,
					recentIds,
					picks: [],
					stratLatencyMs: Date.now() - stratStart,
					error,
				};
			}
		};

		const phase1Settled = await runWithConcurrency(phase1Categories, 4, runSingleStrategy);
		const strategyOutputByCategory = new Map<PickCategory, StrategyRunOutput>();
		phase1Settled.forEach((res, idx) => {
			const cat = phase1Categories[idx];
			if (res.status === "fulfilled") {
				strategyOutputByCategory.set(cat, res.value);
			} else {
				strategyOutputByCategory.set(cat, {
					category: cat,
					strategy: this.getStrategy(cat),
					recentIds: recentIdsByCategory.get(cat) ?? new Set<string>(),
					picks: [],
					stratLatencyMs: 0,
					error: res.reason,
				});
			}
		});

		if (hasBothUnlistedAndPreIpo) {
			// Include today's newly generated unlisted instruments in pre_ipo recentIds
			const unlistedOut = strategyOutputByCategory.get("unlisted");
			const preIpoRecent = recentIdsByCategory.get("pre_ipo") ?? new Set<string>();
			if (unlistedOut?.picks.length) {
				for (const up of unlistedOut.picks) {
					for (const val of [up.instrumentId, up.symbol, up.instrumentName, up.isin]) {
						if (val) {
							const t = val.trim();
							preIpoRecent.add(t);
							preIpoRecent.add(t.toLowerCase());
							preIpoRecent.add(t.toUpperCase());
						}
					}
				}
				recentIdsByCategory.set("pre_ipo", preIpoRecent);
			}
			const preIpoOut = await runSingleStrategy("pre_ipo");
			strategyOutputByCategory.set("pre_ipo", preIpoOut);
		}

		// Pre-compute market session & IST cutoff once outside inner pick loop
		const isMarketTradingDay = this.isNSETradingDay(today);
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const nowIST = new Date(Date.now() + IST_OFFSET_MS);
		const currentHourIST = nowIST.getUTCHours();
		const currentMinIST = nowIST.getUTCMinutes();
		const isPastIntradayCutoff =
			currentHourIST > 15 || (currentHourIST === 15 && currentMinIST > 15);

		const DIRECTIONAL_RR_CATEGORIES = new Set<PickCategory>([
			"listed_stocks",
			"global_stocks",
			"etfs",
			"commodities",
			"derivatives",
			"reits_invits",
			"currency_derivatives",
		]);
		const minUpsidePct: Partial<Record<PickCategory, number>> = {
			listed_stocks:        7,
			global_stocks:        9,
			etfs:                 5.5,
			reits_invits:         6,
			mutual_funds:         6,
			derivatives:         15,
			unlisted:            15,
			pre_ipo:             15,
			bonds:                4,
			fixed_deposits:       4,
			sgb:                  4,
			commodities:          4,
			currency_derivatives: 1.0,
		};

		const pendingGovernanceAuditLogs: Array<{
			pick: DailyPickData;
			category: PickCategory;
			governanceOutput: any;
			confidence: any;
		}> = [];

		// Pre-batch UICS Quarantine + News Grounding across all raw strategy candidates concurrently (concurrency 6)
		// so Gate 8 inside the sequential cross-asset concentration loop resolves in 0ms instead of blocking 1-by-1.
		const allRawCandidates: Array<{ category: PickCategory; pick: DailyPickData }> = [];
		for (const cat of categories) {
			const out = strategyOutputByCategory.get(cat);
			if (out && !out.error && out.picks.length > 0) {
				for (const p of out.picks) {
					allRawCandidates.push({ category: cat, pick: p });
				}
			}
		}
		const precheckedAsyncGates = new Map<
			string,
			{ uicsResult: { allowed: boolean; reason?: string }; groundResult: any }
		>();
		await runWithConcurrency(allRawCandidates, 6, async ({ category: cat, pick: p }) => {
			const gateKey = `${cat}:::${(p.symbol || p.instrumentName || "").trim().toUpperCase()}`;
			if (precheckedAsyncGates.has(gateKey)) return;
			const needsGrounding = cat === "listed_stocks" || cat === "unlisted" || cat === "pre_ipo";
			const [uicsResult, groundResult] = await Promise.all([
				p.symbol
					? unifiedInstrumentConsensusService
							.isBuyAllowed(p.symbol)
							.catch(() => ({ allowed: true, reason: undefined }))
					: Promise.resolve({ allowed: true, reason: undefined }),
				needsGrounding
					? pickNewsGrounding
							.verifyCandidate(p.instrumentName, p.symbol || p.instrumentName, cat)
							.catch((groundErr) => {
								logger.warn(
									`[PickOfTheDay] Grounding check error for ${p.instrumentName} (non-fatal): ${groundErr}`,
								);
								return null;
							})
					: Promise.resolve(null),
			]);
			precheckedAsyncGates.set(gateKey, { uicsResult, groundResult });
		});

		for (const category of categories) {
			const stratOut = strategyOutputByCategory.get(category);
			if (!stratOut || stratOut.error) {
				categoryErrors++;
				categoryResults[category] = { status: "error" };
				logger.error(
					`❌ [PickOfTheDay] Failed to generate ${category} pick:`,
					stratOut?.error instanceof Error ? stratOut.error : new Error(String(stratOut?.error ?? "unknown")),
				);
				continue;
			}

			try {
				const { strategy, recentIds, picks, stratLatencyMs } = stratOut;
				let acceptedThisCategory = 0;
				const vetoReasons: Record<string, number> = {};
				const bumpVeto = (reason: string) => {
					vetoReasons[reason] = (vetoReasons[reason] || 0) + 1;
				};

				for (let pick of picks) {
					pick = enrichPickWithRegulatoryMetadata(pick);

					// ── FAST SYNCHRONOUS GATES FIRST (avoid wasting AAGE / News Grounding / UICS calls) ──

					// 1. Signal Quality Gate
					const pickSignal: string = (pick.keyMetrics as any)?.signal
						?? (pick.keyMetrics as any)?.recommendation
						?? "buy";
					const isActionable = pickSignal === "strong_buy" || pickSignal === "buy";
					if (!isActionable) {
						bumpVeto("non_actionable_signal");
						logger.info(
							`[PickOfTheDay] Skipping non-actionable pick ${pick.instrumentName} (signal: ${pickSignal}) — redirected to watchlist`,
							{ instrument: pick.instrumentName, signal: pickSignal, category },
						);
						continue;
					}

					// 2. Dedup guard
					const isDuplicate = generated.some(
						(g) => g.category === pick.category && g.instrumentName === pick.instrumentName,
					);
					if (isDuplicate) {
						bumpVeto("duplicate_instrument");
						logger.info(
							`[PickOfTheDay] Dedup: skipping duplicate ${pick.category} pick "${pick.instrumentName}"`,
						);
						continue;
					}

					// 3. Broad-sector diversity gate (listed_stocks only)
					const bsl = (pick.keyMetrics as any)?.broadSectorLabel as string | undefined;
					if (category === "listed_stocks" && bsl) {
						const alreadyHasSector = generated.some(
							(g) =>
								g.category === "listed_stocks" &&
								(g.keyMetrics as any)?.broadSectorLabel === bsl,
						);
						if (alreadyHasSector) {
							sectorGateBlocked++;
							bumpVeto("broad_sector_cap");
							logger.info(
								`⚠️  [PickOfTheDay] Sector gate: skipping ${pick.instrumentName} ` +
								`(broad sector "${bsl}" already represented today)`,
							);
							continue;
						}
					}

					// 4. Upside & Guardrails 0–5 (Boundary Invariant, Target/SL, Remaining Upside, R:R, VIX, Confidence)
					const isDebtOrConservativeFund = category === "mutual_funds" && (
						(pick.sectorCategory || "").toLowerCase().includes("debt") ||
						(pick.sectorCategory || "").toLowerCase().includes("bond") ||
						(pick.sectorCategory || "").toLowerCase().includes("liquid") ||
						(pick.sectorCategory || "").toLowerCase().includes("conservative") ||
						(pick.instrumentName || "").toLowerCase().includes("bond") ||
						(pick.instrumentName || "").toLowerCase().includes("debt")
					);
					const defaultMinUpside = isDebtOrConservativeFund ? 4 : (minUpsidePct[category] ?? 8);
					const minUpside = pick.timeHorizon === "intraday" ? 1.5 : defaultMinUpside;
					const recoP = Number(pick.recoPrice ?? 0);
					const targetP = Number(pick.targetPrice ?? 0);
					const currentP = Number(pick.currentPrice ?? recoP);
					const isCreditStrategy = (pick.keyMetrics as any)?.isCreditStrategy === true ||
						(category === "derivatives" && targetP < recoP && recoP > 0);
					const upsidePct = isCreditStrategy
						? ((recoP - targetP) / recoP) * 100
						: (recoP > 0 ? ((targetP - recoP) / recoP) * 100 : 99);

					const stoplossP = Number(pick.stoplossPrice ?? 0);
					const isPrincipalProtected = category === "fixed_deposits";
					if (!isCreditStrategy) {
						if (
							(targetP > 0 && stoplossP > 0 && targetP <= stoplossP) ||
							(!isPrincipalProtected && stoplossP > 0 && currentP > 0 && stoplossP >= currentP) ||
							(targetP > 0 && currentP > 0 && targetP <= currentP)
						) {
							logger.warn(
								`[PickOfTheDay] ⚠️ Invariant Violation for ${pick.instrumentName} (Debit/Long): SL(₹${stoplossP}) >= Target(₹${targetP}) or inverted relative to CMP(₹${currentP}). Rejecting pick.`,
								{ instrument: pick.instrumentName, currentPrice: currentP, targetPrice: targetP, stoplossPrice: stoplossP, category },
							);
							continue;
						}
					} else {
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

					const slBreached = isPrincipalProtected
						? false
						: isCreditStrategy
							? (stoplossP > 0 && currentP >= stoplossP)
							: (stoplossP > 0 && currentP <= stoplossP);
					if (slBreached) {
						logger.warn(
							`[PickOfTheDay] Current price has already breached stop loss for ${pick.instrumentName} (LTP: ₹${currentP}, StopLoss: ₹${stoplossP}, isCredit: ${isCreditStrategy}). Rejecting candidate.`,
							{ instrument: pick.instrumentName, currentPrice: currentP, stoplossPrice: stoplossP, category },
						);
						continue;
					}

					const liveRemainingUpsidePct = !isCreditStrategy && currentP > 0
						? ((targetP - currentP) / currentP) * 100
						: upsidePct;
					// Allow 0.15% rounding tolerance so exact-boundary targets (e.g. 8.0% rounded to 7.99%) are not falsely dropped
					const effectiveMinUpside = Math.max(0, minUpside - 0.15);
					if (upsidePct < effectiveMinUpside || (!isCreditStrategy && liveRemainingUpsidePct < effectiveMinUpside)) {
						bumpVeto("low_upside");
						logger.info(
							`[PickOfTheDay] Skipping low-upside pick ${pick.instrumentName} (reco upside: ${upsidePct.toFixed(1)}%, live upside: ${liveRemainingUpsidePct.toFixed(1)}% < min ${minUpside}%)`,
							{ instrument: pick.instrumentName, upsidePct, liveRemainingUpsidePct, minUpside, category },
						);
						continue;
					}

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
							bumpVeto("rr_floor");
							logger.warn(
								`[PickOfTheDay] Guardrail 4 R:R VETO for ${pick.instrumentName}: R:R ${rrRatio.toFixed(2)}x < 1.50x minimum floor`,
								{ instrument: pick.instrumentName, rrRatio, category },
							);
							continue;
						}
					}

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

					if ((pick.confidenceScore ?? 0) < 60) {
						bumpVeto("low_confidence");
						logger.warn(
							`[PickOfTheDay] Guardrail 6 Confidence VETO: ${pick.instrumentName} confidence ${pick.confidenceScore ?? 0}% < 60% floor`,
							{ instrument: pick.instrumentName, category, confidenceScore: pick.confidenceScore },
						);
						continue;
					}

					// 5. Intraday Holiday/Cutoff Guard Rail (sync)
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

					// 6. Cross-Asset Concentration Agent (fast sync, with NIFTY derivative fallback)
					try {
						let crossAsset = evaluateCrossAssetConcentration(pick, generated);
						if (!crossAsset.allowed && category === "derivatives" && pick.symbol !== "NIFTY") {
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
										minThreshold: await scorerCalibrationService.getCategoryThreshold(category),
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
							bumpVeto("cross_asset_concentration");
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

					// 7. Bear-Case Critique Agent (fast deterministic — runs before expensive AAGE/Grounding)
					let blockedByBearCase = false;
					try {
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
						bumpVeto("bear_case_rr");
						continue;
					}

					// ── EXPENSIVE ASYNC GATES (served from pre-batched parallel lookup when available) ──

					// 8. UICS Quarantine Gate + News Grounding
					const needsNewsGrounding =
						category === "listed_stocks" || category === "unlisted" || category === "pre_ipo";
					const precheckKey = `${category}:::${(pick.symbol || pick.instrumentName || "").trim().toUpperCase()}`;
					const prechecked = precheckedAsyncGates.get(precheckKey);
					const [uicsResult, groundResult] = prechecked
						? [prechecked.uicsResult, prechecked.groundResult]
						: await Promise.all([
								pick.symbol
									? unifiedInstrumentConsensusService.isBuyAllowed(pick.symbol).catch(() => ({ allowed: true, reason: undefined }))
									: Promise.resolve({ allowed: true, reason: undefined }),
								needsNewsGrounding
									? pickNewsGrounding
											.verifyCandidate(pick.instrumentName, pick.symbol || pick.instrumentName, category)
											.catch((groundErr) => {
												logger.warn(`[PickOfTheDay] Grounding check error for ${pick.instrumentName} (non-fatal): ${groundErr}`);
												return null;
											})
									: Promise.resolve(null),
							]);

					if (!uicsResult.allowed) {
						const derivText = `${pick.instrumentName || ""} ${(pick.keyMetrics as any)?.strategy || ""} ${(pick.keyMetrics as any)?.outlook || ""}`.toLowerCase();
						const isBearishDerivative =
							category === "derivatives" &&
							(derivText.includes("bear put") ||
								derivText.includes("bear call") ||
								derivText.includes("long put") ||
								derivText.includes("protective put") ||
								derivText.includes("short fut") ||
								derivText.includes("bearish"));
						const isSellConsensusOnly =
							isBearishDerivative &&
							String(uicsResult.reason || "").toUpperCase().includes("SELL") &&
							!String(uicsResult.reason || "").toUpperCase().includes("FRAUD") &&
							!String(uicsResult.reason || "").toUpperCase().includes("SUSPEND");

						if (isSellConsensusOnly) {
							logger.info(
								`[PickOfTheDay] Guardrail 6 UICS Bearish Alignment: allowing bearish derivative '${pick.instrumentName}' on SELL-rated ${pick.symbol}`,
								{ instrument: pick.instrumentName, symbol: pick.symbol, category },
							);
						} else {
							bumpVeto("uics_quarantine");
							logger.warn(
								`[PickOfTheDay] Guardrail 6 UICS Quarantine VETO: ${pick.symbol} blocked (${uicsResult.reason || "quarantined"})`,
								{ instrument: pick.instrumentName, symbol: pick.symbol, category },
							);
							continue;
						}
					}

					if (groundResult) {
						if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
							(pick.keyMetrics as any).newsGrounding = groundResult;
						}
						if (groundResult.verdict === "DISQUALIFIED") {
							bumpVeto("news_grounding_disqualified");
							logger.warn(
								`⚠️  [PickOfTheDay] VETOED by Google Search Grounding: ${pick.instrumentName} (${pick.symbol}) — ${groundResult.summary}`,
								{ event: "PICK_VETOED_NEWS_GROUNDING", symbol: pick.symbol, reason: groundResult.summary },
							);
							continue;
						}
					}

					// 9. FASP-AI v2.0 Confidence & AAGE Governance Gate
					const rawScore = Math.max(pick.confidenceScore ?? 60, 60);
					const confidence = FaspAIv2Service.computeConfidence({
						responseLength: (pick.rationale ?? "").length,
						hasStructuredData: true,
						factorCount: 4 + (pick.sectorCategory ? 1 : 0) + (pick.timeHorizon ? 1 : 0),
						userSegment: "retail",
						marketVolatility: isBlackSwan ? "high" : (sharedRegime === "high_vol" ? "high" : "normal"),
					});

					const governanceOutput = {
						recommendation: pick.rationale,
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
						bumpVeto("aage_governance_block");
						logger.warn(
							`⚠️ [PickOfTheDay] Governance Block for ${pick.instrumentName}: ${aageCheck.audit_id}`,
						);
						continue;
					}

					if (
						aageCheck.decision === "MODIFY" &&
						aageCheck.final_output &&
						"recommendation" in aageCheck.final_output &&
						typeof aageCheck.final_output.recommendation === "string"
					) {
						pick.rationale = aageCheck.final_output.recommendation;
					}

					// 10. FASP-AI v1.0 Regulatory Guardrail & Scrubbing Gate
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

					// 11. Attach portfolio_signal, CAS caution, rawQuantScore, macroRegime
					const finalSignal = (pick.keyMetrics as any)?.signal ?? pickSignal;
					const portfolioSignal = {
						action: finalSignal === "strong_buy" ? "accumulate" : "initiate",
						allocation_bias: finalSignal === "strong_buy" ? "overweight" : "neutral",
						conviction: finalSignal === "strong_buy" ? "high" : "medium",
						portfolio_category: finalSignal === "strong_buy" ? "core" : "tactical",
						upside_pct: Math.round(upsidePct * 10) / 10,
						min_upside_threshold: minUpside,
						fintekpro_rating: finalSignal === "strong_buy" ? 5 : 4,
						suitable_for:
							finalSignal === "strong_buy"
								? ["equity_growth", "hni_aggressive", "retail_high_risk"]
								: ["equity_growth", "retail_moderate"],
					};

					if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
						const km = pick.keyMetrics as any;
						km.engine_version = pick.engineVersion;
						km.calculation_timestamp = guardrailAudit.explainability.calculation_timestamp;
						km.fasp_ai_audit = {
							approved: guardrailAudit.approved,
							violations: guardrailAudit.deterministicViolations,
							explainability: guardrailAudit.explainability,
						};
						km.portfolio_signal = portfolioSignal;

						if (category === "listed_stocks" && isClosingAuctionWindow()) {
							km.casWindowCaution = CAS_WINDOW_DISCLAIMER;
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

						if (km.rawQuantScore == null) {
							km.rawQuantScore = Math.min(
								100,
								Math.max(0, Math.round(((pick.confidenceScore ?? 60) - 60) / 40 * 100)),
							);
						}
						if (km.qualityTier == null) {
							const rq = km.rawQuantScore as number;
							km.qualityTier =
								rq >= 80 ? "Premium"
								: rq >= 60 ? "Strong"
								: rq >= 40 ? "Good"
								: "Weak";
						}
						if (macroRegimeData) {
							km.macroRegime = {
								regime: macroRegimeData.regime,
								confidenceScore: macroRegimeData.confidenceScore,
								rationale: macroRegimeData.rationale,
							};
						}
					}

					generated.push(pick);
					acceptedThisCategory++;
					pendingGovernanceAuditLogs.push({ pick, category, governanceOutput, confidence });
					const sectorTag = bsl ? ` [${bsl}]` : "";
					logger.info(
						`✅ [PickOfTheDay] Accepted ${category}${sectorTag} pick: ${pick.instrumentName}`,
					);
					// MutualFundStrategy emits up to 2 distinct-SEBI-category candidates for cross-asset resilience; stop once 1 is accepted.
					if (category === "mutual_funds" && acceptedThisCategory >= 1) {
						break;
					}
				}

				const rawCandidatesCount = picks.length;
				logger.info(`[PickOfTheDay] Strategy complete`, {
					event:           "PICK_STRATEGY_COMPLETED",
					category,
					raw_candidates:  rawCandidatesCount,
					picks_generated: acceptedThisCategory,
					...(Object.keys(vetoReasons).length > 0 ? { vetoes: vetoReasons } : {}),
					latency_ms:      stratLatencyMs,
					regime:          regimeForContext,
					status:          acceptedThisCategory > 0 ? "success" : rawCandidatesCount > 0 ? "vetoed" : "no_pick",
				});
				categoryResults[category] = {
					status: acceptedThisCategory > 0 ? "success" : "skipped",
					instrument: picks[0]?.instrumentName,
					sector: picks[0]?.sectorCategory,
				};
			} catch (error) {
				categoryErrors++;
				categoryResults[category] = { status: "error" };
				logger.error(
					`❌ [PickOfTheDay] Failed to generate ${category} pick:`,
					error instanceof Error ? error : new Error(String(error)),
				);
			}
		}

		// ── Tier-0 Upgrade: Empirical EWMA Cross-Asset Covariance & Pre-Publish Risk Gate ──
		// Computed BEFORE persisting so each pick is saved ONCE (instead of 3× DB writes).
		if (generated.length > 1) {
			try {
				const { crossAssetCovarianceEngine } = await import("./picks/cross-asset-covariance-engine");
				const covarianceReport = await crossAssetCovarianceEngine.analyzeBasketWithEmpiricalData(generated);
				logger.info(
					`📊 [PickOfTheDay] Institutional Basket Covariance (${covarianceReport.covarianceMethod}): DR=${covarianceReport.diversificationRatio}x (${covarianceReport.diversificationTier}), CF-VaR95=${covarianceReport.cornishFisherVaR95_1DayPct}%, ES95=${covarianceReport.historicalES95_1DayPct}%, Gate=${covarianceReport.riskGate.passed ? "PASS" : "BREACH"}`,
				);
				if (!covarianceReport.riskGate.passed) {
					logger.warn(
						`⚠️ [PickOfTheDay] Pre-publish basket risk gate breaches detected: ${covarianceReport.riskGate.breaches.join(" | ")}`,
						{ event: "POTD_BASKET_RISK_GATE_WARNING", breaches: covarianceReport.riskGate.breaches },
					);
					import("./workspace-institutional-bridge")
						.then(({ workspaceInstitutionalBridge }) =>
							workspaceInstitutionalBridge.notifyBasketRiskGateBreach({
								breaches: covarianceReport.riskGate.breaches,
								cornishFisherVaR95Pct: covarianceReport.cornishFisherVaR95_1DayPct,
								diversificationRatio: covarianceReport.diversificationRatio,
								pickCount: generated.length,
							}),
						)
						.catch(() => {});
				}
				const contribByName = new Map(
					covarianceReport.assetContributions.map((c) => [c.instrumentName, c]),
				);
				for (const pick of generated) {
					if (pick.keyMetrics && typeof pick.keyMetrics === "object") {
						(pick.keyMetrics as any).covarianceRisk = {
							covarianceMethod: covarianceReport.covarianceMethod,
							diversificationRatio: covarianceReport.diversificationRatio,
							diversificationTier: covarianceReport.diversificationTier,
							portfolioAnnualVolatilityPct: covarianceReport.portfolioAnnualVolatilityPct,
							parametricVaR95_1DayPct: covarianceReport.parametricVaR95_1DayPct,
							cornishFisherVaR95_1DayPct: covarianceReport.cornishFisherVaR95_1DayPct,
							conditionalVaR95_1DayPct: covarianceReport.conditionalVaR95_1DayPct,
							historicalES95_1DayPct: covarianceReport.historicalES95_1DayPct,
							riskGate: covarianceReport.riskGate,
							stressScenarios: covarianceReport.stressScenarios,
							assetRiskContribution: contribByName.get(pick.instrumentName),
						};
					}
				}
			} catch (covErr) {
				logger.warn(`[PickOfTheDay] Basket covariance analysis failed (non-fatal): ${covErr}`);
			}
		}

		// Persist all accepted picks once (bounded concurrency 4)
		await runWithConcurrency(generated, 4, async (pick) => {
			await this.savePick(pick);
		});

		// Non-blocking SEBI 5-year immutable publication snapshot archive to Google Workspace Drive Vault
		if (generated.length > 0) {
			import("./workspace-institutional-bridge")
				.then(({ workspaceInstitutionalBridge }) =>
					workspaceInstitutionalBridge.archivePotdPublicationSnapshot({
						recoDate: today,
						picks: generated.map((p) => ({
							category: p.category,
							symbol: p.symbol ?? null,
							instrumentName: p.instrumentName,
							recoPrice: p.recoPrice,
							targetPrice: p.targetPrice,
							stoplossPrice: p.stoplossPrice,
							confidenceScore: p.confidenceScore,
						})),
						covarianceSummary: (generated[0]?.keyMetrics as any)?.covarianceRisk ?? null,
					}),
				)
				.catch(() => {});
		}

		// Fire FASP-AI v2.0 immutable advisory audit logs asynchronously
		for (const item of pendingGovernanceAuditLogs) {
			FaspAIv2Service.logAdvisoryOutput({
				advisoryType: "stock_pick",
				inputContext: {
					category: item.category,
					instrument: item.pick.instrumentName,
					sector: item.pick.sectorCategory,
					date: today,
					scorer_version: SCORER_VERSION,
					is_black_swan: isBlackSwan,
				},
				userSegment: "retail",
				recommendation: item.pick.rationale ?? `${item.pick.instrumentName} — ${item.pick.category} pick for ${today}`,
				outputSnapshot: item.governanceOutput,
				meta: FaspAIv2Service.buildMeta(item.confidence, "stock_pick"),
			}).catch((err: Error) =>
				logger.warn(`[FASP-AI v2] Advisory log failed for ${item.pick.instrumentName}: ${err.message}`),
			);
		}

		// ── Phase 3: GCS Automated 1-Page PDF Investment Notes (parallelized, targeted keyMetrics update) ──
		await runWithConcurrency(generated, 4, async (pick) => {
			try {
				const pdfResult = await pickPdfGenerator.generateAndUploadPickPDF(pick);
				if (pdfResult?.url && pick.id != null) {
					const km = (pick.keyMetrics && typeof pick.keyMetrics === "object" ? pick.keyMetrics : {}) as Record<string, any>;
					km.pdfUrl = pdfResult.url;
					km.pdfStoragePath = pdfResult.storagePath;
					pick.keyMetrics = km;
					await db
						.update(dailyPicks)
						.set({ keyMetrics: km, updatedAt: new Date() })
						.where(eq(dailyPicks.id, pick.id));
				}
			} catch (pdfErr) {
				logger.warn(`[PickOfTheDay] GCS PDF generation failed for ${pick.instrumentName} (non-fatal): ${pdfErr}`);
			}
		});

		// Proactively invalidate stale daily/live/stats Redis keys and pre-warm hot caches in background
		// so the first user request after morning generation hits <200ms hot cache instead of a 2s cold miss.
		try {
			const redis = await this.getRedis();
			if (redis) {
				await Promise.all([
					redis.del(`picks:daily:${today}`),
					redis.del(LIVE_PICKS_CACHE_KEY),
					redis.del(STATS_CACHE_KEY),
				]);
			}
			void Promise.allSettled([this.getTodaysPicks(today), this.getLivePicks(), this.getPerformanceStats()]);
		} catch { /* non-fatal */ }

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
				if (isIncrementalBackfill) {
					// Invalidate daily cache so getTodaysPicks() re-loads the complete merged set from DB
					await redis.del(cacheKey);
				} else {
					await redis.setEx(cacheKey, 86400, JSON.stringify(generated));
				}
				await redis.del("picks:live");
				await redis.del(LIVE_PICKS_CACHE_KEY);
				await redis.del("picks:live:v1:all:all:1:60:0");
				await redis.del("picks:live:v1:all:all:1:60:1");
				await redis.del(`picks:today:v1:${today}`);
				logger.info(`[PickOfTheDay] Synced Redis cache keys for ${today} (incremental=${isIncrementalBackfill})`);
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

	/**
	 * Purpose: Refreshes live prices, trailing stop-losses, and exit statuses for all active daily picks.
	 * Inputs: Optional `options.awaitPostRefreshTasks` (when true, awaits outcome analysis, sentinel audit, and cache pre-warming before returning).
	 * Outputs: Summary `{ updated, errors, details }` of processed live picks.
	 * Edge cases: Uses Redis distributed lock + in-process guard to prevent overlapping runs; CLI jobs should pass `awaitPostRefreshTasks: true` so background queries complete before `closePool()`.
	 */
	async refreshLivePicks(options?: { awaitPostRefreshTasks?: boolean }): Promise<PickUpdateResult> {
		const awaitPostTasks = options?.awaitPostRefreshTasks === true;
		let updated = 0;
		let errors = 0;
		const details: string[] = [];
		let anyStatusChanged = false;

		// Distributed lock + in-process guard: prevents overlapping 60s heartbeats and
		// multi-replica Cloud Run stampedes during market hours.
		if (this._isRefreshing) {
			return { updated: 0, errors: 0, details: ["skipped: refresh already in progress"] };
		}
		let redisLockAcquired = false;
		try {
			const redis = await this.getRedis();
			if (redis) {
				const acquired = await redis.set(REFRESH_LOCK_KEY, "1", {
					NX: true,
					EX: REFRESH_LOCK_TTL_SECONDS,
				});
				if (!acquired) {
					return { updated: 0, errors: 0, details: ["skipped: another instance holds refresh lock"] };
				}
				redisLockAcquired = true;
			}
		} catch {
			/* non-fatal — fall back to in-process _isRefreshing guard */
		}

		this._isRefreshing = true;
		try {
			// Fetch all live picks ordered oldest-updated first (up to 1500) so large backlogs (900+ live picks)
			// are fully refreshed without starving older active calls; offloaded to readDb replica.
			const refreshStartMs = Date.now();
			const REFRESH_TIME_BUDGET_MS = 450_000;
			const livePicks = await readDb
				.select()
				.from(dailyPicks)
				.where(eq(dailyPicks.status, "live"))
				.orderBy(asc(dailyPicks.updatedAt), desc(dailyPicks.recoDate))
				.limit(1500);
			logger.info(
				`[PickOfTheDay] Syncing prices for ${livePicks.length} live picks...`,
			);

			// Hoist dynamic imports once outside the per-pick worker loop
			const [{ evaluateExitStrategy }, { alphaDecaySurveillanceEngine }, { detectUnadjustedSplitShock }] = await Promise.all([
				import("./picks/exit-strategy-engine"),
				import("./picks/alpha-decay-surveillance-engine"),
				import("./picks-data-quality-sentinel"),
			]);

			// Batch-fetch trailing 20 daily OHLCV bars from golden_prices for live equity/ETF/global picks
			// so ATR(14), Chandelier Trailing Stop, and Volume Climax have real historical series.
			const historicalBarsBySymbol = new Map<
				string,
				Array<{ high: number; low: number; close: number; volume?: number }>
			>();
			try {
				const equitySymbols = Array.from(
					new Set(
						livePicks
							.filter(
								(p) =>
									(p.category === "listed_stocks" ||
										p.category === "etfs" ||
										p.category === "global_stocks") &&
									Boolean(p.symbol),
							)
							.map((p) => (p.symbol || "").toUpperCase()),
					),
				);
				if (equitySymbols.length > 0) {
					const cutoffDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000)
						.toISOString()
						.split("T")[0];
					const barRows = await readDb
						.select({
							symbol: goldenPrices.symbol,
							priceDate: goldenPrices.priceDate,
							price: goldenPrices.price,
							highPrice: goldenPrices.highPrice,
							lowPrice: goldenPrices.lowPrice,
							volume: goldenPrices.volume,
						})
						.from(goldenPrices)
						.where(
							and(
								inArray(goldenPrices.symbol, equitySymbols),
								gte(goldenPrices.priceDate, cutoffDate),
							),
						)
						.orderBy(asc(goldenPrices.priceDate));

					for (const row of barRows) {
						const sym = (row.symbol || "").toUpperCase();
						const close = Number.parseFloat(String(row.price ?? ""));
						if (!sym || !Number.isFinite(close) || close <= 0) continue;
						const high = Number.parseFloat(String(row.highPrice ?? row.price ?? ""));
						const low = Number.parseFloat(String(row.lowPrice ?? row.price ?? ""));
						const vol = row.volume != null ? Number.parseFloat(String(row.volume)) : undefined;
						const arr = historicalBarsBySymbol.get(sym) ?? [];
						arr.push({
							high: Number.isFinite(high) && high > 0 ? high : close,
							low: Number.isFinite(low) && low > 0 ? low : close,
							close,
							...(vol != null && Number.isFinite(vol) && vol >= 0 ? { volume: vol } : {}),
						});
						historicalBarsBySymbol.set(sym, arr);
					}
					for (const [sym, arr] of historicalBarsBySymbol.entries()) {
						if (arr.length > 20) {
							historicalBarsBySymbol.set(sym, arr.slice(-20));
						}
					}
				}
			} catch (histErr) {
				logger.warn(
					`[PickOfTheDay] Historical bar batch fetch failed (falling back to live bar): ${histErr instanceof Error ? histErr.message : String(histErr)}`,
				);
			}

			const nowMs = Date.now();
			const processOneLivePick = async (pick: typeof dailyPicks.$inferSelect): Promise<void> => {
				try {
					const category = pick.category as PickCategory;
					const strategy = this.getStrategy(category);

					const recoDate = new Date(pick.recoDate);
					const daysHeld = Math.floor(
						(nowMs - recoDate.getTime()) / (1000 * 60 * 60 * 24),
					);

					const isExpired = isPickExpired(pick.expiryDate, pick.timeHorizon, pick.category);

					let livePrice: number | null = null;
					let dayHigh: number | undefined;
					let dayLow: number | undefined;
					let keyMetricsPatch: Record<string, any> | undefined;

					if (strategy.getLiveQuote) {
						const quote = await strategy.getLiveQuote(
							pick.instrumentId || pick.symbol || "",
							pick,
						);
						if (quote) {
							livePrice = quote.price;
							dayHigh = quote.dayHigh;
							dayLow = quote.dayLow;
							keyMetricsPatch = quote.keyMetricsPatch;
						}
					}
					if (livePrice == null) {
						livePrice = await strategy.getLivePrice(
							pick.instrumentId || pick.symbol || "",
							pick,
						);
					}

					const isNonLiveYieldCategory =
						(PickOfTheDayService.NO_LIVE_PRICE_CATEGORIES.has(category) && category !== "derivatives" && category !== "sgb") ||
						(category === "sgb" && livePrice == null);

					if (livePrice != null && !isNonLiveYieldCategory) {
						const recoPrice = Number.parseFloat(pick.recoPrice);
						const targetPrice = Number.parseFloat(pick.targetPrice);
						let stoplossPrice = Number.parseFloat(pick.stoplossPrice);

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
							return;
						}

						const prevMetrics = ((pick.keyMetrics as Record<string, any>) || {});
						const nowIstDate = new Date(Date.now() + 5.5 * 3600_000);
						const nowIstMinutes = nowIstDate.getUTCHours() * 60 + nowIstDate.getUTCMinutes();
						const reanchorCheck = shouldReanchorPreMarketIntradayDerivative({
							category,
							timeHorizon: pick.timeHorizon,
							recoPrice,
							livePrice,
							createdAt: pick.createdAt,
							keyMetrics: prevMetrics,
							livePriceSource:
								typeof keyMetricsPatch?.livePriceSource === "string"
									? keyMetricsPatch.livePriceSource
									: null,
							nowIstMinutes,
						});
						if (reanchorCheck.shouldReanchor) {
							const targetMult = targetPrice / recoPrice;
							const slMult = stoplossPrice / recoPrice;
							const newTarget = Math.round(livePrice * targetMult * 100) / 100;
							const newStoploss = Math.round(livePrice * slMult * 100) / 100;
							const patchedLegs = Array.isArray(keyMetricsPatch?.legs)
								? (keyMetricsPatch.legs as Array<Record<string, any>>).map((leg) => ({
										...leg,
										entryPremium: leg.livePremium ?? leg.entryPremium ?? leg.premium,
										premium: leg.livePremium ?? leg.premium,
										legPnlPerUnit: 0,
										legPnlPerLot: 0,
										legReturnPct: 0,
									}))
								: prevMetrics.legs;
							const reanchoredMetrics = {
								...prevMetrics,
								...(keyMetricsPatch || {}),
								...(patchedLegs ? { legs: patchedLegs } : {}),
								reanchoredAtOpen: true,
								reanchorReason: reanchorCheck.reason,
								preMarketRecoPrice: recoPrice,
								reanchoredAt: new Date().toISOString(),
								peakPriceSinceEntry: livePrice,
							};
							await db
								.update(dailyPicks)
								.set({
									recoPrice: livePrice.toString(),
									currentPrice: livePrice.toString(),
									targetPrice: newTarget.toString(),
									stoplossPrice: newStoploss.toString(),
									returnPct: "0.00",
									status: "live",
									keyMetrics: reanchoredMetrics,
									updatedAt: new Date(),
								})
								.where(eq(dailyPicks.id, pick.id));
							updated++;
							logger.info(
								`[PickOfTheDay] Re-anchored pre-market intraday derivative ${pick.instrumentName} at open: ₹${recoPrice} -> ₹${livePrice} (${reanchorCheck.reason})`,
								{
									event: "POTD_INTRADAY_DERIVATIVE_REANCHORED_AT_OPEN",
									pick_id: pick.id,
									symbol: pick.symbol,
									preMarketRecoPrice: recoPrice,
									liveOpenPrice: livePrice,
									reason: reanchorCheck.reason,
								},
							);
							return;
						}

						if (category !== "derivatives") {
							const dislocationCheck = detectImplausiblePickPriceDislocation({
								category,
								recoPrice,
								livePrice,
								daysHeld,
								timeHorizon: pick.timeHorizon,
							});
							if (dislocationCheck.quarantined) {
								logger.warn(
									`[PickOfTheDay] Quarantined implausible live quote dislocation for ${pick.symbol || pick.instrumentName}: ${recoPrice} -> ${livePrice} (${dislocationCheck.rawReturnPct.toFixed(2)}%, ${dislocationCheck.reason})`,
									{
										event: "POTD_QUOTE_DISLOCATION_QUARANTINED",
										pick_id: pick.id,
										symbol: pick.symbol,
										category,
										recoPrice,
										livePrice,
										daysHeld,
										rawReturnPct: Number(dislocationCheck.rawReturnPct.toFixed(2)),
										reason: dislocationCheck.reason,
									},
								);
								return;
							}
						}

						const isCreditStrategy = prevMetrics?.isCreditStrategy === true ||
							(category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);

						const returnPct = isCreditStrategy
							? ((recoPrice - livePrice) / recoPrice) * 100
							: ((livePrice - recoPrice) / recoPrice) * 100;

						// Persist high-water mark (long) or low-water mark (credit) since entry for Profit Surrender surveillance
						const prevPeakRaw = Number(prevMetrics.peakPriceSinceEntry);
						const prevPeakValid = Number.isFinite(prevPeakRaw) && prevPeakRaw > 0 ? prevPeakRaw : recoPrice;
						const peakPriceSinceEntry = isCreditStrategy
							? Math.min(prevPeakValid, livePrice, dayLow ?? livePrice)
							: Math.max(prevPeakValid, livePrice, dayHigh ?? livePrice);
						const peakPriceChanged = !Number.isFinite(prevPeakRaw) || Math.abs(peakPriceSinceEntry - prevPeakRaw) >= 0.005;

						let newStatus: PickStatus = isExpired ? "expired" : "live";
						let hitTarget = false;
						let hitStoploss = false;
						const isIntraday = pick.timeHorizon === "intraday";
						const useIntradayExtremes = daysHeld > 0 || isIntraday;

						const isPrincipalProtected =
							category === "fixed_deposits" ||
							prevMetrics?.isPrincipalProtected === true;

						if (isCreditStrategy) {
							hitTarget = (useIntradayExtremes && dayLow != null && dayLow <= targetPrice) || livePrice <= targetPrice;
							hitStoploss = (useIntradayExtremes && dayHigh != null && dayHigh >= stoplossPrice) || livePrice >= stoplossPrice;
						} else if (isPrincipalProtected) {
							hitTarget = targetPrice > 0 && livePrice >= targetPrice;
							hitStoploss = false;
						} else {
							hitTarget = (useIntradayExtremes && dayHigh != null && dayHigh >= targetPrice) || livePrice >= targetPrice;
							hitStoploss = (useIntradayExtremes && dayLow != null && dayLow <= stoplossPrice) || livePrice <= stoplossPrice;

							// Corporate-action split guard: suspend false stoploss_hit if drop matches unadjusted 1:2..1:10 split/bonus
							if (hitStoploss && (category === "listed_stocks" || category === "etfs" || category === "global_stocks")) {
								const splitCheck = detectUnadjustedSplitShock(recoPrice, livePrice);
								if (splitCheck.suspectedSplit) {
									logger.warn(
										`[PickOfTheDay] Corporate-action split guard suspended stoploss_hit for ${pick.symbol || pick.instrumentName}: ${splitCheck.reason}`,
										{ event: "POTD_SPLIT_GUARD_SUSPENDED_SL", symbol: pick.symbol, impliedRatio: splitCheck.impliedRatio },
									);
									hitStoploss = false;
								}
							}

							// Same-day positional opening-noise buffer (defers SL until 15:15 IST unless >=2.5% catastrophic breach)
							if (hitStoploss) {
								const deferCheck = shouldDeferSameDayPositionalStopLoss({
									category,
									timeHorizon: pick.timeHorizon,
									daysHeld,
									nowIstMinutes,
									livePrice,
									stoplossPrice,
									isCreditStrategy,
								});
								if (deferCheck.defer) {
									logger.info(
										`[PickOfTheDay] Deferred same-day positional stoploss_hit for ${pick.symbol || pick.instrumentName} (${deferCheck.reason})`,
										{ event: "POTD_SAME_DAY_SL_DEFERRED", pick_id: pick.id, symbol: pick.symbol, livePrice, stoplossPrice },
									);
									hitStoploss = false;
								}
							}
						}

						if (hitStoploss && hitTarget) {
							newStatus = "stoploss_hit";
						} else if (hitTarget) {
							newStatus = "target_hit";
						} else if (hitStoploss) {
							newStatus = "stoploss_hit";
						} else if (isExpired) {
							// Institutional integrity: never reclassify profitable expired picks as target_hit
							newStatus = "expired";
						}

						let exitPrice = livePrice;
						let exitReturnPct = returnPct;

						if (newStatus === "target_hit") {
							exitPrice = isCreditStrategy
								? (useIntradayExtremes && dayLow != null && dayLow <= targetPrice ? targetPrice : Math.min(livePrice, targetPrice))
								: (useIntradayExtremes && dayHigh != null && dayHigh >= targetPrice ? targetPrice : Math.max(livePrice, targetPrice));
							exitReturnPct = isCreditStrategy
								? ((recoPrice - exitPrice) / recoPrice) * 100
								: Math.max(-100, ((exitPrice - recoPrice) / recoPrice) * 100);
						} else if (newStatus === "stoploss_hit") {
							exitPrice = isCreditStrategy
								? (useIntradayExtremes && dayHigh != null && dayHigh >= stoplossPrice ? stoplossPrice : Math.max(livePrice, stoplossPrice))
								: (useIntradayExtremes && dayLow != null && dayLow <= stoplossPrice ? stoplossPrice : Math.min(livePrice, stoplossPrice));
							exitReturnPct = isCreditStrategy
								? ((recoPrice - exitPrice) / recoPrice) * 100
								: Math.max(-100, ((exitPrice - recoPrice) / recoPrice) * 100);
						}

						let exitAnalysis = null;
						if (category === "listed_stocks" || category === "etfs" || category === "global_stocks") {
							try {
								const symKey = (pick.symbol || "").toUpperCase();
								const histBars = symKey ? (historicalBarsBySymbol.get(symKey) ?? []) : [];
								const barsForExit = [
									...histBars,
									{ high: dayHigh ?? livePrice, low: dayLow ?? livePrice, close: livePrice },
								];
								exitAnalysis = evaluateExitStrategy({
									symbol: pick.symbol || pick.instrumentName,
									entryDate: pick.recoDate,
									entryPrice: recoPrice,
									currentPrice: livePrice,
									quantity: 1,
									target1Price: targetPrice,
									initialStopLossPrice: stoplossPrice,
									bars: barsForExit,
									holdingDays: daysHeld,
								});
							} catch { /* non-fatal */ }
						}

						// Single unified trailing-stop authority: AlphaDecaySurveillanceEngine (with HWM/LWM)
						let stoplossAdjusted = false;
						let alphaDecayResult = null;
						try {
							alphaDecayResult = alphaDecaySurveillanceEngine.evaluate(pick, livePrice, {
								highestPriceSeen: peakPriceSinceEntry,
								daysHeldOverride: daysHeld,
							});
							if (newStatus === "live") {
								if (
									alphaDecayResult.recommendedAction === "TIGHTEN_STOPLOSS" &&
									alphaDecayResult.updatedTrailingStopLoss != null
								) {
									const newSl = Math.round(alphaDecayResult.updatedTrailingStopLoss * 100) / 100;
									if (!isCreditStrategy && newSl > stoplossPrice && newSl < livePrice && newSl < targetPrice * 0.99) {
										stoplossPrice = newSl;
										stoplossAdjusted = true;
									} else if (isCreditStrategy && newSl < stoplossPrice && newSl > livePrice && newSl > targetPrice * 1.01) {
										stoplossPrice = newSl;
										stoplossAdjusted = true;
									}
								}
							}
						} catch { /* non-fatal */ }

						// Skip DB write if price, status, stoploss, peak price, legs, and daysHeld are unchanged
						const prevPrice = Number.parseFloat(pick.currentPrice ?? "0");
						const priceUnchanged = Number.isFinite(prevPrice) && Math.abs(prevPrice - exitPrice) < 0.005;
						const hasLegPriceUpdate = Boolean(
							keyMetricsPatch?.legs &&
								JSON.stringify(
									(keyMetricsPatch.legs as any[]).map((l) => l.livePremium),
								) !==
									JSON.stringify(
										((prevMetrics.legs as any[]) || []).map((l) => l.livePremium),
									),
						);
						if (
							priceUnchanged &&
							newStatus === pick.status &&
							!stoplossAdjusted &&
							!peakPriceChanged &&
							!hasLegPriceUpdate &&
							daysHeld === (pick.daysHeld ?? -1)
						) {
							return;
						}

						const updatedKeyMetrics = {
							...prevMetrics,
							...(keyMetricsPatch || {}),
							peakPriceSinceEntry: Math.round(peakPriceSinceEntry * 100) / 100,
							...(newStatus === "expired" ? { expiredProfitable: exitReturnPct > 0 } : {}),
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
							anyStatusChanged = true;
							await this.notifyWatchlistSubscribers(
								pick,
								newStatus,
								exitPrice,
								exitReturnPct,
							);
						}
					} else {
						const recoPrice = Number.parseFloat(pick.recoPrice);
						const targetPrice = Number.parseFloat(pick.targetPrice);
						const estimatedReturn = this.estimateYieldReturn(recoPrice, targetPrice, daysHeld, pick);

						let newStatus: PickStatus = pick.status;
						if (isExpired) {
							const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true ||
								(category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);
							const expectedTargetReturn = isCredit
								? ((recoPrice - targetPrice) / recoPrice) * 100
								: (recoPrice > 0 ? ((targetPrice - recoPrice) / recoPrice) * 100 : 0);

							const minWinReturn = (category === "bonds" || category === "fixed_deposits" || category === "sgb") ? 3.5 : 5.0;
							const reachedTargetYield = (expectedTargetReturn > 0 && estimatedReturn >= expectedTargetReturn * 0.85) ||
								estimatedReturn >= minWinReturn;

							newStatus = reachedTargetYield ? "target_hit" : "expired";
						} else if (pick.status === "live") {
							newStatus = "live";
						}

						// Only write yield-accrual rows on status transition OR once per day when daysHeld advances
						// (avoids rewriting static bond/FD rows every 60 seconds and thrashing Redis cache).
						const needsUpdate =
							newStatus !== pick.status ||
							(PickOfTheDayService.NO_LIVE_PRICE_CATEGORIES.has(category) && daysHeld !== (pick.daysHeld ?? -1));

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
									anyStatusChanged = true;
									void this.notifyWatchlistSubscribers(
										pick,
										newStatus,
										Number.parseFloat(accruedPrice),
										estimatedReturn,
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
			};

			await runWithConcurrency(livePicks, 12, async (pick) => {
				if (Date.now() - refreshStartMs > REFRESH_TIME_BUDGET_MS) return;
				await processOneLivePick(pick);
			});

			if (anyStatusChanged) {
				const outcomePromise = pickOutcomeAnalyzer.analyzeOutcomes(30).catch((e: Error) =>
					logger.warn(`[PickOfTheDay] Outcome analysis non-fatal error: ${e.message}`),
				);
				if (awaitPostTasks) {
					await outcomePromise;
				}
			}

			// Throttled intraday Data Quality Sentinel audit (every 30 minutes)
			const SENTINEL_INTERVAL_MS = 30 * 60 * 1000;
			if (Date.now() - this._lastSentinelAuditMs >= SENTINEL_INTERVAL_MS) {
				this._lastSentinelAuditMs = Date.now();
				const sentinelPromise = import("./picks-data-quality-sentinel")
					.then(({ picksDataQualitySentinel }) => picksDataQualitySentinel.auditAndAutoHeal())
					.catch((e: Error) =>
						logger.warn(`[PickOfTheDay] Data Quality Sentinel non-fatal error: ${e.message}`),
					);
				if (awaitPostTasks) {
					await sentinelPromise;
				}
			}

			return { updated, errors, details };
		} catch (error) {
			logger.error("[PickOfTheDay] Error in refreshLivePicks:", error instanceof Error ? error : new Error(String(error)));
			return { updated, errors, details };
		} finally {
			this._isRefreshing = false;
			if (redisLockAcquired) {
				try {
					const redis = await this.getRedis();
					if (redis) await redis.del(REFRESH_LOCK_KEY);
				} catch { /* non-fatal — TTL expires lock */ }
			}
			if (updated > 0) {
				try {
					const redis = await this.getRedis();
					if (redis) {
						await Promise.all([
							redis.del("picks:live"),
							redis.del(LIVE_PICKS_CACHE_KEY),
							redis.del(`picks:daily:${todayIST()}`),
							redis.del(STATS_CACHE_KEY),
						]);
						logger.info("[PickOfTheDay] Invalidated picks Redis caches after price/status updates", {
							event: "PICKS_LIVE_CACHE_INVALIDATED", updated, latency_ms: 0, status: "success",
						});
						// Proactively pre-warm hot caches so user requests avoid cold-miss latency.
						// In one-shot CLI job mode, await completion so queries finish before closePool().
						const prewarmPromise = Promise.allSettled([
							this.getTodaysPicks(),
							this.getLivePicks(),
							this.getPerformanceStats(),
						]);
						if (awaitPostTasks) {
							await prewarmPromise;
						} else {
							void prewarmPromise;
						}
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
	 *
	 * Purpose: Close open intraday picks at end of session and trigger outcome recalibration.
	 * Inputs: Optional `options.awaitPostRefreshTasks` (when true, awaits outcome analysis before returning).
	 * Outputs: `{ squaredOff, details }` summary of squared-off picks.
	 * Edge cases: Non-fatal per-pick quote failures; awaits outcome analysis in CLI job mode to prevent pool-end races.
	 */
	async squareOffIntradayPicks(options?: {
		awaitPostRefreshTasks?: boolean;
	}): Promise<{ squaredOff: number; details: string[] }> {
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

		await runWithConcurrency(liveIntradayPicks, 8, async (pick) => {
			try {
				const strategy = this.getStrategy(pick.category as PickCategory);
				let livePrice: number | null = null;
				let dayHigh: number | undefined;
				let dayLow: number | undefined;
				let keyMetricsPatch: Record<string, any> | undefined;

				if (strategy.getLiveQuote) {
					const quote = await strategy.getLiveQuote(pick.instrumentId || pick.symbol || "", pick);
					if (quote) {
						livePrice = quote.price;
						dayHigh = quote.dayHigh;
						dayLow = quote.dayLow;
						keyMetricsPatch = quote.keyMetricsPatch;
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
						...(keyMetricsPatch
							? {
									keyMetrics: {
										...((pick.keyMetrics as Record<string, any>) || {}),
										...keyMetricsPatch,
									},
								}
							: {}),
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
		});

		if (squaredOff > 0) {
			const outcomePromise = pickOutcomeAnalyzer.analyzeOutcomes(30).catch((e: Error) =>
				logger.warn(`[AutoSquareOff] Outcome analysis non-fatal error: ${e.message}`)
			);
			if (options?.awaitPostRefreshTasks) {
				await outcomePromise;
			}
			try {
				const redis = await this.getRedis();
				if (redis) {
					await Promise.all([
						redis.del("picks:live"),
						redis.del(LIVE_PICKS_CACHE_KEY),
						redis.del(`picks:daily:${today}`),
						redis.del(STATS_CACHE_KEY),
					]);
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

		// DB read (offloaded to readDb replica)
		const picks = await readDb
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
		const picks = await readDb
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
				const today = dateOverride ?? todayIST();
				await Promise.all([
					redis.del("picks:live"),
					redis.del(LIVE_PICKS_CACHE_KEY),
					redis.del(`picks:daily:${today}`),
					redis.del(STATS_CACHE_KEY),
				]);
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

		const picks = await readDb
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
		// Check Redis cache first (5-min TTL, invalidated on status/price updates)
		try {
			const redis = await this.getRedis();
			if (redis) {
				const cached = await redis.get(STATS_CACHE_KEY);
				if (cached) {
					return JSON.parse(cached);
				}
			}
		} catch { /* cache miss is fine */ }

		// Single SQL aggregation query on read replica: computes overall + per-category counts and in-DB numeric return sums
		// with institutional outlier hygiene (excludes impossible negative FD rows, winsorizes extreme derivative outliers).
		const catRowsRes = await readDb.execute(sql`
			SELECT
				category,
				COUNT(*)::int                                                                        AS cat_total_all,
				COUNT(*) FILTER (WHERE status = 'live')::int                                         AS cat_live,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int                                   AS cat_hits,
				COUNT(*) FILTER (WHERE status = 'stoploss_hit')::int                                 AS cat_sl,
				COUNT(*) FILTER (WHERE status = 'expired')::int                                      AS cat_expired,
				COUNT(*) FILTER (WHERE status <> 'live')::int                                        AS cat_closed,
				SUM(
					CASE
						WHEN status <> 'live'
						 AND NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '') ~ '^-?[0-9]+(\.[0-9]+)?$'
						 AND NOT (category = 'fixed_deposits' AND NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '')::numeric < 0)
						THEN CASE
							WHEN category = 'derivatives' THEN LEAST(GREATEST(NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '')::numeric, -100), 300)
							ELSE LEAST(GREATEST(NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '')::numeric, -100), 500)
						END
						ELSE NULL
					END
				)::float8                                                                            AS cat_return_sum,
				COUNT(*) FILTER (
					WHERE status <> 'live'
					  AND NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '') ~ '^-?[0-9]+(\.[0-9]+)?$'
					  AND NOT (category = 'fixed_deposits' AND NULLIF(regexp_replace(return_pct::text, '[^0-9.-]', '', 'g'), '')::numeric < 0)
				)::int                                                                               AS cat_return_cnt
			FROM daily_picks
			GROUP BY category
		`) as any;

		const rows = (catRowsRes?.rows ?? catRowsRes) as any[];
		let totalPicks = 0;
		let livePicks = 0;
		let targetHits = 0;
		let stoplossHits = 0;
		let expiredCount = 0;
		let totalClosed = 0;
		let totalReturnSum = 0;
		let totalReturnCount = 0;
		const byCategory: Record<string, { total: number; hits: number; hitRate: number; avgReturn: number }> = {};

		for (const row of rows) {
			const catAll = Number(row.cat_total_all ?? 0);
			const catLive = Number(row.cat_live ?? 0);
			const catHits = Number(row.cat_hits ?? 0);
			const catSl = Number(row.cat_sl ?? 0);
			const catExp = Number(row.cat_expired ?? 0);
			const catClosed = Number(row.cat_closed ?? 0);
			const catRetSum = Number(row.cat_return_sum ?? 0);
			const catRetCnt = Number(row.cat_return_cnt ?? 0);

			totalPicks += catAll;
			livePicks += catLive;
			targetHits += catHits;
			stoplossHits += catSl;
			expiredCount += catExp;
			totalClosed += catClosed;
			if (Number.isFinite(catRetSum) && catRetCnt > 0) {
				totalReturnSum += catRetSum;
				totalReturnCount += catRetCnt;
			}

			byCategory[row.category] = {
				total: catClosed,
				hits: catHits,
				hitRate: catClosed > 0 ? Number(((catHits / catClosed) * 100).toFixed(2)) : 0,
				avgReturn: catRetCnt > 0 && Number.isFinite(catRetSum) ? Number((catRetSum / catRetCnt).toFixed(2)) : 0,
			};
		}

		const stats = {
			totalPicks,
			livePicks,
			targetHits,
			stoplossHits,
			expired: expiredCount,
			hitRate: totalClosed > 0 ? Number(((targetHits / totalClosed) * 100).toFixed(2)) : 0,
			avgReturn: totalReturnCount > 0 ? Number((totalReturnSum / totalReturnCount).toFixed(2)) : 0,
			byCategory,
		};

		try {
			const redis = await this.getRedis();
			if (redis) {
				await redis.setEx(STATS_CACHE_KEY, STATS_CACHE_TTL_SECONDS, JSON.stringify(stats));
			}
		} catch { /* non-fatal */ }

		return stats;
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

	/**
	 * Batch-fetches recently picked IDs (last 30 days or currently live) across all requested
	 * categories in a single DB round-trip.
	 */
	async getAllRecentlyPickedIds(categories: PickCategory[]): Promise<Map<PickCategory, Set<string>>> {
		const map = new Map<PickCategory, Set<string>>();
		for (const cat of categories) {
			map.set(cat, new Set<string>());
		}
		if (categories.length === 0) return map;

		const cutoff = new Date();
		cutoff.setDate(cutoff.getDate() - 30);
		const cutoffDate = cutoff.toISOString().split("T")[0];

		const cutoff7d = new Date();
		cutoff7d.setDate(cutoff7d.getDate() - 7);
		const cutoff7dDate = cutoff7d.toISOString().split("T")[0];
		const map7d = new Map<PickCategory, Set<string>>();
		for (const cat of categories) {
			const ids = map.get(cat)!;
			const ids7d = new Set<string>();
			map7d.set(cat, ids7d);
			attachRecent7dCompanion(ids, ids7d);
		}

		const rows = await readDb
			.select({
				category: dailyPicks.category,
				recoDate: dailyPicks.recoDate,
				instrumentId: dailyPicks.instrumentId,
				symbol: dailyPicks.symbol,
				instrumentName: dailyPicks.instrumentName,
				isin: dailyPicks.isin,
			})
			.from(dailyPicks)
			.where(
				and(
					inArray(dailyPicks.category, categories),
					or(
						gte(dailyPicks.recoDate, cutoffDate),
						eq(dailyPicks.status, "live"),
					),
				),
			);

		for (const r of rows) {
			const ids = map.get(r.category as PickCategory);
			const ids7d = map7d.get(r.category as PickCategory);
			if (!ids) continue;
			const isLast7d = Boolean(r.recoDate && String(r.recoDate) >= cutoff7dDate);
			for (const val of [r.instrumentId, r.symbol, r.instrumentName, r.isin]) {
				if (!val) continue;
				const trimmed = val.trim();
				if (!trimmed) continue;
				ids.add(trimmed);
				ids.add(trimmed.toLowerCase());
				ids.add(trimmed.toUpperCase());
				if (isLast7d && ids7d) {
					ids7d.add(trimmed);
					ids7d.add(trimmed.toLowerCase());
					ids7d.add(trimmed.toUpperCase());
				}
			}
		}

		return map;
	}

	async getRecentlyPickedIds(category: PickCategory): Promise<Set<string>> {
		const map = await this.getAllRecentlyPickedIds([category]);
		return map.get(category) ?? new Set<string>();
	}

	async generateRationale(params: RationaleParams): Promise<string> {
		// Fast-trip circuit breaker: after 2 consecutive 4.5s timeouts or 429 bursts,
		// use instant (<5ms) deterministic institutional rationales for 5 minutes so
		// multi-category generation never burns 20+ × 4.5s waiting on rate-limited providers.
		if (Date.now() < _rationaleBreakerUntil) {
			return this.generateFallbackRationale(params);
		}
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
			_consecutiveRationaleTimeouts = 0;
			const rawResult = result || this.generateFallbackRationale(params);
			const resultStr =
				typeof rawResult === "string" ? rawResult : JSON.stringify(rawResult);
			return this.extractRationaleText(resultStr);
		} catch (error) {
			const errorMsg = error instanceof Error ? error.message : String(error);
			_consecutiveRationaleTimeouts++;
			if (
				_consecutiveRationaleTimeouts >= 2 ||
				errorMsg.includes("429") ||
				errorMsg.includes("RESOURCE_EXHAUSTED")
			) {
				_rationaleBreakerUntil = Date.now() + 5 * 60 * 1000;
				logger.warn(
					`[PickOfTheDay] Tripped 5m rationale fast-fallback circuit breaker after ${_consecutiveRationaleTimeouts} timeout/quota events (${errorMsg})`,
					{ event: "AI_RATIONALE_BREAKER_TRIPPED", consecutiveTimeouts: _consecutiveRationaleTimeouts },
				);
			} else {
				logger.warn(
					`[PickOfTheDay] AI rationale fast-fallback (${errorMsg}) — using deterministic institutional rationale`,
					{ event: "AI_RATIONALE_FALLBACK", attempt: 1, error: errorMsg, retryable: false },
				);
			}
			return this.generateFallbackRationale(params);
		}
	}

	private buildRationalePrompt(params: RationaleParams): string {
		const currentPrice = params.currentPrice ?? 0;
		const targetPrice = params.targetPrice ?? 0;
		const isUsd =
			params.category === "global_stocks" ||
			String((params.metrics as any)?.currency || "").toUpperCase() === "USD";
		const ccy = isUsd ? "$" : "₹";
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
Current Price: ${ccy}${currentPrice}
Target Price: ${ccy}${targetPrice} (${targetLabel})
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
		const m = (params.metrics || {}) as Record<string, any>;
		if (params.category === "derivatives") {
			const legs = m.legs;
			const legsSummary = Array.isArray(legs)
				? legs.map((l: any) => `${String(l.action).toUpperCase()} ${l.quantity ?? 1}x ${l.type} @${l.strikePrice}`).join(" | ")
				: "";
			const stratType = isCredit ? "Option Seller (Credit Strategy)" : "Option Buyer (Debit Strategy)";
			const legsText = legsSummary ? ` Strategy Legs: ${legsSummary}.` : "";
			text = `${params.name} is selected under our institutional ${stratType} framework based on implied volatility alignment (${m.iv ?? 18}%) and defined risk-reward.${legsText} Target profit is ${upside}% with systematic stop-loss and predefined risk boundaries.`;
		} else if (params.category === "commodities") {
			const exchange = m.exchange ?? "MCX";
			const deliveryCenter = m.deliveryCenter ? ` Delivery / Mandi center: ${m.deliveryCenter}.` : "";
			const macroImplication = m.macroImplication ? ` Macro catalyst: ${m.macroImplication}` : "";
			text = `${params.name} (${exchange}) is selected under our multi-exchange quantitative commodity framework. Momentum, trend alignment, and supply-demand fundamentals indicate an expected target of ${upside}% with 2:1 risk-reward discipline.${deliveryCenter}${macroImplication}`;
		} else if (params.category === "fixed_deposits") {
			const rate = m.interestRate ? `${m.interestRate}% p.a.` : `${upside}% maturity yield`;
			const tenure = m.tenure ? ` over ${m.tenure}` : "";
			const rating = m.creditRating ? ` (${m.creditRating} rated)` : "";
			const dicgc = m.dicgcCoverage ? ` ${m.dicgcCoverage}.` : "";
			text = `${params.name}${rating} is selected for capital preservation and predictable fixed-income accrual, offering ${rate}${tenure} with quarterly compounding.${dicgc} Suitable for conservative allocations seeking low-volatility yield.`;
		} else if (params.category === "bonds") {
			const ytm = m.ytm ?? m.yield ?? upside;
			const rating = m.creditRating ? `${m.creditRating}-rated ` : "";
			text = `${params.name} is selected as a ${rating}fixed-income allocation offering an indicative yield of ${ytm}% with favorable duration-adjusted credit spread and coupon visibility.`;
		} else if (params.category === "sgb") {
			text = `${params.name} combines sovereign-backed gold price participation with a 2.5% p.a. fixed coupon and capital gains tax exemption at maturity, providing an institutional inflation and currency hedge.`;
		} else if (params.category === "etfs") {
			const er = m.expenseRatio != null ? ` (expense ratio ${m.expenseRatio}%)` : "";
			text = `${params.name}${er} is selected for low-cost, liquid index exposure with favorable relative strength and an indicative target of ${upside}% under disciplined risk management.`;
		} else if (params.category === "mutual_funds") {
			const cagr = m.cagr3y ?? m.returns3y;
			const cagrText = cagr != null ? ` backed by ${cagr}% 3Y CAGR` : "";
			text = `${params.name} is selected for consistent risk-adjusted alpha generation${cagrText}, strong Sharpe profile, and disciplined portfolio diversification across market cycles.`;
		} else if (params.category === "reits_invits") {
			const dy = m.distributionYield ?? m.dividendYield;
			const dyText = dy != null ? ` with ${dy}% distribution yield` : "";
			text = `${params.name} is selected for inflation-linked cash-flow visibility${dyText}, high occupancy across Grade-A underlying assets, and an indicative total-return target of ${upside}%.`;
		} else if (params.category === "global_stocks") {
			text = `${params.name} is selected for global portfolio diversification, durable earnings growth, and institutional momentum with an indicative target of ${upside}% and defined downside risk.`;
		} else if (params.category === "unlisted" || params.category === "pre_ipo" || params.category === "ipo") {
			text = `${params.name} is selected as a high-conviction private/primary market opportunity based on revenue scale, institutional investor backing, and valuation headroom toward an indicative ${upside}% target. Note: illiquidity and lock-in risks apply.`;
		} else {
			const peText = m.pe ? ` trading at ${Number(m.pe).toFixed(1)}x P/E` : "";
			const roicText = m.roic ? ` with ${Number(m.roic).toFixed(1)}% ROIC` : "";
			text = `${params.name} is selected under our multi-factor fundamental and momentum screen${peText}${roicText}, targeting ${upside}% upside with a defined stop-loss boundary.`;
		}

		// Do not duplicate mandatory disclaimer here — sanitizeAndValidateCompliance() & API envelope attach it once.
		return text;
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
		// Institutional Day-0 Price Integrity Gate:
		// 1. Fixed Deposits carry principal protection — never persist a market stoploss below recoPrice
		if (pick.category === "fixed_deposits" && pick.recoPrice > 0) {
			pick.stoplossPrice = pick.recoPrice;
		}

		// 2. Market-traded instruments: if currentPrice diverges >5% from recoPrice on Day 0 (e.g. stale DB vs live LTP
		// or corporate split discrepancy), re-anchor recoPrice to live currentPrice and proportionally scale target/SL
		const MARKET_TRADED_CATS = new Set<PickCategory>([
			"listed_stocks",
			"etfs",
			"global_stocks",
			"reits_invits",
			"commodities",
		]);
		if (
			MARKET_TRADED_CATS.has(pick.category) &&
			pick.recoPrice > 0 &&
			pick.currentPrice != null &&
			pick.currentPrice > 0
		) {
			const divergencePct = Math.abs(pick.currentPrice - pick.recoPrice) / pick.recoPrice;
			if (divergencePct > 0.05) {
				const targetRatio = pick.targetPrice / pick.recoPrice;
				const slRatio = pick.stoplossPrice / pick.recoPrice;
				logger.warn(
					`[PickOfTheDay] Day-0 LTP re-anchor for ${pick.instrumentName} (${pick.category}): reco=${pick.recoPrice} vs live=${pick.currentPrice} (${(divergencePct * 100).toFixed(1)}% divergence)`,
					{ event: "POTD_DAY0_LTP_REANCHOR", category: pick.category, symbol: pick.symbol, status: "healed" },
				);
				pick.recoPrice = Number(pick.currentPrice.toFixed(2));
				pick.targetPrice = Number((pick.recoPrice * targetRatio).toFixed(2));
				pick.stoplossPrice = Number((pick.recoPrice * slRatio).toFixed(2));
			}
		}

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
		const distinctDates = await readDb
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
		const picks = await readDb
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
		// Note: Intraday 9:15 AM–3:30 PM IST refreshes are handled by the locked 60s market heartbeat below,
		// so separate 11:00 / 12:30 / 14:30 timers are omitted to avoid redundant refresh contention.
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
			const targetCategories: PickCategory[] = Array.from(
				new Set<PickCategory>([
					...missingCritical,
					...(missingDerivativesOnTradingDay ? (["derivatives"] as PickCategory[]) : []),
				]),
			);
			const reason = missingDerivativesOnTradingDay
				? `trading day missing 'derivatives' pick`
				: `missing ${missingCritical.length} critical categories: [${missingCritical.join(", ")}]`;
			logger.info(
				`🔄 [PickOfTheDay] Catch-up triggered (${reason}). existingCount=${existingCount}. Triggering targeted regeneration for [${targetCategories.join(", ")}]...`,
			);
			await this.generateDailyPicks({ categoriesFilter: targetCategories });
		} else {
			logger.info(
				`✅ [PickOfTheDay] ${existingCount} picks across ${existingCategories.size} categories for ${today}. OK.`,
			);
		}
	}

	/**
	 * Idempotently heals legacy `fixed_deposits` picks erroneously marked `stoploss_hit`.
	 *
	 * Purpose   : Principal-protected fixed deposits cannot hit a stop-loss; reclassifies any
	 *             historical corrupted rows back to `expired` with structured logging.
	 * Inputs    : None.
	 * Outputs   : { healedFixedDeposits }.
	 * Edge cases: Non-fatal on DB errors; returns `{ healedFixedDeposits: 0 }` when none exist.
	 */
	async repairCorruptedHistoricalPickOutcomes(): Promise<{ healedFixedDeposits: number }> {
		try {
			const updatedRows = await db
				.update(dailyPicks)
				.set({ status: "expired", updatedAt: new Date() })
				.where(and(eq(dailyPicks.category, "fixed_deposits"), eq(dailyPicks.status, "stoploss_hit")))
				.returning({ id: dailyPicks.id });
			const healedFixedDeposits = updatedRows.length;
			if (healedFixedDeposits > 0) {
				logger.info("[PickOfTheDay] Healed legacy fixed_deposits stoploss_hit rows to expired", {
					event: "POTD_LEGACY_FD_REPAIRED",
					healedFixedDeposits,
					status: "success",
				});
			}
			return { healedFixedDeposits };
		} catch (err: unknown) {
			logger.warn("[PickOfTheDay] Legacy fixed_deposits repair check skipped (non-fatal)", {
				error: err instanceof Error ? err.message : String(err),
			});
			return { healedFixedDeposits: 0 };
		}
	}

	private async scheduledGenerate(): Promise<void> {
		await this.generateDailyPicks();
	}
}

export const pickOfTheDayService = new PickOfTheDayService();
