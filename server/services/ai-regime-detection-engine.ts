import { db } from "../db";
import { aiRegimeHistory, aiPriceHistory, listedStocks } from "@shared/schema";
import { eq, desc, sql, gte, and, asc } from "drizzle-orm";
import { aiAnalyticsEngine } from "./ai-analytics-engine";
import { telemetryBus } from "./engine-telemetry-bus";
import { globalMarketIntelligenceEngine } from "./macro/global-market-intelligence-engine";
import { macroRegimeClassifier, type MacroRegimeClassification } from "./picks/macro-regime-classifier";
import { getNSEMarketBreadth } from "./screener/nse-india-provider";
import { logger } from "../logger";

export type RegimeLabel = "bull" | "bear" | "sideways" | "high_vol";
export type UnifiedMarketRegime = "BULL" | "BEAR" | "NEUTRAL" | "HIGH_VOL";

export interface RegimeSignal {
	name: string;
	value: number;
	weight: number;
	regime: RegimeLabel;
	description: string;
}

export type RegimePriceSource =
	| "market_index_nav"
	| "golden_prices"
	| "upstox_live"
	| "ai_price_history"
	| "screener_price_history"
	| "synthetic_deterministic_fallback";

export interface RegimeDataProvenance {
	overall: "LIVE" | "EOD_SETTLED" | "PARTIAL_LIVE" | "SYNTHETIC_FALLBACK";
	priceSource: RegimePriceSource;
	vixSource: "LIVE_EXCHANGE" | "REALIZED_VOL_PROXY";
	breadthSource: "MULTI_EXCHANGE_LIVE" | "DB_LISTED_STOCKS" | "NEUTRAL_FALLBACK";
	macroFeedsLoaded: number;
	totalMacroFeeds: number;
}

export interface RegimeExplainability {
	inputs_used: {
		niftyClose: number;
		indiaVix: number;
		advanceDeclineRatio: number;
		pctAbove50DMA: number;
		volatility20d: number;
		volatility60d: number;
		trendR2: number;
		avgMomentum: number;
		previousRegime: RegimeLabel | null;
	};
	formula_applied: {
		scoring: string;
		hysteresis: string;
		tailRiskOverride: string;
		confidence: string;
	};
	intermediate_steps: string[];
	hysteresis_applied: boolean;
	tail_risk_override: boolean;
	fasp_ai_disclaimer: string;
}

export interface RegimeDetectionResult {
	regimeLabel: RegimeLabel;
	marketRegime?: UnifiedMarketRegime;
	confidence: number;
	signals: RegimeSignal[];
	scores: {
		bull: number;
		bear: number;
		sideways: number;
		high_vol: number;
	};
	marketData: {
		niftyClose: number;
		niftyChange: number;
		indiaVix: number;
		advanceDeclineRatio: number;
		pctAbove50DMA: number;
		pctAbove200DMA: number;
		volatility20d: number;
		volatility60d: number;
		trendStrength: number;
		momentum: Record<number, number>;
	};
	macroMicroCoherence?: {
		divergenceType?: "BEARISH_BREADTH_DIVERGENCE" | "BULLISH_BREADTH_DIVERGENCE" | "COHERENT_CONFIRMATION";
		shortSqueezeRisk?: boolean;
		breadthVsIndexDelta?: number;
	};
	/** Consolidated Tier-0 4-state Macro Quadrant (Goldilocks / Reflation / Stagflation / Deflation) */
	macroQuadrant?: MacroRegimeClassification;
	fnoSentiment?: {
		buildup: string;
		pcr: number;
		maxPainStrike: number;
		primarySupportStrike: number;
		primaryResistanceStrike: number;
	};
	dataProvenance?: RegimeDataProvenance;
	explainability?: RegimeExplainability;
	engine_version?: string;
	calculation_timestamp?: string;
	isSynthetic?: boolean;
}

export interface RegimeHistoryEntry {
	date: string;
	regimeLabel: RegimeLabel;
	confidence: number;
	niftyClose: number;
	volatilityScore: number;
	breadthScore: number;
}

export const AI_REGIME_ENGINE_VERSION = "ai-regime-detection-v3.0-unified";

export function toUnifiedMarketRegime(label: RegimeLabel): UnifiedMarketRegime {
	switch (label) {
		case "bull":
			return "BULL";
		case "bear":
			return "BEAR";
		case "high_vol":
			return "HIGH_VOL";
		default:
			return "NEUTRAL";
	}
}
const HYSTERESIS_TRANSITION_MARGIN = 0.08; // Require >= 8% normalized score advantage to flip regimes (prevents whipsaw)
const FASP_AI_REGIME_DISCLAIMER =
	"FASP-AI v1.0 Decision Support Notice: Market regime classification is quantitative decision support for SEBI-registered advisors and risk systems. It does not guarantee future returns or execute autonomous trades.";

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([
		promise.catch(() => fallback),
		new Promise<T>((resolve) => {
			timer = setTimeout(() => resolve(fallback), ms);
		}),
	]).finally(() => {
		if (timer) clearTimeout(timer);
	});
}

export class AIRegimeDetectionEngine {
	private l1Cache: { data: RegimeDetectionResult; timestamp: number } | null = null;
	private inFlightDetection: Promise<RegimeDetectionResult> | null = null;
	private readonly L1_CACHE_TTL_MS = 5 * 60 * 1000; // 5-minute in-process memory cache

