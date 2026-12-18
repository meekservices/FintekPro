/**
 * @file ai-portfolio-service.ts
 * @description Institutional FASP-AI v1.0 & GCR v1.0 Governed Portfolio Rebalancing & Investment Proposal Engine.
 *
 * Capabilities:
 * - Live Mark-to-Market (MTM) pricing via unifiedStockPriceService + readDb catalog fallback
 * - Holding-period STCG / LTCG tax-lot classification & tax-loss harvesting identification
 * - SEBI Distributor compliance: strictly grounds Mutual Fund suggestions to Regular-Growth schemes
 * - Multi-provider LLM failover via unifiedAIRecommendationEngine + deterministic quant fallback
 * - Full FASP-AI v1.0 outbound scrubbing, disclaimers, dynamic confidence scoring, and AI_ADVICE_GENERATED ledger audit
 */

import { and, desc, eq, ilike, inArray, isNotNull, notIlike, or, sql } from "drizzle-orm";
import {
	comprehensiveHoldings,
	corporateBonds,
	governmentSecurities,
	listedStocks,
	mutualFunds,
	portfolios,
} from "@shared/schema";
import { readDb } from "./db";
import { logger } from "./logger";
import { DatabaseStorage, storage as defaultStorage } from "./storage";
import { aiGovernanceEngine } from "./services/ai-governance";
import { ccilMarketService } from "./services/ccil-market-service";
import {
	ExplainabilityMetadata,
	FaspAiGuardrailService,
	faspAiGuardrailService,
} from "./services/fasp-ai-guardrail-service";
import { unifiedAIRecommendationEngine } from "./services/unified-ai-recommendation-engine";
import { unifiedStockPriceService } from "./services/unified-stock-price-service";

export const AI_PORTFOLIO_ENGINE_VERSION = "fasp-ai-portfolio@2.0.0";

export interface PortfolioHoldingInput {
	symbol: string;
	name?: string;
	isin?: string;
	quantity: number;
	avgPrice?: number;
	currentPrice: number;
	currentValue: number;
	investedValue: number;
	gainLoss: number;
	gainLossPercent: number;
	dayChange?: number;
	dayChangePercent?: number;
	assetType: string;
	sector?: string;
	exchange: string;
	purchaseDate?: string | Date | null;
	holdingDays?: number;
	taxBucket?: "LTCG" | "STCG" | "DEBT_SLAB";
	estimatedTaxImpact?: number;
	priceSource?: string;
}

export interface PortfolioData {
	id: string;
	totalValue: number;
	totalInvestedValue?: number;
	holdings: PortfolioHoldingInput[];
	assetAllocation: {
		assetType: string;
		percentage: number;
		currentValue: number;
	}[];
	performance: {
		totalGainLoss: number;
		totalGainLossPercent: number;
		dayChange: number;
		dayChangePercent: number;
	};
}

export interface UserProfile {
	userId?: string;
	age: number;
	riskTolerance: "conservative" | "moderate" | "aggressive";
	userSegment?: "retail" | "hni" | "shni" | "bhni" | "corporate";
	investmentGoals: string[];
	timeHorizon: number; // years
	monthlyIncome?: number;
	currentInvestments?: number;
	financialGoals?: {
		goal: string;
		targetAmount: number;
		timeframe: number;
	}[];
}

export interface FaspAiEnvelope extends ExplainabilityMetadata {
	model_version: string;
	risk_profile: string;
	investment_horizon: string;
	user_segment: string;
	mandatory_disclaimer: string;
	human_advisor_review_required: boolean;
}

export interface RebalancingRecommendation {
	id: string;
	title: string;
	priority: "high" | "medium" | "low";
	recommendation: string;
	reasoning: string;
	expectedImpact: string;
	actionRequired: string;
	estimatedCost?: number;
	taxImplication?: string;
	timeframe: string;
	riskLevel: "low" | "medium" | "high";
	confidenceScore?: number;
	factorsConsidered?: string[];
	modelVersion?: string;
	engineVersion?: string;
	calculationTimestamp?: string;
	disclaimer?: string;
}

export interface SuggestedInstrument {
	name: string;
	symbol: string;
	isin?: string;
	type: string;
	planType?: "Regular-Growth" | "Listed-Security" | "Sovereign-Debt";
	recommendedAmount: number;
	allocationPercent?: number;
	reasoning: string;
	riskLevel: string;
	expectedReturn?: string;
	catalogVerified?: boolean;
}

export interface InvestmentProposal {
	id: string;
	title: string;
	summary: string;
	totalRecommendedInvestment: number;
	recommendations: {
		assetType: string;
		recommendedAllocation: number;
		currentAllocation: number;
		suggestedInstruments: SuggestedInstrument[];
		rebalancingActions: RebalancingRecommendation[];
	}[];
	riskAssessment: {
		overallRisk: "low" | "medium" | "high";
		riskFactors: string[];
		mitigationStrategies: string[];
	};
	expectedOutcomes: {
		shortTerm: string; // 6-12 months
		mediumTerm: string; // 1-3 years
		longTerm: string; // 3+ years
	};
	implementationPlan: {
		phase: number;
		title: string;
		actions: string[];
		timeframe: string;
		priority: "high" | "medium" | "low";
	}[];
	generatedAt: Date;
	validUntil: Date;
	// FASP-AI v1.0 & GCR v1.0 Mandatory Explainability & Governance Fields
	engine_version: string;
	model_version: string;
	calculation_timestamp: string;
	confidence_score: number;
	factors_considered: string[];
	formula_applied: string;
	intermediate_steps: string[];
	disclaimer: string;
	human_advisor_review_required: boolean;
	faspAiMetadata: FaspAiEnvelope;
}

interface ApprovedCatalogItem {
	symbol: string;
	name: string;
	isin?: string;
	assetClass: "Equity" | "Mutual Fund" | "Debt";
	subType: string;
	expectedReturnPct: number;
	riskLevel: "low" | "medium" | "high";
	planLabel: "Regular-Growth" | "Listed-Security" | "Sovereign-Debt";
}

/**
 * Extracts a JSON object safely even when an LLM wraps output in markdown code fences.
 *
 * @param raw - Raw text returned by an LLM provider
 * @returns Parsed JSON record or null when malformed
 */
function extractJsonObject<T = Record<string, unknown>>(raw: string): T | null {
	if (!raw || typeof raw !== "string") return null;
	const stripped = raw
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/i, "")
		.trim();
	try {
		return JSON.parse(stripped) as T;
	} catch {
		const match = stripped.match(/\{[\s\S]*\}/);
		if (!match) return null;
		try {
			return JSON.parse(match[0]) as T;
		} catch {
			return null;
		}
	}
}

/**
 * Target strategic asset allocation bands (%) anchored to SEBI suitability tiers.
 */
const STRATEGIC_ALLOCATION_TARGETS: Record<
	UserProfile["riskTolerance"],
	{ Equity: number; Debt: number; Gold: number }
> = {
	conservative: { Equity: 25, Debt: 65, Gold: 10 },
	moderate: { Equity: 55, Debt: 35, Gold: 10 },
	aggressive: { Equity: 75, Debt: 15, Gold: 10 },
};

export class AIPortfolioService {
	private storage: DatabaseStorage;

	constructor(storageInstance?: DatabaseStorage) {
		this.storage = storageInstance || (defaultStorage as unknown as DatabaseStorage);
	}

