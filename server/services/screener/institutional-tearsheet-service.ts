/**
 * @file institutional-tearsheet-service.ts
 * @description Institutional Equity Tear-Sheet Orchestrator for FintekPro Screener.
 *              Unifies Screener's fast DB/quant engines (Valuation Cones, Sector Benchmarks,
 *              Forensics, Institutional Holders, Insider Trades, Pivots, Derivatives)
 *              with Research Note's fundamental & valuation engines (Bear/Base/Bull Price
 *              Targets, Historical Statements, Investment Thesis, Key Risks, Management Note).
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic outputs: same DB state -> identical scores, targets, and classifications.
 * - Full explainability envelope: engine_version, calculation_timestamp, inputs_used,
 *   formula_applied, intermediate_steps.
 * - Non-blocking self-healing: partial failures degrade gracefully with structured warnings.
 * - Decision Support Only: embeds SEBI FASP-AI v1.0 confidence scores & mandatory disclosures.
 */

import { db } from "../../db";
import { logger } from "../../logger";
import { desc, eq, sql } from "drizzle-orm";
import {
	screenerInstitutionalHolders,
	screenerInsiderTrades,
	screenerStockNews,
	screenerTechnicalIndicators,
	screenerAnalystTargets,
	screenerAnalystGrades,
	screenerPriceHistory,
	mfSchemeStockHoldings,
	mutualFunds,
} from "@shared/schema";
import { getStockDetail } from "./screener-query-engine";
import {
	valuationConeService,
	type ValuationConeResult,
	type CompanySectorRelativeValuation,
} from "./valuation-cone-service";
import { computePivotLevels, type PivotLevels } from "./technical-calculator";
import { computePiotroski, computeAltmanZ } from "./returns-calculator";
import { FinancialMetricsCalculator } from "../financial-metrics-calculator";
import {
	analyzeInstitutionalFlow,
	type BlockDealRecord,
	type InstitutionalFlowResult,
} from "../research/institutional-flow-engine";
import { computePriceTarget, computePEG, type PriceTarget } from "../../modules/research/pricingEngine";
import { computeRating, type RatingResult } from "../../modules/research/recommendationEngine";
import {
	priceLevels,
	weekRange52Position,
	momentumSignal,
	type PriceLevels,
} from "../../modules/research/technicalEngine";
import { valuationSummary } from "../../modules/research/valuationEngine";
import {
	generateThesis,
	generateRisks,
	generateManagementNote,
} from "../../modules/research/thesisEngine";
import type { FinancialData, HistoricalTable } from "../../modules/research/dataService";
import {
	generateCommentary,
	type CommentaryData,
} from "../../modules/research/aiCommentaryService";
import { faspAiGuardrailService } from "../fasp-ai-guardrail-service";
import { telemetryBus } from "../engine-telemetry-bus";
import {
	computeUnifiedEquitySignal,
	type UnifiedEquitySignal,
} from "./unified-equity-signal";

export const INSTITUTIONAL_TEARSHEET_ENGINE_VERSION = "1.0.0";

export interface InstitutionalHolderItem {
	id: string;
	holder: string | null;
	amcName?: string | null;
	shares: string | null;
	dateReported: string | null;
	change: string | null;
	weightPercent: string | null;
	source: "institutional_holders" | "amfi_mutual_funds";
}

export interface InsiderTradeItem {
	id: string;
	filingDate: string | null;
	transactionDate: string | null;
	reportingName: string | null;
	transactionType: string | null;
	securitiesOwned: string | null;
	securitiesTransacted: string | null;
	price: string | null;
	formType: string | null;
	link: string | null;
}

export interface AnalystTargetItem {
	id: string;
	publishedDate: string | null;
	analystName: string | null;
	analystCompany: string | null;
	priceTarget: string | null;
	adjPriceTarget: string | null;
	priceWhenPosted: string | null;
	newsTitle: string | null;
	newsUrl: string | null;
}

export interface AnalystGradeItem {
	id: string;
	publishedDate: string | null;
	gradingCompany: string | null;
	previousGrade: string | null;
	newGrade: string | null;
	action: string | null;
	priceWhenPosted: string | null;
}

export interface StockNewsItem {
	id: string;
	publishedDate: string | null;
	title: string | null;
	site: string | null;
	text: string | null;
	url: string | null;
}

export interface ForensicQualityMetrics {
	piotroskiScore: number | null;
	piotroskiDetails: Record<string, unknown> | null;
	altmanZScore: number | null;
	beneishMScore: number | null;
	sloanAccrualRatio: number | null;
	cashFlowConversionRatio: number | null;
	cfoToEbitda: number | null;
	evaSpread: number | null;
	amihudIlliquidity: number | null;
	deliveryPercent: number | null;
	deliveryVolumeRatio: number | null;
	magicFormulaRank: number | null;
	promoterPledgeEncumbrance: number | null;
	revenueCagr3Y: number | null;
	epsCagr3Y: number | null;
}

export interface InstitutionalTearSheetResult {
	engine_version: string;
	calculation_timestamp: string;
	symbol: string;
	companyName: string;
	exchange: string;
	sector: string | null;
	industry: string | null;
	currentPrice: number | null;
	priceTarget: PriceTarget | null;
	peg: number | null;
	rating: RatingResult;
	levels: PriceLevels | null;
	weekRange52Position: string;
	valuationSummary: string;
	thesis: string[];
	risks: string[];
	managementNote: string;
	valuationCone: ValuationConeResult | null;
	sectorRelativeValuation: CompanySectorRelativeValuation | null;
	pivots: {
		basedOn: {
			date: string | null;
			open: number | null;
			high: number | null;
			low: number | null;
			close: number | null;
		};
		levels: PivotLevels;
	} | null;
	institutionalHolders: InstitutionalHolderItem[];
	institutionalHoldersSource: "institutional_holders" | "amfi_mutual_funds" | "none";
	insiderTrades: InsiderTradeItem[];
	institutionalFlow: InstitutionalFlowResult;
	analystTargets: AnalystTargetItem[];
	analystGrades: AnalystGradeItem[];
	news: StockNewsItem[];
	forensics: ForensicQualityMetrics;
	historicalStatements: {
		companyDescription: string | null;
		plHistory: HistoricalTable | null;
		bsHistory: HistoricalTable | null;
		cfHistory: HistoricalTable | null;
		ratiosHistory: HistoricalTable | null;
		quarterlyHistory: HistoricalTable | null;
	};
	advisoryGovernance: {
		isDecisionSupportOnly: true;
		confidence_score: number;
		lowConfidenceDowngrade: boolean;
		factors_considered: string[];
		model_version: string;
		disclaimer: string;
	};
	unifiedSignal: UnifiedEquitySignal;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
	warnings: string[];
}