	/**
	 * Detects the active market regime using a multi-factor quantitative stack
	 * (volatility clustering, linear trend R², multi-horizon momentum, 50/200 DMA,
	 * live/proxy India VIX, market breadth, GMIE, GCCE Credit Cycle, and USME Labor).
	 * Uses singleflight coalescing, parallel bounded-timeout upstream feeds,
	 * tail-risk circuit breaker, and Markov hysteresis anti-whipsaw protection.
	 *
	 * @param forceRefresh - Bypass L1 and L2 Redis caches when true
	 * @returns Institutional RegimeDetectionResult with full GCR v1.0 explainability & provenance
	 * @edgeCases Never throws; accurately flags isSynthetic=true and caps confidence if all real price tiers fail.
	 */
	async detectCurrentRegime(forceRefresh = false): Promise<RegimeDetectionResult> {
		// Tier 1: Check in-process L1 memory cache (skipped when forceRefresh=true)
		if (!forceRefresh && this.l1Cache && Date.now() - this.l1Cache.timestamp < this.L1_CACHE_TTL_MS) {
			return this.l1Cache.data;
		}

		// Tier 2: Check distributed L2 Redis cache (5-minute TTL, skipped when forceRefresh=true)
		if (!forceRefresh) {
			try {
				const { getSharedRedis } = await import("../utils/redis-client");
				const redis = await getSharedRedis();
				if (redis?.isOpen) {
					const cached = await redis.get("cache:ai_regime:current");
					if (cached) {
						const parsed = JSON.parse(cached) as RegimeDetectionResult;
						if (parsed?.engine_version === AI_REGIME_ENGINE_VERSION) {
							this.l1Cache = { data: parsed, timestamp: Date.now() };
							return parsed;
						}
					}
				}
			} catch {
				/* non-fatal fallback */
			}
		}

		// Singleflight coalescing: share in-flight detection across concurrent callers
		if (this.inFlightDetection) {
			return this.inFlightDetection;
		}

		this.inFlightDetection = this.executeDetection().finally(() => {
			this.inFlightDetection = null;
		});
		return this.inFlightDetection;
	}

