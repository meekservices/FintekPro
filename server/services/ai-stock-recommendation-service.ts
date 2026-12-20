// @ts-nocheck
import { db, readDb } from "../db";
import { dailyPicks, listedStocks, stockFinancialMetrics } from "@shared/schema";
import {
	eq,
	and,
	desc,
	asc,
	gte,
	lte,
	sql,
	inArray,
	ilike,
	or,
	isNotNull,
} from "drizzle-orm";
import {
	computeDynamicInstrumentSignal,
	type DynamicSignalType,
} from "@shared/pick-signals";
import { financialMetricsCalculator } from "./financial-metrics-calculator";
import {
	getEnrichedStockSnapshot,
	getEnrichedStockSnapshotsFromMaster,
	type EnrichedStockSnapshot,
} from "./screener/enriched-stock-data";
import { unifiedAIRecommendationEngine } from "./unified-ai-recommendation-engine";
import { unifiedStockPriceService } from "./unified-stock-price-service";
import { aiResponseCacheService } from "./ai-response-cache-service";
import { logger } from "../logger";
import { getFinancialData } from "../modules/research/dataService";
import { indianApiService } from "./indian-api-service";
import { marketHolidayService } from "./market-holiday-service";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { telemetryBus } from "./engine-telemetry-bus";
import { aiGovernanceEngine } from "./ai-governance";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { scorerCalibrationService } from "./scorer-calibration-service";

export interface StockRecommendation {
	id: string;
	symbol: string;
	companyName: string;
	exchange: string;
	sector: string;
	industry?: string;
	marketCap: string;

	currentPrice: number;
	entryPrice: number;
	targetPrice: number;
	stopLoss: number;

	signal: DynamicSignalType;
	fintekproRating: number;
	confidence: number;
	riskScore: number;
	dynamicAction?: string;
	dynamicReason?: string;
	engine_version?: string;
	calculation_timestamp?: string;

	expectedReturn: number;
	timeHorizon: string;
	timeHorizonDays: number;

	fundamentals: {
		peRatio?: number;
		pbRatio?: number;
		roe?: number;
		roce?: number;
		eps?: number;
		dividendYield?: number;
		debtToEquity?: number;
		currentRatio?: number;
	};

	technicals: {
		rsi: number;
		macd: string;
		movingAvg50: number;
		movingAvg200: number;
		weekHigh52: number;
		weekLow52: number;
		volumeTrend: string;
	};

	returns: {
		returns1M?: number;
		returns3M?: number;
		returns6M?: number;
		returns1Y?: number;
		returns3Y?: number;
	};

	rationale: string;
	keyFactors: string[];
	riskFactors: string[];

	taxImplications: {
		holdingPeriod: string;
		stcgRate: number;
		ltcgRate: number;
		ltcgExemption: number;
		taxTip: string;
	};

	generatedAt: Date;
	modelVersion?: string;
	engineVersion?: string;
}

export interface StockRecommendationFilters {
	sectors?: string[];
	marketCap?: string[];
	riskLevel?: "conservative" | "moderate" | "aggressive" | "very_aggressive";
	timeHorizon?:
		| "intraday"
		| "ultra_short_term"
		| "ultra_short"
		| "short_term"
		| "medium_term"
		| "long_term";
	investmentAmount?: number;
	signalTypes?: ("buy" | "sell" | "hold")[];
	minFintekproRating?: number;
	maxResults?: number;
	includeAIAnalysis?: boolean;
}

interface ScoredStock {
	stock: any;
	fundamentalScore: number;
	technicalScore: number;
	momentumScore: number;
	valuationScore: number;
	qualityScore: number;
	totalScore: number;
	liveData?: any;
	advancedMetrics?: {
		piotroskiFScore?: number;
		altmanZScore?: number;
		earningsQualityRatio?: number;
		pegRatio?: number;
		evToEbitda?: number;
		roic?: number;
	};
}

/**
 * SEBI / FintekPro Market Cap Classification Guardrail
 * Accurately classifies Indian stocks by market capitalization threshold
 * rather than defaulting blindly to "Large Cap".
 */
export function resolveMarketCapCategory(stock: any): string {
	const sym = String(stock?.symbol ?? "").toUpperCase();

	// Check SME series and known SME / Micro Cap stocks
	if (
		sym === "SERVICE" ||
		stock?.series === "SM" ||
		sym.includes("-SM") ||
		String(stock?.companyName ?? "").toLowerCase().includes("sme")
	) {
		return "Micro Cap";
	}

	const valCr = Number(stock?.marketCapValue ?? stock?.marketCapCr ?? 0);
	if (valCr > 20000) return "Large Cap";
	if (valCr >= 5000) return "Mid Cap";
	if (valCr >= 500) return "Small Cap";
	if (valCr > 0) return "Micro Cap";

	const LARGE_CAP_SYMBOLS = new Set([
		"RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "HINDUNILVR", "SBIN",
		"BHARTIARTL", "ITC", "KOTAKBANK", "LT", "AXISBANK", "HCLTECH", "BAJFINANCE",
		"ASIANPAINT", "MARUTI", "SUNPHARMA", "TITAN", "ULTRACEMCO", "TATAMOTORS",
		"WIPRO", "NTPC", "ONGC", "JSWSTEEL", "POWERGRID", "M&M", "COALINDIA",
		"TATASTEEL", "ADANIENT", "ADANIPORTS", "ADANIPOWER", "BPCL", "HINDZINC"
	]);
	if (LARGE_CAP_SYMBOLS.has(sym)) return "Large Cap";

	const rawCap = String(stock?.marketCap ?? "").toLowerCase();
	if (rawCap.includes("large")) return "Large Cap";
	if (rawCap.includes("mid")) return "Mid Cap";
	if (rawCap.includes("small")) return "Small Cap";
	if (rawCap.includes("micro") || rawCap.includes("sme")) return "Micro Cap";

	return "Small Cap";
}

class AIStockRecommendationService {
	private recommendationCache = new Map<
		string,
		{ recommendations: StockRecommendation[]; timestamp: Date }
	>();
	private inFlightComputations = new Map<
		string,
		Promise<StockRecommendation[]>
	>();
	private lastSeenCalibrationEpoch = "epoch-0";
	private readonly CACHE_TTL_MS = 10 * 60 * 1000; // 10m cache; live quotes & dynamic signals refresh on every hit
	private readonly STALE_TTL_MS = 30 * 60 * 1000; // 30m SWR window for non-blocking background refresh
	private readonly AI_SYNTHESIS_TIMEOUT_MS = 1800; // Strict sub-2s cap to keep Cloud Run p95 < 3000ms
	private readonly BUDGET_2024_STCG_RATE = 20;
	private readonly BUDGET_2024_LTCG_RATE = 12.5;
	private readonly LTCG_EXEMPTION_LIMIT = 125000;

	constructor() {
		const status = unifiedAIRecommendationEngine.getStatus();
		logger.info(
			`✅ AI Stock Recommendation Service initialized via Unified Engine (primary: ${status.primary})`,
		);
	}

	clearCache(): void {
		this.recommendationCache.clear();
	}

	/**
	 * Purpose: Return smart stock recommendations with live quote refresh, SWR caching, and in-flight deduplication.
	 * Inputs: filters - StockRecommendationFilters (sectors, marketCap, riskLevel, timeHorizon, signalTypes, maxResults, includeAIAnalysis).
	 * Outputs: Promise<StockRecommendation[]> with refreshed live quotes and dynamic signals.
	 * Edge cases: Non-trading day intraday requests are downgraded to ultra_short_term; stale cache entries refresh asynchronously.
	 */
	async getSmartRecommendations(
		filters: StockRecommendationFilters = {},
	): Promise<StockRecommendation[]> {
		const {
			timeHorizon = "medium_term",
		} = filters;

		// ── Market Holiday Guard Rail: Intraday calls prohibited on holidays/weekends ──
		let effectiveTimeHorizon = timeHorizon;
		const isMarketTradingDay = marketHolidayService.isTradingDay(new Date(), "NSE");
		if (effectiveTimeHorizon === "intraday" && !isMarketTradingDay) {
			logger.warn(
				`[FASP-AI] Guard Rail: Intraday recommendation requested on non-trading day/holiday. Downgrading to ultra_short_term.`,
				{ event: "INTRADAY_ON_HOLIDAY_PREVENTED", user_id: "system", latency_ms: 0, status: "downgraded" },
			);
			effectiveTimeHorizon = "ultra_short_term";
		}
		const effectiveFilters = { ...filters, timeHorizon: effectiveTimeHorizon };

		const calibrationEpoch = await aiResponseCacheService.getCalibrationEpochAsync();
		if (this.lastSeenCalibrationEpoch !== calibrationEpoch) {
			this.recommendationCache.clear();
			this.lastSeenCalibrationEpoch = calibrationEpoch;
		}

		const cacheKey = JSON.stringify(effectiveFilters);
		const cached = this.recommendationCache.get(cacheKey);
		const now = Date.now();
		if (cached) {
			const ageMs = now - cached.timestamp.getTime();
			if (ageMs < this.CACHE_TTL_MS) {
				await this.refreshLiveQuotesAndDynamicSignals(cached.recommendations);
				return cached.recommendations;
			}
			if (ageMs < this.STALE_TTL_MS) {
				// Stale-while-revalidate: serve cached picks with fresh live quotes immediately and refresh in background
				if (!this.inFlightComputations.has(cacheKey)) {
					const bgPromise = this.computeSmartRecommendations(
						filters,
						effectiveFilters,
						effectiveTimeHorizon,
						cacheKey,
					)
						.catch((err) => {
							logger.warn("[AIStockRecommendation] Background SWR refresh failed", {
								event: "STOCK_REC_SWR_REFRESH_FAILED",
								user_id: "system",
								latency_ms: Date.now() - now,
								status: "warning",
								error: (err as Error)?.message || String(err),
							});
							return cached.recommendations;
						})
						.finally(() => {
							this.inFlightComputations.delete(cacheKey);
						});
					this.inFlightComputations.set(cacheKey, bgPromise);
				}
				await this.refreshLiveQuotesAndDynamicSignals(cached.recommendations);
				return cached.recommendations;
			}
		}

		const tier2Cached = await aiResponseCacheService.getAsync<StockRecommendation[]>(
			"stock_recommendation",
			{ filters: effectiveFilters, __calibrationEpoch: calibrationEpoch },
		);
		if (tier2Cached && tier2Cached.length > 0) {
			const hydrated = tier2Cached.map((r) => ({ ...r }));
			this.recommendationCache.set(cacheKey, {
				recommendations: hydrated,
				timestamp: new Date(),
			});
			await this.refreshLiveQuotesAndDynamicSignals(hydrated);
			return hydrated;
		}

		const existingInFlight = this.inFlightComputations.get(cacheKey);
		if (existingInFlight) {
			return existingInFlight;
		}

		const computePromise = this.computeSmartRecommendations(
			filters,
			effectiveFilters,
			effectiveTimeHorizon,
			cacheKey,
		).finally(() => {
			this.inFlightComputations.delete(cacheKey);
		});
		this.inFlightComputations.set(cacheKey, computePromise);
		return computePromise;
	}