const tearSheetFinCalc = new FinancialMetricsCalculator();

/**
 * Safely parses numeric input from DB decimal strings or numbers.
 * Returns null if input is missing or non-finite.
 *
 * @param val - Raw DB value
 * @returns Parsed finite number or null
 */
function toNum(val: unknown): number | null {
	if (val === null || val === undefined || val === "") return null;
	const n = typeof val === "number" ? val : Number.parseFloat(String(val));
	return Number.isFinite(n) ? n : null;
}

/**
 * Normalizes ratio fields that may be stored either as decimal fractions (0.18)
 * or percentage values (18.0) into canonical decimal fractions for research engines.
 *
 * @param val - Raw percentage or decimal value
 * @returns Decimal ratio (e.g. 0.18 for 18%) or null
 */
function toDecimalRatio(val: unknown): number | null {
	const n = toNum(val);
	if (n === null) return null;
	return Math.abs(n) > 1.5 ? n / 100 : n;
}

/**
 * Safely parses JSONB historical statement tables from screener_financials.
 *
 * @param raw - JSONB value from database
 * @returns Validated HistoricalTable or null
 */
function toHistoricalTable(raw: unknown): HistoricalTable | null {
	if (!raw || typeof raw !== "object") return null;
	const candidate = raw as { headers?: unknown; rows?: unknown };
	if (!Array.isArray(candidate.headers) || !Array.isArray(candidate.rows)) {
		return null;
	}
	return candidate as HistoricalTable;
}

/**
 * Builds an institutional-grade equity tear-sheet by unifying Screener DB records,
 * Valuation Cones, Sector Benchmarks, Institutional Flow, Forensics, Technical Pivots,
 * and Research Note valuation/thesis engines.
 *
 * @param rawSymbol - NSE/BSE stock symbol (case-insensitive)
 * @param userId - Optional user/advisor ID for FASP-AI audit telemetry
 * @returns Complete InstitutionalTearSheetResult or null if symbol is unknown
 */
