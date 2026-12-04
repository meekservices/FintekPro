import { logger } from "../logger";
// GCR-compliant: strict typing enforced — @ts-nocheck removed (Audit C-E2)
/**
 * Unified AI Recommendation Engine
 *
 * A centralized facade that orchestrates all AI-powered recommendation capabilities
 * across all product categories. Integrates with existing services for caching,
 * tracking, explainability, and compliance.
 *
 * Product Categories Supported:
 * - Stocks, Mutual Funds, AIF, PMS, Bonds, Commodities, REITs, Derivatives, Unlisted
 *
 * Features:
 * - Product-agnostic analysis with AI scoring and rationale generation
 * - Multi-model fallback (OpenAI primary, Gemini secondary)
 * - Response caching to minimize API costs
 * - Performance tracking for recommendation accuracy
 * - SEBI-compliant explainability and disclosures
 * - KYC-based regulatory guardrails
 * - A/B testing integration for strategy optimization
 */

import { aiService, AICapability, AIProvider } from "./ai-service";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { aiGovernanceEngine } from "./ai-governance";
import { aiResponseCacheService } from "./ai-response-cache-service";
import { aiRecommendationTrackingService } from "./ai-recommendation-tracking-service";
import { abTestingService } from "./ab-testing-service";
import { nanoid } from "nanoid";
import { getEnrichedStockSnapshot } from "./screener/enriched-stock-data";
import { callPython } from "../clients/python-client";
import { telemetryBus } from "./engine-telemetry-bus";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { db } from "../db";
import { mutualFundMetrics } from "@shared/schema";
import { eq, desc } from "drizzle-orm";

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export type ProductCategory =
	| "stocks"
	| "mutual_funds"
	| "aif"
	| "pms"
	| "bonds"
	| "commodities"
	| "reits"
	| "derivatives"
	| "unlisted"
	| "global_stocks"
	| "fixed_deposits"
	| "nps"
	| "sif"
	| "etfs";

export type RiskProfile =
	| "conservative"
	| "moderate"
	| "aggressive"
	| "very_aggressive";
/**
 * 5-level signal scale — aligned with ai-stock-recommendation-service.ts.
 * IMPORTANT: unified engine previously used 4-level (buy/hold/sell/avoid).
 * "strong_buy" is the highest conviction tier, used for core portfolio allocation.
 * "avoid" removed in favour of "strong_sell" for consistency across engines.
 */
export type RecommendationAction =
	| "strong_buy"
	| "buy"
	| "hold"
	| "sell"
	| "strong_sell";
export type ConfidenceLevel = "low" | "medium" | "high" | "very_high";

export interface ProductData {
	id: string;
	name: string;
	category: ProductCategory;
	ticker?: string;
	isin?: string;
	amc?: string;
	fundHouse?: string;
	sector?: string;
	industry?: string;

	// Performance metrics
	returns1M?: number;
	returns3M?: number;
	returns6M?: number;
	returns1Y?: number;
	returns3Y?: number;
	returns5Y?: number;

	// Risk metrics
	volatility?: number;
	sharpeRatio?: number;
	maxDrawdown?: number;
	beta?: number;
	standardDeviation?: number;

	// Valuation
	currentPrice?: number;
	nav?: number;
	aum?: number;
	peRatio?: number;
	pbRatio?: number;
	dividendYield?: number;

	// Additional metadata
	minInvestment?: number;
	expenseRatio?: number;
	exitLoad?: string;
	lockInPeriod?: string;
	kycRequirement?: "basic" | "enhanced" | "accredited";

	// Raw data for AI analysis
	rawData?: Record<string, any>;
}

export interface ClientProfile {
	id: string;
	riskProfile: RiskProfile;
	investmentHorizon: number; // years
	kycTier: "basic" | "enhanced" | "accredited";
	age?: number;
	income?: number;
	netWorth?: number;
	existingHoldings?: { category: ProductCategory; value: number }[];
	goals?: { name: string; targetAmount: number; targetYears: number }[];
	taxBracket?: number;
}

export interface ProductAnalysis {
	productId: string;
	productName: string;
	category: ProductCategory;

	// AI-generated scores
	overallScore: number; // 0-100
	riskScore: number; // 0-100 (higher = riskier)
	returnPotentialScore: number; // 0-100
	qualityScore: number; // 0-100
	valuationScore: number; // 0-100

	// Classification
	riskProfile: RiskProfile;
	suitabilityScore: number; // 0-100 for given client
	confidenceLevel: ConfidenceLevel;
	confidenceScore: number; // 0-100

	// Recommendation
	recommendation: RecommendationAction;
	targetPrice?: number;
	stopLoss?: number;
	expectedReturn: number;
	timeHorizon: "short" | "medium" | "long";

	// AI-generated content
	selectionRationale: string;
	investmentThesis: string;
	keyStrengths: string[];
	keyRisks: string[];

	// Compliance
	kycRequirement: "basic" | "enhanced" | "accredited";
	regulatoryWarnings: string[];
	disclosures: string[];

	// Metadata
	analyzedAt: string;
	modelUsed: AIProvider | "rule_based" | "python_sidecar";
	cacheHit: boolean;
}

export interface RankedProduct {
	product: ProductData;
	analysis: ProductAnalysis;
	rank: number;
	matchScore: number; // 0-100 match with client profile
}

export interface RecommendationResult {
	recommendations: RankedProduct[];
	summary: {
		totalAnalyzed: number;
		recommended: number;
		averageScore: number;
		diversificationScore: number;
	};
	clientSuitability: {
		riskAlignment: number;
		horizonAlignment: number;
		kycCompliant: boolean;
	};
	generatedAt: string;
	trackingId: string;
}

export interface SyncResult {
	category: ProductCategory;
	imported: number;
	skipped: number;
	errors: string[];
}

// ============================================================================
// PRODUCT CATEGORY CONFIGURATIONS
// ============================================================================

const CATEGORY_CONFIG: Record<
	ProductCategory,
	{
		displayName: string;
		defaultKyc: "basic" | "enhanced" | "accredited";
		typicalHorizon: "short" | "medium" | "long";
		riskMultiplier: number;
		cacheTtlMinutes: number;
	}
> = {
	stocks: {
		displayName: "Stocks",
		defaultKyc: "basic",
		typicalHorizon: "medium",
		riskMultiplier: 1.2,
		cacheTtlMinutes: 30,
	},
	mutual_funds: {
		displayName: "Mutual Funds",
		defaultKyc: "basic",
		typicalHorizon: "long",
		riskMultiplier: 0.8,
		cacheTtlMinutes: 120,
	},
	aif: {
		displayName: "Alternative Investment Funds",
		defaultKyc: "accredited",
		typicalHorizon: "long",
		riskMultiplier: 1.5,
		cacheTtlMinutes: 120,
	},
	pms: {
		displayName: "Portfolio Management Services",
		defaultKyc: "enhanced",
		typicalHorizon: "long",
		riskMultiplier: 1.3,
		cacheTtlMinutes: 120,
	},
	bonds: {
		displayName: "Bonds",
		defaultKyc: "basic",
		typicalHorizon: "medium",
		riskMultiplier: 0.5,
		cacheTtlMinutes: 240,
	},
	commodities: {
		displayName: "Commodities",
		defaultKyc: "enhanced",
		typicalHorizon: "short",
		riskMultiplier: 1.4,
		cacheTtlMinutes: 15,
	},
	reits: {
		displayName: "REITs/InvITs",
		defaultKyc: "basic",
		typicalHorizon: "long",
		riskMultiplier: 0.9,
		cacheTtlMinutes: 120,
	},
	derivatives: {
		displayName: "Derivatives",
		defaultKyc: "accredited",
		typicalHorizon: "short",
		riskMultiplier: 2.0,
		cacheTtlMinutes: 5,
	},
	unlisted: {
		displayName: "Unlisted Securities",
		defaultKyc: "accredited",
		typicalHorizon: "long",
		riskMultiplier: 1.8,
		cacheTtlMinutes: 240,
	},
	global_stocks: {
		displayName: "US Equities & ETFs (Alpaca)",
		defaultKyc: "enhanced",
		typicalHorizon: "long",
		riskMultiplier: 1.1,
		cacheTtlMinutes: 30,
	},
	fixed_deposits: {
		displayName: "Fixed Deposits (IRIS)",
		defaultKyc: "basic",
		typicalHorizon: "medium",
		riskMultiplier: 0.2,
		cacheTtlMinutes: 240,
	},
	nps: {
		displayName: "NPS Pension Funds (IRIS)",
		defaultKyc: "basic",
		typicalHorizon: "long",
		riskMultiplier: 0.6,
		cacheTtlMinutes: 240,
	},
	sif: {
		displayName: "Specified Investment Funds (SIF / New Asset Class)",
		defaultKyc: "enhanced",
		typicalHorizon: "long",
		riskMultiplier: 1.2,
		cacheTtlMinutes: 120,
	},
	etfs: {
		displayName: "Exchange Traded Funds (ETFs)",
		defaultKyc: "basic",
		typicalHorizon: "medium",
		riskMultiplier: 0.9,
		cacheTtlMinutes: 30,
	},
};

