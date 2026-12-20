import { Router, Request, Response, NextFunction } from "express";
import {
	pickOfTheDayService,
	PickCategory,
} from "../services/pick-of-the-day-service";
import { pickOutcomeAnalyzer } from "../services/pick-outcome-analyzer";
import { pickOperationsService } from "../services/picks/pick-operations-service";
import { z } from "zod";
import { requireAuth, requireAdmin } from "../middleware/roleMiddleware";
import {
	REGULATORY_DISCLAIMER,
	DATA_SOURCES,
	enrichPicksWithDataSource,
} from "./pick-of-the-day-utils";
import { formatPicksForRole } from "../services/advisory-output-formatter";
import { marketHolidayService } from "../services/market-holiday-service";
import { getVerifiedMacroBenchmarks } from "../services/market-brief-engine";

/**
 * Builds the institutional Single-Source-of-Truth (SSOT) macro regime payload for POTD.
 * Always anchors quantitative market benchmarks (G-Sec 10Y, Brent Crude, USD/INR, DXY, 10Y-2Y spread)
 * to `getVerifiedMacroBenchmarks("india")` so POTD can NEVER contradict the Daily Market Brief or
 * leak stale hardcoded constants (e.g. 74.2 / 6.82 / 102.4).
 */
async function buildUnifiedPotdMacroRegime(options: {
	todayIST: string;
	isMarketSessionDay: boolean;
	isMarketOpen: boolean;
	specialSession?: { name: string; startTime: string; endTime: string } | null;
}): Promise<Record<string, any>> {
	const ssot = await getVerifiedMacroBenchmarks("india", false);

	// Deterministically derive regime strictly from live SSOT macro indicators
	// (Brent Crude, 10Y G-Sec yield, USD/INR, DXY) so the HUD regime badge can NEVER
	// contradict the displayed macro stress tickers via a stale DB snapshot.
	const brent = Number(ssot.brentCrudeUsd ?? 0);
	const gsec = Number(ssot.gsec10YYield ?? 0);
	const usdInr = Number(ssot.usdInr ?? 0);
	const dxy = Number(ssot.dxyIndex ?? 0);

	// Calibrated to Dec 2026 RBI/CCIL neutral regime (consistent with macro-regime-classifier.ts:
	// USD/INR ₹95 stress band, 10Y G-Sec 7.60% stress band, Brent $85/$90 thresholds)
	const lbl: "stagflation" | "risk_off" | "goldilocks" | "risk_on" =
		brent >= 90 && (gsec >= 7.5 || usdInr >= 95 || dxy > 106)
			? "stagflation"
			: brent > 88 || gsec >= 7.6 || usdInr >= 95 || dxy > 106
				? "risk_off"
				: brent <= 80 && gsec <= 7.2 && usdInr < 91 && dxy <= 104
					? "goldilocks"
					: "risk_on";

	const sovereignSpreadBps = Math.round((ssot.gsec10YYield - ssot.us10YTreasury) * 100);

	return {
		snapshotDate: ssot.asOfDate || options.todayIST,
		regimeLabel: lbl,
		dxyBand: ssot.dxyBand,
		dxyIndex: ssot.dxyIndex,
		crudeRegime: ssot.crudeRegime,
		brentCrudeUsd: ssot.brentCrudeUsd,
		yieldCurveSlope: ssot.yieldCurveSlopeLabel,
		tenMinusTwoBps: ssot.tenMinusTwoBps,
		gsec10YYield: ssot.gsec10YYield,
		gsec2YYield: ssot.gsec2YYield,
		indiaCpi: ssot.indiaCpi,
		realYield10Y: ssot.realYield10Y,
		trepsWar: ssot.trepsWar,
		us10YTreasury: ssot.us10YTreasury,
		sovereignSpreadBps,
		usdInr: ssot.usdInr,
		fiiNetCr: ssot.fiiNetCr,
		diiNetCr: ssot.diiNetCr,
		dataMode: ssot.dataMode,
		provenanceTier: ssot.provenanceTier,
		isFallbackSnapshot: ssot.isFallbackSnapshot,
		engineVersion: "POTD-v3.1",
		calculationTimestamp: ssot.calculation_timestamp,
		isTradingDay: options.isMarketSessionDay,
		marketStatus: options.isMarketOpen ? "OPEN" : "CLOSED",
		specialSession: options.specialSession || undefined,
		aiPosture:
			lbl === "risk_on"
				? "Alpha Momentum + High Beta"
				: lbl === "risk_off"
					? "Defensive Yield + Capital Preservation"
					: lbl === "goldilocks"
						? "Broad-Based Growth + High Quality"
						: "Inflation Hedge + Sovereign Gold",
		postureSummary:
			lbl === "risk_on"
				? "Constructive macro tailwinds. POTD prioritizes breakout leaders and growth compounders."
				: lbl === "risk_off"
					? "Macro caution indicated. Engine tilts allocation toward sovereign gold, fixed income, and low-beta value."
					: lbl === "goldilocks"
						? "Balanced disinflationary growth regime. Engine favors GARP leaders and quality compounders."
						: "Elevated energy/yield/INR stress detected. Engine emphasizes inflation hedges, short duration, sovereign gold, and pricing-power leaders.",
	};
}
import { logger } from "../logger";
import { isWithinHorizonPlusOneMonth } from "@shared/pick-signals";