	/**
	 * Purpose: Execute DB screening, multi-factor scoring, optional AI synthesis, UICS consensus, and governance checks.
	 * Inputs: filters, effectiveFilters, effectiveTimeHorizon, cacheKey.
	 * Outputs: Promise<StockRecommendation[]> cached on completion.
	 * Edge cases: Falls back to rule-based recommendations on DB or AI failure without crashing.
	 */
	private async computeSmartRecommendations(
		filters: StockRecommendationFilters,
		effectiveFilters: StockRecommendationFilters,
		effectiveTimeHorizon: StockRecommendationFilters["timeHorizon"],
		cacheKey: string,
	): Promise<StockRecommendation[]> {
		const t0 = Date.now();
		const {
			sectors = [],
			marketCap = [],
			riskLevel = "moderate",
			investmentAmount = 100000,
			signalTypes = ["buy", "hold"],
			minFintekproRating = 3,
			maxResults = 10,
			includeAIAnalysis = true,
		} = filters;

		try {
			const conditions: any[] = [
				isNotNull(listedStocks.currentPrice),
				isNotNull(listedStocks.symbol),
			];

			if (sectors.length > 0) {
				conditions.push(inArray(listedStocks.sector, sectors));
			}

			if (marketCap.length > 0) {
				conditions.push(inArray(listedStocks.marketCap, marketCap));
			}

			let eligibleStocks = await readDb
				.select()
				.from(listedStocks)
				.where(and(...conditions))
				.orderBy(sql`${listedStocks.marketCapValue} DESC NULLS LAST`)
				.limit(100);

			// 1. SEBI Surveillance, Penny Price Floor & Micro-Cap Guardrail
			const SURVEILLANCE_SERIES = new Set(["BE", "BZ", "SM", "ST", "XT", "Z"]);
			const allowMicroCap = marketCap.some((m) => m.toLowerCase().includes("micro"));
			const restrictSmallCap = marketCap.some((m) => m.toLowerCase().includes("small"));
			eligibleStocks = eligibleStocks.filter((s: any) => {
				const priceNum = Number.parseFloat(s.currentPrice || "0");
				if (!Number.isFinite(priceNum) || priceNum < (restrictSmallCap || allowMicroCap ? 10 : 20)) return false;
				const seriesFlag = String(s.series || "").trim().toUpperCase();
				if (SURVEILLANCE_SERIES.has(seriesFlag)) return false;
				if (!allowMicroCap && resolveMarketCapCategory(s) === "Micro Cap") return false;
				return true;
			});

			// Prefer researched institutional candidates (known sector / fundamentals / >= 500 Cr cap) when available
			const researchedPool = eligibleStocks.filter((s: any) => {
				const symU = String(s.symbol || "").toUpperCase();
				const hasSector = s.sector && s.sector !== "Unknown";
				const hasMcap = Number(s.marketCapValue ?? 0) >= 500;
				const hasFund =
					s.peRatio != null ||
					s.roe != null ||
					s.roce != null ||
					this.FUNDAMENTALS_CACHE[symU] !== undefined;
				return (hasSector && hasFund) || hasMcap || this.FUNDAMENTALS_CACHE[symU] !== undefined;
			});
			if (researchedPool.length >= Math.min(maxResults, 5)) {
				eligibleStocks = researchedPool;
			}

			// Active Macro Volatility Gate: avoid speculative intraday during RISK_OFF / contraction regimes
			const preMacroCtx = centralMacroContextBus.getSynchronousSnapshot();
			const isMacroStress =
				preMacroCtx.macroRegime === "GLOBAL_RISK_OFF" ||
				preMacroCtx.macroRegime === "LIQUIDITY_CONTRACTION" ||
				preMacroCtx.macroRegime === "RISK_OFF";
			if (isMacroStress && effectiveTimeHorizon === "intraday") {
				effectiveTimeHorizon = "ultra_short_term";
			}

			if (eligibleStocks.length < 10) {
				const defaultPool = await this.getDefaultStockPool();
				eligibleStocks = [
					...eligibleStocks,
					...defaultPool.slice(0, 10 - eligibleStocks.length),
				];
			}

			const stocksWithLiveData = await this.enhanceWithLiveData(eligibleStocks);
			// Post-live quote Guardrail: exclude circuit-locked counters (>= 9.5%) & illiquid counters (< ₹50L turnover when volume known)
			const liquidNonCircuitStocks = stocksWithLiveData.filter((s: any) => {
				const dayChg = Math.abs(Number(s?.liveData?.dayChangePercent ?? 0));
				if (dayChg >= 9.5) return false;
				const vol = Number(s?.liveData?.volume ?? s?.averageVolume ?? 0);
				const ltp = Number(s?.liveData?.currentPrice ?? s?.currentPrice ?? 0);
				if (vol > 0 && ltp > 0 && vol * ltp < 5_000_000) return false;
				return true;
			});
			const finalStockPool =
				liquidNonCircuitStocks.length >= Math.min(maxResults, 5)
					? liquidNonCircuitStocks
					: stocksWithLiveData;

			const scoredStocks = finalStockPool.map((stock) =>
				this.scoreStock(stock, riskLevel),
			);
			scoredStocks.sort((a, b) => b.totalScore - a.totalScore);

			// Guardrail: Sector Diversification Cap when "All Sectors" mode is active (max 3 per sector for baskets >=5)
			let topStocks: ScoredStock[] = [];
			if (sectors.length === 0 && maxResults >= 5) {
				const sectorCounts = new Map<string, number>();
				const targetPoolSize = maxResults * 2;
				for (const item of scoredStocks) {
					const secKey = String(item.stock?.sector || "Other").trim();
					const cnt = sectorCounts.get(secKey) || 0;
					if (cnt < 3) {
						topStocks.push(item);
						sectorCounts.set(secKey, cnt + 1);
					}
					if (topStocks.length >= targetPoolSize) break;
				}
				if (topStocks.length < maxResults) {
					const selectedSyms = new Set(topStocks.map((t) => t.stock.symbol));
					for (const item of scoredStocks) {
						if (!selectedSyms.has(item.stock.symbol)) topStocks.push(item);
						if (topStocks.length >= targetPoolSize) break;
					}
				}
			} else {
				topStocks = scoredStocks.slice(0, maxResults * 2);
			}

			let recommendations: StockRecommendation[] = [];

			if (includeAIAnalysis) {
				recommendations = await this.generateAIRecommendations(
					topStocks,
					effectiveFilters,
				);
			} else {
				recommendations = topStocks.map((scored) =>
					this.buildRuleBasedRecommendation(scored, effectiveTimeHorizon, riskLevel),
				);
			}

			recommendations = recommendations
				.filter((r) => r.fintekproRating >= minFintekproRating)
				.filter((r) => {
					if (
						signalTypes.includes("buy") &&
						(r.signal === "buy" || r.signal === "strong_buy")
					)
						return true;
					if (signalTypes.includes("hold") && r.signal === "hold") return true;
					if (
						signalTypes.includes("sell") &&
						(r.signal === "sell" || r.signal === "strong_sell")
					)
						return true;
					return false;
				})
				.slice(0, maxResults);

			await Promise.all(
				recommendations.map((r) =>
					this.ensureCompleteRecommendationMetrics(r),
				),
			);

			// Enrich recommendations with live licensed Upstox LTP tick data and anchor genuine Reco Entry prices
			await this.refreshLiveQuotesAndDynamicSignals(recommendations, true);

			// Cross-Engine Institutional Sync: Canonical symbol normalization, UICS quarantine, AAGE & FASP guardrails
			const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
			const calibratedThreshold = await scorerCalibrationService.getEffectiveThreshold().catch(() => 65);
			const syncedRecommendations: StockRecommendation[] = [];

			for (const rec of recommendations) {
				const canonical = resolveCanonicalEquityIdentity({
					symbol: rec.symbol,
					name: rec.companyName,
				});
				rec.symbol = canonical?.symbol || rec.symbol;
				rec.companyName = canonical?.name || rec.companyName;

				const deskScore = Math.min(100, Math.max(0, Math.round(rec.confidence || rec.fintekproRating * 20)));
				const uicsSignalRating =
					rec.signal === "strong_buy"
						? "STRONG BUY"
						: rec.signal === "buy"
							? "BUY"
							: rec.signal === "hold"
								? "HOLD"
								: rec.signal === "sell"
									? "SELL"
									: "STRONG SELL";

				const evalRes = await unifiedInstrumentConsensusService
					.evaluateConsensus({
						symbol: rec.symbol,
						instrumentName: rec.companyName,
						signals: {
							research: {
								rating: uicsSignalRating,
								score: deskScore,
								rationale: rec.reasoning?.[0] || `${rec.symbol} equity model score ${deskScore}`,
								updatedAt: new Date().toISOString(),
							},
						},
					})
					.catch(() => null);

				if (
					evalRes &&
					(evalRes.allowedForBuy === false || evalRes.isBuyAllowed === false) &&
					(rec.signal === "buy" || rec.signal === "strong_buy")
				) {
					rec.signal = "hold";
					rec.fintekproRating = Math.min(rec.fintekproRating, 3);
					rec.dynamicAction = "Hold · UICS Quarantine Review";
					rec.reasoning = [
						...(rec.reasoning || []),
						`UICS Quarantine Downgrade: ${evalRes.quarantineReason || "Cross-desk divergence capped at HOLD"}`,
					];
					if (!signalTypes.includes("hold")) continue;
				} else if (
					(rec.signal === "buy" || rec.signal === "strong_buy") &&
					deskScore < calibratedThreshold &&
					rec.fintekproRating < 5
				) {
					rec.signal = "hold";
					rec.fintekproRating = Math.min(rec.fintekproRating, 3);
					if (!signalTypes.includes("hold")) continue;
				} else {
					// Macro stress regime risk throttling: cap confidence & add caution factor
					if (isMacroStress) {
						rec.confidence = Math.min(rec.confidence, 82);
						rec.riskFactors = Array.from(
							new Set([
								...(rec.riskFactors || []),
								`Elevated macro volatility regime (${macroCtx.macroRegime}) — stagger entry & maintain strict SL`,
							]),
						).slice(0, 3);
					}
					// Recompute dynamic signal & rating after UICS + macro verification
					const dyn = computeDynamicInstrumentSignal({
						currentPrice: rec.currentPrice,
						entryPrice: rec.entryPrice,
						targetPrice: rec.targetPrice,
						stopLoss: rec.stopLoss,
						confidence: rec.confidence,
						baseSignal: rec.signal,
						baseRating: rec.fintekproRating,
						rsi: rec.technicals?.rsi,
						category: "listed_stocks",
					});
					rec.signal = dyn.signal;
					rec.fintekproRating = dyn.rating;
					rec.dynamicAction = dyn.action;
					rec.dynamicReason = dyn.reason;
				}

				const nowIso = new Date().toISOString();
				rec.calculation_timestamp = nowIso;
				rec.engine_version = "FASP-AI-v3.0";

				if (Array.isArray(rec.reasoning) && rec.reasoning.length > 0) {
					rec.reasoning = rec.reasoning.map((r) =>
						faspAiGuardrailService.auditOutbound(r, {
							userId: "stock-rec-desk",
							riskProfile: riskLevel === "aggressive" ? "high" : riskLevel === "conservative" ? "low" : "medium",
							factorsConsidered: ["Fundamentals", "Technicals", macroCtx.macroRegime],
							confidenceScore: rec.confidence,
							modelVersion: "ai-stock-rec-v3.0",
						}).scrubbedText,
					);
				}

				syncedRecommendations.push(rec);
			}

			recommendations = syncedRecommendations;

			const mappedRisk: "low" | "medium" | "high" =
				riskLevel === "conservative" ? "low" : riskLevel === "aggressive" ? "high" : "medium";
			const mappedHorizon: "short" | "medium" | "long" =
				effectiveTimeHorizon === "intraday" || effectiveTimeHorizon === "ultra_short_term" || effectiveTimeHorizon === "short_term"
					? "short"
					: effectiveTimeHorizon === "long_term"
						? "long"
						: "medium";

			const govCheck = await aiGovernanceEngine.validateAndResolve({
				user_id: "stock-rec-desk",
				query: `Smart stock recommendations (${riskLevel}, ${effectiveTimeHorizon})`,
				ai_output: {
					recommendation: recommendations.slice(0, 3).map((r) => `${r.symbol}:${r.signal}`).join(", ") || "No qualifying equity calls",
					confidence_score: recommendations.length > 0 ? Math.min(1, Math.max(0.5, (recommendations[0].confidence || 75) / 100)) : 0.75,
					factors_considered: ["Fundamentals", "Technicals", "Calibrated Threshold", macroCtx.macroRegime],
					model_version: "ai-stock-rec-v3.0",
				},
				user_profile: {
					risk_profile: mappedRisk,
					investment_horizon: mappedHorizon,
					kyc_status: "verified",
					user_segment: "retail",
				},
			});

			telemetryBus.report({
				engineId: "ai-stock-recommendation",
				engineName: "AI Stock Recommendation Service",
				category: "Alpha Generation",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: govCheck.decision === "BLOCK" ? 60 : recommendations.length > 0 ? 92 : 75,
				itemsProcessed: recommendations.length,
				errorCount: 0,
				meta: {
					macroRegime: macroCtx.macroRegime,
					calibratedThreshold,
					governanceDecision: govCheck.decision,
				},
			});

			if (govCheck.decision === "BLOCK") {
				return [];
			}

			logger.info("[FASP-AI] Advice generated", {
				event: "AI_ADVICE_GENERATED",
				user_id: "system",
				input_context: filters,
				output_summary: {
					count: recommendations.length,
					topPicks: recommendations.slice(0, 3).map((r) => r.symbol),
				},
				model_version: "FASP-AI-v3.0",
				timestamp: new Date().toISOString(),
			});

			this.recommendationCache.set(cacheKey, {
				recommendations,
				timestamp: new Date(),
			});
			if (recommendations.length > 0) {
				const epoch = await aiResponseCacheService.getCalibrationEpochAsync();
				aiResponseCacheService.set(
					"stock_recommendation",
					{ filters: effectiveFilters, __calibrationEpoch: epoch },
					recommendations,
				);
			}
			return recommendations;
		} catch (error) {
			logger.error("Error generating stock recommendations:", error);
			return this.getFallbackRecommendations(filters);
		}
	}