// ============================================================================
// UNIFIED AI RECOMMENDATION ENGINE
// ============================================================================

class UnifiedAIRecommendationEngine {
	private _regimeCache: {
		data: { regime: string; signal_score: number; confidence: number } | null;
		fetchedAt: number;
	} | null = null;

	constructor() {
		logger.info(
			"✅ Unified AI Recommendation Engine initialized via AIService",
		);
	}

	// ============================================================================
	// CORE ANALYSIS METHODS
	// ============================================================================

	/**
	 * Analyze a single product using AI
	 */
	async analyzeProduct(
		product: ProductData,
		clientProfile?: ClientProfile,
	): Promise<ProductAnalysis> {
		const cacheKey = this.generateCacheKey(
			"product_analysis",
			product,
			clientProfile,
		);

		// Check cache first
		const cached = aiResponseCacheService.get(
			cacheKey,
			`${product.category}_recommendation`,
		);
		if (cached) {
			return { ...(cached as ProductAnalysis), cacheHit: true };
		}

		let enrichedProduct = product;
		if (product.category === "stocks" && product.ticker && !product.rawData?.enrichedFMP) {
			try {
				const snapshot = await Promise.race([
					getEnrichedStockSnapshot(product.ticker),
					new Promise<null>((r) => setTimeout(() => r(null), 2000)),
				]);
				if (snapshot) {
					enrichedProduct = {
						...product,
						rawData: {
							...(product.rawData || {}),
							enrichedFMP: {
								fundamentals: snapshot.fundamentals
									? {
											PE: snapshot.fundamentals.peRatio,
											PB: snapshot.fundamentals.pbRatio,
											ROE: snapshot.fundamentals.roe,
											ROIC: snapshot.fundamentals.roic,
											debtToEquity: snapshot.fundamentals.debtToEquity,
											evToEbitda: snapshot.fundamentals.evToEbitda,
										}
									: null,
								growth: snapshot.growth
									? {
											revenueGrowth: snapshot.growth.revenueGrowth,
											epsGrowth: snapshot.growth.epsGrowth,
											fcfGrowth: snapshot.growth.freeCashFlowGrowth,
										}
									: null,
								dcf: snapshot.dcf
									? {
											intrinsicValue: snapshot.dcf.dcfValue,
											upsidePercent: snapshot.dcf.upsidePercent,
										}
									: null,
								companyRating: snapshot.companyRating
									? {
											rating: snapshot.companyRating.rating,
											recommendation:
												snapshot.companyRating.ratingRecommendation,
										}
									: null,
								analystTargets: snapshot.analystTargets
									? {
											avgPriceTarget: snapshot.analystTargets.avgPriceTarget,
											count: snapshot.analystTargets.count,
										}
									: null,
								technicals: snapshot.technicals
									? {
											RSI: snapshot.technicals.rsi,
											SMA50: snapshot.technicals.sma50,
											SMA200: snapshot.technicals.sma200,
										}
									: null,
							},
						},
					};
				}
			} catch (err: any) {
				logger.warn(
					`[UnifiedAI] Could not fetch enriched data for ${product.ticker}:`,
					err.message,
				);
			}
		}

		// Python sidecar is always primary — regime-enhanced deterministic scoring.
		// Gemini/OpenAI are reserved for text-generation tasks (advisory, chat, OCR).
		const analysis = await this.analyzeWithPython(
			enrichedProduct,
			clientProfile,
		);

		analysis.cacheHit = false;

		// Cache the result
		aiResponseCacheService.set(
			cacheKey,
			analysis,
			`${product.category}_recommendation`,
		);

		return analysis;
	}

	/**
	 * Analyze and rank multiple products
	 */
	async rankProducts(
		products: ProductData[],
		clientProfile: ClientProfile,
		criteria?: {
			prioritizeReturns?: boolean;
			prioritizeSafety?: boolean;
			diversify?: boolean;
			limit?: number;
		},
	): Promise<RankedProduct[]> {
		const analyses = await Promise.all(
			products.map((p) => this.analyzeProduct(p, clientProfile)),
		);

		// Calculate match scores and create ranked list
		const ranked: RankedProduct[] = products.map((product, index) => {
			const analysis = analyses[index];
			const matchScore = this.calculateMatchScore(
				analysis,
				clientProfile,
				criteria,
			);

			return {
				product,
				analysis,
				rank: 0,
				matchScore,
			};
		});

		// Sort by match score
		ranked.sort((a, b) => b.matchScore - a.matchScore);

		// Assign ranks
		ranked.forEach((item, index) => {
			item.rank = index + 1;
		});

		// Apply limit if specified
		const limit = criteria?.limit || ranked.length;
		return ranked.slice(0, limit);
	}