const watchlistAddSchema = z.object({
	pickId: z.number(),
	notes: z.string().optional(),
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

const proposalAddSchema = z.object({
	pickId: z.number(),
	proposalId: z.string().optional(),
	amount: z.number().optional(),
	notes: z.string().optional(),
});

const shareSchema = z.object({
	pickId: z.number(),
	channel: z.enum(["email", "whatsapp"]),
	recipientEmail: z.string().email().optional(),
	recipientPhone: z.string().optional(),
	customMessage: z.string().optional(),
});

const alertUpdateSchema = z.object({
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

// ── Fix K: Confidence decay curve ─────────────────────────────────────────────
// A pick published 45 days ago at confidenceScore 85 should not still display 85
// today — uncertainty grows as the pick ages toward expiry. Decay is linear from
// the initial score toward 50 (random) over the pick's full validity window.
// E.g. a 30-day pick at score 85 decays ~1.17 pts/day → score 50 at expiry.
function applyConfidenceDecay(picks: any[]): any[] {
	const now = Date.now();
	return picks.map((pick) => {
		if (!pick.recoDate || !pick.expiryDate || !pick.confidenceScore) return pick;
		try {
			const recoTs = new Date(pick.recoDate).getTime();
			const expiryTs = new Date(pick.expiryDate).getTime();
			const totalWindowMs = expiryTs - recoTs;
			if (totalWindowMs <= 0) return pick;
			const elapsedMs = Math.max(0, now - recoTs);
			const ageRatio = Math.min(1, elapsedMs / totalWindowMs); // 0 = fresh, 1 = at expiry
			// Linear interpolation: score → 50 as age → expiry
			const initial = pick.confidenceScore;
			const decayed = Math.round(initial - (initial - 50) * ageRatio);
			return {
				...pick,
				confidenceScore: decayed,
				keyMetrics: pick.keyMetrics
					? { ...pick.keyMetrics, confidenceDecayPct: Math.round(ageRatio * 100) }
					: pick.keyMetrics,
			};
		} catch (err) {
			logger.debug("[API/Picks] Confidence decay skipped for pick", {
				pickId: pick?.id,
				error: err instanceof Error ? err.message : String(err),
			});
			return pick;
		}
	});
}

const router = Router();

const TODAY_MEM_FRESH_MS = 2 * 60 * 1000; // 2m fresh in-memory fallback when Redis is unavailable
const TODAY_MEM_STALE_MS = 10 * 60 * 1000; // 10m SWR window for non-blocking background refresh
const TODAY_MEM_MAX_ENTRIES = 64;
const todayMemoryCache = new Map<string, { payload: any; cachedAt: number }>();
const todayInFlight = new Map<string, Promise<any>>();

/**
 * Purpose: Store a computed /api/picks/today payload in the bounded in-memory SWR cache.
 * Inputs: key - cache key, payload - response object.
 * Outputs: void.
 * Edge cases: Evicts oldest entry when cache exceeds TODAY_MEM_MAX_ENTRIES.
 */
function setTodayMemoryCache(key: string, payload: any): void {
	if (todayMemoryCache.size >= TODAY_MEM_MAX_ENTRIES && !todayMemoryCache.has(key)) {
		const oldestKey = todayMemoryCache.keys().next().value;
		if (oldestKey) todayMemoryCache.delete(oldestKey);
	}
	todayMemoryCache.set(key, { payload, cachedAt: Date.now() });
}

router.get("/today", async (req, res) => {
	try {
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];
		const rawHorizon = req.query.horizon as string | undefined;
		const categoryFilter = req.query.category as string | undefined;
		const excludeExpired = req.query.includeExpired === "false";
		const userRole = String((req as any).user?.role ?? "public");
		const todayCacheKey = `picks:today:v1:${todayIST}:${categoryFilter || "all"}:${rawHorizon || "all"}:${excludeExpired ? "1" : "0"}:${userRole}`;
		let redisClient: any = null;

		const buildTodayPayload = async () => {
			const isMarketSessionDay =
				marketHolidayService.isTradingDay(todayIST, "NSE") ||
				marketHolidayService.hasSpecialSession(todayIST, "NSE");

			let rawPicks: any[] = [];
			let isFallback = false;

			if (isMarketSessionDay) {
				rawPicks = await pickOfTheDayService.getTodaysPicks();
				if (rawPicks.length === 0) {
					// Autonomous self-heal: on a market open day during/past 8:45 AM IST window,
					// asynchronously trigger background catch-up generation so picks are populated automatically
					const nowIST = new Date(Date.now() + IST_OFFSET_MS);
					const timeInMinIST = nowIST.getUTCHours() * 60 + nowIST.getUTCMinutes();
					if (timeInMinIST >= 525) { // 8:45 AM IST or later
						logger.info(`[API/Picks] No picks for market day ${todayIST} at ${nowIST.getUTCHours()}:${nowIST.getUTCMinutes()} IST — triggering background catch-up generation`);
						pickOfTheDayService.catchUpIfNeeded().catch((err) =>
							logger.error("[API/Picks] Autonomous catchUpIfNeeded error:", err instanceof Error ? err : new Error(String(err)))
						);
					}
				}
			}

			if (rawPicks.length === 0) {
				rawPicks = await pickOfTheDayService.getMostRecentPicks();
				isFallback = rawPicks.length > 0;
			}

			const specialSession = marketHolidayService.getSpecialSession(todayIST, "NSE");
			const hasSpecialSession = !!specialSession;
			const nseStatus = marketHolidayService.getMarketStatus("NSE");

			// Pre-filter ?category and ?horizon BEFORE expensive live price/DB enrichment
			let preFilteredPicks = rawPicks;
			if (categoryFilter && categoryFilter !== "all") {
				preFilteredPicks = preFilteredPicks.filter((p) => p.category === categoryFilter);
			}
			if (rawHorizon && rawHorizon !== "all") {
				const targetH =
					rawHorizon === "ultra_short" ? "ultra_short_term"
					: rawHorizon === "short" ? "short_term"
					: rawHorizon === "medium" ? "medium_term"
					: rawHorizon === "long" ? "long_term"
					: rawHorizon;
				preFilteredPicks = preFilteredPicks.filter(
					(p) => p.timeHorizon === targetH || (targetH === "ultra_short_term" && p.timeHorizon === "ultra_short"),
				);
			}
			if (excludeExpired) {
				preFilteredPicks = preFilteredPicks.filter((p) => p.status !== "expired" && !p.isExpired);
			}

			// Run pick enrichment and unified SSOT Macro Regime Snapshot concurrently
			const [{ picks: rawEnriched, categoryLastUpdated }, macroRegime] = await Promise.all([
				enrichPicksWithDataSource(preFilteredPicks),
				buildUnifiedPotdMacroRegime({
					todayIST,
					isMarketSessionDay,
					isMarketOpen: nseStatus.isOpen,
					specialSession,
				}),
			]);

			// Fix K: apply confidence decay before sending to clients
			let picks = applyConfidenceDecay(rawEnriched);
			// Retain picks (including expired picks) through recommended horizon + 1 calendar month unless caller opts out
			picks = picks.filter((p) =>
				excludeExpired ? p.status !== "expired" && !p.isExpired : isWithinHorizonPlusOneMonth(p),
			);

			// ── Market Holiday Guard Rail: Intraday calls cannot be active on market holidays/weekends ──
			picks = picks.map((p) => {
				if (p.timeHorizon === "intraday") {
					const isTradingDay = p.recoDate
						? marketHolidayService.isTradingDay(p.recoDate, "NSE")
						: marketHolidayService.isTradingDay(new Date(), "NSE");
					if (!isTradingDay) {
						logger.info(
							`[API/Picks] Market holiday guard rail: pick ${p.symbol || p.instrumentName} horizon converted from 'intraday' to 'ultra_short_term' because ${p.recoDate} is not an NSE trading day.`,
						);
						return {
							...p,
							timeHorizon: "ultra_short_term",
						};
					}
				}
				return p;
			});

			const fallbackDate =
				isFallback && picks.length > 0 ? picks[0].recoDate : undefined;

			const todayPayload = {
				success: true,
				date: todayIST,
				isTradingDay: isMarketSessionDay,
				marketStatus: nseStatus.isOpen ? "OPEN" : "CLOSED",
				isWeekendOrHoliday: !isMarketSessionDay,
				specialSession: specialSession || undefined,
				macroRegime,
				// Role-adaptive depth: admin/agent see full scoring; retail sees headline rationale
				picks: formatPicksForRole(picks as any, (req as any).user?.role),
				categoryLastUpdated,
				lastRefreshedAt: new Date().toISOString(),
				dataSources: DATA_SOURCES,
				disclaimer: REGULATORY_DISCLAIMER,
				isFallback,
				fallbackDate,
				message:
					picks.length === 0
						? hasSpecialSession
							? `Special trading session scheduled today (${specialSession!.name}, ${specialSession!.startTime}–${specialSession!.endTime} IST).`
							: "No picks generated yet. Picks will be auto-generated daily at 9:00 AM IST."
						: isFallback
							? hasSpecialSession
								? `Special trading session today (${specialSession!.name}, ${specialSession!.startTime}–${specialSession!.endTime} IST). Showing latest picks from ${fallbackDate}.`
								: !isMarketSessionDay
									? `Markets are closed today (${new Date().toLocaleDateString("en-IN", { weekday: "long" })}). Showing latest active market picks from ${fallbackDate}.`
									: `Showing most recent picks from ${fallbackDate}. Today's picks will be generated shortly.`
							: undefined,
				meta: {
					timestamp: new Date().toISOString(),
					version: "3.0.0",
					outputDepth: userRole,
				},
			};

			if (picks.length > 0) {
				setTodayMemoryCache(todayCacheKey, todayPayload);
				if (redisClient) {
					redisClient.setEx(todayCacheKey, 120, JSON.stringify(todayPayload)).catch(() => {});
				}
			}
			return todayPayload;
		};

		// 1. In-memory SWR cache (protects latency even when Redis is unreachable)
		const memHit = todayMemoryCache.get(todayCacheKey);
		if (memHit) {
			const ageMs = Date.now() - memHit.cachedAt;
			if (ageMs < TODAY_MEM_FRESH_MS) {
				res.setHeader("X-Cache", "HIT-MEM");
				return res.json(memHit.payload);
			}
			if (ageMs < TODAY_MEM_STALE_MS) {
				if (!todayInFlight.has(todayCacheKey)) {
					const bgRefresh = buildTodayPayload()
						.catch((err) => {
							logger.warn("[API/Picks] Background SWR refresh failed for /today", {
								error: err instanceof Error ? err.message : String(err),
							});
						})
						.finally(() => {
							todayInFlight.delete(todayCacheKey);
						});
					todayInFlight.set(todayCacheKey, bgRefresh);
				}
				res.setHeader("X-Cache", "STALE-MEM");
				return res.json(memHit.payload);
			}
		}

		// 2. Non-blocking Redis check
		try {
			const { getSharedRedis } = await import("../utils/redis-client");
			redisClient = await getSharedRedis();
			if (redisClient) {
				const cached = await redisClient.get(todayCacheKey);
				if (cached) {
					const parsed = JSON.parse(cached);
					setTodayMemoryCache(todayCacheKey, parsed);
					res.setHeader("X-Cache", "HIT-REDIS");
					return res.json(parsed);
				}
			}
		} catch { /* non-fatal cache miss */ }

		// 3. Deduplicated cold computation
		let computePromise = todayInFlight.get(todayCacheKey);
		if (!computePromise) {
			computePromise = buildTodayPayload().finally(() => {
				todayInFlight.delete(todayCacheKey);
			});
			todayInFlight.set(todayCacheKey, computePromise);
		}
		const todayPayload = await computePromise;
		res.setHeader("X-Cache", "MISS");
		res.json(todayPayload);
	} catch (error) {
		logger.error("[API] Error fetching today's picks:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({
			success: false,
			error_code: "FETCH_TODAY_PICKS_FAILED",
			message: "Failed to fetch today's picks",
			retryable: true,
		});
	}
});

router.get("/macro-regime", async (req, res) => {
	try {
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];
		const isMarketTradingDay = marketHolidayService.isTradingDay(todayIST, "NSE");
		const specialSession = marketHolidayService.getSpecialSession(todayIST, "NSE");
		const hasSpecialSession = !!specialSession;
		const isMarketSessionDay = isMarketTradingDay || hasSpecialSession;
		const nseStatus = marketHolidayService.getMarketStatus("NSE");

		const macroRegime = await buildUnifiedPotdMacroRegime({
			todayIST,
			isMarketSessionDay,
			isMarketOpen: nseStatus.isOpen,
			specialSession,
		});

		res.json({
			success: true,
			data: macroRegime,
			meta: {
				timestamp: new Date().toISOString(),
				version: "POTD-Macro-v2.1",
			},
		});
	} catch (error) {
		logger.error("[API] Error in /macro-regime:", error);
		res.status(500).json({
			success: false,
			error_code: "FETCH_MACRO_REGIME_FAILED",
			message: "Failed to fetch macro regime",
		});
	}
});

router.get("/live", async (req, res) => {
	try {
		const rawLiveHorizon = (req.query.horizon as string | undefined) || "all";
		const categoryFilter = (req.query.category as string | undefined) || "all";
		const excludeExpired = req.query.includeExpired === "false";
		const page = Math.max(1, Number.parseInt(req.query.page as string) || 1);
		const limit = Math.min(Math.max(1, Number.parseInt(req.query.limit as string) || 60), 100);
		const cacheKey = `picks:live:v1:${categoryFilter}:${rawLiveHorizon}:${page}:${limit}:${excludeExpired ? "1" : "0"}`;

		// Short-TTL Redis cache (30s) to bring /api/picks/live p95 latency from ~1s down to <150ms
		let redisClient: any = null;
		try {
			const { getSharedRedis } = await import("../utils/redis-client");
			redisClient = await getSharedRedis();
			if (redisClient) {
				const cached = await redisClient.get(cacheKey);
				if (cached) {
					res.setHeader("X-Cache", "HIT");
					return res.json(JSON.parse(cached));
				}
			}
		} catch { /* non-fatal cache miss */ }

		let filteredPicks = await pickOfTheDayService.getLivePicks();

		// Support ?horizon=intraday|ultra_short_term|short_term|medium_term|long_term query filter
		if (rawLiveHorizon && rawLiveHorizon !== "all") {
			const targetH = rawLiveHorizon === "ultra_short" ? "ultra_short_term" : rawLiveHorizon === "short" ? "short_term" : rawLiveHorizon === "medium" ? "medium_term" : rawLiveHorizon === "long" ? "long_term" : rawLiveHorizon;
			filteredPicks = filteredPicks.filter((p) => p.timeHorizon === targetH || (targetH === "ultra_short_term" && p.timeHorizon === "ultra_short"));
		}

		// Support ?category=listed_stocks etc query filter
		if (categoryFilter && categoryFilter !== "all") {
			filteredPicks = filteredPicks.filter((p) => p.category === categoryFilter);
		}

		const total = filteredPicks.length;
		const offset = (page - 1) * limit;
		const targetPicks = filteredPicks.slice(offset, offset + limit);

		const [{ picks: allPicks, categoryLastUpdated }, maxUpdated] = await Promise.all([
			enrichPicksWithDataSource(targetPicks),
			pickOperationsService.getLastPickRefreshTimestamp(true),
		]);
		// Retain live & expired picks through (recommended time horizon + 1 month) for investor tracking & action
		const picks = allPicks.filter((p) =>
			excludeExpired ? p.status !== "expired" && !p.isExpired : isWithinHorizonPlusOneMonth(p),
		);

		const payload = {
			success: true,
			count: picks.length,
			total,
			page,
			limit,
			picks,
			categoryLastUpdated,
			lastRefreshedAt: maxUpdated || new Date().toISOString(),
			dataSources: DATA_SOURCES,
			disclaimer: REGULATORY_DISCLAIMER,
			meta: {
				timestamp: new Date().toISOString(),
				version: "3.0.0",
			},
		};

		if (redisClient) {
			const nowIstMins = ((new Date().getUTCHours() * 60 + new Date().getUTCMinutes()) + 330) % 1440;
			const isMarketHoursIst = nowIstMins >= 540 && nowIstMins <= 945; // 09:00 - 15:45 IST
			const liveCacheTtl = isMarketHoursIst ? 120 : 300;
			redisClient.setEx(cacheKey, liveCacheTtl, JSON.stringify(payload)).catch(() => {});
		}
		res.setHeader("X-Cache", "MISS");
		res.json(payload);
	} catch (error) {
		logger.error("[API] Error fetching live picks:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({
			success: false,
			error_code: "FETCH_LIVE_PICKS_FAILED",
			message: "Failed to fetch live picks",
			retryable: true,
		});
	}
});