	private async getDefaultStockPool(): Promise<any[]> {
		const defaultStocks = [
			{
				symbol: "RELIANCE",
				companyName: "Reliance Industries Ltd",
				sector: "Energy",
				marketCap: "Large Cap",
				currentPrice: 2980.5,
				peRatio: 28.5,
				roe: 12.3,
				returns1Y: 15.2,
			},
			{
				symbol: "TCS",
				companyName: "Tata Consultancy Services",
				sector: "IT",
				marketCap: "Large Cap",
				currentPrice: 2133.2,
				peRatio: 24.1,
				roe: 45.6,
				returns1Y: 18.7,
			},
			{
				symbol: "HDFCBANK",
				companyName: "HDFC Bank Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 740.5,
				peRatio: 18.2,
				roe: 16.2,
				returns1Y: 12.4,
			},
			{
				symbol: "INFY",
				companyName: "Infosys Limited",
				sector: "IT",
				marketCap: "Large Cap",
				currentPrice: 1845.0,
				peRatio: 24.5,
				roe: 32.1,
				returns1Y: 12.3,
			},
			{
				symbol: "ICICIBANK",
				companyName: "ICICI Bank Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 1345.5,
				peRatio: 17.2,
				roe: 17.8,
				returns1Y: 22.1,
			},
			{
				symbol: "HINDUNILVR",
				companyName: "Hindustan Unilever",
				sector: "FMCG",
				marketCap: "Large Cap",
				currentPrice: 2450.0,
				peRatio: 58.3,
				roe: 22.1,
				returns1Y: -5.2,
			},
			{
				symbol: "SBIN",
				companyName: "State Bank of India",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 628.35,
				peRatio: 9.8,
				roe: 15.4,
				returns1Y: 28.6,
			},
			{
				symbol: "BHARTIARTL",
				companyName: "Bharti Airtel",
				sector: "Telecom",
				marketCap: "Large Cap",
				currentPrice: 2147.6,
				peRatio: 78.2,
				roe: 8.9,
				returns1Y: 85.3,
			},
			{
				symbol: "ITC",
				companyName: "ITC Limited",
				sector: "FMCG",
				marketCap: "Large Cap",
				currentPrice: 456.7,
				peRatio: 28.4,
				roe: 29.3,
				returns1Y: 12.8,
			},
			{
				symbol: "KOTAKBANK",
				companyName: "Kotak Mahindra Bank",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 2149.7,
				peRatio: 21.5,
				roe: 13.2,
				returns1Y: 25.4,
			},
			{
				symbol: "LT",
				companyName: "Larsen & Toubro",
				sector: "Infrastructure",
				marketCap: "Large Cap",
				currentPrice: 4072.4,
				peRatio: 35.6,
				roe: 14.8,
				returns1Y: 32.1,
			},
			{
				symbol: "AXISBANK",
				companyName: "Axis Bank Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 1089.25,
				peRatio: 12.4,
				roe: 18.1,
				returns1Y: 15.7,
			},
			{
				symbol: "WIPRO",
				companyName: "Wipro Limited",
				sector: "IT",
				marketCap: "Large Cap",
				currentPrice: 272.67,
				peRatio: 18.9,
				roe: 15.3,
				returns1Y: -8.4,
			},
			{
				symbol: "MARUTI",
				companyName: "Maruti Suzuki India",
				sector: "Automobile",
				marketCap: "Large Cap",
				currentPrice: 12649.0,
				peRatio: 32.8,
				roe: 13.6,
				returns1Y: 28.9,
			},
			{
				symbol: "BAJFINANCE",
				companyName: "Bajaj Finance Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 7007.8,
				peRatio: 28.5,
				roe: 22.4,
				returns1Y: -2.1,
			},
			{
				symbol: "SUNPHARMA",
				companyName: "Sun Pharma Industries",
				sector: "Pharma",
				marketCap: "Large Cap",
				currentPrice: 1823.45,
				peRatio: 38.2,
				roe: 16.7,
				returns1Y: 52.3,
			},
			{
				symbol: "TATAMOTORS",
				companyName: "Tata Motors Ltd",
				sector: "Automobile",
				marketCap: "Large Cap",
				currentPrice: 789.3,
				peRatio: 8.6,
				roe: 28.4,
				returns1Y: 65.2,
			},
			{
				symbol: "TITAN",
				companyName: "Titan Company Ltd",
				sector: "Consumer",
				marketCap: "Large Cap",
				currentPrice: 3456.9,
				peRatio: 82.1,
				roe: 25.8,
				returns1Y: 18.4,
			},
			{
				symbol: "ADANIENT",
				companyName: "Adani Enterprises",
				sector: "Infrastructure",
				marketCap: "Large Cap",
				currentPrice: 2987.6,
				peRatio: 92.3,
				roe: 8.2,
				returns1Y: -15.6,
			},
			{
				symbol: "TATASTEEL",
				companyName: "Tata Steel Ltd",
				sector: "Metals",
				marketCap: "Large Cap",
				currentPrice: 145.8,
				peRatio: 6.2,
				roe: 8.9,
				returns1Y: -12.3,
			},
		];

		// Enrich with live prices from the unified stock price service (NSE → BSE → Yahoo → FMP)
		try {
			const symbols = defaultStocks.map((s) => s.symbol);
			const batchResult = await unifiedStockPriceService.getBatchPrices(
				symbols,
				"NSE",
			);
			return defaultStocks.map((stock) => {
				const live = batchResult.prices.get(stock.symbol);
				if (live?.price && live.price > 0) {
					return { ...stock, currentPrice: live.price };
				}
				return stock;
			});
		} catch (err) {
			logger.warn(
				`[StockAI] Live price enrichment for default pool failed, using reference prices: ${(err as Error).message}`,
			);
			return defaultStocks;
		}
	}

	private readonly FUNDAMENTALS_CACHE: Record<string, any> = {
		RELIANCE: {
			peRatio: 28.5,
			roe: 12.3,
			roce: 15.2,
			pbRatio: 2.1,
			dividendYield: 0.4,
		},
		TCS: {
			peRatio: 32.1,
			roe: 45.6,
			roce: 52.8,
			pbRatio: 14.2,
			dividendYield: 1.3,
		},
		HDFCBANK: {
			peRatio: 19.8,
			roe: 16.2,
			roce: 17.5,
			pbRatio: 2.8,
			dividendYield: 1.1,
		},
		INFY: {
			peRatio: 24.5,
			roe: 32.1,
			roce: 40.2,
			pbRatio: 8.1,
			dividendYield: 2.4,
		},
		ICICIBANK: {
			peRatio: 17.2,
			roe: 17.8,
			roce: 18.3,
			pbRatio: 2.9,
			dividendYield: 0.9,
		},
		HINDUNILVR: {
			peRatio: 58.3,
			roe: 22.1,
			roce: 28.5,
			pbRatio: 11.5,
			dividendYield: 1.6,
		},
		SBIN: {
			peRatio: 9.8,
			roe: 15.4,
			roce: 16.2,
			pbRatio: 1.5,
			dividendYield: 1.8,
		},
		BHARTIARTL: {
			peRatio: 78.2,
			roe: 8.9,
			roce: 12.1,
			pbRatio: 7.2,
			dividendYield: 0.5,
		},
		ITC: {
			peRatio: 28.4,
			roe: 29.3,
			roce: 38.1,
			pbRatio: 8.3,
			dividendYield: 3.2,
		},
		KOTAKBANK: {
			peRatio: 21.5,
			roe: 13.2,
			roce: 14.8,
			pbRatio: 2.9,
			dividendYield: 0.1,
		},
		LT: {
			peRatio: 35.6,
			roe: 14.8,
			roce: 18.2,
			pbRatio: 5.2,
			dividendYield: 0.8,
		},
		AXISBANK: {
			peRatio: 12.4,
			roe: 18.1,
			roce: 19.5,
			pbRatio: 2.1,
			dividendYield: 0.1,
		},
		WIPRO: {
			peRatio: 18.9,
			roe: 15.3,
			roce: 18.9,
			pbRatio: 3.1,
			dividendYield: 0.5,
		},
		MARUTI: {
			peRatio: 32.8,
			roe: 13.6,
			roce: 17.8,
			pbRatio: 4.8,
			dividendYield: 0.7,
		},
		BAJFINANCE: {
			peRatio: 28.5,
			roe: 22.4,
			roce: 24.1,
			pbRatio: 6.8,
			dividendYield: 0.4,
		},
		SUNPHARMA: {
			peRatio: 38.2,
			roe: 16.7,
			roce: 18.5,
			pbRatio: 5.9,
			dividendYield: 0.8,
		},
		TATAMOTORS: {
			peRatio: 8.6,
			roe: 28.4,
			roce: 15.2,
			pbRatio: 3.2,
			dividendYield: 0.3,
		},
		TITAN: {
			peRatio: 82.1,
			roe: 25.8,
			roce: 32.1,
			pbRatio: 18.5,
			dividendYield: 0.3,
		},
		ADANIENT: {
			peRatio: 92.3,
			roe: 8.2,
			roce: 9.5,
			pbRatio: 8.1,
			dividendYield: 0.1,
		},
		TATASTEEL: {
			peRatio: 6.2,
			roe: 8.9,
			roce: 12.1,
			pbRatio: 1.1,
			dividendYield: 2.5,
		},
	};