	/**
	 * Generate personalized recommendations for a client
	 */
	async generateRecommendation(
		clientProfile: ClientProfile,
		products: ProductData[],
		options?: {
			maxRecommendations?: number;
			categories?: ProductCategory[];
			excludeIds?: string[];
		},
	): Promise<RecommendationResult> {
		const t0 = Date.now();
		const trackingId = nanoid();
		const maxRecs = options?.maxRecommendations || 10;
		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();

		// Filter products by category if specified
		let filteredProducts = products;
		if (options?.categories?.length) {
			filteredProducts = products.filter((p) =>
				options.categories!.includes(p.category),
			);
		}
		if (options?.excludeIds?.length) {
			filteredProducts = filteredProducts.filter(
				(p) => !options.excludeIds!.includes(p.id),
			);
		}

		// Check KYC compliance
		const kycCompliantProducts = filteredProducts.filter((p) =>
			this.isKycCompliant(p, clientProfile),
		);

		// Rank products
		const ranked = await this.rankProducts(
			kycCompliantProducts,
			clientProfile,
			{
				limit: maxRecs,
				diversify: true,
			},
		);

		// Filter to only recommended products (include both strong_buy and buy!)
		// Cross-Engine Sync: Canonicalize equity symbols & enforce UICS quarantine before recommending
		const recommended: RankedProduct[] = [];
		for (const r of ranked) {
			if ((r.analysis.recommendation !== "strong_buy" && r.analysis.recommendation !== "buy") || r.analysis.suitabilityScore < 60) {
				continue;
			}
			if (r.product.category === "stocks" || r.product.category === "etfs" || r.product.category === "reits") {
				const rawSym = r.product.ticker || r.product.id;
				if (rawSym) {
					const canonical = resolveCanonicalEquityIdentity({
						symbol: rawSym,
						isin: r.product.isin,
						name: r.product.name,
					});
					const canonicalSym = canonical?.symbol || rawSym;
					const check = await unifiedInstrumentConsensusService.isBuyAllowed(canonicalSym).catch(() => ({ allowed: true, reason: "" }));
					if (!check.allowed) {
						logger.warn("[UnifiedAIRecommendationEngine] Equity excluded by UICS ASQB quarantine", {
							symbol: canonicalSym,
							reason: check.reason,
						});
						continue;
					}
				}
			}
			recommended.push(r);
		}

		// Calculate summary metrics
		const avgScore =
			recommended.length > 0
				? recommended.reduce((sum, r) => sum + r.analysis.overallScore, 0) /
					recommended.length
				: 0;

		const diversificationScore = this.calculateDiversification(recommended);

		const mappedRisk =
			clientProfile.riskProfile === "conservative"
				? "low"
				: clientProfile.riskProfile === "aggressive" || clientProfile.riskProfile === "very_aggressive"
					? "high"
					: "medium";

		const mappedHorizon =
			clientProfile.investmentHorizon <= 2
				? "short"
				: clientProfile.investmentHorizon >= 5
					? "long"
					: "medium";

		for (const item of recommended) {
			// FASP-AI mandatory low-confidence downgrade
			if (item.analysis && item.analysis.confidenceScore < 55) {
				if (item.analysis.recommendation === "strong_buy" || item.analysis.recommendation === "buy") {
					item.analysis.recommendation = "hold";
				}
				item.analysis.selectionRationale =
					`Low confidence (${item.analysis.confidenceScore}%): downgraded to HOLD pending human SEBI-registered RIA review. ` +
					(item.analysis.selectionRationale || "");
			}
			if (item.analysis?.selectionRationale) {
				const audit = faspAiGuardrailService.auditOutbound(item.analysis.selectionRationale, {
					userId: clientProfile.id || "SYSTEM",
					riskProfile: mappedRisk,
					factorsConsidered: ["Overall Score", "Risk Alignment", "Horizon Alignment"],
					confidenceScore: item.analysis.confidenceScore,
					modelVersion: "unified-ai-recommendation-v1.1",
				});
				item.analysis.selectionRationale = audit.scrubbedText;
			}
			if (item.analysis?.investmentThesis) {
				const thesisAudit = faspAiGuardrailService.auditOutbound(item.analysis.investmentThesis, {
					userId: clientProfile.id || "SYSTEM",
					riskProfile: mappedRisk,
					factorsConsidered: ["Investment Thesis"],
					confidenceScore: item.analysis.confidenceScore,
					modelVersion: "unified-ai-recommendation-v1.1",
				});
				item.analysis.investmentThesis = thesisAudit.scrubbedText;
			}
		}

		const normalizedConfidence =
			recommended.length > 0 ? Math.min(1, Math.max(0, avgScore / 100)) : 0;

		const govDecision = await aiGovernanceEngine.validateAndResolve({
			user_id: clientProfile.id || "SYSTEM",
			query: "unified_product_recommendation",
			ai_output: {
				recommendation:
					recommended.map((r) => r.analysis?.selectionRationale).filter(Boolean).join(" | ") ||
					"No product recommendations generated.",
				confidence_score: normalizedConfidence,
				factors_considered: ["Product Score", "Risk Alignment", "Horizon Alignment", "Diversification"],
				model_version: "unified-ai-recommendation-v1.1",
			},
			user_profile: {
				risk_profile: mappedRisk,
				investment_horizon: mappedHorizon,
				kyc_status:
					clientProfile.kycTier === "enhanced" || clientProfile.kycTier === "accredited" || clientProfile.kycTier === "basic"
						? "verified"
						: "pending",
				user_segment:
					clientProfile.kycTier === "accredited" || clientProfile.kycTier === "enhanced"
						? "hni"
						: "retail",
			},
		});

		logger.info("[UnifiedAIRecommendationEngine] Advisory generated", {
			event: "AI_ADVICE_GENERATED",
			user_id: clientProfile.id || "SYSTEM",
			input_context: { riskProfile: mappedRisk, horizon: mappedHorizon, candidateCount: products.length },
			output_summary: { recommendedCount: recommended.length, avgScore: Math.round(avgScore), decision: govDecision.decision },
			model_version: "unified-ai-recommendation-v1.1",
			latency_ms: Date.now() - t0,
			status: govDecision.decision === "BLOCK" ? "blocked" : "success",
			timestamp: new Date().toISOString(),
		});

		if (govDecision.decision === "BLOCK") {
			logger.warn("[UnifiedAIRecommendationEngine] Blocked by AAGE governance", {
				event: "UNIFIED_AI_REC_AAGE_BLOCKED",
				user_id: clientProfile.id || "SYSTEM",
				audit_id: govDecision.audit_id,
			});
			telemetryBus.report({
				engineId: "unified-ai-recommendation-engine",
				engineName: "Unified AI Recommendation Engine",
				category: "AI Orchestration",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: 60,
				itemsProcessed: 0,
				errorCount: 0,
				meta: { decision: "BLOCK", macroRegime: macroCtx.macroRegime },
			});
			return {
				recommendations: [],
				summary: {
					totalAnalyzed: filteredProducts.length,
					recommended: 0,
					averageScore: 0,
					diversificationScore: 0,
				},
				clientSuitability: {
					riskAlignment: 0,
					horizonAlignment: 0,
					kycCompliant: false,
				},
				generatedAt: new Date().toISOString(),
				trackingId,
			};
		}

		// Track the recommendation
		await this.trackRecommendation(trackingId, clientProfile, recommended);

		telemetryBus.report({
			engineId: "unified-ai-recommendation-engine",
			engineName: "Unified AI Recommendation Engine",
			category: "AI Orchestration",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: recommended.length > 0 ? Math.min(100, Math.round(avgScore)) : 80,
			itemsProcessed: recommended.length,
			errorCount: 0,
			meta: {
				decision: govDecision.decision,
				macroRegime: macroCtx.macroRegime,
				totalAnalyzed: filteredProducts.length,
			},
		});

		return {
			recommendations: recommended,
			summary: {
				totalAnalyzed: filteredProducts.length,
				recommended: recommended.length,
				averageScore: Math.round(avgScore),
				diversificationScore,
			},
			clientSuitability: {
				riskAlignment: this.calculateRiskAlignment(recommended, clientProfile),
				horizonAlignment: this.calculateHorizonAlignment(
					recommended,
					clientProfile,
				),
				kycCompliant: true,
			},
			generatedAt: new Date().toISOString(),
			trackingId,
		};
	}

	// ── Python Sidecar: regime cache + enhanced scoring ──────────────────────

	private async fetchRegimeFromPython(): Promise<{
		regime: string;
		signal_score: number;
		confidence: number;
	} | null> {
		const TTL_MS = 5 * 60 * 1000;
		if (
			this._regimeCache &&
			Date.now() - this._regimeCache.fetchedAt < TTL_MS
		) {
			return this._regimeCache.data;
		}

		// Fast path 1: Check shared in-memory EngineTelemetryBus (0ms latency, cross-engine aligned)
		const sharedRegime = telemetryBus.getLatestRegime();
		if (sharedRegime && sharedRegime !== "unknown") {
			const busData = {
				regime: sharedRegime,
				signal_score: 50,
				confidence: 75,
			};
			this._regimeCache = { data: busData, fetchedAt: Date.now() };
			return busData;
		}

		try {
			const result = await callPython<any>(
				"/api/regime/detect",
				"POST",
				{ lookbackDays: 90 },
				undefined,
				3000, // 3-second fast timeout
			);
			const regimeLabel = result?.regimeLabel ?? result?.regime;
			if (regimeLabel) {
				this._regimeCache = {
					data: {
						regime: regimeLabel,
						signal_score: result.signalScore ?? result.signal_score ?? 0,
						confidence: result.confidence ?? 0,
					},
					fetchedAt: Date.now(),
				};
				return this._regimeCache.data;
			}
		} catch {
			// sidecar unavailable — fall through and cache null for 2 minutes to prevent repeated hangs
		}

		this._regimeCache = {
			data: null,
			fetchedAt: Date.now() - (TTL_MS - 2 * 60 * 1000), // recheck in 2 min instead of 5
		};
		return null;
	}