	private async executeDetection(): Promise<RegimeDetectionResult> {
		const t0 = Date.now();
		try {
			// Single unified parallel fetch: Nifty prices, breadth+VIX, NSE live breadth, NIFTY F&O buildup, previous regime, and 3 macro engines
			const [priceFetch, breadth, nseLiveBreadth, fnoSummary, prevRegimeEntry, gmieReport, creditReport, usmeFeed] = await Promise.all([
				this.fetchNiftyPricesWithProvenance(250),
				withTimeout(this.estimateMarketBreadth(), 3000, {
					advances: 50,
					declines: 50,
					ratio: 1.0,
					pctAbove50DMA: 50,
					pctAbove200DMA: 50,
					liveIndiaVix: null as number | null,
					source: "NEUTRAL_FALLBACK" as const,
				}),
				withTimeout(getNSEMarketBreadth(), 2500, null),
				withTimeout(
					import("./derivatives/fno-buildup-engine").then(({ fnoAnalysisEngine }) =>
						fnoAnalysisEngine.getFnoSummary("NIFTY"),
					),
					2500,
					null,
				),
				withTimeout(this.getCurrentRegime(), 1500, null),
				withTimeout(globalMarketIntelligenceEngine.getIntelligenceReport(false), 3000, null),
				withTimeout(
					import("./macro/global-credit-cycle-service").then(({ globalCreditCycleService }) =>
						globalCreditCycleService.getCreditCycleReport(),
					),
					3000,
					null,
				),
				withTimeout(
					import("./macro/us-macro-indicators-service").then(({ usMacroIndicatorsService }) =>
						usMacroIndicatorsService.getAiRegimeFeed(),
					),
					3000,
					null,
				),
			]);

			// Blend NSE live breadth when available (consolidated from market-regime-detector.ts)
			if (nseLiveBreadth && typeof nseLiveBreadth.advanceDeclineRatio === "number") {
				breadth.ratio = nseLiveBreadth.advanceDeclineRatio;
				if (typeof nseLiveBreadth.pctAbove50DMAProxy === "number") {
					breadth.pctAbove50DMA = nseLiveBreadth.pctAbove50DMAProxy;
				}
				breadth.source = "MULTI_EXCHANGE_LIVE";
			}

			const priceData = priceFetch.prices;
			const isSyntheticPrices = priceFetch.isSynthetic;

			if (priceData.length < 10) {
				return this.generateDefaultRegime();
			}

			const prices = priceData.map((p) => p.close);
			const returns = aiAnalyticsEngine.pricesToReturns(prices);
			const currentPrice = prices[prices.length - 1];
			const previousPrice =
				prices.length >= 2 ? prices[prices.length - 2] : currentPrice;
			const niftyChange =
				previousPrice > 0
					? ((currentPrice - previousPrice) / previousPrice) * 100
					: 0;

			const signals: RegimeSignal[] = [];

			const volResult = aiAnalyticsEngine.computeVolatilityClustering(
				returns,
				10,
				60,
			);
			let volRegime: RegimeLabel = "sideways";
			let volDescription = "Volatility is within normal range";
			if (volResult.volRatio > 1.5 && volResult.zScore > 2) {
				volRegime = "high_vol";
				volDescription = `Elevated volatility: ratio ${volResult.volRatio.toFixed(2)}, z-score ${volResult.zScore.toFixed(2)}`;
			} else if (volResult.volRatio < 0.7) {
				volRegime = "sideways";
				volDescription = `Low volatility environment: ratio ${volResult.volRatio.toFixed(2)}`;
			}
			signals.push({
				name: "Volatility Clustering",
				value: volResult.volRatio,
				weight: 0.25,
				regime: volRegime,
				description: volDescription,
			});

			const trendResult = aiAnalyticsEngine.computeTrendStrength(prices, 50);
			let trendRegime: RegimeLabel = "sideways";
			let trendDescription = "No clear trend direction";
			if (trendResult.r2 > 0.6 && trendResult.slope > 0) {
				trendRegime = "bull";
				trendDescription = `Strong uptrend: R² ${trendResult.r2.toFixed(2)}, slope ${trendResult.slope.toFixed(4)}`;
			} else if (trendResult.r2 > 0.6 && trendResult.slope < 0) {
				trendRegime = "bear";
				trendDescription = `Strong downtrend: R² ${trendResult.r2.toFixed(2)}, slope ${trendResult.slope.toFixed(4)}`;
			}
			signals.push({
				name: "Trend Strength",
				value: trendResult.r2,
				weight: 0.25,
				regime: trendRegime,
				description: trendDescription,
			});

			const momentumResult = aiAnalyticsEngine.computeMomentum(
				prices,
				[5, 10, 20, 50],
			);
			let momRegime: RegimeLabel = "sideways";
			let momDescription = "Neutral momentum";
			if (momentumResult.avgMomentum > 0.02) {
				momRegime = "bull";
				momDescription = `Positive momentum: avg ${(momentumResult.avgMomentum * 100).toFixed(2)}%`;
			} else if (momentumResult.avgMomentum < -0.02) {
				momRegime = "bear";
				momDescription = `Negative momentum: avg ${(momentumResult.avgMomentum * 100).toFixed(2)}%`;
			}
			signals.push({
				name: "Momentum",
				value: momentumResult.avgMomentum,
				weight: 0.2,
				regime: momRegime,
				description: momDescription,
			});

			let maRegime: RegimeLabel = "sideways";
			let maDescription = "Mixed moving average signals";
			if (prices.length >= 200) {
				const sma50 = prices.slice(-50).reduce((a, b) => a + b, 0) / 50;
				const sma200 = prices.slice(-200).reduce((a, b) => a + b, 0) / 200;
				if (currentPrice > sma50 && currentPrice > sma200) {
					maRegime = "bull";
					maDescription = `Price above 50-DMA (${sma50.toFixed(0)}) and 200-DMA (${sma200.toFixed(0)})`;
				} else if (currentPrice < sma50 && currentPrice < sma200) {
					maRegime = "bear";
					maDescription = `Price below 50-DMA (${sma50.toFixed(0)}) and 200-DMA (${sma200.toFixed(0)})`;
				}
			} else if (prices.length >= 50) {
				const sma50 = prices.slice(-50).reduce((a, b) => a + b, 0) / 50;
				if (currentPrice > sma50) {
					maRegime = "bull";
					maDescription = `Price above 50-DMA (${sma50.toFixed(0)})`;
				} else {
					maRegime = "bear";
					maDescription = `Price below 50-DMA (${sma50.toFixed(0)})`;
				}
			}
			signals.push({
				name: "Moving Average",
				value: currentPrice,
				weight: 0.15,
				regime: maRegime,
				description: maDescription,
			});

			// Prefer live/EOD exchange India VIX over realized-vol proxy (avoids lagging implied vol spikes)
			const hasLiveVix = typeof breadth.liveIndiaVix === "number" && breadth.liveIndiaVix >= 5 && breadth.liveIndiaVix <= 90;
			const indiaVix = hasLiveVix ? breadth.liveIndiaVix! : this.estimateVIX(returns);
			const vixSource: RegimeDataProvenance["vixSource"] = hasLiveVix ? "LIVE_EXCHANGE" : "REALIZED_VOL_PROXY";
			let vixRegime: RegimeLabel = "sideways";
			let vixDescription = `India VIX (${hasLiveVix ? "Exchange" : "20D Realized Proxy"}): ${indiaVix.toFixed(1)}`;
			if (indiaVix > 25) {
				vixRegime = "high_vol";
				vixDescription = `High VIX (${indiaVix.toFixed(1)}) - elevated fear`;
			} else if (indiaVix > 20) {
				vixRegime = "bear";
				vixDescription = `Elevated VIX (${indiaVix.toFixed(1)}) - cautious market`;
			} else if (indiaVix < 14) {
				vixRegime = "bull";
				vixDescription = `Low VIX (${indiaVix.toFixed(1)}) - benign/bullish volatility`;
			}
			signals.push({
				name: "VIX Signal",
				value: indiaVix,
				weight: 0.1,
				regime: vixRegime,
				description: vixDescription,
			});

			let breadthRegime: RegimeLabel = "sideways";
			let breadthDescription = `A/D ratio: ${breadth.ratio.toFixed(2)}`;
			if (breadth.ratio > 1.5) {
				breadthRegime = "bull";
				breadthDescription = `Broad advance: A/D ratio ${breadth.ratio.toFixed(2)}`;
			} else if (breadth.ratio < 0.7) {
				breadthRegime = "bear";
				breadthDescription = `Broad decline: A/D ratio ${breadth.ratio.toFixed(2)}`;
			}
			signals.push({
				name: "Market Breadth",
				value: breadth.ratio,
				weight: 0.05,
				regime: breadthRegime,
				description: breadthDescription,
			});

			let macroFeedsLoaded = 0;

			// ── Synergy Feed 1: Global Market Intelligence Engine (GMIE) ─────────
			if (gmieReport) {
				macroFeedsLoaded++;
				let macroRegime: RegimeLabel = "sideways";
				let macroDesc = "Neutral global macro and capital flow balance";

				if (
					gmieReport.macroRegime === "GLOBAL_RISK_ON" ||
					(gmieReport.macroRegime === "DOMESTIC_DECOUPLING" &&
						gmieReport.capitalFlows.diiAbsorptionRatio >= 1.2)
				) {
					macroRegime = "bull";
					macroDesc = `Global risk-on / resilient DII absorption (IAR: ${gmieReport.capitalFlows.diiAbsorptionRatio}x, IDI: ${gmieReport.indiaDecouplingScore}σ)`;
				} else if (
					gmieReport.macroRegime === "LIQUIDITY_CONTRACTION" ||
					(gmieReport.macroRegime === "GLOBAL_RISK_OFF" &&
						gmieReport.capitalFlows.diiAbsorptionRatio < 0.9)
				) {
					macroRegime = "bear";
					macroDesc = `Global liquidity contraction / capital flight pressure (IAR: ${gmieReport.capitalFlows.diiAbsorptionRatio}x)`;
				}

				signals.push({
					name: "Global Macro & Capital Flows",
					value: gmieReport.indiaDecouplingScore,
					weight: 0.15,
					regime: macroRegime,
					description: macroDesc,
				});
			}

			// ── Synergy Feed 2: Global Credit Cycle Engine (GCCE) ───────────────
			const creditTripwireActive = Boolean(
				creditReport && (creditReport.creditStressTripwire || creditReport.creditCycleRegime === "SEVERE_CREDIT_CRUNCH"),
			);
			if (creditReport) {
				macroFeedsLoaded++;
				let creditRegime: RegimeLabel = "sideways";
				let creditDesc = `Credit cycle posture: ${creditReport.creditCycleRegime} (Score: ${creditReport.compositeCreditScore}/100)`;

				if (creditTripwireActive) {
					creditRegime = "high_vol";
					creditDesc = `CRITICAL CREDIT TRIPWIRE: Severe credit crunch / OAS blowout (${creditReport.indicators.usHyOasBps} bps)`;
				} else if (creditReport.creditCycleRegime === "CREDIT_CONTRACTION") {
					creditRegime = "bear";
					creditDesc = `Credit contraction headwind: HY OAS ${creditReport.indicators.usHyOasBps} bps, SLOOS tightening ${creditReport.indicators.sloosNetTighteningPct}%`;
				} else if (creditReport.creditCycleRegime === "EXPANSIONARY_CREDIT") {
					creditRegime = "bull";
					creditDesc = `Supportive global credit cycle: HY OAS ${creditReport.indicators.usHyOasBps} bps, healthy bank lending`;
				}

				signals.push({
					name: "Global Credit Cycle & OAS",
					value: creditReport.compositeCreditScore,
					weight: 0.15,
					regime: creditRegime,
					description: creditDesc,
				});
			}

			// ── Synergy Feed 3: US Labor Market & Macro Indicators (USME) ───────
			if (usmeFeed) {
				macroFeedsLoaded++;
				signals.push({
					name: "US Labor & Macro Risk (Sahm/NFP)",
					value: usmeFeed.laborMarketHealthScore,
					weight: 0.15,
					regime: usmeFeed.recommendedRegime,
					description: usmeFeed.summaryDescription,
				});
			}

			const scores: Record<RegimeLabel, number> = {
				bull: 0,
				bear: 0,
				sideways: 0,
				high_vol: 0,
			};
			for (const signal of signals) {
				scores[signal.regime] += signal.weight;
			}

			const totalWeight = Math.max(1e-6, signals.reduce((sum, s) => sum + s.weight, 0));
			const normalizedScores: Record<RegimeLabel, number> = {
				bull: Math.round((scores.bull / totalWeight) * 1000) / 1000,
				bear: Math.round((scores.bear / totalWeight) * 1000) / 1000,
				sideways: Math.round((scores.sideways / totalWeight) * 1000) / 1000,
				high_vol: Math.round((scores.high_vol / totalWeight) * 1000) / 1000,
			};

			const sortedRegimes = (
				Object.entries(normalizedScores) as [RegimeLabel, number][]
			).sort((a, b) => b[1] - a[1]);
			let winningRegime: RegimeLabel = sortedRegimes[0][0];

			// ── Institutional Safeguard 1: Tail-Risk Circuit Breaker ───────────
			const tailRiskOverride =
				indiaVix >= 28 ||
				(creditTripwireActive && indiaVix >= 22) ||
				(volResult.volRatio >= 2.0 && volResult.zScore >= 2.5);
			if (tailRiskOverride) {
				winningRegime = "high_vol";
			}

			// ── Institutional Safeguard 2: Markov Hysteresis (Anti-Whipsaw) ───
			const previousRegime = prevRegimeEntry?.regimeLabel ?? this.l1Cache?.data?.regimeLabel ?? null;
			let hysteresisApplied = false;
			if (
				!tailRiskOverride &&
				previousRegime &&
				previousRegime !== winningRegime &&
				normalizedScores[winningRegime] - normalizedScores[previousRegime] < HYSTERESIS_TRANSITION_MARGIN
			) {
				winningRegime = previousRegime;
				hysteresisApplied = true;
			}

			// Honest confidence calibration + consolidated NSE/F&O sentiment adjustments
			const rawConfidence = tailRiskOverride
				? Math.max(80, Math.round(normalizedScores.high_vol * 100))
				: Math.round(normalizedScores[winningRegime] * 100);
			let adjustedConfidence = rawConfidence;
			if (nseLiveBreadth && breadth.ratio < 0.55 && winningRegime === "bull") {
				adjustedConfidence = Math.max(40, adjustedConfidence - 15);
			} else if (nseLiveBreadth && breadth.ratio > 1.6 && winningRegime === "bull") {
				adjustedConfidence = Math.min(95, adjustedConfidence + 5);
			}
			if (fnoSummary && fnoSummary.buildup === "SHORT_BUILDUP" && winningRegime === "bull") {
				adjustedConfidence = Math.max(40, adjustedConfidence - 10);
			}
			if (fnoSummary) {
				signals.push({
					name: "NIFTY F&O Sentiment",
					value: fnoSummary.pcr,
					weight: 0.05,
					regime: fnoSummary.buildup === "LONG_BUILDUP" ? "bull" : fnoSummary.buildup === "SHORT_BUILDUP" ? "bear" : "sideways",
					description: `${fnoSummary.buildup} (PCR: ${fnoSummary.pcr}, MaxPain: ${fnoSummary.maxPainStrike}, Support: ${fnoSummary.primarySupportStrike}, Resist: ${fnoSummary.primaryResistanceStrike})`,
				});
			}
			const confidence = isSyntheticPrices
				? Math.min(40, Math.max(20, adjustedConfidence))
				: Math.min(95, Math.max(30, adjustedConfidence));

			// Compute unified 4-state Macro Quadrant (Goldilocks/Reflation/Stagflation/Deflation) from SSOT
			const macroQuadrant = await withTimeout(
				macroRegimeClassifier.classifyFromLiveSsot({ indiaVix }),
				1500,
				macroRegimeClassifier.classify({ indiaVix }),
			);

			const sampleStd = (arr: number[]): number => {
				if (arr.length < 2) return 0;
				const m = arr.reduce((s, r) => s + r, 0) / arr.length;
				return Math.sqrt(arr.reduce((s, r) => s + (r - m) ** 2, 0) / (arr.length - 1));
			};
			const vol20d =
				returns.length >= 20
					? aiAnalyticsEngine.annualizeVolatility(sampleStd(returns.slice(-20)))
					: 0;
			const vol60d =
				returns.length >= 60
					? aiAnalyticsEngine.annualizeVolatility(sampleStd(returns.slice(-60)))
					: 0;

			let divergenceType: "BEARISH_BREADTH_DIVERGENCE" | "BULLISH_BREADTH_DIVERGENCE" | "COHERENT_CONFIRMATION" = "COHERENT_CONFIRMATION";
			if (niftyChange > 0.3 && (breadth.ratio < 0.85 || breadth.pctAbove50DMA < 42)) {
				divergenceType = "BEARISH_BREADTH_DIVERGENCE";
			} else if (niftyChange < -0.3 && (breadth.ratio > 1.25 || breadth.pctAbove50DMA > 58)) {
				divergenceType = "BULLISH_BREADTH_DIVERGENCE";
			}
			const shortSqueezeRisk = breadth.ratio > 2.0 && niftyChange > 0.8;

			const overallProvenance: RegimeDataProvenance["overall"] = isSyntheticPrices
				? "SYNTHETIC_FALLBACK"
				: priceFetch.sourceTier === "upstox_live" && hasLiveVix && macroFeedsLoaded >= 2
					? "LIVE"
					: macroFeedsLoaded >= 1
						? "PARTIAL_LIVE"
						: "EOD_SETTLED";

			const dataProvenance: RegimeDataProvenance = {
				overall: overallProvenance,
				priceSource: priceFetch.sourceTier,
				vixSource,
				breadthSource: breadth.source,
				macroFeedsLoaded,
				totalMacroFeeds: 3,
			};

			const explainability: RegimeExplainability = {
				inputs_used: {
					niftyClose: currentPrice,
					indiaVix: Number(indiaVix.toFixed(2)),
					advanceDeclineRatio: Number(breadth.ratio.toFixed(2)),
					pctAbove50DMA: Number(breadth.pctAbove50DMA.toFixed(1)),
					volatility20d: Number(vol20d.toFixed(4)),
					volatility60d: Number(vol60d.toFixed(4)),
					trendR2: Number(trendResult.r2.toFixed(4)),
					avgMomentum: Number(momentumResult.avgMomentum.toFixed(4)),
					previousRegime,
				},
				formula_applied: {
					scoring: "normalizedScore[r] = sum(weight_i for signal_i == r) / sum(all weights)",
					hysteresis: `Retain previousRegime if (score[top] - score[prev]) < ${HYSTERESIS_TRANSITION_MARGIN} and no tail-risk breach`,
					tailRiskOverride: "Force high_vol if IndiaVIX >= 28 OR (CreditTripwire AND IndiaVIX >= 22) OR (volRatio >= 2.0 AND zScore >= 2.5)",
					confidence: isSyntheticPrices ? "min(40, round(score[winner] * 100)) [Synthetic Cap]" : "clamp(round(score[winner] * 100), 30, 95)",
				},
				intermediate_steps: [
					`Price Series: ${priceData.length} sessions from ${priceFetch.sourceTier} (synthetic=${isSyntheticPrices})`,
					`VIX: ${indiaVix.toFixed(2)} via ${vixSource}; Breadth A/D: ${breadth.ratio.toFixed(2)} via ${breadth.source}`,
					`Normalized Scores: bull=${normalizedScores.bull}, bear=${normalizedScores.bear}, sideways=${normalizedScores.sideways}, high_vol=${normalizedScores.high_vol}`,
					`Tail-Risk Override: ${tailRiskOverride ? "TRIGGERED (high_vol)" : "clear"}; Hysteresis: ${hysteresisApplied ? `retained ${previousRegime}` : "not triggered"}`,
					`Macro Feeds Integrated: ${macroFeedsLoaded}/3 (GMIE=${Boolean(gmieReport)}, GCCE=${Boolean(creditReport)}, USME=${Boolean(usmeFeed)})`,
				],
				hysteresis_applied: hysteresisApplied,
				tail_risk_override: tailRiskOverride,
				fasp_ai_disclaimer: FASP_AI_REGIME_DISCLAIMER,
			};

			const detectionResult: RegimeDetectionResult = {
				regimeLabel: winningRegime,
				marketRegime: toUnifiedMarketRegime(winningRegime),
				confidence,
				signals,
				scores: normalizedScores,
				marketData: {
					niftyClose: currentPrice,
					niftyChange,
					indiaVix,
					advanceDeclineRatio: breadth.ratio,
					pctAbove50DMA: breadth.pctAbove50DMA,
					pctAbove200DMA: breadth.pctAbove200DMA,
					volatility20d: vol20d,
					volatility60d: vol60d,
					trendStrength: trendResult.r2,
					momentum: momentumResult.momentum,
				},
				macroMicroCoherence: {
					divergenceType,
					shortSqueezeRisk,
					breadthVsIndexDelta: Math.round((breadth.ratio - 1) * 100) / 100,
				},
				macroQuadrant,
				...(fnoSummary
					? {
							fnoSentiment: {
								buildup: fnoSummary.buildup,
								pcr: fnoSummary.pcr,
								maxPainStrike: fnoSummary.maxPainStrike,
								primarySupportStrike: fnoSummary.primarySupportStrike,
								primaryResistanceStrike: fnoSummary.primaryResistanceStrike,
							},
						}
					: {}),
				dataProvenance,
				explainability,
				engine_version: AI_REGIME_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				isSynthetic: isSyntheticPrices,
			};

			// ── Regime Propagation: publish to telemetry bus ──
			telemetryBus.report({
				engineId: "ai-regime-detection",
				engineName: "AI Regime Detection Engine",
				category: "Risk & Regime",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: isSyntheticPrices ? 40 : Math.min(98, Math.max(50, confidence)),
				itemsProcessed: signals.length,
				errorCount: isSyntheticPrices ? 1 : 0,
				meta: {
					regime: winningRegime,
					confidence,
					niftyClose: currentPrice,
					indiaVix,
					isSynthetic: isSyntheticPrices,
					provenance: overallProvenance,
					hysteresisApplied,
					tailRiskOverride,
				},
			});

			// Cache in L1 in-process memory and L2 Redis (5 minutes; shorter 60s TTL if synthetic so recovery is fast)
			this.l1Cache = { data: detectionResult, timestamp: Date.now() };
			try {
				const { getSharedRedis } = await import("../utils/redis-client");
				const redis = await getSharedRedis();
				if (redis?.isOpen) {
					await redis.setEx("cache:ai_regime:current", isSyntheticPrices ? 60 : 300, JSON.stringify(detectionResult));
				}
			} catch {}

			return detectionResult;
		} catch (error) {
			logger.error("[RegimeDetection] Error detecting regime:", error instanceof Error ? error : new Error(String(error)));
			return this.generateDefaultRegime();
		}
	}