	/**
	 * Enriches raw portfolio holdings with live Mark-to-Market (MTM) prices, unrealized P&L,
	 * and Indian holding-period tax classification (STCG vs LTCG vs Debt Slab).
	 *
	 * @param rawHoldings - Raw database holdings from portfolioHoldings or comprehensiveHoldings
	 * @returns Enriched holdings array + live portfolio totals & asset allocation breakdown
	 */
	async enrichHoldingsLiveMTM(
		rawHoldings: Array<{
			symbol?: string | null;
			name?: string | null;
			assetName?: string | null;
			isin?: string | null;
			quantity?: string | number | null;
			avgPrice?: string | number | null;
			currentPrice?: string | number | null;
			marketValue?: string | number | null;
			investedValue?: string | number | null;
			assetType?: string | null;
			sector?: string | null;
			exchange?: string | null;
			purchaseDate?: string | Date | null;
			createdAt?: string | Date | null;
		}>,
	): Promise<{
		holdings: PortfolioHoldingInput[];
		totalValue: number;
		totalInvestedValue: number;
		assetAllocation: PortfolioData["assetAllocation"];
		performance: PortfolioData["performance"];
		livePriceCoverageRatio: number;
	}> {
		if (!rawHoldings || rawHoldings.length === 0) {
			return {
				holdings: [],
				totalValue: 0,
				totalInvestedValue: 0,
				assetAllocation: [],
				performance: {
					totalGainLoss: 0,
					totalGainLossPercent: 0,
					dayChange: 0,
					dayChangePercent: 0,
				},
				livePriceCoverageRatio: 1,
			};
		}

		const equitySymbols: string[] = [];
		const mfCodesOrIsins: string[] = [];

		for (const h of rawHoldings) {
			const assetType = String(h.assetType || "equity").toLowerCase();
			const sym = String(h.symbol || "").trim();
			if (
				assetType.includes("mutual") ||
				assetType === "mf" ||
				/^\d{5,6}$/.test(sym)
			) {
				if (sym) mfCodesOrIsins.push(sym);
				if (h.isin) mfCodesOrIsins.push(String(h.isin).trim());
			} else if (sym) {
				equitySymbols.push(sym.toUpperCase().replace(/^(NSE|BSE):/i, ""));
			}
		}

		// 1. Batch fetch live NSE/BSE prices for equities & ETFs
		const liveEquityMap = new Map<
			string,
			{ price: number; change: number; changePercent: number; source: string }
		>();
		if (equitySymbols.length > 0) {
			const uniqueSymbols = Array.from(new Set(equitySymbols));
			try {
				const batch = await unifiedStockPriceService.getBatchPrices(uniqueSymbols, "NSE");
				for (const [sym, quote] of batch.prices.entries()) {
					if (quote && Number.isFinite(quote.price) && quote.price > 0) {
						liveEquityMap.set(sym.toUpperCase(), {
							price: quote.price,
							change: quote.change || 0,
							changePercent: quote.changePercent || 0,
							source: quote.source || "LIVE_QUOTE",
						});
					}
				}
			} catch (err) {
				logger.warn("[AIPortfolioService] Live batch quote lookup degraded to readDb", {
					event: "AI_PORTFOLIO_MTM_FALLBACK",
					error: err instanceof Error ? err.message : String(err),
				});
			}

			// Fallback to readDb listed_stocks for any symbols missing from live feed
			const missingSymbols = uniqueSymbols.filter((s) => !liveEquityMap.has(s));
			if (missingSymbols.length > 0) {
				try {
					const dbStocks = await readDb
						.select({
							symbol: listedStocks.symbol,
							currentPrice: listedStocks.currentPrice,
							dayChangePercent: listedStocks.dayChangePercent,
						})
						.from(listedStocks)
						.where(inArray(listedStocks.symbol, missingSymbols));

					for (const row of dbStocks) {
						const px = Number.parseFloat(String(row.currentPrice || "0"));
						const chgPct = Number.parseFloat(String(row.dayChangePercent || "0"));
						if (px > 0 && row.symbol) {
							liveEquityMap.set(row.symbol.toUpperCase(), {
								price: px,
								change: px * (chgPct / 100),
								changePercent: chgPct,
								source: "READ_DB_CATALOG",
							});
						}
					}
				} catch {
					// Graceful fallback to holding's stored price
				}
			}
		}

		// 2. Batch fetch latest NAVs from readDb mutual_funds for MF schemes
		const liveMfNavMap = new Map<string, number>();
		if (mfCodesOrIsins.length > 0) {
			const uniqueMfKeys = Array.from(new Set(mfCodesOrIsins));
			try {
				const mfRows = await readDb
					.select({
						schemeCode: mutualFunds.schemeCode,
						isin: mutualFunds.isin,
						nav: mutualFunds.nav,
					})
					.from(mutualFunds)
					.where(
						or(
							inArray(mutualFunds.schemeCode, uniqueMfKeys),
							inArray(mutualFunds.isin, uniqueMfKeys),
						),
					);
				for (const mf of mfRows) {
					const nav = Number.parseFloat(String(mf.nav || "0"));
					if (nav > 0) {
						if (mf.schemeCode) liveMfNavMap.set(mf.schemeCode, nav);
						if (mf.isin) liveMfNavMap.set(mf.isin, nav);
					}
				}
			} catch {
				// Graceful fallback to stored NAV
			}
		}

		// 3. Construct enriched holdings with STCG/LTCG tax lots
		let liveMatchedCount = 0;
		let totalValue = 0;
		let totalInvestedValue = 0;
		let totalDayChange = 0;
		const allocationMap = new Map<string, number>();

		const holdings: PortfolioHoldingInput[] = rawHoldings.map((h) => {
			const rawSym = String(h.symbol || h.assetName || h.name || "UNKNOWN").trim();
			const cleanSym = rawSym.toUpperCase().replace(/^(NSE|BSE):/i, "");
			const qty = Math.max(0, Number.parseFloat(String(h.quantity ?? "0")) || 0);
			const avgPx = Math.max(0, Number.parseFloat(String(h.avgPrice ?? "0")) || 0);
			const storedCurPx = Math.max(0, Number.parseFloat(String(h.currentPrice ?? "0")) || 0);
			const storedInvested = Math.max(0, Number.parseFloat(String(h.investedValue ?? "0")) || 0);
			const storedMarketVal = Math.max(0, Number.parseFloat(String(h.marketValue ?? "0")) || 0);

			const assetTypeRaw = String(h.assetType || "equity").toLowerCase();
			const liveEq = liveEquityMap.get(cleanSym);
			const liveNav =
				liveMfNavMap.get(rawSym) || (h.isin ? liveMfNavMap.get(String(h.isin)) : undefined);

			let currentPrice = storedCurPx > 0 ? storedCurPx : avgPx;
			let dayChangePerUnit = 0;
			let dayChangePct = 0;
			let priceSource = "STORED_COST_BASIS";

			if (liveEq && liveEq.price > 0) {
				currentPrice = liveEq.price;
				dayChangePerUnit = liveEq.change;
				dayChangePct = liveEq.changePercent;
				priceSource = liveEq.source;
				liveMatchedCount++;
			} else if (liveNav && liveNav > 0) {
				currentPrice = liveNav;
				priceSource = "AMFI_NAV_DB";
				liveMatchedCount++;
			} else if (storedCurPx > 0 && storedCurPx !== avgPx) {
				priceSource = "STORED_MTM";
				liveMatchedCount++;
			}

			const investedValue =
				storedInvested > 0
					? storedInvested
					: qty > 0 && avgPx > 0
						? qty * avgPx
						: storedMarketVal;

			const currentValue =
				qty > 0 && currentPrice > 0
					? qty * currentPrice
					: storedMarketVal > 0
						? storedMarketVal
						: investedValue;

			const gainLoss = currentValue - investedValue;
			const gainLossPercent = investedValue > 0 ? (gainLoss / investedValue) * 100 : 0;
			const holdingDayChange = qty > 0 ? qty * dayChangePerUnit : 0;

			// Holding-period & Indian capital gains tax classification (Finance Act 2024+)
			const acqDateRaw = h.purchaseDate || h.createdAt;
			const acqDate = acqDateRaw ? new Date(acqDateRaw) : null;
			const holdingDays =
				acqDate && !Number.isNaN(acqDate.getTime())
					? Math.max(0, Math.floor((Date.now() - acqDate.getTime()) / (24 * 3600 * 1000)))
					: 366; // Conservative default when acquisition timestamp unavailable

			const isDebtLike =
				assetTypeRaw.includes("debt") ||
				assetTypeRaw.includes("bond") ||
				assetTypeRaw.includes("fd") ||
				assetTypeRaw.includes("liquid");

			const taxBucket: PortfolioHoldingInput["taxBucket"] = isDebtLike
				? "DEBT_SLAB"
				: holdingDays > 365
					? "LTCG"
					: "STCG";

			// Indian Equity STCG = 20%, LTCG = 12.5% (above ₹1.25L threshold), Debt = ~30% slab
			const effectiveTaxRate =
				gainLoss <= 0 ? 0 : taxBucket === "DEBT_SLAB" ? 0.3 : taxBucket === "STCG" ? 0.2 : 0.125;
			const estimatedTaxImpact = gainLoss > 0 ? Math.round(gainLoss * effectiveTaxRate) : 0;

			const normalizedAssetClass = this.normalizeAssetCategory(assetTypeRaw);
			totalValue += currentValue;
			totalInvestedValue += investedValue;
			totalDayChange += holdingDayChange;
			allocationMap.set(
				normalizedAssetClass,
				(allocationMap.get(normalizedAssetClass) || 0) + currentValue,
			);

			return {
				symbol: cleanSym || rawSym,
				name: String(h.assetName || h.name || rawSym),
				isin: h.isin ? String(h.isin) : undefined,
				quantity: qty,
				avgPrice: avgPx > 0 ? avgPx : currentPrice,
				currentPrice: Number(currentPrice.toFixed(2)),
				currentValue: Number(currentValue.toFixed(2)),
				investedValue: Number(investedValue.toFixed(2)),
				gainLoss: Number(gainLoss.toFixed(2)),
				gainLossPercent: Number(gainLossPercent.toFixed(2)),
				dayChange: Number(holdingDayChange.toFixed(2)),
				dayChangePercent: Number(dayChangePct.toFixed(2)),
				assetType: normalizedAssetClass,
				sector: h.sector ? String(h.sector) : undefined,
				exchange: h.exchange ? String(h.exchange) : "NSE",
				purchaseDate: acqDateRaw || null,
				holdingDays,
				taxBucket,
				estimatedTaxImpact,
				priceSource,
			};
		});

		const assetAllocation: PortfolioData["assetAllocation"] = Array.from(
			allocationMap.entries(),
		)
			.map(([assetType, val]) => ({
				assetType,
				currentValue: Number(val.toFixed(2)),
				percentage: totalValue > 0 ? Number(((val / totalValue) * 100).toFixed(2)) : 0,
			}))
			.sort((a, b) => b.currentValue - a.currentValue);

		const totalGainLoss = totalValue - totalInvestedValue;
		const totalGainLossPercent =
			totalInvestedValue > 0 ? (totalGainLoss / totalInvestedValue) * 100 : 0;
		const prevValue = totalValue - totalDayChange;
		const dayChangePercent = prevValue > 0 ? (totalDayChange / prevValue) * 100 : 0;

		return {
			holdings,
			totalValue: Number(totalValue.toFixed(2)),
			totalInvestedValue: Number(totalInvestedValue.toFixed(2)),
			assetAllocation,
			performance: {
				totalGainLoss: Number(totalGainLoss.toFixed(2)),
				totalGainLossPercent: Number(totalGainLossPercent.toFixed(2)),
				dayChange: Number(totalDayChange.toFixed(2)),
				dayChangePercent: Number(dayChangePercent.toFixed(2)),
			},
			livePriceCoverageRatio:
				rawHoldings.length > 0 ? liveMatchedCount / rawHoldings.length : 1,
		};
	}

	/**
	 * Builds live, MTM-enriched PortfolioData from a portfolioId (falling back to comprehensiveHoldings for userId).
	 * Replaces legacy convertToPortfolioData() which returned empty holdings and hardcoded 60/30/10 values.
	 *
	 * @param portfolioId - Target portfolio ID
	 * @param userId - Optional owner user ID for comprehensiveHoldings fallback
	 * @returns Fully enriched PortfolioData
	 */
	async buildLivePortfolioData(
		portfolioId: string,
		userId?: string,
	): Promise<PortfolioData> {
		const rawPortfolioHoldings = await this.storage
			.getPortfolioHoldings(portfolioId)
			.catch(() => []);

		let rawRows: Array<Record<string, unknown>> = rawPortfolioHoldings as unknown as Array<
			Record<string, unknown>
		>;

		if ((!rawRows || rawRows.length === 0) && userId) {
			const compRows = await readDb
				.select()
				.from(comprehensiveHoldings)
				.where(eq(comprehensiveHoldings.userId, userId))
				.catch(() => []);
			rawRows = compRows as unknown as Array<Record<string, unknown>>;
		}

		const enriched = await this.enrichHoldingsLiveMTM(rawRows as any);

		if (enriched.holdings.length === 0) {
			const portfolioRecord = await this.storage.getPortfolio(portfolioId).catch(() => null);
			const fallbackTotal = Number.parseFloat(String(portfolioRecord?.totalValue || "0")) || 0;
			return {
				id: portfolioId,
				totalValue: fallbackTotal,
				totalInvestedValue: fallbackTotal,
				holdings: [],
				assetAllocation: [],
				performance: {
					totalGainLoss: 0,
					totalGainLossPercent: 0,
					dayChange: 0,
					dayChangePercent: 0,
				},
			};
		}

		return {
			id: portfolioId,
			totalValue: enriched.totalValue,
			totalInvestedValue: enriched.totalInvestedValue,
			holdings: enriched.holdings,
			assetAllocation: enriched.assetAllocation,
			performance: enriched.performance,
		};
	}