router.get("/history", async (req, res) => {
	try {
		const category = req.query.category as PickCategory | undefined;
		const limit = Math.min(Math.max(1, Number.parseInt(req.query.limit as string) || 50), 200);

		const rawPicks = await pickOfTheDayService.getPickHistory(category, limit);
		const { picks, categoryLastUpdated } =
			await enrichPicksWithDataSource(rawPicks);
		res.json({
			success: true,
			count: picks.length,
			picks,
			dataSources: DATA_SOURCES,
			categoryLastUpdated,
			disclaimer: REGULATORY_DISCLAIMER,
		});
	} catch (error) {
		logger.error("[API] Error fetching pick history:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to fetch history" });
	}
});

let _tearsheetCache: { data: Record<string, unknown> | null; cachedAt: number } = {
	data: null,
	cachedAt: 0,
};
const TEARSHEET_CACHE_TTL_MS = 120_000;

/**
 * Purpose: Fetch and cache (120s TTL) institutional tearsheet + scorer calibration gates for /api/picks/stats.
 * Inputs: None.
 * Outputs: Tearsheet telemetry object or null if analytics services fail transiently.
 * Edge cases: Always degrades gracefully so core /api/picks/stats never throws on cold starts.
 */
async function getCachedInstitutionalTearsheet(): Promise<Record<string, unknown> | null> {
	if (
		_tearsheetCache.data &&
		Date.now() - _tearsheetCache.cachedAt < TEARSHEET_CACHE_TTL_MS
	) {
		return _tearsheetCache.data;
	}
	try {
		const [{ scorerCalibrationService }, { aiResponseCacheService }] =
			await Promise.all([
				import("../services/scorer-calibration-service"),
				import("../services/ai-response-cache-service"),
			]);
		const [report, categoryThresholds, calibrationEpoch, effectiveThreshold] =
			await Promise.all([
				pickOutcomeAnalyzer.analyzeOutcomes(90),
				scorerCalibrationService.getCategoryThresholdsSnapshot(),
				aiResponseCacheService.getCalibrationEpochAsync(),
				scorerCalibrationService.getEffectiveThreshold(),
			]);
		const ts = report?.institutionalTearsheet;
		const payload: Record<string, unknown> = {
			winRatePct: Number((report?.overallHitRate ?? 0).toFixed(2)),
			alphaLiftPct: Number((report?.alphaLiftPct ?? 0).toFixed(2)),
			benchmarkSource: report?.benchmarkSource ?? "hurdle_fallback_12pct",
			sharpeRatio: ts?.sharpeRatio ?? 0,
			sortinoRatio: ts?.sortinoRatio ?? 0,
			informationRatio: ts?.informationRatio ?? 0,
			profitFactor: ts?.profitFactor ?? 0,
			maxDrawdownPct: ts?.maxDrawdownPct ?? 0,
			totalAnalyzed: report?.totalClosedPicks ?? 0,
			openLivePicksCount: report?.openLivePicksCount ?? 0,
			openUnderwaterPicksCount: report?.openUnderwaterPicksCount ?? 0,
			openUnrealizedDrawdownPct: report?.openUnrealizedDrawdownPct ?? 0,
			isStatisticallySignificant: ts?.isStatisticallySignificant ?? false,
			minimumSampleMet: ts?.minimumSampleMet ?? false,
			categoryThresholds,
			effectiveGlobalThreshold: effectiveThreshold,
			calibrationEpoch,
			engineVersion: "POTD-Tearsheet-v2.1",
			calculationTimestamp: report?.generatedAt ?? new Date().toISOString(),
		};
		_tearsheetCache = { data: payload, cachedAt: Date.now() };
		return payload;
	} catch (err) {
		logger.warn("[API/Picks] Institutional tearsheet unavailable", {
			error: err instanceof Error ? err.message : String(err),
		});
		return _tearsheetCache.data;
	}
}