	private async fetchMFPercentileRank(
		schemeCode: string,
	): Promise<{
		percentileRank: number | null;
		categoryRank: number | null;
		categorySize: number | null;
	}> {
		try {
			const [metrics] = await db
				.select({
					percentileRank: mutualFundMetrics.percentileRank,
					categoryRank: mutualFundMetrics.categoryRank,
					categorySize: mutualFundMetrics.categorySize,
				})
				.from(mutualFundMetrics)
				.where(eq(mutualFundMetrics.schemeCode, schemeCode))
				.orderBy(desc(mutualFundMetrics.id))
				.limit(1);
			if (!metrics)
				return { percentileRank: null, categoryRank: null, categorySize: null };
			return {
				percentileRank:
					metrics.percentileRank != null
						? Number(metrics.percentileRank)
						: null,
				categoryRank:
					metrics.categoryRank != null ? Number(metrics.categoryRank) : null,
				categorySize:
					metrics.categorySize != null ? Number(metrics.categorySize) : null,
			};
		} catch {
			return { percentileRank: null, categoryRank: null, categorySize: null };
		}
	}

	private async analyzeWithPython(
		product: ProductData,
		clientProfile?: ClientProfile,
	): Promise<ProductAnalysis> {
		const base = this.analyzeWithRules(product, clientProfile);
		const regime = await this.fetchRegimeFromPython();

		if (!regime) {
			return { ...base, modelUsed: "rule_based" };
		}

		const adj: Record<string, { ret: number; risk: number; conf: number }> = {
			bull: { ret: 5, risk: -5, conf: 5 },
			bear: { ret: -10, risk: 15, conf: -10 },
			sideways: { ret: -3, risk: 5, conf: 0 },
			high_vol: { ret: -8, risk: 20, conf: -15 },
		};
		const delta = adj[regime.regime] || { ret: 0, risk: 0, conf: 0 };

		let adjReturn = Math.min(
			100,
			Math.max(0, base.returnPotentialScore + delta.ret),
		);
		let adjRisk = Math.min(100, Math.max(0, base.riskScore + delta.risk));
		let adjConf = Math.min(95, Math.max(20, base.confidenceScore + delta.conf));

		// For stocks with enriched FMP data: incorporate quantitative signals
		if (product.category === "stocks" && product.rawData?.enrichedFMP) {
			const fmp = product.rawData.enrichedFMP;
			if (fmp.dcf?.upsidePercent != null) {
				adjReturn = Math.min(
					100,
					Math.max(
						0,
						adjReturn + Math.min(15, Math.max(-15, fmp.dcf.upsidePercent / 10)),
					),
				);
			}
			if (fmp.technicals?.RSI != null) {
				const rsi = fmp.technicals.RSI;
				if (rsi > 70) adjRisk = Math.min(100, adjRisk + 10);
				else if (rsi < 30) adjReturn = Math.min(100, adjReturn + 8);
			}
			if (fmp.fundamentals?.ROE != null && fmp.fundamentals.ROE > 15) {
				adjConf = Math.min(95, adjConf + 5);
			}
			const rec = fmp.companyRating?.recommendation;
			if (rec === "Strong Buy" || rec === "Buy")
				adjConf = Math.min(95, adjConf + 5);
		}

		// ── Macro-aware scoring adjustments (from GoldenPricingEngine DB snapshot) ─
		// Applied when macroContext is present in rawData. Uses live rates from
		// golden_prices to contextualise the AI score with the current macro regime.
		const mc2 = product.rawData?.macroContext;
		if (mc2 && product.category === "stocks") {
			// 1. Rate sensitivity: high G-Sec yield raises cost-of-capital risk for
			//    high-PE growth sectors (IT, consumer). Cheap value sectors are resilient.
			if (mc2.gsec10Y != null && mc2.gsec10Y > 7.2) {
				if (["information_technology", "fmcg_consumer"].includes(product.sector?.toLowerCase() ?? "")) {
					adjRisk = Math.min(100, adjRisk + 8);    // elevated discount rate = higher risk for growth
					adjConf = Math.max(20, adjConf - 5);
				} else if (["banking_finance"].includes(product.sector?.toLowerCase() ?? "")) {
					adjReturn = Math.min(100, adjReturn + 5); // banks benefit from high rates (NIM expansion)
				}
			}
			// 2. INR weakness: IT exporters benefit from USD/INR > 84; OMCs hurt by crude > $85
			if (mc2.usdInr != null && mc2.usdInr > 84) {
				if (["information_technology"].includes(product.sector?.toLowerCase() ?? "")) {
					adjReturn = Math.min(100, adjReturn + 5); // IT earns in USD — INR weakness is tailwind
				}
			}
			// 3. Elevated crude: adds risk for oil-importing sectors
			if (mc2.brentUsd != null && mc2.brentUsd > 85) {
				if (["auto_infra", "fmcg_consumer"].includes(product.sector?.toLowerCase() ?? "")) {
					adjRisk = Math.min(100, adjRisk + 6);     // elevated input cost risk
				}
			}
		}

		// For mutual funds: incorporate DB percentile rank from mutual_fund_metrics
		let mfRankNote = "";
		if (product.category === "mutual_funds" && product.id) {
			const { percentileRank, categoryRank, categorySize } =
				await this.fetchMFPercentileRank(product.id);
			if (percentileRank != null) {
				if (percentileRank >= 90) {
					adjReturn = Math.min(100, adjReturn + 18);
					mfRankNote = `Top decile fund in category (rank ${categoryRank ?? "?"}/${categorySize ?? "?"}).`;
				} else if (percentileRank >= 75) {
					adjReturn = Math.min(100, adjReturn + 10);
					mfRankNote = `Top quartile fund in category (rank ${categoryRank ?? "?"}/${categorySize ?? "?"}).`;
				} else if (percentileRank <= 25) {
					adjReturn = Math.max(0, adjReturn - 10);
					mfRankNote = `Below-median category performance (rank ${categoryRank ?? "?"}/${categorySize ?? "?"}).`;
				} else {
					mfRankNote = `Category rank ${categoryRank ?? "?"}/${categorySize ?? "?"} (percentile: ${percentileRank.toFixed(0)}).`;
				}
			}
		}

		// ── Python ML Score: GBR-predicted return blended in ─────────────────────
		let mlNote = "";
		try {
			const mlAssets = [
				{
					id: product.id,
					pe: product.peRatio ?? null,
					returns1y:
						product.rawData?.returns?.["1y"] ??
						product.rawData?.return1y ??
						null,
					returns3y:
						product.rawData?.returns?.["3y"] ??
						product.rawData?.return3y ??
						null,
					volatility: product.rawData?.volatility ?? product.volatility ?? null,
					sharpeRatio:
						product.rawData?.sharpeRatio ?? product.sharpeRatio ?? null,
					yield:
						product.dividendYield ?? product.rawData?.dividendYield ?? null,
					confidenceScore: base.confidenceScore,
				},
			];
			const mlResult = await callPython<any>("/api/ml/score", "POST", {
				assetClass:
					product.category === "mutual_funds"
						? "mutual_fund"
						: product.category,
				assets: mlAssets,
				regime: regime.regime,
			});
			if (mlResult?.results?.length && !mlResult.error) {
				const mlScore = mlResult.results[0];
				if (mlScore?.predictedReturn != null) {
					const mlReturnDelta = Math.min(
						10,
						Math.max(-10, mlScore.predictedReturn * 100),
					);
					adjReturn = Math.min(
						100,
						Math.max(0, adjReturn + mlReturnDelta * 0.3),
					);
					adjConf = Math.min(
						95,
						Math.max(20, adjConf + (mlScore.confidence - 50) * 0.1),
					);
					mlNote = ` ML score: predicted Δreturn ${mlReturnDelta > 0 ? "+" : ""}${mlReturnDelta.toFixed(1)}% (conf: ${mlScore.confidence}%).`;
				}
			}
		} catch {
			// ML model not trained or sidecar unavailable — regime scores used as-is
		}
		// ─────────────────────────────────────────────────────────────────────────

		const adjOverall = Math.round(
			adjReturn * 0.35 +
				(100 - adjRisk) * 0.25 +
				base.qualityScore * 0.25 +
				base.valuationScore * 0.15,
		);
		const adjRec = this.determineRecommendation(
			adjOverall,
			base.suitabilityScore,
			clientProfile,
			regime.regime,
		);
		const regimeLabel: Record<string, string> = {
			bull: "bullish",
			bear: "bearish",
			sideways: "sideways",
			high_vol: "high-volatility",
		};

		return {
			...base,
			overallScore: adjOverall,
			riskScore: Math.round(adjRisk),
			returnPotentialScore: Math.round(adjReturn),
			confidenceScore: Math.round(adjConf),
			confidenceLevel: this.getConfidenceLevel(adjConf),
			recommendation: adjRec,
			selectionRationale: `${base.selectionRationale}${mfRankNote ? " " + mfRankNote : ""} Regime: ${regimeLabel[regime.regime] || regime.regime} (signal score: ${regime.signal_score.toFixed(2)}, confidence: ${(regime.confidence > 1 ? regime.confidence : regime.confidence * 100).toFixed(0)}%).${mlNote}`,
			keyStrengths: [
				...base.keyStrengths.slice(0, 3),
				...(regime.regime === "bull"
					? ["Favourable market conditions (regime: bull)"]
					: []),
				...(mfRankNote?.startsWith("Top") ? [mfRankNote] : []),
			].slice(0, 4),
			keyRisks: [
				...base.keyRisks.filter((r) => r !== "Market risk").slice(0, 2),
				...(regime.regime === "bear"
					? [`Bear market regime (score: ${regime.signal_score.toFixed(2)})`]
					: []),
				...(regime.regime === "high_vol"
					? [`Elevated volatility regime detected`]
					: []),
				...(mfRankNote?.startsWith("Below") ? [mfRankNote] : []),
				"Market risk",
			].slice(0, 4),
			modelUsed: "python_sidecar",
		};
	}