	/**
	 * Fetches SEBI Distributor-compliant catalog instruments from readDb:
	 * - Mutual Funds: strictly Regular-Growth (excludes Direct, IDCW/Dividend, FMP/Closed-Ended)
	 * - Listed Stocks: liquid NSE leaders with live pricing
	 * - Sovereign & AAA Debt: active G-Secs and SELLABLE corporate bonds
	 */
	private async fetchApprovedCatalogCandidates(
		riskTolerance: UserProfile["riskTolerance"],
	): Promise<ApprovedCatalogItem[]> {
		const benchmarks = await ccilMarketService.getSovereignBenchmarks().catch(() => null);
		const gsec10Y =
			benchmarks?.data?.sovereignYields?.find((y) => y.tenor === "10Y")?.yieldPercent ?? 6.82;

		const [mfRows, stockRows, gsecRows, bondRows] = await Promise.all([
			readDb
				.select({
					schemeCode: mutualFunds.schemeCode,
					schemeName: mutualFunds.schemeName,
					isin: mutualFunds.isin,
					category: mutualFunds.category,
					returns3y: mutualFunds.returns3y,
					returns1y: mutualFunds.returns1y,
					riskLevel: mutualFunds.riskLevel,
				})
				.from(mutualFunds)
				.where(
					and(
						eq(mutualFunds.isPublished, true),
						or(
							sql`${mutualFunds.planType} IS NULL`,
							notIlike(mutualFunds.planType, "%direct%"),
						),
						notIlike(mutualFunds.schemeName, "%direct%"),
						notIlike(mutualFunds.schemeName, "%idcw%"),
						notIlike(mutualFunds.schemeName, "%dividend%"),
						notIlike(mutualFunds.schemeName, "%fixed maturity%"),
						notIlike(mutualFunds.schemeName, "%fmp%"),
						ilike(mutualFunds.schemeName, "%growth%"),
					),
				)
				.orderBy(sql`${mutualFunds.crisilPercentile} DESC NULLS LAST`)
				.limit(12)
				.catch(() => []),

			readDb
				.select({
					symbol: listedStocks.symbol,
					companyName: listedStocks.companyName,
					isin: listedStocks.isin,
					sector: listedStocks.sector,
					currentPrice: listedStocks.currentPrice,
				})
				.from(listedStocks)
				.where(
					and(
						isNotNull(listedStocks.currentPrice),
						sql`${listedStocks.currentPrice}::numeric > 20`,
					),
				)
				.orderBy(sql`${listedStocks.marketCapValue} DESC NULLS LAST`)
				.limit(10)
				.catch(() => []),

			readDb
				.select({
					isin: governmentSecurities.isin,
					securityName: governmentSecurities.securityName,
					yieldToMaturity: governmentSecurities.yieldToMaturity,
					couponRate: governmentSecurities.couponRate,
				})
				.from(governmentSecurities)
				.where(eq(governmentSecurities.tradingStatus, "active"))
				.limit(4)
				.catch(() => []),

			readDb
				.select({
					isin: corporateBonds.isin,
					bondName: corporateBonds.bondName,
					yieldToMaturity: corporateBonds.yieldToMaturity,
					couponRate: corporateBonds.couponRate,
				})
				.from(corporateBonds)
				.where(
					and(
						eq(corporateBonds.tradingStatus, "active"),
						eq(corporateBonds.instrumentStatus, "SELLABLE"),
					),
				)
				.limit(4)
				.catch(() => []),
		]);

		const items: ApprovedCatalogItem[] = [];

		for (const mf of mfRows) {
			if (!mf.schemeCode || !mf.schemeName) continue;
			const ret =
				Number.parseFloat(String(mf.returns3y || mf.returns1y || "12.5")) || 12.5;
			const catLower = String(mf.category || mf.schemeName).toLowerCase();
			const isDebtMf =
				catLower.includes("debt") ||
				catLower.includes("liquid") ||
				catLower.includes("gilt") ||
				catLower.includes("corporate bond") ||
				catLower.includes("short duration");
			items.push({
				symbol: mf.schemeCode,
				name: mf.schemeName,
				isin: mf.isin || undefined,
				assetClass: isDebtMf ? "Debt" : "Mutual Fund",
				subType: mf.category || (isDebtMf ? "Debt Mutual Fund" : "Equity Mutual Fund"),
				expectedReturnPct: Math.max(5.5, Math.min(24, ret)),
				riskLevel: isDebtMf ? "low" : riskTolerance === "conservative" ? "medium" : "medium",
				planLabel: "Regular-Growth",
			});
		}

		for (const st of stockRows) {
			if (!st.symbol || !st.companyName) continue;
			items.push({
				symbol: `NSE:${st.symbol}`,
				name: st.companyName,
				isin: st.isin || undefined,
				assetClass: "Equity",
				subType: st.sector ? `Large Cap Equity (${st.sector})` : "Large Cap Equity",
				expectedReturnPct: riskTolerance === "aggressive" ? 14.5 : 12.5,
				riskLevel: "high",
				planLabel: "Listed-Security",
			});
		}

		for (const gs of gsecRows) {
			if (!gs.isin || !gs.securityName) continue;
			const ytm =
				Number.parseFloat(String(gs.yieldToMaturity || gs.couponRate || gsec10Y)) || gsec10Y;
			items.push({
				symbol: gs.isin,
				name: gs.securityName,
				isin: gs.isin,
				assetClass: "Debt",
				subType: "Government Security",
				expectedReturnPct: Number(ytm.toFixed(2)),
				riskLevel: "low",
				planLabel: "Sovereign-Debt",
			});
		}

		for (const cb of bondRows) {
			if (!cb.isin || !cb.bondName) continue;
			const ytm =
				Number.parseFloat(String(cb.yieldToMaturity || cb.couponRate || gsec10Y + 0.8)) ||
				gsec10Y + 0.8;
			items.push({
				symbol: cb.isin,
				name: cb.bondName,
				isin: cb.isin,
				assetClass: "Debt",
				subType: "AAA/PSU Corporate Bond",
				expectedReturnPct: Number(ytm.toFixed(2)),
				riskLevel: "low",
				planLabel: "Listed-Security",
			});
		}

		return items;
	}

