import { Express, Request, Response } from "express";
import {
	aiStockRecommendationService,
	StockRecommendationFilters,
} from "../services/ai-stock-recommendation-service";
import { z } from "zod";
import { db } from "../db";
import { storeCategories, dailyPicks } from "@shared/schema";
import { eq, or } from "drizzle-orm";
import { logger } from "../logger";
import { FaspAIv2Service } from "../services/fasp-ai-v2-service";
import { marketHolidayService } from "../services/market-holiday-service";
import {
	faspAiGuardrailService,
	FaspAiGuardrailService,
} from "../services/fasp-ai-guardrail-service";

// Helper to check if Stocks category is enabled for recommendations
async function isStocksCategoryEnabled(): Promise<boolean> {
	try {
		const categories = await db
			.select()
			.from(storeCategories)
			.where(
				or(
					eq(storeCategories.slug, "stocks"),
					eq(storeCategories.name, "Stocks"),
				),
			)
			.limit(1);

		if (categories.length === 0) return true;
		return categories[0].isEnabled !== false;
	} catch (e) {
		logger.warn("[AI Stock] Error checking category status:", { error: e });
		return true;
	}
}

/**
 * Persists buy/strong_buy AI stock recommendations into daily_picks
 * so they appear in the Live Recommendations tracker.
 * Idempotent — uses onConflictDoNothing().
 */