	private analyzeWithRules(
		product: ProductData,
		clientProfile?: ClientProfile,
	): ProductAnalysis {
		const config = CATEGORY_CONFIG[product.category];

		// Calculate rule-based scores (strictly clamped to [0, 100])
		const returnScore = this.calculateReturnScore(product);
		const riskScore = Math.min(100, Math.max(0, this.calculateRiskScore(product) * config.riskMultiplier));
		const qualityScore = this.calculateQualityScore(product);
		const valuationScore = this.calculateValuationScore(product);

		const overallScore =
			returnScore * 0.35 +
			(100 - riskScore) * 0.25 +
			qualityScore * 0.25 +
			valuationScore * 0.15;

		// Determine risk profile
		const riskProfile = this.determineRiskProfile(riskScore);

		// Calculate suitability if client profile provided
		const suitabilityScore = clientProfile
			? this.calculateSuitabilityScore(product, riskProfile, clientProfile)
			: 70;

		// Determine recommendation — pass clientProfile so pick-engine vs client paths diverge
		const recommendation = this.determineRecommendation(
			overallScore,
			suitabilityScore,
			clientProfile,
			undefined, // no regime in rules-based path (no Python sidecar)
		);

		// Calculate confidence
		const dataCompleteness = this.calculateDataCompleteness(product);
		const confidenceScore = Math.min(95, dataCompleteness * 0.7 + 30);

		return {
			productId: product.id,
			productName: product.name,
			category: product.category,
			overallScore: Math.round(overallScore),
			riskScore: Math.round(riskScore),
			returnPotentialScore: Math.round(returnScore),
			qualityScore: Math.round(qualityScore),
			valuationScore: Math.round(valuationScore),
			riskProfile,
			suitabilityScore: Math.round(suitabilityScore),
			confidenceLevel: this.getConfidenceLevel(confidenceScore),
			confidenceScore: Math.round(confidenceScore),
			recommendation: confidenceScore < 55 && (recommendation === "strong_buy" || recommendation === "buy") ? "hold" : recommendation,
			expectedReturn: product.returns1Y ?? (config.riskMultiplier <= 0.5 ? 6.5 : 10),
			timeHorizon: config.typicalHorizon,
			selectionRationale: this.generateRuleBasedRationale(
				product,
				overallScore,
			),
			investmentThesis: this.generateInvestmentThesis(product),
			keyStrengths: this.identifyStrengths(product),
			keyRisks: this.identifyRisks(product),
			kycRequirement: product.kycRequirement || config.defaultKyc,
			regulatoryWarnings: this.generateRegulatoryWarnings(
				product,
				clientProfile,
			),
			disclosures: this.generateDisclosures(product),
			analyzedAt: new Date().toISOString(),
			modelUsed: "rule_based",
			cacheHit: false,
		};
	}

	// ============================================================================
	// HELPER METHODS
	// ============================================================================