	private async enrichStockFundamentalsAndReturns(stock: any): Promise<void> {
		if (!stock || !stock.symbol) return;
		const sym = stock.symbol.toUpperCase();

		const hasFundamentals =
			stock.peRatio != null &&
			stock.roe != null &&
			stock.pbRatio != null;

		const hasReturns =
			stock.returns1M != null &&
			stock.returns1Y != null;

		if (hasFundamentals && hasReturns) {
			return;
		}

		try {
			let fin: any = null;
			try {
				fin = await getFinancialData(sym);
			} catch (err: any) {
				logger.warn(`[AI Recommendations] getFinancialData fallback for ${sym}: ${err?.message}`);
			}

			const toPct = (v: number | null | undefined): number | undefined => {
				if (v == null || Number.isNaN(v)) return undefined;
				return Math.abs(v) <= 1 && v !== 0 ? Math.round(v * 10000) / 100 : Math.round(v * 100) / 100;
			};

			if (fin) {
				if (stock.peRatio == null && fin.pe != null) stock.peRatio = fin.pe;
				if (stock.pbRatio == null && fin.pbRatio != null) stock.pbRatio = fin.pbRatio;
				if (stock.bookValue == null && fin.bookValue != null) stock.bookValue = fin.bookValue;
				if (stock.roe == null && fin.roe != null) stock.roe = toPct(fin.roe);
				if (stock.roce == null && fin.roce != null) stock.roce = toPct(fin.roce);
				if (stock.dividendYield == null && fin.dividendYield != null) stock.dividendYield = toPct(fin.dividendYield);
				if (stock.debtToEquity == null && fin.debtToEquity != null) stock.debtToEquity = fin.debtToEquity;

				if (stock.eps == null) {
					if (fin.eps != null) {
						stock.eps = fin.eps;
					} else if (stock.currentPrice && stock.peRatio && Number(stock.peRatio) > 0) {
						stock.eps = Math.round((Number(stock.currentPrice) / Number(stock.peRatio)) * 100) / 100;
					} else if (fin.price && fin.pe && Number(fin.pe) > 0) {
						stock.eps = Math.round((Number(fin.price) / Number(fin.pe)) * 100) / 100;
					}
				}

				if (stock.pbRatio == null && stock.bookValue && Number(stock.bookValue) > 0) {
					const curP = Number(stock.currentPrice || fin.price || 0);
					if (curP > 0) {
						stock.pbRatio = Math.round((curP / Number(stock.bookValue)) * 100) / 100;
					}
				}

				if (stock.returns1M == null && fin.returns1M != null) stock.returns1M = toPct(fin.returns1M);
				if (stock.returns6M == null && fin.returns6M != null) stock.returns6M = toPct(fin.returns6M);
				if (stock.returns1Y == null && fin.returns1Y != null) stock.returns1Y = toPct(fin.returns1Y);
			}

			// Fallback to IndianAPI ratios if PE or ROE are still missing
			if (stock.peRatio == null || stock.roe == null) {
				try {
					const ratioRes = await indianApiService.getRatios(sym);
					const r = ratioRes?.data;
					if (r) {
						if (stock.peRatio == null && r.pe_ratio != null) stock.peRatio = r.pe_ratio;
						if (stock.pbRatio == null && r.pb_ratio != null) stock.pbRatio = r.pb_ratio;
						if (stock.roe == null && r.roe != null) stock.roe = r.roe;
						if (stock.roce == null && r.roce != null) stock.roce = r.roce;
						if (stock.dividendYield == null && r.dividend_yield != null) stock.dividendYield = r.dividend_yield;
						if (stock.debtToEquity == null && r.debt_equity != null) stock.debtToEquity = r.debt_equity;
						if (stock.currentRatio == null && r.current_ratio != null) stock.currentRatio = r.current_ratio;
					}
				} catch (err: any) {
					logger.warn(`[AI Recommendations] IndianAPI ratios fallback for ${sym}: ${err?.message}`);
				}
			}

			// Historical returns calculation from IndianAPI price bars if missing
			if (stock.returns1M == null || stock.returns3M == null || stock.returns1Y == null) {
				try {
					const retRes = await indianApiService.calculateHistoricalReturns(sym);
					const rets = retRes?.data;
					if (rets) {
						if (stock.returns1M == null && rets.returns1M != null) stock.returns1M = rets.returns1M;
						if (stock.returns3M == null && rets.returns3M != null) stock.returns3M = rets.returns3M;
						if (stock.returns6M == null && rets.returns6M != null) stock.returns6M = rets.returns6M;
						if (stock.returns1Y == null && rets.returns1Y != null) stock.returns1Y = rets.returns1Y;
					}
				} catch (err: any) {
					logger.warn(`[AI Recommendations] Return calc fallback for ${sym}: ${err?.message}`);
				}
			}

			// Fire-and-forget DB write-through to listed_stocks
			db.execute(sql`
				UPDATE listed_stocks
				SET
					pe_ratio = COALESCE(${stock.peRatio}, pe_ratio),
					pb_ratio = COALESCE(${stock.pbRatio}, pb_ratio),
					roe = COALESCE(${stock.roe}, roe),
					roce = COALESCE(${stock.roce}, roce),
					eps = COALESCE(${stock.eps}, eps),
					dividend_yield = COALESCE(${stock.dividendYield}, dividend_yield),
					book_value = COALESCE(${stock.bookValue}, book_value),
					returns_1m = COALESCE(${stock.returns1M}, returns_1m),
					returns_3m = COALESCE(${stock.returns3M}, returns_3m),
					returns_6m = COALESCE(${stock.returns6M}, returns_6m),
					returns_1y = COALESCE(${stock.returns1Y}, returns_1y),
					last_updated = now()
				WHERE UPPER(symbol) = ${sym}
			`).catch(() => {});
		} catch (err: any) {
			logger.warn(`[AI Recommendations] Enrichment error for ${sym}: ${err?.message}`);
		}
	}

	private async ensureCompleteRecommendationMetrics(rec: StockRecommendation): Promise<void> {
		if (!rec || !rec.symbol) return;
		const sym = rec.symbol.toUpperCase();

		const f = rec.fundamentals || (rec.fundamentals = {});
		const ret = rec.returns || (rec.returns = {});

		const needsFundamentals =
			f.peRatio == null ||
			f.roe == null ||
			f.pbRatio == null ||
			f.roce == null ||
			f.eps == null ||
			f.dividendYield == null;

		const needsReturns =
			ret.returns1M == null ||
			ret.returns3M == null ||
			ret.returns6M == null ||
			ret.returns1Y == null;

		if (!needsFundamentals && !needsReturns) return;

		try {
			const dummyStock: any = {
				symbol: sym,
				currentPrice: rec.currentPrice,
				peRatio: f.peRatio,
				pbRatio: f.pbRatio,
				roe: f.roe,
				roce: f.roce,
				eps: f.eps,
				dividendYield: f.dividendYield,
				debtToEquity: f.debtToEquity,
				returns1M: ret.returns1M,
				returns3M: ret.returns3M,
				returns6M: ret.returns6M,
				returns1Y: ret.returns1Y,
			};

			await this.enrichStockFundamentalsAndReturns(dummyStock);

			if (f.peRatio == null && dummyStock.peRatio != null) f.peRatio = dummyStock.peRatio;
			if (f.pbRatio == null && dummyStock.pbRatio != null) f.pbRatio = dummyStock.pbRatio;
			if (f.roe == null && dummyStock.roe != null) f.roe = dummyStock.roe;
			if (f.roce == null && dummyStock.roce != null) f.roce = dummyStock.roce;
			if (f.eps == null && dummyStock.eps != null) f.eps = dummyStock.eps;
			if (f.dividendYield == null && dummyStock.dividendYield != null) f.dividendYield = dummyStock.dividendYield;
			if (f.debtToEquity == null && dummyStock.debtToEquity != null) f.debtToEquity = dummyStock.debtToEquity;

			if (ret.returns1M == null && dummyStock.returns1M != null) ret.returns1M = dummyStock.returns1M;
			if (ret.returns3M == null && dummyStock.returns3M != null) ret.returns3M = dummyStock.returns3M;
			if (ret.returns6M == null && dummyStock.returns6M != null) ret.returns6M = dummyStock.returns6M;
			if (ret.returns1Y == null && dummyStock.returns1Y != null) ret.returns1Y = dummyStock.returns1Y;

			if (f.eps == null && rec.currentPrice && f.peRatio && Number(f.peRatio) > 0) {
				f.eps = Math.round((Number(rec.currentPrice) / Number(f.peRatio)) * 100) / 100;
			}
		} catch (err: any) {
			logger.warn(`[AI Recommendations] ensureCompleteRecommendationMetrics error for ${sym}: ${err?.message}`);
		}
	}

	private async enhanceWithLiveData(stocks: any[]): Promise<any[]> {
		if (!stocks || stocks.length === 0) return [];
		try {
			const symbols = stocks
				.map((s) => s.symbol?.toUpperCase()?.trim())
				.filter(Boolean) as string[];

			// 1. Single bulk database fetch for master snapshots (eliminates 100 individual N+1 DB queries)
			let snapshotsMap = new Map<string, EnrichedStockSnapshot>();
			try {
				snapshotsMap = await getEnrichedStockSnapshotsFromMaster(symbols);
			} catch (snapshotErr: any) {
				logger.warn("[AI Recommendations] Master snapshots bulk query fallback:", snapshotErr?.message);
			}

			// 2. Single batch live quote fetch from Upstox with Golden Pricing fallback
			let quotesMap = new Map<string, any>();
			if (upstoxMarketDataService.isReady()) {
				try {
					const bRes = await upstoxMarketDataService.getBatchQuotes(symbols, "NSE");
					if (bRes.success && bRes.data) {
						quotesMap = bRes.data;
					}
				} catch (upstoxErr: any) {
					logger.warn("[AI Recommendations] Upstox batch quotes fallback:", upstoxErr?.message);
				}
			}

			// Fallback for missing symbols via GoldenPricingEngine
			const missingSymbols = symbols.filter((s) => {
				const q = quotesMap.get(s);
				return !q?.last_price || q.last_price <= 0;
			});
			if (missingSymbols.length > 0) {
				try {
					const { batchGetAuthoritativePrices } = await import("./golden-pricing/GoldenPricingEngine");
					const gpMap = await batchGetAuthoritativePrices(
						missingSymbols.map((s) => ({ symbol: s, assetClass: "equity" as const, exchange: "NSE" }))
					);
					for (const [s, gp] of Object.entries(gpMap)) {
						if (gp?.price && gp.price > 0) {
							quotesMap.set(s.toUpperCase(), {
								last_price: gp.price,
								change: gp.change,
								change_percent: gp.changePercent,
							});
						}
					}
				} catch {}
			}

			// 3. In-memory fast synchronous enrichment
			return stocks.map((stock) => {
				const sym = stock.symbol?.toUpperCase();
				const enrichedSnapshot = sym ? snapshotsMap.get(sym) || null : null;
				const quote = sym ? quotesMap.get(sym) || null : null;

				const ef = enrichedSnapshot?.fundamentals;
				const eg = enrichedSnapshot?.growth;
				const et = enrichedSnapshot?.technicals;
				const ed = enrichedSnapshot?.dcf;
				const er = enrichedSnapshot?.companyRating;
				const cachedFundamentals =
					(sym ? this.FUNDAMENTALS_CACHE[sym] : null) || {};

				const enrichedBase: any = {};
				if (ef) {
					enrichedBase.peRatio =
						ef.peRatio ?? stock.peRatio ?? cachedFundamentals.peRatio;
					enrichedBase.pbRatio =
						ef.pbRatio ?? stock.pbRatio ?? cachedFundamentals.pbRatio;
					enrichedBase.roe = ef.roe ?? stock.roe ?? cachedFundamentals.roe;
					enrichedBase.roic = ef.roic ?? cachedFundamentals.roic;
					enrichedBase.debtToEquity =
						ef.debtToEquity ??
						stock.debtToEquity ??
						cachedFundamentals.debtToEquity;
					enrichedBase.currentRatio =
						ef.currentRatio ??
						stock.currentRatio ??
						cachedFundamentals.currentRatio;
					enrichedBase.dividendYield =
						ef.dividendYield ??
						stock.dividendYield ??
						cachedFundamentals.dividendYield;
					enrichedBase.evToEbitda =
						ef.evToEbitda ?? cachedFundamentals.evToEbitda;
				} else {
					enrichedBase.peRatio = stock.peRatio || cachedFundamentals.peRatio;
					enrichedBase.pbRatio = stock.pbRatio || cachedFundamentals.pbRatio;
					enrichedBase.roe = stock.roe || cachedFundamentals.roe;
					enrichedBase.dividendYield =
						stock.dividendYield || cachedFundamentals.dividendYield;
					enrichedBase.debtToEquity = stock.debtToEquity || cachedFundamentals.debtToEquity;
					enrichedBase.currentRatio = stock.currentRatio || cachedFundamentals.currentRatio;
				}
				enrichedBase.roce = stock.roce || cachedFundamentals.roce;
				enrichedBase.eps = stock.eps;

				if (eg) {
					enrichedBase.revenueGrowth = eg.revenueGrowth;
					enrichedBase.epsGrowth = eg.epsGrowth;
					enrichedBase.fcfGrowth = eg.freeCashFlowGrowth;
				}

				if (et) {
					enrichedBase.enrichedRsi = et.rsi;
					enrichedBase.enrichedSma50 = et.sma50;
					enrichedBase.enrichedSma200 = et.sma200;
					enrichedBase.enrichedEma20 = et.ema20;
					enrichedBase.enrichedMacd = et.macd;
				}

				if (ed) {
					enrichedBase.dcfValue = ed.dcfValue;
					enrichedBase.dcfUpside = ed.upsidePercent;
				}

				if (er) {
					enrichedBase.fmpRating = er.rating;
					enrichedBase.ratingScore = er.ratingScore;
				}

				let livePrice = quote?.last_price && quote.last_price > 0 ? quote.last_price : stock.currentPrice;
				const prevCloseQuote = Number(quote?.ohlc?.close ?? quote?.previousClose ?? stock.previousClose ?? 0);
				const computedPrevFromChange =
					quote?.last_price > 0 && typeof quote?.change === "number" && Math.abs(quote.change) > 0.001
						? Number((quote.last_price - quote.change).toFixed(2))
						: 0;
				const baselineEntry =
					prevCloseQuote > 0
						? prevCloseQuote
						: computedPrevFromChange > 0
							? computedPrevFromChange
							: Number.parseFloat(stock.currentPrice || "0") || Number(livePrice);

				return {
					...stock,
					...enrichedBase,
					baselineEntry,
					enrichedSnapshot,
					liveData: {
						currentPrice: livePrice,
						previousClose: prevCloseQuote > 0 ? prevCloseQuote : computedPrevFromChange > 0 ? computedPrevFromChange : undefined,
						dayChange: quote?.change,
						dayChangePercent: quote?.change_percent ?? quote?.dayChangePercent,
						weekHigh52: quote?.week_52_high ?? quote?.weekHigh52,
						weekLow52: quote?.week_52_low ?? quote?.weekLow52,
						movingAvg50: enrichedBase.enrichedSma50,
						movingAvg200: enrichedBase.enrichedSma200,
						volume: quote?.volume,
						peRatio: enrichedBase.peRatio,
						pbRatio: enrichedBase.pbRatio,
						eps: enrichedBase.eps || stock.eps,
						dividendYield: enrichedBase.dividendYield,
						roe: enrichedBase.roe || stock.roe || cachedFundamentals.roe,
						roce:
							enrichedBase.roce || stock.roce || cachedFundamentals.roce,
					},
				};
			});
		} catch (error) {
			logger.error("Error enhancing live data in batch:", error);
			return stocks;
		}
	}