	async persistRegime(result: RegimeDetectionResult): Promise<void> {
		// Institutional Audit Guard: NEVER pollute ai_regime_history with synthetic fallback regimes
		if (result.isSynthetic) {
			logger.warn("[RegimeDetection] Skipping ai_regime_history persistence for synthetic fallback regime", {
				event: "REGIME_PERSIST_SKIPPED_SYNTHETIC",
				user_id: "SYSTEM",
				latency_ms: 0,
				status: "skipped",
			});
			return;
		}
		// Use Asia/Kolkata IST trading date so late-night/early-morning IST runs never skew dates
		const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
		try {
			await db.execute(sql`
        INSERT INTO ai_regime_history (
          regime_date, regime_label, confidence,
          volatility_score, breadth_score, trend_score, momentum_score,
          signal_details, nifty_close, nifty_change, india_vix, advance_decline_ratio
        ) VALUES (
          ${today},
          ${result.regimeLabel},
          ${result.confidence},
          ${result.marketData.volatility20d},
          ${result.marketData.advanceDeclineRatio},
          ${result.marketData.trendStrength},
          ${result.marketData.momentum[20] ?? 0},
          ${JSON.stringify({ signals: result.signals, scores: result.scores })}::jsonb,
          ${result.marketData.niftyClose},
          ${result.marketData.niftyChange},
          ${result.marketData.indiaVix},
          ${result.marketData.advanceDeclineRatio}
        )
        ON CONFLICT (regime_date) DO UPDATE SET
          regime_label = EXCLUDED.regime_label,
          confidence = EXCLUDED.confidence,
          volatility_score = EXCLUDED.volatility_score,
          breadth_score = EXCLUDED.breadth_score,
          trend_score = EXCLUDED.trend_score,
          momentum_score = EXCLUDED.momentum_score,
          signal_details = EXCLUDED.signal_details,
          nifty_close = EXCLUDED.nifty_close,
          nifty_change = EXCLUDED.nifty_change,
          india_vix = EXCLUDED.india_vix,
          advance_decline_ratio = EXCLUDED.advance_decline_ratio
      `);
			logger.info(
				`[RegimeDetection] Persisted regime: ${result.regimeLabel} (${result.confidence}%) for ${today}`,
			);
		} catch (error) {
			logger.error("[RegimeDetection] Error persisting regime:", error instanceof Error ? error : new Error(String(error)));
		}
	}

