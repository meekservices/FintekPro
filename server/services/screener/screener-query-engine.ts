import { db, readDb } from "../../db";
import { logger } from "../../logger";
import {
	listedStocks,
	screenerFinancials,
	screenerDerivedMetrics,
	screenerKeyMetrics,
	screenerTechnicalIndicatorsLatest,
	screenerShareholding,
	screenerAnalystConsensus,
	screenerDcfValuations,
	screenerMasterSnapshots,
} from "@shared/schema";
import {
	eq,
	and,
	gte,
	lte,
	sql,
	desc,
	or,
	ilike,
	isNotNull,
	isNull,
	ne,
	inArray,
	notInArray,
} from "drizzle-orm";
import { getRetiredEquitySymbols, resolveCanonicalEquityIdentity } from "../instrument-lifecycle-manager";
import {
	calculateMathematicalDCF,
	calculateForwardPe,
	calculateAnalystConsensus,
} from "./screener-enrichment-engine";
import { computeReturnSeries, computeRiskMetrics } from "./returns-calculator";
import { ingestSingleSymbolPriceHistory } from "./screener-price-history-service";
import {
	MACRO_SECTORS,
	mapGranularToMacroSector,
	isMacroSector,
	getSubsectorsForMacroSector,
	getMacroSectorsWithSubsectors,
} from "@shared/sector-taxonomy";
import { getModelPortfolioBadges } from "../screener-curated-data";
import { parseScreenerQuery } from "./screener-in-query-parser";
import { SmartBackfillService } from "./smart-backfill-service";
import { computeUnifiedEquitySignal } from "./unified-equity-signal";

export interface ScreenerFilters {
	query?: string; // Natural Screener.in syntax query (e.g. "Market Capitalization > 500 AND P/E < 25 AND ROCE > 15%")
	// ── Universe filters ────────────────────────────────────────────────────────
	sector?: string;
	macroSector?: string;
	broadSector?: string;
	subSector?: string;
	industry?: string;
	marketCapCategory?: string;
	exchange?: string;
	index?: string;            // 'NIFTY50' | 'NIFTY100' | 'NIFTY500' | 'SENSEX'
	search?: string;

	// ── Fundamental filters (from screener_financials) ────────────────────────
	minPE?: number;
	maxPE?: number;
	minPEG?: number;
	maxPEG?: number;
	minPB?: number;
	maxPB?: number;
	minROE?: number;
	maxROE?: number;
	minROCE?: number;
	maxROCE?: number;
	minDebtToEquity?: number;
	maxDebtToEquity?: number;
	minDividendYield?: number;
	maxDividendYield?: number;
	minCurrentRatio?: number;
	maxCurrentRatio?: number;
	minEPS?: number;

	// ── Scoring filters (from screener_derived_metrics) ───────────────────────
	minCompositeScore?: number;
	maxCompositeScore?: number;
	minFintekRating?: number;
	minPiotroski?: number;     // 0-9; e.g. minPiotroski=7 → quality stocks
	maxPiotroski?: number;
	minAnalystUpside?: number; // % upside vs consensus target
	maxBeneishMScore?: number; // e.g. -1.78 → clean earnings quality
	minCashConversion?: number; // e.g. 0.8 → OCF / Net Profit >= 80%
	fnoBuildup?: string;       // LONG_BUILDUP | SHORT_BUILDUP | SHORT_COVERING | LONG_UNWINDING
	technicalRating?: string;  // 'Strong Buy' | 'Buy' | 'Neutral' | 'Sell' | 'Strong Sell'

	// ── Return filters (computed nightly from OHLCV history) ──────────────────
	minReturn1W?: number;      // decimal (0.05 = +5%)
	maxReturn1W?: number;
	minReturn1M?: number;
	maxReturn1M?: number;
	minReturn3M?: number;
	maxReturn3M?: number;
	minReturn6M?: number;
	maxReturn6M?: number;
	minReturn1Y?: number;
	maxReturn1Y?: number;
	minReturnYTD?: number;
	maxReturnYTD?: number;

	// ── Risk filters (from screener_derived_metrics) ──────────────────────────
	minBeta?: number;
	maxBeta?: number;
	minSharpe?: number;
	maxDrawdown?: number;      // e.g. maxDrawdown=-0.20 → max 20% drawdown in 1Y

	// ── Technical filters (from screener_technical_indicators) ───────────────
	minRSI?: number;           // e.g. minRSI=30 maxRSI=50 → RSI in buy zone
	maxRSI?: number;
	stockRegime?: string;      // BULLISH_TRENDING | EARLY_STAGE_BREAKOUT | CONSOLIDATION_BASE | BEARISH_DOWNTREND | HIGH_VOLATILITY_CHOP
	pvaClassification?: string; // INSTITUTIONAL_ACCUMULATION | INSTITUTIONAL_DISTRIBUTION | ABSORPTION_PULLBACK | EXHAUSTION_RALLY | VOLUME_CLIMAX_REVERSAL | VOLUME_CONTRACTION_DRYUP

	// ── Shareholding filters (from screener_shareholding) ────────────────────
	minPromoterHolding?: number;  // % e.g. 50 = 50%
	maxPromoterHolding?: number;
	minFIIHolding?: number;
	maxFIIHolding?: number;
	minDIIHolding?: number;
	maxPledged?: number;          // max pledged % of promoter shares

	// ── Pagination & sort ────────────────────────────────────────────────────
	sortBy?: string;
	sortOrder?: "asc" | "desc";
	page?: number;
	limit?: number;
}

export interface ScreenerResult {
	// Core
	symbol: string;
	companyName: string;
	sector: string | null;
	industry: string | null;
	exchange: string | null;
	currentPrice: string | null;
	marketCapValue: string | null;
	marketCapCategory: string | null;
	volume?: string | null;
	dayChangePercent?: string | null;

	// Fundamentals
	peRatio: string | null;
	forwardPe: string | null;
	pegRatio: string | null;
	pbRatio: string | null;
	roe: string | null;
	roce: string | null;
	debtToEquity: string | null;
	dividendYield: string | null;
	eps: string | null;
	netProfitMargin: string | null;

	// Phase-5 Extended Valuation
	roic: string | null;              // Return on Invested Capital
	evToEbitda: string | null;        // EV / EBITDA (Greenblatt)
	evToRevenue: string | null;       // EV / Sales
	pfcfRatio: string | null;         // Price / Free Cash Flow
	earningsYield: string | null;     // E/P = 1/PE (Greenblatt)
	freeCashFlowYield: string | null; // FCF / Market Cap
	grahamNumber: string | null;      // √(22.5 × EPS × BVPS)
	grahamUpside: string | null;      // (grahamNumber - price) / price * 100

	// Phase-5 Profitability
	operatingMargin: string | null;
	grossMargin: string | null;
	fcfMargin: string | null;         // Free Cash Flow / Revenue

	// Phase-5 Safety / Leverage
	netDebtToEbitda: string | null;   // Net Debt / EBITDA
	interestCoverage: string | null;  // EBIT / Interest Expense
	incomeQuality: string | null;     // CFO / Net Income; <0.8 = concern

	// Phase-5 Efficiency
	assetTurnover: string | null;          // Revenue / Total Assets
	daysSalesOutstanding: string | null;   // DSO
	daysPayablesOutstanding: string | null;// DPO
	daysInventoryOnHand: string | null;    // DIO
	cashConversionCycle: string | null;    // DSO + DIO - DPO

	// Phase-5 Price Range
	pctFrom52WHigh: string | null;  // % below 52W high
	pctFrom52WLow: string | null;   // % above 52W low

	// Phase-5 Growth
	revenueGrowth3Y: string | null;   // 3Y revenue CAGR
	earningsGrowth3Y: string | null;  // 3Y earnings CAGR

	// Phase-5 Composite
	magicFormulaRank: number | null;  // Greenblatt rank; lower = better
	volatility30D: string | null;
	sortinoRatio1Y: string | null;
	momentumScore: string | null;

	// Phase-5 Ownership (from screener_shareholding, latest quarter)
	promoterHolding: string | null;
	promoterHoldingChange: string | null; // QoQ change
	fiiHolding: string | null;
	fiiHoldingChange: string | null;
	diiHolding: string | null;
	pledgedShares: string | null;         // % of promoter holding pledged

	// Returns (from derived metrics — computed from OHLCV)
	return1W: string | null;
	return1M: string | null;
	return3M: string | null;
	return6M: string | null;
	return1Y: string | null;
	return2Y: string | null;
	return3Y: string | null;
	return5Y: string | null;
	returnYTD: string | null;

	// Risk
	beta: string | null;
	sharpeRatio1Y: string | null;
	maxDrawdown1Y: string | null;

	// Alpha (vs benchmark)
	returnVsNifty1Y: string | null;   // Stock 1Y return minus Nifty 1Y return
	returnVsSector1Y: string | null;  // Stock 1Y return minus sector index 1Y return

	// Analyst Consensus (from screener_analyst_consensus)
	analystAvgTarget: string | null;
	analystUpsidePct: string | null;
	analystConsensusRating: string | null;
	analystCount: number | null;

	// DCF
	dcfUpsidePercent: string | null;  // (dcf - price) / price * 100

	// Scoring
	compositeScore: string | null;
	fintekRating: number | null;
	growthScore: string | null;
	qualityScore: string | null;
	valueScore: string | null;
	riskScore: string | null;
	piotroskiScore: number | null;
	piotroskiDetails: unknown | null;
	altmanZScore: string | null;
	technicalRating: string | null;
	stockRegime: string | null;
	pvaClassification?: string | null;
	pvaScore?: number | null;

	// Unified Institutional Research Signal
	unifiedScore?: number;
	unifiedRating?: string;
	valuationSignal?: string;
	blendedUpsidePct?: number | null;
	// 52W Range
	weekHigh52: string | null;
	weekLow52: string | null;
}

export interface ScreenerResponse {
	stocks: ScreenerResult[];
	total: number;
	page: number;
	limit: number;
	totalPages: number;
	queryError?: string;
	parsedClauses?: Array<{ raw: string; field: string; operator: string; value: number; unit?: string }>;
	filters: {
		sectors: string[];
		industries: string[];
		marketCapCategories: string[];
		technicalRatings: string[];
		macroSectors?: string[];
		taxonomy?: Array<{ macroSector: string; subSectors: string[] }>;
	};
}

function attachPvaAndUnifiedSignal(s: ScreenerResult): ScreenerResult {
	const curVol = s.volume ? parseFloat(s.volume) : 0;
	const avgVol = (s as any).averageVolume ? parseFloat((s as any).averageVolume) : 0;
	const dayChg = s.dayChangePercent ? parseFloat(s.dayChangePercent) : 0;
	let pvaClassification: string | null = s.pvaClassification || null;
	let pvaScore: number | null = s.pvaScore ?? null;

	if (!pvaClassification && avgVol > 0 && curVol > 0) {
		const rvol = curVol / avgVol;
		if (rvol >= 1.4 && dayChg >= 0.5) {
			pvaClassification = "INSTITUTIONAL_ACCUMULATION";
			pvaScore = Math.min(95, Math.round(75 + (rvol - 1) * 8));
		} else if (rvol >= 1.4 && dayChg <= -0.5) {
			pvaClassification = "INSTITUTIONAL_DISTRIBUTION";
			pvaScore = Math.max(15, Math.round(30 - (rvol - 1) * 8));
		} else if (rvol <= 0.65 && dayChg >= 0.5) {
			pvaClassification = "EXHAUSTION_RALLY";
			pvaScore = 40;
		} else if (rvol <= 0.70 && dayChg >= -2.0 && dayChg <= 0.2) {
			pvaClassification = "ABSORPTION_PULLBACK";
			pvaScore = 70;
		}
	}

	const unified = computeUnifiedEquitySignal({
		symbol: s.symbol,
		compositeScore: s.compositeScore ? parseFloat(s.compositeScore) : null,
		dcfUpsidePercent: s.dcfUpsidePercent ? parseFloat(s.dcfUpsidePercent) : null,
		analystUpsidePct: s.analystUpsidePct ? parseFloat(s.analystUpsidePct) : null,
		grahamUpsidePct: s.grahamUpside ? parseFloat(s.grahamUpside) : null,
		peRatio: s.peRatio ? parseFloat(s.peRatio) : null,
		roe: s.roe ? parseFloat(s.roe) : null,
		piotroskiScore: s.piotroskiScore,
	});

	return {
		...s,
		pvaClassification,
		pvaScore,
		unifiedScore: unified.unifiedScore,
		unifiedRating: unified.unifiedRating,
		valuationSignal: unified.valuationSignal,
		blendedUpsidePct: unified.blendedUpsidePct,
		modelPortfolios: getModelPortfolioBadges(s.symbol || (s as any).isin),
	} as ScreenerResult;
}

/**
 * P0 Performance: Fast-path querying single-table screenerMasterSnapshots.
 * Eliminates 8 joins and 4 correlated subqueries; returns in <25ms.
 */