	private buildAnalysisPrompt(
		product: ProductData,
		clientProfile?: ClientProfile,
	): string {
		const categoryName = CATEGORY_CONFIG[product.category].displayName;

		let prompt = `Analyze this ${categoryName} investment product and provide a JSON response:

Product: ${product.name}
Category: ${categoryName}
${product.ticker ? `Ticker: ${product.ticker}` : ""}
${product.isin ? `ISIN: ${product.isin}` : ""}
${product.amc || product.fundHouse ? `Fund House: ${product.amc || product.fundHouse}` : ""}
${product.sector ? `Sector: ${product.sector}` : ""}

Performance Metrics:
- 1M Return: ${product.returns1M ?? "N/A"}%
- 3M Return: ${product.returns3M ?? "N/A"}%
- 6M Return: ${product.returns6M ?? "N/A"}%
- 1Y Return: ${product.returns1Y ?? "N/A"}%
- 3Y Return: ${product.returns3Y ?? "N/A"}%
- 5Y Return: ${product.returns5Y ?? "N/A"}%

Risk Metrics:
- Volatility: ${product.volatility ?? "N/A"}
- Sharpe Ratio: ${product.sharpeRatio ?? "N/A"}
- Max Drawdown: ${product.maxDrawdown ?? "N/A"}%
- Beta: ${product.beta ?? "N/A"}

Valuation:
- Current Price/NAV: ${product.currentPrice || product.nav || "N/A"}
- AUM: ${product.aum ? `₹${(product.aum / 10000000).toFixed(2)} Cr` : "N/A"}
- P/E Ratio: ${product.peRatio ?? "N/A"}
- Dividend Yield: ${product.dividendYield ?? "N/A"}%
`;

		const enriched = product.rawData?.enrichedFMP;
		if (enriched) {
			prompt += `\nEnriched FMP Screener Data:`;
			if (enriched.fundamentals) {
				prompt += `\nFundamentals: PE=${enriched.fundamentals.PE ?? "N/A"}, PB=${enriched.fundamentals.PB ?? "N/A"}, ROE=${enriched.fundamentals.ROE ?? "N/A"}, ROIC=${enriched.fundamentals.ROIC ?? "N/A"}, D/E=${enriched.fundamentals.debtToEquity ?? "N/A"}, EV/EBITDA=${enriched.fundamentals.evToEbitda ?? "N/A"}`;
			}
			if (enriched.growth) {
				prompt += `\nGrowth: Revenue=${enriched.growth.revenueGrowth ?? "N/A"}, EPS=${enriched.growth.epsGrowth ?? "N/A"}, FCF=${enriched.growth.fcfGrowth ?? "N/A"}`;
			}
			if (enriched.dcf) {
				prompt += `\nDCF: Intrinsic Value=${enriched.dcf.intrinsicValue ?? "N/A"}, Upside=${enriched.dcf.upsidePercent ?? "N/A"}%`;
			}
			if (enriched.companyRating) {
				prompt += `\nCompany Rating: ${enriched.companyRating.rating ?? "N/A"}, Recommendation=${enriched.companyRating.recommendation ?? "N/A"}`;
			}
			if (enriched.analystTargets) {
				prompt += `\nAnalyst Targets: Avg Price Target=${enriched.analystTargets.avgPriceTarget ?? "N/A"}, Count=${enriched.analystTargets.count ?? "N/A"}`;
			}
			if (enriched.technicals) {
				prompt += `\nTechnicals: RSI=${enriched.technicals.RSI ?? "N/A"}, SMA50=${enriched.technicals.SMA50 ?? "N/A"}, SMA200=${enriched.technicals.SMA200 ?? "N/A"}`;
			}
			prompt += "\n";
		}

		// ── Macro Context (from GoldenPricingEngine DB snapshot) ────────────────
		const mc = product.rawData?.macroContext;
		if (mc) {
			prompt += `\nIndia Macro Environment (live from GoldenPricingEngine):`;
			if (mc.gsec10Y != null)   prompt += `\n- India 10Y G-Sec Yield: ${mc.gsec10Y}% (risk-free rate benchmark)`;
			if (mc.indiaCpi != null)  prompt += `\n- India CPI Inflation: ${mc.indiaCpi}% YoY (real yield = gsec - cpi)`;
			if (mc.usdInr != null)    prompt += `\n- USD/INR FX Rate: ${mc.usdInr} (affects IT exports, OMC imports)`;
			if (mc.brentUsd != null)  prompt += `\n- Brent Crude: $${mc.brentUsd}/bbl (${mc.brentUsd > 85 ? "above India $80 comfort band — imported inflation risk" : "within India macro comfort band"})`;
			if (mc.goldMcxInr != null) prompt += `\n- MCX Gold: ₹${mc.goldMcxInr}/10g (safe-haven demand signal)`;
			if (mc.niftyLevel != null) prompt += `\n- Nifty 50: ${mc.niftyLevel.toLocaleString("en-IN")} (market benchmark level)`;
			if (mc.usFedRate != null) prompt += `\n- US Fed Funds Rate: ${mc.usFedRate}% (global liquidity anchor)`;
			if (mc.us10Y != null)     prompt += `\n- US 10Y Treasury: ${mc.us10Y}% (FII cost-of-capital benchmark)`;
			prompt += "\nUse this macro context to assess sector tailwinds/headwinds and rate sensitivity.\n";
		}

		if (clientProfile) {
			const safeProfile = faspAiGuardrailService.sanitizeInbound({
				riskProfile: clientProfile.riskProfile,
				investmentHorizon: clientProfile.investmentHorizon,
				kycTier: clientProfile.kycTier,
				ageBand: clientProfile.age ? (clientProfile.age < 35 ? "under_35" : clientProfile.age < 55 ? "35_55" : "55_plus") : undefined,
			}).sanitized;
			prompt += `
Client Profile:
- Risk Profile: ${safeProfile.riskProfile}
- Investment Horizon: ${safeProfile.investmentHorizon} years
- KYC Tier: ${safeProfile.kycTier}
${safeProfile.ageBand ? `- Age Band: ${safeProfile.ageBand}` : ""}
`;
		}

		prompt += `
Provide analysis as JSON with these fields:
{
  "overallScore": (0-100),
  "riskScore": (0-100, higher=riskier),
  "returnPotentialScore": (0-100),
  "qualityScore": (0-100),
  "valuationScore": (0-100),
  "riskProfile": "conservative|moderate|aggressive|very_aggressive",
  "suitabilityScore": (0-100),
  "confidenceScore": (0-100),
  "recommendation": "buy|hold|sell|avoid",
  "expectedReturn": (annual % expected),
  "timeHorizon": "short|medium|long",
  "selectionRationale": "2-3 sentence explanation",
  "investmentThesis": "Key investment case in 2-3 sentences",
  "keyStrengths": ["strength1", "strength2", "strength3"],
  "keyRisks": ["risk1", "risk2", "risk3"],
  "regulatoryWarnings": ["warning if any"]
}`;

		return prompt;
	}

	private parseAIResponse(
		text: string,
		product: ProductData,
		clientProfile?: ClientProfile,
	): ProductAnalysis {
		try {
			// Extract JSON from response
			const jsonMatch = text.match(/\{[\s\S]*\}/);
			if (!jsonMatch) {
				throw new Error("No JSON found in response");
			}

			const parsed = JSON.parse(jsonMatch[0]);
			const config = CATEGORY_CONFIG[product.category];

			return {
				productId: product.id,
				productName: product.name,
				category: product.category,
				overallScore: parsed.overallScore || 70,
				riskScore: parsed.riskScore || 50,
				returnPotentialScore: parsed.returnPotentialScore || 70,
				qualityScore: parsed.qualityScore || 70,
				valuationScore: parsed.valuationScore || 70,
				riskProfile: parsed.riskProfile || "moderate",
				suitabilityScore: parsed.suitabilityScore || 70,
				confidenceLevel: this.getConfidenceLevel(parsed.confidenceScore || 75),
				confidenceScore: parsed.confidenceScore || 75,
				recommendation: parsed.recommendation || "hold",
				targetPrice: parsed.targetPrice,
				stopLoss: parsed.stopLoss,
				expectedReturn: parsed.expectedReturn || product.returns1Y || 12,
				timeHorizon: parsed.timeHorizon || config.typicalHorizon,
				selectionRationale:
					parsed.selectionRationale ||
					"Analysis based on historical performance and risk metrics.",
				investmentThesis:
					parsed.investmentThesis ||
					"Potential for steady returns with manageable risk.",
				keyStrengths: parsed.keyStrengths || [
					"Consistent performance",
					"Strong fundamentals",
				],
				keyRisks: parsed.keyRisks || [
					"Market volatility",
					"Economic uncertainty",
				],
				kycRequirement: product.kycRequirement || config.defaultKyc,
				regulatoryWarnings: parsed.regulatoryWarnings || [],
				disclosures: this.generateDisclosures(product),
				analyzedAt: new Date().toISOString(),
				modelUsed: "gemini",
				cacheHit: false,
			};
		} catch (error) {
			logger.error("[UnifiedAI] Failed to parse AI response:", error instanceof Error ? error : new Error(String(error)));
			return this.analyzeWithRules(product, clientProfile);
		}
	}

	private generateCacheKey(
		type: string,
		product: ProductData,
		clientProfile?: ClientProfile,
	): string {
		const productKey = `${product.id}_${product.category}_${product.returns1Y || 0}`;
		const clientKey = clientProfile
			? `${clientProfile.riskProfile}_${clientProfile.investmentHorizon}_${clientProfile.kycTier}`
			: "no_client";
		const regimeKey = this._regimeCache?.data?.regime ?? "unknown";
		return `${type}_${productKey}_${clientKey}_${regimeKey}`;
	}

	private calculateMatchScore(
		analysis: ProductAnalysis,
		clientProfile: ClientProfile,
		criteria?: {
			prioritizeReturns?: boolean;
			prioritizeSafety?: boolean;
			diversify?: boolean;
		},
	): number {
		let score = analysis.suitabilityScore * 0.4 + analysis.overallScore * 0.3;

		// Risk alignment
		const riskMatch = this.getRiskMatchScore(
			analysis.riskProfile,
			clientProfile.riskProfile,
		);
		score += riskMatch * 0.2;

		// Confidence adjustment
		score += analysis.confidenceScore * 0.1;

		// Apply criteria adjustments
		if (criteria?.prioritizeReturns) {
			score += analysis.returnPotentialScore * 0.15;
		}
		if (criteria?.prioritizeSafety) {
			score += (100 - analysis.riskScore) * 0.15;
		}

		return Math.min(100, Math.round(score));
	}

	private getRiskMatchScore(
		productRisk: RiskProfile,
		clientRisk: RiskProfile,
	): number {
		const riskLevels: Record<RiskProfile, number> = {
			conservative: 1,
			moderate: 2,
			aggressive: 3,
			very_aggressive: 4,
		};

		const diff = Math.abs(riskLevels[productRisk] - riskLevels[clientRisk]);
		return [100, 75, 40, 10][diff] || 0;
	}

	private isKycCompliant(product: ProductData, client: ClientProfile): boolean {
		const kycLevels: Record<string, number> = {
			basic: 1,
			enhanced: 2,
			accredited: 3,
		};

		const required =
			product.kycRequirement || CATEGORY_CONFIG[product.category].defaultKyc;
		return kycLevels[client.kycTier] >= kycLevels[required];
	}