async function persistRecommendationsAsLivePicks(
	recommendations: any[],
	riskLevel: string,
	timeHorizon: string,
): Promise<number> {
	const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
	const todayIST = new Date(Date.now() + IST_OFFSET_MS)
		.toISOString()
		.split("T")[0];

	// Guard Rail 1: Suppress persisting intraday calls on market holidays and weekends
	if (timeHorizon === "intraday" && !marketHolidayService.isTradingDay(todayIST, "NSE")) {
		logger.warn(
			`[AI Stock Persist] Suppressing persistence of intraday calls for ${todayIST} — market is closed.`,
		);
		return 0;
	}

	// Guard Rail 2: Suppress persisting intraday calls after 12:30 PM IST cutoff
	const nowIST = new Date(Date.now() + IST_OFFSET_MS);
	const currentHourIST = nowIST.getUTCHours();
	const currentMinIST = nowIST.getUTCMinutes();
	const isPastCutoff = currentHourIST > 12 || (currentHourIST === 12 && currentMinIST > 30);
	if (timeHorizon === "intraday" && isPastCutoff) {
		logger.warn(
			`[AI Stock Persist] Suppressing persistence of intraday calls for ${todayIST} — past 12:30 PM IST cutoff.`,
		);
		return 0;
	}

	// Only save buy/strong_buy signals (not hold/sell)
	let toBePersisted = recommendations.filter(
		(r) => r.signal === "buy" || r.signal === "strong_buy",
	);

	// Guard Rail 3: Exposure Cap — max 2 intraday recommendations persisted per day
	if (timeHorizon === "intraday" && toBePersisted.length > 2) {
		toBePersisted = toBePersisted.slice(0, 2);
	}

	let saved = 0;
	for (const r of toBePersisted) {
		try {
			// Expiry: intraday → 0 days (same-day), ultra_short_term → 7 days, short_term → 30 days, long_term → 365 days, default → 90 days
			const horizonDays =
				timeHorizon === "intraday"
					? 0
					: timeHorizon === "ultra_short_term"
						? 7
						: timeHorizon === "short_term"
							? 30
							: timeHorizon === "long_term"
								? 365
								: 90;
			const expiryDate = new Date(Date.now() + IST_OFFSET_MS + horizonDays * 86400000)
				.toISOString()
				.split("T")[0];

			const riskMap: Record<string, string> = {
				conservative: "low",
				moderate: "medium",
				aggressive: "high",
				very_aggressive: "very_high",
			};

			await db
				.insert(dailyPicks)
				.values({
					category: "listed_stocks",
					instrumentId: r.id || null,
					instrumentName: r.companyName,
					symbol: r.symbol || null,
					exchange: r.exchange || "NSE",
					recoDate: todayIST,
					recoPrice: (r.entryPrice ?? r.currentPrice).toFixed(4),
					targetPrice: r.targetPrice.toFixed(4),
					stoplossPrice: r.stopLoss.toFixed(4),
					currentPrice: r.currentPrice.toFixed(4),
					status: "live",
					expiryDate,
					rationale: r.rationale || `${r.companyName} – AI ${r.signal} signal`,
					riskLevel: riskMap[riskLevel] || "medium",
					suitableFor: ["Balanced", "Growth"],
					timeHorizon: timeHorizon || "medium_term",
					confidenceScore: Math.min(100, Math.max(0, Math.round(r.confidence ?? 70))),
					sectorCategory: r.sector || null,
					generatedBy: "ai",
					keyMetrics: {
						signal: r.signal,
						fintekproRating: r.fintekproRating,
						riskScore: r.riskScore,
						expectedReturn: r.expectedReturn,
						marketCap: r.marketCap,
						peRatio: r.fundamentals?.peRatio,
						roe: r.fundamentals?.roe,
						rsi: r.technicals?.rsi,
						keyFactors: r.keyFactors,
					},
					updatedAt: new Date(),
				})
				.onConflictDoNothing();
			saved++;
		} catch (err) {
			logger.warn(
				`[AI Stock Persist] Could not save pick for ${r.symbol}: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}

	if (saved > 0) {
		logger.info(
			`[AI Stock Persist] Saved ${saved}/${toBePersisted.length} buy signals to daily_picks for ${todayIST}`,
		);
	}
	return saved;
}

const filtersSchema = z.object({
	sectors: z.array(z.string()).optional(),
	marketCap: z.array(z.string()).optional(),
	riskLevel: z
		.enum(["conservative", "moderate", "aggressive", "very_aggressive"])
		.optional(),
	timeHorizon: z
		.enum([
			"intraday",
			"ultra_short_term",
			"ultra_short",
			"short_term",
			"medium_term",
			"long_term",
		])
		.optional(),
	investmentAmount: z.number().positive().optional(),
	signalTypes: z.array(z.enum(["buy", "sell", "hold"])).optional(),
	minFintekproRating: z.number().min(1).max(5).optional(),
	maxResults: z.number().min(1).max(20).optional(),
	includeAIAnalysis: z.boolean().optional(),
});

export function registerAIStockRecommendationRoutes(app: Express): void {
	app.post(
		"/api/ai-stock-recommendations/generate",
		async (req: Request, res: Response) => {
			try {
				// Check if Stocks category is enabled
				const categoryEnabled = await isStocksCategoryEnabled();
				if (!categoryEnabled) {
					return res.json({
						success: true,
						count: 0,
						recommendations: [],
						categoryStatus: "disabled",
						message: "Stocks category is currently not available",
						generatedAt: new Date().toISOString(),
					});
				}

				const filters = filtersSchema.parse(req.body);
				const sanitizedInput = faspAiGuardrailService.sanitizeInbound({
					sectors: filters.sectors,
					marketCap: filters.marketCap,
					riskLevel: filters.riskLevel,
					timeHorizon: filters.timeHorizon,
				});
				const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
				const todayIST = new Date(Date.now() + IST_OFFSET_MS)
					.toISOString()
					.split("T")[0];
				const isTradingDay = marketHolidayService.isTradingDay(todayIST, "NSE");

				if (filters.timeHorizon === "intraday" && !isTradingDay) {
					return res.status(400).json({
						success: false,
						error_code: "MARKET_CLOSED_INTRADAY_PROHIBITED",
						message: `Intraday stock calls cannot be generated on a market holiday or weekend (${todayIST}). NSE/BSE markets are closed.`,
						isMarketClosed: true,
					});
				}

				const recommendations =
					await aiStockRecommendationService.getSmartRecommendations(filters);

				// ── Persist buy/strong_buy picks to daily_picks (Live Recommendations) ──
				// Fire-and-forget: don't block the response if persistence fails
				persistRecommendationsAsLivePicks(
					recommendations,
					filters.riskLevel || "moderate",
					filters.timeHorizon || "medium_term",
				).catch((err) =>
					logger.warn(
						`[AI Stock Persist] Background persist failed: ${err instanceof Error ? err.message : String(err)}`,
					),
				);

				const audit = faspAiGuardrailService.auditOutbound(
					`Generated ${recommendations.length} AI stock portfolio recommendations (${filters.riskLevel || "moderate"}, ${filters.timeHorizon || "medium_term"}).`,
					{
						userId: (req as any).user?.id || "advisor",
						riskProfile: filters.riskLevel || "moderate",
						investmentHorizon: filters.timeHorizon || "medium_term",
						inputContext: sanitizedInput.sanitized,
						factorsConsidered: ["Fundamentals", "Technicals", "UICS Consensus", "APRE §5.2 Weight Limits", "R:R >= 1.50x"],
						modelVersion: "FASP-AI-v3.0",
					},
				);

				res.json({
					success: true,
					count: recommendations.length,
					generatedAt: new Date().toISOString(),
					disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
					explainability: audit.explainability,
					meta: {
						timestamp: new Date().toISOString(),
						version: "FASP-AI-v3.0",
					},
					filters: {
						sectors: filters.sectors || "All",
						marketCap: filters.marketCap || "All",
						riskLevel: filters.riskLevel || "moderate",
						timeHorizon: filters.timeHorizon || "medium_term",
					},
					recommendations,
				});
			} catch (error: any) {
				logger.error("Error generating stock recommendations:", error);
				res.status(500).json({
					success: false,
					error: error.message || "Failed to generate recommendations",
					error_code: "AI_RECOMMENDATION_FAILED",
					retryable: true,
					meta: {
						timestamp: new Date().toISOString(),
						version: "FASP-AI-v3.0",
					},
				});
			}
		},
	);

	app.get(
		"/api/ai-stock-recommendations/quick",
		async (req: Request, res: Response) => {
			try {
				const isFresh =
					req.query.fresh === "true" || req.query.refresh === "true";
				if (isFresh) {
					aiStockRecommendationService.clearCache();
				}
				const recommendations =
					await aiStockRecommendationService.getSmartRecommendations({
						maxResults: 5,
						riskLevel: "moderate",
						timeHorizon: "medium_term",
						signalTypes: ["buy"],
						includeAIAnalysis: isFresh,
					});

				res.json({
					success: true,
					count: recommendations.length,
					disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
					meta: {
						timestamp: new Date().toISOString(),
						version: "FASP-AI-v3.0",
					},
					recommendations,
				});
			} catch (error: any) {
				logger.error("Error fetching quick recommendations:", error);
				res.status(500).json({
					success: false,
					error: error.message,
					error_code: "AI_RECOMMENDATION_FAILED",
					retryable: true,
					meta: {
						timestamp: new Date().toISOString(),
						version: "FASP-AI-v3.0",
					},
				});
			}
		},
	);

	app.get(
		"/api/ai-stock-recommendations/stock/:symbol",
		async (req: Request, res: Response) => {
			try {
				const { symbol } = req.params;
				const recommendation = await aiStockRecommendationService.getStockById(
					symbol.toUpperCase(),
				);

				if (!recommendation) {
					return res
						.status(404)
						.json({ success: false, error: "Stock not found" });
				}

				res.json({
					success: true,
					recommendation,
				});
			} catch (error: any) {
				logger.error("Error fetching stock recommendation:", { error });
				res.status(500).json({ success: false, error: error.message });
			}
		},
	);

	app.get(
		"/api/ai-stock-recommendations/sector/:sector",
		async (req: Request, res: Response) => {
			try {
				const { sector } = req.params;
				const recommendations =
					await aiStockRecommendationService.getSectorRecommendations(sector);

				res.json({
					success: true,
					sector,
					count: recommendations.length,
					recommendations,
				});
			} catch (error: any) {
				logger.error("Error fetching sector recommendations:", { error });
				res.status(500).json({ success: false, error: error.message });
			}
		},
	);

	app.get(
		"/api/ai-stock-recommendations/filters",
		async (_req: Request, res: Response) => {
			res.json({
				success: true,
				sectors: [
					"Banking",
					"IT",
					"FMCG",
					"Pharma",
					"Energy",
					"Automobile",
					"Infrastructure",
					"Telecom",
					"Metals",
					"Consumer",
					"Real Estate",
					"Chemicals",
					"Cement",
					"Power",
					"Oil & Gas",
				],
				marketCaps: ["Large Cap", "Mid Cap", "Small Cap"],
				riskLevels: [
					"conservative",
					"moderate",
					"aggressive",
					"very_aggressive",
				],
				timeHorizons: [
					"intraday",
					"ultra_short_term",
					"short_term",
					"medium_term",
					"long_term",
				],
				signalTypes: ["buy", "hold", "sell"],
			});
		},
	);

	app.post(
		"/api/ai-stock-recommendations/clear-cache",
		async (_req: Request, res: Response) => {
			try {
				aiStockRecommendationService.clearCache();
				res.json({ success: true, message: "Cache cleared successfully" });
			} catch (error: any) {
				res.status(500).json({ success: false, error: error.message });
			}
		},
	);

	logger.info("✅ AI Stock Recommendation routes registered");
}