router.get("/stats", async (req, res) => {
	try {
		const [stats, maxUpdated, institutionalTearsheet] = await Promise.all([
			pickOfTheDayService.getPerformanceStats(),
			pickOperationsService.getLastPickRefreshTimestamp(false),
			getCachedInstitutionalTearsheet(),
		]);

		res.json({
			success: true,
			stats,
			institutionalTearsheet,
			asOfDate: new Date().toISOString(),
			lastDataRefresh: maxUpdated || new Date().toISOString(),
			dataSources: DATA_SOURCES,
			disclaimer: REGULATORY_DISCLAIMER,
		});
	} catch (error) {
		logger.error("[API] Error fetching pick stats:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to fetch stats" });
	}
});

router.post("/generate", requireAdmin, async (req, res) => {
	try {
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];
		const isMarketSessionDay =
			marketHolidayService.isTradingDay(todayIST, "NSE") ||
			marketHolidayService.hasSpecialSession(todayIST, "NSE");
		if (!isMarketSessionDay) {
			return res.status(400).json({
				success: false,
				error_code: "MARKET_CLOSED_HOLIDAY",
				message: `Cannot generate picks: ${todayIST} is a market holiday or weekend without any scheduled trading session (NSE closed). Daily market picks and intraday calls are disabled on non-trading days.`,
			});
		}
		const picks = await pickOfTheDayService.generateDailyPicks();
		res.json({
			success: true,
			message: `Generated ${picks.length} picks`,
			picks,
		});
	} catch (error) {
		logger.error("[API] Error generating picks:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to generate picks" });
	}
});