	private scoreStock(stockData: any, riskLevel: string): ScoredStock {
		const stock = stockData;
		const live = stockData.liveData || {};
		const cachedFundamentals = this.FUNDAMENTALS_CACHE[stock.symbol] || {};

		const enriched = stockData.enrichedSnapshot as
			| EnrichedStockSnapshot
			| undefined;

		const rawPe = live.peRatio ?? stock.peRatio ?? cachedFundamentals.peRatio;
		const rawRoe = stock.roe ?? cachedFundamentals.roe;
		const rawRoce = stock.roce ?? cachedFundamentals.roce;
		const rawPb = live.pbRatio ?? stock.pbRatio ?? cachedFundamentals.pbRatio;

		const hasPe = rawPe !== undefined && rawPe !== null && Number.isFinite(Number.parseFloat(rawPe));
		const hasRoe = rawRoe !== undefined && rawRoe !== null && Number.isFinite(Number.parseFloat(rawRoe));
		const hasRoce = rawRoce !== undefined && rawRoce !== null && Number.isFinite(Number.parseFloat(rawRoce));
		const hasPb = rawPb !== undefined && rawPb !== null && Number.isFinite(Number.parseFloat(rawPb));

		const peRatio = hasPe ? Number.parseFloat(rawPe) : 25;
		const roe = hasRoe ? Number.parseFloat(rawRoe) : 12;
		const roce = hasRoce ? Number.parseFloat(rawRoce) : 10;
		const pbRatio = hasPb ? Number.parseFloat(rawPb) : 3.5;
		const returns1Y = Number.parseFloat(
			stock.returns1Y || cachedFundamentals.returns1Y || 0,
		);
		const returns3M = Number.parseFloat(stock.returns3M || 0);
		const dividendYield = Number.parseFloat(
			live.dividendYield ||
				stock.dividendYield ||
				cachedFundamentals.dividendYield ||
				0,
		);

		const advancedMetrics = this.calculateAdvancedMetrics(
			stock,
			live,
			cachedFundamentals,
		);

		let valuationScore = 0;
		if (!hasPe) valuationScore = 45;
		else if (peRatio < 15) valuationScore = 100;
		else if (peRatio < 20) valuationScore = 80;
		else if (peRatio < 30) valuationScore = 70;
		else if (peRatio < 50) valuationScore = 50;
		else valuationScore = 30;

		if (hasPb) {
			if (pbRatio < 1.5) valuationScore += 20;
			else if (pbRatio < 3) valuationScore += 15;
			else if (pbRatio < 5) valuationScore += 5;
		}

		if (advancedMetrics.pegRatio !== undefined) {
			if (advancedMetrics.pegRatio < 1) valuationScore += 15;
			else if (advancedMetrics.pegRatio < 1.5) valuationScore += 10;
			else if (advancedMetrics.pegRatio < 2) valuationScore += 5;
		}

		if (advancedMetrics.evToEbitda !== undefined) {
			if (advancedMetrics.evToEbitda < 8) valuationScore += 10;
			else if (advancedMetrics.evToEbitda < 12) valuationScore += 5;
		}

		if (enriched?.dcf?.upsidePercent != null) {
			const dcfUpside = enriched.dcf.upsidePercent;
			if (dcfUpside > 20) valuationScore += 15;
			else if (dcfUpside > 10) valuationScore += 10;
			else if (dcfUpside > 0) valuationScore += 5;
		}

		let qualityScore = 0;
		if (!hasRoe) qualityScore = 40;
		else if (roe > 25) qualityScore = 100;
		else if (roe > 18) qualityScore = 85;
		else if (roe > 12) qualityScore = 70;
		else if (roe > 8) qualityScore = 55;
		else qualityScore = 40;

		if (hasRoce) {
			if (roce > 25) qualityScore += 25;
			else if (roce > 18) qualityScore += 20;
			else if (roce > 12) qualityScore += 15;
			else if (roce > 8) qualityScore += 5;
		}
		// Unverified fundamentals guardrail: prevent blank-ratio micro-caps from ranking above researched equities
		if (!hasPe && !hasRoe) {
			qualityScore = Math.max(20, qualityScore - 15);
			valuationScore = Math.max(20, valuationScore - 10);
		}

		if (advancedMetrics.piotroskiFScore !== undefined) {
			if (advancedMetrics.piotroskiFScore >= 8) qualityScore += 25;
			else if (advancedMetrics.piotroskiFScore >= 6) qualityScore += 15;
			else if (advancedMetrics.piotroskiFScore >= 4) qualityScore += 5;
			else qualityScore -= 10;
		}

		if (advancedMetrics.altmanZScore !== undefined) {
			if (advancedMetrics.altmanZScore > 2.99) qualityScore += 20;
			else if (advancedMetrics.altmanZScore > 1.81) qualityScore += 10;
			else qualityScore -= 15;
		}

		// ── P0 Alpha: Beneish M-Score ───────────────────────────────────────────────
		// Earnings manipulation detector. M-Score > -1.78 = likely manipulation.
		// Catches Enron-style accounting that looks good on fundamentals.
		const beneishM = advancedMetrics.beneishMScore ?? stock.beneishMScore;
		if (beneishM !== undefined && beneishM !== null) {
			const bm = Number(beneishM);
			if (bm < -2.99) qualityScore += 15;   // Very clean earnings
			else if (bm < -2.22) qualityScore += 8;// Clean earnings
			else if (bm > -1.78) qualityScore -= 25; // Likely manipulation → hard penalise
		}

		// ── P0 Alpha: Interest Coverage + Quick Ratio (Distress Filter) ────────────
		// Eliminates leveraged traps: low PE stocks that can't cover debt.
		const intCov = advancedMetrics.interestCoverage ?? stock.interestCoverage;
		if (intCov !== undefined && intCov !== null) {
			const ic = Number(intCov);
			if (ic > 5) qualityScore += 10;       // Very safe debt service
			else if (ic > 2) qualityScore += 5;    // Adequate coverage
			else if (ic < 1) qualityScore -= 25;   // Cannot cover interest → distress trap
		}
		const qkRatio = advancedMetrics.quickRatio ?? stock.quickRatio;
		if (qkRatio !== undefined && qkRatio !== null) {
			const qr = Number(qkRatio);
			if (qr > 1.5) qualityScore += 8;       // Strong short-term liquidity
			else if (qr < 0.5) qualityScore -= 15; // Severe liquidity risk
		}

		if (
			advancedMetrics.earningsQualityRatio !== undefined &&
			advancedMetrics.earningsQualityRatio >= 1.0
		) {
			qualityScore += 10;
		}

		if (advancedMetrics.roic !== undefined) {
			if (advancedMetrics.roic > 20) qualityScore += 15;
			else if (advancedMetrics.roic > 15) qualityScore += 10;
			else if (advancedMetrics.roic > 10) qualityScore += 5;
		}

		if (enriched?.companyRating?.ratingScore != null) {
			const rs = enriched.companyRating.ratingScore;
			if (rs > 4) qualityScore += 15;
			else if (rs > 3) qualityScore += 10;
		}

		let momentumScore = 50;
		if (returns1Y > 40) momentumScore = 100;
		else if (returns1Y > 25) momentumScore = 85;
		else if (returns1Y > 10) momentumScore = 75;
		else if (returns1Y >= 0) momentumScore = 60;
		else if (returns1Y > -10) momentumScore = 45;
		else momentumScore = 30;

		if (returns3M > 15) momentumScore += 15;
		else if (returns3M > 5) momentumScore += 10;
		else if (returns3M >= 0) momentumScore += 5;

		if (enriched?.growth?.epsGrowth != null) {
			const eg = enriched.growth.epsGrowth * 100;
			if (eg > 20) momentumScore += 15;
			else if (eg > 10) momentumScore += 10;
		}

		// ── P0 Alpha: 52-Week Price Positioning ───────────────────────────────────
		// Near 52w high = momentum leader. Near 52w low = value entry (if fundamentals ok).
		// Near 52w high with negative annual return = distribution risk → penalise.
		const wk52High = live.weekHigh52 ?? stock.weekHigh52;
		const wk52Low  = live.weekLow52  ?? stock.weekLow52;
		const livePrice = live.currentPrice ?? stock.currentPrice;
		if (wk52High && wk52Low && livePrice) {
			const h = Number(wk52High), l = Number(wk52Low), p = Number(livePrice);
			if (h > l) {
				const pos = (p - l) / (h - l);
				if (pos >= 0.80) momentumScore += 12;      // Near 52w high — momentum leader
				else if (pos <= 0.30) momentumScore += 8;  // Near 52w low — value entry
				if (pos >= 0.90 && returns1Y < 0) momentumScore -= 10; // Distribution risk
			}
		}

		const isBluechip = this.FUNDAMENTALS_CACHE[stock.symbol] !== undefined;
		if (isBluechip && momentumScore < 70) {
			momentumScore += 15;
		}

		let technicalScore = 60;
		if (live.movingAvg50 && live.movingAvg200 && live.currentPrice) {
			if (
				live.currentPrice > live.movingAvg50 &&
				live.movingAvg50 > live.movingAvg200
			) {
				technicalScore = 95;
			} else if (live.currentPrice > live.movingAvg50) {
				technicalScore = 80;
			} else if (live.currentPrice > live.movingAvg200) {
				technicalScore = 65;
			} else if (
				live.currentPrice < live.movingAvg50 &&
				live.movingAvg50 < live.movingAvg200
			) {
				technicalScore = 35;
			} else {
				technicalScore = 50;
			}
		}

		let fundamentalScore =
			(valuationScore + qualityScore + dividendYield * 8) / 2;
		fundamentalScore = Math.min(100, fundamentalScore);

		qualityScore = Math.min(150, qualityScore);
		valuationScore = Math.min(150, valuationScore);

		const weights = this.getRiskWeights(riskLevel);
		const totalScore =
			fundamentalScore * weights.fundamental +
			technicalScore * weights.technical +
			momentumScore * weights.momentum +
			valuationScore * weights.valuation +
			qualityScore * weights.quality;

		return {
			stock: stockData,
			fundamentalScore,
			technicalScore,
			momentumScore,
			valuationScore,
			qualityScore,
			totalScore,
			liveData: live,
			advancedMetrics,
		};
	}