	private calculateDiversification(products: RankedProduct[]): number {
		if (products.length === 0) return 0;

		const categories = new Set(products.map((p) => p.product.category));
		const sectors = new Set(
			products.map((p) => p.product.sector).filter(Boolean),
		);

		const categoryScore = Math.min(100, categories.size * 15);
		const sectorScore = Math.min(100, sectors.size * 10);

		return Math.round((categoryScore + sectorScore) / 2);
	}

	private calculateRiskAlignment(
		products: RankedProduct[],
		client: ClientProfile,
	): number {
		if (products.length === 0) return 0;

		const alignments = products.map((p) =>
			this.getRiskMatchScore(p.analysis.riskProfile, client.riskProfile),
		);

		return Math.round(
			alignments.reduce((a, b) => a + b, 0) / alignments.length,
		);
	}

	private calculateHorizonAlignment(
		products: RankedProduct[],
		client: ClientProfile,
	): number {
		if (products.length === 0) return 0;

		const horizonYears: Record<string, number> = {
			short: 2,
			medium: 5,
			long: 10,
		};

		const alignments = products.map((p) => {
			const productHorizon = horizonYears[p.analysis.timeHorizon];
			const diff = Math.abs(productHorizon - client.investmentHorizon);
			return Math.max(0, 100 - diff * 15);
		});

		return Math.round(
			alignments.reduce((a, b) => a + b, 0) / alignments.length,
		);
	}

	private async trackRecommendation(
		trackingId: string,
		client: ClientProfile,
		recommendations: RankedProduct[],
	): Promise<void> {
		try {
			for (const rec of recommendations.slice(0, 5)) {
				// Track top 5
				await aiRecommendationTrackingService.recordRecommendation({
					// symbol: use ISIN as unique identifier (most products have it), fallback to name-slug
					symbol: rec.product.isin || rec.product.id || rec.product.name.slice(0, 50).replace(/\s+/g, "_"),
					assetName:          rec.product.name,
					assetType:          rec.product.category,
					sector:             rec.product.sector || "General",
					recommendationType: "buy",
					entryPrice:         String(rec.product.currentPrice || rec.product.nav || 0),
					targetPrice:        String(
						rec.analysis.targetPrice ||
						(rec.product.currentPrice || 100) * 1.15,
					),
					stopLoss:           String(
						rec.analysis.stopLoss || (rec.product.currentPrice || 100) * 0.9,
					),
					confidenceScore:    String(rec.analysis.confidenceScore),
					timeframeInDays:    30,
					expiryDate:         new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
					reasoning:          rec.analysis.selectionRationale,
					source:             "unified_ai_engine",
				});
			}
		} catch (error) {
			logger.error("[UnifiedAI] Failed to track recommendations:", error instanceof Error ? error : new Error(String(error)));
		}
	}

	// ============================================================================
	// SCORING HELPERS
	// ============================================================================

	private calculateReturnScore(product: ProductData): number {
		const returns = [
			(product.returns1Y || 0) * 0.4,
			(product.returns3Y || 0) * 0.3,
			(product.returns5Y || 0) * 0.3,
		];

		const avgReturn = returns.reduce((a, b) => a + b, 0);
		return Math.min(100, Math.max(0, avgReturn * 3 + 40));
	}

	private calculateRiskScore(product: ProductData): number {
		let score = 50;

		if (product.volatility) {
			score += Math.min(30, product.volatility);
		}
		if (product.maxDrawdown) {
			score += Math.min(20, Math.abs(product.maxDrawdown) * 0.5);
		}
		if (product.beta && product.beta > 1) {
			score += (product.beta - 1) * 20;
		}

		return Math.min(100, Math.max(0, score));
	}

	private calculateQualityScore(product: ProductData): number {
		let score = 60;

		if (product.sharpeRatio) {
			score += Math.min(25, product.sharpeRatio * 15);
		}
		if (product.aum && product.aum > 100000000) {
			score += Math.min(15, Math.log10(product.aum / 10000000) * 5);
		}

		return Math.min(100, Math.max(0, score));
	}

	private calculateValuationScore(product: ProductData): number {
		let score = 70;

		if (product.peRatio) {
			if (product.peRatio < 15) score += 15;
			else if (product.peRatio < 25) score += 5;
			else if (product.peRatio > 40) score -= 15;
		}
		if (product.dividendYield && product.dividendYield > 2) {
			score += Math.min(10, product.dividendYield * 3);
		}

		// ── P0 Alpha: Price-to-Book Ratio ──────────────────────────────────────────
		// PB < 1 = trading below book value (deep value).
		// PB > 6 = price premium that needs exceptional growth to justify.
		// Context-aware: IT/pharma warrant higher PB than commodities/PSU.
		if (product.pbRatio && product.pbRatio > 0) {
			const pb = product.pbRatio;
			if (pb < 1.0) score += 15;         // Deep value — below book
			else if (pb < 2.5) score += 10;    // Reasonable value
			else if (pb < 5.0) score += 5;     // Fair to moderately priced
			else if (pb > 10) score -= 10;     // Significant premium — needs justification
		}

		return Math.min(100, Math.max(0, score));
	}

	private calculateSuitabilityScore(
		product: ProductData,
		productRisk: RiskProfile,
		client: ClientProfile,
	): number {
		const riskMatch = this.getRiskMatchScore(productRisk, client.riskProfile);
		const kycCompliant = this.isKycCompliant(product, client) ? 100 : 0;

		return Math.round(riskMatch * 0.6 + kycCompliant * 0.4);
	}

	private calculateDataCompleteness(product: ProductData): number {
		const fields = [
			product.returns1Y,
			product.returns3Y,
			product.volatility,
			product.sharpeRatio,
			product.aum || product.currentPrice,
		];

		const filled = fields.filter((f) => f !== undefined && f !== null).length;
		return (filled / fields.length) * 100;
	}

	private determineRiskProfile(riskScore: number): RiskProfile {
		if (riskScore <= 30) return "conservative";
		if (riskScore <= 50) return "moderate";
		if (riskScore <= 70) return "aggressive";
		return "very_aggressive";
	}

	/**
	 * Determines the recommendation signal on a 5-level scale.
	 *
	 * Two modes:
	 *  - Pick context (no clientProfile): use overallScore directly.
	 *    Thresholds aligned with ai-stock-recommendation-service.ts.
	 *  - Client context (clientProfile provided): blend with suitabilityScore.
	 *
	 * Regime adjustment: bearish/high-vol markets raise the BUY bar by +5–10pts.
	 *
	 * @param overallScore       0–100 composite score (return+risk+quality+valuation)
	 * @param suitabilityScore   0–100 client-specific fit score (default 70 if no client)
	 * @param clientProfile      Present only when generating client-specific advice
	 * @param regime             Market regime from Python sidecar ('bull'|'sideways'|'high_vol'|'bear')
	 */
	private determineRecommendation(
		overallScore: number,
		suitabilityScore: number,
		clientProfile?: ClientProfile,
		regime?: string,
	): RecommendationAction {
		// Regime-based adjustment to BUY threshold (bullish = easier, bearish = harder)
		const regimeAdj: Record<string, number> = {
			bull: -5,
			sideways: 0,
			high_vol: 5,
			bear: 10,
		};
		const adj = regimeAdj[regime ?? "sideways"] ?? 0;

		if (!clientProfile) {
			// ── Pick-engine path: no client → use overallScore directly ──────────
			// Aligned with ai-stock-recommendation-service.ts thresholds:
			//   strong_buy ≥ 75, buy ≥ 60, hold ≥ 45, sell ≥ 30, strong_sell < 30
			const strongBuyThreshold = 75 + adj;
			const buyThreshold       = 60 + adj;
			const holdThreshold      = 45;
			const sellThreshold      = 30;

			if (overallScore >= strongBuyThreshold) return "strong_buy";
			if (overallScore >= buyThreshold)       return "buy";
			if (overallScore >= holdThreshold)      return "hold";
			if (overallScore >= sellThreshold)      return "sell";
			return "strong_sell";
		}

		// ── Client advisory path: blend overall + suitability ─────────────────
		const combined = overallScore * 0.6 + suitabilityScore * 0.4;
		if (combined >= 85 + adj)  return "strong_buy";
		if (combined >= 70 + adj)  return "buy";        // was 75; lowered to 70
		if (combined >= 50)        return "hold";        // was 55; lowered to 50
		if (combined >= 35)        return "sell";
		return "strong_sell";
	}