// Authenticated agents can call this to fill in missing categories for today.
// Unlike /generate (admin-only), this only generates for categories with 0 picks today.
router.post("/catchup", requireAuth, async (req, res) => {
	try {
		// Use IST date so Cloud Run (UTC) correctly identifies today in India time
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const today = new Date(Date.now() + IST_OFFSET_MS)
			.toISOString()
			.split("T")[0];
		const isMarketSessionDay =
			marketHolidayService.isTradingDay(today, "NSE") ||
			marketHolidayService.hasSpecialSession(today, "NSE");
		if (!isMarketSessionDay) {
			return res.json({
				success: true,
				message: `Skipping catch-up — ${today} is an NSE market holiday or weekend without any scheduled trading session. Markets are closed.`,
				existingCategories: [],
				generated: 0,
			});
		}
		const categoryCounts = await pickOperationsService.getCategoryCountsForDate(today);

		const existingCategories = new Set(
			categoryCounts.map((r: any) => r.category),
		);
		const allCategories = [
			"listed_stocks",
			"mutual_funds",
			"bonds",
			"unlisted",
			"global_stocks",
			"etfs",
			"reits_invits",
			"sgb",
			"fixed_deposits",
			"derivatives",
		];
		const missing = allCategories.filter((c) => !existingCategories.has(c));

		if (missing.length === 0) {
			return res.json({
				success: true,
				message: `All categories covered for ${today}. No catch-up needed.`,
				existingCategories: Array.from(existingCategories),
				generated: 0,
			});
		}

		logger.info(
			`[CatchUp] Agent triggered: Missing categories for ${today}: [${missing.join(", ")}]`,
		);
		const picks = await pickOfTheDayService.generateDailyPicks();
		res.json({
			success: true,
			message: `Catch-up generated ${picks.length} picks for missing categories: [${missing.join(", ")}]`,
			existingCategories: Array.from(existingCategories),
			missingCategories: missing,
			generated: picks.length,
		});
	} catch (error) {
		logger.error("[API] Error in catch-up generation:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to generate catch-up picks" });
	}
});