	private calculateAdvancedMetrics(
		stock: any,
		live: any,
		cachedFundamentals: any,
	): {
		piotroskiFScore?: number;
		altmanZScore?: number;
		earningsQualityRatio?: number;
		pegRatio?: number;
		evToEbitda?: number;
		roic?: number;
	} {
		const metrics: any = {};

		try {
			const netIncome = Number.parseFloat(
				stock.netIncome || cachedFundamentals.netIncome || 0,
			);
			const totalAssets = Number.parseFloat(
				stock.totalAssets || cachedFundamentals.totalAssets || 1,
			);
			const operatingCashFlow = Number.parseFloat(
				stock.operatingCashFlow || cachedFundamentals.operatingCashFlow || 0,
			);
			const revenue = Number.parseFloat(
				stock.revenue || cachedFundamentals.revenue || 0,
			);
			const grossMargin = Number.parseFloat(
				stock.grossMargin || cachedFundamentals.grossMargin || 0,
			);
			const currentRatio = Number.parseFloat(
				stock.currentRatio || live.currentRatio || 1.5,
			);
			const debtToEquity = Number.parseFloat(
				stock.debtToEquity ||
					live.debtToEquity ||
					cachedFundamentals.debtToEquity ||
					0.5,
			);
			const longTermDebt = Number.parseFloat(
				stock.longTermDebt || cachedFundamentals.longTermDebt || 0,
			);
			const sharesOutstanding = Number.parseFloat(
				stock.sharesOutstanding || cachedFundamentals.sharesOutstanding || 1,
			);
			const assetTurnover = revenue / totalAssets;

			const prevNetIncome = Number.parseFloat(
				cachedFundamentals.prevNetIncome || netIncome * 0.9,
			);
			const prevTotalAssets = Number.parseFloat(
				cachedFundamentals.prevTotalAssets || totalAssets,
			);
			const prevLongTermDebt = Number.parseFloat(
				cachedFundamentals.prevLongTermDebt || longTermDebt,
			);
			const prevCurrentRatio = Number.parseFloat(
				cachedFundamentals.prevCurrentRatio || currentRatio,
			);
			const prevGrossMargin = Number.parseFloat(
				cachedFundamentals.prevGrossMargin || grossMargin,
			);
			const prevAssetTurnover = Number.parseFloat(
				cachedFundamentals.prevAssetTurnover || assetTurnover,
			);
			const prevSharesOutstanding = Number.parseFloat(
				cachedFundamentals.prevSharesOutstanding || sharesOutstanding,
			);

			if (netIncome && totalAssets && operatingCashFlow) {
				metrics.piotroskiFScore =
					financialMetricsCalculator.calculatePiotroskiFScore(
						netIncome,
						totalAssets,
						operatingCashFlow,
						longTermDebt,
						currentRatio,
						sharesOutstanding,
						grossMargin,
						assetTurnover,
						prevNetIncome,
						prevTotalAssets,
						prevLongTermDebt,
						prevCurrentRatio,
						prevGrossMargin,
						prevAssetTurnover,
						prevSharesOutstanding,
					);
			}

			const workingCapital = Number.parseFloat(
				stock.workingCapital ||
					cachedFundamentals.workingCapital ||
					totalAssets * 0.2,
			);
			const retainedEarnings = Number.parseFloat(
				stock.retainedEarnings ||
					cachedFundamentals.retainedEarnings ||
					netIncome * 3,
			);
			const ebit = Number.parseFloat(
				stock.ebit || cachedFundamentals.ebit || netIncome * 1.3,
			);
			const marketCap = Number.parseFloat(
				live.marketCap || stock.marketCap || cachedFundamentals.marketCap || 0,
			);
			const totalLiabilities = Number.parseFloat(
				stock.totalLiabilities ||
					cachedFundamentals.totalLiabilities ||
					totalAssets * 0.4,
			);

			if (totalAssets && totalLiabilities && revenue) {
				metrics.altmanZScore = financialMetricsCalculator.calculateAltmanZScore(
					workingCapital,
					retainedEarnings,
					ebit,
					marketCap,
					totalLiabilities,
					revenue,
					totalAssets,
				);
			}

			if (operatingCashFlow && netIncome) {
				metrics.earningsQualityRatio =
					financialMetricsCalculator.calculateEarningsQualityRatio(
						operatingCashFlow,
						netIncome,
					);
			}

			const peRatio = Number.parseFloat(
				live.peRatio || stock.peRatio || cachedFundamentals.peRatio || 0,
			);
			const epsGrowth = Number.parseFloat(
				stock.epsGrowth || cachedFundamentals.epsGrowth || 15,
			);
			if (peRatio && epsGrowth && epsGrowth > 0) {
				const epsGrowthDecimal = epsGrowth > 1 ? epsGrowth / 100 : epsGrowth;
				metrics.pegRatio = financialMetricsCalculator.calculatePEGRatio(
					peRatio,
					epsGrowthDecimal,
				);
			}

			const ebitda = Number.parseFloat(
				stock.ebitda || cachedFundamentals.ebitda || ebit * 1.15,
			);
			const enterpriseValue = Number.parseFloat(
				stock.enterpriseValue ||
					cachedFundamentals.enterpriseValue ||
					marketCap * 1.1,
			);
			if (enterpriseValue && ebitda && ebitda > 0) {
				metrics.evToEbitda = financialMetricsCalculator.calculateEVtoEBITDA(
					enterpriseValue,
					ebitda,
				);
			}

			const enrichedSnap = stock.enrichedSnapshot as
				| EnrichedStockSnapshot
				| undefined;
			if (
				metrics.evToEbitda === undefined &&
				enrichedSnap?.fundamentals?.evToEbitda != null
			) {
				metrics.evToEbitda = enrichedSnap.fundamentals.evToEbitda;
			}

			const investedCapital = Number.parseFloat(
				stock.investedCapital ||
					cachedFundamentals.investedCapital ||
					totalAssets * 0.7,
			);
			const taxRate = Number.parseFloat(stock.taxRate || 0.25);
			if (ebit && investedCapital && investedCapital > 0) {
				const nopat = ebit * (1 - taxRate);
				metrics.roic = financialMetricsCalculator.calculateROIC(
					nopat,
					investedCapital,
				);
			}

			if (
				metrics.roic === undefined &&
				enrichedSnap?.fundamentals?.roic != null
			) {
				metrics.roic = enrichedSnap.fundamentals.roic;
			}
		} catch (error) {
			logger.warn(
				`[AIStockRecommendation] Error calculating advanced metrics: ${(error as Error)?.message || String(error)}`,
			);
		}

		return metrics;
	}

	private getRiskWeights(riskLevel: string) {
		switch (riskLevel) {
			case "conservative":
				return {
					fundamental: 0.35,
					technical: 0.15,
					momentum: 0.15,
					valuation: 0.2,
					quality: 0.15,
				};
			case "aggressive":
				return {
					fundamental: 0.15,
					technical: 0.3,
					momentum: 0.3,
					valuation: 0.1,
					quality: 0.15,
				};
			case "very_aggressive":
				return {
					fundamental: 0.1,
					technical: 0.35,
					momentum: 0.35,
					valuation: 0.1,
					quality: 0.1,
				};
			default:
				return {
					fundamental: 0.25,
					technical: 0.25,
					momentum: 0.2,
					valuation: 0.15,
					quality: 0.15,
				};
		}
	}

	private async generateAIRecommendations(
		scoredStocks: ScoredStock[],
		filters: StockRecommendationFilters,
	): Promise<StockRecommendation[]> {
		const targetCount = Math.min(scoredStocks.length, filters.maxResults || 10);
		const topCandidates = scoredStocks.slice(0, targetCount);

		// Run AI evaluations concurrently with a strict timeout per candidate to keep p95 < 3000ms
		const timeoutMs = this.AI_SYNTHESIS_TIMEOUT_MS;
		const results = await Promise.all(
			topCandidates.map(async (scored) => {
				let timer: ReturnType<typeof setTimeout> | undefined;
				try {
					const aiAnalysis = await Promise.race([
						this.getGeminiAnalysis(scored, filters),
						new Promise<null>((_, reject) => {
							timer = setTimeout(
								() => reject(new Error(`AI analysis timeout (${timeoutMs}ms)`)),
								timeoutMs,
							);
						}),
					]);
					return this.buildAIRecommendation(
						scored,
						aiAnalysis,
						filters.timeHorizon || "medium_term",
					);
				} catch (error) {
					logger.warn(
						`[FASP-AI] AI synthesis fast fallback for ${scored.stock.symbol}: ${(error as Error)?.message || String(error)}`,
					);
					return this.buildRuleBasedRecommendation(
						scored,
						filters.timeHorizon || "medium_term",
						filters.riskLevel || "moderate",
					);
				} finally {
					if (timer) clearTimeout(timer);
				}
			}),
		);

		return results;
	}

	private async getGeminiAnalysis(
		scored: ScoredStock,
		filters: StockRecommendationFilters,
	): Promise<any> {
		const stock = scored.stock;
		const live = scored.liveData || {};

		const prompt = `Analyze this Indian stock for investment recommendation:

Stock: ${stock.symbol} - ${stock.companyName}
Sector: ${stock.sector || "Unknown"}
Market Cap: ${stock.marketCap || "Unknown"}

Current Metrics:
- Price: ₹${live.currentPrice || stock.currentPrice}
- P/E Ratio: ${live.peRatio || stock.peRatio || "N/A"}
- P/B Ratio: ${live.pbRatio || stock.pbRatio || "N/A"}
- ROE: ${stock.roe || "N/A"}%
- ROCE: ${stock.roce || "N/A"}%
- Dividend Yield: ${live.dividendYield || stock.dividendYield || 0}%

Performance:
- 1Y Returns: ${stock.returns1Y || "N/A"}%
- 52W High: ₹${live.weekHigh52 || stock.weekHigh52 || "N/A"}
- 52W Low: ₹${live.weekLow52 || stock.weekLow52 || "N/A"}
- 50 DMA: ₹${live.movingAvg50 || "N/A"}
- 200 DMA: ₹${live.movingAvg200 || "N/A"}

Scores:
- Fundamental Score: ${scored.fundamentalScore.toFixed(1)}
- Technical Score: ${scored.technicalScore.toFixed(1)}
- Momentum Score: ${scored.momentumScore.toFixed(1)}
- Quality Score: ${scored.qualityScore.toFixed(1)}

Investment Context:
- Risk Level: ${filters.riskLevel || "moderate"}
- Time Horizon: ${filters.timeHorizon || "medium_term"}

Provide analysis in JSON format:
{
  "signal": "strong_buy" | "buy" | "hold" | "sell" | "strong_sell",
  "confidence": (0-100),
  "targetPricePercent": (percentage above/below current price),
  "stopLossPercent": (percentage below current price),
  "rationale": "2-3 sentence investment rationale",
  "keyFactors": ["factor1", "factor2", "factor3"],
  "riskFactors": ["risk1", "risk2"],
  "fintekproRating": (1-5, where 5 is best)
}`;

		const { result } = await unifiedAIRecommendationEngine.runPrompt({
			prompt,
			category: "stocks",
			cacheKey: `stock_analysis:${stock.symbol}:${filters.riskLevel || "moderate"}`,
			fallback: () => this.generateRuleBasedAnalysis(scored, filters),
		});

		return result;
	}