export async function getInstitutionalTearSheet(
	rawSymbol: string,
	userId?: string,
): Promise<InstitutionalTearSheetResult | null> {
	const t0 = Date.now();
	const symbol = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
	const warnings: string[] = [];

	const stockDetail = await getStockDetail(symbol);
	if (!stockDetail) {
		return null;
	}

	const stock = stockDetail.stock as Record<string, unknown>;
	const latestFin = (stockDetail.financials?.[0] ?? null) as Record<string, unknown> | null;
	const derived = (stockDetail.derivedMetrics ?? null) as Record<string, unknown> | null;
	const shareholdingLatest = (stockDetail.shareholding?.[0] ?? null) as Record<string, unknown> | null;
	const analystConsensus = (stockDetail.analystConsensus ?? null) as Record<string, unknown> | null;

	const [
		coneRes,
		sectorRelRes,
		holdersRes,
		mfHoldersRes,
		insiderRes,
		newsRes,
		pivotRes,
		targetsRes,
		gradesRes,
	] = await Promise.allSettled([
		valuationConeService.getValuationCone(symbol, true),
		valuationConeService.getCompanySectorRelativeValuation(symbol),
		db
			.select()
			.from(screenerInstitutionalHolders)
			.where(eq(screenerInstitutionalHolders.symbol, symbol))
			.orderBy(desc(screenerInstitutionalHolders.dateReported))
			.limit(20),
		db
			.select({
				id: mfSchemeStockHoldings.id,
				holder: mutualFunds.schemeName,
				amcName: mutualFunds.fundHouse,
				weightPercent: mfSchemeStockHoldings.holdingPercentage,
				dateReported: mfSchemeStockHoldings.holdingDate,
			})
			.from(mfSchemeStockHoldings)
			.innerJoin(mutualFunds, eq(mfSchemeStockHoldings.mfIsin, mutualFunds.isin))
			.where(sql`UPPER(${mfSchemeStockHoldings.stockSymbol}) = ${symbol}`)
			.orderBy(desc(sql`CAST(${mfSchemeStockHoldings.holdingPercentage} AS DECIMAL)`))
			.limit(25),
		db
			.select()
			.from(screenerInsiderTrades)
			.where(eq(screenerInsiderTrades.symbol, symbol))
			.orderBy(desc(screenerInsiderTrades.transactionDate))
			.limit(20),
		db
			.select()
			.from(screenerStockNews)
			.where(eq(screenerStockNews.symbol, symbol))
			.orderBy(desc(screenerStockNews.publishedDate))
			.limit(10),
		db
			.select()
			.from(screenerTechnicalIndicators)
			.where(eq(screenerTechnicalIndicators.symbol, symbol))
			.orderBy(desc(screenerTechnicalIndicators.date))
			.limit(1),
		db
			.select()
			.from(screenerAnalystTargets)
			.where(eq(screenerAnalystTargets.symbol, symbol))
			.orderBy(desc(screenerAnalystTargets.publishedDate))
			.limit(10),
		db
			.select()
			.from(screenerAnalystGrades)
			.where(eq(screenerAnalystGrades.symbol, symbol))
			.orderBy(desc(screenerAnalystGrades.publishedDate))
			.limit(10),
	]);

	const priceHistRows: Array<{ date: unknown; close: unknown; volume: unknown }> =
		toNum(derived?.amihudIlliquidity) == null
			? await db
				.select({
					date: screenerPriceHistory.date,
					close: screenerPriceHistory.close,
					volume: screenerPriceHistory.volume,
				})
				.from(screenerPriceHistory)
				.where(eq(screenerPriceHistory.symbol, symbol))
				.orderBy(desc(screenerPriceHistory.date))
				.limit(60)
				.catch(() => [])
			: [];

	const valuationCone =
		coneRes.status === "fulfilled" ? coneRes.value : null;
	if (coneRes.status === "rejected") {
		warnings.push("Valuation cone history temporarily unavailable.");
	}

	const sectorRelativeValuation =
		sectorRelRes.status === "fulfilled" ? sectorRelRes.value : null;

	// Resolve Institutional Holders (direct institutional_holders or AMFI mutual fund holdings)
	let institutionalHolders: InstitutionalHolderItem[] = [];
	let institutionalHoldersSource: "institutional_holders" | "amfi_mutual_funds" | "none" = "none";

	const rawInstHolders = holdersRes.status === "fulfilled" ? holdersRes.value : [];
	if (rawInstHolders.length > 0) {
		institutionalHoldersSource = "institutional_holders";
		institutionalHolders = rawInstHolders.map((r) => ({
			id: r.id,
			holder: r.holder,
			shares: r.shares,
			dateReported: r.dateReported,
			change: r.change,
			weightPercent: r.weightPercent,
			source: "institutional_holders",
		}));
	} else if (mfHoldersRes.status === "fulfilled" && mfHoldersRes.value.length > 0) {
		institutionalHoldersSource = "amfi_mutual_funds";
		institutionalHolders = mfHoldersRes.value.map((r) => ({
			id: r.id,
			holder: r.holder,
			amcName: r.amcName,
			shares: null,
			dateReported: r.dateReported ? String(r.dateReported) : null,
			change: null,
			weightPercent: r.weightPercent,
			source: "amfi_mutual_funds",
		}));
	}

	const insiderTrades: InsiderTradeItem[] =
		insiderRes.status === "fulfilled"
			? insiderRes.value.map((r) => ({
					id: r.id,
					filingDate: r.filingDate,
					transactionDate: r.transactionDate,
					reportingName: r.reportingName,
					transactionType: r.transactionType,
					securitiesOwned: r.securitiesOwned,
					securitiesTransacted: r.securitiesTransacted,
					price: r.price,
					formType: r.formType,
					link: r.link,
				}))
			: [];

	const news: StockNewsItem[] =
		newsRes.status === "fulfilled"
			? newsRes.value.map((r) => ({
					id: r.id,
					publishedDate: r.publishedDate,
					title: r.title,
					site: r.site,
					text: r.text,
					url: r.url,
				}))
			: [];

	const analystTargets: AnalystTargetItem[] =
		targetsRes.status === "fulfilled"
			? targetsRes.value.map((r) => ({
					id: r.id,
					publishedDate: r.publishedDate,
					analystName: r.analystName,
					analystCompany: r.analystCompany,
					priceTarget: r.priceTarget,
					adjPriceTarget: r.adjPriceTarget,
					priceWhenPosted: r.priceWhenPosted,
					newsTitle: r.newsTitle,
					newsUrl: r.newsUrl,
				}))
			: [];

	const analystGrades: AnalystGradeItem[] =
		gradesRes.status === "fulfilled"
			? gradesRes.value.map((r) => ({
					id: r.id,
					publishedDate: r.publishedDate,
					gradingCompany: r.gradingCompany,
					previousGrade: r.previousGrade,
					newGrade: r.newGrade,
					action: r.action,
					priceWhenPosted: r.priceWhenPosted,
				}))
			: [];

	// Compute Daily Pivots if latest OHLCV exists
	let pivots: InstitutionalTearSheetResult["pivots"] = null;
	const latestOhlcv = pivotRes.status === "fulfilled" ? pivotRes.value[0] : null;
	if (latestOhlcv?.high && latestOhlcv?.low && latestOhlcv?.close) {
		const high = Number(latestOhlcv.high);
		const low = Number(latestOhlcv.low);
		const close = Number(latestOhlcv.close);
		const open = latestOhlcv.open ? Number(latestOhlcv.open) : undefined;
		if (high > 0 && low > 0 && close > 0) {
			pivots = {
				basedOn: {
					date: latestOhlcv.date,
					open: open ?? null,
					high,
					low,
					close,
				},
				levels: computePivotLevels(high, low, close, open),
			};
		}
	}

	// Build normalized FinancialData for Research Note engines
	const currentPrice = toNum(stock.currentPrice);
	const marqueeTargetMean = toNum(
		(stockDetail.marqueeBrokerageViews as Record<string, unknown> | null)?.targetMean,
	);
	const consensusAvgTarget = toNum(analystConsensus?.avgTarget) ?? toNum(stock.targetPrice) ?? marqueeTargetMean;

	const resolvedPe = toNum(latestFin?.peRatio ?? stock.peRatio);
	const resolvedRoe = toDecimalRatio(latestFin?.roe ?? stock.roe);
	const resolvedBookValue = toNum(latestFin?.bookValue ?? stock.bookValue);
	const resolvedEps =
		toNum(latestFin?.eps ?? stock.eps) ??
		(currentPrice && currentPrice > 0 && resolvedPe && resolvedPe > 0
			? Math.round((currentPrice / resolvedPe) * 100) / 100
			: resolvedBookValue && resolvedBookValue > 0 && resolvedRoe != null && resolvedRoe !== 0
				? Math.round((resolvedBookValue * resolvedRoe) * 100) / 100
				: null);

	const finData: FinancialData = {
		price: currentPrice,
		previousClose: toNum(stock.previousClose),
		marketCap: toNum(stock.marketCapValue),
		pe: resolvedPe,
		eps: resolvedEps,
		roe: resolvedRoe,
		roce: toDecimalRatio(latestFin?.roce ?? stock.roce),
		pbRatio: toNum(latestFin?.pbRatio ?? stock.pbRatio),
		debtToEquity: toNum(latestFin?.debtToEquity),
		revenueGrowth: toDecimalRatio(latestFin?.revenueGrowth ?? derived?.revenueGrowth3Y),
		earningsGrowth: toDecimalRatio(latestFin?.earningsGrowth ?? derived?.earningsGrowth3Y),
		fiftyTwoWeekHigh: toNum(stock.weekHigh52 ?? derived?.weekHigh52),
		fiftyTwoWeekLow: toNum(stock.weekLow52 ?? derived?.weekLow52),
		dividendYield: toDecimalRatio(latestFin?.dividendYield ?? stock.dividendYield),
		beta: toNum(derived?.beta ?? stock.beta),
		targetMeanPrice: consensusAvgTarget,
		currency: String(stock.currency || "INR"),
		bookValue: resolvedBookValue,
		faceValue: toNum(stock.faceValue ?? derived?.faceValue),
		vwap: toNum(stock.lastVwap),
		operatingCashFlow: toNum(latestFin?.operatingCashFlow),
		freeCashFlow: toNum(latestFin?.freeCashFlow),
		revenue: toNum(latestFin?.revenue),
		netIncome: toNum(latestFin?.netIncome),
		operatingMargin: toDecimalRatio(latestFin?.operatingMargin),
		returns1M: toDecimalRatio(derived?.return1M ?? stock.returns1M),
		returns3M: toDecimalRatio(derived?.return3M ?? stock.returns3M),
		returns6M: toDecimalRatio(derived?.return6M ?? stock.returns6M),
		returns1Y: toDecimalRatio(derived?.return1Y ?? stock.returns1Y),
	};

	const priceTargetRaw = computePriceTarget(finData);
	const priceTarget = priceTargetRaw.blended ? priceTargetRaw : null;
	const peg = computePEG(finData.pe, finData.earningsGrowth);
	const levels = currentPrice ? priceLevels(currentPrice) : null;
	const weekRangePos = weekRange52Position(
		finData.price,
		finData.fiftyTwoWeekLow,
		finData.fiftyTwoWeekHigh,
	);
	const valSummary = valuationSummary(
		finData.pe,
		finData.roe,
		finData.debtToEquity,
		finData.revenueGrowth,
		finData.pbRatio,
	);

	const momentumScore =
		toNum(derived?.momentumScore) ??
		momentumSignal(finData.price, finData.fiftyTwoWeekHigh, finData.fiftyTwoWeekLow);

	const upsidePotential =
		priceTarget?.upside ??
		(currentPrice && consensusAvgTarget
			? ((consensusAvgTarget - currentPrice) / currentPrice) * 100
			: null);

	const rawRating = computeRating({
		pe: finData.pe,
		roe: finData.roe,
		debtToEquity: finData.debtToEquity,
		revenueGrowth: finData.revenueGrowth,
		earningsGrowth: finData.earningsGrowth,
		momentumScore,
		upsidePotential,
	});

	const thesis = generateThesis(finData, rawRating.rating, priceTarget);
	const risks = generateRisks(finData);
	const marqueeQuotingSummary = (stockDetail.marqueeBrokerageViews as Record<string, unknown> | null)
		?.quotingSummary;
	if (typeof marqueeQuotingSummary === "string" && marqueeQuotingSummary.trim()) {
		thesis.push(`Institutional Consensus: ${marqueeQuotingSummary}`);
	}

	const promoterChange = toNum(shareholdingLatest?.promoterHoldingChange);
	const pledgedPct =
		toNum(shareholdingLatest?.pledgedShares) ??
		toNum(derived?.promoterPledgeEncumbrance);

	const managementNote = generateManagementNote(
		String(stock.companyName || symbol),
		promoterChange,
		pledgedPct,
	);

	// Map recent insider trades into BlockDealRecord format for deterministic Institutional Flow Engine
	const blockDeals30d: BlockDealRecord[] = insiderTrades
		.filter((t) => toNum(t.securitiesTransacted) && toNum(t.price))
		.slice(0, 15)
		.map((t) => {
			const qty = Math.abs(toNum(t.securitiesTransacted) || 0);
			const px = toNum(t.price) || currentPrice || 0;
			const valueCr = (qty * px) / 1e7;
			const txLower = (t.transactionType || "").toLowerCase();
			const dealType: "BUY" | "SELL" =
				txLower.includes("sale") || txLower.includes("sell") || txLower.includes("dispose")
					? "SELL"
					: "BUY";
			return {
				date: t.transactionDate || t.filingDate || new Date().toISOString().slice(0, 10),
				clientName: t.reportingName || "Institutional / Insider Entity",
				dealType,
				quantity: qty,
				tradePrice: px,
				valueInrCrores: +valueCr.toFixed(2),
				isFiiOrDii: (t.reportingName || "").toLowerCase().includes("fund") ||
					(t.reportingName || "").toLowerCase().includes("capital"),
			};
		});

	const institutionalFlow = analyzeInstitutionalFlow({
		symbol,
		blockDeals30d,
		promoterPledgePct: pledgedPct ?? undefined,
		promoterHoldingChangeMoM: promoterChange ?? undefined,
		mutualFundHoldingChangeMoM: toNum(shareholdingLatest?.diiHoldingChange) ?? undefined,
		fiiHoldingChangeQoQ: toNum(shareholdingLatest?.fiiHoldingChange) ?? undefined,
	});

	// Forensic & Micro-Factor Pack (with deterministic on-the-fly fallback from cached financials)
	const prevFin = (stockDetail.financials?.[1] ?? null) as Record<string, unknown> | null;
	const fRoa = toNum(latestFin?.roa);
	const fRoaDecimal = toDecimalRatio(latestFin?.roa);
	const fOcf = toNum(latestFin?.operatingCashFlow);
	const fFcf = toNum(latestFin?.freeCashFlow);
	const fNetIncome = toNum(latestFin?.netIncome);
	const fRawTotalAssets = toNum(latestFin?.totalAssets);
	const fRawTotalEquity = toNum(latestFin?.totalEquity);
	const fRawTotalDebt = toNum(latestFin?.totalDebt);
	const fDebtToEquity = toNum(latestFin?.debtToEquity);
	const fPb = toNum(latestFin?.pbRatio ?? stock.pbRatio);
	const fCurrentRatio = toNum(latestFin?.currentRatio);
	const fGrossMargin = toNum(latestFin?.grossMargin);
	const fOpMargin = toDecimalRatio(latestFin?.operatingMargin);
	const fRevenue = toNum(latestFin?.revenue);
	const fRoce = toDecimalRatio(latestFin?.roce) ?? toDecimalRatio(stock.roce);
	const fMarketCap = toNum(stock.marketCapValue);
	const fEbit = fOpMargin != null && fRevenue != null ? fOpMargin * fRevenue : null;

	// Accounting-identity derivation when screener_financials.total_assets is NULL:
	//   1) Net Income / ROA   (ROA = NI / Total Assets)
	//   2) Equity + Debt      (Equity = totalEquity or NI / ROE; Debt = totalDebt or Equity * D/E)
	const fDerivedEquity =
		fRawTotalEquity ??
		(fNetIncome != null && fNetIncome > 0 && resolvedRoe != null && resolvedRoe > 0
			? fNetIncome / resolvedRoe
			: null);
	const fTotalDebt =
		fRawTotalDebt ??
		(fDerivedEquity != null && fDebtToEquity != null && fDebtToEquity >= 0
			? fDerivedEquity * fDebtToEquity
			: null);
	const fTotalAssets =
		fRawTotalAssets ??
		(fNetIncome != null && fNetIncome > 0 && fRoaDecimal != null && fRoaDecimal > 0
			? fNetIncome / fRoaDecimal
			: fDerivedEquity != null && fDerivedEquity > 0
				? fDerivedEquity + Math.max(0, fTotalDebt ?? 0)
				: null);

	const fallbackPiotroski =
		toNum(derived?.piotroskiScore) == null &&
		(fRoa != null || fOcf != null || fNetIncome != null || fTotalAssets != null || fGrossMargin != null || fCurrentRatio != null)
			? computePiotroski(
				{
					roa: fRoa,
					operatingCashFlow: fOcf,
					netIncome: fNetIncome,
					totalDebt: fTotalDebt,
					totalAssets: fTotalAssets,
					currentRatio: fCurrentRatio,
					grossMargin: fGrossMargin,
					revenue: fRevenue,
				},
				{
					roa: toNum(prevFin?.roa),
					totalDebt: toNum(prevFin?.totalDebt),
					totalAssets: toNum(prevFin?.totalAssets),
					currentRatio: toNum(prevFin?.currentRatio),
					grossMargin: toNum(prevFin?.grossMargin),
					revenue: toNum(prevFin?.revenue),
				},
			)
			: null;

	// Unit-safe MarketCap / TotalDebt for Altman Z X4 (P/B / D/E is scale-invariant)
	const fMcapToDebt =
		fPb != null && fPb > 0 && fDebtToEquity != null && fDebtToEquity > 0
			? fPb / fDebtToEquity
			: fMarketCap != null && fMarketCap > 0 && fTotalDebt != null && fTotalDebt > 0
				? (fTotalAssets != null && fTotalAssets < 1e6 ? (fMarketCap / 1e7) / fTotalDebt : fMarketCap / fTotalDebt)
				: null;

	const fallbackAltmanZ =
		toNum(derived?.altmanZScore) == null &&
		fTotalAssets != null &&
		fTotalAssets > 0 &&
		(fRevenue != null || fEbit != null)
			? computeAltmanZ({
				workingCapital: null,
				totalAssets: fTotalAssets,
				retainedEarnings: null,
				ebit: fEbit,
				marketCap: fMcapToDebt != null && fTotalDebt != null && fTotalDebt > 0 ? fMcapToDebt * fTotalDebt : fMarketCap,
				totalLiabilities: fTotalDebt,
				revenue: fRevenue,
			})?.score ?? null
			: null;

	const fallbackBeneishM =
		toNum(derived?.beneishMScore) == null &&
		fTotalAssets != null &&
		fTotalAssets > 0 &&
		fRevenue != null &&
		fRevenue > 0
			? tearSheetFinCalc.calculateBeneishMScore(
				{
					revenue: fRevenue,
					netIncome: fNetIncome ?? undefined,
					operatingCashFlow: fOcf ?? undefined,
					totalAssets: fTotalAssets,
					totalDebt: fTotalDebt ?? undefined,
					currentAssets: fCurrentRatio != null ? fTotalAssets * 0.4 : undefined,
					grossProfit: fGrossMargin != null ? (toDecimalRatio(fGrossMargin) ?? fGrossMargin) * fRevenue : undefined,
				},
				prevFin && toNum(prevFin.revenue) != null && toNum(prevFin.totalAssets) != null
					? {
						revenue: toNum(prevFin.revenue)!,
						netIncome: toNum(prevFin.netIncome) ?? undefined,
						operatingCashFlow: toNum(prevFin.operatingCashFlow) ?? undefined,
						totalAssets: toNum(prevFin.totalAssets)!,
						totalDebt: toNum(prevFin.totalDebt) ?? undefined,
						currentAssets: toNum(prevFin.currentRatio) != null ? toNum(prevFin.totalAssets)! * 0.4 : undefined,
						grossProfit: toNum(prevFin.grossMargin) != null
							? (toDecimalRatio(prevFin.grossMargin) ?? toNum(prevFin.grossMargin)!) * toNum(prevFin.revenue)!
							: undefined,
					}
					: undefined,
			)
			: null;

	const fallbackSloan =
		toNum(derived?.sloanAccrualRatio) == null &&
		fNetIncome != null &&
		fOcf != null &&
		fTotalAssets != null &&
		fTotalAssets > 0
			? tearSheetFinCalc.calculateAccrualRatio(fNetIncome, fOcf, fTotalAssets)
			: null;

	const fallbackCashConv =
		toNum(derived?.cashFlowConversionRatio) == null &&
		fNetIncome != null &&
		fNetIncome > 0 &&
		(fOcf != null || fFcf != null)
			? tearSheetFinCalc.calculateCashFlowConversion((fOcf ?? fFcf)!, fNetIncome)
			: null;

	const fallbackCfoEbitda =
		toNum(derived?.cfoToEbitda) == null &&
		fOcf != null &&
		fEbit != null &&
		fEbit > 0
			? tearSheetFinCalc.calculateCfoToEbitda(fOcf, fEbit)
			: null;

	const fallbackEvaSpread =
		toNum(derived?.evaSpread) == null && fRoce != null
			? Number((fRoce - 0.115).toFixed(4))
			: null;

	const fallbackAmihud = (() => {
		if (toNum(derived?.amihudIlliquidity) != null) return null;
		if (priceHistRows.length < 6) return null;
		const chron = [...priceHistRows].reverse();
		const dReturns: number[] = [];
		const dTurnovers: number[] = [];
		for (let i = 1; i < chron.length; i++) {
			const prevC = toNum(chron[i - 1].close);
			const currC = toNum(chron[i].close);
			const vol = toNum(chron[i].volume) ?? 0;
			if (prevC != null && prevC > 0 && currC != null) {
				dReturns.push((currC - prevC) / prevC);
				dTurnovers.push((currC * vol) / 100000); // ₹ Lakhs
			}
		}
		return tearSheetFinCalc.calculateAmihudIlliquidity(dReturns, dTurnovers);
	})();

	const forensics: ForensicQualityMetrics = {
		piotroskiScore: toNum(derived?.piotroskiScore) ?? fallbackPiotroski?.score ?? null,
		piotroskiDetails:
			(derived?.piotroskiDetails as Record<string, unknown> | null) ??
			(fallbackPiotroski?.details as unknown as Record<string, unknown> | null) ??
			null,
		altmanZScore: toNum(derived?.altmanZScore) ?? fallbackAltmanZ,
		beneishMScore: toNum(derived?.beneishMScore) ?? fallbackBeneishM,
		sloanAccrualRatio: toNum(derived?.sloanAccrualRatio) ?? fallbackSloan,
		cashFlowConversionRatio: toNum(derived?.cashFlowConversionRatio) ?? fallbackCashConv,
		cfoToEbitda: toNum(derived?.cfoToEbitda) ?? fallbackCfoEbitda,
		evaSpread: toNum(derived?.evaSpread) ?? fallbackEvaSpread,
		amihudIlliquidity: toNum(derived?.amihudIlliquidity) ?? fallbackAmihud,
		deliveryPercent: toNum(derived?.deliveryPercent),
		deliveryVolumeRatio: toNum(derived?.deliveryVolumeRatio),
		magicFormulaRank: toNum(derived?.magicFormulaRank),
		promoterPledgeEncumbrance: toNum(derived?.promoterPledgeEncumbrance),
		revenueCagr3Y: toNum(derived?.revenueCagr3Y),
		epsCagr3Y: toNum(derived?.epsCagr3Y),
	};

	// Data coverage confidence score (0-99) based on available analytical dimensions
	let dataCoveragePoints = 40;
	if (finData.price) dataCoveragePoints += 10;
	if (finData.pe && finData.roe) dataCoveragePoints += 15;
	if (valuationCone?.pe3Y || valuationCone?.pb3Y) dataCoveragePoints += 12;
	if (latestFin?.plHistory) dataCoveragePoints += 10;
	if (institutionalHolders.length > 0 || shareholdingLatest) dataCoveragePoints += 8;
	const confidenceScore = Math.min(99, dataCoveragePoints);
	const lowConfidenceDowngrade = confidenceScore < 60;

	const factorsConsidered = [
		"Fundamentals (ROE, ROCE, D/E, Growth)",
		"Valuation (P/E, P/B, DCF, Historical Valuation Cones)",
		"Momentum & Technical Regime",
		"Institutional Ownership & Smart-Money Flow",
		"Forensic Quality (Piotroski, Altman Z, Beneish M, Cash Conversion)",
	];

	const guardrailAudit = faspAiGuardrailService.auditOutbound(rawRating.rationale, {
		userId: userId || "screener-desk",
		riskProfile: "moderate",
		investmentHorizon: "medium_to_long",
		factorsConsidered,
		formulaApplied:
			"Composite Tear-Sheet = 40% Fundamentals + 30% Valuation + 30% Momentum; Price Target = Weighted(PE Target, PB Target, Street Consensus)",
		intermediateSteps: [
			`Fundamentals Score: ${rawRating.breakdown.fundamentals}/100`,
			`Valuation Score: ${rawRating.breakdown.valuation}/100`,
			`Momentum Score: ${rawRating.breakdown.momentum}/100`,
			`Institutional Flow Score: ${institutionalFlow.institutionalSentimentScore}/100 (${institutionalFlow.classification})`,
			priceTarget
				? `Target Method: ${priceTarget.method} -> Base ₹${priceTarget.blended} (Bear ₹${priceTarget.bear} / Bull ₹${priceTarget.bull})`
				: "Price Target: Insufficient valuation inputs",
		],
		confidenceScore,
		modelVersion: `tearsheet-${INSTITUTIONAL_TEARSHEET_ENGINE_VERSION}`,
		inputContext: `Screener Institutional Tear-Sheet for ${symbol}`,
	});

	const dcfRecord = (stockDetail.dcfValuation ?? null) as Record<string, unknown> | null;
	const unifiedSignal = computeUnifiedEquitySignal({
		symbol,
		compositeScore: toNum(derived?.compositeScore),
		fundamentalsScore: rawRating.breakdown.fundamentals,
		valuationScore: rawRating.breakdown.valuation,
		momentumScore: rawRating.breakdown.momentum,
		dcfUpsidePercent: toNum(dcfRecord?.upsidePercent),
		analystUpsidePct:
			toNum(analystConsensus?.upsidePct) ??
			(currentPrice && consensusAvgTarget
				? ((consensusAvgTarget - currentPrice) / currentPrice) * 100
				: null),
		peRatio: finData.pe,
		roe: finData.roe,
		piotroskiScore: toNum(derived?.piotroskiScore),
	});

	const rating: RatingResult = {
		...rawRating,
		score: unifiedSignal.unifiedScore,
		rating:
			lowConfidenceDowngrade &&
			(unifiedSignal.unifiedRating === "BUY" || unifiedSignal.unifiedRating === "STRONG BUY")
				? "HOLD"
				: unifiedSignal.unifiedRating,
		rationale: guardrailAudit.scrubbedText.split("\n\n---")[0].trim(),
	};

	const calculationTimestamp = new Date().toISOString();
	const latencyMs = Date.now() - t0;

	logger.info("INSTITUTIONAL_TEARSHEET_GENERATED", {
		event: "INSTITUTIONAL_TEARSHEET_GENERATED",
		user_id: userId || "anonymous",
		symbol,
		latency_ms: latencyMs,
		status: warnings.length > 0 ? "partial" : "success",
	});

	telemetryBus.report({
		engineId: "institutional-tearsheet",
		engineName: "Screener Institutional Tear-Sheet Engine",
		category: "Alpha Generation",
		reportedAt: calculationTimestamp,
		latencyMs,
		qualityScore: confidenceScore,
		itemsProcessed: 1,
		errorCount: warnings.length,
		meta: { symbol, rating: rating.rating, confidenceScore },
	});

	return {
		engine_version: INSTITUTIONAL_TEARSHEET_ENGINE_VERSION,
		calculation_timestamp: calculationTimestamp,
		symbol,
		companyName: String(stock.companyName || symbol),
		exchange: String(stock.exchange || "NSE"),
		sector: stock.sector ? String(stock.sector) : null,
		industry: stock.industry ? String(stock.industry) : null,
		currentPrice,
		priceTarget,
		peg,
		rating,
		levels,
		weekRange52Position: weekRangePos,
		valuationSummary: valSummary,
		thesis,
		risks,
		managementNote,
		valuationCone,
		sectorRelativeValuation,
		pivots,
		institutionalHolders,
		institutionalHoldersSource,
		insiderTrades,
		institutionalFlow,
		analystTargets,
		analystGrades,
		news,
		forensics,
		historicalStatements: {
			companyDescription: latestFin?.companyDescription
				? String(latestFin.companyDescription)
				: null,
			plHistory: toHistoricalTable(latestFin?.plHistory),
			bsHistory: toHistoricalTable(latestFin?.bsHistory),
			cfHistory: toHistoricalTable(latestFin?.cfHistory),
			ratiosHistory: toHistoricalTable(latestFin?.ratiosHistory),
			quarterlyHistory: toHistoricalTable(latestFin?.quarterlyHistory),
		},
		advisoryGovernance: {
			isDecisionSupportOnly: true,
			confidence_score: confidenceScore,
			lowConfidenceDowngrade,
			factors_considered: factorsConsidered,
			model_version: `tearsheet-${INSTITUTIONAL_TEARSHEET_ENGINE_VERSION}`,
			disclaimer:
				"SEBI FASP-AI v1.0 Decision Support Notice: Quantitative scores, valuation ranges, and research highlights are strictly analytical decision-support tools and do not constitute personalized investment advice or guaranteed returns. Consult a SEBI-registered investment advisor (RIA) before acting.",
		},
		unifiedSignal,
		inputs_used: {
			symbol,
			currentPrice,
			pe: finData.pe,
			pbRatio: finData.pbRatio,
			roe: finData.roe,
			roce: finData.roce,
			debtToEquity: finData.debtToEquity,
			consensusAvgTarget,
			insiderTradesCount: insiderTrades.length,
			holdersCount: institutionalHolders.length,
		},
		formula_applied:
			"Unified Institutional Tear-Sheet = 0.40*Fundamentals + 0.30*Valuation + 0.30*Momentum; Blended PT = Weighted(PE, PB, Street Consensus)",
		intermediate_steps: [
			`Price Target Method: ${priceTarget?.method ?? "Insufficient Data"}`,
			`Valuation Cone 3Y P/E Status: ${valuationCone?.pe3Y?.valuationStatus ?? "Unavailable"}`,
			`Institutional Flow: ${institutionalFlow.classification} (${institutionalFlow.institutionalSentimentScore}/100)`,
			`Forensic Coverage: Piotroski=${forensics.piotroskiScore ?? "N/A"}, AltmanZ=${forensics.altmanZScore ?? "N/A"}, BeneishM=${forensics.beneishMScore ?? "N/A"}`,
		],
		warnings,
	};
}