router.post("/update-statuses", requireAdmin, async (req, res) => {
	try {
		const result = await pickOfTheDayService.updatePickStatuses();
		res.json({
			success: true,
			message: `Updated ${result.updated} picks`,
			details: result.details,
		});
	} catch (error) {
		logger.error("[API] Error updating pick statuses:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to update statuses" });
	}
});

router.get("/admin/list", requireAdmin, async (req, res) => {
	try {
		const { category, status, limit = "50" } = req.query;

		const safeLimit = Math.min(Math.max(1, Number.parseInt(limit as string) || 50), 200);
		const picks = await pickOperationsService.listAdminPicks({
			category: category as string | undefined,
			status: status as string | undefined,
			limit: safeLimit,
		});

		const { picks: enrichedPicks } = await enrichPicksWithDataSource(picks);

		res.json({ success: true, picks: enrichedPicks });
	} catch (error) {
		logger.error("[API] Error listing picks:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to list picks" });
	}
});

router.get("/admin/:id", requireAdmin, async (req, res) => {
	try {
		const { id } = req.params;
		const pick = await pickOperationsService.getPickById(Number.parseInt(id));

		if (!pick) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		res.json({ success: true, pick });
	} catch (error) {
		logger.error("[API] Error fetching pick:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to fetch pick" });
	}
});

router.post("/admin/create", requireAdmin, async (req, res) => {
	try {
		const {
			category,
			instrumentId,
			instrumentName,
			isin,
			symbol,
			market,
			recoPrice,
			targetPrice,
			stoplossPrice,
			expiryDate,
			rationale,
			riskLevel,
			suitableFor,
			keyMetrics,
		} = req.body;

		const newPick = await pickOperationsService.createManualPick({
			category,
			instrumentId,
			instrumentName,
			isin,
			symbol,
			market,
			recoPrice,
			targetPrice,
			stoplossPrice,
			expiryDate,
			rationale,
			riskLevel,
			suitableFor,
			keyMetrics,
		});

		res.json({ success: true, pick: newPick });
	} catch (error) {
		logger.error("[API] Error creating pick:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to create pick" });
	}
});

router.patch("/admin/:id", requireAdmin, async (req, res) => {
	try {
		const { id } = req.params;
		const updated = await pickOperationsService.updatePickById(Number.parseInt(id), req.body);

		if (!updated) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		res.json({ success: true, pick: updated });
	} catch (error) {
		logger.error("[API] Error updating pick:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to update pick" });
	}
});

router.delete("/admin/:id", requireAdmin, async (req, res) => {
	try {
		const { id } = req.params;

		const deleted = await pickOperationsService.deletePickById(Number.parseInt(id));

		if (!deleted) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		res.json({ success: true, message: "Pick deleted" });
	} catch (error) {
		logger.error("[API] Error deleting pick:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to delete pick" });
	}
});