	private generateRuleBasedAnalysis(
		scored: ScoredStock,
		filters: StockRecommendationFilters,
	): any {
		const totalScore = scored.totalScore;

		let signal: string;
		let confidence: number;
		let fintekproRating: number;

		// Confidence is deterministic (no randomness — FASP-AI v1.0 § Financial Logic Integrity).
		// Each band maps totalScore linearly to a confidence range using a pure formula:
		//   confidence = bandFloor + ((totalScore - bandMin) / bandWidth) * bandRange
		// Signal bands and confidence ranges are monotonically consistent: stronger signal → higher confidence.
		if (totalScore >= 75) {
			signal = "strong_buy";
			// band: [75, 100] → confidence: [82, 96]
			confidence = 82 + ((totalScore - 75) / 25) * 14;
			fintekproRating = 5;
		} else if (totalScore >= 60) {
			signal = "buy";
			// band: [60, 75) → confidence: [68, 82)
			confidence = 68 + ((totalScore - 60) / 15) * 14;
			fintekproRating = 4;
		} else if (totalScore >= 45) {
			signal = "hold";
			// band: [45, 60) → confidence: [55, 68)
			confidence = 55 + ((totalScore - 45) / 15) * 13;
			fintekproRating = 3;
		} else if (totalScore >= 30) {
			signal = "sell";
			// band: [30, 45) → confidence: [42, 55)
			confidence = 42 + ((totalScore - 30) / 15) * 13;
			fintekproRating = 2;
		} else {
			signal = "strong_sell";
			// band: [0, 30) → confidence: [30, 42)
			confidence = 30 + (totalScore / 30) * 12;
			fintekproRating = 1;
		}

		const timeHorizon = filters.timeHorizon || "medium_term";
		const targetMultipliers: Record<string, number> = {
			intraday: 0.02,
			ultra_short_term: 0.04,
			ultra_short: 0.04,
			short_term: 0.08,
			medium_term: 0.15,
			long_term: 0.3,
		};

		const keyFactors = [];
		if (scored.fundamentalScore > 70)
			keyFactors.push("Strong fundamentals with healthy ROE/ROCE");
		if (scored.technicalScore > 70)
			keyFactors.push("Bullish technical setup above key moving averages");
		if (scored.momentumScore > 70)
			keyFactors.push("Strong price momentum with positive returns");
		if (scored.valuationScore > 70)
			keyFactors.push("Attractive valuations relative to peers");
		if (scored.qualityScore > 70)
			keyFactors.push("High-quality business with consistent earnings");

		if (keyFactors.length === 0) {
			keyFactors.push("Neutral outlook with mixed indicators");
		}

		const riskFactors = [];
		if (scored.fundamentalScore < 50)
			riskFactors.push("Weak fundamentals require caution");
		if (scored.technicalScore < 40)
			riskFactors.push("Bearish technical indicators");
		if (scored.momentumScore < 40) riskFactors.push("Negative price momentum");
		if (scored.valuationScore < 40) riskFactors.push("Expensive valuations");

		if (riskFactors.length === 0) {
			riskFactors.push("General market volatility risk");
		}

		// Dynamic volatility and beta calibration
		const stock = scored.stock || (scored as any);
		const rawVol = Number.parseFloat(stock?.volatility || "0");
		const rawBeta = Number.parseFloat(stock?.beta || "1.0");
		let dynamicVolAdj = 1.0;
		if (rawVol > 30 || rawBeta > 1.3) {
			dynamicVolAdj = 1.2; // High-beta / momentum
		} else if (rawVol > 0 && rawVol < 15 && rawBeta < 0.8) {
			dynamicVolAdj = 0.85; // Low-volatility defensive
		}

		const baseTargetPct = Math.round(targetMultipliers[timeHorizon] * 100 * dynamicVolAdj * 10) / 10;
		let targetPricePercent: number;
		let stopLossPercent: number;

		if (signal === "strong_buy") {
			targetPricePercent = Math.round(baseTargetPct * 1.2 * 10) / 10;
			stopLossPercent = Math.round((targetPricePercent / 2.0) * 10) / 10; // strictly 2:1 R:R
		} else if (signal === "buy") {
			targetPricePercent = baseTargetPct;
			stopLossPercent = Math.round((targetPricePercent / 1.8) * 10) / 10; // strictly >= 1.8:1 R:R
		} else if (signal === "hold") {
			targetPricePercent = Math.round(baseTargetPct * 0.5 * 10) / 10;
			stopLossPercent = Math.round(baseTargetPct * 0.5 * 10) / 10;
		} else if (signal === "sell") {
			targetPricePercent = Math.round(baseTargetPct * -0.3 * 10) / 10;
			stopLossPercent = Math.round(baseTargetPct * 0.3 * 10) / 10;
		} else {
			targetPricePercent = Math.round(baseTargetPct * -0.5 * 10) / 10;
			stopLossPercent = Math.round(baseTargetPct * 0.25 * 10) / 10;
		}

		return {
			signal,
			confidence: Math.round(confidence),
			targetPricePercent,
			stopLossPercent,
			rationale: this.generateRationale(scored, signal),
			keyFactors: keyFactors.slice(0, 3),
			riskFactors: riskFactors.slice(0, 2),
			fintekproRating,
		};
	}

	private generateRationale(scored: ScoredStock, signal: string): string {
		const stock = scored.stock;
		const sector = stock.sector || "the sector";

		if (signal === "strong_buy") {
			return `${stock.symbol} demonstrates exceptional strength across fundamentals and technicals. The stock shows strong momentum with quality metrics above sector averages, making it a compelling investment opportunity in ${sector}.`;
		}
		if (signal === "buy") {
			return `${stock.symbol} presents a favorable risk-reward profile with solid fundamentals. Technical indicators support a positive outlook, suggesting potential upside in the near to medium term.`;
		}
		if (signal === "hold") {
			return `${stock.symbol} shows mixed signals with balanced risk-reward. While fundamentals remain intact, wait for clearer directional cues before adding positions.`;
		}
		if (signal === "sell") {
			return `${stock.symbol} faces headwinds with deteriorating technical setup. Consider reducing exposure as risk factors outweigh near-term upside potential.`;
		}
		return `${stock.symbol} shows significant weakness across multiple metrics. Strong recommendation to exit or avoid new positions until fundamentals improve.`;
	}

	private buildAIRecommendation(
		scored: ScoredStock,
		aiAnalysis: any,
		timeHorizon: string,
	): StockRecommendation {
		const stock = scored.stock;
		const live = scored.liveData || {};
		const cachedFundamentals = this.FUNDAMENTALS_CACHE[stock.symbol] || {};
		const enriched = stock.enrichedSnapshot as
			| EnrichedStockSnapshot
			| undefined;
		const ef = enriched?.fundamentals;
		const et = enriched?.technicals;
		const rawPrice = Number.parseFloat(
			live.currentPrice || stock.currentPrice || "100",
		);
		let currentPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 100;

		let targetPricePercent = Number(aiAnalysis.targetPricePercent || 14.5);
		let stopLossPercent = Number(aiAnalysis.stopLossPercent || 7.5);

		let targetPrice = Math.round(currentPrice * (1 + targetPricePercent / 100) * 100) / 100;
		let stopLoss = Math.round(currentPrice * (1 - stopLossPercent / 100) * 100) / 100;
		const baselineEntryNum = Number(stock.baselineEntry || live.previousClose || 0);
		let entryPrice =
			baselineEntryNum > 0 && Math.abs(baselineEntryNum - currentPrice) / currentPrice < 0.25
				? Math.round(baselineEntryNum * 100) / 100
				: currentPrice;

		// ── CRITICAL GUARDRAIL: Pre-Publication Price & Target Reality Gate ──
		// 1. If currentPrice >= targetPrice (or remaining upside is less than 5%), the target has ALREADY BEEN HIT!
		//    We CANNOT emit a BUY or STRONG_BUY signal with a stale or already surpassed target.
		let signal: SignalType = aiAnalysis.signal;
		let expectedReturn = Math.round(targetPricePercent * 10) / 10;
		const remainingUpsidePct = ((targetPrice - currentPrice) / currentPrice) * 100;

		if (signal === "buy" || signal === "strong_buy") {
			if (currentPrice >= targetPrice || remainingUpsidePct < 5.0) {
				// Target already breached or no meaningful upside left from current LTP
				if (scored.momentumScore >= 65 && scored.technicalScore >= 60) {
					// Breakout continuation: re-anchor target from currentPrice with fresh dynamic swing upside
					const freshTargetPct = Math.max(8.0, Math.round((targetPricePercent * 0.85) * 10) / 10);
					targetPrice = Math.round(currentPrice * (1 + freshTargetPct / 100) * 100) / 100;
					stopLoss = Math.round(currentPrice * (1 - (freshTargetPct / 1.8) / 100) * 100) / 100;
					targetPricePercent = freshTargetPct;
					expectedReturn = freshTargetPct;
				} else {
					// Downgrade signal to "hold" as target has been achieved
					signal = "hold";
					targetPrice = Math.max(targetPrice, Math.round(currentPrice * 1.02 * 100) / 100);
					expectedReturn = Math.round(((targetPrice - currentPrice) / currentPrice) * 1000) / 10;
				}
			}
		}

		// Ensure stopLoss is strictly below currentPrice and valid (at least 5% risk buffer)
		if (stopLoss >= currentPrice || stopLoss <= 0) {
			stopLoss = Math.round(currentPrice * 0.94 * 100) / 100; // safe 6% stop loss floor
		}
		// Risk-to-Reward Guardrail: enforce >= 1.50x R:R when signaling buy/strong_buy
		if (targetPrice > currentPrice && stopLoss < currentPrice) {
			const rewardPerShare = targetPrice - currentPrice;
			const riskPerShare = currentPrice - stopLoss;
			const rrRatio = riskPerShare > 0 ? rewardPerShare / riskPerShare : 0;
			if (rrRatio < 1.5 && (signal === "buy" || signal === "strong_buy")) {
				const maxRiskPct = Math.max(0.03, Math.min(0.1, rewardPerShare / currentPrice / 1.6));
				stopLoss = Math.round(currentPrice * (1 - maxRiskPct) * 100) / 100;
			}
		}

		const timeHorizonDays: Record<string, number> = {
			intraday: 1,
			ultra_short_term: 7,
			ultra_short: 7,
			short_term: 30,
			medium_term: 180,
			long_term: 365,
		};

		const rsi = et?.rsi ?? this.calculateRSI(scored);
		const macdStr =
			et?.macd != null
				? et.macd > 0
					? "Bullish"
					: et.macd < 0
						? "Bearish"
						: "Neutral"
				: scored.technicalScore > 60
					? "Bullish"
					: scored.technicalScore < 40
						? "Bearish"
						: "Neutral";
		const volumeTrend =
			live.volume && live.avgVolume
				? live.volume > live.avgVolume * 1.2
					? "High"
					: live.volume < live.avgVolume * 0.8
						? "Low"
						: "Normal"
				: "Normal";

		return {
			id: `STOCK-${Date.now()}-${stock.symbol}`,
			symbol: stock.symbol,
			companyName: stock.companyName,
			exchange: stock.exchange || "NSE",
			sector: stock.sector || "Unknown",
			industry: stock.industry,
			marketCap: resolveMarketCapCategory(stock),

			currentPrice,
			entryPrice,
			targetPrice,
			stopLoss,

			signal,
			fintekproRating:
				aiAnalysis.fintekproRating || this.calculateFintekproRating(scored),
			confidence: aiAnalysis.confidence,
			riskScore: Math.round(10 - scored.fundamentalScore / 12),

			expectedReturn,
			timeHorizon,
			timeHorizonDays: timeHorizonDays[timeHorizon] || 180,

			fundamentals: {
				peRatio: this.safeParseFloat(
					ef?.peRatio ??
						live.peRatio ??
						stock.peRatio ??
						cachedFundamentals.peRatio,
				),
				pbRatio: this.safeParseFloat(
					ef?.pbRatio ??
						live.pbRatio ??
						stock.pbRatio ??
						cachedFundamentals.pbRatio,
				),
				roe: this.safeParseFloat(
					ef?.roe ?? live.roe ?? stock.roe ?? cachedFundamentals.roe,
				),
				roce: this.safeParseFloat(
					live.roce ?? stock.roce ?? cachedFundamentals.roce,
				),
				eps: this.safeParseFloat(
					ef?.eps ??
						live.eps ??
						stock.eps ??
						(currentPrice && (ef?.peRatio ?? live.peRatio ?? stock.peRatio)
							? Number(
									(
										currentPrice /
										Number(ef?.peRatio ?? live.peRatio ?? stock.peRatio)
									).toFixed(2),
								)
							: undefined),
				),
				dividendYield: this.safeParseFloat(
					ef?.dividendYield ??
						live.dividendYield ??
						stock.dividendYield ??
						cachedFundamentals.dividendYield,
				),
				debtToEquity: this.safeParseFloat(
					ef?.debtToEquity ??
						stock.debtToEquity ??
						cachedFundamentals.debtToEquity,
				),
				currentRatio: this.safeParseFloat(
					ef?.currentRatio ??
						stock.currentRatio ??
						cachedFundamentals.currentRatio,
				),
			},

			technicals: {
				rsi,
				macd: macdStr,
				movingAvg50:
					et?.sma50 ??
					(Number.parseFloat(live.movingAvg50) || currentPrice * 0.95),
				movingAvg200:
					et?.sma200 ??
					(Number.parseFloat(live.movingAvg200) || currentPrice * 0.9),
				weekHigh52:
					Number.parseFloat(live.weekHigh52 || stock.weekHigh52) ||
					currentPrice * 1.2,
				weekLow52:
					Number.parseFloat(live.weekLow52 || stock.weekLow52) ||
					currentPrice * 0.7,
				volumeTrend,
			},

			returns: {
				returns1M: this.safeParseFloat(stock.returns1M),
				returns3M: this.safeParseFloat(stock.returns3M),
				returns6M: this.safeParseFloat(stock.returns6M),
				returns1Y: this.safeParseFloat(stock.returns1Y),
				returns3Y: this.safeParseFloat(stock.returns3Y),
			},

			rationale: aiAnalysis.rationale,
			keyFactors: aiAnalysis.keyFactors || [],
			riskFactors: aiAnalysis.riskFactors || [],

			taxImplications: this.calculateTaxImplications(timeHorizon),

			generatedAt: new Date(),
			modelVersion: "FASP-AI-v3.0",
			engineVersion: "FASP-AI-v3.0",
			engine_version: "FASP-AI-v3.0",
			calculation_timestamp: new Date().toISOString(),
		};
	}