export interface InstitutionalComparisonItem {
	symbol: string;
	companyName: string;
	sector: string | null;
	currentPrice: number | null;
	rating: RatingResult;
	unifiedSignal: UnifiedEquitySignal;
	priceTarget: PriceTarget | null;
	peg: number | null;
	pe: number | null;
	pb: number | null;
	evToEbitda: number | null;
	roe: number | null;
	roce: number | null;
	debtToEquity: number | null;
	beta: number | null;
	sharpeRatio1Y: number | null;
	maxDrawdown1Y: number | null;
	valuationConePe3Y: {
		currentMultiple: number;
		median: number;
		valuationStatus: string;
		percentileRank: number;
		discountPremiumVsMedianPercent: number;
	} | null;
	sectorRelativeStatus: string | null;
	forensics: ForensicQualityMetrics;
	institutionalFlow: {
		score: number;
		classification: string;
		netBlockFlowCr: number;
	};
	confidenceScore: number;
	topThesis: string | null;
}

export interface InstitutionalComparisonResult {
	engine_version: string;
	calculation_timestamp: string;
	items: InstitutionalComparisonItem[];
	missingSymbols: string[];
}

/**
 * Generates a side-by-side institutional comparison matrix for 2 to 4 equities.
 *
 * @param symbols - Array of 2-4 stock symbols
 * @param userId - Optional user/advisor ID for audit telemetry
 * @returns InstitutionalComparisonResult containing normalized tear-sheet slices
 */