/**
 * DELETE /api/picks/admin/today
 * Admin-only: Deletes picks for today (optionally filtered by category e.g. commodities).
 * Allows operator to purge contaminated picks and trigger fresh generation.
 */
router.delete("/admin/today", requireAdmin, async (req, res) => {
	try {
		const category = req.query.category as string | undefined;
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];

		const deleted = await pickOperationsService.deleteTodayPicks(todayIST, category);

		logger.info(`[Admin] Deleted ${deleted.length} picks for today (${todayIST}), category: ${category || 'all'}`);
		res.json({ success: true, count: deleted.length, message: `Deleted ${deleted.length} picks for today` });
	} catch (error) {
		logger.error("[API] Error deleting today's picks:", error);
		res.status(500).json({ success: false, error: "Failed to delete today's picks" });
	}
});

/**
 * POST /api/picks/admin/force-generate
 * Admin-only: Force-generate today's picks immediately, bypassing market-holiday guards.
 * Use this for:
 *   - Recovery when holiday data is incorrect (e.g. wrong Muharram date)
 *   - Scheduler failure recovery without a full redeploy
 *   - QA / staging environment testing
 *
 * @body { overwrite?: boolean } — if true, clears today's picks before regenerating
 * @outputs { success, message, picksGenerated, date }
 */
router.post("/admin/force-generate", requireAdmin, async (req, res) => {
	const startTime = Date.now();
	try {
		const overwrite = req.body?.overwrite === true;
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const todayIST = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];

		logger.info("[API] Response info", {
			event: "PICKS_FORCE_GENERATE_TRIGGERED",
			user_id: (req as any).user?.id,
			date: todayIST,
			overwrite,
			latency_ms: Date.now() - startTime,
			status: "triggered",
		});

		if (overwrite) {
			// Delete today's picks first so fresh ones are created
			const deleted = await pickOperationsService.deletePicksByRecoDate(todayIST);
			logger.info(`[ForceGenerate] Cleared ${deleted.length} existing picks for ${todayIST}`);
		}

		// Run generation (bypasses holiday guard — admin's intent is explicit)
		await pickOfTheDayService.generateDailyPicks({ bypassHolidayGuard: true });

		// Count what was created
		const picksGenerated = await pickOperationsService.countPicksByRecoDate(todayIST);

		logger.info("[API] Response info", {
			event: "PICKS_FORCE_GENERATE_COMPLETE",
			user_id: (req as any).user?.id,
			date: todayIST,
			picks_generated: picksGenerated,
			latency_ms: Date.now() - startTime,
			status: "success",
		});

		res.json({
			success: true,
			message: `Force-generated ${picksGenerated} picks for ${todayIST}`,
			picksGenerated,
			date: todayIST,
			latency_ms: Date.now() - startTime,
		});
	} catch (error: any) {
		logger.error("[API] Response error", {
			event: "PICKS_FORCE_GENERATE_ERROR",
			user_id: (req as any).user?.id,
			error_code: "FORCE_GENERATE_FAILED",
			message: error.message,
			retryable: true,
			latency_ms: Date.now() - startTime,
			status: "error",
		});
		res.status(500).json({
			success: false,
			error_code: "FORCE_GENERATE_FAILED",
			message: error.message,
			retryable: true,
		});
	}
});


/**
 * GET /api/agent/picks/signal-efficacy
 * Returns the SignalEfficacyReport for closed picks over the last N days.
 * Shows per-signal lift scores, hit rates, and scoring weight hints.
 *
 * Query params:
 *   windowDays  number  Look-back window in days (default 90, max 365)
 *
 * @access  Admin only — advisory-grade data (FASP-AI v3.0)
 */
router.get("/signal-efficacy", requireAdmin, async (req: Request, res: Response) => {
	const start = Date.now();
	try {
		const rawDays = Number.parseInt(req.query.windowDays as string) || 90;
		const windowDays = Math.min(365, Math.max(7, rawDays)); // clamp 7–365

		const report = await pickOutcomeAnalyzer.analyzeOutcomes(windowDays);

		res.json({
			success: true,
			data: report,
			meta: {
				timestamp: new Date().toISOString(),
				version: "FASP-AI-v3.0",
				latency_ms: Date.now() - start,
			},
		});
	} catch (error) {
		const err = error instanceof Error ? error : new Error(String(error));
		logger.error("[API] Response error", {
			event: "SIGNAL_EFFICACY_ERROR",
			error_code: "ANALYSIS_FAILED",
			message: err.message,
			retryable: true,
			latency_ms: Date.now() - start,
			status: "error",
		});
		res.status(500).json({
			success: false,
			error_code: "ANALYSIS_FAILED",
			message: err.message,
			retryable: true,
		});
	}
});

/**
 * GET /api/agent/picks/generation-log
 * Fix M: Returns the last N pick generation run summaries including regime,
 * categories attempted, sector gate blocks, Gemini circuit status, and per-pick results.
 *
 * Query params:
 *   limit  number  Number of runs to return (default 7, max 30)
 *
 * @access Admin only
 */
router.get("/generation-log", requireAdmin, async (req: Request, res: Response) => {
	try {
		const limit = Math.min(30, Math.max(1, Number.parseInt(req.query.limit as string) || 7));
		const log = pickOfTheDayService.getGenerationLog(limit);
		res.json({
			success: true,
			data: log,
			meta: {
				timestamp: new Date().toISOString(),
				version: "FASP-AI-v3.0",
				count: log.length,
			},
		});
	} catch (error) {
		const err = error instanceof Error ? error : new Error(String(error));
		res.status(500).json({ success: false, error_code: "LOG_FETCH_FAILED", message: err.message, retryable: true });
	}
});

