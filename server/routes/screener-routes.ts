/* eslint-disable no-console */
import { Router } from "express";
import { db } from "../db";
import { sql, eq, desc } from "drizzle-orm";
import {
	screenerGrowthMetrics,
	screenerKeyMetrics,
	screenerDcfValuations,
	screenerCompanyRatings,
	screenerAnalystTargets,
	screenerAnalystGrades,
	screenerInstitutionalHolders,
	screenerInsiderTrades,
	screenerStockNews,
	screenerTechnicalIndicators,
	screenerTechnicalIndicatorsLatest,
	screenerPriceHistory,
	mfSchemeStockHoldings,
	mutualFunds,
	preIpoCompanies,
} from "@shared/schema";
import {
	queryScreener,
	getStockDetail,
	getScreenerStats,
	getScreenerDistribution,
	type ScreenerFilters,
} from "../services/screener/screener-query-engine";
import {
	enrichStockProfiles,
	enrichFinancialRatios,
	enrichKeyMetrics,
	enrichPriceHistory,
	seedScreenerFromFmp,
	seedFromListedStocks,
	seedUnlistedToScreener,
	isProductionEnrichmentAllowed,
	runDailyEnrichmentBatch,
	getEnrichmentProgress,
	syncReitInvitToListedStocks,
} from "../services/screener/enrichment-service";
import { recalculateAllMetrics, runOHLCVReturnPass } from "../services/screener/derived-metrics-engine";
import { ingestPriceHistory, ingestBenchmarkSymbols } from "../services/screener/screener-price-history-service";
import { fmpUsageMonitor } from "../services/screener/fmp-usage-monitor";
import {
	portfolioBacktestService,
	type BacktestConstituent,
} from "../services/portfolio-backtest-service";
import {
	runPriorityEnrichmentBatch,
	enrichSingleTier,
	getExtendedEnrichmentProgress,
} from "../services/screener/priority-enrichment-scheduler";
import { exchangeStockService } from "../services/exchange-stock-service";
import { marketBreadthService } from "../services/macro/market-breadth-service";
import { fiiFlowService } from "../services/macro/fii-flow-service";
import { marqueeBrokerageService } from "../services/screener/marquee-brokerage-service";
import { computePivotLevels } from "../services/screener/technical-calculator";
import {
	getShareholdingForSymbol,
	runShareholdingBatchJob,
} from "../services/screener/shareholding-service";
import { valuationConeService } from "../services/screener/valuation-cone-service";
import {
	getInstitutionalTearSheet,
	getInstitutionalComparison,
	getSectorAiOutlook,
} from "../services/screener/institutional-tearsheet-service";
import { xbrlEarningsIngestionWorker } from "../services/corporate-filings/xbrl-ingestion-worker";
import { totalReturnIndexService } from "../services/portfolio/total-return-index-service";
import { screenerCache, stockDetailCache, statsCache } from "../utils/lean-cache";

const router = Router();

// ── Distribution cache — 5-min TTL to reduce DB load on full-table joins ─────
// The distribution query joins 3700+ screener_stocks + derived_metrics rows.
// Since distribution data changes only on enrichment runs (not per-request),
// a 5-min server-side cache cuts DB queries by ~98% under normal page traffic.
const DIST_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let _distCache: { data: unknown; ts: number } | null = null;

/** Returns cached distribution or recomputes it and caches the result. */
async function getCachedDistribution(): Promise<unknown> {
	const now = Date.now();
	if (_distCache && now - _distCache.ts < DIST_CACHE_TTL_MS) {
		return _distCache.data;
	}
	const data = await getScreenerDistribution();
	_distCache = { data, ts: now };
	return data;
}

/** Call this whenever enrichment runs to force fresh data across all screener layers. */
export function invalidateDistributionCache(): void {
	_distCache = null;
	screenerCache.clear();
	stockDetailCache.clear();
	statsCache.clear();
}


router.get("/api/screener/stocks", async (req, res) => {
	try {
		// Browser & Edge caching headers: instant 304 / stale-while-revalidate at $0 cost
		res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=60");

		const f = req.query;
		const cacheKey = "stocks:" + JSON.stringify(f);
		const cachedResult = screenerCache.get(cacheKey);
		if (cachedResult) {
			return res.json(cachedResult);
		}

		const p = (k: string) => f[k] ? Number.parseFloat(f[k] as string) : undefined;
		const pi = (k: string) => f[k] ? Number.parseInt(f[k] as string) : undefined;

		const filters: ScreenerFilters = {
			query: (f.query || f.screenerQuery) as string,
			// Universe
			sector: f.sector as string,
			macroSector: (f.macroSector || f.broadSector) as string,
			subSector: f.subSector as string,
			industry: f.industry as string,
			marketCapCategory: f.marketCapCategory as string,
			exchange: f.exchange as string,
			index: f.index as string,
			search: f.search as string,
			sortBy: f.sortBy as string,
			sortOrder: (f.sortOrder as "asc" | "desc") || "asc",
			page: pi("page") || 1,
			limit: pi("limit") || 25,
			// Fundamentals
			minPE: p("minPE"), maxPE: p("maxPE"),
			minPEG: p("minPEG") || p("minPeg"), maxPEG: p("maxPEG") || p("maxPeg"),
			minPB: p("minPB"), maxPB: p("maxPB"),
			minROE: p("minROE"), maxROE: p("maxROE"),
			minROCE: p("minROCE"), maxROCE: p("maxROCE"),
			minDebtToEquity: p("minDebtToEquity"), maxDebtToEquity: p("maxDebtToEquity"),
			minDividendYield: p("minDividendYield"), maxDividendYield: p("maxDividendYield"),
			minCurrentRatio: p("minCurrentRatio"), maxCurrentRatio: p("maxCurrentRatio"),
			minEPS: p("minEPS"),
			// Scoring
			minCompositeScore: p("minCompositeScore"), maxCompositeScore: p("maxCompositeScore"),
			minFintekRating: pi("minFintekRating"),
			minPiotroski: pi("minPiotroski"), maxPiotroski: pi("maxPiotroski"),
			minAnalystUpside: p("minAnalystUpside"),
			maxBeneishMScore: p("maxBeneishMScore"),
			minCashConversion: p("minCashConversion"),
			fnoBuildup: f.fnoBuildup as string,
			technicalRating: f.technicalRating as string,
			stockRegime: f.stockRegime as string,
			pvaClassification: (f.pvaClassification || f.pva) as string,
			// Returns (all computed from OHLCV — never static)
			minReturn1W: p("minReturn1W"), maxReturn1W: p("maxReturn1W"),
			minReturn1M: p("minReturn1M"), maxReturn1M: p("maxReturn1M"),
			minReturn3M: p("minReturn3M"), maxReturn3M: p("maxReturn3M"),
			minReturn6M: p("minReturn6M"), maxReturn6M: p("maxReturn6M"),
			minReturn1Y: p("minReturn1Y"), maxReturn1Y: p("maxReturn1Y"),
			minReturnYTD: p("minReturnYTD"), maxReturnYTD: p("maxReturnYTD"),
			// Risk
			minBeta: p("minBeta"), maxBeta: p("maxBeta"),
			minSharpe: p("minSharpe"),
			maxDrawdown: p("maxDrawdown"),
			// Technical
			minRSI: p("minRSI"), maxRSI: p("maxRSI"),
			// Shareholding
			minPromoterHolding: p("minPromoterHolding"), maxPromoterHolding: p("maxPromoterHolding"),
			minFIIHolding: p("minFIIHolding"), maxFIIHolding: p("maxFIIHolding"),
			minDIIHolding: p("minDIIHolding"),
			maxPledged: p("maxPledged"),
		};

		const result = await queryScreener(filters);

		// Auto-add missing stock: when a search query returns 0 results, look it up from NSE/BSE
		if (
			result.total === 0 &&
			filters.search &&
			filters.search.trim().length >= 2
		) {
			const lookup = await exchangeStockService.lookupAndAddStock(
				filters.search.trim(),
			);
			if (lookup.found) {
				console.log(
					`[Screener] Auto-added "${filters.search}" from exchange — re-querying`,
				);
				invalidateDistributionCache();
				const retryResult = await queryScreener(filters);
				return res.json({ ...retryResult, autoAdded: true });
			}
		}

		screenerCache.set(cacheKey, result, 20_000); // 20s TTL
		res.json(result);
	} catch (err: any) {
		const cause = err?.cause ?? {};
		console.error("[Screener] Query error detail:", JSON.stringify({
			message: err.message?.slice(0, 300),
			code: err.code ?? cause?.code,
			detail: err.detail ?? cause?.detail,
			hint: err.hint ?? cause?.hint,
			position: err.position ?? cause?.position,
			severity: cause?.severity,
			where: cause?.where,
			causeMessage: cause?.message?.slice(0, 300),
		}));
		res
			.status(500)
			.json({
				error: "Failed to query screener",
				message: err.message,
				code: err.code ?? cause?.code,
				detail: err.detail ?? cause?.detail,
			});
	}
});