export async function getInstitutionalComparison(
	symbols: string[],
	userId?: string,
): Promise<InstitutionalComparisonResult> {
	const cleaned = Array.from(
		new Set(
			symbols
				.map((s) => s.trim().toUpperCase().replace(/\.(NS|BO)$/i, ""))
				.filter(Boolean),
		),
	).slice(0, 4);

	const results = await Promise.allSettled(
		cleaned.map(async (sym) => ({
			sym,
			detail: await getStockDetail(sym),
			tearSheet: await getInstitutionalTearSheet(sym, userId),
		})),
	);

	const items: InstitutionalComparisonItem[] = [];
	const missingSymbols: string[] = [];

	for (let i = 0; i < results.length; i++) {
		const r = results[i];
		if (r.status !== "fulfilled" || !r.value.tearSheet) {
			missingSymbols.push(cleaned[i]);
			continue;
		}
		const { detail, tearSheet } = r.value;
		const stock = (detail?.stock ?? {}) as Record<string, unknown>;
		const fin = (detail?.financials?.[0] ?? {}) as Record<string, unknown>;
		const derived = (detail?.derivedMetrics ?? {}) as Record<string, unknown>;

		items.push({
			symbol: tearSheet.symbol,
			companyName: tearSheet.companyName,
			sector: tearSheet.sector,
			currentPrice: tearSheet.currentPrice,
			rating: tearSheet.rating,
			unifiedSignal: tearSheet.unifiedSignal,
			priceTarget: tearSheet.priceTarget,
			peg: tearSheet.peg,
			pe: toNum(fin.peRatio ?? stock.peRatio),
			pb: toNum(fin.pbRatio ?? stock.pbRatio),
			evToEbitda: toNum(fin.evToEbitda),
			roe: toNum(fin.roe ?? stock.roe),
			roce: toNum(fin.roce ?? stock.roce),
			debtToEquity: toNum(fin.debtToEquity),
			beta: toNum(derived.beta ?? stock.beta),
			sharpeRatio1Y: toNum(derived.sharpeRatio1Y),
			maxDrawdown1Y: toNum(derived.maxDrawdown1Y),
			valuationConePe3Y: tearSheet.valuationCone?.pe3Y
				? {
						currentMultiple: tearSheet.valuationCone.pe3Y.currentMultiple,
						median: tearSheet.valuationCone.pe3Y.median,
						valuationStatus: tearSheet.valuationCone.pe3Y.valuationStatus,
						percentileRank: tearSheet.valuationCone.pe3Y.percentileRank,
						discountPremiumVsMedianPercent:
							tearSheet.valuationCone.pe3Y.discountPremiumVsMedianPercent,
					}
				: null,
			sectorRelativeStatus:
				tearSheet.sectorRelativeValuation?.relativeComparison.status ?? null,
			forensics: tearSheet.forensics,
			institutionalFlow: {
				score: tearSheet.institutionalFlow.institutionalSentimentScore,
				classification: tearSheet.institutionalFlow.classification,
				netBlockFlowCr: tearSheet.institutionalFlow.blockDealSummary.netBlockFlowCr,
			},
			confidenceScore: tearSheet.advisoryGovernance.confidence_score,
			topThesis: tearSheet.thesis[0] ?? null,
		});
	}

	return {
		engine_version: INSTITUTIONAL_TEARSHEET_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		items,
		missingSymbols,
	};
}