/**
 * GET /api/picks/admin/executive-scorecard
 * Returns the unified Executive Pick Quality & Surveillance Scorecard:
 * live anomalies (InvIT-in-stocks, Day-0 price dislocation, derivative structural breaches,
 * sector coverage starvation), telemetryBus engine fleet health, and prioritized upgrade backlog.
 *
 * @access Admin only
 */
router.get("/admin/executive-scorecard", requireAdmin, async (_req: Request, res: Response) => {
	try {
		const { picksDataQualitySentinel } = await import("../services/picks-data-quality-sentinel");
		const scorecard = await picksDataQualitySentinel.getExecutivePickQualityScorecard();
		res.json({
			success: true,
			data: scorecard,
			meta: {
				timestamp: scorecard.calculation_timestamp,
				version: scorecard.engine_version,
			},
		});
	} catch (error) {
		const err = error instanceof Error ? error : new Error(String(error));
		res.status(500).json({
			success: false,
			error_code: "EXECUTIVE_SCORECARD_FAILED",
			message: err.message,
			retryable: true,
		});
	}
});

/**
 * POST /api/agent/picks/pre-generate
 * Fix N: Triggers a T-1 async pre-generation dry run.
 * Pre-warms the AI alpha cache for all stock candidates so morning generation
 * completes in seconds instead of 30-60s.
 *
 * @access Admin only
 */
router.post("/pre-generate", requireAdmin, async (req: Request, res: Response) => {
	const start = Date.now();
	try {
		const result = await pickOfTheDayService.triggerPreGeneration();
		logger.info("[API] Response info", {
			event: "PRE_GENERATION_TRIGGERED",
			user_id: (req as any).user?.id,
			cached: result.cached,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({
			success: true,
			data: result,
			meta: {
				timestamp: new Date().toISOString(),
				version: "FASP-AI-v3.0",
				latency_ms: Date.now() - start,
			},
		});
	} catch (error) {
		const err = error instanceof Error ? error : new Error(String(error));
		res.status(500).json({ success: false, error_code: "PRE_GENERATE_FAILED", message: err.message, retryable: true });
	}
});

/**
 * GET /api/agent/picks/research/us-adr/:symbol
 * Fix L: Fetches research data for Indian ADRs (INFY, WIT, HDB, HDFC, etc.)
 * from Tickertape/Screener.in as a supplement to the AI alpha signal.
 * Returns price, PE, returns, sector, analyst rating if available.
 *
 * @access  Auth required
 */
router.get("/research/us-adr/:symbol", requireAuth, async (req: Request, res: Response) => {
	const start = Date.now();
	const { symbol } = req.params;
	if (!symbol || !/^[A-Z]{1,6}$/.test(symbol.toUpperCase())) {
		return res.status(400).json({ success: false, error_code: "INVALID_SYMBOL", message: "Invalid ticker symbol" });
	}
	const ticker = symbol.toUpperCase();
	try {
		// Parallelize Yahoo chart + quoteSummary fetches
		const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?range=1d&interval=1d`;
		const summaryUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${ticker}?modules=summaryDetail,defaultKeyStatistics,financialData`;
		const [yahooRes, summaryRes] = await Promise.all([
			fetch(yahooUrl, {
				headers: { "User-Agent": "Mozilla/5.0" },
				signal: AbortSignal.timeout(6000),
			}),
			fetch(summaryUrl, {
				headers: { "User-Agent": "Mozilla/5.0" },
				signal: AbortSignal.timeout(6000),
			}),
		]);
		let price: number | null = null;
		let change1d: number | null = null;
		if (yahooRes.ok) {
			const yJson = await yahooRes.json() as any;
			const meta = yJson?.chart?.result?.[0]?.meta;
			price = meta?.regularMarketPrice ?? null;
			change1d = meta && meta.previousClose
				? Math.round(((meta.regularMarketPrice - meta.previousClose) / meta.previousClose) * 10000) / 100
				: null;
		}

		let pe: number | null = null;
		let eps: number | null = null;
		let analystRating: string | null = null;
		let sector: string | null = null;
		if (summaryRes.ok) {
			const sJson = await summaryRes.json() as any;
			const detail = sJson?.quoteSummary?.result?.[0];
			pe = detail?.summaryDetail?.trailingPE?.raw ?? null;
			eps = detail?.defaultKeyStatistics?.trailingEps?.raw ?? null;
			analystRating = detail?.financialData?.recommendationKey ?? null;
			sector = detail?.summaryDetail?.sector ?? null;
		}

		res.json({
			success: true,
			data: {
				symbol: ticker,
				exchange: "NYSE/NASDAQ",
				isADR: true,
				price,
				change1dPct: change1d,
				pe: pe !== null ? Math.round(pe * 100) / 100 : null,
				eps,
				sector,
				analystRating,
				disclaimer: "US ADR data sourced from Yahoo Finance. This is a research tool — not a recommendation. FASP-AI v3.0.",
			},
			meta: {
				timestamp: new Date().toISOString(),
				version: "FASP-AI-v3.0",
				latency_ms: Date.now() - start,
			},
		});
	} catch (error) {
		const err = error instanceof Error ? error : new Error(String(error));
		res.status(500).json({ success: false, error_code: "ADR_FETCH_FAILED", message: err.message, retryable: true });
	}
});

export default router;