	private getConfidenceLevel(score: number): ConfidenceLevel {
		// strong_buy picks carry implicit very_high confidence
		if (score >= 80) return "very_high";
		if (score >= 65) return "high";
		if (score >= 50) return "medium";
		return "low";
	}

	private generateRuleBasedRationale(
		product: ProductData,
		score: number,
	): string {
		const categoryName = CATEGORY_CONFIG[product.category].displayName;
		const performance = product.returns1Y
			? `with ${product.returns1Y.toFixed(1)}% 1-year returns`
			: "based on available metrics";

		if (score >= 75) {
			return `Exceptional ${categoryName} demonstrating top-decile performance ${performance}. High-conviction STRONG BUY — suitable as a core portfolio allocation with overweight bias.`;
		}
		if (score >= 60) {
			return `Strong ${categoryName} showing excellent risk-adjusted performance ${performance}. Well-suited for growth-oriented portfolios.`;
		}
		if (score >= 45) {
			return `Solid ${categoryName} ${performance}. Balanced risk-return profile. Monitor for entry — watchlist candidate.`;
		}
		return `${categoryName} ${performance}. Adverse risk signals — consider alternatives with better risk-adjusted returns.`;
	}

	private generateInvestmentThesis(product: ProductData): string {
		const categoryName = CATEGORY_CONFIG[product.category].displayName;
		const sector = product.sector || "diversified";

		return `This ${categoryName} provides exposure to ${sector} with potential for long-term wealth creation. Key value drivers include consistent track record and professional management.`;
	}

	private identifyStrengths(product: ProductData): string[] {
		const strengths: string[] = [];

		if (product.returns1Y && product.returns1Y > 15) {
			strengths.push("Strong recent performance");
		}
		if (product.sharpeRatio && product.sharpeRatio > 1) {
			strengths.push("Excellent risk-adjusted returns");
		}
		if (product.aum && product.aum > 1000000000) {
			strengths.push("Large AUM indicates investor confidence");
		}
		if (product.dividendYield && product.dividendYield > 2) {
			strengths.push("Attractive dividend yield");
		}

		if (strengths.length === 0) {
			strengths.push("Diversification benefit", "Professional management");
		}

		return strengths.slice(0, 4);
	}

	private identifyRisks(product: ProductData): string[] {
		const risks: string[] = [];
		const config = CATEGORY_CONFIG[product.category];

		if (product.volatility && product.volatility > 20) {
			risks.push("High volatility");
		}
		if (product.maxDrawdown && Math.abs(product.maxDrawdown) > 30) {
			risks.push("Significant drawdown history");
		}
		if (config.riskMultiplier > 1.3) {
			risks.push(`${config.displayName} carry inherent higher risk`);
		}

		risks.push("Market risk", "Economic uncertainty");

		return risks.slice(0, 4);
	}

	private generateRegulatoryWarnings(
		product: ProductData,
		client?: ClientProfile,
	): string[] {
		const warnings: string[] = [];
		const config = CATEGORY_CONFIG[product.category];

		if (config.defaultKyc === "accredited") {
			warnings.push("This product is suitable only for accredited investors");
		}
		if (client && !this.isKycCompliant(product, client)) {
			warnings.push("Enhanced KYC verification required before investment");
		}
		if (product.lockInPeriod) {
			warnings.push(`Lock-in period: ${product.lockInPeriod}`);
		}

		return warnings;
	}

	private generateDisclosures(product: ProductData): string[] {
		return [
			"Past performance is not indicative of future results.",
			"Investments are subject to market risks. Read all scheme related documents carefully.",
			"The investment analysis is based on available data and AI-generated insights.",
			"Please consult your financial advisor before making investment decisions.",
		];
	}

	// ============================================================================
	// PUBLIC UTILITY METHODS
	// ============================================================================

	/**
	 * Get supported product categories
	 */
	getCategories(): {
		id: ProductCategory;
		name: string;
		kycRequired: string;
	}[] {
		return Object.entries(CATEGORY_CONFIG).map(([id, config]) => ({
			id: id as ProductCategory,
			name: config.displayName,
			kycRequired: config.defaultKyc,
		}));
	}

	/**
	 * Public delegated AI call for asset-specific services.
	 * Routes all AI calls through the unified engine for caching, model fallback,
	 * and tracking — while letting each service keep its own prompts and parsers.
	 */
	async runPrompt<T = any>(options: {
		prompt: string;
		category: ProductCategory | string;
		cacheKey?: string;
		cacheTtlMinutes?: number;
		systemPrompt?: string;
		capability?: AICapability;
		responseParser?: (text: string) => T;
		fallback?: () => T;
	}): Promise<{
		result: T;
		modelUsed: AIProvider | "fallback";
		cacheHit: boolean;
	}> {
		const { prompt, category, systemPrompt, capability, responseParser, fallback } =
			options;

		const cacheKey =
			options.cacheKey || `runPrompt:${category}:${this.hashPrompt(prompt)}`;
		const cacheNamespace = `${category}_delegated`;

		const cached = aiResponseCacheService.get(cacheKey, cacheNamespace);
		if (cached) {
			return { result: cached as T, modelUsed: "gemini", cacheHit: true };
		}

		const defaultParser = (text: string): T => {
			const jsonMatch = text.match(/\{[\s\S]*\}/);
			if (jsonMatch) return JSON.parse(jsonMatch[0]) as T;
			throw new Error("Could not parse AI JSON response");
		};

		const parse = responseParser || defaultParser;

		let result: T;
		let modelUsed: AIProvider | "fallback" = "fallback";

		try {
			const response = await aiService.chat(
				[
					{
						role: "system",
						content:
							systemPrompt ||
							"You are a quantitative financial decision-support assistant for SEBI-registered investment advisors. Never promise guaranteed returns or impersonate a licensed advisor. Respond with valid JSON only.",
					},
					{ role: "user", content: prompt },
				],
				{
					capability: capability ?? AICapability.SUPERIOR,
					temperature: 0.3,
					maxTokens: 3000,
				},
			);

			result = parse(response.content);
			modelUsed = response.usage.provider;
		} catch (error: any) {
			logger.error(
				`[UnifiedAI:runPrompt] AI failed for ${category}:`,
				error.message,
			);

			if (fallback) {
				result = fallback();
				modelUsed = "fallback";
			} else {
				throw error;
			}
		}

		if (modelUsed !== "fallback") {
			aiResponseCacheService.set(cacheKey, result, cacheNamespace);
		}

		return { result, modelUsed, cacheHit: false };
	}

	private hashPrompt(prompt: string): string {
		// Full-prompt deterministic FNV-1a 64-bit style dual hash to prevent >500-char prefix collisions
		let h1 = 0x811c9dc5;
		let h2 = 0x9e3779b9;
		for (let i = 0; i < prompt.length; i++) {
			const c = prompt.charCodeAt(i);
			h1 = Math.imul(h1 ^ c, 0x01000193);
			h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
		}
		return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${prompt.length}`;
	}

	/**
	 * Check AI service availability based on real provider key presence.
	 */
	getStatus(): { gemini: boolean; openai: boolean; primary: string } {
		const gemini = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
		const openai = Boolean(process.env.OPENAI_API_KEY);
		return {
			gemini,
			openai,
			primary: gemini ? "gemini" : openai ? "openai" : "rules-fallback",
		};
	}

	/**
	 * Get cache metrics
	 */
	getCacheMetrics() {
		return aiResponseCacheService.getMetrics();
	}
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

export const unifiedAIRecommendationEngine =
	new UnifiedAIRecommendationEngine();