async function queryScreenerFromMaster(
	filters: ScreenerFilters,
	limit: number,
	offset: number,
	page: number,
): Promise<ScreenerResponse | null> {
	const conditions: any[] = [];
	const retiredSymbols = getRetiredEquitySymbols();
	if (retiredSymbols.length > 0) {
		conditions.push(notInArray(sql`UPPER(${screenerMasterSnapshots.symbol})`, retiredSymbols));
	}

	const effectiveMacroSector =
		filters.macroSector ||
		filters.broadSector ||
		(filters.sector && isMacroSector(filters.sector) ? filters.sector : undefined);
	const effectiveSubSector =
		filters.subSector ||
		(filters.sector && !isMacroSector(filters.sector) ? filters.sector : undefined);

	if (effectiveSubSector) {
		conditions.push(
			or(
				eq(screenerMasterSnapshots.sector, effectiveSubSector),
				eq(screenerMasterSnapshots.industry, effectiveSubSector),
			),
		);
	} else if (effectiveMacroSector) {
		const subsectors = getSubsectorsForMacroSector(effectiveMacroSector);
		conditions.push(
			or(
				eq(screenerMasterSnapshots.broadSector, effectiveMacroSector),
				eq(screenerMasterSnapshots.sector, effectiveMacroSector),
				subsectors.length > 0 ? inArray(screenerMasterSnapshots.sector, subsectors) : sql`false`,
			),
		);
	}

	if (filters.industry && !effectiveSubSector)
		conditions.push(eq(screenerMasterSnapshots.industry, filters.industry));
	if (filters.marketCapCategory)
		conditions.push(eq(screenerMasterSnapshots.marketCapCategory, filters.marketCapCategory));
	if (filters.exchange) {
		const exUp = filters.exchange.trim().toUpperCase();
		// BSE / BSE_ONLY queries need bse_code/nse_code awareness and unsnapshotted BSE scrips from listed_stocks
		if (exUp === "BSE" || exUp === "BSE_ONLY") {
			return null;
		}
		conditions.push(ilike(screenerMasterSnapshots.exchange, exUp));
	}

	if (filters.search?.trim()) {
		// Search queries need bse_code, nse_code, cin, and unsnapshotted BSE-only stocks from listed_stocks
		return null;
	}

	// Screener.in Natural Language Query Condition
	let parsedClauses: Array<{ raw: string; field: string; operator: string; value: number; unit?: string }> | undefined;
	if (filters.query && filters.query.trim()) {
		const parsed = parseScreenerQuery(filters.query, "snapshot");
		if (parsed.success) {
			if (parsed.sqlCondition) {
				conditions.push(parsed.sqlCondition);
			}
			parsedClauses = parsed.clauses;
		} else {
			logger.warn("[Screener] Query parse error", { error: parsed.error, query: filters.query });
			return {
				stocks: [],
				total: 0,
				page,
				limit,
				totalPages: 0,
				queryError: parsed.error,
				filters: {
					sectors: [],
					industries: [],
					marketCapCategories: [],
					technicalRatings: ["Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"],
					macroSectors: [...MACRO_SECTORS],
					taxonomy: getMacroSectorsWithSubsectors(),
				},
			};
		}
	}

	// Valuation & Fundamentals
	if (filters.minPE != null) conditions.push(gte(screenerMasterSnapshots.peRatio, filters.minPE.toString()));
	if (filters.maxPE != null) conditions.push(lte(screenerMasterSnapshots.peRatio, filters.maxPE.toString()));
	if (filters.minPEG != null) conditions.push(gte(screenerMasterSnapshots.pegRatio, filters.minPEG.toString()));
	if (filters.maxPEG != null) conditions.push(lte(screenerMasterSnapshots.pegRatio, filters.maxPEG.toString()));
	if (filters.minPB != null) conditions.push(gte(screenerMasterSnapshots.pbRatio, filters.minPB.toString()));
	if (filters.maxPB != null) conditions.push(lte(screenerMasterSnapshots.pbRatio, filters.maxPB.toString()));
	if (filters.minROE != null) conditions.push(gte(screenerMasterSnapshots.roe, (filters.minROE > 1 ? filters.minROE / 100 : filters.minROE).toString()));
	if (filters.maxROE != null) conditions.push(lte(screenerMasterSnapshots.roe, (filters.maxROE > 1 ? filters.maxROE / 100 : filters.maxROE).toString()));
	if (filters.minDebtToEquity != null) conditions.push(gte(screenerMasterSnapshots.debtToEquity, filters.minDebtToEquity.toString()));
	if (filters.maxDebtToEquity != null) conditions.push(lte(screenerMasterSnapshots.debtToEquity, filters.maxDebtToEquity.toString()));
	if (filters.minDividendYield != null) conditions.push(gte(screenerMasterSnapshots.dividendYield, (filters.minDividendYield > 1 ? filters.minDividendYield / 100 : filters.minDividendYield).toString()));
	if (filters.maxDividendYield != null) conditions.push(lte(screenerMasterSnapshots.dividendYield, (filters.maxDividendYield > 1 ? filters.maxDividendYield / 100 : filters.maxDividendYield).toString()));

	// Scoring & Derived
	if (filters.minCompositeScore != null) conditions.push(gte(screenerMasterSnapshots.compositeScore, filters.minCompositeScore.toString()));
	if (filters.maxCompositeScore != null) conditions.push(lte(screenerMasterSnapshots.compositeScore, filters.maxCompositeScore.toString()));
	if (filters.minFintekRating != null) conditions.push(gte(screenerMasterSnapshots.fintekRating, filters.minFintekRating));
	if (filters.minPiotroski != null) conditions.push(gte(screenerMasterSnapshots.piotroskiScore, filters.minPiotroski));
	if (filters.maxPiotroski != null) conditions.push(lte(screenerMasterSnapshots.piotroskiScore, filters.maxPiotroski));
	if (filters.minAnalystUpside != null) conditions.push(gte(screenerMasterSnapshots.analystUpsidePct, filters.minAnalystUpside.toString()));
	if (filters.maxBeneishMScore != null) conditions.push(lte(screenerMasterSnapshots.beneishMScore, filters.maxBeneishMScore.toString()));
	if (filters.minCashConversion != null) conditions.push(gte(screenerMasterSnapshots.cashFlowConversionRatio, filters.minCashConversion.toString()));
	if (filters.fnoBuildup) conditions.push(eq(screenerMasterSnapshots.fnoBuildup, filters.fnoBuildup));
	if (filters.technicalRating) conditions.push(eq(screenerMasterSnapshots.technicalRating, filters.technicalRating));
	if (filters.stockRegime) conditions.push(eq(screenerMasterSnapshots.stockRegime, filters.stockRegime));

	// Technicals
	if (filters.minRSI != null) conditions.push(gte(screenerMasterSnapshots.rsi14, filters.minRSI.toString()));
	if (filters.maxRSI != null) conditions.push(lte(screenerMasterSnapshots.rsi14, filters.maxRSI.toString()));

	// Shareholding
	if (filters.minPromoterHolding != null) conditions.push(gte(screenerMasterSnapshots.promoterHolding, filters.minPromoterHolding.toString()));
	if (filters.minFIIHolding != null) conditions.push(gte(screenerMasterSnapshots.fiiHolding, filters.minFIIHolding.toString()));
	if (filters.minDIIHolding != null) conditions.push(gte(screenerMasterSnapshots.diiHolding, filters.minDIIHolding.toString()));
	if (filters.maxPledged != null) conditions.push(lte(screenerMasterSnapshots.pledgedShares, filters.maxPledged.toString()));

	// Sort mapping
	let sortExpr: any;
	const dir = filters.sortOrder === "asc" ? "ASC" : "DESC";
	switch (filters.sortBy) {
		case "symbol": sortExpr = sql`${screenerMasterSnapshots.symbol} ${sql.raw(dir)} NULLS LAST`; break;
		case "companyName": sortExpr = sql`${screenerMasterSnapshots.companyName} ${sql.raw(dir)} NULLS LAST`; break;
		case "currentPrice": sortExpr = sql`${screenerMasterSnapshots.currentPrice}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "marketCap": sortExpr = sql`${screenerMasterSnapshots.marketCapValue}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "peRatio": sortExpr = sql`${screenerMasterSnapshots.peRatio}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "forwardPe": sortExpr = sql`${screenerMasterSnapshots.forwardPe}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "pegRatio": sortExpr = sql`${screenerMasterSnapshots.pegRatio}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "dividendYield": sortExpr = sql`${screenerMasterSnapshots.dividendYield}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "eps": sortExpr = sql`${screenerMasterSnapshots.eps}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "debtToEquity": sortExpr = sql`${screenerMasterSnapshots.debtToEquity}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "roe": sortExpr = sql`${screenerMasterSnapshots.roe}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "fintekRating": sortExpr = sql`${screenerMasterSnapshots.fintekRating} ${sql.raw(dir)} NULLS LAST`; break;
		case "return1Y": sortExpr = sql`${screenerMasterSnapshots.return1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "return1M": sortExpr = sql`${screenerMasterSnapshots.return1M}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "return3M": sortExpr = sql`${screenerMasterSnapshots.return3M}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "returnVsNifty1Y": sortExpr = sql`${screenerMasterSnapshots.returnVsNifty1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "analystUpside": sortExpr = sql`${screenerMasterSnapshots.analystUpsidePct}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "dcfUpside": sortExpr = sql`${screenerMasterSnapshots.dcfUpsidePercent}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "beta": sortExpr = sql`${screenerMasterSnapshots.beta}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "sharpe": sortExpr = sql`${screenerMasterSnapshots.sharpeRatio1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "sortino": sortExpr = sql`${screenerMasterSnapshots.sortinoRatio1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "maxDrawdown": sortExpr = sql`${screenerMasterSnapshots.maxDrawdown1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "volatility": sortExpr = sql`${screenerMasterSnapshots.volatility30D}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "altman": sortExpr = sql`${screenerMasterSnapshots.altmanZScore}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "piotroski": sortExpr = sql`${screenerMasterSnapshots.piotroskiScore} ${sql.raw(dir)} NULLS LAST`; break;
		case "rsi": sortExpr = sql`${screenerMasterSnapshots.rsi14}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "roce": sortExpr = sql`${screenerMasterSnapshots.roce}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "pbRatio": sortExpr = sql`${screenerMasterSnapshots.pbRatio}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "compositeScore":
		case "score":
			sortExpr = sql`${screenerMasterSnapshots.compositeScore}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "promoterHolding": sortExpr = sql`${screenerMasterSnapshots.promoterHolding}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "fiiHolding": sortExpr = sql`${screenerMasterSnapshots.fiiHolding}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "diiHolding": sortExpr = sql`${screenerMasterSnapshots.diiHolding}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		default: sortExpr = sql`${screenerMasterSnapshots.compositeScore}::numeric DESC NULLS LAST`;
	}

	const whereClause = conditions.length > 0 ? and(...conditions) : sql`true`;

	const [countRes, rows, sectors, industries, marketCaps] = await Promise.all([
		readDb.select({ count: sql<number>`count(*)::int` }).from(screenerMasterSnapshots).where(whereClause),
		readDb.select().from(screenerMasterSnapshots).where(whereClause).orderBy(sortExpr).limit(limit).offset(offset),
		readDb.selectDistinct({ value: screenerMasterSnapshots.sector }).from(screenerMasterSnapshots).where(isNotNull(screenerMasterSnapshots.sector)),
		readDb.selectDistinct({ value: screenerMasterSnapshots.industry }).from(screenerMasterSnapshots).where(isNotNull(screenerMasterSnapshots.industry)),
		readDb.selectDistinct({ value: screenerMasterSnapshots.marketCapCategory }).from(screenerMasterSnapshots).where(isNotNull(screenerMasterSnapshots.marketCapCategory)),
	]);

	const total = Number(countRes[0]?.count || 0);
	if (total === 0) {
		return null; // Empty snapshot or symbol (e.g. BSE-only / newly graduated stock) not yet snapshotted -> fall back to listed_stocks
	}

	const stocks: ScreenerResult[] = rows.map((s) => ({
		symbol: s.symbol,
		companyName: s.companyName || s.symbol,
		sector: s.sector || s.broadSector || "Diversified",
		industry: s.industry || s.sector || "Diversified",
		exchange: s.exchange || "NSE",
		currentPrice: s.currentPrice != null ? s.currentPrice.toString() : "0",
		marketCapValue: s.marketCapValue != null ? s.marketCapValue.toString() : null,
		marketCapCategory: s.marketCapCategory || "Small Cap",
		peRatio: s.peRatio != null ? s.peRatio.toString() : null,
		forwardPe: s.forwardPe != null ? s.forwardPe.toString() : null,
		pegRatio: (() => {
			if (s.pegRatio != null && Number(s.pegRatio) > 0 && Number(s.pegRatio) < 100) return Number(s.pegRatio).toFixed(2);
			const pe = Number(s.peRatio);
			if (pe <= 0 || isNaN(pe)) return null;
			const rawGrowth = Number(
				s.earningsGrowth ??
				s.revenueGrowth ??
				(s.return1Y != null && Number(s.return1Y) > 0.02 ? s.return1Y : null) ??
				(s.return3Y != null && Number(s.return3Y) > 0.02 ? s.return3Y : null)
			);
			if (!isNaN(rawGrowth) && rawGrowth > 0) {
				const growthPct = rawGrowth <= 1.0 ? rawGrowth * 100 : rawGrowth;
				if (growthPct >= 1.0) {
					const peg = pe / growthPct;
					if (peg > 0 && peg < 100) return peg.toFixed(2);
				}
			}
			return null;
		})(),
		pbRatio: s.pbRatio != null ? s.pbRatio.toString() : null,
		roe: s.roe != null ? s.roe.toString() : null,
		roce: s.roce != null ? s.roce.toString() : null,
		debtToEquity: s.debtToEquity != null ? s.debtToEquity.toString() : null,
		dividendYield: s.dividendYield != null ? s.dividendYield.toString() : null,
		eps: s.eps != null ? s.eps.toString() : null,
		netProfitMargin: s.netProfitMargin != null ? s.netProfitMargin.toString() : null,
		roic: s.roic != null ? s.roic.toString() : null,
		evToEbitda: s.evToEbitda != null ? s.evToEbitda.toString() : null,
		evToRevenue: (() => {
			if (s.enterpriseValue != null && (s as any).revenue != null && Number((s as any).revenue) > 0) {
				return (Number(s.enterpriseValue) / Number((s as any).revenue)).toFixed(2);
			}
			if (s.marketCapValue != null && (s as any).revenue != null && Number((s as any).revenue) > 0) {
				return (Number(s.marketCapValue) / Number((s as any).revenue)).toFixed(2);
			}
			return null;
		})(),
		pfcfRatio: (() => {
			if (s.freeCashFlow == null || Number(s.freeCashFlow) <= 0 || s.marketCapValue == null) return null;
			const mcapInCr = Number(s.marketCapValue) > 1e8 ? Number(s.marketCapValue) / 1e7 : Number(s.marketCapValue);
			const fcfInCr = Number(s.freeCashFlow);
			return fcfInCr > 0 ? (mcapInCr / fcfInCr).toFixed(2) : null;
		})(),
		earningsYield: s.earningsYield != null ? s.earningsYield.toString() : null,
		freeCashFlowYield: s.freeCashFlowYield != null ? s.freeCashFlowYield.toString() : null,
		grahamNumber: s.grahamNumber != null ? s.grahamNumber.toString() : null,
		grahamUpside: s.grahamNumber != null && s.currentPrice != null && Number(s.currentPrice) > 0 ? (((Number(s.grahamNumber) - Number(s.currentPrice)) / Number(s.currentPrice)) * 100).toFixed(2) : null,
		operatingMargin: s.operatingMargin != null ? s.operatingMargin.toString() : null,
		grossMargin: s.grossMargin != null ? s.grossMargin.toString() : null,
		fcfMargin: s.fcfMargin != null ? s.fcfMargin.toString() : null,
		netDebtToEbitda: s.netDebtToEbitda != null ? s.netDebtToEbitda.toString() : null,
		interestCoverage: s.interestCoverage != null ? s.interestCoverage.toString() : null,
		incomeQuality: s.incomeQuality != null ? s.incomeQuality.toString() : null,
		assetTurnover: (() => {
			const roe = Number(s.roe);
			const npm = Number(s.netProfitMargin);
			const de = Number(s.debtToEquity ?? 0);
			if (!isNaN(roe) && !isNaN(npm) && npm !== 0 && de >= 0) {
				const roeRatio = Math.abs(roe) > 1 ? roe / 100 : roe;
				const npmRatio = Math.abs(npm) > 1 ? npm / 100 : npm;
				const leverage = 1 + de;
				const at = roeRatio / (npmRatio * leverage);
				if (at > 0 && at < 50) return at.toFixed(2);
			}
			return null;
		})(),
		daysSalesOutstanding: s.daysSalesOutstanding != null ? s.daysSalesOutstanding.toString() : null,
		daysPayablesOutstanding: s.daysPayablesOutstanding != null ? s.daysPayablesOutstanding.toString() : null,
		daysInventoryOnHand: s.daysInventoryOnHand != null ? s.daysInventoryOnHand.toString() : null,
		cashConversionCycle: (s.daysSalesOutstanding != null && s.daysInventoryOnHand != null && s.daysPayablesOutstanding != null) ? (Number(s.daysSalesOutstanding) + Number(s.daysInventoryOnHand) - Number(s.daysPayablesOutstanding)).toFixed(2) : null,
		pctFrom52WHigh: (s.weekHigh52 != null && s.currentPrice != null && Number(s.weekHigh52) > 0) ? (((Number(s.currentPrice) - Number(s.weekHigh52)) / Number(s.weekHigh52)) * 100).toFixed(2) : null,
		pctFrom52WLow: (s.weekLow52 != null && s.currentPrice != null && Number(s.weekLow52) > 0) ? (((Number(s.currentPrice) - Number(s.weekLow52)) / Number(s.weekLow52)) * 100).toFixed(2) : null,
		revenueGrowth3Y: s.revenueGrowth != null ? s.revenueGrowth.toString() : null,
		earningsGrowth3Y: s.earningsGrowth != null ? s.earningsGrowth.toString() : null,
		magicFormulaRank: s.magicFormulaRank != null ? Number(s.magicFormulaRank) : null,
		volatility30D: s.volatility30D != null ? s.volatility30D.toString() : null,
		sortinoRatio1Y: s.sortinoRatio1Y != null ? s.sortinoRatio1Y.toString() : null,
		momentumScore: s.momentumScore != null
			? s.momentumScore.toString()
			: (() => {
				const r1y = s.return1Y != null ? Number(s.return1Y) : null;
				const r3m = s.return3M != null ? Number(s.return3M) : null;
				if (r1y != null || r3m != null) {
					const s1 = r1y != null ? Math.min(100, Math.max(0, ((r1y + 0.20) / 0.60) * 100)) : 50;
					const s3 = r3m != null ? Math.min(100, Math.max(0, ((r3m + 0.10) / 0.30) * 100)) : 50;
					return (s1 * 0.6 + s3 * 0.4).toFixed(2);
				}
				return "50.00";
			})(),
		promoterHolding: s.promoterHolding != null ? s.promoterHolding.toString() : null,
		promoterHoldingChange: s.promoterHoldingChange != null ? s.promoterHoldingChange.toString() : null,
		fiiHolding: s.fiiHolding != null ? s.fiiHolding.toString() : null,
		fiiHoldingChange: s.fiiHoldingChange != null ? s.fiiHoldingChange.toString() : null,
		diiHolding: s.diiHolding != null ? s.diiHolding.toString() : null,
		pledgedShares: s.pledgedShares != null ? s.pledgedShares.toString() : null,
		return1W: s.return1W != null ? s.return1W.toString() : null,
		return1M: s.return1M != null ? s.return1M.toString() : null,
		return3M: s.return3M != null ? s.return3M.toString() : null,
		return6M: s.return6M != null ? s.return6M.toString() : null,
		return1Y: s.return1Y != null ? s.return1Y.toString() : null,
		return2Y: s.return2Y != null ? s.return2Y.toString() : null,
		return3Y: s.return3Y != null ? s.return3Y.toString() : null,
		return5Y: s.return5Y != null ? s.return5Y.toString() : null,
		returnYTD: s.returnYTD != null ? s.returnYTD.toString() : null,
		beta: s.beta != null ? s.beta.toString() : null,
		sharpeRatio1Y: s.sharpeRatio1Y != null ? s.sharpeRatio1Y.toString() : null,
		maxDrawdown1Y: s.maxDrawdown1Y != null ? s.maxDrawdown1Y.toString() : null,
		returnVsNifty1Y: s.returnVsNifty1Y != null ? s.returnVsNifty1Y.toString() : null,
		returnVsSector1Y: s.returnVsSector1Y != null ? s.returnVsSector1Y.toString() : null,
		analystAvgTarget: s.analystAvgTarget != null ? s.analystAvgTarget.toString() : null,
		analystUpsidePct: s.analystUpsidePct != null ? s.analystUpsidePct.toString() : null,
		analystConsensusRating: s.analystConsensusRating || null,
		analystCount: s.analystCount || null,
		dcfUpsidePercent: s.dcfUpsidePercent != null ? s.dcfUpsidePercent.toString() : null,
		compositeScore: s.compositeScore != null ? s.compositeScore.toString() : null,
		fintekRating: s.fintekRating || null,
		growthScore: s.growthScore != null ? s.growthScore.toString() : null,
		qualityScore: s.qualityScore != null ? s.qualityScore.toString() : null,
		valueScore: s.valueScore != null ? s.valueScore.toString() : null,
		riskScore: s.riskScore != null ? s.riskScore.toString() : null,
		piotroskiScore: s.piotroskiScore || null,
		piotroskiDetails: null,
		altmanZScore: s.altmanZScore != null ? s.altmanZScore.toString() : null,
		technicalRating: s.technicalRating || null,
		stockRegime: s.stockRegime || "CONSOLIDATION_BASE",
		weekHigh52: s.weekHigh52 != null ? s.weekHigh52.toString() : null,
		weekLow52: s.weekLow52 != null ? s.weekLow52.toString() : null,
	}));

	const enrichedStocks = enrichStocksJIT(stocks).map(attachPvaAndUnifiedSignal);

	let resultStocks = enrichedStocks;
	if (filters.pvaClassification && filters.pvaClassification !== "all") {
		resultStocks = enrichedStocks.filter((s) => s.pvaClassification === filters.pvaClassification);
	}

	const finalTotal = filters.pvaClassification && filters.pvaClassification !== "all" ? resultStocks.length : total;

	return {
		stocks: resultStocks,
		total: finalTotal,
		page,
		limit,
		totalPages: Math.ceil(finalTotal / limit),
		parsedClauses,
		filters: {
			sectors: sectors.map((s) => s.value).filter(Boolean) as string[],
			industries: industries.map((i) => i.value).filter(Boolean) as string[],
			marketCapCategories: marketCaps.map((m) => m.value).filter(Boolean) as string[],
			technicalRatings: ["Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"],
			macroSectors: [...MACRO_SECTORS],
			taxonomy: getMacroSectorsWithSubsectors(),
		},
	};
}

export async function queryScreener(
	filters: ScreenerFilters,
): Promise<ScreenerResponse> {
	const page = filters.page || 1;
	const limit = Math.min(filters.limit || 25, 100);
	const offset = (page - 1) * limit;

	// P0 Performance: Fast-path via pre-indexed single-table screenerMasterSnapshots
	try {
		const fastResult = await queryScreenerFromMaster(filters, limit, offset, page);
		if (fastResult) {
			return fastResult;
		}
	} catch (snapshotErr: any) {
		logger.warn("[Screener] Snapshot fast-path fallback to multi-join", { error: snapshotErr?.message });
	}

	const conditions: any[] = [eq(listedStocks.isActive, true)];
	const retiredSymbols = getRetiredEquitySymbols();
	if (retiredSymbols.length > 0) {
		conditions.push(notInArray(sql`UPPER(${listedStocks.symbol})`, retiredSymbols));
	}

	let multijoinParsedClauses: Array<{ raw: string; field: string; operator: string; value: number; unit?: string }> | undefined;
	if (filters.query && filters.query.trim()) {
		const parsed = parseScreenerQuery(filters.query, "multijoin");
		if (parsed.success) {
			if (parsed.sqlCondition) {
				conditions.push(parsed.sqlCondition);
			}
			multijoinParsedClauses = parsed.clauses;
		} else {
			logger.warn("[Screener] Fallback multi-join query parse error", { error: parsed.error, query: filters.query });
			return {
				stocks: [],
				total: 0,
				page,
				limit,
				totalPages: 0,
				queryError: parsed.error,
				filters: {
					sectors: [],
					industries: [],
					marketCapCategories: [],
					technicalRatings: ["Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"],
					macroSectors: [...MACRO_SECTORS],
					taxonomy: getMacroSectorsWithSubsectors(),
				},
			};
		}
	}

	const effectiveMacroSector = filters.macroSector || filters.broadSector || (filters.sector && isMacroSector(filters.sector) ? filters.sector : undefined);
	const effectiveSubSector = filters.subSector || (filters.sector && !isMacroSector(filters.sector) ? filters.sector : undefined);

	if (effectiveSubSector) {
		conditions.push(
			or(
				eq(listedStocks.sector, effectiveSubSector),
				eq(listedStocks.industry, effectiveSubSector),
			),
		);
	} else if (effectiveMacroSector) {
		const subsectors = getSubsectorsForMacroSector(effectiveMacroSector);
		conditions.push(
			or(
				eq(listedStocks.broadSector, effectiveMacroSector),
				eq(listedStocks.sector, effectiveMacroSector),
				subsectors.length > 0 ? inArray(listedStocks.sector, subsectors) : sql`false`,
			),
		);
	}

	if (filters.industry && !effectiveSubSector)
		conditions.push(eq(listedStocks.industry, filters.industry));
	if (filters.marketCapCategory)
		conditions.push(
			eq(listedStocks.marketCapCategory, filters.marketCapCategory),
		);
	if (filters.exchange) {
		const exUp = filters.exchange.trim().toUpperCase();
		if (exUp === "BSE_ONLY") {
			conditions.push(
				and(
					or(
						ilike(listedStocks.exchange, "BSE"),
						and(isNotNull(listedStocks.bseCode), ne(listedStocks.bseCode, "")),
					),
					or(isNull(listedStocks.nseCode), eq(listedStocks.nseCode, "")),
				),
			);
		} else if (exUp === "BSE") {
			conditions.push(
				or(
					ilike(listedStocks.exchange, "%BSE%"),
					and(isNotNull(listedStocks.bseCode), ne(listedStocks.bseCode, "")),
				),
			);
		} else if (exUp === "NSE") {
			conditions.push(
				or(
					ilike(listedStocks.exchange, "%NSE%"),
					and(isNotNull(listedStocks.nseCode), ne(listedStocks.nseCode, "")),
				),
			);
		} else {
			conditions.push(ilike(listedStocks.exchange, filters.exchange));
		}
	}

	if (filters.search) {
		const trimmedSearch = filters.search.trim();
		const searchPattern = `%${trimmedSearch}%`;
		const canonicalRename = resolveCanonicalEquityIdentity({ symbol: trimmedSearch, name: trimmedSearch });
		const searchClauses: any[] = [
			ilike(listedStocks.symbol, searchPattern),
			ilike(listedStocks.companyName, searchPattern),
			ilike(listedStocks.isin, searchPattern),
			ilike(listedStocks.bseCode, searchPattern),
			ilike(listedStocks.nseCode, searchPattern),
			ilike(listedStocks.cin, searchPattern),
		];
		if (canonicalRename?.symbol) {
			searchClauses.push(eq(sql`UPPER(${listedStocks.symbol})`, canonicalRename.symbol.toUpperCase()));
		}
		conditions.push(or(...searchClauses));
	}

	const financialConditions: any[] = [];
	if (filters.minPE != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.peRatio}::numeric, 0), NULLIF(${screenerKeyMetrics.peRatio}::numeric, 0), NULLIF(${listedStocks.peRatio}::numeric, 0)) >= ${filters.minPE}`,
		);
	if (filters.maxPE != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.peRatio}::numeric, 0), NULLIF(${screenerKeyMetrics.peRatio}::numeric, 0), NULLIF(${listedStocks.peRatio}::numeric, 0)) <= ${filters.maxPE}`,
		);
	if (filters.minPEG != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.pegRatio}::numeric, 0), NULLIF(${screenerFinancials.peRatio}::numeric / NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), 0)) >= ${filters.minPEG}`,
		);
	if (filters.maxPEG != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.pegRatio}::numeric, 0), NULLIF(${screenerFinancials.peRatio}::numeric / NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), 0)) <= ${filters.maxPEG}`,
		);
	if (filters.minPB != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.pbRatio}::numeric, 0), NULLIF(${screenerKeyMetrics.pbRatio}::numeric, 0), NULLIF(${listedStocks.pbRatio}::numeric, 0)) >= ${filters.minPB}`,
		);
	if (filters.maxPB != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.pbRatio}::numeric, 0), NULLIF(${screenerKeyMetrics.pbRatio}::numeric, 0), NULLIF(${listedStocks.pbRatio}::numeric, 0)) <= ${filters.maxPB}`,
		);
	if (filters.minROE != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.roe}::numeric, 0), NULLIF(${screenerKeyMetrics.roe}::numeric, 0), NULLIF(${listedStocks.roe}::numeric, 0)) >= ${filters.minROE > 1 ? filters.minROE / 100 : filters.minROE}`,
		);
	if (filters.maxROE != null)
		financialConditions.push(
			sql`COALESCE(NULLIF(${screenerFinancials.roe}::numeric, 0), NULLIF(${screenerKeyMetrics.roe}::numeric, 0), NULLIF(${listedStocks.roe}::numeric, 0)) <= ${filters.maxROE > 1 ? filters.maxROE / 100 : filters.maxROE}`,
		);
	if (filters.minDebtToEquity != null)
		financialConditions.push(
			sql`COALESCE(${screenerFinancials.debtToEquity}::numeric, ${screenerKeyMetrics.debtToEquity}::numeric) >= ${filters.minDebtToEquity}`,
		);
	if (filters.maxDebtToEquity != null)
		financialConditions.push(
			sql`COALESCE(${screenerFinancials.debtToEquity}::numeric, ${screenerKeyMetrics.debtToEquity}::numeric) <= ${filters.maxDebtToEquity}`,
		);
	if (filters.minDividendYield != null)
		financialConditions.push(
			sql`COALESCE(${screenerFinancials.dividendYield}::numeric, ${screenerKeyMetrics.dividendYield}::numeric, ${listedStocks.dividendYield}::numeric) >= ${filters.minDividendYield > 1 ? filters.minDividendYield / 100 : filters.minDividendYield}`,
		);
	if (filters.maxDividendYield != null)
		financialConditions.push(
			sql`COALESCE(${screenerFinancials.dividendYield}::numeric, ${screenerKeyMetrics.dividendYield}::numeric, ${listedStocks.dividendYield}::numeric) <= ${filters.maxDividendYield > 1 ? filters.maxDividendYield / 100 : filters.maxDividendYield}`,
		);

	// Derived metric conditions (returns, risk, quality scores)
	const derivedConditions: any[] = [];
	if (filters.minCompositeScore != null)
		derivedConditions.push(gte(screenerDerivedMetrics.compositeScore, filters.minCompositeScore.toString()));
	if (filters.maxCompositeScore != null)
		derivedConditions.push(lte(screenerDerivedMetrics.compositeScore, filters.maxCompositeScore.toString()));
	if (filters.minFintekRating != null)
		derivedConditions.push(gte(screenerDerivedMetrics.fintekRating, filters.minFintekRating));
	if (filters.minPiotroski != null)
		derivedConditions.push(gte(screenerDerivedMetrics.piotroskiScore, filters.minPiotroski));
	if (filters.maxPiotroski != null)
		derivedConditions.push(lte(screenerDerivedMetrics.piotroskiScore, filters.maxPiotroski));
	if (filters.maxBeneishMScore != null)
		derivedConditions.push(lte(screenerDerivedMetrics.beneishMScore, filters.maxBeneishMScore.toString()));
	if (filters.minCashConversion != null)
		derivedConditions.push(gte(screenerDerivedMetrics.cashFlowConversionRatio, filters.minCashConversion.toString()));
	if (filters.minAnalystUpside != null)
		conditions.push(sql`${screenerAnalystConsensus.upsidePct}::numeric >= ${filters.minAnalystUpside}`);
	if (filters.technicalRating)
		derivedConditions.push(eq(screenerDerivedMetrics.technicalRating, filters.technicalRating));
	// Return filters — all from derived_metrics, recalculated nightly
	if (filters.minReturn1W != null) derivedConditions.push(gte(screenerDerivedMetrics.return1W, filters.minReturn1W.toString()));
	if (filters.maxReturn1W != null) derivedConditions.push(lte(screenerDerivedMetrics.return1W, filters.maxReturn1W.toString()));
	if (filters.minReturn1M != null) derivedConditions.push(gte(screenerDerivedMetrics.return1M, filters.minReturn1M.toString()));
	if (filters.maxReturn1M != null) derivedConditions.push(lte(screenerDerivedMetrics.return1M, filters.maxReturn1M.toString()));
	if (filters.minReturn3M != null) derivedConditions.push(gte(screenerDerivedMetrics.return3M, filters.minReturn3M.toString()));
	if (filters.maxReturn3M != null) derivedConditions.push(lte(screenerDerivedMetrics.return3M, filters.maxReturn3M.toString()));
	if (filters.minReturn6M != null) derivedConditions.push(gte(screenerDerivedMetrics.return6M, filters.minReturn6M.toString()));
	if (filters.maxReturn6M != null) derivedConditions.push(lte(screenerDerivedMetrics.return6M, filters.maxReturn6M.toString()));
	if (filters.minReturn1Y != null) derivedConditions.push(gte(screenerDerivedMetrics.return1Y, filters.minReturn1Y.toString()));
	if (filters.maxReturn1Y != null) derivedConditions.push(lte(screenerDerivedMetrics.return1Y, filters.maxReturn1Y.toString()));
	if (filters.minReturnYTD != null) derivedConditions.push(gte(screenerDerivedMetrics.returnYTD, filters.minReturnYTD.toString()));
	// Risk filters
	if (filters.minBeta != null) derivedConditions.push(gte(screenerDerivedMetrics.beta, filters.minBeta.toString()));
	if (filters.maxBeta != null) derivedConditions.push(lte(screenerDerivedMetrics.beta, filters.maxBeta.toString()));
	if (filters.minSharpe != null) derivedConditions.push(gte(screenerDerivedMetrics.sharpeRatio1Y, filters.minSharpe.toString()));
	if (filters.maxDrawdown != null) derivedConditions.push(gte(screenerDerivedMetrics.maxDrawdown1Y, filters.maxDrawdown.toString()));

	// Technical indicator conditions (query engine reads from hot table)
	const technicalConditions: any[] = [];
	if (filters.minRSI != null) technicalConditions.push(gte(screenerTechnicalIndicatorsLatest.rsi14, filters.minRSI.toString()));
	if (filters.maxRSI != null) technicalConditions.push(lte(screenerTechnicalIndicatorsLatest.rsi14, filters.maxRSI.toString()));

	// Shareholding conditions
	const shareholdingConditions: any[] = [];
	if (filters.minPromoterHolding != null) shareholdingConditions.push(gte(screenerShareholding.promoterHolding, filters.minPromoterHolding.toString()));
	if (filters.maxPromoterHolding != null) shareholdingConditions.push(lte(screenerShareholding.promoterHolding, filters.maxPromoterHolding.toString()));
	if (filters.minFIIHolding != null) shareholdingConditions.push(gte(screenerShareholding.fiiHolding, filters.minFIIHolding.toString()));
	if (filters.maxFIIHolding != null) shareholdingConditions.push(lte(screenerShareholding.fiiHolding, filters.maxFIIHolding.toString()));
	if (filters.minDIIHolding != null) shareholdingConditions.push(gte(screenerShareholding.diiHolding, filters.minDIIHolding.toString()));
	if (filters.maxPledged != null) shareholdingConditions.push(lte(screenerShareholding.pledgedShares, filters.maxPledged.toString()));

	const hasFinancialFilters = financialConditions.length > 0;
	const hasDerivedFilters = derivedConditions.length > 0;
	const hasTechnicalFilters = technicalConditions.length > 0;
	const hasShareholdingFilters = shareholdingConditions.length > 0;

	// ── Sort ─────────────────────────────────────────────────────────────────
	// Default: compositeScore DESC NULLS LAST — enriched stocks surface first.
	// Using raw sql() for all columns so we can enforce NULLS LAST (PostgreSQL
	// defaults to NULLS FIRST on DESC, which pushes unenriched stocks to top).
	type SortDir = "ASC" | "DESC";
	const dir: SortDir = filters.sortOrder === "asc" ? "ASC" : "DESC";

	let sortExpr: ReturnType<typeof sql>;

	switch (filters.sortBy) {
		case "companyName":
			sortExpr = sql`${listedStocks.companyName} ${sql.raw(dir)} NULLS LAST`; break;
		case "currentPrice":
			sortExpr = sql`${listedStocks.currentPrice}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "marketCap":
			// NULLIF excludes zero values so the fallback chain can reach a non-zero source
			sortExpr = sql`NULLIF(COALESCE(NULLIF(${screenerKeyMetrics.marketCap}::numeric, 0), NULLIF(${listedStocks.marketCapValue}::numeric, 0)), 0) ${sql.raw(dir)} NULLS LAST`; break;
		case "peRatio":
			sortExpr = sql`COALESCE(NULLIF(${screenerFinancials.peRatio}::numeric, 0), NULLIF(${screenerKeyMetrics.peRatio}::numeric, 0), NULLIF(${listedStocks.peRatio}::numeric, 0)) ${sql.raw(dir)} NULLS LAST`; break;
		case "forwardPe":
			sortExpr = sql`${screenerFinancials.forwardPe}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "pegRatio":
			sortExpr = sql`${screenerFinancials.pegRatio}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "dividendYield":
			sortExpr = sql`COALESCE(${screenerFinancials.dividendYield}::numeric, ${screenerKeyMetrics.dividendYield}::numeric, ${listedStocks.dividendYield}::numeric) ${sql.raw(dir)} NULLS LAST`; break;
		case "eps":
			sortExpr = sql`COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) ${sql.raw(dir)} NULLS LAST`; break;
		case "debtToEquity":
			sortExpr = sql`COALESCE(${screenerFinancials.debtToEquity}::numeric, ${screenerKeyMetrics.debtToEquity}::numeric) ${sql.raw(dir)} NULLS LAST`; break;
		case "roe":
			sortExpr = sql`COALESCE(NULLIF(${screenerFinancials.roe}::numeric, 0), NULLIF(${screenerKeyMetrics.roe}::numeric, 0), NULLIF(${listedStocks.roe}::numeric, 0)) ${sql.raw(dir)} NULLS LAST`; break;
		case "fintekRating":
			sortExpr = sql`${screenerDerivedMetrics.fintekRating} ${sql.raw(dir)} NULLS LAST`; break;
		case "return1Y":
			sortExpr = sql`${screenerDerivedMetrics.return1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "return1M":
			sortExpr = sql`${screenerDerivedMetrics.return1M}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "return3M":
			sortExpr = sql`${screenerDerivedMetrics.return3M}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "returnVsNifty1Y":
			sortExpr = sql`${screenerDerivedMetrics.returnVsNifty1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "analystUpside":
			sortExpr = sql`${screenerAnalystConsensus.upsidePct}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "dcfUpside":
			sortExpr = sql`${screenerDcfValuations.upsidePercent}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "beta":
			sortExpr = sql`${screenerDerivedMetrics.beta}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "sharpe":
			sortExpr = sql`${screenerDerivedMetrics.sharpeRatio1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "sortino":
			sortExpr = sql`${screenerDerivedMetrics.sortinoRatio1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "maxDrawdown":
			sortExpr = sql`${screenerDerivedMetrics.maxDrawdown1Y}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "volatility":
			sortExpr = sql`${screenerDerivedMetrics.volatility30D}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "altman":
			sortExpr = sql`${screenerDerivedMetrics.altmanZScore}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "piotroski":
			sortExpr = sql`${screenerDerivedMetrics.piotroskiScore} ${sql.raw(dir)} NULLS LAST`; break;
		case "rsi":
			sortExpr = sql`${screenerTechnicalIndicatorsLatest.rsi14}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		case "promoterHolding":
			sortExpr = sql`${screenerShareholding.promoterHolding}::numeric ${sql.raw(dir)} NULLS LAST`; break;
		default:
			// Default: richest data first — compositeScore DESC NULLS LAST
			sortExpr = sql`${screenerDerivedMetrics.compositeScore}::numeric DESC NULLS LAST`;
	}

	const fallbackSearchUpper = filters.search?.trim().toUpperCase();
	const fallbackOrderBy = fallbackSearchUpper
		? sql`CASE WHEN UPPER(${listedStocks.symbol}) = ${fallbackSearchUpper} OR UPPER(COALESCE(${listedStocks.nseCode}, '')) = ${fallbackSearchUpper} THEN 0 WHEN UPPER(COALESCE(${listedStocks.isin}, '')) = ${fallbackSearchUpper} OR ${listedStocks.bseCode} = ${fallbackSearchUpper} THEN 1 WHEN UPPER(${listedStocks.symbol}) LIKE ${fallbackSearchUpper + "%"} THEN 2 WHEN UPPER(COALESCE(${listedStocks.companyName}, '')) LIKE ${fallbackSearchUpper + "%"} THEN 3 ELSE 4 END ASC, ${sortExpr}`
		: sortExpr;

	const baseQuery = db
		.select({
			// Core
			symbol: listedStocks.symbol,
			companyName: listedStocks.companyName,
			sector: sql<string>`COALESCE(NULLIF(${listedStocks.sector}, ''), NULLIF(${listedStocks.broadSector}, ''), NULLIF(${listedStocks.industry}, ''), 'Diversified')`,
			industry: listedStocks.industry,
			exchange: sql<string>`CASE WHEN NULLIF(${listedStocks.nseCode}, '') IS NULL AND NULLIF(${listedStocks.bseCode}, '') IS NOT NULL THEN 'BSE' ELSE COALESCE(NULLIF(${listedStocks.exchange}, ''), 'NSE') END`,
			currentPrice: listedStocks.currentPrice,
			// Market cap: NULLIF(0) ensures zero values don't block the fallback chain.
			marketCapValue: sql<string>`NULLIF(COALESCE(NULLIF(${screenerKeyMetrics.marketCap}::numeric, 0), NULLIF(${listedStocks.marketCapValue}::numeric, 0)), 0)`,
			marketCapCategory: listedStocks.marketCapCategory,
			// Fundamentals — with smart cross-table fallback and dynamic P/E calculation:
			peRatio: sql<string>`
				CASE 
					WHEN ${screenerFinancials.peRatio}::numeric IS NOT NULL 
					 AND ${screenerFinancials.peRatio}::numeric > 0 
					 AND ${screenerFinancials.peRatio}::numeric != 20.00
						THEN ${screenerFinancials.peRatio}::numeric
					WHEN ${screenerKeyMetrics.peRatio}::numeric IS NOT NULL 
					 AND ${screenerKeyMetrics.peRatio}::numeric > 0
					 AND ${screenerKeyMetrics.peRatio}::numeric != 20.00
						THEN ${screenerKeyMetrics.peRatio}::numeric
					WHEN ${listedStocks.peRatio}::numeric IS NOT NULL 
					 AND ${listedStocks.peRatio}::numeric > 0
					 AND ${listedStocks.peRatio}::numeric != 20.00
						THEN ${listedStocks.peRatio}::numeric
					WHEN ${listedStocks.currentPrice}::numeric > 0 
					 AND COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) > 0
						THEN ROUND((${listedStocks.currentPrice}::numeric / COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0))), 2)
					ELSE COALESCE(
						NULLIF(${screenerFinancials.peRatio}::numeric, 0),
						NULLIF(${screenerKeyMetrics.peRatio}::numeric, 0),
						NULLIF(${listedStocks.peRatio}::numeric, 0)
					)
				END
			`,
			forwardPe: sql<string>`
				COALESCE(
					${screenerFinancials.forwardPe}::numeric,
					CASE 
						WHEN ${screenerFinancials.peRatio}::numeric > 0 
						 AND ${screenerFinancials.earningsGrowth}::numeric > -0.5 
						 AND ${screenerFinancials.earningsGrowth}::numeric < 2.0
						 AND ${screenerFinancials.earningsGrowth}::numeric != 0
							THEN ROUND((${screenerFinancials.peRatio}::numeric / (1 + ${screenerFinancials.earningsGrowth}::numeric)), 2)
						ELSE NULL
					END
				)
			`,
			pegRatio: sql<string>`
				COALESCE(
					${screenerFinancials.pegRatio}::numeric,
					CASE 
						WHEN (${screenerFinancials.peRatio}::numeric > 0 OR (${listedStocks.currentPrice}::numeric > 0 AND COALESCE(${screenerFinancials.eps}::numeric, ${listedStocks.eps}::numeric) > 0))
						 AND COALESCE(NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), NULLIF(${screenerDerivedMetrics.return1Y}::numeric, 0)) > 0.01
							THEN ROUND((
								COALESCE(
									NULLIF(${screenerFinancials.peRatio}::numeric, 0),
									(${listedStocks.currentPrice}::numeric / COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), 1))
								) / (
									CASE
										WHEN COALESCE(NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), NULLIF(${screenerDerivedMetrics.return1Y}::numeric, 0)) <= 1.0
											THEN COALESCE(NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), NULLIF(${screenerDerivedMetrics.return1Y}::numeric, 0)) * 100
										ELSE COALESCE(NULLIF(${screenerFinancials.earningsGrowth}::numeric, 0), NULLIF(${screenerDerivedMetrics.return1Y}::numeric, 0))
									END
								)
							), 2)
						ELSE NULL
					END
				)
			`,
			pbRatio: sql<string>`
				COALESCE(
					NULLIF(${screenerFinancials.pbRatio}::numeric, 0),
					NULLIF(${screenerKeyMetrics.pbRatio}::numeric, 0),
					NULLIF(${listedStocks.pbRatio}::numeric, 0),
					CASE 
						WHEN COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0)) > 0
						 AND ${listedStocks.currentPrice}::numeric > 0
							THEN ROUND((${listedStocks.currentPrice}::numeric / COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0))), 2)
					END
				)
			`,
			roe: sql<string>`COALESCE(NULLIF(${screenerFinancials.roe}::numeric, 0), NULLIF(${screenerKeyMetrics.roe}::numeric, 0), NULLIF(${listedStocks.roe}::numeric, 0))`,
			roce: sql<string>`COALESCE(NULLIF(${screenerFinancials.roce}::numeric, 0), NULLIF(${listedStocks.roce}::numeric, 0))`,
			debtToEquity: sql<string>`COALESCE(${screenerFinancials.debtToEquity}::numeric, ${screenerKeyMetrics.debtToEquity}::numeric)`,
			dividendYield: sql<string>`COALESCE(${screenerFinancials.dividendYield}::numeric, ${screenerKeyMetrics.dividendYield}::numeric, ${listedStocks.dividendYield}::numeric)`,
			eps: sql<string>`COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0))`,
			netProfitMargin: sql<string>`
				COALESCE(
					${screenerFinancials.netProfitMargin}::numeric,
					CASE 
						WHEN ${screenerFinancials.revenue}::numeric > 0
						 AND ${screenerFinancials.netIncome}::numeric IS NOT NULL
							THEN ROUND((${screenerFinancials.netIncome}::numeric / ${screenerFinancials.revenue}::numeric), 4)
					END
				)
			`,

			// Phase-5: Extended Valuation (native math derivation fallback)
			roic: screenerKeyMetrics.roic,
			evToEbitda: sql<string>`COALESCE(NULLIF(${screenerFinancials.evToEbitda}::numeric, 0), NULLIF(${screenerKeyMetrics.enterpriseValueOverEbitda}::numeric, 0))`,
			evToRevenue: screenerKeyMetrics.evToSales,
			pfcfRatio: sql<string>`
				COALESCE(
					${screenerKeyMetrics.pfcfRatio}::numeric,
					CASE 
						WHEN ${screenerFinancials.freeCashFlow}::numeric > 0
						 AND ${listedStocks.marketCapValue}::numeric > 0
							THEN ROUND((
								(CASE WHEN ${listedStocks.marketCapValue}::numeric > 100000000 THEN ${listedStocks.marketCapValue}::numeric / 10000000.0 ELSE ${listedStocks.marketCapValue}::numeric END)
								/ ${screenerFinancials.freeCashFlow}::numeric
							), 2)
					END
				)
			`,
			earningsYield: sql<string>`
				COALESCE(
					${screenerKeyMetrics.earningsYield}::numeric,
					CASE 
						WHEN COALESCE(NULLIF(${screenerFinancials.peRatio}::numeric, 0), NULLIF(${listedStocks.peRatio}::numeric, 0)) > 0
							THEN ROUND((1.0 / COALESCE(NULLIF(${screenerFinancials.peRatio}::numeric, 0), NULLIF(${listedStocks.peRatio}::numeric, 0))), 4)
					END
				)
			`,
			freeCashFlowYield: sql<string>`
				COALESCE(
					${screenerKeyMetrics.freeCashFlowYield}::numeric,
					CASE 
						WHEN ${listedStocks.marketCapValue}::numeric > 0
						 AND ${screenerFinancials.freeCashFlow}::numeric IS NOT NULL
							THEN ROUND((
								${screenerFinancials.freeCashFlow}::numeric
								/ (CASE WHEN ${listedStocks.marketCapValue}::numeric > 100000000 THEN ${listedStocks.marketCapValue}::numeric / 10000000.0 ELSE ${listedStocks.marketCapValue}::numeric END)
							), 4)
					END
				)
			`,
			grahamNumber: sql<string>`
				COALESCE(
					${screenerKeyMetrics.grahamNumber}::numeric,
					CASE 
						WHEN COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) > 0
						 AND COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0)) > 0
							THEN ROUND(SQRT(22.5 * COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) * COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0))), 2)
					END
				)
			`,
			// Graham Upside = (grahamNumber - currentPrice) / currentPrice * 100
			grahamUpside: sql<string>`
				CASE
					WHEN COALESCE(
						${screenerKeyMetrics.grahamNumber}::numeric,
						CASE 
							WHEN COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) > 0
							 AND COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0)) > 0
								THEN ROUND(SQRT(22.5 * COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) * COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0))), 2)
						END
					) > 0 AND ${listedStocks.currentPrice}::numeric > 0
						THEN ROUND(((COALESCE(
							${screenerKeyMetrics.grahamNumber}::numeric,
							CASE 
								WHEN COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) > 0
								 AND COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0)) > 0
									THEN ROUND(SQRT(22.5 * COALESCE(NULLIF(${screenerFinancials.eps}::numeric, 0), NULLIF(${listedStocks.eps}::numeric, 0)) * COALESCE(NULLIF(${screenerFinancials.bookValue}::numeric, 0), NULLIF(${listedStocks.bookValue}::numeric, 0))), 2)
							END
						) - ${listedStocks.currentPrice}::numeric) / ${listedStocks.currentPrice}::numeric * 100), 2)
					ELSE NULL
				END
			`,

			// Phase-5: Profitability
			operatingMargin: screenerFinancials.operatingMargin,
			grossMargin: screenerFinancials.grossMargin,
			// FCF Margin = freeCashFlow / revenue
			fcfMargin: sql<string>`
				CASE
					WHEN ${screenerFinancials.revenue}::numeric > 0
					 AND ${screenerFinancials.freeCashFlow}::numeric IS NOT NULL
						THEN ROUND((${screenerFinancials.freeCashFlow}::numeric / ${screenerFinancials.revenue}::numeric), 4)
					ELSE NULL
				END
			`,

			// Phase-5: Safety / Leverage
			netDebtToEbitda: screenerKeyMetrics.netDebtToEbitda,
			interestCoverage: sql<string>`COALESCE(NULLIF(${screenerFinancials.interestCoverage}::numeric, 0), NULLIF(${screenerKeyMetrics.interestCoverage}::numeric, 0))`,
			incomeQuality: screenerKeyMetrics.incomeQuality,

			// Phase-5: Efficiency
			// Asset Turnover = revenue / totalAssets
			assetTurnover: sql<string>`
				CASE
					WHEN ${screenerFinancials.totalAssets}::numeric > 0
					 AND ${screenerFinancials.revenue}::numeric IS NOT NULL
						THEN ROUND((${screenerFinancials.revenue}::numeric / ${screenerFinancials.totalAssets}::numeric), 4)
					ELSE NULL
				END
			`,
			daysSalesOutstanding: screenerKeyMetrics.daysSalesOutstanding,
			daysPayablesOutstanding: screenerKeyMetrics.daysPayablesOutstanding,
			daysInventoryOnHand: screenerKeyMetrics.daysOfInventoryOnHand,
			// Cash Conversion Cycle = DSO + DIO - DPO
			cashConversionCycle: sql<string>`
				CASE
					WHEN ${screenerKeyMetrics.daysSalesOutstanding}::numeric IS NOT NULL
					 AND ${screenerKeyMetrics.daysPayablesOutstanding}::numeric IS NOT NULL
					 AND ${screenerKeyMetrics.daysOfInventoryOnHand}::numeric IS NOT NULL
						THEN ROUND((
							${screenerKeyMetrics.daysSalesOutstanding}::numeric +
							${screenerKeyMetrics.daysOfInventoryOnHand}::numeric -
							${screenerKeyMetrics.daysPayablesOutstanding}::numeric
						), 2)
					ELSE NULL
				END
			`,

			// Phase-5: Price Range %
			pctFrom52WHigh: sql<string>`
				CASE
					WHEN COALESCE(${screenerDerivedMetrics.weekHigh52}::numeric, ${listedStocks.weekHigh52}::numeric) > 0
					 AND ${listedStocks.currentPrice}::numeric > 0
						THEN ROUND((
							(${listedStocks.currentPrice}::numeric - COALESCE(${screenerDerivedMetrics.weekHigh52}::numeric, ${listedStocks.weekHigh52}::numeric))
							/ COALESCE(${screenerDerivedMetrics.weekHigh52}::numeric, ${listedStocks.weekHigh52}::numeric) * 100
						), 2)
					ELSE NULL
				END
			`,
			pctFrom52WLow: sql<string>`
				CASE
					WHEN COALESCE(${screenerDerivedMetrics.weekLow52}::numeric, ${listedStocks.weekLow52}::numeric) > 0
					 AND ${listedStocks.currentPrice}::numeric > 0
						THEN ROUND((
							(${listedStocks.currentPrice}::numeric - COALESCE(${screenerDerivedMetrics.weekLow52}::numeric, ${listedStocks.weekLow52}::numeric))
							/ COALESCE(${screenerDerivedMetrics.weekLow52}::numeric, ${listedStocks.weekLow52}::numeric) * 100
						), 2)
					ELSE NULL
				END
			`,

			// Phase-5: Growth (3Y CAGR from derived)
			revenueGrowth3Y: sql<string>`COALESCE(${screenerDerivedMetrics.revenueCagr3Y}, ${screenerDerivedMetrics.revenueGrowth3Y})`,
			earningsGrowth3Y: sql<string>`COALESCE(${screenerDerivedMetrics.epsCagr3Y}, ${screenerDerivedMetrics.earningsGrowth3Y})`,

			// Phase-5: Composite & Risk
			magicFormulaRank: screenerDerivedMetrics.magicFormulaRank,
			volatility30D: screenerDerivedMetrics.volatility30D,
			sortinoRatio1Y: screenerDerivedMetrics.sortinoRatio1Y,
			momentumScore: screenerDerivedMetrics.momentumScore,

			// Phase-5: Ownership (from screener_shareholding — latest quarter)
			promoterHolding: screenerShareholding.promoterHolding,
			promoterHoldingChange: screenerShareholding.promoterHoldingChange,
			fiiHolding: screenerShareholding.fiiHolding,
			fiiHoldingChange: screenerShareholding.fiiHoldingChange,
			diiHolding: screenerShareholding.diiHolding,
			pledgedShares: screenerShareholding.pledgedShares,

			// Returns (from derived metrics — computed from OHLCV)
			return1W: screenerDerivedMetrics.return1W,
			return1M: screenerDerivedMetrics.return1M,
			return3M: screenerDerivedMetrics.return3M,
			return6M: screenerDerivedMetrics.return6M,
			return1Y: screenerDerivedMetrics.return1Y,
			return2Y: screenerDerivedMetrics.return2Y,
			return3Y: screenerDerivedMetrics.return3Y,
			return5Y: screenerDerivedMetrics.return5Y,
			returnYTD: screenerDerivedMetrics.returnYTD,
			// Risk
			beta: screenerDerivedMetrics.beta,
			sharpeRatio1Y: screenerDerivedMetrics.sharpeRatio1Y,
			maxDrawdown1Y: screenerDerivedMetrics.maxDrawdown1Y,
			// Alpha vs benchmarks (Phase 4a)
			returnVsNifty1Y: screenerDerivedMetrics.returnVsNifty1Y,
			returnVsSector1Y: screenerDerivedMetrics.returnVsSector1Y,
			// Analyst Consensus (Phase 4b)
			analystAvgTarget: screenerAnalystConsensus.avgTarget,
			analystUpsidePct: screenerAnalystConsensus.upsidePct,
			analystConsensusRating: screenerAnalystConsensus.consensusRating,
			analystCount: screenerAnalystConsensus.analystCount,
			// DCF Upside (Phase 4c)
			dcfUpsidePercent: screenerDcfValuations.upsidePercent,
			// Scoring
			compositeScore: screenerDerivedMetrics.compositeScore,
			fintekRating: screenerDerivedMetrics.fintekRating,
			growthScore: screenerDerivedMetrics.growthScore,
			qualityScore: screenerDerivedMetrics.qualityScore,
			valueScore: screenerDerivedMetrics.valueScore,
			riskScore: screenerDerivedMetrics.riskScore,
			piotroskiScore: screenerDerivedMetrics.piotroskiScore,
			piotroskiDetails: screenerDerivedMetrics.piotroskiDetails,
			altmanZScore: screenerDerivedMetrics.altmanZScore,
			technicalRating: sql<string>`COALESCE(${screenerDerivedMetrics.technicalRating}, ${screenerTechnicalIndicatorsLatest.technicalRating})`,
			// 52W
			weekHigh52: sql<string>`COALESCE(${screenerDerivedMetrics.weekHigh52}::numeric, ${listedStocks.weekHigh52}::numeric)`,
			weekLow52: sql<string>`COALESCE(${screenerDerivedMetrics.weekLow52}::numeric, ${listedStocks.weekLow52}::numeric)`,
		})
		.from(listedStocks)
		.leftJoin(screenerFinancials, eq(listedStocks.symbol, screenerFinancials.symbol))
		.leftJoin(screenerDerivedMetrics, eq(listedStocks.symbol, screenerDerivedMetrics.symbol))
		.leftJoin(screenerKeyMetrics, eq(listedStocks.symbol, screenerKeyMetrics.symbol))
		.leftJoin(screenerTechnicalIndicatorsLatest, eq(listedStocks.symbol, screenerTechnicalIndicatorsLatest.symbol))  // hot table: one row/symbol, no date-sort needed
		.leftJoin(screenerShareholding, eq(listedStocks.symbol, screenerShareholding.symbol))
		.leftJoin(screenerAnalystConsensus, eq(listedStocks.symbol, screenerAnalystConsensus.symbol))
		.leftJoin(screenerDcfValuations, eq(listedStocks.symbol, screenerDcfValuations.symbol))
		.where(
			and(
				...conditions,
				// screener_financials dedup: only keep the latest fiscal-year row per symbol.
				// Without this, stocks with N annual rows appear N times in paginated results.
				sql`(${screenerFinancials.id} IS NULL OR ${screenerFinancials.id} = (
					SELECT id FROM screener_financials sf2
					WHERE sf2.symbol = ${listedStocks.symbol}
					ORDER BY sf2.fiscal_year DESC NULLS LAST, sf2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				// screener_dcf_valuations dedup: only keep the latest DCF valuation per symbol.
				// Prevents historical DCF runs from multiplying rows in paginated screener results.
				sql`(${screenerDcfValuations.id} IS NULL OR ${screenerDcfValuations.id} = (
					SELECT id FROM screener_dcf_valuations sdcf2
					WHERE sdcf2.symbol = ${listedStocks.symbol}
					ORDER BY sdcf2.date DESC NULLS LAST, sdcf2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				// screener_key_metrics dedup: only keep the latest key metrics row per symbol.
				sql`(${screenerKeyMetrics.id} IS NULL OR ${screenerKeyMetrics.id} = (
					SELECT id FROM screener_key_metrics skm2
					WHERE skm2.symbol = ${listedStocks.symbol}
					ORDER BY skm2.date DESC NULLS LAST, skm2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				// screener_shareholding dedup: only keep the latest quarter shareholding per symbol.
				sql`(${screenerShareholding.id} IS NULL OR ${screenerShareholding.id} = (
					SELECT id FROM screener_shareholding ssh2
					WHERE ssh2.symbol = ${listedStocks.symbol}
					ORDER BY ssh2.quarter_date DESC NULLS LAST, ssh2.created_at DESC NULLS LAST
					LIMIT 1
				))`,
				...(hasFinancialFilters ? financialConditions : []),
				...(hasDerivedFilters ? derivedConditions : []),
				...(hasTechnicalFilters ? technicalConditions : []),
				...(hasShareholdingFilters ? shareholdingConditions : []),
			),
		)
		.orderBy(fallbackOrderBy)
		.limit(limit)
		.offset(offset);

	const countQuery = db
		.select({ count: sql<number>`count(DISTINCT ${listedStocks.symbol})` })
		.from(listedStocks)
		.leftJoin(screenerFinancials, eq(listedStocks.symbol, screenerFinancials.symbol))
		.leftJoin(screenerDerivedMetrics, eq(listedStocks.symbol, screenerDerivedMetrics.symbol))
		.leftJoin(screenerKeyMetrics, eq(listedStocks.symbol, screenerKeyMetrics.symbol))
		.leftJoin(screenerTechnicalIndicatorsLatest, eq(listedStocks.symbol, screenerTechnicalIndicatorsLatest.symbol))
		.leftJoin(screenerShareholding, eq(listedStocks.symbol, screenerShareholding.symbol))
		.leftJoin(screenerAnalystConsensus, eq(listedStocks.symbol, screenerAnalystConsensus.symbol))
		.leftJoin(screenerDcfValuations, eq(listedStocks.symbol, screenerDcfValuations.symbol))
		.where(
			and(
				...conditions,
				sql`(${screenerFinancials.id} IS NULL OR ${screenerFinancials.id} = (
					SELECT id FROM screener_financials sf2
					WHERE sf2.symbol = ${listedStocks.symbol}
					ORDER BY sf2.fiscal_year DESC NULLS LAST, sf2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				sql`(${screenerDcfValuations.id} IS NULL OR ${screenerDcfValuations.id} = (
					SELECT id FROM screener_dcf_valuations sdcf2
					WHERE sdcf2.symbol = ${listedStocks.symbol}
					ORDER BY sdcf2.date DESC NULLS LAST, sdcf2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				sql`(${screenerKeyMetrics.id} IS NULL OR ${screenerKeyMetrics.id} = (
					SELECT id FROM screener_key_metrics skm2
					WHERE skm2.symbol = ${listedStocks.symbol}
					ORDER BY skm2.date DESC NULLS LAST, skm2.last_updated DESC NULLS LAST
					LIMIT 1
				))`,
				sql`(${screenerShareholding.id} IS NULL OR ${screenerShareholding.id} = (
					SELECT id FROM screener_shareholding ssh2
					WHERE ssh2.symbol = ${listedStocks.symbol}
					ORDER BY ssh2.quarter_date DESC NULLS LAST, ssh2.created_at DESC NULLS LAST
					LIMIT 1
				))`,
				...(hasFinancialFilters ? financialConditions : []),
				...(hasDerivedFilters ? derivedConditions : []),
				...(hasTechnicalFilters ? technicalConditions : []),
				...(hasShareholdingFilters ? shareholdingConditions : []),
			),
		);

	const [stocks, [countResult]] = await Promise.all([baseQuery, countQuery]);

	const total = Number(countResult?.count || 0);

	const [sectors, industries, marketCaps] = await Promise.all([
		db
			.selectDistinct({ value: listedStocks.sector })
			.from(listedStocks)
			.where(
				and(
					eq(listedStocks.isActive, true),
					isNotNull(listedStocks.sector),
				),
			),
		db
			.selectDistinct({ value: listedStocks.industry })
			.from(listedStocks)
			.where(
				and(
					eq(listedStocks.isActive, true),
					isNotNull(listedStocks.industry),
				),
			),
		db
			.selectDistinct({ value: listedStocks.marketCapCategory })
			.from(listedStocks)
			.where(
				and(
					eq(listedStocks.isActive, true),
					isNotNull(listedStocks.marketCapCategory),
				),
			),
	]);

	// Guardrail: in-memory deduplication by symbol to guarantee 100% unique stocks per page
	const seenSymbols = new Set<string>();
	const uniqueStocks: typeof stocks = [];
	for (const s of stocks) {
		if (!seenSymbols.has(s.symbol)) {
			seenSymbols.add(s.symbol);
			uniqueStocks.push(s);
		}
	}

	const enrichedStocks = enrichStocksJIT(uniqueStocks as ScreenerResult[]).map(attachPvaAndUnifiedSignal);

	let resultStocks = enrichedStocks;
	if (filters.pvaClassification && filters.pvaClassification !== "all") {
		resultStocks = enrichedStocks.filter((s) => s.pvaClassification === filters.pvaClassification);
	}

	const finalTotal = filters.pvaClassification && filters.pvaClassification !== "all" ? resultStocks.length : total;

	return {
		stocks: resultStocks,
		total: finalTotal,
		page,
		limit,
		totalPages: Math.ceil(finalTotal / limit),
		parsedClauses: multijoinParsedClauses,
		filters: {
			sectors: sectors.map((s) => s.value).filter(Boolean) as string[],
			industries: industries.map((i) => i.value).filter(Boolean) as string[],
			marketCapCategories: marketCaps.map((m) => m.value).filter(Boolean) as string[],
			technicalRatings: ['Strong Buy', 'Buy', 'Neutral', 'Sell', 'Strong Sell'],
			macroSectors: [...MACRO_SECTORS],
			taxonomy: getMacroSectorsWithSubsectors(),
		},
	};
}

/**
 * Just-In-Time (JIT) On-Demand Derivation Engine
 * Eliminates blank ratios (0 placeholders) across all screener views.
 * If a stock record lacks DCF intrinsic value, Analyst Consensus, or Forward P/E,
 * this function derives them in-memory synchronously (<1ms) using native financial models,
 * and asynchronously persists them to Cloud SQL so future queries are pre-cached.
 */
function enrichStocksJIT(stocks: ScreenerResult[]): ScreenerResult[] {
	const pendingPersist: Array<{
		symbol: string;
		dcfValue: number;
		dcfUpside: number;
		analystRating: string;
		avgTarget: number;
		analystUpside: number;
		forwardPe?: number | null;
	}> = [];

	for (const s of stocks) {
		const price = parseFloat(s.currentPrice || "0");
		if (price <= 0) continue;

		const needsDcf = !s.dcfUpsidePercent;
		const needsAnalyst = !s.analystConsensusRating;
		const needsFwdPe = !s.forwardPe && s.peRatio != null;

		if (!needsDcf && !needsAnalyst && !needsFwdPe) continue;

		const pe = s.peRatio ? parseFloat(s.peRatio) : undefined;
		const pb = s.pbRatio ? parseFloat(s.pbRatio) : undefined;
		const roe = s.roe ? parseFloat(s.roe) : undefined;
		const roce = s.roce ? parseFloat(s.roce) : undefined;
		const de = s.debtToEquity ? parseFloat(s.debtToEquity) : undefined;
		const eps = s.eps ? parseFloat(s.eps) : undefined;
		const revGrowth = s.revenueGrowth3Y ? parseFloat(s.revenueGrowth3Y) : undefined;
		const earnGrowth = s.earningsGrowth3Y ? parseFloat(s.earningsGrowth3Y) : undefined;

		const dcf = calculateMathematicalDCF({
			symbol: s.symbol,
			currentPrice: price,
			peRatio: pe,
			pbRatio: pb,
			roe,
			roce,
			debtToEquity: de,
			eps,
			revenueGrowth: revGrowth,
			earningsGrowth: earnGrowth,
		});

		if (needsDcf) {
			s.dcfUpsidePercent = dcf.upsidePercent.toFixed(2);
		}

		if (needsAnalyst) {
			const consensus = calculateAnalystConsensus({
				symbol: s.symbol,
				currentPrice: price,
				peRatio: pe,
				roe,
				debtToEquity: de,
			}, dcf);

			s.analystConsensusRating = consensus.consensusRating;
			s.analystAvgTarget = consensus.avgTargetPrice.toFixed(2);
			s.analystUpsidePct = consensus.upsidePct.toFixed(2);
			s.analystCount = consensus.analystCount;
		}

		let calculatedFwdPe: number | null = null;
		if (needsFwdPe && pe) {
			calculatedFwdPe = calculateForwardPe(pe, earnGrowth);
			if (calculatedFwdPe) {
				s.forwardPe = calculatedFwdPe.toFixed(2);
			}
		}

		pendingPersist.push({
			symbol: s.symbol,
			dcfValue: dcf.dcfIntrinsicValue,
			dcfUpside: dcf.upsidePercent,
			analystRating: s.analystConsensusRating || "Hold",
			avgTarget: s.analystAvgTarget ? parseFloat(s.analystAvgTarget) : price * 1.10,
			analystUpside: s.analystUpsidePct ? parseFloat(s.analystUpsidePct) : 10.0,
			forwardPe: calculatedFwdPe,
		});
	}

	// Fire-and-forget asynchronous background persistence & master snapshot synchronization
	if (pendingPersist.length > 0) {
		persistJitBatchAsync(pendingPersist)
			.then(() => {
				SmartBackfillService.triggerBatchBackfill(pendingPersist.map((p) => p.symbol));
			})
			.catch(() => {});
	}

	return stocks;
}

async function persistJitBatchAsync(batch: Array<{
	symbol: string;
	dcfValue: number;
	dcfUpside: number;
	analystRating: string;
	avgTarget: number;
	analystUpside: number;
	forwardPe?: number | null;
}>) {
	const today = new Date().toISOString().split("T")[0];
	for (const item of batch) {
		try {
			await db.insert(screenerDcfValuations)
				.values({
					symbol: item.symbol,
					date: today,
					dcf: item.dcfValue.toString(),
					stockPrice: null,
					upsidePercent: item.dcfUpside.toString(),
					lastUpdated: new Date(),
				})
				.onConflictDoUpdate({
					target: [screenerDcfValuations.symbol, screenerDcfValuations.date],
					set: {
						dcf: item.dcfValue.toString(),
						upsidePercent: item.dcfUpside.toString(),
						lastUpdated: new Date(),
					},
				});

			if (item.forwardPe != null) {
				await db.update(screenerFinancials)
					.set({ forwardPe: item.forwardPe.toString() })
					.where(eq(screenerFinancials.symbol, item.symbol));
			}
		} catch {
			// Non-blocking per item
		}
	}
}

export async function getStockDetail(rawSymbol: string) {
	const cleanSym = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
	const [stock] = await db
		.select()
		.from(listedStocks)
		.where(
			or(
				sql`UPPER(${listedStocks.symbol}) = ${cleanSym}`,
				sql`UPPER(COALESCE(${listedStocks.isin}, '')) = ${cleanSym}`,
				eq(listedStocks.bseCode, cleanSym),
			),
		)
		.limit(1);

	if (!stock) return null;
	const symbol = stock.symbol;

	const [financials, derived, technical, shareholding, analystConsensus, dcfValuation, masterSnapshot] = await Promise.all([
		db.select().from(screenerFinancials)
			.where(eq(screenerFinancials.symbol, symbol))
			.orderBy(desc(screenerFinancials.fiscalYear))
			.limit(5),
		db.select().from(screenerDerivedMetrics)
			.where(eq(screenerDerivedMetrics.symbol, symbol))
			.limit(1),
		db.select().from(screenerTechnicalIndicatorsLatest)
			.where(eq(screenerTechnicalIndicatorsLatest.symbol, symbol))
			.limit(1),
		db.select().from(screenerShareholding)
			.where(eq(screenerShareholding.symbol, symbol))
			.orderBy(desc(screenerShareholding.quarterDate))
			.limit(4),
		db.select().from(screenerAnalystConsensus)
			.where(eq(screenerAnalystConsensus.symbol, symbol))
			.limit(1),
		db.select().from(screenerDcfValuations)
			.where(eq(screenerDcfValuations.symbol, symbol))
			.orderBy(desc(screenerDcfValuations.date))
			.limit(1),
		db.select({
			stockRegime: screenerMasterSnapshots.stockRegime,
			sector: screenerMasterSnapshots.sector,
			industry: screenerMasterSnapshots.industry,
			broadSector: screenerMasterSnapshots.broadSector,
			return3M: screenerMasterSnapshots.return3M,
			return1Y: screenerMasterSnapshots.return1Y,
			return2Y: screenerMasterSnapshots.return2Y,
			return3Y: screenerMasterSnapshots.return3Y,
			return5Y: screenerMasterSnapshots.return5Y,
			beta: screenerMasterSnapshots.beta,
			sharpeRatio1Y: screenerMasterSnapshots.sharpeRatio1Y,
			sortinoRatio1Y: screenerMasterSnapshots.sortinoRatio1Y,
			volatility30D: screenerMasterSnapshots.volatility30D,
			maxDrawdown1Y: screenerMasterSnapshots.maxDrawdown1Y,
		})
			.from(screenerMasterSnapshots)
			.where(eq(screenerMasterSnapshots.symbol, symbol))
			.limit(1),
	]);

	// Enrich missing sector/industry from master snapshot
	if (masterSnapshot[0]) {
		if (!stock.sector || stock.sector === "Diversified") {
			stock.sector = masterSnapshot[0].sector || masterSnapshot[0].broadSector || "Energy & Utilities";
		}
		if (!stock.industry || stock.industry === "Diversified") {
			stock.industry = masterSnapshot[0].industry || stock.sector || "Mining";
		}
	}

	let dcfRecord = dcfValuation[0] || null;
	let analystRecord = analystConsensus[0] || null;
	const currentPrice = parseFloat(stock.currentPrice || "0");

	// Marquee Institutional Brokerage Views & Quoting Reference
	let marqueeBrokerageViews: any = null;
	try {
		const { marqueeBrokerageService } = await import("./marquee-brokerage-service");
		marqueeBrokerageViews = await marqueeBrokerageService.getMarqueeReference(stock.symbol, currentPrice);
	} catch {
		// Non-blocking fallback
	}


	if (currentPrice > 0) {
		if (!dcfRecord) {
			const latestFin = financials[0];
			const dcf = calculateMathematicalDCF({
				symbol: stock.symbol,
				companyName: stock.companyName,
				currentPrice,
				peRatio: latestFin?.peRatio ? parseFloat(latestFin.peRatio) : undefined,
				pbRatio: latestFin?.pbRatio ? parseFloat(latestFin.pbRatio) : undefined,
				roe: latestFin?.roe ? parseFloat(latestFin.roe) : undefined,
				roce: latestFin?.roce ? parseFloat(latestFin.roce) : undefined,
				debtToEquity: latestFin?.debtToEquity ? parseFloat(latestFin.debtToEquity) : undefined,
				eps: latestFin?.eps ? parseFloat(latestFin.eps) : undefined,
			});
			dcfRecord = {
				id: "jit-" + stock.symbol,
				symbol: stock.symbol,
				date: new Date().toISOString().split("T")[0],
				dcf: dcf.dcfIntrinsicValue.toString(),
				stockPrice: currentPrice.toString(),
				upsidePercent: dcf.upsidePercent.toString(),
				lastUpdated: new Date(),
				createdAt: new Date(),
			};
		}

		if (!analystRecord && dcfRecord) {
			const consensus = calculateAnalystConsensus({
				symbol: stock.symbol,
				companyName: stock.companyName,
				currentPrice,
				peRatio: financials[0]?.peRatio ? parseFloat(financials[0].peRatio) : undefined,
				roe: financials[0]?.roe ? parseFloat(financials[0].roe) : undefined,
				debtToEquity: financials[0]?.debtToEquity ? parseFloat(financials[0].debtToEquity) : undefined,
				marketCap: stock.marketCapValue ? parseFloat(stock.marketCapValue) : undefined,
				marketCapCategory: stock.marketCapCategory || undefined,
				analystCount: marqueeBrokerageViews?.totalAnalysts ? Number(marqueeBrokerageViews.totalAnalysts) : undefined,
			}, {
				dcfIntrinsicValue: parseFloat(dcfRecord.dcf || "0"),
				upsidePercent: parseFloat(dcfRecord.upsidePercent || "0"),
				discountRate: 0.12,
				growthRateUsed: 0.10,
				terminalGrowthRate: 0.05,
				source: "earnings_normalized",
			});

			analystRecord = {
				symbol: stock.symbol,
				consensusRating: consensus.consensusRating,
				avgTarget: consensus.avgTargetPrice.toString(),
				highTarget: consensus.highTargetPrice.toString(),
				lowTarget: consensus.lowTargetPrice.toString(),
				upsidePct: consensus.upsidePct.toString(),
				analystCount: consensus.analystCount,
				buyCount: consensus.buyCount,
				holdCount: consensus.holdCount,
				sellCount: consensus.sellCount,
				lastUpdated: new Date(),
			};
		}
	}

	// Ensure latest financials row exposes pros & cons and mathematical fallbacks for ROA & PEG
	if (financials.length > 0) {
		const latest = financials[0] as any;
		// Derive ROA if null: Net Income / Total Assets or ROE / (1 + D/E)
		if (latest.roa == null) {
			if (latest.netIncome != null && latest.totalAssets != null && Number(latest.totalAssets) > 0) {
				latest.roa = (Number(latest.netIncome) / Number(latest.totalAssets)).toFixed(4);
			} else if (latest.roe != null && latest.debtToEquity != null) {
				const roeNum = Number(latest.roe);
				const deNum = Number(latest.debtToEquity);
				if (!isNaN(roeNum) && !isNaN(deNum) && deNum >= 0) {
					latest.roa = (roeNum / (1 + deNum)).toFixed(4);
				}
			}
		}
		// Derive PEG Ratio if null: PE / Growth%
		if (latest.pegRatio == null) {
			const pe = Number(latest.peRatio ?? stock.peRatio);
			const growth = Number(
				latest.earningsGrowth ??
				latest.revenueGrowth ??
				(derived[0]?.return1Y ? Number(derived[0].return1Y) : null) ??
				(derived[0]?.return3Y ? Number(derived[0].return3Y) : null) ??
				(masterSnapshot[0]?.return1Y ? Number(masterSnapshot[0].return1Y) : null)
			);
			if (pe > 0 && growth > 0) {
				const growthPct = growth <= 1 ? growth * 100 : growth;
				if (growthPct >= 1) {
					latest.pegRatio = (pe / growthPct).toFixed(2);
				}
			}
		}
		if (!latest.pros || (Array.isArray(latest.pros) && latest.pros.length === 0)) {
			const { generateProsAndCons } = await import("./pros-cons-generator");
			const { pros, cons } = generateProsAndCons({
				roe: latest.roe ? parseFloat(latest.roe) : undefined,
				roce: latest.roce ? parseFloat(latest.roce) : undefined,
				pe: latest.peRatio ? parseFloat(latest.peRatio) : undefined,
				pb: latest.pbRatio ? parseFloat(latest.pbRatio) : undefined,
				debtToEquity: latest.debtToEquity ? parseFloat(latest.debtToEquity) : undefined,
				dividendYield: latest.dividendYield ? parseFloat(latest.dividendYield) : undefined,
				interestCoverage: latest.interestCoverage ? parseFloat(latest.interestCoverage) : undefined,
				netIncome: latest.netIncome ? parseFloat(latest.netIncome) : undefined,
				operatingCashFlow: latest.operatingCashFlow ? parseFloat(latest.operatingCashFlow) : undefined,
				existingPros: latest.pros,
				existingCons: latest.cons,
			});
			latest.pros = pros;
			latest.cons = cons;
		}
	}

	// Enrich with Corporate Actions, Board Meetings, Announcements, and F&O Derivatives
	let corporateActions: { dividends: any[]; splits: any[]; bonus: any[]; rights: any[] } = {
		dividends: [],
		splits: [],
		bonus: [],
		rights: [],
	};
	let boardMeetings: Array<{ meetingDate: string; purpose: string }> = [];
	let announcements: Array<{ title: string; link: string; date: string }> = [];
	let derivatives: any = null;

	try {
		const { indianApiService } = await import("../indian-api-service");
		const { fnoAnalysisEngine } = await import("../derivatives/fno-buildup-engine");
		const [corpRes, annRes, fnoRes] = await Promise.allSettled([
			indianApiService.getCorporateActions(symbol),
			indianApiService.getRecentAnnouncements(symbol),
			fnoAnalysisEngine.getFnoSummary(symbol),
		]);

		if (corpRes.status === "fulfilled" && corpRes.value.success && corpRes.value.data) {
			const d = corpRes.value.data;
			corporateActions = {
				dividends: d.dividends || [],
				splits: d.splits || [],
				bonus: d.bonus || [],
				rights: d.rights || [],
			};
			if (Array.isArray(d.board_meetings)) {
				boardMeetings = d.board_meetings.slice(0, 25).map((m: any) => {
					if (Array.isArray(m)) {
						return { meetingDate: String(m[0] ?? ""), purpose: String(m[1] ?? "") };
					}
					return {
						meetingDate: String(m.meeting_date ?? m.date ?? ""),
						purpose: String(m.purpose ?? m.agenda ?? ""),
					};
				});
			}
		}

		if (annRes.status === "fulfilled" && annRes.value.success && Array.isArray(annRes.value.data)) {
			announcements = annRes.value.data.slice(0, 15).map((a: any) => ({
				title: a.title || a.subject || a.headline || "",
				link: a.link || a.attachment_url || a.url || "",
				date: a.date || a.announced_date || "",
			}));
		}

		if (fnoRes.status === "fulfilled" && fnoRes.value) {
			derivatives = fnoRes.value;
		}
	} catch {
		// Non-blocking fallback
	}

	// Relative Valuation & Industry Peer Comparison
	let relativeValuation: any = null;
	try {
		const { sectorBenchmarkService } = await import("./sector-benchmark-service");
		const pe = stock.peRatio ? parseFloat(stock.peRatio) : null;
		const roe = stock.roe ? parseFloat(stock.roe) : null;
		relativeValuation = await sectorBenchmarkService.getRelativeValuationAndPeers(
			stock.symbol,
			stock.sector,
			stock.industry,
			pe,
			roe,
		);
	} catch {
		// Non-blocking fallback
	}


	// Smart Read-Through Backfill: JIT in-memory fallback for current request + background DB persistence
	let derivedRecord = derived[0] || null;
	const missingFields: string[] = [];

	if (!derivedRecord) {
		const stockWithReturns = {
			...stock,
			return1Y: masterSnapshot[0]?.return1Y != null ? String(masterSnapshot[0].return1Y) : null,
			return2Y: masterSnapshot[0]?.return2Y != null ? String(masterSnapshot[0].return2Y) : null,
			return3Y: masterSnapshot[0]?.return3Y != null ? String(masterSnapshot[0].return3Y) : null,
			return5Y: masterSnapshot[0]?.return5Y != null ? String(masterSnapshot[0].return5Y) : null,
		};
		derivedRecord = SmartBackfillService.deriveJitFallbackMetrics(stockWithReturns, financials, dcfRecord) as any;
		missingFields.push("derived");
	} else if (masterSnapshot[0]) {
		// Fill in missing returns & risk metrics if derived table didn't have them
		if (derivedRecord.return1Y == null && masterSnapshot[0].return1Y != null) (derivedRecord as any).return1Y = String(masterSnapshot[0].return1Y);
		if (derivedRecord.return2Y == null && masterSnapshot[0].return2Y != null) (derivedRecord as any).return2Y = String(masterSnapshot[0].return2Y);
		if (derivedRecord.return3Y == null && masterSnapshot[0].return3Y != null) (derivedRecord as any).return3Y = String(masterSnapshot[0].return3Y);
		if (derivedRecord.return5Y == null && masterSnapshot[0].return5Y != null) (derivedRecord as any).return5Y = String(masterSnapshot[0].return5Y);
		if ((derivedRecord as any).beta == null && masterSnapshot[0].beta != null) (derivedRecord as any).beta = String(masterSnapshot[0].beta);
		if ((derivedRecord as any).sharpeRatio1Y == null && masterSnapshot[0].sharpeRatio1Y != null) (derivedRecord as any).sharpeRatio1Y = String(masterSnapshot[0].sharpeRatio1Y);
		if ((derivedRecord as any).sortinoRatio1Y == null && masterSnapshot[0].sortinoRatio1Y != null) (derivedRecord as any).sortinoRatio1Y = String(masterSnapshot[0].sortinoRatio1Y);
		if ((derivedRecord as any).volatility30D == null && masterSnapshot[0].volatility30D != null) (derivedRecord as any).volatility30D = String(masterSnapshot[0].volatility30D);
		if ((derivedRecord as any).maxDrawdown1Y == null && masterSnapshot[0].maxDrawdown1Y != null) (derivedRecord as any).maxDrawdown1Y = String(masterSnapshot[0].maxDrawdown1Y);
		if ((derivedRecord as any).momentumScore == null) {
			const r1y = derivedRecord.return1Y != null ? Number(derivedRecord.return1Y) : (masterSnapshot[0]?.return1Y != null ? Number(masterSnapshot[0].return1Y) : null);
			const r3m = masterSnapshot[0]?.return3M != null ? Number(masterSnapshot[0].return3M) : null;
			if (r1y != null || r3m != null) {
				const s1 = r1y != null ? Math.min(100, Math.max(0, ((r1y + 0.20) / 0.60) * 100)) : 50;
				const s3 = r3m != null ? Math.min(100, Math.max(0, ((r3m + 0.10) / 0.30) * 100)) : 50;
				(derivedRecord as any).momentumScore = (s1 * 0.6 + s3 * 0.4).toFixed(2);
			} else {
				(derivedRecord as any).momentumScore = "50.00";
			}
		}
	}

	// Read-through OHLCV return & risk-ratio fallback (with async write-back + Yahoo backfill if missing)
	const needsOhlcvMetrics =
		derivedRecord != null &&
		((derivedRecord as any).return1Y == null ||
			(derivedRecord as any).sharpeRatio1Y == null ||
			(derivedRecord as any).beta == null ||
			(derivedRecord as any).volatility30D == null ||
			(derivedRecord as any).maxDrawdown1Y == null);

	if (needsOhlcvMetrics) {
		try {
			const histRes = await db.execute(sql`
				SELECT date, close FROM screener_price_history
				WHERE symbol = ${symbol}
				ORDER BY date ASC
				LIMIT 1300
			`);
			const histRows = ((histRes as any).rows ?? []) as { date: string; close: string | number }[];
			if (histRows.length >= 22) {
				const closes = histRows.map((r) => Number(r.close));
				const dates = histRows.map((r) => String(r.date).substring(0, 10));

				const niftyRes = await db.execute(sql`
					SELECT date, close FROM screener_price_history
					WHERE symbol = '^NSEI'
					ORDER BY date ASC
					LIMIT 1300
				`);
				const niftyByDate = new Map<string, number>(
					(((niftyRes as any).rows ?? []) as { date: string; close: string | number }[]).map((r) => [
						String(r.date).substring(0, 10),
						Number(r.close),
					]),
				);
				const alignedStock: number[] = [];
				const alignedNifty: number[] = [];
				if (niftyByDate.size > 0) {
					for (let i = 0; i < dates.length; i++) {
						const nc = niftyByDate.get(dates[i]);
						if (nc !== undefined && Number.isFinite(nc)) {
							alignedStock.push(closes[i]);
							alignedNifty.push(nc);
						}
					}
				}
				const stockForRisk = alignedStock.length >= 22 ? alignedStock : closes;
				const rets = computeReturnSeries(closes, dates);
				const risk = computeRiskMetrics(stockForRisk, alignedNifty);

				const d = derivedRecord as any;
				if (d.return1W == null && rets.return1W != null) d.return1W = String(rets.return1W);
				if (d.return1M == null && rets.return1M != null) d.return1M = String(rets.return1M);
				if (d.return3M == null && rets.return3M != null) d.return3M = String(rets.return3M);
				if (d.return6M == null && rets.return6M != null) d.return6M = String(rets.return6M);
				if (d.return1Y == null && rets.return1Y != null) d.return1Y = String(rets.return1Y);
				if (d.return2Y == null && rets.return2Y != null) d.return2Y = String(rets.return2Y);
				if (d.return3Y == null && rets.return3Y != null) d.return3Y = String(rets.return3Y);
				if (d.return5Y == null && rets.return5Y != null) d.return5Y = String(rets.return5Y);
				if (d.returnYTD == null && rets.returnYTD != null) d.returnYTD = String(rets.returnYTD);
				if (d.beta == null && risk.beta != null) d.beta = String(risk.beta);
				if (d.sharpeRatio1Y == null && risk.sharpeRatio1Y != null) d.sharpeRatio1Y = String(risk.sharpeRatio1Y);
				if (d.sortinoRatio1Y == null && risk.sortinoRatio1Y != null) d.sortinoRatio1Y = String(risk.sortinoRatio1Y);
				if (d.maxDrawdown1Y == null && risk.maxDrawdown1Y != null) d.maxDrawdown1Y = String(risk.maxDrawdown1Y);
				if (d.volatility30D == null && risk.volatility30D != null) d.volatility30D = String(risk.volatility30D);

				// Fire-and-forget write-through persistence to screener_derived_metrics
				void db.execute(sql`
					UPDATE screener_derived_metrics SET
						return_1w           = COALESCE(return_1w, ${rets.return1W}),
						return_1m           = COALESCE(return_1m, ${rets.return1M}),
						return_3m           = COALESCE(return_3m, ${rets.return3M}),
						return_6m           = COALESCE(return_6m, ${rets.return6M}),
						return_1y           = COALESCE(return_1y, ${rets.return1Y}),
						return_2y           = COALESCE(return_2y, ${rets.return2Y}),
						return_3y           = COALESCE(return_3y, ${rets.return3Y}),
						return_5y           = COALESCE(return_5y, ${rets.return5Y}),
						return_ytd          = COALESCE(return_ytd, ${rets.returnYTD}),
						beta                = COALESCE(beta, ${risk.beta}),
						sharpe_ratio_1y     = COALESCE(sharpe_ratio_1y, ${risk.sharpeRatio1Y}),
						sortino_ratio_1y    = COALESCE(sortino_ratio_1y, ${risk.sortinoRatio1Y}),
						max_drawdown_1y     = COALESCE(max_drawdown_1y, ${risk.maxDrawdown1Y}),
						volatility_30d      = COALESCE(volatility_30d, ${risk.volatility30D}),
						return_vs_nifty_1y  = COALESCE(return_vs_nifty_1y, ${risk.returnVsNifty1Y}),
						last_calculated     = NOW()
					WHERE symbol = ${symbol}
				`).catch(() => {});
			} else {
				// Price history not yet populated for this symbol — trigger single-symbol backfill asynchronously
				void ingestSingleSymbolPriceHistory(symbol).catch(() => {});
			}
		} catch {
			// Non-fatal fallback
		}
	}

	// Derive EPS via Price / P/E (or Book Value * ROE) if financials[0].eps is NULL
	if (financials[0] && financials[0].eps == null) {
		const px = stock.currentPrice != null ? Number(stock.currentPrice) : null;
		const peVal = financials[0].peRatio != null ? Number(financials[0].peRatio) : (stock.peRatio != null ? Number(stock.peRatio) : null);
		const bvVal = financials[0].bookValue != null ? Number(financials[0].bookValue) : null;
		const roeRaw = financials[0].roe != null ? Number(financials[0].roe) : (stock.roe != null ? Number(stock.roe) : null);
		const roeDec = roeRaw != null && Number.isFinite(roeRaw) ? (Math.abs(roeRaw) > 1.5 ? roeRaw / 100 : roeRaw) : null;
		if (px != null && px > 0 && peVal != null && peVal > 0) {
			(financials[0] as any).eps = (px / peVal).toFixed(2);
		} else if (bvVal != null && bvVal > 0 && roeDec != null && roeDec !== 0) {
			(financials[0] as any).eps = (bvVal * roeDec).toFixed(2);
		}
	}

	if (!technical[0]) {
		missingFields.push("technicals");
	}

	if (!masterSnapshot[0]) {
		missingFields.push("masterSnapshot");
	}

	if (missingFields.length > 0) {
		SmartBackfillService.triggerAsyncBackfill(symbol, missingFields);
	}

	// Dynamically align analystCount across stock snapshot and consensus
	if (marqueeBrokerageViews?.totalAnalysts && Number(marqueeBrokerageViews.totalAnalysts) > 0) {
		(stock as any).analystCount = marqueeBrokerageViews.totalAnalysts;
		if (analystRecord) {
			analystRecord.analystCount = marqueeBrokerageViews.totalAnalysts;
		}
	} else if (analystRecord?.analystCount) {
		(stock as any).analystCount = analystRecord.analystCount;
	}

	return {
		stock,
		financials,
		derivedMetrics: derivedRecord,
		technical: technical[0] || null,
		shareholding,
		analystConsensus: analystRecord,
		dcfValuation: dcfRecord,
		corporateActions,
		boardMeetings,
		announcements,
		derivatives,
		relativeValuation,
		stockRegime: masterSnapshot[0]?.stockRegime || "CONSOLIDATION_BASE",
		marqueeBrokerageViews,
	};
}

export async function getScreenerStats() {
	const [stockCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(listedStocks)
		.where(eq(listedStocks.isActive, true));
	const [financialCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(screenerFinancials);
	const [derivedCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(screenerDerivedMetrics);
	const [analystCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(screenerAnalystConsensus);
	const [dcfCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(screenerDcfValuations);
	const fwdPeCount = await readDb.execute(
		sql`SELECT count(*) as count FROM screener_financials WHERE forward_pe IS NOT NULL AND forward_pe::numeric > 0`
	);
	const [techCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(screenerTechnicalIndicatorsLatest);

	return {
		totalStocks: Number(stockCount?.count || 0),
		withFinancials: Number(financialCount?.count || 0),
		withDerivedMetrics: Number(derivedCount?.count || 0),
		withAnalystConsensus: Number(analystCount?.count || 0),
		withDcfValuations: Number(dcfCount?.count || 0),
		withForwardPe: Number((fwdPeCount.rows?.[0] as any)?.count || 0),
		withTechnicals: Number(techCount?.count || 0),
		engineStatus: "GCP Native Active",
	};
}

export async function getScreenerDistribution() {
	// Always emit all 5 market cap buckets — even when count = 0.
	// Uses the same LEFT JOIN pattern as rating/score distributions so the UI
	// never silently hides a segment just because no stocks are classified yet.
	const marketCapDist = await readDb.execute(sql`
    SELECT
      b.category,
      b.sort_order,
      COALESCE(d.count, 0) AS count
    FROM (
      VALUES
        ('mega',  1),
        ('large', 2),
        ('mid',   3),
        ('small', 4),
        ('micro', 5)
    ) AS b(category, sort_order)
    LEFT JOIN (
      SELECT
        CASE
          -- 1. Prefer explicit category column (normalised to 5 canonical values)
          WHEN LOWER(TRIM(market_cap_category)) IN ('mega','mega cap')   THEN 'mega'
          WHEN LOWER(TRIM(market_cap_category)) IN ('large','large cap') THEN 'large'
          WHEN LOWER(TRIM(market_cap_category)) IN ('mid','mid cap')     THEN 'mid'
          WHEN LOWER(TRIM(market_cap_category)) IN ('small','small cap') THEN 'small'
          WHEN LOWER(TRIM(market_cap_category)) IN ('micro','micro cap') THEN 'micro'
          -- 2. Derive from market_cap_value (absolute INR) — SEBI/AMFI thresholds:
          --    Mega  >= 5,00,000 Cr  (top blue-chips ≥ ₹5,000,000,000,000)
          --    Large >= 1,05,000 Cr  (top 100 SEBI large-cap ≥ ₹1,050,000,000,000)
          --    Mid   >= 34,500 Cr    (rank 101-250 SEBI mid-cap ≥ ₹345,000,000,000)
          --    Small >= 500 Cr       (rank 251+ down to ₹500 Cr ≥ ₹5,000,000,000)
          --    Micro < 500 Cr        (everything below ₹500 Cr)
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 5000000000000 THEN 'mega'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 1050000000000 THEN 'large'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 345000000000  THEN 'mid'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 5000000000    THEN 'small'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >  0             THEN 'micro'
        END AS category,
        COUNT(*) AS count
      FROM listed_stocks
      WHERE is_active = true
        AND (
          -- has a recognised category string
          LOWER(TRIM(market_cap_category)) IN ('mega','mega cap','large','large cap','mid','mid cap','small','small cap','micro','micro cap')
          -- OR has a positive numeric market cap value we can classify from
          OR (market_cap_value IS NOT NULL AND market_cap_value::numeric > 0)
        )
      GROUP BY 1
    ) d ON d.category = b.category
    ORDER BY b.sort_order
  `);


	const sectorDist = await readDb.execute(sql`
    SELECT sector, COUNT(*) as count 
    FROM listed_stocks
    WHERE is_active = true
      AND sector IS NOT NULL
      AND TRIM(sector) != ''
    GROUP BY sector
    ORDER BY count DESC
  `);

	// Always show all 5 star buckets (1-5) even when count = 0
	const ratingDist = await readDb.execute(sql`
    SELECT
      s.rating,
      COALESCE(r.count, 0) AS count
    FROM (SELECT generate_series(1,5) AS rating) s
    LEFT JOIN (
      SELECT fintek_rating AS rating, COUNT(*) AS count
      FROM screener_derived_metrics dm
      INNER JOIN screener_stocks ss ON ss.symbol = dm.symbol AND ss.is_active = true
      GROUP BY fintek_rating
    ) r ON r.rating = s.rating
    ORDER BY s.rating DESC
  `);

	// Always show all 5 score buckets — aligned with FintekRating thresholds:
	// 5-star = ≥75, 4-star = ≥60, 3-star = ≥40, 2-star = ≥20, 1-star = <20
	const scoreDistribution = await readDb.execute(sql`
    SELECT
      r.range,
      r.sort_order,
      COALESCE(d.count, 0) AS count
    FROM (
      VALUES
        ('0-20',   1),
        ('20-40',  2),
        ('40-60',  3),
        ('60-75',  4),
        ('75-100', 5)
    ) AS r(range, sort_order)
    LEFT JOIN (
      SELECT
        CASE
          WHEN composite_score::numeric >= 75 THEN '75-100'
          WHEN composite_score::numeric >= 60 THEN '60-75'
          WHEN composite_score::numeric >= 40 THEN '40-60'
          WHEN composite_score::numeric >= 20 THEN '20-40'
          ELSE '0-20'
        END AS range,
        COUNT(*) AS count
      FROM screener_derived_metrics dm
      INNER JOIN screener_stocks ss ON ss.symbol = dm.symbol AND ss.is_active = true
      GROUP BY range
    ) d ON d.range = r.range
    ORDER BY r.sort_order
  `);

	// ── Build sector list: mark REIT and InvIT as pinned ──
	// REIT/InvIT are now IN listed_stocks (synced from reits/invits tables),
	// so they appear naturally in the sectorDist query. We just mark them as
	// pinned so the UI renders them at the bottom with special styling.
	const PINNED_SECTORS = new Set(["REIT", "InvIT"]);
	const sectorRows: any[] = ((sectorDist as any).rows || sectorDist);
	const sectors = sectorRows.map((row: any) => ({
		...row,
		pinned: PINNED_SECTORS.has(row.sector) ? true : undefined,
	}));

	// Group granular sectors into 12 canonical Macro Sectors
	const macroMap = new Map<
		string,
		{
			macroSector: string;
			count: number;
			subSectors: Array<{ sector: string; count: number }>;
		}
	>();
	for (const macro of MACRO_SECTORS) {
		macroMap.set(macro, { macroSector: macro, count: 0, subSectors: [] });
	}

	for (const row of sectorRows) {
		if (PINNED_SECTORS.has(row.sector)) continue;
		const macro = mapGranularToMacroSector(row.sector);
		const entry = macroMap.get(macro) || {
			macroSector: macro,
			count: 0,
			subSectors: [],
		};
		const countNum = Number(row.count) || 0;
		entry.count += countNum;
		entry.subSectors.push({ sector: row.sector, count: countNum });
		macroMap.set(macro, entry);
	}

	const macroSectors = Array.from(macroMap.values())
		.sort((a, b) => b.count - a.count)
		.map((m) => ({
			...m,
			subSectors: m.subSectors.sort((a, b) => b.count - a.count),
		}));

	return {
		marketCap: (marketCapDist as any).rows || marketCapDist,
		sectors,
		macroSectors,
		ratings: (ratingDist as any).rows || ratingDist,
		scoreRanges: (scoreDistribution as any).rows || scoreDistribution,
	};
}