	/**
	 * Generates FASP-AI v1.0 governed portfolio rebalancing recommendations with live MTM,
	 * STCG/LTCG tax-aware reasoning, multi-provider LLM failover, and deterministic fallback.
	 */
	async generatePortfolioRebalancingRecommendations(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
	): Promise<RebalancingRecommendation[]> {
		const t0 = Date.now();
		const userId = userProfile.userId || portfolioData.id || "anonymous";

		try {
			// Auto-upgrade 0% P&L / cost-basis-only holdings to live MTM when needed
			let liveData = portfolioData;
			const allZeroPnl =
				portfolioData.holdings.length > 0 &&
				portfolioData.holdings.every((h) => h.gainLoss === 0 && h.gainLossPercent === 0);
			if (allZeroPnl) {
				const enriched = await this.enrichHoldingsLiveMTM(portfolioData.holdings);
				liveData = {
					...portfolioData,
					totalValue: enriched.totalValue || portfolioData.totalValue,
					totalInvestedValue: enriched.totalInvestedValue,
					holdings: enriched.holdings,
					assetAllocation:
						enriched.assetAllocation.length > 0
							? enriched.assetAllocation
							: portfolioData.assetAllocation,
					performance: enriched.performance,
				};
			}

			const rawPrompt = this.buildRebalancingPrompt(liveData, userProfile);
			const { sanitized: safePrompt } = faspAiGuardrailService.sanitizeInbound(rawPrompt);

			const systemPrompt = `You are an institutional SEBI-compliant portfolio strategist (FASP-AI v1.0 Decision Support System).
Analyze the provided live Mark-to-Market portfolio, STCG/LTCG tax lots, concentration risk, and user risk profile.
NEVER use deterministic profit promises ("guaranteed return", "assured profit", "risk-free", "sure-shot").
For Mutual Funds, recommend ONLY Regular-Growth plans (FintekPro is an AMFI-registered Mutual Fund Distributor; NEVER suggest Direct or IDCW plans).

Return ONLY valid JSON matching:
{
  "recommendations": [
    {
      "title": "Specific recommendation title",
      "priority": "high|medium|low",
      "recommendation": "Probabilistic, risk-aware decision support action",
      "reasoning": "Quantitative rationale referencing drift, concentration, and STCG/LTCG tax impact",
      "expectedImpact": "Expected risk/volatility/diversification impact",
      "actionRequired": "Step requiring explicit client/RIA confirmation",
      "estimatedCost": 0,
      "taxImplication": "STCG (20%) / LTCG (12.5% above ₹1.25L) / Tax-loss harvesting note",
      "timeframe": "immediate|1-3 months|3-6 months",
      "riskLevel": "low|medium|high"
    }
  ]
}`;

			const deterministicFallback = (): {
				recommendations: Array<Record<string, unknown>>;
			} => ({
				recommendations: this.buildDeterministicRebalancingFallback(
					liveData,
					userProfile,
				) as unknown as Array<Record<string, unknown>>,
			});

			const { result: parsed, modelUsed } = await unifiedAIRecommendationEngine.runPrompt<{
				recommendations: Array<Record<string, unknown>>;
			}>({
				systemPrompt,
				prompt: String(safePrompt),
				category: "portfolio_rebalancing",
				responseParser: (text: string) => {
					const obj = extractJsonObject<{ recommendations?: Array<Record<string, unknown>> }>(text);
					if (!obj || !Array.isArray(obj.recommendations) || obj.recommendations.length === 0) {
						throw new Error("Invalid rebalancing JSON structure");
					}
					return { recommendations: obj.recommendations };
				},
				fallback: deterministicFallback,
			});

			const rawList =
				parsed.recommendations && parsed.recommendations.length > 0
					? parsed.recommendations
					: deterministicFallback().recommendations;

			const baseConfidence = this.computeProposalConfidence({
				holdingsCount: liveData.holdings.length,
				usedFallbackModel: modelUsed === "fallback",
				catalogVerifiedRatio: 1,
			});

			const timestamp = new Date().toISOString();
			const factors = [
				`Risk Profile: ${userProfile.riskTolerance}`,
				`Investment Horizon: ${userProfile.timeHorizon}Y`,
				`Live Holdings Analyzed: ${liveData.holdings.length}`,
				"Indian Capital Gains Tax Lots (STCG 20% / LTCG 12.5%)",
				"Single-Asset & Sector Drift Guardrails",
			];

			const governedRecommendations: RebalancingRecommendation[] = rawList.map(
				(rec: Record<string, any>, index: number) => {
					const rawRecText = String(
						rec.recommendation || "Review allocation drift with advisor",
					);
					const rawReasonText = String(rec.reasoning || "Based on portfolio drift analysis");

					const audited = faspAiGuardrailService.auditOutbound(
						`${rawRecText} — ${rawReasonText}`,
						{
							userId,
							riskProfile: userProfile.riskTolerance,
							investmentHorizon: `${userProfile.timeHorizon}Y`,
							factorsConsidered: factors,
							confidenceScore: baseConfidence,
							modelVersion: `${AI_PORTFOLIO_ENGINE_VERSION}/${modelUsed}`,
							inputContext: `Portfolio ${liveData.id} rebalancing (${liveData.holdings.length} holdings)`,
						},
					);

					const priorityRaw = String(rec.priority || "medium").toLowerCase();
					const riskRaw = String(rec.riskLevel || "medium").toLowerCase();

					return {
						id: `rebalance-${liveData.id}-${index + 1}`,
						title: String(rec.title || "Portfolio Allocation Rebalance"),
						priority:
							priorityRaw === "high" || priorityRaw === "low" ? priorityRaw : "medium",
						recommendation: rawRecText.replace(
							/\b(guaranteed?|assured|risk[- ]?free|sure[- ]?shot)\b/gi,
							"historical risk-adjusted",
						),
						reasoning: audited.scrubbedText,
						expectedImpact: String(
							rec.expectedImpact || "Improves risk-adjusted diversification and drift alignment",
						),
						actionRequired: String(
							rec.actionRequired || "Review and confirm execution with your advisor",
						),
						estimatedCost: Number(rec.estimatedCost) || 0,
						taxImplication: String(
							rec.taxImplication || "Evaluate STCG/LTCG tax lot impact prior to redemption",
						),
						timeframe: String(rec.timeframe || "1-3 months"),
						riskLevel: riskRaw === "high" || riskRaw === "low" ? riskRaw : "medium",
						confidenceScore: audited.explainability.confidence_score,
						factorsConsidered: factors,
						modelVersion: String(modelUsed),
						engineVersion: AI_PORTFOLIO_ENGINE_VERSION,
						calculationTimestamp: timestamp,
						disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
					};
				},
			);

			logger.info("[AIPortfolioService] Generated governed rebalancing recommendations", {
				event: "AI_PORTFOLIO_REBALANCE_GENERATED",
				user_id: userId,
				portfolio_id: liveData.id,
				count: governedRecommendations.length,
				model_used: modelUsed,
				confidence_score: baseConfidence,
				latency_ms: Date.now() - t0,
				status: "success",
			});

			return governedRecommendations;
		} catch (error) {
			logger.error("[AIPortfolioService] Rebalancing generation error — serving deterministic fallback", {
				event: "AI_PORTFOLIO_REBALANCE_ERROR",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "degraded_fallback",
				error: error instanceof Error ? error.message : String(error),
			});
			return this.buildDeterministicRebalancingFallback(portfolioData, userProfile);
		}
	}