	async getCurrentRegime(): Promise<RegimeHistoryEntry | null> {
		try {
			const rows = await db
				.select()
				.from(aiRegimeHistory)
				.orderBy(desc(aiRegimeHistory.regimeDate))
				.limit(1);

			if (rows.length === 0) return null;

			const row = rows[0];
			return {
				date: row.regimeDate,
				regimeLabel: row.regimeLabel as RegimeLabel,
				confidence: Number.parseFloat(row.confidence),
				niftyClose: Number.parseFloat(row.niftyClose || "0"),
				volatilityScore: Number.parseFloat(row.volatilityScore || "0"),
				breadthScore: Number.parseFloat(row.breadthScore || "0"),
			};
		} catch (error) {
			logger.error("[RegimeDetection] Error fetching current regime:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	async getRegimeHistory(days: number = 90): Promise<RegimeHistoryEntry[]> {
		try {
			const cutoff = new Date();
			cutoff.setDate(cutoff.getDate() - days);
			const cutoffStr = cutoff.toISOString().split("T")[0];

			const rows = await db
				.select()
				.from(aiRegimeHistory)
				.where(gte(aiRegimeHistory.regimeDate, cutoffStr))
				.orderBy(desc(aiRegimeHistory.regimeDate));

			return rows.map((row) => ({
				date: row.regimeDate,
				regimeLabel: row.regimeLabel as RegimeLabel,
				confidence: Number.parseFloat(row.confidence),
				niftyClose: Number.parseFloat(row.niftyClose || "0"),
				volatilityScore: Number.parseFloat(row.volatilityScore || "0"),
				breadthScore: Number.parseFloat(row.breadthScore || "0"),
			}));
		} catch (error) {
			logger.error("[RegimeDetection] Error fetching regime history:", error instanceof Error ? error : new Error(String(error)));
			return [];
		}
	}

	async getRegimeDistribution(
		days: number = 90,
	): Promise<Record<RegimeLabel, number>> {
		const distribution: Record<RegimeLabel, number> = {
			bull: 0,
			bear: 0,
			sideways: 0,
			high_vol: 0,
		};
		try {
			const cutoff = new Date();
			cutoff.setDate(cutoff.getDate() - days);
			const cutoffStr = cutoff.toISOString().split("T")[0];

			const rows = await db.execute(sql`
        SELECT regime_label, COUNT(*) as count
        FROM ai_regime_history
        WHERE regime_date >= ${cutoffStr}
        GROUP BY regime_label
      `);

			const resultRows = (rows as any).rows || rows;
			for (const row of resultRows) {
				const label = row.regime_label as RegimeLabel;
				if (label in distribution) {
					distribution[label] = Number.parseInt(row.count || "0");
				}
			}
		} catch (error) {
			logger.error(
				"[RegimeDetection] Error fetching regime distribution:",
				error instanceof Error ? error : new Error(String(error)),
			);
		}
		return distribution;
	}

	private async fetchNiftyPricesWithProvenance(
		days: number,
	): Promise<{
		prices: { date: string; close: number }[];
		sourceTier: RegimePriceSource;
		isSynthetic: boolean;
	}> {
		try {
			const cutoff = new Date();
			cutoff.setDate(cutoff.getDate() - Math.ceil(days * 1.5));
			const cutoffStr = cutoff.toISOString().split("T")[0];
			const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

			// ── Tier 1: market_index_nav (official benchmark table) ─────────────
			try {
				const indexNavRows = await db.execute(sql`
					SELECT min.nav_date::text as date, min.close_value as close
					FROM market_index_nav min
					JOIN market_indices mi ON mi.id = min.index_id
					WHERE mi.index_code IN ('NIFTY50', 'NIFTY 50', '^NSEI')
						AND min.nav_date >= ${cutoffStr}::date
						AND min.close_value IS NOT NULL
					ORDER BY min.nav_date ASC
					LIMIT ${days}
				`);
				const inRows = (indexNavRows as any).rows || indexNavRows;
				if (inRows && inRows.length >= 10) {
					return {
						prices: inRows.map((r: any) => ({
							date: r.date,
							close: Number.parseFloat(r.close),
						})),
						sourceTier: "market_index_nav",
						isSynthetic: false,
					};
				}
			} catch {
				/* fall through to Tier 2 */
			}

			// ── Tier 2: golden_prices (authoritative pricing engine table) ─────
			try {
				const goldenRows = await db.execute(sql`
					SELECT price_date as date, price as close
					FROM golden_prices
					WHERE symbol IN ('NIFTY50', 'NIFTY 50', 'NIFTY', '^NSEI', 'NSE_INDEX|Nifty 50')
						AND price_date >= ${cutoffStr}
						AND price IS NOT NULL
					ORDER BY price_date ASC
					LIMIT ${days}
				`);
				const gpRows = (goldenRows as any).rows || goldenRows;
				if (gpRows && gpRows.length >= 10) {
					return {
						prices: gpRows.map((r: any) => ({
							date: r.date,
							close: Number.parseFloat(r.close),
						})),
						sourceTier: "golden_prices",
						isSynthetic: false,
					};
				}
			} catch {
				/* fall through to Tier 3 */
			}

			// ── Tier 3: Upstox Developer API (licensed live historical candles) ─
			try {
				const { upstoxMarketDataService } = await import("./upstox-market-data-service");
				if (upstoxMarketDataService.isReady()) {
					const upstoxRes = await upstoxMarketDataService.getHistoricalData(
						"NIFTY 50",
						"day",
						cutoffStr,
						todayStr,
						"NSE",
					);
					if (upstoxRes.success && Array.isArray(upstoxRes.data) && upstoxRes.data.length >= 10) {
						return {
							prices: upstoxRes.data.map((c) => ({
								date: c.timestamp.split("T")[0],
								close: c.close,
							})),
							sourceTier: "upstox_live",
							isSynthetic: false,
						};
					}
				}
			} catch {
				/* fall through to Tier 4 */
			}

			// ── Tier 4: ai_price_history & screener_price_history ──────────────
			const aiPrices = await db
				.select({
					priceDate: aiPriceHistory.priceDate,
					close: aiPriceHistory.close,
				})
				.from(aiPriceHistory)
				.where(
					and(
						sql`${aiPriceHistory.assetId} IN ('NIFTY50', '^NSEI')`,
						gte(aiPriceHistory.priceDate, cutoffStr),
					),
				)
				.orderBy(asc(aiPriceHistory.priceDate))
				.limit(days);

			if (aiPrices.length >= 10) {
				return {
					prices: aiPrices.map((p) => ({
						date: p.priceDate,
						close: Number.parseFloat(p.close),
					})),
					sourceTier: "ai_price_history",
					isSynthetic: false,
				};
			}

			const screenerPrices = await db.execute(sql`
        SELECT date, close
        FROM screener_price_history
        WHERE symbol IN ('NIFTY50', 'NSEI', '^NSEI')
          AND date >= ${cutoffStr}
          AND close IS NOT NULL
        ORDER BY date ASC
        LIMIT ${days}
      `);

			const screenerRows = (screenerPrices as any).rows || screenerPrices;
			if (screenerRows && screenerRows.length >= 10) {
				return {
					prices: screenerRows.map((r: any) => ({
						date: r.date,
						close: Number.parseFloat(r.close),
					})),
					sourceTier: "screener_price_history",
					isSynthetic: false,
				};
			}

			// ── Tier 5 Fallback: Explicitly marked synthetic deterministic series ──
			return {
				prices: this.generateSyntheticNiftyPrices(days),
				sourceTier: "synthetic_deterministic_fallback",
				isSynthetic: true,
			};
		} catch (error) {
			logger.error("[RegimeDetection] Error fetching Nifty prices:", error instanceof Error ? error : new Error(String(error)));
			return {
				prices: this.generateSyntheticNiftyPrices(days),
				sourceTier: "synthetic_deterministic_fallback",
				isSynthetic: true,
			};
		}
	}

	private generateSyntheticNiftyPrices(
		days: number,
	): { date: string; close: number }[] {
		// BUG-3 FIX: Replace Math.random() with a deterministic day-seed formula.
		// GCR v1.0 mandates "same input → same output ALWAYS (no hidden randomness)".
		// The previous implementation produced different regime labels on each invocation,
		// making the synthetic fallback unreproducible and untestable.
		//
		// New formula: dailyReturn = ((dayOfYear * 1013 + dayIndex * 37) % 201 - 100) / 10000
		//   - dayOfYear: 1–366, provides date-anchored variance
		//   - dayIndex:  loop counter, keeps adjacent days distinct
		//   - Result: ±1% range (conservative, appropriate for a flat/sideways synthetic baseline)
		//   - Fully deterministic: same date → same price series every run
		const basePrice = 22000;
		const result: { date: string; close: number }[] = [];
		let price = basePrice;
		let dayIndex = 0;

		for (let i = days; i >= 0; i--) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const dayOfWeek = d.getDay();
			if (dayOfWeek === 0 || dayOfWeek === 6) continue;

			// Deterministic seed: combine day-of-year with loop counter
			const dayOfYear = Math.floor(
				(d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86_400_000,
			);
			const pseudoRand = ((dayOfYear * 1013 + dayIndex * 37) % 201 - 100) / 10000;
			price = price * (1 + pseudoRand);
			result.push({
				date: d.toISOString().split("T")[0],
				close: Math.round(price * 100) / 100,
			});
			dayIndex++;
		}
		return result;
	}

	private async estimateMarketBreadth(): Promise<{
		advances: number;
		declines: number;
		ratio: number;
		pctAbove50DMA: number;
		pctAbove200DMA: number;
		liveIndiaVix: number | null;
		source: RegimeDataProvenance["breadthSource"];
	}> {
		// ── Cross-Engine Synergy: Ingest live multi-exchange market breadth + India VIX ──
		try {
			const { multiExchangeMarketService } = await import("./multi-exchange-market-service");
			const snap = await multiExchangeMarketService.getMultiExchangeSnapshot();
			const liveVix =
				typeof snap?.data?.volatilityPulse?.indiaVix === "number" && Number.isFinite(snap.data.volatilityPulse.indiaVix)
					? snap.data.volatilityPulse.indiaVix
					: null;
			if (snap?.success && snap.data?.bseBreadth && snap.data.bseBreadth.advances > 0) {
				const bb = snap.data.bseBreadth;
				return {
					advances: bb.advances,
					declines: bb.declines,
					ratio: bb.advanceDeclineRatio,
					pctAbove50DMA: bb.pctAbove50Dma ?? 50,
					pctAbove200DMA: bb.pctAbove200Dma ?? 50,
					liveIndiaVix: liveVix,
					source: "MULTI_EXCHANGE_LIVE",
				};
			}
		} catch {
			/* non-fatal fallback to DB */
		}

		try {
			const stocks = await db
				.select({
					currentPrice: listedStocks.currentPrice,
					dayChangePercent: listedStocks.dayChangePercent,
					weekHigh52: listedStocks.weekHigh52,
					weekLow52: listedStocks.weekLow52,
				})
				.from(listedStocks)
				.where(
					and(
						eq(listedStocks.isPublished, true),
						sql`${listedStocks.currentPrice} IS NOT NULL`,
					),
				)
				.limit(500);

			if (stocks.length === 0) {
				return {
					advances: 50,
					declines: 50,
					ratio: 1.0,
					pctAbove50DMA: 50,
					pctAbove200DMA: 50,
					liveIndiaVix: null,
					source: "NEUTRAL_FALLBACK",
				};
			}

			let advances = 0;
			let declines = 0;
			let above50DMA = 0;
			let above200DMA = 0;
			let validCount = 0;

			for (const stock of stocks) {
				const changePercent = Number.parseFloat(stock.dayChangePercent || "0");
				if (changePercent > 0) advances++;
				else if (changePercent < 0) declines++;

				const price = Number.parseFloat(stock.currentPrice || "0");
				const high52 = Number.parseFloat(stock.weekHigh52 || "0");
				const low52 = Number.parseFloat(stock.weekLow52 || "0");

				if (price > 0 && high52 > 0 && low52 > 0) {
					validCount++;
					const midpoint = (high52 + low52) / 2;
					const upperQuartile = low52 + (high52 - low52) * 0.75;
					if (price > midpoint) above50DMA++;
					if (price > upperQuartile) above200DMA++;
				}
			}

			const ratio =
				declines > 0 ? advances / declines : advances > 0 ? 2.0 : 1.0;
			const pctAbove50DMA =
				validCount > 0 ? (above50DMA / validCount) * 100 : 50;
			const pctAbove200DMA =
				validCount > 0 ? (above200DMA / validCount) * 100 : 50;

			return { advances, declines, ratio, pctAbove50DMA, pctAbove200DMA, liveIndiaVix: null, source: "DB_LISTED_STOCKS" };
		} catch (error) {
			logger.error(
				"[RegimeDetection] Error estimating market breadth:",
				error instanceof Error ? error : new Error(String(error)),
			);
			return {
				advances: 50,
				declines: 50,
				ratio: 1.0,
				pctAbove50DMA: 50,
				pctAbove200DMA: 50,
				liveIndiaVix: null,
				source: "NEUTRAL_FALLBACK",
			};
		}
	}

	/**
	 * Estimates annualized India VIX proxy from daily returns using unbiased sample variance (Bessel's correction).
	 */
	estimateVIX(returns: number[]): number {
		if (returns.length < 20) return 15;
		const recentReturns = returns.slice(-20);
		const mean = recentReturns.reduce((sum, r) => sum + r, 0) / recentReturns.length;
		const sampleVariance =
			recentReturns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (recentReturns.length - 1);
		const dailyVol = Math.sqrt(sampleVariance);
		const annualizedVol = dailyVol * Math.sqrt(252);
		const vixProxy = annualizedVol * 100;
		return Math.max(8, Math.min(60, vixProxy));
	}

	private generateDefaultRegime(): RegimeDetectionResult {
		return {
			regimeLabel: "sideways",
			confidence: 30,
			signals: [
				{
					name: "Default",
					value: 0,
					weight: 1.0,
					regime: "sideways",
					description:
						"Insufficient data for regime detection - defaulting to sideways",
				},
			],
			scores: { bull: 0, bear: 0, sideways: 1.0, high_vol: 0 },
			marketData: {
				niftyClose: 0,
				niftyChange: 0,
				indiaVix: 15,
				advanceDeclineRatio: 1.0,
				pctAbove50DMA: 50,
				pctAbove200DMA: 50,
				volatility20d: 0,
				volatility60d: 0,
				trendStrength: 0,
				momentum: {},
			},
			macroMicroCoherence: {
				divergenceType: "COHERENT_CONFIRMATION",
				shortSqueezeRisk: false,
				breadthVsIndexDelta: 0,
			},
			dataProvenance: {
				overall: "SYNTHETIC_FALLBACK",
				priceSource: "synthetic_deterministic_fallback",
				vixSource: "REALIZED_VOL_PROXY",
				breadthSource: "NEUTRAL_FALLBACK",
				macroFeedsLoaded: 0,
				totalMacroFeeds: 3,
			},
			engine_version: AI_REGIME_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
			isSynthetic: true,
		};
	}
}

export const aiRegimeDetectionEngine = new AIRegimeDetectionEngine();
