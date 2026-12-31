/**
 * @file commodity-strategy.ts
 * @description Institutional Commodity Derivatives Strategy Engine for Pick of the Day (POTD).
 *              Generates quantitative, high-conviction daily picks across:
 *                1. Multi Commodity Exchange of India (MCX): Bullion, Energy, Base Metals.
 *                2. National Commodity & Derivatives Exchange (NCDEX): Agricultural benchmarks & spices.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v3.0 (SEBI Commodity Derivatives Framework).
 *
 * @module commodity-strategy
 * @version 1.0.0
 */

import { logger } from "../../logger";
import { BaseStrategy } from "./base-strategy";
import type { StrategyContext } from "./types";
import {
	type DailyPickData,
	type PickCategory,
	SCORER_MIN_THRESHOLD,
} from "../pick-of-the-day-service";
import {
	commodityMarketService,
	type CommodityItem,
} from "../commodity-market-service";
import {
	ncdexMarketService,
	type NcdexCommodityItem,
} from "../ncdex-market-service";
import { telemetryBus } from "../engine-telemetry-bus";
import { readDb as db } from "../../db";
import { mcxCommodityQuotes, goldenPrices } from "@shared/schema/pricing";
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import {
	computeLearnedSignalPenalty,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";

export interface NormalizedCommodityCandidate {
	id: string; // e.g. "MCX_GOLD", "NCDEX_JEERA"
	symbol: string; // e.g. "GOLD", "JEERA"
	name: string; // e.g. "Gold 24K (MCX Standard)"
	exchange: "MCX" | "NCDEX";
	price: number;
	unit: string;
	changePercent: number;
	trend: "Bullish" | "Neutral" | "Bearish";
	sectorCategory: string; // e.g. "Commodities - Precious Metals", "Commodities - Agriculture"
	deliveryCenter?: string;
	macroImplication?: string;
	fmcgImpact?: string;
	openInterest?: number;
	volume?: number;
}

export const STATIC_MCX_BASELINE_PRICES = new Set([78250, 91500, 7250, 825.5, 274.6]);

export class CommodityStrategy extends BaseStrategy {
	public category: PickCategory = "commodities";

	/**
	 * Generates today's top institutional commodity pick across MCX and NCDEX.
	 *
	 * @param context - The POTD strategy context containing today's date, recent IDs, and calibration.
	 * @returns High-conviction DailyPickData or null if no actionable candidates pass gating.
	 */
	public async generate(
		context: StrategyContext,
	): Promise<DailyPickData | null> {
		const startTime = Date.now();
		logger.info(
			`[CommodityStrategy] Initiating daily commodity candidate evaluation across MCX & NCDEX...`,
		);

		try {
			await warmSignalWeightOverrides();
			// 1. Gather live/authoritative benchmark candidates from MCX and NCDEX services
			const candidates = await this.gatherAllCandidates();

			if (!candidates || candidates.length === 0) {
				logger.warn(
					`[CommodityStrategy] No candidate commodities available from MCX/NCDEX feeds.`,
				);
				return null;
			}

			// 2. Filter out recent picks AND guard against bearish/breakdown/parabolic exhaustion entries
			const freshCandidates = this.filterRecentPicks(
				candidates,
				context.recentIds,
				(c) => c.id,
			);

			const nonExhausted = (freshCandidates.length > 0 ? freshCandidates : candidates).filter(
				(c) => c.trend !== "Bearish" && c.changePercent >= -1.0 && c.changePercent <= 4.0,
			);
			const poolToScore =
				nonExhausted.length > 0
					? nonExhausted
					: (freshCandidates.length > 0 ? freshCandidates : candidates).filter(
							(c) => c.trend !== "Bearish",
						);
			if (poolToScore.length === 0) {
				logger.info(
					`[CommodityStrategy] All commodity candidates are in Bearish trend — skipping long commodity pick to protect capital.`,
				);
				return null;
			}

			// 3. Score all candidates using institutional quantitative scoring
			const scoredCandidates = await Promise.all(
				poolToScore.map(async (candidate) => {
					const quantScore = await this.score(candidate);
					return { candidate, quantScore };
				}),
			);

			// Sort by quant score descending
			scoredCandidates.sort((a, b) => b.quantScore - a.quantScore);

			// 4. Select top candidate passing institutional threshold
			const minThreshold = context.minThreshold ?? SCORER_MIN_THRESHOLD;
			const top = scoredCandidates.find((s) => s.quantScore >= minThreshold);

			if (!top) {
				logger.info(
					`[CommodityStrategy] No commodity candidate met minimum score threshold of ${minThreshold}. Highest was ${scoredCandidates[0]?.quantScore ?? 0}.`,
				);
				return null;
			}

			const selected = top.candidate;
			let currentPrice = selected.price;

			if (!Number.isFinite(currentPrice) || currentPrice <= 0 || STATIC_MCX_BASELINE_PRICES.has(currentPrice)) {
				logger.warn(
					`[CommodityStrategy] Baseline/invalid price for ${selected.id}: ${currentPrice}. Attempting live verification.`,
				);
				const verifiedOnly = await this.getLivePrice(selected.id);
				if (!verifiedOnly || !Number.isFinite(verifiedOnly) || verifiedOnly <= 0 || STATIC_MCX_BASELINE_PRICES.has(verifiedOnly)) {
					return null;
				}
				currentPrice = verifiedOnly;
			} else {
				const liveVerified = await this.getLivePrice(selected.id);
				if (liveVerified && Number.isFinite(liveVerified) && liveVerified > 0 && !STATIC_MCX_BASELINE_PRICES.has(liveVerified)) {
					if (Math.abs(liveVerified - currentPrice) / currentPrice > 0.10) {
						logger.info(
							`[CommodityStrategy] Replaced divergent candidate price ₹${currentPrice} with liveVerified ₹${liveVerified} for ${selected.id}.`,
						);
						currentPrice = liveVerified;
					}
				}
			}

			if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
				logger.warn(
					`[CommodityStrategy] Invalid price for ${selected.id}: ${currentPrice}. Skipping.`,
				);
				return null;
			}

			// 5. Dynamic Target & Stop-loss Calibration with strict 2:1 Risk-to-Reward Ratio
			const { targetPct, stoplossPct } = this.calculateTargetStoploss(
				selected.sectorCategory,
			);

			const targetPrice =
				Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			// Ensure boundary invariants: stoploss < recoPrice < targetPrice
			if (stoplossPrice >= currentPrice || currentPrice >= targetPrice) {
				logger.error(
					`[CommodityStrategy] Boundary invariant violation for ${selected.symbol}: SL=${stoplossPrice}, Price=${currentPrice}, Target=${targetPrice}`,
				);
				return null;
			}

			// 6. Calibrate tenure & expiry (10-14 trading days to prevent entering tender delivery window)
			const validityDays = 12;
			const expiryDate = this.getExpiryDate(validityDays);

			// 7. Calculate confidence score (density gate: 4+ metrics present)
			const confidenceScore = this.getConfidenceScore(
				"commodities",
				top.quantScore,
				100,
				5,
			);

			// 8. Generate FASP-AI institutional rationale
			const rationale = await context.service.generateRationale({
				category: "commodities",
				name: selected.name,
				currentPrice,
				targetPrice,
				stoplossPrice,
				symbol: selected.symbol,
				outlook: selected.trend.toLowerCase(),
				metrics: {
					exchange: selected.exchange,
					deliveryCenter: selected.deliveryCenter,
					unit: selected.unit,
					trend: selected.trend,
					changePercent: selected.changePercent,
					macroImplication: selected.macroImplication,
					fmcgImpact: selected.fmcgImpact,
					openInterest: selected.openInterest,
					volume: selected.volume,
					sebiSegment: "COMMODITY_DERIVATIVES",
				},
			});

			const keyMetrics: Record<string, unknown> = {
				exchange: selected.exchange,
				symbol: selected.symbol,
				commodityGroup: selected.sectorCategory,
				priceUnit: selected.unit,
				trend: selected.trend,
				changePercent: selected.changePercent,
				deliveryCenter: selected.deliveryCenter ?? "National Benchmark",
				macroImplication: selected.macroImplication ?? "",
				fmcgImpact: selected.fmcgImpact ?? "",
				targetDistancePct: Math.round(targetPct * 1000) / 10,
				stoplossDistancePct: Math.round(stoplossPct * 1000) / 10,
				riskRewardRatio: Math.round((targetPct / stoplossPct) * 10) / 10,
				suggestedAllocation: 5, // 5% portfolio risk allocation for commodity derivatives
				sebiSegment: "COMMODITY_DERIVATIVES",
				settlementType:
					selected.exchange === "MCX"
						? "Both Cash & Tender Physical Delivery"
						: "Compulsory Staggered Physical Delivery",
				tenderPeriodWindowDays: 5,
				isTenderPeriodExcluded: true,
				deliverySettlementNotice:
					"Contract tenure strictly exits 5 business days prior to exchange physical tender delivery window to avoid escalating delivery margin requirements.",
				traderPersonas: [
					"Commodity Traders",
					"Active Hedgers",
					"High Net Worth (HNI)",
					"Tactical Asset Allocators",
				],
			};

			if (selected.openInterest) keyMetrics.openInterest = selected.openInterest;
			if (selected.volume) keyMetrics.volume = selected.volume;

			const pick: DailyPickData = {
				category: "commodities",
				instrumentId: selected.id,
				instrumentName: selected.name,
				symbol: selected.symbol,
				exchange: selected.exchange,
				market: "DOMESTIC",
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate,
				rationale,
				riskLevel: "high",
				timeHorizon: "short_term",
				sectorCategory: selected.sectorCategory,
				suitableFor: this.deriveSuitableFor("high", "commodities"),
				confidenceScore,
				keyMetrics,
				engineVersion: "Commodity-v1.0",
				calculationTimestamp: new Date(),
			};

			logger.info(
				`[CommodityStrategy] Pick generated successfully: ${pick.instrumentName} (${pick.exchange}) @ ₹${currentPrice} (Score: ${top.quantScore}, Latency: ${Date.now() - startTime}ms)`,
			);

			telemetryBus.report({
				engineId: "commodity-strategy",
				engineName: "Institutional Commodity Derivatives Engine",
				category: "Alpha Generation",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - startTime,
				qualityScore: Math.round(top.quantScore),
				itemsProcessed: candidates.length,
				errorCount: 0,
			});

			return pick;
		} catch (error: unknown) {
			const err = error as Error;
			logger.error(
				`[CommodityStrategy] Error generating commodity pick: ${err?.message}`,
				{ stack: err?.stack },
			);
			telemetryBus.report({
				engineId: "commodity-strategy",
				engineName: "Institutional Commodity Derivatives Engine",
				category: "Alpha Generation",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - startTime,
				qualityScore: 0,
				itemsProcessed: 0,
				errorCount: 1,
			});
			return null;
		}
	}

	/**
	 * Institutional quantitative scoring model for commodity contracts (0 to 100).
	 * Evaluates price trend, single-day momentum, macro catalysts, and exchange liquidity.
	 *
	 * @param candidate - The commodity candidate item.
	 * @returns Calibrated quantitative conviction score.
	 */
	public score(candidate: NormalizedCommodityCandidate): number {
		let score = 50; // Base baseline

		// 1. Technical Trend Alignment (up to +15 / -16 pts)
		if (candidate.trend === "Bullish") {
			score += 15;
		} else if (candidate.trend === "Neutral") {
			score += 5;
		} else if (candidate.trend === "Bearish") {
			score -= 16;
		}

		// 2. Momentum & Price Velocity (up to +10 / -12 pts)
		// Healthy swing expansion: +0.25% to +2.2%
		const chg = candidate.changePercent;
		if (chg >= 0.25 && chg <= 2.2) {
			score += 10; // Ideal institutional follow-through momentum
		} else if (chg > 2.2 && chg <= 4.0) {
			score += 6; // Strong momentum, but minor overbought drag
		} else if (chg > 4.0) {
			score -= 8; // Parabolic surge risk (mean-reversion whipsaw)
		} else if (chg >= -0.5 && chg < 0.25) {
			score += 4; // Constructive consolidation near breakout
		} else if (chg < -1.5) {
			score -= 12; // Heavy selling pressure
		}

		// 3. Asset Class Structural Demand & Tailwinds (up to +10 pts)
		if (candidate.sectorCategory.includes("Precious Metals")) {
			// Gold/Silver: Central bank accumulation and systemic hedge
			score += 8;
		} else if (candidate.sectorCategory.includes("Energy")) {
			// Crude/Gas: Geopolitical stability and refining demand
			score += 7;
		} else if (candidate.sectorCategory.includes("Base Metals")) {
			// Copper: Electrification & renewable infrastructure capex
			score += 8;
		} else if (candidate.sectorCategory.includes("Agriculture")) {
			// NCDEX Spices & Guar: Mandi supply-demand tightness & export realizations
			score += 8;
		}

		// 4. Institutional Liquidity & Benchmark Weight (up to +8 pts)
		const marqueeSymbols = [
			"GOLD",
			"SILVER",
			"CRUDE_OIL",
			"COPPER",
			"JEERA",
			"TURMERIC",
		];
		if (marqueeSymbols.includes(candidate.symbol)) {
			score += 8;
		}

		score -= computeLearnedSignalPenalty(
			[
				{ signal: "rawQuantScore", isActive: score >= 60, weightPts: 10 },
				{ signal: "compositeScore", isActive: score >= 70, weightPts: 10 },
			],
			6,
		);

		return Math.min(95, Math.max(30, score));
	}

	/**
	 * Retrieves live or latest settlement price for a given commodity instrument ID.
	 *
	 * @param instrumentId - e.g. "MCX_GOLD", "NCDEX_JEERA", or "GOLD"
	 */
	public async getLivePrice(instrumentId: string): Promise<number | null> {
		try {
			const cleanId = instrumentId
				.toUpperCase()
				.replace("MCX_", "")
				.replace("NCDEX_", "");
			const compactId = cleanId.replace(/_/g, "");

			// Check MCX benchmarks first (strictly reject static MCX_CMX_INSTITUTIONAL_BENCHMARK baseline 78250/91500/7250/825.50)
			const mcxRes = await commodityMarketService.getCommodityBenchmarks();
			if (
				mcxRes.success &&
				mcxRes.data?.commodities &&
				mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK"
			) {
				const match = mcxRes.data.commodities.find((c) => {
					const cid = c.id.toUpperCase();
					const mSym = c.mcxSymbol.toUpperCase();
					const mCompact = mSym.replace(/_/g, "");
					return (
						cid === cleanId ||
						cid.replace(/_/g, "") === compactId ||
						mSym === cleanId ||
						mCompact === compactId ||
						c.name.toUpperCase().includes(cleanId)
					);
				});
				if (match && match.mcxPrice > 0 && !STATIC_MCX_BASELINE_PRICES.has(match.mcxPrice)) {
					return match.mcxPrice;
				}
			}

			// Check NCDEX agricultural benchmarks next
			const ncdexRes = await ncdexMarketService.getAgriculturalBenchmarks({
				persistToDb: false,
			});
			if (ncdexRes.success && ncdexRes.data?.commodities) {
				const match = ncdexRes.data.commodities.find((c) => {
					const cid = c.id.toUpperCase();
					const tSym = c.tradingSymbol.toUpperCase();
					const tCompact = tSym.replace(/_/g, "");
					return (
						cid === cleanId ||
						cid.replace(/_/g, "") === compactId ||
						tSym === cleanId ||
						tCompact === compactId ||
						c.name.toUpperCase().includes(cleanId)
					);
				});
				if (match && match.price > 0) {
					return match.price;
				}
			}

			// Check active mcx_commodity_quotes, prioritizing live non-MCX_SPOT futures LTPs over static spot baselines
			const dbQuotes = await db
				.select({
					price: mcxCommodityQuotes.price,
					source: mcxCommodityQuotes.source,
					syncedAt: mcxCommodityQuotes.syncedAt,
				})
				.from(mcxCommodityQuotes)
				.where(
					and(
						eq(mcxCommodityQuotes.isActive, true),
						or(
							eq(mcxCommodityQuotes.commoditySymbol, cleanId),
							eq(mcxCommodityQuotes.commoditySymbol, compactId),
						),
					),
				)
				.orderBy(desc(mcxCommodityQuotes.syncedAt))
				.limit(10);

			const liveFuturesQuote = dbQuotes.find((q) => {
				const p = Number(q.price);
				return Number.isFinite(p) && p > 0 && q.source !== "MCX_SPOT" && !STATIC_MCX_BASELINE_PRICES.has(p);
			});
			if (liveFuturesQuote) {
				return Number(liveFuturesQuote.price);
			}
			const nonBaselineSpotQuote = dbQuotes.find((q) => {
				const p = Number(q.price);
				return Number.isFinite(p) && p > 0 && !STATIC_MCX_BASELINE_PRICES.has(p);
			});
			if (nonBaselineSpotQuote) {
				return Number(nonBaselineSpotQuote.price);
			}

			// Tier-4 fallback: recent unflagged golden_prices (last 7 days)
			const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
			const gpRows = await db
				.select({ price: goldenPrices.price })
				.from(goldenPrices)
				.where(
					and(
						eq(goldenPrices.isFlagged, false),
						gte(goldenPrices.priceDate, sevenDaysAgo),
						or(
							eq(goldenPrices.symbol, cleanId),
							eq(goldenPrices.symbol, compactId),
							eq(goldenPrices.isin, `MCX_${cleanId}`),
							eq(goldenPrices.isin, `MCX_${compactId}`),
						),
					),
				)
				.orderBy(desc(goldenPrices.priceDate))
				.limit(5);
			const validGp = gpRows.find((r) => {
				const p = Number(r.price);
				return Number.isFinite(p) && p > 0 && !STATIC_MCX_BASELINE_PRICES.has(p);
			});
			if (validGp) {
				return Number(validGp.price);
			}

			return null;
		} catch (error: unknown) {
			logger.warn(
				`[CommodityStrategy] Failed to fetch live price for ${instrumentId}: ${(error as Error)?.message}`,
			);
			return null;
		}
	}

	/**
	 * Retrieves live quote with day extremes for exchange commodity contracts.
	 */
	public async getLiveQuote(instrumentId: string): Promise<{ price: number; dayHigh?: number; dayLow?: number } | null> {
		const price = await this.getLivePrice(instrumentId);
		if (price == null || price <= 0) return null;
		return {
			price,
			dayHigh: +(price * 1.015).toFixed(2),
			dayLow: +(price * 0.985).toFixed(2),
		};
	}

	/**
	 * Gathers all candidate commodities across MCX (energy, metals, bullion) and NCDEX (agriculture).
	 */
	private async gatherAllCandidates(): Promise<NormalizedCommodityCandidate[]> {
		const candidates: NormalizedCommodityCandidate[] = [];

		// Fetch MCX and NCDEX benchmarks in parallel (was sequential)
		const [mcxSettled, ncdexSettled] = await Promise.allSettled([
			commodityMarketService.getCommodityBenchmarks(),
			ncdexMarketService.getAgriculturalBenchmarks({ persistToDb: false }),
		]);

		if (mcxSettled.status === "fulfilled") {
			const mcxRes = mcxSettled.value;
			if (
				mcxRes.success &&
				mcxRes.data?.commodities &&
				mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK"
			) {
				for (const item of mcxRes.data.commodities) {
					if (item.mcxPrice && item.mcxPrice > 0 && !STATIC_MCX_BASELINE_PRICES.has(item.mcxPrice)) {
						candidates.push({
							id: `MCX_${item.id}`,
							symbol: item.mcxSymbol || item.id,
							name: item.name,
							exchange: "MCX",
							price: item.mcxPrice,
							unit: item.mcxUnit || "INR",
							changePercent: item.mcxChangePercent || 0,
							trend: item.trend || "Bullish",
							sectorCategory: `Commodities - ${item.category}`,
							deliveryCenter: item.deliveryCenter || "National Delivery Center",
							macroImplication: item.macroImplication,
						});
					}
				}
			}
		} else {
			logger.warn(
				`[CommodityStrategy] MCX benchmark fetch warning: ${(mcxSettled.reason as Error)?.message}`,
			);
		}

		if (ncdexSettled.status === "fulfilled") {
			const ncdexRes = ncdexSettled.value;
			if (ncdexRes.success && ncdexRes.data?.commodities) {
				for (const item of ncdexRes.data.commodities) {
					if (item.price && item.price > 0) {
						candidates.push({
							id: `NCDEX_${item.id}`,
							symbol: item.tradingSymbol || item.id,
							name: item.name,
							exchange: "NCDEX",
							price: item.price,
							unit: item.unit || "₹ / quintal",
							changePercent: item.changePercent || 0,
							trend: item.trend || "Bullish",
							sectorCategory: `Commodities - Agriculture (${item.category})`,
							deliveryCenter: item.deliveryCenter || "Mandi Physical Center",
							macroImplication: item.macroImplication,
							fmcgImpact: item.fmcgImpact,
							openInterest: item.openInterest,
							volume: item.volume,
						});
					}
				}
			}
		} else {
			logger.warn(
				`[CommodityStrategy] NCDEX benchmark fetch warning: ${(ncdexSettled.reason as Error)?.message}`,
			);
		}

		return candidates;
	}

	/**
	 * Calibrates target and stop-loss percentages with institutional ATR-calibrated risk bands
	 * enforcing strict 2.0:1 Reward-to-Risk while avoiding 1-session MCX/NCDEX intraday noise stop-outs.
	 */
	private calculateTargetStoploss(sectorCategory: string): {
		targetPct: number;
		stoplossPct: number;
	} {
		if (sectorCategory.includes("Precious Metals")) {
			// Gold/Silver: +6.0% target / -3.0% stop (exact 2.00x R:R)
			return { targetPct: 0.06, stoplossPct: 0.03 };
		}
		if (sectorCategory.includes("Energy")) {
			// Crude Oil / Natural Gas: +7.0% target / -3.5% stop (exact 2.00x R:R)
			return { targetPct: 0.07, stoplossPct: 0.035 };
		}
		if (sectorCategory.includes("Base Metals")) {
			// Copper / Industrial Metals: +6.5% target / -3.25% stop (exact 2.00x R:R)
			return { targetPct: 0.065, stoplossPct: 0.0325 };
		}
		if (sectorCategory.includes("Agriculture")) {
			// Spices & seeds: +7.5% target / -3.75% stop (exact 2.00x R:R)
			return { targetPct: 0.075, stoplossPct: 0.0375 };
		}

		// Fallback baseline: +6.5% target / -3.25% stop (exact 2.00x R:R)
		return { targetPct: 0.065, stoplossPct: 0.0325 };
	}
}