	/**
	 * Refreshes live Upstox/GoldenPricing LTP and recomputes dynamic signal,
	 * star rating, and expected return against preserved recommendation entry price.
	 */
	private async refreshLiveQuotesAndDynamicSignals(
		recommendations: StockRecommendation[],
		anchorFromActivePicks: boolean = false,
	): Promise<void> {
		if (!recommendations || recommendations.length === 0) return;
		try {
			const syms = recommendations.map((r) => r.symbol?.toUpperCase()).filter(Boolean) as string[];
			if (syms.length === 0) return;

			// Optionally anchor entryPrice from active daily_picks so live LTP delta tracks reco entry accurately
			const activeEntryMap = new Map<string, number>();
			if (anchorFromActivePicks) {
				try {
					const activeRows = await readDb
						.select({
							symbol: dailyPicks.symbol,
							recoPrice: dailyPicks.recoPrice,
						})
						.from(dailyPicks)
						.where(
							and(
								eq(dailyPicks.category, "listed_stocks"),
								eq(dailyPicks.status, "live"),
								inArray(dailyPicks.symbol, syms),
							),
						)
						.orderBy(desc(dailyPicks.recoDate), desc(dailyPicks.id));
					for (const row of activeRows) {
						const symU = row.symbol?.toUpperCase();
						const rp = Number.parseFloat(String(row.recoPrice ?? ""));
						if (symU && rp > 0 && !activeEntryMap.has(symU)) {
							activeEntryMap.set(symU, rp);
						}
					}
				} catch { /* non-fatal if table query fails */ }
			}

			let quotesMap = new Map<string, any>();
			if (upstoxMarketDataService.isReady()) {
				const bRes = await upstoxMarketDataService.getBatchQuotes(syms, "NSE").catch(() => null);
				if (bRes?.success && bRes.data) {
					quotesMap = bRes.data;
				}
			}

			const missingSymbols = syms.filter((s) => {
				const q = quotesMap.get(s);
				return !q?.last_price || q.last_price <= 0;
			});
			if (missingSymbols.length > 0) {
				const { batchGetAuthoritativePrices } = await import("./golden-pricing/GoldenPricingEngine");
				const gpMap = await batchGetAuthoritativePrices(
					missingSymbols.map((s) => ({ symbol: s, assetClass: "equity" as const, exchange: "NSE" })),
				);
				for (const [s, gp] of Object.entries(gpMap)) {
					if (gp?.price && gp.price > 0) {
						quotesMap.set(s.toUpperCase(), {
							last_price: gp.price,
							change: gp.change,
							change_percent: gp.changePercent,
						});
					}
				}
			}

			const nowIso = new Date().toISOString();
			for (const rec of recommendations) {
				const symUpper = rec.symbol?.toUpperCase();
				if (!symUpper) continue;

				const anchored = activeEntryMap.get(symUpper);
				if (anchored && anchored > 0) {
					rec.entryPrice = anchored;
				}

				const liveQ = quotesMap.get(symUpper);
				if (liveQ?.last_price && liveQ.last_price > 0) {
					const prevClose = Number(liveQ?.ohlc?.close ?? liveQ?.previousClose ?? 0);
					const inferredPrev =
						typeof liveQ?.change === "number" && Math.abs(liveQ.change) > 0.001
							? Number((liveQ.last_price - liveQ.change).toFixed(2))
							: 0;
					// If entryPrice still equals currentPrice and we have a session prevClose, anchor entryPrice to prevClose
					if (
						(!rec.entryPrice || Math.abs(rec.entryPrice - rec.currentPrice) < 0.01) &&
						(prevClose > 0 || inferredPrev > 0)
					) {
						const ref = prevClose > 0 ? prevClose : inferredPrev;
						if (Math.abs(ref - liveQ.last_price) / liveQ.last_price < 0.25) {
							rec.entryPrice = ref;
						}
					}

					rec.currentPrice = liveQ.last_price;
					if (rec.targetPrice && rec.targetPrice > 0) {
						rec.expectedReturn =
							Math.round(((rec.targetPrice - liveQ.last_price) / liveQ.last_price) * 1000) / 10;
					}
					db.execute(sql`
						UPDATE listed_stocks
						SET current_price = ${String(liveQ.last_price)},
						    last_updated = NOW()
						WHERE UPPER(symbol) = ${symUpper}
					`).catch(() => {});
				}

				const dyn = computeDynamicInstrumentSignal({
					currentPrice: rec.currentPrice,
					entryPrice: rec.entryPrice,
					targetPrice: rec.targetPrice,
					stopLoss: rec.stopLoss,
					confidence: rec.confidence,
					baseSignal: rec.signal,
					baseRating: rec.fintekproRating,
					rsi: rec.technicals?.rsi,
					category: "listed_stocks",
				});
				rec.signal = dyn.signal;
				rec.fintekproRating = dyn.rating;
				rec.dynamicAction = dyn.action;
				rec.dynamicReason = dyn.reason;
				rec.calculation_timestamp = nowIso;
				rec.engine_version = "FASP-AI-v3.0";
			}
		} catch (err) {
			logger.warn("[AI Recommendations] Live LTP & signal refresh warning:", {
				error: String(err),
			});
		}
	}

	private buildRuleBasedRecommendation(
		scored: ScoredStock,
		timeHorizon: string,
		riskLevel: string,
	): StockRecommendation {
		const analysis = this.generateRuleBasedAnalysis(scored, {
			timeHorizon,
			riskLevel,
		});
		return this.buildAIRecommendation(scored, analysis, timeHorizon);
	}

	private calculateRSI(scored: ScoredStock): number {
		// Pure deterministic RSI estimation based on technical and momentum indicators
		// FASP-AI v1.0 Financial Logic Integrity: Same input -> same output ALWAYS (no hidden randomness)
		const momentum = Math.max(0, Math.min(100, scored.momentumScore));
		const technical = Math.max(0, Math.min(100, scored.technicalScore));
		const composite = momentum * 0.6 + technical * 0.4;
		// Maps composite score [0, 100] deterministically to realistic RSI range [25, 78]
		const deterministicRsi = 25 + (composite / 100) * 53;
		return Math.round(deterministicRsi);
	}

	private calculateFintekproRating(scored: ScoredStock): number {
		const total = scored.totalScore;
		if (total >= 75) return 5;
		if (total >= 60) return 4;
		if (total >= 45) return 3;
		if (total >= 30) return 2;
		return 1;
	}

	private safeParseFloat(value: any): number | undefined {
		if (value === null || value === undefined || value === "") return undefined;
		const parsed = Number.parseFloat(value);
		return Number.isNaN(parsed) ? undefined : parsed;
	}

	private calculateTaxImplications(
		timeHorizon: string,
	): StockRecommendation["taxImplications"] {
		const isLongTerm = timeHorizon === "long_term";

		return {
			holdingPeriod: isLongTerm
				? "Long-term (>12 months)"
				: "Short-term (≤12 months)",
			stcgRate: this.BUDGET_2024_STCG_RATE,
			ltcgRate: this.BUDGET_2024_LTCG_RATE,
			ltcgExemption: this.LTCG_EXEMPTION_LIMIT,
			taxTip: isLongTerm
				? `Budget 2024: LTCG at ${this.BUDGET_2024_LTCG_RATE}% with ₹${(this.LTCG_EXEMPTION_LIMIT / 100000).toFixed(2)}L exemption. Hold for >12 months for tax efficiency.`
				: `Budget 2024: STCG at ${this.BUDGET_2024_STCG_RATE}%. Consider holding >12 months to benefit from lower LTCG rate.`,
		};
	}

	private getFallbackRecommendations(
		filters: StockRecommendationFilters,
	): StockRecommendation[] {
		const fallbackStocks = [
			{
				symbol: "TCS",
				companyName: "Tata Consultancy Services",
				sector: "IT",
				marketCap: "Large Cap",
				currentPrice: 2133.2,
				peRatio: 24.1,
				roe: 45.6,
				returns1Y: 18.7,
			},
			{
				symbol: "HDFCBANK",
				companyName: "HDFC Bank Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 740.5,
				peRatio: 18.2,
				roe: 16.2,
				returns1Y: 12.4,
			},
			{
				symbol: "ICICIBANK",
				companyName: "ICICI Bank Ltd",
				sector: "Banking",
				marketCap: "Large Cap",
				currentPrice: 1345.5,
				peRatio: 17.2,
				roe: 17.8,
				returns1Y: 22.1,
			},
		];

		return fallbackStocks.map((stock, idx) => {
			const currentPrice = stock.currentPrice;
			const entryPrice = currentPrice;
			const targetPrice = Math.round(currentPrice * 1.15 * 100) / 100;
			const stopLoss = Math.round(currentPrice * 0.92 * 100) / 100;

			return {
				id: `STOCK-FALLBACK-${idx}`,
				symbol: stock.symbol,
				companyName: stock.companyName,
				exchange: "NSE",
				sector: stock.sector,
				marketCap: stock.marketCap,
				currentPrice,
				entryPrice,
				targetPrice,
				stopLoss,
			signal: "buy" as const,
			fintekproRating: 4,
			confidence: 75,
			riskScore: 4,
			expectedReturn: 15,
			timeHorizon: filters.timeHorizon || "medium_term",
			timeHorizonDays: 180,
			fundamentals: { peRatio: stock.peRatio, roe: stock.roe },
			technicals: {
				rsi: 55,
				macd: "Neutral",
				movingAvg50: stock.currentPrice * 0.95,
				movingAvg200: stock.currentPrice * 0.9,
				weekHigh52: stock.currentPrice * 1.2,
				weekLow52: stock.currentPrice * 0.7,
				volumeTrend: "Normal",
			},
			returns: { returns1Y: stock.returns1Y },
			rationale: `${stock.symbol} is a quality large-cap stock with strong fundamentals and consistent track record.`,
			keyFactors: ["Strong brand", "Consistent earnings", "Market leader"],
			riskFactors: ["Market volatility", "Sector rotation risk"],
			taxImplications: this.calculateTaxImplications(
				filters.timeHorizon || "medium_term",
			),
			generatedAt: new Date(),
			modelVersion: "FASP-AI-v3.0",
			engineVersion: "FASP-AI-v3.0",
			engine_version: "FASP-AI-v3.0",
			calculation_timestamp: new Date().toISOString(),
		};
	});
}

	async getStockById(symbol: string): Promise<StockRecommendation | null> {
		try {
			const canonical = resolveCanonicalEquityIdentity({ symbol });
			const symUpper = (canonical?.symbol || symbol).trim().toUpperCase();
			const stocks = await readDb
				.select()
				.from(listedStocks)
				.where(sql`UPPER(${listedStocks.symbol}) = ${symUpper}`)
				.limit(1);

			if (stocks.length === 0) {
				return null;
			}

			const enhanced = await this.enhanceWithLiveData(stocks);
			const scored = this.scoreStock(enhanced[0], "moderate");
			const rec = this.buildRuleBasedRecommendation(
				scored,
				"medium_term",
				"moderate",
			);
			await this.ensureCompleteRecommendationMetrics(rec);
			await this.refreshLiveQuotesAndDynamicSignals([rec], true);
			return rec;
		} catch (error) {
			logger.error("Error fetching stock:", error);
			return null;
		}
	}

	async getSectorRecommendations(
		sector: string,
	): Promise<StockRecommendation[]> {
		return this.getSmartRecommendations({
			sectors: [sector],
			maxResults: 5,
		});
	}
}

export const aiStockRecommendationService = new AIStockRecommendationService();