router.get("/api/screener/stocks/:symbol", async (req, res) => {
	try {
		res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
		const sym = req.params.symbol.toUpperCase();
		const cached = stockDetailCache.get(sym);
		if (cached) {
			return res.json(cached);
		}

		const result = await getStockDetail(sym);
		if (!result) {
			return res.status(404).json({ error: "Stock not found" });
		}
		stockDetailCache.set(sym, result, 45_000); // 45s TTL
		res.json(result);
	} catch (err: any) {
		res.status(500).json({ error: "Failed to get stock detail", message: err.message });
	}
});

/**
 * POST /api/screener/stocks/compare
 * Side-by-side institutional comparison for 2-4 equities (Valuation Cones, Targets,
 * Forensics, Smart-Money Flow, Risk Ratios).
 */
router.post("/api/screener/stocks/compare", async (req, res) => {
	try {
		const rawSymbols = (req.body as { symbols?: unknown })?.symbols;
		if (!Array.isArray(rawSymbols) || rawSymbols.length < 2) {
			return res.status(400).json({
				success: false,
				error_code: "INVALID_COMPARE_SYMBOLS",
				message: "Provide between 2 and 4 stock symbols to compare.",
				retryable: false,
			});
		}
		const symbols = rawSymbols
			.map((s) => String(s || "").trim().toUpperCase())
			.filter(Boolean)
			.slice(0, 4);

		const cacheKey = `compare:${symbols.slice().sort().join(",")}`;
		const cached = stockDetailCache.get(cacheKey);
		if (cached) {
			return res.json(cached);
		}

		const userId = (req as { user?: { id?: string } }).user?.id;
		const data = await getInstitutionalComparison(symbols, userId);

		const payload = {
			success: true,
			data,
			meta: {
				timestamp: new Date().toISOString(),
				version: data.engine_version,
			},
		};
		stockDetailCache.set(cacheKey, payload, 60_000);
		return res.json(payload);
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to compare equities";
		return res.status(500).json({
			success: false,
			error_code: "COMPARISON_ERROR",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/screener/stocks/:symbol/sector-outlook
 * Lazy-loaded AI sector trends, expansion initiatives & outlook (6h cached).
 */
router.get("/api/screener/stocks/:symbol/sector-outlook", async (req, res) => {
	try {
		const sym = req.params.symbol.toUpperCase().replace(/\.(NS|BO)$/i, "");
		const cacheKey = `sector-outlook:${sym}`;
		const cached = stockDetailCache.get(cacheKey);
		if (cached) {
			return res.json(cached);
		}

		const userId = (req as { user?: { id?: string } }).user?.id;
		const data = await getSectorAiOutlook(sym, userId);
		if (!data) {
			return res.status(404).json({
				success: false,
				error_code: "STOCK_NOT_FOUND",
				message: `Stock ${sym} not found`,
				retryable: false,
			});
		}

		const payload = {
			success: true,
			data,
			meta: { timestamp: new Date().toISOString(), version: data.engine_version },
		};
		stockDetailCache.set(cacheKey, payload, 6 * 60 * 60 * 1000);
		return res.json(payload);
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to generate sector outlook";
		return res.status(500).json({
			success: false,
			error_code: "SECTOR_OUTLOOK_ERROR",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/screener/stocks/:symbol/tearsheet
 * Returns unified institutional equity tear-sheet (Valuation Cones, Bear/Base/Bull Targets,
 * Historical Statements, Forensics, Institutional Flow, Pivots, Thesis & Risks).
 */
router.get("/api/screener/stocks/:symbol/tearsheet", async (req, res) => {
	try {
		res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
		const sym = req.params.symbol.toUpperCase().replace(/\.(NS|BO)$/i, "");
		const cacheKey = `tearsheet:${sym}`;
		const cached = stockDetailCache.get(cacheKey);
		if (cached) {
			return res.json(cached);
		}

		const userId = (req as { user?: { id?: string } }).user?.id;
		const data = await getInstitutionalTearSheet(sym, userId);
		if (!data) {
			return res.status(404).json({
				success: false,
				error_code: "STOCK_NOT_FOUND",
				message: `Stock ${sym} not found in universe`,
				retryable: false,
			});
		}

		const payload = {
			success: true,
			data,
			meta: {
				timestamp: new Date().toISOString(),
				version: data.engine_version,
			},
		};
		stockDetailCache.set(cacheKey, payload, 60_000);
		return res.json(payload);
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to build institutional tear-sheet";
		return res.status(500).json({
			success: false,
			error_code: "TEARSHEET_BUILD_ERROR",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/screener/stocks/:symbol/pivots
 * Computes all 4 pivot level methods (Classic, Fibonacci, Camarilla, Woodie)
 * from the previous session's OHLCV. Always computed on-demand — values change daily.
 */
router.get("/api/screener/stocks/:symbol/pivots", async (req, res) => {
	try {
		const { symbol } = req.params;
		// Fetch previous session OHLCV from screener_technical_indicators
		const [ti] = await db
			.select()
			.from(screenerTechnicalIndicators)
			.where(eq(screenerTechnicalIndicators.symbol, symbol))
			.orderBy(desc(screenerTechnicalIndicators.date))
			.limit(1);

		if (!ti || !ti.high || !ti.low || !ti.close) {
			return res.status(404).json({
				error: "Price data not available",
				message: `No OHLCV data found for ${symbol}. Enrichment may be pending.`,
			});
		}

		const pivots = computePivotLevels(
			Number(ti.high),
			Number(ti.low),
			Number(ti.close),
			Number(ti.open) || undefined,
		);

		res.json({
			success: true,
			data: {
				symbol,
				basedOn: { date: ti.date, high: ti.high, low: ti.low, close: ti.close, open: ti.open },
				pivots,
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({ error: "Failed to compute pivots", message: err.message });
	}
});

/**
 * GET /api/screener/stocks/:symbol/shareholding
 * Returns latest quarterly shareholding pattern for a stock.
 * Promoter%, FII%, DII%, Public%, Pledged% with QoQ changes.
 */
router.get("/api/screener/stocks/:symbol/shareholding", async (req, res) => {
	try {
		const { symbol } = req.params;
		const data = await getShareholdingForSymbol(symbol);
		if (!data) {
			return res.status(404).json({
				error: "Shareholding data not available",
				message: `No shareholding data found for ${symbol}. Run shareholding enrichment batch first.`,
			});
		}
		res.json({
			success: true,
			data,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({ error: "Failed to get shareholding", message: err.message });
	}
});

router.get("/api/screener/stats", async (req, res) => {
	try {
		res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
		const cached = statsCache.get<any>("screener:stats");
		if (cached) {
			return res.json(cached);
		}

		const [dbStats, apiUsage] = await Promise.all([
			getScreenerStats(),
			fmpUsageMonitor.getDailyStats(),
		]);
		const responseData = {
			database: {
				...dbStats,
				cacheTelemetry: screenerCache.getStats(),
			},
			apiUsage,
		};
		statsCache.set("screener:stats", responseData, 15_000); // 15s TTL
		res.json(responseData);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Failed to get stats", message: err.message });
	}
});

router.get("/api/screener/distribution", async (req, res) => {
	try {
		res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
		const distribution = await getCachedDistribution();
		res.json(distribution);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Failed to get distribution", message: err.message });
	}
});

// Admin: force-invalidate the distribution cache (e.g. after bulk enrichment)
router.post("/api/screener/distribution/bust", async (_req, res) => {
	invalidateDistributionCache();
	res.json({ success: true, message: "Distribution cache invalidated" });
});

// ── Screener.in Natural Language Query Engine Endpoints ──────────────────────
router.get("/api/screener/query/fields", async (_req, res) => {
	try {
		const { getSupportedScreenerFields } = await import("../services/screener/screener-in-query-parser");
		const fields = getSupportedScreenerFields();
		res.json({ success: true, data: fields });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to get screener fields" });
	}
});

router.post("/api/screener/query/validate", async (req, res) => {
	try {
		const { query } = req.body;
		const { parseScreenerQuery } = await import("../services/screener/screener-in-query-parser");
		const result = parseScreenerQuery(query || "");
		res.json({ success: result.success, clauses: result.clauses, error: result.error });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to validate query" });
	}
});

router.get("/api/screener/presets", (_req, res) => {
	const presets = [
		{
			id: "garp",
			title: "Growth at Reasonable Price (GARP)",
			description: "Strong 3-year growth compounders trading at reasonable P/E and low PEG",
			category: "Growth & Value",
			query: "Market Capitalization > 1000 AND Price to Earning < 30 AND ROCE > 18% AND Sales Growth 3Y > 15%",
			badge: "Classic GARP",
		},
		{
			id: "low-pe-high-roce",
			title: "Low P/E with High ROCE",
			description: "Classic high capital efficiency bargains with low debt",
			category: "Value",
			query: "Price to Earning < 20 AND ROCE > 20% AND Debt to Equity < 0.5 AND Current Price > 50",
			badge: "Deep Value",
		},
		{
			id: "debt-free-champions",
			title: "Debt Free / Low Debt Champions",
			description: "Zero debt or almost debt free balance sheets generating solid returns",
			category: "Quality",
			query: "Debt to Equity < 0.1 AND ROCE > 15% AND Return on Equity > 15% AND Market Capitalization > 500",
			badge: "Safe Balance Sheet",
		},
		{
			id: "piotroski-high-quality",
			title: "Piotroski High Quality (Score 7-9)",
			description: "Top forensic financial health and operational turnaround strength",
			category: "Forensic Quality",
			query: "Piotroski Score >= 7 AND Return on Equity > 12% AND Market Capitalization > 1000",
			badge: "Institutional Quality",
		},
		{
			id: "magic-formula",
			title: "Joel Greenblatt Magic Formula",
			description: "Top ranked stocks by combined high return on capital and high earnings yield",
			category: "Formula Investing",
			query: "Magic Formula Rank <= 250 AND ROCE > 15% AND Market Capitalization > 1000",
			badge: "Magic Formula",
		},
		{
			id: "high-dividend-fcf",
			title: "High Dividend Yield with Cash Flow",
			description: "Generous dividend yield backed by sound debt profile and profitability",
			category: "Income",
			query: "Dividend Yield > 3% AND Debt to Equity < 0.8 AND Return on Equity > 12%",
			badge: "Income Compounder",
		},
		{
			id: "cash-rich-bargains",
			title: "Cash Rich Deep Value",
			description: "Companies generating high free cash flow relative to market cap",
			category: "Cash Flow",
			query: "Free Cash Flow Yield > 4% AND Price to Book < 3.5 AND Debt to Equity < 0.4",
			badge: "Cash Cows",
		},
		{
			id: "institutional-accumulation",
			title: "Institutional Accumulation",
			description: "Heavy FII & DII backing with pristine governance and FintekPro score",
			category: "Institutional",
			query: "FII Holding > 12% AND DII Holding > 10% AND FintekPro Score > 70 AND Pledged Shares < 5%",
			badge: "FII + DII Inflow",
		},
		{
			id: "momentum-52w-high",
			title: "52-Week High Breakouts with Strong Fundamentals",
			description: "Trading near 52-week highs with bullish RSI and positive return",
			category: "Momentum",
			query: "% from 52W High > -8 AND RSI > 50 AND ROCE > 15% AND 1Y Return > 15%",
			badge: "Breakout",
		},
		{
			id: "deep-discount-graham",
			title: "Benjamin Graham Deep Value",
			description: "Trading at discount to Graham Intrinsic Value with positive earnings",
			category: "Value",
			query: "Graham Number > 100 AND Price to Book < 2.5 AND Debt to Equity < 0.5 AND Current Ratio > 1.2",
			badge: "Graham Bargain",
		},
	];
	res.json({ success: true, data: presets });
});

// ── Market Breadth & Institutional FII/DII Flows ─────────────────────────────
router.get("/api/market-breadth/latest", async (_req, res) => {
	try {
		const breadth = await marketBreadthService.getLatestBreadth();
		res.json({ success: true, data: breadth });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to fetch market breadth" });
	}
});

router.post("/api/market-breadth/compute", async (_req, res) => {
	try {
		const breadth = await marketBreadthService.computeAndPersistBreadth();
		res.json({ success: true, data: breadth });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to compute market breadth" });
	}
});

router.get("/api/fii-dii/summary", async (_req, res) => {
	try {
		const flow = await fiiFlowService.getLatestFlow();
		res.json({ success: true, data: flow });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to fetch FII/DII flow summary" });
	}
});

router.post("/api/fii-dii/sync", async (_req, res) => {
	try {
		const flow = await fiiFlowService.syncAndPersistDailyFlow();
		res.json({ success: true, data: flow });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to sync FII/DII flow" });
	}
});

// ── Marquee Institutional Brokerage Views & Quoting Reference ─────────────────
router.get("/api/screener/stocks/:symbol/brokerage-views", async (req, res) => {
	try {
		const symbol = req.params.symbol?.toUpperCase();
		const currentPrice = req.query.currentPrice ? parseFloat(req.query.currentPrice as string) : undefined;
		const fintekValuation = req.query.fintekValuation ? parseFloat(req.query.fintekValuation as string) : undefined;
		const reference = await marqueeBrokerageService.getMarqueeReference(symbol, currentPrice, fintekValuation);
		res.json({
			success: true,
			data: reference,
			meta: {
				timestamp: new Date().toISOString(),
				version: "MARQUEE-v2.0",
			},
		});
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to fetch brokerage views" });
	}
});

router.get("/api/screener/brokerage/top-calls", async (req, res) => {
	try {
		const tier = req.query.tier as "GLOBAL_BULGE_BRACKET" | "DOMESTIC_TIER_1" | undefined;
		const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 20, 1), 100);
		const calls = await marqueeBrokerageService.getTopBrokerageCalls({ tier, limit });
		res.json({
			success: true,
			data: calls,
			meta: {
				timestamp: new Date().toISOString(),
				version: "MARQUEE-v2.0",
				total: calls.length,
			},
		});
	} catch (err: any) {
		res.status(500).json({ success: false, error: err?.message || "Failed to fetch top brokerage calls" });
	}
});

router.get("/api/screener/admin/enrichment-progress", async (req, res) => {
	try {
		const progress = await getEnrichmentProgress();
		const apiUsage = await fmpUsageMonitor.getDailyStats();
		res.json({ progress, apiUsage });
	} catch (err: any) {
		res
			.status(500)
			.json({
				error: "Failed to get enrichment progress",
				message: err.message,
			});
	}
});

router.post("/api/screener/admin/seed", async (req, res) => {
	try {
		const exchange = (req.body?.exchange as string) || "NSE";
		const limit = req.body?.limit || 50;
		const result = await seedScreenerFromFmp(exchange, limit);
		res.json(result);
	} catch (err: any) {
		res.status(500).json({ error: "Seed failed", message: err.message });
	}
});

router.post("/api/screener/admin/seed-from-db", async (req, res) => {
	try {
		const limit = req.body?.limit || 50;
		const result = await seedFromListedStocks(limit);
		res.json(result);
	} catch (err: any) {
		res.status(500).json({ error: "DB seed failed", message: err.message });
	}
});

router.post("/api/screener/admin/seed-unlisted", async (req, res) => {
	try {
		const limit = req.body?.limit || 50;
		const result = await seedUnlistedToScreener(limit);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Unlisted seed failed", message: err.message });
	}
});

// Sync REITs/InvITs from dedicated tables into listed_stocks for screener filtering
router.post("/api/screener/admin/sync-reit-invit", async (_req, res) => {
	try {
		const result = await syncReitInvitToListedStocks();
		invalidateDistributionCache();
		res.json({ success: true, ...result });
	} catch (err: any) {
		res.status(500).json({ error: "REIT/InvIT sync failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/profiles", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				task: "stock_profiles",
				processed: 0,
				errors: 0,
				skipped: 0,
				apiCallsUsed: 0,
				remaining: 0,
				message:
					"FMP enrichment restricted to production. Use force=true to override.",
			});
		}
		const batchSize = req.body?.batchSize || 10;
		const result = await enrichStockProfiles(batchSize);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Profile enrichment failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/ratios", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				task: "financial_ratios",
				processed: 0,
				errors: 0,
				skipped: 0,
				apiCallsUsed: 0,
				remaining: 0,
				message:
					"FMP enrichment restricted to production. Use force=true to override.",
			});
		}
		const batchSize = req.body?.batchSize || 5;
		const result = await enrichFinancialRatios(batchSize);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Ratio enrichment failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/prices", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				task: "price_history",
				processed: 0,
				errors: 0,
				skipped: 0,
				apiCallsUsed: 0,
				remaining: 0,
				message:
					"FMP enrichment restricted to production. Use force=true to override.",
			});
		}
		const batchSize = req.body?.batchSize || 3;
		const result = await enrichPriceHistory(batchSize);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Price enrichment failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/key-metrics", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				task: "key_metrics",
				processed: 0, errors: 0, skipped: 0, apiCallsUsed: 0, remaining: 0,
				message: "FMP enrichment restricted to production. Use force=true to override.",
			});
		}
		const batchSize = req.body?.batchSize || 10;
		const result = await enrichKeyMetrics(batchSize);
		res.json(result);
	} catch (err: any) {
		res.status(500).json({ error: "Key metrics enrichment failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/daily-batch", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				message:
					"Daily enrichment restricted to production. Use force=true to override.",
				totalApiCalls: 0,
			});
		}
		const result = await runDailyEnrichmentBatch({
			ratiosBatchSize: req.body?.ratiosBatchSize || 150,
			pricesBatchSize: req.body?.pricesBatchSize || 90,
			maxApiCalls: req.body?.maxApiCalls || 240,
		});
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Daily enrichment batch failed", message: err.message });
	}
});

router.post("/api/screener/admin/recalculate-metrics", async (req, res) => {
	try {
		// Phase 1: bulk SQL score update (fast, ~2s). Returns immediately.
		const result = await recalculateAllMetrics();
		res.json({
			...result,
			background: "OHLCV return pass running in background (~90s)",
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
		// Phase 2: per-symbol OHLCV returns (slow, ~90s). Fire and forget.
		void runOHLCVReturnPass().then(r =>
			console.log(`[Metrics] Background OHLCV pass done: ${r.processed} symbols, ${r.errors} errors`)
		).catch(err =>
			console.error("[Metrics] Background OHLCV pass failed:", err?.message)
		);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Metrics recalculation failed", message: err.message });
	}
});

/**
 * POST /api/screener/admin/normalize-market-caps
 * One-shot fix: normalises market_cap_category to lowercase codes
 * ('Micro Cap' -> 'micro', 'Large Cap' -> 'large', etc.) and recomputes
 * from market_cap_value for stocks where category is NULL or unrecognised.
 * Safe to run multiple times (idempotent). Also triggered automatically
 * by recalculateAllMetrics().
 */
router.post("/api/screener/admin/normalize-market-caps", async (req, res) => {
	try {
		const result = await db.execute(sql`
      UPDATE listed_stocks SET market_cap_category =
        CASE
          WHEN LOWER(market_cap_category) IN ('mega cap','mega')    THEN 'mega'
          WHEN LOWER(market_cap_category) IN ('large cap','large')  THEN 'large'
          WHEN LOWER(market_cap_category) IN ('mid cap','mid')      THEN 'mid'
          WHEN LOWER(market_cap_category) IN ('small cap','small')  THEN 'small'
          WHEN LOWER(market_cap_category) IN ('micro cap','micro')  THEN 'micro'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 1000000000000 THEN 'mega'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 200000000000  THEN 'large'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 50000000000   THEN 'mid'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 5000000000    THEN 'small'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >  0             THEN 'micro'
          ELSE market_cap_category
        END
      WHERE is_active = true
        AND (
          market_cap_category ~ '[A-Z ]'
          OR (market_cap_category IS NULL AND market_cap_value IS NOT NULL)
        )
    `);
		const updated = (result as any)?.rowCount ?? 0;
		res.json({
			success: true,
			updated,
			message: `Normalised ${updated} market_cap_category values`,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({ error: "Market cap normalisation failed", message: err.message });
	}
});

/**
 * POST /api/screener/admin/sync-to-listed-stocks
 * Copies return1Y, return3Y, beta, volatility from screener_derived_metrics → listed_stocks.
 * Bridges the screener pipeline (80%+ return/beta coverage) to the recommendation engine
 * which reads listed_stocks for pick generation and scoring.
 *
 * Safe to run multiple times (idempotent UPDATE WHERE symbol matches).
 * Run this after /recalculate-metrics has completed.
 */
router.post("/api/screener/admin/sync-to-listed-stocks", async (req, res) => {
	try {
		const result = await db.execute(sql`
      UPDATE listed_stocks ls
      SET
        returns_1y    = sdm.return_1y,
        returns_3y    = sdm.return_3y,
        returns_1m    = sdm.return_1m,
        returns_3m    = sdm.return_3m,
        returns_6m    = sdm.return_6m,
        beta          = sdm.beta,
        volatility    = sdm.volatility_30d,
        last_updated  = NOW()
      FROM screener_derived_metrics sdm
      WHERE UPPER(ls.symbol) = UPPER(sdm.symbol)
        AND (
          sdm.return_1y IS NOT NULL
          OR sdm.beta IS NOT NULL
        )
    `);
		const rowCount = (result as any).rowCount ?? (result as any).count ?? 0;
		console.log(`[SyncToListed] Updated ${rowCount} listed_stocks rows from screener_derived_metrics`);
		res.json({
			success: true,
			updated: rowCount,
			message: `Synced screener_derived_metrics → listed_stocks for ${rowCount} symbols`,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		console.error("[SyncToListed] Error:", err?.message);
		res.status(500).json({ error: "Sync failed", message: err.message });
	}
});

/**
 * POST /api/screener/admin/shareholding-refresh
 * Triggers full quarterly shareholding batch (BSE → NSE fallback) for all stocks.
 * Safe to run multiple times — uses UPSERT on (symbol, quarter_date).
 */
router.post("/api/screener/admin/shareholding-refresh", async (req, res) => {
	try {
		const limit = req.body?.limit ? Number(req.body.limit) : 100;
		const result = await runShareholdingBatchJob(limit);
		res.json({
			success: true,
			...result,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "Shareholding batch failed",
			message: err.message,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	}
});

/**
 * POST /api/screener/admin/shareholding-refresh/:symbol
 * Refresh shareholding for a single symbol (on-demand).
 */
router.post("/api/screener/admin/shareholding-refresh/:symbol", async (req, res) => {
	try {
		const { symbol } = req.params;
		const data = await getShareholdingForSymbol(symbol.toUpperCase());
		res.json({
			success: true,
			data,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "Single-symbol shareholding refresh failed",
			message: err.message,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	}
});

/**
 * POST /api/screener/admin/fetch-price-history
 * Synchronously ingest 5-year OHLCV from Yahoo Finance into screener_price_history.
 * Holds the HTTP connection open while processing (keeps Cloud Run CPU active).
 * Body: { limit?: number (default 200), offset?: number (default 0), force?: boolean }
 * Tip: run parallel curl calls with --max-time 120 to cover all symbol offsets.
 */
router.post("/api/screener/admin/fetch-price-history", async (req, res) => {
	try {
		const limit  = Number(req.body?.limit  ?? 200);
		const offset = Number(req.body?.offset ?? 0);
		const force  = Boolean(req.body?.force ?? false);

		// SYNCHRONOUS — await result so Cloud Run keeps CPU active throughout
		const result = await ingestPriceHistory(limit, force, offset);

		console.log(
			`[PriceHistory] Batch complete: ok=${result.succeeded} failed=${result.failed} rows=${result.totalRows}`,
		);

		res.json({
			success: true,
			processed: result.processed,
			succeeded: result.succeeded,
			failed: result.failed,
			totalRows: result.totalRows,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "Price history ingestion failed",
			message: err.message,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	}
});

/**
 * POST /api/screener/admin/fetch-benchmarks
 * Fetch and persist 5-year OHLCV for market index benchmarks (^NSEI, ^BSESN, ^NSEBANK).
 * Stored as-is in screener_price_history; used as beta benchmark in recalculate-metrics.
 * Body: { tickers?: string[] } — defaults to ["^NSEI", "^BSESN", "^NSEBANK"]
 */
router.post("/api/screener/admin/fetch-benchmarks", async (req, res) => {
	try {
		const tickers: string[] = req.body?.tickers ?? ["^NSEI", "^BSESN", "^NSEBANK"];
		const results = await ingestBenchmarkSymbols(tickers);
		res.json({
			success: true,
			results,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err: any) {
		res.status(500).json({
			success: false,
			error: "Benchmark ingestion failed",
			message: err.message,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	}
});

router.get("/api/screener/admin/api-usage", async (req, res) => {
	try {
		const stats = await fmpUsageMonitor.getDailyStats();
		res.json(stats);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Failed to get API usage", message: err.message });
	}
});

router.get("/api/screener/admin/extended-progress", async (req, res) => {
	try {
		const progress = await getExtendedEnrichmentProgress();
		const apiUsage = await fmpUsageMonitor.getDailyStats();
		res.json({ ...progress, apiUsage });
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Failed to get extended progress", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/priority-batch", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				message:
					"Priority enrichment restricted to production. Use force=true to override.",
				totalApiCalls: 0,
			});
		}
		const budgetSplit = req.body?.budgetSplit || undefined;
		const maxApiCalls = req.body?.maxApiCalls || 240;
		const result = await runPriorityEnrichmentBatch(budgetSplit, maxApiCalls);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: "Priority batch failed", message: err.message });
	}
});

router.post("/api/screener/admin/enrich/tier/:tierNumber", async (req, res) => {
	try {
		if (!isProductionEnrichmentAllowed() && !req.body?.force) {
			return res.json({
				message:
					"Tier enrichment restricted to production. Use force=true to override.",
				totalApiCalls: 0,
			});
		}
		const tierNumber = Number.parseInt(req.params.tierNumber) as 1 | 2 | 3 | 4;
		if (![1, 2, 3, 4].includes(tierNumber)) {
			return res
				.status(400)
				.json({ error: "Invalid tier number. Must be 1-4." });
		}
		const budget = req.body?.budget || 50;
		const result = await enrichSingleTier(tierNumber, budget);
		res.json(result);
	} catch (err: any) {
		res
			.status(500)
			.json({
				error: `Tier ${req.params.tierNumber} enrichment failed`,
				message: err.message,
			});
	}
});

router.get("/api/screener/stocks/:symbol/growth", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerGrowthMetrics)
			.where(eq(screenerGrowthMetrics.symbol, symbol))
			.orderBy(desc(screenerGrowthMetrics.date))
			.limit(5);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/key-metrics", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerKeyMetrics)
			.where(eq(screenerKeyMetrics.symbol, symbol))
			.orderBy(desc(screenerKeyMetrics.date))
			.limit(5);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/dcf", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerDcfValuations)
			.where(eq(screenerDcfValuations.symbol, symbol))
			.orderBy(desc(screenerDcfValuations.date))
			.limit(1);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/valuation-cone", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const includeTimeSeries = req.query.timeseries !== "false";
		const cone = await valuationConeService.getValuationCone(symbol, includeTimeSeries);
		if (!cone) {
			return res.status(404).json({ success: false, error: `Valuation cone data not found for ${symbol}` });
		}
		res.json({ success: true, data: cone });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/sector-valuation", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rel = await valuationConeService.getCompanySectorRelativeValuation(symbol);
		if (!rel) {
			return res.status(404).json({ success: false, error: `Sector valuation data not found for ${symbol}` });
		}
		res.json({ success: true, data: rel });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/rating", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerCompanyRatings)
			.where(eq(screenerCompanyRatings.symbol, symbol))
			.orderBy(desc(screenerCompanyRatings.date))
			.limit(1);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/analyst-targets", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerAnalystTargets)
			.where(eq(screenerAnalystTargets.symbol, symbol))
			.orderBy(desc(screenerAnalystTargets.publishedDate))
			.limit(10);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/analyst-grades", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerAnalystGrades)
			.where(eq(screenerAnalystGrades.symbol, symbol))
			.orderBy(desc(screenerAnalystGrades.publishedDate))
			.limit(10);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

// ── In-process memory cache for Sector Performance (5-min TTL) ─────────────
let _sectorCache: { data: any[]; ts: number } | null = null;
const SECTOR_CACHE_TTL_MS = 5 * 60 * 1000;

router.get(
	"/api/screener/stocks/:symbol/institutional-holders",
	async (req, res) => {
		try {
			const rawSymbol = req.params.symbol;
			const cleanSymbol = rawSymbol.toUpperCase().replace(/\.(NS|BO)$/i, "");

			// 1. Primary check: screener_institutional_holders table
			let rows: any[] = [];
			try {
				rows = await db
					.select()
					.from(screenerInstitutionalHolders)
					.where(eq(screenerInstitutionalHolders.symbol, cleanSymbol))
					.orderBy(desc(screenerInstitutionalHolders.dateReported))
					.limit(20);
			} catch {
				rows = [];
			}

			// 2. Domestic Institutional Investors Bridge: if table is empty, query Indian Mutual Funds holding this stock
			if (!rows || rows.length === 0) {
				const mfHoldings = await db
					.select({
						id: mfSchemeStockHoldings.id,
						symbol: mfSchemeStockHoldings.stockSymbol,
						holder: mutualFunds.schemeName,
						amcName: mutualFunds.fundHouse,
						weightPercent: mfSchemeStockHoldings.holdingPercentage,
						dateReported: mfSchemeStockHoldings.holdingDate,
						shares: sql`NULL`,
						change: sql`NULL`,
					})
					.from(mfSchemeStockHoldings)
					.innerJoin(mutualFunds, eq(mfSchemeStockHoldings.mfIsin, mutualFunds.isin))
					.where(
						sql`UPPER(${mfSchemeStockHoldings.stockSymbol}) = ${cleanSymbol}`
					)
					.orderBy(desc(sql`CAST(${mfSchemeStockHoldings.holdingPercentage} AS DECIMAL)`))
					.limit(25);

				if (mfHoldings && mfHoldings.length > 0) {
					return res.json({ data: mfHoldings, source: "amfi_mutual_funds" });
				}
			}

			res.json({ data: rows });
		} catch (err: any) {
			res.status(500).json({ error: err.message });
		}
	},
);

router.get("/api/screener/stocks/:symbol/insider-trades", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerInsiderTrades)
			.where(eq(screenerInsiderTrades.symbol, symbol))
			.orderBy(desc(screenerInsiderTrades.transactionDate))
			.limit(20);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/news", async (req, res) => {
	try {
		const symbol = req.params.symbol;
		const rows = await db
			.select()
			.from(screenerStockNews)
			.where(eq(screenerStockNews.symbol, symbol))
			.orderBy(desc(screenerStockNews.publishedDate))
			.limit(10);
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/stocks/:symbol/technicals", async (req, res) => {
	try {
		const symbol = req.params.symbol.toUpperCase().replace(/\.(NS|BO)$/i, "");

		// 1. Try screener_technical_indicators_latest
		try {
			const rows = await db
				.select()
				.from(screenerTechnicalIndicatorsLatest)
				.where(eq(screenerTechnicalIndicatorsLatest.symbol, symbol))
				.limit(1);

			if (rows && rows.length > 0) {
				return res.json({ data: rows });
			}
		} catch {
			// Proceed to fallback
		}

		// 2. Try screener_technical_indicators table
		try {
			const rows = await db
				.select()
				.from(screenerTechnicalIndicators)
				.where(eq(screenerTechnicalIndicators.symbol, symbol))
				.orderBy(desc(screenerTechnicalIndicators.date))
				.limit(1);

			if (rows && rows.length > 0) {
				return res.json({ data: rows });
			}
		} catch {
			// Proceed to dynamic derivation
		}

		// 3. Dynamic derivation from OHLCV price history
		const priceRows = await db
			.select()
			.from(screenerPriceHistory)
			.where(eq(screenerPriceHistory.symbol, symbol))
			.orderBy(desc(screenerPriceHistory.date))
			.limit(250);

		if (priceRows && priceRows.length > 0) {
			const sortedAsc = [...priceRows].reverse();
			const closes = sortedAsc.map(p => Number(p.close || p.adjClose || 0));
			const highs = sortedAsc.map(p => Number(p.high || p.close || 0));
			const lows = sortedAsc.map(p => Number(p.low || p.close || 0));

			const latestClose = closes[closes.length - 1] || 0;
			const sma20 = closes.length >= 20 ? closes.slice(-20).reduce((a, b) => a + b, 0) / 20 : latestClose;
			const sma50 = closes.length >= 50 ? closes.slice(-50).reduce((a, b) => a + b, 0) / 50 : latestClose;
			const sma200 = closes.length >= 200 ? closes.slice(-200).reduce((a, b) => a + b, 0) / 200 : latestClose;

			// Quick RSI 14
			let rsi14 = 50;
			if (closes.length >= 15) {
				let gains = 0, losses = 0;
				for (let i = closes.length - 14; i < closes.length; i++) {
					const diff = closes[i] - closes[i - 1];
					if (diff >= 0) gains += diff; else losses -= diff;
				}
				const rs = losses === 0 ? 100 : gains / losses;
				rsi14 = Math.round((100 - (100 / (1 + rs))) * 100) / 100;
			}

			const pivots = computePivotLevels(
				highs[highs.length - 1] || latestClose,
				lows[lows.length - 1] || latestClose,
				latestClose
			);

			const derivedData = {
				symbol,
				date: priceRows[0].date,
				close: latestClose,
				sma20: Math.round(sma20 * 100) / 100,
				sma50: Math.round(sma50 * 100) / 100,
				sma200: Math.round(sma200 * 100) / 100,
				rsi14,
				technicalRating: rsi14 > 60 ? "Buy" : rsi14 < 40 ? "Sell" : "Neutral",
				pivotClassic: pivots.classic.pivot,
				pivotClassicR1: pivots.classic.r1,
				pivotClassicS1: pivots.classic.s1,
				source: "dynamic_ohlcv_derivation"
			};

			return res.json({ data: [derivedData] });
		}

		res.json({ data: [] });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/calendar/earnings", async (req, res) => {
	try {
		const result = await db.execute(
			sql`SELECT * FROM screener_earnings_calendar ORDER BY date ASC LIMIT 100`,
		);
		res.json({ data: (result as any).rows || result });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/calendar/dividends", async (req, res) => {
	try {
		const result = await db.execute(
			sql`SELECT * FROM screener_dividend_calendar ORDER BY date ASC LIMIT 100`,
		);
		res.json({ data: (result as any).rows || result });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/calendar/splits", async (req, res) => {
	try {
		const result = await db.execute(
			sql`SELECT * FROM screener_split_calendar ORDER BY date ASC LIMIT 100`,
		);
		res.json({ data: (result as any).rows || result });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/calendar/ipos", async (req, res) => {
	try {
		let rows: any[] = [];
		try {
			const result = await db.execute(
				sql`SELECT * FROM screener_ipo_calendar ORDER BY date ASC LIMIT 100`,
			);
			rows = (result as any).rows || (Array.isArray(result) ? result : []);
		} catch {
			rows = [];
		}

		// Fallback: Bridge pre_ipo_companies
		if (!rows || rows.length === 0) {
			const preIpoRows = await db.execute(
				sql`
					SELECT 
						id,
						COALESCE(isin, cin, id) AS symbol,
						company_name AS company,
						COALESCE(proposed_exchange, 'NSE / BSE') AS exchange,
						COALESCE(TO_CHAR(expected_ipo_date, 'YYYY-MM-DD'), TO_CHAR(last_round_date, 'YYYY-MM-DD'), 'Upcoming') AS date,
						CASE 
							WHEN price_band_min IS NOT NULL AND price_band_max IS NOT NULL THEN '₹' || price_band_min || ' - ₹' || price_band_max
							ELSE 'TBD'
						END AS price_range,
						total_shares_on_offer AS shares,
						current_valuation AS market_cap,
						ipo_status AS actions
					FROM pre_ipo_companies
					WHERE company_name IS NOT NULL
					ORDER BY created_at DESC
					LIMIT 100
				`,
			);
			rows = (preIpoRows as any).rows || (Array.isArray(preIpoRows) ? preIpoRows : []);
		}

		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/calendar/economic", async (req, res) => {
	try {
		const result = await db.execute(
			sql`SELECT * FROM screener_economic_calendar ORDER BY date ASC LIMIT 100`,
		);
		res.json({ data: (result as any).rows || result });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/sector-performance", async (req, res) => {
	try {
		if (_sectorCache && Date.now() - _sectorCache.ts < SECTOR_CACHE_TTL_MS) {
			return res.json({ data: _sectorCache.data, cached: true });
		}

		let rows: any[] = [];
		try {
			const result = await db.execute(
				sql`SELECT * FROM screener_sector_performance ORDER BY date DESC, changes_percentage DESC LIMIT 50`,
			);
			rows = (result as any).rows || (Array.isArray(result) ? result : []);
		} catch {
			rows = [];
		}

		// Fallback: On-the-fly aggregation from active listed_stocks
		if (!rows || rows.length === 0) {
			const aggResult = await db.execute(
				sql`
					SELECT 
						sector,
						ROUND(AVG(CAST(day_change_percent AS DECIMAL)), 2) AS changes_percentage,
						COUNT(*)::integer AS stock_count,
						MAX(CAST(day_change_percent AS DECIMAL)) AS top_gain,
						MIN(CAST(day_change_percent AS DECIMAL)) AS top_loss,
						TO_CHAR(NOW(), 'YYYY-MM-DD') AS date
					FROM listed_stocks
					WHERE is_active = true 
					  AND sector IS NOT NULL 
					  AND TRIM(sector) != ''
					  AND day_change_percent IS NOT NULL
					GROUP BY sector
					ORDER BY changes_percentage DESC
				`,
			);
			rows = (aggResult as any).rows || (Array.isArray(aggResult) ? aggResult : []);
		}

		_sectorCache = { data: rows, ts: Date.now() };
		res.json({ data: rows });
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

router.get("/api/screener/sectors/multiples", async (_req, res) => {
	try {
		const multiplesMap = await valuationConeService.getSectorMultiples();
		const list = Array.from(multiplesMap.values());
		res.json({ success: true, data: list, total: list.length });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.post("/api/screener/admin/xbrl-ingest", async (req, res) => {
	try {
		const exchange = req.body.exchange || "ALL";
		const limit = req.body.limit ? Number(req.body.limit) : 30;
		const stats = await xbrlEarningsIngestionWorker.runIngestionPass({ exchange, limit });
		res.json({ success: true, data: stats });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.get("/api/benchmarks/:index/tri", async (req, res) => {
	try {
		const benchmark = req.params.index;
		const startDate = req.query.from as string | undefined;
		const endDate = req.query.to as string | undefined;
		const tri = await totalReturnIndexService.getBenchmarkTRI(benchmark, startDate, endDate);
		if (!tri) {
			return res.status(404).json({ success: false, error: `Benchmark TRI data not found for ${benchmark}` });
		}
		res.json({ success: true, data: tri });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.post("/api/benchmarks/:index/alpha-vs-tri", async (req, res) => {
	try {
		const benchmark = req.params.index;
		const portfolioCagr = Number(req.body.portfolioCagr);
		if (Number.isNaN(portfolioCagr)) {
			return res.status(400).json({ success: false, error: "portfolioCagr must be a valid number" });
		}
		const tri = await totalReturnIndexService.getBenchmarkTRI(benchmark);
		if (!tri) {
			return res.status(404).json({ success: false, error: `Benchmark TRI data not found for ${benchmark}` });
		}
		const comparison = totalReturnIndexService.calculateAlphaVsTri(portfolioCagr, tri);
		res.json({ success: true, data: comparison });
	} catch (err: any) {
		res.status(500).json({ success: false, error: err.message });
	}
});

router.post("/api/screener/admin/enrich/bootstrap", async (req, res) => {
	try {
		const { bootstrapScreenerMetrics } = await import("../services/screener/screener-enrichment-engine");
		const limit = req.body.limit ? Number(req.body.limit) : 5000;
		const symbols = Array.isArray(req.body.symbols) ? req.body.symbols : undefined;

		const result = await bootstrapScreenerMetrics({ limit, symbols });
		invalidateDistributionCache();

		res.json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), engine: "fintekpro-native-math-v1.0" },
		});
	} catch (err: any) {
		res.status(500).json({ error_code: "BOOTSTRAP_ERROR", message: err.message, retryable: true });
	}
});

router.post("/api/screener/admin/enrich/gemini", async (req, res) => {
	try {
		const { runGeminiScreenerEnrichment } = await import("../services/screener/gemini-screener-enrichment");
		const limit = req.body.limit ? Number(req.body.limit) : 50;
		const symbols = Array.isArray(req.body.symbols) ? req.body.symbols : undefined;

		const result = await runGeminiScreenerEnrichment({ limit, symbols });
		invalidateDistributionCache();

		res.json({
			success: true,
			data: result,
			meta: { timestamp: new Date().toISOString(), engine: "FASP-EV-v1.0" },
		});
	} catch (err: any) {
		res.status(500).json({ error_code: "GEMINI_ENRICH_ERROR", message: err.message, retryable: true });
	}
});

/**
 * POST /api/screener/basket/backtest
 * Executes deterministic multi-asset basket backtesting for Screener selections and Compare baskets.
 */
router.post("/api/screener/basket/backtest", async (req, res) => {
	const t0 = Date.now();
	const userId = (req as any).user?.id || "anonymous";
	try {
		const {
			strategyName,
			constituents,
			period = "3Y",
			mode = "lumpsum",
			initialAmount = 1_000_000,
			monthlySipAmount = 25_000,
			rebalanceFrequency = "quarterly",
			benchmarkCode = "NIFTY50",
		} = req.body || {};

		if (!Array.isArray(constituents) || constituents.length === 0 || constituents.length > 25) {
			return res.status(400).json({
				success: false,
				error_code: "INVALID_BASKET_CONSTITUENTS",
				message: "Provide between 1 and 25 constituents to run a basket backtest.",
				retryable: false,
			});
		}

		const normalized: BacktestConstituent[] = constituents.map((c: any, idx: number) => ({
			symbol: String(c.symbol || c.schemeCode || c.isin || `ITEM_${idx + 1}`).trim().toUpperCase(),
			name: String(c.name || c.symbol || `Holding ${idx + 1}`).trim(),
			isin: c.isin ? String(c.isin) : undefined,
			schemeCode: c.schemeCode ? String(c.schemeCode) : undefined,
			type: c.type || "stock",
			assetClass: c.assetClass || (c.type === "debt" ? "debt" : c.type === "gold" ? "gold" : "equity"),
			weight: Number(c.weight) > 0 ? Number(c.weight) : 100 / constituents.length,
		}));

		const totalWeight = normalized.reduce((s, c) => s + c.weight, 0);
		if (totalWeight <= 0) {
			return res.status(400).json({
				success: false,
				error_code: "INVALID_WEIGHTS",
				message: "Constituent weights must sum to a positive value.",
				retryable: false,
			});
		}
		const scaled = normalized.map((c) => ({
			...c,
			weight: Number(((c.weight / totalWeight) * 100).toFixed(2)),
		}));

		const report = await portfolioBacktestService.executeBacktest(
			strategyName || `Screener Basket (${scaled.map((c) => c.symbol).slice(0, 4).join(", ")})`,
			scaled,
			{
				period,
				mode,
				initialAmount: Number(initialAmount) || 1_000_000,
				monthlySipAmount: Number(monthlySipAmount) || 25_000,
				rebalanceFrequency,
				benchmarkCode,
				userId: userId === "anonymous" ? undefined : userId,
			},
		);

		console.log(JSON.stringify({
			event: "SCREENER_BASKET_BACKTEST",
			user_id: userId,
			constituents_count: scaled.length,
			period,
			mode,
			latency_ms: Date.now() - t0,
			status: "success",
		}));

		return res.json({
			success: true,
			data: report,
			meta: {
				timestamp: report.calculationTimestamp,
				version: report.engineVersion,
				decision_support_only: true,
			},
		});
	} catch (err: any) {
		console.error(JSON.stringify({
			event: "SCREENER_BASKET_BACKTEST_ERROR",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "error",
			error: err?.message,
		}));
		return res.status(500).json({
			success: false,
			error_code: "BASKET_BACKTEST_FAILED",
			message: err?.message || "Failed to execute screener basket backtest",
			retryable: true,
		});
	}
});

export default router;