	/**
	 * Generates an institutional FASP-AI v1.0 governed Investment Proposal grounded against
	 * verified readDb catalog instruments (Regular-Growth MFs, NSE large-caps, active G-Secs/Bonds).
	 */
	async generateInvestmentProposal(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
		additionalCapital: number = 72000,
		clientId?: string,
	): Promise<InvestmentProposal> {
		const t0 = Date.now();
		const effectiveUserId = clientId || userProfile.userId || portfolioData.id || "anonymous";
		const deployableCapital =
			additionalCapital > 0
				? additionalCapital
				: Math.max(25000, Math.round((portfolioData.totalValue || 100000) * 0.1));

		// 1. Live MTM enrichment if holdings had 0% cost-basis placeholders
		let liveData = portfolioData;
		const allZeroPnl =
			portfolioData.holdings.length > 0 &&
			portfolioData.holdings.every((h) => h.gainLoss === 0 && h.gainLossPercent === 0);
		if (allZeroPnl) {
			const enriched = await this.enrichHoldingsLiveMTM(portfolioData.holdings);
			liveData = {
				...portfolioData,
				totalValue: enriched.totalValue || portfolioData.totalValue,
				totalInvestedValue: enriched.totalInvestedValue,
				holdings: enriched.holdings,
				assetAllocation:
					enriched.assetAllocation.length > 0
						? enriched.assetAllocation
						: portfolioData.assetAllocation,
				performance: enriched.performance,
			};
		}

		// 2. Load approved Regular-Growth MF, Listed Equity & Bond catalog + CCIL sovereign yield
		const [approvedCatalog, benchmarks] = await Promise.all([
			this.fetchApprovedCatalogCandidates(userProfile.riskTolerance),
			ccilMarketService.getSovereignBenchmarks().catch(() => null),
		]);
		const gsec10Y =
			benchmarks?.data?.sovereignYields?.find((y) => y.tenor === "10Y")?.yieldPercent ?? 6.82;

		const rawPrompt = this.buildInvestmentProposalPrompt(
			liveData,
			userProfile,
			deployableCapital,
			approvedCatalog,
			gsec10Y,
		);
		const { sanitized: safePrompt } = faspAiGuardrailService.sanitizeInbound(rawPrompt);

		const systemPrompt = `You are an institutional SEBI-compliant Certified Financial Planner (FASP-AI v1.0 Decision Support System).
Construct an investment proposal for Indian markets using ONLY verified instruments from the Approved Catalog provided in the prompt.
CRITICAL COMPLIANCE RULES:
1. FintekPro is a SEBI/AMFI-registered Distributor: for Mutual Funds, ONLY select Regular-Growth plans from the Approved Catalog (NEVER Direct plans or IDCW/Dividend plans).
2. NEVER promise guaranteed, risk-free, or assured returns; express expected returns strictly as probabilistic historical ranges (e.g., "10-13% p.a. historical risk premium").
3. Ensure recommendedInstrument amounts across all buckets sum to exactly ₹${deployableCapital}.
4. Account for Indian STCG (20%), LTCG (12.5% > ₹1.25L), and Debt slab taxation.

Return ONLY valid JSON matching:
{
  "title": "Strategic Investment & Rebalancing Proposal",
  "summary": "Probabilistic executive summary referencing risk profile, macro yield regime, and tax efficiency",
  "totalRecommendedInvestment": ${deployableCapital},
  "recommendations": [
    {
      "assetType": "Equity|Debt|Gold",
      "recommendedAllocation": 55,
      "currentAllocation": 45,
      "suggestedInstruments": [
        {
          "name": "Exact name from Approved Catalog",
          "symbol": "Exact symbol/schemeCode/ISIN from Approved Catalog",
          "type": "Regular-Growth Equity MF | Large Cap Equity | Government Security",
          "recommendedAmount": 25000,
          "reasoning": "Suitability & macro alignment rationale",
          "riskLevel": "low|medium|high",
          "expectedReturn": "10-13% p.a. historical range"
        }
      ],
      "rebalancingActions": [
        {
          "title": "Action title",
          "priority": "high|medium|low",
          "recommendation": "Action requiring client/advisor approval",
          "reasoning": "Tax-aware drift rationale",
          "expectedImpact": "Risk-adjusted portfolio improvement",
          "actionRequired": "Confirm order in FintekPro Proposal Desk",
          "timeframe": "immediate|1-3 months",
          "riskLevel": "low|medium|high"
        }
      ]
    }
  ],
  "riskAssessment": {
    "overallRisk": "low|medium|high",
    "riskFactors": ["Factor 1", "Factor 2"],
    "mitigationStrategies": ["Mitigation 1", "Mitigation 2"]
  },
  "expectedOutcomes": {
    "shortTerm": "6-12 month probabilistic outlook",
    "mediumTerm": "1-3 year compounding outlook",
    "longTerm": "3+ year goal-aligned wealth trajectory"
  },
  "implementationPlan": [
    {
      "phase": 1,
      "title": "Phase 1 title",
      "actions": ["Action 1", "Action 2"],
      "timeframe": "Immediate (upon client confirmation)",
      "priority": "high"
    }
  ]
}`;

		const fallbackBuilder = () =>
			this.buildDeterministicProposalPayload(
				liveData,
				userProfile,
				deployableCapital,
				approvedCatalog,
				gsec10Y,
			);

		const { result: aiResponse, modelUsed } = await unifiedAIRecommendationEngine.runPrompt<
			Record<string, any>
		>({
			systemPrompt,
			prompt: String(safePrompt),
			category: "investment_proposal",
			responseParser: (text: string) => {
				const obj = extractJsonObject<Record<string, any>>(text);
				if (!obj || !Array.isArray(obj.recommendations) || obj.recommendations.length === 0) {
					throw new Error("Invalid investment proposal JSON structure");
				}
				return obj;
			},
			fallback: fallbackBuilder,
		});

		// 3. Ground & verify suggested instruments against Approved Catalog (eliminate Direct MFs & hallucinations)
		const { groundedRecommendations, verifiedRatio, weightedExpectedReturnPct } =
			this.groundAndReconcileProposalBuckets(
				aiResponse.recommendations || [],
				approvedCatalog,
				deployableCapital,
				liveData,
				userProfile,
			);

		const confidenceScore = this.computeProposalConfidence({
			holdingsCount: liveData.holdings.length,
			usedFallbackModel: modelUsed === "fallback",
			catalogVerifiedRatio: verifiedRatio,
		});

		const factorsConsidered = [
			`Client Risk Profile: ${userProfile.riskTolerance}`,
			`Investment Horizon: ${userProfile.timeHorizon}Y`,
			`Client Segment: ${userProfile.userSegment || "retail"}`,
			`India 10Y G-Sec Sovereign Yield: ${gsec10Y.toFixed(2)}%`,
			`Live MTM Holdings Evaluated: ${liveData.holdings.length}`,
			"SEBI Distributor Regular-Growth MF Mandate",
			"STCG (20%) & LTCG (12.5%) Tax-Lot Optimization",
		];

		const rawSummary = String(
			aiResponse.summary ||
				`Diversified ${userProfile.riskTolerance} allocation across SEBI-compliant Regular-Growth funds, sovereign/AAA debt, and liquid large-cap equities.`,
		);

		// 4. Run AAGE Governance + FASP-AI Outbound Guardrail Scrubbing
		const aageRiskProfile: "low" | "medium" | "high" =
			userProfile.riskTolerance === "conservative"
				? "low"
				: userProfile.riskTolerance === "aggressive"
					? "high"
					: "medium";
		const aageHorizon: "short" | "medium" | "long" =
			userProfile.timeHorizon <= 3
				? "short"
				: userProfile.timeHorizon <= 7
					? "medium"
					: "long";
		const aageSegment: "retail" | "hni" | "corporate" =
			userProfile.userSegment === "corporate"
				? "corporate"
				: userProfile.userSegment && userProfile.userSegment !== "retail"
					? "hni"
					: "retail";

		const governanceResult = await aiGovernanceEngine
			.validateAndResolve({
				user_id: effectiveUserId,
				query: `Generate investment proposal for portfolio ${liveData.id}`,
				ai_output: {
					recommendation: rawSummary,
					confidence_score: confidenceScore / 100,
					factors_considered: factorsConsidered,
					model_version: `${AI_PORTFOLIO_ENGINE_VERSION}/${modelUsed}`,
					timestamp: new Date().toISOString(),
				},
				user_profile: {
					risk_profile: aageRiskProfile,
					investment_horizon: aageHorizon,
					kyc_status: "verified",
					user_segment: aageSegment,
				},
				trace_id: `prop-${liveData.id}-${Date.now()}`,
			})
			.catch(() => null);

		const governedText =
			governanceResult?.final_output &&
			"recommendation" in governanceResult.final_output
				? governanceResult.final_output.recommendation
				: rawSummary;

		const outboundAudit = faspAiGuardrailService.auditOutbound(
			governedText,
			{
				userId: effectiveUserId,
				riskProfile: userProfile.riskTolerance,
				recommendedAssetRisk: userProfile.riskTolerance,
				investmentHorizon: `${userProfile.timeHorizon}Y`,
				factorsConsidered,
				formulaApplied:
					"Strategic SEBI Suitability Target Band + Exact Capital Reconciliation + Catalog Grounding",
				intermediateSteps: [
					`Live MTM Portfolio Value: ₹${liveData.totalValue.toLocaleString("en-IN")}`,
					`Deployable Capital: ₹${deployableCapital.toLocaleString("en-IN")}`,
					`Catalog Verification Ratio: ${(verifiedRatio * 100).toFixed(0)}%`,
					`Weighted Expected Portfolio Return: ${weightedExpectedReturnPct.toFixed(2)}% p.a.`,
				],
				confidenceScore,
				modelVersion: `${AI_PORTFOLIO_ENGINE_VERSION}/${modelUsed}`,
				inputContext: `Investment proposal for portfolio ${liveData.id} with ₹${deployableCapital} capital`,
			},
		);

		const finalConfidence = outboundAudit.explainability.confidence_score;
		const humanReviewRequired =
			finalConfidence < 60 ||
			Boolean(governanceResult?.decision === "BLOCK") ||
			outboundAudit.deterministicViolations.length > 0;

		const calcTimestamp = outboundAudit.explainability.calculation_timestamp;
		const overallRisk: "low" | "medium" | "high" =
			userProfile.riskTolerance === "conservative"
				? "low"
				: userProfile.riskTolerance === "aggressive"
					? "high"
					: "medium";

		const faspEnvelope: FaspAiEnvelope = {
			...outboundAudit.explainability,
			model_version: String(modelUsed),
			risk_profile: userProfile.riskTolerance,
			investment_horizon: `${userProfile.timeHorizon}Y`,
			user_segment: userProfile.userSegment || "retail",
			mandatory_disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			human_advisor_review_required: humanReviewRequired,
		};

		const proposal: InvestmentProposal = {
			id: `proposal-${Date.now()}-${liveData.id.slice(0, 8)}`,
			title: String(aiResponse.title || "FASP-AI Governed Investment Proposal"),
			summary: outboundAudit.scrubbedText,
			totalRecommendedInvestment: deployableCapital,
			recommendations: groundedRecommendations,
			riskAssessment: {
				overallRisk,
				riskFactors: Array.isArray(aiResponse.riskAssessment?.riskFactors)
					? aiResponse.riskAssessment.riskFactors.map(String)
					: [
							"Equity market drawdowns and earnings volatility",
							`Interest rate sensitivity around ${gsec10Y.toFixed(2)}% 10Y G-Sec yield`,
							"Rebalancing STCG/LTCG tax and exit-load friction",
						],
				mitigationStrategies: Array.isArray(
					aiResponse.riskAssessment?.mitigationStrategies,
				)
					? aiResponse.riskAssessment.mitigationStrategies.map(String)
					: [
							"Staggered deployment via monthly SIP / STP tranches",
							"Diversification across Regular-Growth funds, sovereign debt, and gold hedge",
							"Quarterly drift-triggered rebalancing with advisor confirmation",
						],
			},
			expectedOutcomes: {
				shortTerm: String(
					aiResponse.expectedOutcomes?.shortTerm ||
						"6–12M: Portfolio drift alignment, sovereign yield carry, and downside volatility dampening.",
				),
				mediumTerm: String(
					aiResponse.expectedOutcomes?.mediumTerm ||
						"1–3Y: Tax-efficient LTCG compounding aligned with moderate inflation corridors.",
				),
				longTerm: String(
					aiResponse.expectedOutcomes?.longTerm ||
						`3Y+ (${userProfile.timeHorizon}Y horizon): Disciplined risk-adjusted wealth compounding (~${weightedExpectedReturnPct.toFixed(1)}% p.a. historical benchmark range; not assured).`,
				),
			},
			implementationPlan: Array.isArray(aiResponse.implementationPlan) &&
				aiResponse.implementationPlan.length > 0
				? aiResponse.implementationPlan.map((phase: Record<string, unknown>, idx: number) => ({
						phase: Number(phase.phase) || idx + 1,
						title: String(phase.title || `Phase ${idx + 1}: Portfolio Execution`),
						actions: Array.isArray(phase.actions)
							? phase.actions.map(String)
							: ["Review and confirm recommended allocation with advisor"],
						timeframe: String(phase.timeframe || "1 month"),
						priority:
							phase.priority === "high" || phase.priority === "low"
								? phase.priority
								: "medium",
					}))
				: [
						{
							phase: 1,
							title: "Advisor/Client Review & Core Debt/Equity Deployment",
							actions: [
								"Review FASP-AI suitability and tax-lot diagnostics",
								"Confirm core Regular-Growth MF & sovereign debt allocation",
							],
							timeframe: "Immediate (upon confirmation)",
							priority: "high",
						},
						{
							phase: 2,
							title: "Systematic SIP/STP Execution & Drift Monitoring",
							actions: [
								"Activate monthly SIP tranches to average entry valuations",
								"Review drift thresholds at next quarterly rebalance cycle",
							],
							timeframe: "1-3 months",
							priority: "medium",
						},
					],
			generatedAt: new Date(calcTimestamp),
			validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
			engine_version: AI_PORTFOLIO_ENGINE_VERSION,
			model_version: String(modelUsed),
			calculation_timestamp: calcTimestamp,
			confidence_score: finalConfidence,
			factors_considered: factorsConsidered,
			formula_applied:
				"Strategic SEBI Suitability Target Band + Exact Capital Reconciliation + Catalog Grounding",
			intermediate_steps: outboundAudit.explainability.intermediate_steps || [],
			disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			human_advisor_review_required: humanReviewRequired,
			faspAiMetadata: faspEnvelope,
		};

		if (clientId) {
			await this.saveAIProposalToDatabase(
				proposal,
				clientId,
				liveData.id,
				weightedExpectedReturnPct,
			).catch((err) => {
				logger.warn("[AIPortfolioService] Proposal DB persistence skipped/degraded", {
					event: "AI_PROPOSAL_PERSIST_WARN",
					user_id: clientId,
					error: err instanceof Error ? err.message : String(err),
				});
			});
		}

		logger.info("[AIPortfolioService] Generated governed investment proposal", {
			event: "AI_INVESTMENT_PROPOSAL_GENERATED",
			user_id: effectiveUserId,
			portfolio_id: liveData.id,
			deployable_capital: deployableCapital,
			confidence_score: finalConfidence,
			catalog_verified_ratio: Number(verifiedRatio.toFixed(2)),
			model_used: modelUsed,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return proposal;
	}

	/**
	 * Generates and persists a monthly surplus allocation proposal for an explicit portfolio.
	 */
	async generateMonthlySurplusProposal(
		clientId: string,
		portfolioId: string,
		userProfile: UserProfile,
		monthlySurplus: number = 72000,
	): Promise<string> {
		const portfolioData = await this.buildLivePortfolioData(portfolioId, clientId);
		const aiProposal = await this.generateInvestmentProposal(
			portfolioData,
			{ ...userProfile, userId: clientId },
			monthlySurplus,
			clientId,
		);
		return aiProposal.id;
	}

	/**
	 * Generates a governed monthly surplus allocation proposal directly from userId + targetAmount.
	 * Powers POST /api/proposals/generate-ai (replacing the broken geminiService stub).
	 */
	async generateMonthlySurplusAllocationProposal(
		userId: string,
		targetAmount: number = 72000,
	): Promise<InvestmentProposal> {
		const userPortfolios = await readDb
			.select()
			.from(portfolios)
			.where(eq(portfolios.userId, userId))
			.limit(1)
			.catch(() => []);

		const primaryPortfolioId = userPortfolios[0]?.id || `user-surplus-${userId}`;
		const portfolioData = await this.buildLivePortfolioData(primaryPortfolioId, userId);

		const storedProfile = await this.storage.getUserProfile(userId).catch(() => null);
		const rawRisk = String((storedProfile as any)?.riskTolerance || "moderate").toLowerCase();
		const riskTolerance: UserProfile["riskTolerance"] =
			rawRisk === "conservative" || rawRisk === "aggressive" ? rawRisk : "moderate";

		const userProfile: UserProfile = {
			userId,
			age: Number((storedProfile as any)?.age) || 35,
			riskTolerance,
			investmentGoals: Array.isArray((storedProfile as any)?.investmentGoals)
				? (storedProfile as any).investmentGoals
				: ["wealth_creation", "tax_efficient_compounding"],
			timeHorizon: Number((storedProfile as any)?.timeHorizon) || 10,
			monthlyIncome: Number((storedProfile as any)?.monthlyIncome) || undefined,
		};

		return this.generateInvestmentProposal(
			portfolioData,
			userProfile,
			Math.max(1000, Number(targetAmount) || 72000),
			userPortfolios[0]?.id ? userId : undefined,
		);
	}

	/**
	 * Grounds LLM-suggested instruments against the verified readDb catalog, scrubs any Direct/IDCW
	 * Mutual Fund leakage, and reconciles recommended Rupee amounts to sum to exact deployableCapital.
	 */
	private groundAndReconcileProposalBuckets(
		rawBuckets: Array<Record<string, any>>,
		approvedCatalog: ApprovedCatalogItem[],
		deployableCapital: number,
		portfolioData: PortfolioData,
		userProfile: UserProfile,
	): {
		groundedRecommendations: InvestmentProposal["recommendations"];
		verifiedRatio: number;
		weightedExpectedReturnPct: number;
	} {
		const bySymbol = new Map<string, ApprovedCatalogItem>();
		const byNameLower = new Map<string, ApprovedCatalogItem>();
		for (const item of approvedCatalog) {
			bySymbol.set(item.symbol.toUpperCase(), item);
			bySymbol.set(item.symbol.toUpperCase().replace(/^NSE:/, ""), item);
			byNameLower.set(item.name.toLowerCase(), item);
		}

		const equityPool = approvedCatalog.filter(
			(c) => c.assetClass === "Mutual Fund" || c.assetClass === "Equity",
		);
		const debtPool = approvedCatalog.filter((c) => c.assetClass === "Debt");

		let totalInstruments = 0;
		let verifiedCount = 0;

		const currentAllocByType = new Map<string, number>();
		for (const a of portfolioData.assetAllocation) {
			currentAllocByType.set(this.normalizeAssetCategory(a.assetType), a.percentage);
		}

		const buckets: Array<Record<string, any>> =
			rawBuckets.length > 0
				? rawBuckets
				: this.buildDeterministicProposalPayload(
						portfolioData,
						userProfile,
						deployableCapital,
						approvedCatalog,
						6.82,
					).recommendations;

		const grounded: InvestmentProposal["recommendations"] = buckets.map(
			(rec: Record<string, any>) => {
			const bucketType = this.normalizeAssetCategory(String(rec.assetType || "Equity"));
			const currentAlloc =
				Number(rec.currentAllocation) || currentAllocByType.get(bucketType) || 0;
			const targetBand = STRATEGIC_ALLOCATION_TARGETS[userProfile.riskTolerance];
			const recommendedAlloc =
				Number(rec.recommendedAllocation) ||
				(bucketType === "Debt"
					? targetBand.Debt
					: bucketType === "Gold"
						? targetBand.Gold
						: targetBand.Equity);

			const rawInstruments: Array<Record<string, any>> = Array.isArray(rec.suggestedInstruments)
				? rec.suggestedInstruments
				: [];

			const suggestedInstruments: SuggestedInstrument[] = rawInstruments.map((inst, idx) => {
				totalInstruments++;
				const rawSym = String(inst.symbol || "").trim().toUpperCase();
				const rawName = String(inst.name || "").trim();
				const isProhibitedDirectOrIdcw =
					/\b(direct|idcw|dividend)\b/i.test(rawName) || /\bdirect\b/i.test(String(inst.type || ""));

				let matched =
					!isProhibitedDirectOrIdcw
						? bySymbol.get(rawSym) ||
							bySymbol.get(rawSym.replace(/^NSE:/, "")) ||
							byNameLower.get(rawName.toLowerCase())
						: undefined;

				if (!matched) {
					// Substitute from verified SEBI-compliant catalog pool for the bucket
					const pool = bucketType === "Debt" ? debtPool : equityPool;
					if (pool.length > 0) {
						matched = pool[idx % pool.length];
					}
				} else {
					verifiedCount++;
				}

				if (matched) {
					verifiedCount = Math.min(totalInstruments, verifiedCount + (rawSym ? 0 : 1));
					const lowBand = Math.max(5, matched.expectedReturnPct - 1.5).toFixed(1);
					const highBand = (matched.expectedReturnPct + 1.5).toFixed(1);
					return {
						name: matched.name,
						symbol: matched.symbol,
						isin: matched.isin,
						type: `${matched.subType} (${matched.planLabel})`,
						planType: matched.planLabel,
						recommendedAmount: Math.max(0, Math.round(Number(inst.recommendedAmount) || 0)),
						reasoning: String(
							inst.reasoning ||
								`Selected from FintekPro SEBI-verified ${matched.planLabel} catalog aligned with ${userProfile.riskTolerance} risk suitability.`,
						),
						riskLevel: matched.riskLevel,
						expectedReturn: `${lowBand}–${highBand}% p.a. historical range`,
						catalogVerified: true,
					};
				}

				return {
					name: isProhibitedDirectOrIdcw
						? rawName.replace(/\bDirect\b/gi, "Regular").replace(/\b(IDCW|Dividend)\b/gi, "Growth")
						: rawName || `${bucketType} Regular-Growth Allocation`,
					symbol: rawSym || "REGULAR-GROWTH-BASKET",
					type: `${bucketType} (Regular-Growth)`,
					planType: "Regular-Growth",
					recommendedAmount: Math.max(0, Math.round(Number(inst.recommendedAmount) || 0)),
					reasoning: String(inst.reasoning || `Aligned with ${userProfile.riskTolerance} risk band.`),
					riskLevel:
						bucketType === "Debt" ? "low" : bucketType === "Gold" ? "medium" : "medium",
					expectedReturn: bucketType === "Debt" ? "6.8–7.8% p.a." : "10.5–13.5% p.a.",
					catalogVerified: false,
				};
			});

			const rebalancingActions: RebalancingRecommendation[] = Array.isArray(
				rec.rebalancingActions,
			)
				? rec.rebalancingActions.map((act: Record<string, unknown>, idx: number) => ({
						id: `action-${portfolioData.id}-${bucketType}-${idx + 1}`,
						title: String(act.title || `Align ${bucketType} Weight`),
						priority:
							act.priority === "high" || act.priority === "low" ? act.priority : "medium",
						recommendation: String(
							act.recommendation || `Adjust ${bucketType} toward ${recommendedAlloc}% target`,
						),
						reasoning: String(act.reasoning || "Reduces strategic drift and concentration risk"),
						expectedImpact: String(act.expectedImpact || "Improves Sharpe & drawdown resilience"),
						actionRequired: String(act.actionRequired || "Confirm order with advisor"),
						timeframe: String(act.timeframe || "1-3 months"),
						riskLevel:
							act.riskLevel === "high" || act.riskLevel === "low" ? act.riskLevel : "medium",
					}))
				: [];

			return {
				assetType: bucketType,
				recommendedAllocation: recommendedAlloc,
				currentAllocation: Number(currentAlloc.toFixed(2)),
				suggestedInstruments,
				rebalancingActions,
			};
		});

		// Exact capital reconciliation across all suggestedInstruments so sum === deployableCapital
		const flatInstruments = grounded.flatMap((g) => g.suggestedInstruments);
		if (flatInstruments.length > 0) {
			const currentSum = flatInstruments.reduce((s, i) => s + i.recommendedAmount, 0);
			if (currentSum <= 0) {
				const base = Math.floor(deployableCapital / flatInstruments.length);
				let rem = deployableCapital - base * flatInstruments.length;
				for (const inst of flatInstruments) {
					inst.recommendedAmount = base + (rem > 0 ? 1 : 0);
					if (rem > 0) rem--;
				}
			} else if (currentSum !== deployableCapital) {
				const scale = deployableCapital / currentSum;
				let running = 0;
				for (let i = 0; i < flatInstruments.length; i++) {
					if (i === flatInstruments.length - 1) {
						flatInstruments[i].recommendedAmount = Math.max(0, deployableCapital - running);
					} else {
						const scaled = Math.round(flatInstruments[i].recommendedAmount * scale);
						flatInstruments[i].recommendedAmount = scaled;
						running += scaled;
					}
				}
			}

			for (const inst of flatInstruments) {
				inst.allocationPercent =
					deployableCapital > 0
						? Number(((inst.recommendedAmount / deployableCapital) * 100).toFixed(2))
						: 0;
			}
		}

		// Compute weighted expected return from catalog-backed instruments
		let weightedReturnSum = 0;
		let totalAmt = 0;
		for (const inst of flatInstruments) {
			const catMatch = bySymbol.get(inst.symbol.toUpperCase());
			const estRet = catMatch?.expectedReturnPct ?? (inst.riskLevel === "low" ? 7.2 : 12.0);
			weightedReturnSum += estRet * inst.recommendedAmount;
			totalAmt += inst.recommendedAmount;
		}
		const weightedExpectedReturnPct =
			totalAmt > 0 ? weightedReturnSum / totalAmt : 10.5;

		const verifiedRatio =
			totalInstruments > 0 ? Math.min(1, verifiedCount / totalInstruments) : 1;

		return {
			groundedRecommendations: grounded,
			verifiedRatio,
			weightedExpectedReturnPct,
		};
	}

	/**
	 * Computes data-backed confidence score (55–92%) instead of legacy hardcoded "85.5".
	 */
	private computeProposalConfidence(params: {
		holdingsCount: number;
		usedFallbackModel: boolean;
		catalogVerifiedRatio: number;
	}): number {
		let score = 74;
		if (params.holdingsCount >= 3) score += 6;
		else if (params.holdingsCount === 0) score -= 6;
		score += Math.round(params.catalogVerifiedRatio * 10);
		if (params.usedFallbackModel) score -= 8;
		return Math.max(55, Math.min(92, score));
	}

	/**
	 * Deterministic rebalancing fallback when all external LLM providers are unavailable or rate-limited.
	 */
	private buildDeterministicRebalancingFallback(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
	): RebalancingRecommendation[] {
		const target = STRATEGIC_ALLOCATION_TARGETS[userProfile.riskTolerance];
		const timestamp = new Date().toISOString();
		const recs: RebalancingRecommendation[] = [];

		const currentEq =
			portfolioData.assetAllocation
				.filter((a) => this.normalizeAssetCategory(a.assetType) === "Equity")
				.reduce((s, a) => s + a.percentage, 0) || 0;
		const eqDrift = currentEq - target.Equity;

		if (Math.abs(eqDrift) >= 5 || portfolioData.holdings.length === 0) {
			recs.push({
				id: `rebalance-${portfolioData.id}-drift-1`,
				title:
					eqDrift > 0
						? `Trim Equity Overweight (${currentEq.toFixed(1)}% vs ${target.Equity}% Target)`
						: `Build Core Equity Allocation Toward ${target.Equity}% Target`,
				priority: Math.abs(eqDrift) >= 12 ? "high" : "medium",
				recommendation:
					eqDrift > 0
						? `Gradually reallocate ${eqDrift.toFixed(1)}% excess equity exposure into sovereign/AAA debt & Regular-Growth short-duration funds, prioritizing LTCG-eligible lots (>365 days).`
						: `Deploy incremental SIP/STP tranches into Regular-Growth flexi-cap and large-cap funds to close the ${Math.abs(eqDrift).toFixed(1)}% equity underweight.`,
				reasoning: `Strategic target for a ${userProfile.riskTolerance} investor (${userProfile.timeHorizon}Y horizon) is ${target.Equity}% Equity / ${target.Debt}% Debt / ${target.Gold}% Gold.--- *${FaspAiGuardrailService.MANDATORY_DISCLAIMER}*`,
				expectedImpact: "Aligns portfolio volatility and drawdown budget with SEBI suitability tier.",
				actionRequired: "Review LTCG/STCG tax lots and confirm order in Proposal Desk.",
				estimatedCost: 0,
				taxImplication:
					"Prioritize LTCG lots (12.5% above ₹1.25L annual exemption) over STCG lots (20%).",
				timeframe: "1-3 months",
				riskLevel: "medium",
				confidenceScore: 76,
				factorsConsidered: [
					`Risk Profile: ${userProfile.riskTolerance}`,
					`Equity Drift: ${eqDrift.toFixed(1)}%`,
				],
				modelVersion: "deterministic-quant-v2",
				engineVersion: AI_PORTFOLIO_ENGINE_VERSION,
				calculationTimestamp: timestamp,
				disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			});
		}

		// Concentration & Tax-Loss Harvesting checks on actual live MTM holdings
		const totalVal = portfolioData.totalValue || 1;
		const concentrated = [...portfolioData.holdings]
			.sort((a, b) => b.currentValue - a.currentValue)
			.find((h) => (h.currentValue / totalVal) * 100 > 20);

		if (concentrated) {
			const weightPct = ((concentrated.currentValue / totalVal) * 100).toFixed(1);
			recs.push({
				id: `rebalance-${portfolioData.id}-conc-2`,
				title: `Cap Single-Holding Concentration in ${concentrated.symbol} (${weightPct}%)`,
				priority: "high",
				recommendation: `Reduce ${concentrated.symbol} toward the 15–20% single-security guardrail cap upon advisor confirmation.`,
				reasoning: `${concentrated.symbol} represents ${weightPct}% of total portfolio value (${concentrated.taxBucket || "LTCG"} bucket, P&L ${concentrated.gainLossPercent.toFixed(1)}%).--- *${FaspAiGuardrailService.MANDATORY_DISCLAIMER}*`,
				expectedImpact: "Lowers idiosyncratic single-issuer drawdown risk.",
				actionRequired: "Confirm partial trim quantity with your advisor.",
				estimatedCost: concentrated.estimatedTaxImpact || 0,
				taxImplication: `Estimated capital gains tax friction: ₹${(concentrated.estimatedTaxImpact || 0).toLocaleString("en-IN")} (${concentrated.taxBucket || "LTCG"}).`,
				timeframe: "1-3 months",
				riskLevel: "medium",
				confidenceScore: 80,
				modelVersion: "deterministic-quant-v2",
				engineVersion: AI_PORTFOLIO_ENGINE_VERSION,
				calculationTimestamp: timestamp,
				disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			});
		}

		const lossCandidate = portfolioData.holdings.find((h) => h.gainLossPercent <= -10);
		if (lossCandidate) {
			recs.push({
				id: `rebalance-${portfolioData.id}-tlh-3`,
				title: `Evaluate Tax-Loss Harvesting on ${lossCandidate.symbol} (${lossCandidate.gainLossPercent.toFixed(1)}%)`,
				priority: "medium",
				recommendation: `Review unrealized loss of ₹${Math.abs(Math.round(lossCandidate.gainLoss)).toLocaleString("en-IN")} in ${lossCandidate.symbol} to offset realized STCG/LTCG gains before fiscal year-end.`,
				reasoning: `Unrealized loss position can offset taxable capital gains under Indian Income Tax set-off rules while rotating into higher-quality Regular-Growth sector exposure.--- *${FaspAiGuardrailService.MANDATORY_DISCLAIMER}*`,
				expectedImpact: "Improves post-tax portfolio compounding efficiency.",
				actionRequired: "Consult CA/RIA advisor before harvesting loss lot.",
				estimatedCost: 0,
				taxImplication: `Potential capital loss offset base: ₹${Math.abs(Math.round(lossCandidate.gainLoss)).toLocaleString("en-IN")}.`,
				timeframe: "1-3 months",
				riskLevel: "low",
				confidenceScore: 78,
				modelVersion: "deterministic-quant-v2",
				engineVersion: AI_PORTFOLIO_ENGINE_VERSION,
				calculationTimestamp: timestamp,
				disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			});
		}

		if (recs.length === 0) {
			recs.push({
				id: `rebalance-${portfolioData.id}-steady-1`,
				title: "Maintain Core Allocation & Continue Systematic SIP Discipline",
				priority: "low",
				recommendation:
					"Portfolio weights are within strategic drift guardrails; continue scheduled Regular-Growth SIP contributions.",
				reasoning: `Current asset mix aligns with ${userProfile.riskTolerance} risk bands without breaching single-security limits.--- *${FaspAiGuardrailService.MANDATORY_DISCLAIMER}*`,
				expectedImpact: "Avoids unnecessary brokerage, exit-load, and STCG tax drag.",
				actionRequired: "Next scheduled drift review in 90 days.",
				estimatedCost: 0,
				taxImplication: "Zero tax drag from holding steady.",
				timeframe: "3-6 months",
				riskLevel: "low",
				confidenceScore: 82,
				modelVersion: "deterministic-quant-v2",
				engineVersion: AI_PORTFOLIO_ENGINE_VERSION,
				calculationTimestamp: timestamp,
				disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
			});
		}

		return recs;
	}

	/**
	 * Deterministic investment proposal payload grounded in readDb Regular-Growth MFs, equities & sovereign debt.
	 */
	private buildDeterministicProposalPayload(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
		deployableCapital: number,
		approvedCatalog: ApprovedCatalogItem[],
		gsec10Y: number,
	): Record<string, any> {
		const target = STRATEGIC_ALLOCATION_TARGETS[userProfile.riskTolerance];
		const eqAmt = Math.round((deployableCapital * (target.Equity + target.Gold)) / 100);
		const debtAmt = Math.max(0, deployableCapital - eqAmt);

		const eqCandidate = approvedCatalog.find((c) => c.assetClass === "Mutual Fund") ||
			approvedCatalog.find((c) => c.assetClass === "Equity") || {
				symbol: "REGULAR-FLEXICAP-GROWTH",
				name: "Diversified Flexi Cap Fund - Regular Plan - Growth",
				subType: "Flexi Cap Mutual Fund",
				expectedReturnPct: 12.5,
				riskLevel: "medium" as const,
				planLabel: "Regular-Growth" as const,
			};

		const debtCandidate = approvedCatalog.find((c) => c.assetClass === "Debt") || {
			symbol: "IN0020230085",
			name: `GOI Sovereign Benchmark G-Sec (${gsec10Y.toFixed(2)}% Yield)`,
			subType: "Government Security",
			expectedReturnPct: gsec10Y,
			riskLevel: "low" as const,
			planLabel: "Sovereign-Debt" as const,
		};

		return {
			title: `FASP-AI Strategic ${userProfile.riskTolerance.charAt(0).toUpperCase() + userProfile.riskTolerance.slice(1)} Portfolio Proposal`,
			summary: `Quantitative multi-asset deployment of ₹${deployableCapital.toLocaleString("en-IN")} calibrated to ${userProfile.riskTolerance} risk tolerance (${userProfile.timeHorizon}Y horizon) and ${gsec10Y.toFixed(2)}% sovereign 10Y G-Sec yield benchmark.`,
			totalRecommendedInvestment: deployableCapital,
			recommendations: [
				{
					assetType: "Equity",
					recommendedAllocation: target.Equity + target.Gold,
					currentAllocation:
						portfolioData.assetAllocation.find(
							(a) => this.normalizeAssetCategory(a.assetType) === "Equity",
						)?.percentage || 0,
					suggestedInstruments: [
						{
							name: eqCandidate.name,
							symbol: eqCandidate.symbol,
							type: `${eqCandidate.subType} (${eqCandidate.planLabel})`,
							recommendedAmount: eqAmt,
							reasoning: `Core compounding allocation via SEBI-compliant ${eqCandidate.planLabel} selection.`,
							riskLevel: eqCandidate.riskLevel,
							expectedReturn: `${(eqCandidate.expectedReturnPct - 1.5).toFixed(1)}–${(eqCandidate.expectedReturnPct + 1.5).toFixed(1)}% p.a. historical range`,
						},
					],
					rebalancingActions: [],
				},
				{
					assetType: "Debt",
					recommendedAllocation: target.Debt,
					currentAllocation:
						portfolioData.assetAllocation.find(
							(a) => this.normalizeAssetCategory(a.assetType) === "Debt",
						)?.percentage || 0,
					suggestedInstruments: [
						{
							name: debtCandidate.name,
							symbol: debtCandidate.symbol,
							type: `${debtCandidate.subType} (${debtCandidate.planLabel})`,
							recommendedAmount: debtAmt,
							reasoning: `Anchors downside volatility and locks sovereign/AAA fixed-income carry near ${gsec10Y.toFixed(2)}%.`,
							riskLevel: "low",
							expectedReturn: `${gsec10Y.toFixed(1)}–${(gsec10Y + 0.8).toFixed(1)}% p.a. yield carry`,
						},
					],
					rebalancingActions: [],
				},
			],
		};
	}

	/**
	 * Persists AI-generated proposal to database with dynamic confidence, model version, and expected return.
	 */
	private async saveAIProposalToDatabase(
		aiProposal: InvestmentProposal,
		clientId: string,
		portfolioId: string,
		weightedExpectedReturnPct: number,
	): Promise<string> {
		const timeHorizonCode =
			aiProposal.faspAiMetadata.investment_horizon &&
			Number.parseInt(aiProposal.faspAiMetadata.investment_horizon, 10) >= 5
				? "long_term"
				: Number.parseInt(aiProposal.faspAiMetadata.investment_horizon || "3", 10) <= 2
					? "short_term"
					: "medium_term";

		const proposalData = {
			id: aiProposal.id,
			clientId,
			portfolioId,
			proposalSource: "ai" as const,
			aiModelVersion: `${aiProposal.engine_version}/${aiProposal.model_version}`,
			aiConfidenceScore: aiProposal.confidence_score.toFixed(1),
			title: aiProposal.title,
			description: aiProposal.summary,
			totalInvestmentAmount: aiProposal.totalRecommendedInvestment.toString(),
			riskProfile: aiProposal.riskAssessment.overallRisk,
			timeHorizon: timeHorizonCode,
			expectedReturns: weightedExpectedReturnPct.toFixed(2),
			expectedRisk: aiProposal.riskAssessment.overallRisk,
			recommendations: aiProposal.recommendations,
			validUntil: aiProposal.validUntil,
		};

		const savedProposal = await this.storage.createInvestmentProposal(proposalData);

		for (const recommendation of aiProposal.recommendations) {
			for (const instrument of recommendation.suggestedInstruments) {
				const allocPct =
					aiProposal.totalRecommendedInvestment > 0
						? (instrument.recommendedAmount / aiProposal.totalRecommendedInvestment) * 100
						: 0;
				const itemData = {
					proposalId: savedProposal.id,
					productType: this.mapInstrumentTypeToProductType(instrument.type),
					productCode: instrument.symbol,
					productName: instrument.name,
					recommendedAmount: instrument.recommendedAmount.toString(),
					allocationPercentage: allocPct.toFixed(2),
					investmentType: "sip",
					sipAmount: Math.max(500, Math.round(instrument.recommendedAmount / 12)).toString(),
					sipFrequency: "monthly",
					sipDuration: 12,
					selectionReason: instrument.reasoning,
					expectedOutcome: instrument.expectedReturn || "Historical risk-adjusted market return",
					suitabilityScore: Math.max(1, Math.min(10, Math.round(aiProposal.confidence_score / 10))),
					riskRating: this.mapRiskLevelToRating(instrument.riskLevel),
				};

				await this.storage.createProposalItem(itemData);
			}
		}

		return savedProposal.id;
	}

	private normalizeAssetCategory(raw: string): string {
		const lower = (raw || "equity").toLowerCase();
		if (lower.includes("debt") || lower.includes("bond") || lower.includes("fd") || lower.includes("gsec")) {
			return "Debt";
		}
		if (lower.includes("gold") || lower.includes("silver") || lower.includes("sgb") || lower.includes("commod")) {
			return "Gold";
		}
		if (lower.includes("reit") || lower.includes("invit") || lower.includes("real")) {
			return "Real Estate / InvIT";
		}
		return "Equity";
	}

	private mapInstrumentTypeToProductType(instrumentType: string): string {
		const lower = (instrumentType || "").toLowerCase();
		if (lower.includes("mutual") || lower.includes("mf") || lower.includes("regular-growth")) {
			return "mutual_fund";
		}
		if (lower.includes("bond") || lower.includes("security") || lower.includes("g-sec") || lower.includes("debt")) {
			return "bond";
		}
		if (lower.includes("etf")) return "etf";
		if (lower.includes("equity") || lower.includes("stock") || lower.includes("cap")) return "equity";
		return "mutual_fund";
	}

	private mapRiskLevelToRating(riskLevel: string): string {
		const ratingMap: Record<string, string> = {
			low: "Low",
			medium: "Moderate",
			high: "High",
		};
		return ratingMap[(riskLevel || "").toLowerCase()] || "Moderate";
	}

	private buildRebalancingPrompt(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
	): string {
		const holdingsLines =
			portfolioData.holdings.length > 0
				? portfolioData.holdings
						.slice(0, 20)
						.map(
							(h) =>
								`- ${h.symbol} (${h.assetType}): Qty ${h.quantity} @ MTM ₹${h.currentPrice} | Value ₹${h.currentValue.toLocaleString("en-IN")} | P&L ${h.gainLossPercent >= 0 ? "+" : ""}${h.gainLossPercent.toFixed(2)}% | Tax Lot: ${h.taxBucket || "LTCG"} (Est. Tax ₹${(h.estimatedTaxImpact || 0).toLocaleString("en-IN")})`,
						)
						.join("\n")
				: "- No existing holdings on record";

		const allocLines =
			portfolioData.assetAllocation.length > 0
				? portfolioData.assetAllocation
						.map(
							(a) =>
								`- ${a.assetType}: ${a.percentage.toFixed(1)}% (₹${a.currentValue.toLocaleString("en-IN")})`,
						)
						.join("\n")
				: "- Unallocated cash portfolio";

		return `Live Mark-to-Market Portfolio Rebalancing Analysis:
Total Value: ₹${portfolioData.totalValue.toLocaleString("en-IN")}
Total Unrealized P&L: ₹${portfolioData.performance.totalGainLoss.toLocaleString("en-IN")} (${portfolioData.performance.totalGainLossPercent.toFixed(2)}%)
Day Change: ₹${portfolioData.performance.dayChange.toLocaleString("en-IN")} (${portfolioData.performance.dayChangePercent.toFixed(2)}%)

Holdings & Indian Tax Lots:
${holdingsLines}

Current Asset Allocation:
${allocLines}

Client Suitability Profile:
- Age: ${userProfile.age}Y | Risk Tolerance: ${userProfile.riskTolerance} | Horizon: ${userProfile.timeHorizon}Y
- Goals: ${userProfile.investmentGoals.join(", ")}
${userProfile.financialGoals?.length ? `- Target Milestones: ${userProfile.financialGoals.map((g) => `${g.goal} (₹${g.targetAmount.toLocaleString("en-IN")} in ${g.timeframe}Y)`).join("; ")}` : ""}

Provide 3-5 specific, tax-aware, SEBI-compliant rebalancing recommendations.`;
	}

	private buildInvestmentProposalPrompt(
		portfolioData: PortfolioData,
		userProfile: UserProfile,
		additionalCapital: number,
		approvedCatalog: ApprovedCatalogItem[],
		gsec10Y: number,
	): string {
		const catalogText = approvedCatalog
			.slice(0, 18)
			.map(
				(c) =>
					`- [${c.assetClass}] symbol="${c.symbol}" | name="${c.name}" | type="${c.subType} (${c.planLabel})" | histReturn=${c.expectedReturnPct.toFixed(1)}% | risk=${c.riskLevel}`,
			)
			.join("\n");

		return `Institutional Investment Proposal Request:
Macro Anchor: India 10Y Sovereign G-Sec Yield = ${gsec10Y.toFixed(2)}%
Current Portfolio Value: ₹${portfolioData.totalValue.toLocaleString("en-IN")} (${portfolioData.holdings.length} holdings, Overall P&L ${portfolioData.performance.totalGainLossPercent.toFixed(2)}%)
Deployable Additional Capital: ₹${additionalCapital.toLocaleString("en-IN")}

Current Holdings Snapshot:
${
	portfolioData.holdings
		.slice(0, 12)
		.map(
			(h) =>
				`- ${h.symbol} (${h.assetType}): ₹${h.currentValue.toLocaleString("en-IN")} | P&L ${h.gainLossPercent >= 0 ? "+" : ""}${h.gainLossPercent.toFixed(1)}% (${h.taxBucket || "LTCG"})`,
		)
		.join("\n") || "- Fresh portfolio deployment"
}

Current Asset Allocation:
${portfolioData.assetAllocation.map((a) => `- ${a.assetType}: ${a.percentage.toFixed(1)}%`).join("\n") || "- 100% Deployable Cash"}

Client Suitability Profile:
- Age: ${userProfile.age}Y | Risk Profile: ${userProfile.riskTolerance.toUpperCase()} | Horizon: ${userProfile.timeHorizon}Y
- Objectives: ${userProfile.investmentGoals.join(", ")}

APPROVED FINTEKPRO SEBI-VERIFIED CATALOG (Select suggestedInstruments ONLY from this list):
${catalogText || "- Fallback to sovereign debt & Regular-Growth diversified equity categories"}`;
	}
}

export const aiPortfolioService = new AIPortfolioService();
export default AIPortfolioService;