export interface SectorAiOutlookResult {
	engine_version: string;
	calculation_timestamp: string;
	symbol: string;
	companyName: string;
	sector: string | null;
	industry: string | null;
	commentary: CommentaryData;
	disclaimer: string;
}

/**
 * Generates (or returns cached) AI Sector Trends, Expansion Initiatives & Investor Outlook
 * for a Screener equity on demand, scrubbed via SEBI FASP-AI v1.0 guardrails.
 *
 * @param rawSymbol - NSE/BSE stock symbol
 * @param userId - Optional user/advisor ID for audit telemetry
 * @returns SectorAiOutlookResult or null if symbol is unknown
 */
export async function getSectorAiOutlook(
	rawSymbol: string,
	userId?: string,
): Promise<SectorAiOutlookResult | null> {
	const symbol = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
	const detail = await getStockDetail(symbol);
	if (!detail) return null;

	const stock = detail.stock as Record<string, unknown>;
	const fin = (detail.financials?.[0] ?? null) as Record<string, unknown> | null;
	const derived = (detail.derivedMetrics ?? null) as Record<string, unknown> | null;

	const finData: FinancialData = {
		price: toNum(stock.currentPrice),
		previousClose: toNum(stock.previousClose),
		marketCap: toNum(stock.marketCapValue),
		pe: toNum(fin?.peRatio ?? stock.peRatio),
		eps: toNum(fin?.eps ?? stock.eps),
		roe: toDecimalRatio(fin?.roe ?? stock.roe),
		roce: toDecimalRatio(fin?.roce ?? stock.roce),
		pbRatio: toNum(fin?.pbRatio ?? stock.pbRatio),
		debtToEquity: toNum(fin?.debtToEquity),
		revenueGrowth: toDecimalRatio(fin?.revenueGrowth ?? derived?.revenueGrowth3Y),
		earningsGrowth: toDecimalRatio(fin?.earningsGrowth ?? derived?.earningsGrowth3Y),
		fiftyTwoWeekHigh: toNum(stock.weekHigh52 ?? derived?.weekHigh52),
		fiftyTwoWeekLow: toNum(stock.weekLow52 ?? derived?.weekLow52),
		dividendYield: toDecimalRatio(fin?.dividendYield ?? stock.dividendYield),
		beta: toNum(derived?.beta ?? stock.beta),
		targetMeanPrice: toNum((detail.analystConsensus as Record<string, unknown> | null)?.avgTarget),
		currency: String(stock.currency || "INR"),
		bookValue: toNum(fin?.bookValue ?? stock.bookValue),
		faceValue: toNum(stock.faceValue ?? derived?.faceValue),
		vwap: toNum(stock.lastVwap),
		operatingCashFlow: toNum(fin?.operatingCashFlow),
		freeCashFlow: toNum(fin?.freeCashFlow),
		revenue: toNum(fin?.revenue),
		netIncome: toNum(fin?.netIncome),
		operatingMargin: toDecimalRatio(fin?.operatingMargin),
		returns1M: toDecimalRatio(derived?.return1M ?? stock.returns1M),
		returns3M: toDecimalRatio(derived?.return3M ?? stock.returns3M),
		returns6M: toDecimalRatio(derived?.return6M ?? stock.returns6M),
		returns1Y: toDecimalRatio(derived?.return1Y ?? stock.returns1Y),
	};

	const rawCommentary = await generateCommentary(
		String(stock.companyName || symbol),
		stock.sector ? String(stock.sector) : null,
		stock.industry ? String(stock.industry) : null,
		finData,
	);

	const audited = faspAiGuardrailService.auditOutbound(
		`${rawCommentary.industryTrends}\n${rawCommentary.expansionPlans}\n${rawCommentary.outlook}`,
		{
			userId: userId || "screener-desk",
			riskProfile: "moderate",
			investmentHorizon: "medium_to_long",
			factorsConsidered: ["Sector Structural Tailwinds", "Capital Allocation", "Balance Sheet Profile"],
			confidenceScore: 80,
			modelVersion: `sector-outlook-${INSTITUTIONAL_TEARSHEET_ENGINE_VERSION}`,
			inputContext: `Lazy AI Sector Outlook for ${symbol}`,
		},
	);

	const parts = audited.scrubbedText.split("\n\n---")[0].split("\n").filter(Boolean);
	return {
		engine_version: INSTITUTIONAL_TEARSHEET_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		symbol,
		companyName: String(stock.companyName || symbol),
		sector: stock.sector ? String(stock.sector) : null,
		industry: stock.industry ? String(stock.industry) : null,
		commentary: {
			industryTrends: parts[0] || rawCommentary.industryTrends,
			expansionPlans: parts[1] || rawCommentary.expansionPlans,
			outlook: parts[2] || rawCommentary.outlook,
		},
		disclaimer:
			"SEBI FASP-AI v1.0 Decision Support Notice: AI-synthesized sector commentary is for informational decision support only and does not constitute investment advice.",
	};
}
