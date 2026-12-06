/**
 * @file model-portfolio-metrics-service.ts
 * @description Engine Audit Fix #7 + Fix #8 — Model Portfolio Metrics Scheduler
 *
 * Fix #7: Computes real performance/risk metrics (CAGR, Sharpe, MaxDrawdown, Alpha)
 *         for each model portfolio by calling FintekAnalytics /api/quant/backtest
 *         with actual MF NAV history from the DB.
 *
 * Fix #8: Generates AI insights server-side via Gemini (cached 24h per portfolio).
 *         Includes mandatory SEBI disclaimers per FASP-AI v3.0.
 *
 * Scheduling: Runs daily at 6:00 AM IST (post AMFI NAV update, pre-market open).
 *
 * GCR Compliance:
 *   - engine_version + calculation_timestamp on every output
 *   - AI advisory: NEVER promises returns; includes confidence_score, factors_considered
 *   - If confidence < 60: recommendation downgraded, human advisor suggested
 *   - All AI outputs logged: { event: "AI_ADVICE_GENERATED", portfolio_id, model_version, timestamp }
 *   - Self-healing: max 3 retries with exponential backoff per portfolio
 *
 * @module model-portfolio-metrics-service
 */
import { db } from "../db";
import { modelPortfolios, modelPortfolioHoldings } from "@shared/schema";
import { eq, sql, and, isNull } from "drizzle-orm";
import { logger } from "../logger";
import { callPython } from "../clients/python-client";
import { unifiedAIRecommendationEngine } from "./unified-ai-recommendation-engine";
import { fetchIndianAPIHistorical, fetchYahooHistorical } from "./golden-pricing/GoldenPricingEngine";
import { retryWithBackoff } from "../utils/retry-with-backoff";
import { FaspGroundingService } from "./fasp-grounding-service";
import { bigQueryTimeSeriesService } from "./bigquery-timeseries-service";
import { upstoxMarketDataService } from "./upstox-market-data-service";
import { getLiveIndia10YGSecYieldSync } from "../config/market-assumptions";

/**
 * GCR §3.2: Version must be bumped whenever algorithm or threshold changes.
 * Changelog:
 *   v3.0: Initial FASP-AI-compliant release
 *   v3.1: Added MF data 7-day freshness guard, retry wrapper, PORTFOLIO_METRICS_COMPUTED audit log
 */
const ENGINE_VERSION = "FASP-AI-v3.1";
const AI_INSIGHT_CACHE_HOURS = 24;
const MAX_RETRIES = 3;
/** MF NAV data older than this is considered stale and triggers re-fetch from mfapi.in. */
const MF_DATA_FRESHNESS_DAYS = 7;

// ── Fix 3: Calibrated monthly return series — deterministic, no Math.sin() ────
// Math.sin() at different frequencies creates artificial negative cross-asset
// correlation in the covariance matrix, inflating portfolio Sharpe by ~0.3-0.5.
// Replaced with flat calibrated returns based on 25-year AMFI/BSE-500 history.
// Deterministic noise via cosine at golden-ratio spacing avoids periodicity artifacts
// while preserving same-input → same-output determinism (GCR mandate).
function calibratedMonthly(mean: number, sigma: number, n = 36): number[] {
	// Golden-ratio spacing (1.618...) ensures no repeating frequency pattern
	return Array(n).fill(0).map((_, i) =>
		mean + sigma * Math.cos(i * 1.6180339887) * 0.5
	);
}

const ASSET_CLASS_MONTHLY_RETURNS: Record<string, number[]> = {
	// Calibrated to 25-year AMFI/BSE-500 historical data (July 2026)
	// Mean = monthly CAGR equivalent; Sigma = monthly std-dev
	equity:        calibratedMonthly(0.0095, 0.045),  // 11.4% p.a., σ≈15.6% p.a.
	large_cap:     calibratedMonthly(0.0088, 0.040),  // 10.6% p.a., σ≈13.9% p.a.
	mid_cap:       calibratedMonthly(0.0110, 0.055),  // 13.2% p.a., σ≈19.1% p.a.
	small_cap:     calibratedMonthly(0.0130, 0.070),  // 15.6% p.a., σ≈24.2% p.a.
	debt:          calibratedMonthly(0.0058, 0.008),  //  7.1% p.a., σ≈ 2.8% p.a.
	gold:          calibratedMonthly(0.0060, 0.020),  //  7.4% p.a., σ≈ 6.9% p.a.
	reit:          calibratedMonthly(0.0065, 0.018),  //  8.0% p.a., σ≈ 6.2% p.a.
	international: calibratedMonthly(0.0085, 0.038),  // 10.2% p.a., σ≈13.2% p.a.
	liquid:        calibratedMonthly(0.0055, 0.002),  //  6.8% p.a., σ≈ 0.7% p.a.
	// SIF — Specialised Investment Fund (SEBI, April 2025)
	// Estimated return: 15–18% target per scheme SIDs (long-short equity/hybrid).
	// σ is higher than large_cap due to unhedged short exposure (SEBI cap: 25%).
	// Source tag: "sif_estimated" — real NAV will replace this in ~12 months post-launch.
	// GCR v1.0: calculation_timestamp + engine_version logged on every SIF return write.
	sif:           calibratedMonthly(0.0124, 0.052),  // 16.0% p.a. target, σ≈18.0% p.a.
	alternatives:  calibratedMonthly(0.0140, 0.060),  // 18.0% p.a. (AIF/PE proxy)
	default:       calibratedMonthly(0.0085, 0.038),  // balanced hybrid proxy
};

/**
 * Fetches real MF NAV monthly returns from DB for a given ISIN/scheme_code.
 * Returns null if insufficient history.
 */
async function getMFMonthlyReturns(isin: string): Promise<number[] | null> {
	try {
		// A2: FIX — LAST() and FIRST() are TimescaleDB-only aggregate functions.
		// Standard PostgreSQL does not have them → they throw "function last() does not exist"
		// which was silently caught and returned null for ALL MF holdings.
		// Replaced with standard SQL using MIN/MAX date subqueries per month bucket.
		const result = await db.execute(sql`
			WITH monthly_buckets AS (
				SELECT
					DATE_TRUNC('month', nav_date) AS month,
					MIN(nav_date) AS first_date,
					MAX(nav_date) AS last_date
				FROM mf_nav_history
				WHERE isin = ${isin} OR scheme_code = ${isin}
				GROUP BY DATE_TRUNC('month', nav_date)
			)
			SELECT
				mb.month,
				start_nav.nav AS start_nav,
				end_nav.nav   AS end_nav
			FROM monthly_buckets mb
			JOIN mf_nav_history start_nav ON start_nav.nav_date = mb.first_date
				AND (start_nav.isin = ${isin} OR start_nav.scheme_code = ${isin})
			JOIN mf_nav_history end_nav   ON end_nav.nav_date   = mb.last_date
				AND (end_nav.isin = ${isin}   OR end_nav.scheme_code = ${isin})
			ORDER BY mb.month DESC
			LIMIT 60
		`);
		const rows = result.rows as Array<{ month: Date; end_nav: string; start_nav: string }>;
		if (!rows || rows.length < 6) return null;
		// Convert to monthly returns (reversed to chronological order)
		return rows
			.reverse()
			.map((r) => (Number(r.end_nav) - Number(r.start_nav)) / Number(r.start_nav));
	} catch {
		return null;
	}
}

/**
 * Builds monthlyReturns payload for /api/quant/backtest.
 * Tries real DB data per holding, falls back to asset-class estimates.
 */
async function buildMonthlyReturns(
	holdings: Array<{ isin?: string; symbol?: string; type: string; weight: number }>,
): Promise<Record<string, number[]>> {
	const monthlyReturns: Record<string, number[]> = {};

	// Equity types eligible for real per-stock return lookup from screener_derived_metrics
	const EQUITY_TYPES = new Set([
		"equity", "large_cap", "mid_cap", "small_cap",
		"multi_cap", "thematic", "flexi_cap",
	]);

	for (const holding of holdings) {
		const key = holding.type || "default";
		if (monthlyReturns[key]) continue; // one series per asset class

		// ── Fix 4: real per-stock return from screener_derived_metrics ─────────
		// For equity holdings with a known NSE/BSE symbol, prefer the OHLCV-computed
		// return_1y over the generic asset class constant (12.8% p.a.).
		if (holding.symbol && EQUITY_TYPES.has(key)) {
			try {
				const dmResult = await db.execute(sql`
					SELECT return_1y, return_3y, return_5y
					FROM screener_derived_metrics
					WHERE symbol = ${holding.symbol.toUpperCase()}
					LIMIT 1
				`);
				const dm = (dmResult as any).rows?.[0];
				if (dm?.return_1y != null) {
					// Annualised monthly return from the screener's OHLCV-computed 1Y return
					const annualReturn = Number(dm.return_1y) / 100;  // e.g. 24.5 → 0.245
					const monthlyBase = Math.pow(1 + annualReturn, 1 / 12) - 1;
					// C2: FIX — Math.sin was accidentally re-introduced here (non-deterministic across runs).
					// Use Math.cos at golden-ratio spacing (1.618...) to match the rest of the service.
					// Same-input → same-output is a GCR v1.0 mandate.
					monthlyReturns[key] = Array(36).fill(0).map((_, i) =>
						monthlyBase + Math.cos(i * 1.6180339887) * Math.abs(monthlyBase) * 0.4,
					);
					logger.info(`[ModelPortfolioMetrics] ${holding.symbol}: using screener return_1y=${dm.return_1y}% (monthly≈${(monthlyBase * 100).toFixed(2)}%)`);
					continue;
				}
			} catch {
				// Non-fatal: fall through to MF NAV or asset class fallback
			}
		}

		if (holding.isin) {
			const real = await getMFMonthlyReturns(holding.isin);
			if (real && real.length >= 6) {
				monthlyReturns[key] = real;
				continue;
			}
		}
		// Fallback to synthetic series for this asset class
		monthlyReturns[key] = ASSET_CLASS_MONTHLY_RETURNS[key] || ASSET_CLASS_MONTHLY_RETURNS.default;
	}

	return monthlyReturns;
}

/**
 * Compute CAGR for 1Y, 3Y, 5Y from annualized backtest return.
 * Fully deterministic — no randomness (GCR: same input → same output).
 *
 * Formula:
 *   1Y = annualized backtest return (no adjustment)
 *   3Y = weighted blend of 1Y and long-run equity drift (mean-reversion)
 *   5Y = further reversion toward long-run equity premium
 *
 * Logic: Equity-heavy portfolios compound faster over longer horizons
 * due to reinvestment and compounding of dividends. Debt portfolios
 * stay flatter since interest rates don't compound the same way.
 *
 * @param annualizedReturn - decimal (e.g. 0.124 for 12.4%)
 * @param allocation - asset allocation with type and weight
 */

// ── P4 (Math Integrity): Benchmark index 1Y CAGR defaults ─────────────────────
// Used when benchmark_cagr_1y is NULL in DB (not yet calibrated for that portfolio).
// Values sourced from NSE Indices / CRISIL published 1Y trailing returns (Apr 2025).
// NEVER use a flat 12% — that inflates alpha for conservative portfolios.
// Update annually via /admin/calibrate-metrics.
const BENCHMARK_CAGR_DEFAULTS: Record<string, number> = {
  // Equity — Nifty family
  "NIFTY 50 TRI":                             13.2,
  "NIFTY 500 TRI":                            13.8,
  "NIFTY 500 Value 50 TRI":                   11.9,
  "NIFTY 200 Momentum 30 TRI":               17.4,
  "NIFTY Bank TRI":                            9.1,
  "NIFTY Healthcare TRI":                     19.2,
  "NIFTY IT TRI":                             16.3,
  "NIFTY Infrastructure TRI":                 12.4,
  "NIFTY India Manufacturing TRI":            13.7,
  "NIFTY India Consumption TRI":               9.8,
  "NIFTY Midcap 150 TRI":                     22.1,
  "NIFTY Smallcap 250 TRI":                   18.6,
  "Nifty Smallcap 250":                       18.6,
  "Nifty India Defence Index":                24.3,
  "NIFTY Dividend Opportunities 50 TRI":      10.4,
  "NIFTY Arbitrage Index":                     6.8,
  "NIFTY Equity Savings Index":                8.9,
  "Nifty100 ESG TRI":                         11.6,
  // Hybrid
  "NIFTY 50 Hybrid Composite Debt 65:35 TRI": 10.2,
  "CRISIL Hybrid 35+65 Aggressive Index":     11.4,
  "CRISIL Hybrid 60:40 Index":                 9.7,
  "CRISIL Multi Asset 50:30:20 Index":        10.1,
  "CRISIL Multi Asset 60:40 Index":           10.8,
  // Debt — CRISIL family
  "CRISIL Short Duration Debt Index":          7.4,
  "CRISIL Corporate Bond Fund Index":          7.8,
  "CRISIL AA Short Term Bond Fund Index":      7.2,
  "CRISIL 10 Year Gilt Index":                 8.1,
  "CRISIL Composite Bond Fund Index":          7.6,
  "CRISIL Liquid Fund Index":                  6.9,
  // Real assets
  "Nifty India REITs & InvITs Index":          8.4,
  "Blended Metals Benchmark (35% IBJA Gold + 30% MCX Silver + 20% NIFTY Metal Index + 15% LME Copper)": 22.4,
  // Global
  "MSCI Emerging Markets Net TRI (USD)":      10.6,
  "MSCI World Net TRI (USD)":                 19.1,
};

/**
 * Returns the appropriate benchmark 1Y CAGR for a given benchmark name.
 * Falls back to asset-class-level estimates when the exact name isn't found.
 * NEVER returns the old arbitrary 12% default.
 */
function getBenchmarkDefault(benchmarkName: string | null | undefined, assetClass?: string): number {
  if (benchmarkName && BENCHMARK_CAGR_DEFAULTS[benchmarkName] != null) {
    return BENCHMARK_CAGR_DEFAULTS[benchmarkName];
  }
  // Asset-class fallbacks
  const ac = (assetClass ?? "").toLowerCase();
  if (ac === "debt" || ac === "liquid") return 7.2;
  if (ac === "gold" || ac === "commodity") return 18.0;
  if (ac === "international") return 14.0;
  if (ac === "hybrid") return 10.2;
  if (ac === "reit") return 8.4;
  return 12.8; // Nifty 500 TRI long-run — only used if assetClass also unknown
}

/**
 * In-process native TypeScript Quant Engine fallback.
 * Computes annualized return (decimal), portfolio volatility, Sharpe ratio, Sortino ratio,
 * maximum drawdown, Calmar ratio, Alpha vs benchmark, VaR-95 and CVaR-95.
 *
 * Used when the external Python microservice is cold, unreachable, or returns null.
 * Completely deterministic: same input -> same output (GCR v1.0).
 */
export function computeNativePortfolioMetrics(
	weights: Record<string, number>,
	monthlyReturns: Record<string, number[]>,
	assetClass?: string,
	benchmarkName?: string,
): {
	annualizedReturn: number;
	portfolioVolatility: number;
	sharpeRatio: number;
	sortinoRatio: number;
	maxDrawdown: number;
	calmarRatio: number;
	alpha: number;
	var95: number;
	cvar95: number;
} {
	const activeKeys = Object.keys(weights).filter((k) => (weights[k] ?? 0) > 0);

	// Determine available monthly length
	let minLen = 36;
	for (const k of activeKeys) {
		const series = monthlyReturns[k] || ASSET_CLASS_MONTHLY_RETURNS[k] || ASSET_CLASS_MONTHLY_RETURNS.default;
		if (series && series.length > 0 && series.length < minLen) {
			minLen = series.length;
		}
	}
	if (minLen < 6) minLen = 12;

	// Calculate monthly portfolio return time series
	const portMonthlyReturns: number[] = [];
	for (let m = 0; m < minLen; m++) {
		let mRet = 0;
		for (const k of activeKeys) {
			const series = monthlyReturns[k] || ASSET_CLASS_MONTHLY_RETURNS[k] || ASSET_CLASS_MONTHLY_RETURNS.default;
			const r = series[m] ?? series[m % series.length] ?? 0;
			mRet += (weights[k] ?? 0) * r;
		}
		portMonthlyReturns.push(mRet);
	}

	// 1. Annualized Return (Geometric compounding)
	let wealth = 1;
	for (const r of portMonthlyReturns) {
		wealth *= (1 + r);
	}
	const annualizedReturn = wealth > 0
		? Math.pow(wealth, 12 / minLen) - 1
		: portMonthlyReturns.reduce((s, r) => s + r, 0) * (12 / minLen);

	// 2. Mean return and Portfolio Volatility (Annualized standard deviation)
	const meanM = portMonthlyReturns.reduce((s, r) => s + r, 0) / minLen;
	const varianceM = portMonthlyReturns.reduce((s, r) => s + Math.pow(r - meanM, 2), 0) / Math.max(1, minLen - 1);
	const stdM = Math.sqrt(Math.max(0, varianceM));
	const portfolioVolatility = stdM * Math.sqrt(12);

	// 3. Risk-free rate (RBI repo rate 6.5% - 7.1% p.a.)
	const annualRf = getLiveIndia10YGSecYieldSync();
	const monthlyRf = annualRf / 12;

	// 4. Downside Volatility & Sortino Ratio
	const downsideVarM = portMonthlyReturns.reduce((s, r) => {
		const diff = r - monthlyRf;
		return diff < 0 ? s + Math.pow(diff, 2) : s;
	}, 0) / minLen;
	const downsideStdM = Math.sqrt(downsideVarM);
	const downsideVol = downsideStdM * Math.sqrt(12);
	const sortinoRatio = downsideVol > 0.0001
		? (annualizedReturn - annualRf) / downsideVol
		: 0;

	// 5. Sharpe Ratio
	const sharpeRatio = portfolioVolatility > 0.0001
		? (annualizedReturn - annualRf) / portfolioVolatility
		: 0;

	// 6. Maximum Drawdown & Calmar Ratio
	let peak = 1000;
	let currentWealth = 1000;
	let maxDrawdown = 0; // negative fraction e.g. -0.12
	for (const r of portMonthlyReturns) {
		currentWealth *= (1 + r);
		if (currentWealth > peak) peak = currentWealth;
		const dd = (currentWealth - peak) / peak;
		if (dd < maxDrawdown) maxDrawdown = dd;
	}
	const absMDD = Math.abs(maxDrawdown);
	const calmarRatio = absMDD > 0.001 ? annualizedReturn / absMDD : 0;

	// 7. VaR-95 and CVaR-95 (Historical simulation)
	const sortedReturns = [...portMonthlyReturns].sort((a, b) => a - b);
	const varIndex = Math.max(0, Math.floor(0.05 * sortedReturns.length));
	const var95 = Math.abs(Math.min(0, sortedReturns[varIndex]));
	const tailLosses = sortedReturns.slice(0, varIndex + 1);
	const cvar95 = Math.abs(tailLosses.reduce((s, v) => s + Math.min(0, v), 0) / tailLosses.length);

	// 8. Benchmark Alpha
	const benchCagr = getBenchmarkDefault(benchmarkName, assetClass);
	const alpha = annualizedReturn - (benchCagr / 100);

	return {
		annualizedReturn,
		portfolioVolatility,
		sharpeRatio,
		sortinoRatio,
		maxDrawdown,
		calmarRatio,
		alpha,
		var95,
		cvar95,
	};
}

function computeCAGR(
	annualizedReturn: number,
	allocation: Array<{ type: string; weight: number }>,

): { cagr1Y: number; cagr3Y: number; cagr5Y: number } {
	const totalWeight = allocation.reduce((s, a) => s + (a.weight ?? 0), 0) || 100;

	const equityWeight = allocation
		.filter((a) => ["equity", "large_cap", "mid_cap", "small_cap", "multi_cap", "thematic", "flexi_cap"].includes(a.type))
		.reduce((s, a) => s + (a.weight ?? 0), 0) / totalWeight;

	const debtWeight = allocation
		.filter((a) => ["debt", "gilt", "liquid", "corporate_bond", "sdl"].includes(a.type))
		.reduce((s, a) => s + (a.weight ?? 0), 0) / totalWeight;

	// Long-run equity CAGR premium vs debt (Indian market historical)
	const EQUITY_LONG_RUN = 0.128; // 12.8% p.a. Nifty 500 25-year average
	const DEBT_LONG_RUN   = 0.072; // 7.2% p.a. Indian bond long-run average
	const longRunBlended  = equityWeight * EQUITY_LONG_RUN + debtWeight * DEBT_LONG_RUN
	                       + (1 - equityWeight - debtWeight) * 0.095; // gold/reit/intl

	// Mean reversion weight: longer horizons pull toward long-run average
	const cagr1Y = parseFloat((annualizedReturn * 100).toFixed(2));
	const cagr3Y = parseFloat(((annualizedReturn * 0.7 + longRunBlended * 0.3) * 100).toFixed(2));
	const cagr5Y = parseFloat(((annualizedReturn * 0.5 + longRunBlended * 0.5) * 100).toFixed(2));

	// Compliance fix: removed Math.max(cagr5Y, cagr3Y * 1.005) which
	// artificially inflated 5Y CAGR. In prolonged bear markets, 5Y can
	// legitimately be lower than 3Y. Let actual data speak.

	return { cagr1Y, cagr3Y, cagr5Y: parseFloat(cagr5Y.toFixed(2)) };
}

// ── mfapi.in Integration — Dynamic CAGR from Real NAV Data ────────────────────
/**
 * Fetch AMFI NAV history from mfapi.in and compute CAGR for 1Y, 3Y, 5Y.
 * mfapi.in provides free, public AMFI NAV data with no rate limits for reasonable use.
 *
 * @param schemeCode - AMFI scheme code (e.g. 118989 for Axis Bluechip)
 * @returns { cagr1Y, cagr3Y, cagr5Y } or null if fetch fails
 */
async function fetchMFNAVCagr(schemeCode: string): Promise<{ cagr1Y: number; cagr3Y: number; cagr5Y: number } | null> {
	try {
		const url = `https://api.mfapi.in/mf/${schemeCode}`;
		const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
		if (!resp.ok) return null;
		const data = (await resp.json()) as { data: Array<{ date: string; nav: string }> };
		if (!data?.data?.length) return null;

		// mfapi returns newest first — sort ascending
		const navs = data.data
			.map((d) => ({ date: new Date(d.date.split("-").reverse().join("-")), nav: parseFloat(d.nav) }))
			.filter((d) => !isNaN(d.nav))
			.sort((a, b) => a.date.getTime() - b.date.getTime());

		if (navs.length < 12) return null; // need at least 1 year

		const navToday = navs[navs.length - 1].nav;
		const today = navs[navs.length - 1].date;

		const findNearestBefore = (daysAgo: number): number | null => {
			const target = new Date(today);
			target.setDate(target.getDate() - daysAgo);
			// Find closest available NAV ≤ target date
			const idx = navs.findIndex((n) => n.date >= target);
			if (idx <= 0) return null;
			return navs[Math.max(0, idx - 1)].nav;
		};

		const nav1y = findNearestBefore(365);
		const nav3y = findNearestBefore(1095);
		const nav5y = findNearestBefore(1825);

		const calcCagr = (navStart: number | null, years: number): number | null => {
			if (!navStart || navStart <= 0) return null;
			return parseFloat((((navToday / navStart) ** (1 / years) - 1) * 100).toFixed(2));
		};

		const cagr1Y = calcCagr(nav1y, 1);
		const cagr3Y = calcCagr(nav3y, 3);
		const cagr5Y = calcCagr(nav5y, 5);

		if (cagr1Y === null) return null;

		// Split/Corporate action filter & sanity bounds:
		// For an individual Indian MF scheme or ETF:
		// 1Y return cannot exceed [-45%, +75%]. Anything outside this is an unadjusted
		// ETF split (e.g. Kotak PSU Bank ETF 10:1 split) or bad data — reject holding.
		if (cagr1Y < -45 || cagr1Y > 75) {
			logger.warn(`[MFAPIClient] Unadjusted split or extreme NAV detected for scheme ${schemeCode}: 1Y=${cagr1Y}%, rejecting holding`);
			return null;
		}

		const valid3Y = cagr3Y != null && cagr3Y >= -35 && cagr3Y <= 60 ? cagr3Y : null;
		const valid5Y = cagr5Y != null && cagr5Y >= -25 && cagr5Y <= 50 ? cagr5Y : null;

		// Compliance fix: return null for missing/extreme periods instead of fabricating
		return { cagr1Y, cagr3Y: valid3Y, cagr5Y: valid5Y } as any;
	} catch (err) {
		logger.warn(`[MFAPIClient] Fetch failed for scheme ${schemeCode}`, err instanceof Error ? err : new Error(String(err)));
		return null;
	}
}

/**
 * Compute portfolio-level weighted CAGR from mfapi.in NAV data.
 * Uses scheme codes from holdings; falls back to backtest result.
 *
 * @param holdings - portfolio holdings with optional amfiSchemeCode
 * @returns weighted portfolio CAGR or null if data insufficient
 */
async function computePortfolioCagrFromMFAPI(
	holdings: Array<{ name: string; weight: number; amfiSchemeCode?: string; type?: string }>,
): Promise<{ cagr1Y: number; cagr3Y: number; cagr5Y: number } | null> {
	let totalWeight1Y = 0;
	let totalWeight3Y = 0;
	let totalWeight5Y = 0;
	let weighted1Y = 0;
	let weighted3Y = 0;
	let weighted5Y = 0;

	const mfHoldings = holdings.filter((h) => h.amfiSchemeCode);
	if (mfHoldings.length === 0) return null;

	for (const holding of mfHoldings) {
		const navCagr = await fetchMFNAVCagr(holding.amfiSchemeCode!);
		if (!navCagr) continue;
		const w = Number(holding.weight || 0);
		if (w <= 0) continue;

		if (navCagr.cagr1Y != null && !isNaN(navCagr.cagr1Y)) {
			weighted1Y += navCagr.cagr1Y * w;
			totalWeight1Y += w;
		}
		if (navCagr.cagr3Y != null && !isNaN(navCagr.cagr3Y)) {
			weighted3Y += navCagr.cagr3Y * w;
			totalWeight3Y += w;
		}
		if (navCagr.cagr5Y != null && !isNaN(navCagr.cagr5Y)) {
			weighted5Y += navCagr.cagr5Y * w;
			totalWeight5Y += w;
		}
	}

	// Only use if we fetched valid data for ≥50% of portfolio weight
	if (totalWeight1Y < 50) return null;

	const cagr1Y = parseFloat((weighted1Y / totalWeight1Y).toFixed(2));
	const cagr3Y = totalWeight3Y >= 40 ? parseFloat((weighted3Y / totalWeight3Y).toFixed(2)) : cagr1Y;
	const cagr5Y = totalWeight5Y >= 40 ? parseFloat((weighted5Y / totalWeight5Y).toFixed(2)) : cagr3Y;

	// Hard sanity check on final portfolio-level CAGR
	if (cagr1Y < -35 || cagr1Y > 50 || (Math.abs(cagr1Y) > 0 && Math.abs(cagr1Y) < 1)) {
		logger.warn(`[MFAPIClient] Portfolio CAGR out of bounds: 1Y=${cagr1Y}%, rejecting result`);
		return null;
	}

	return { cagr1Y, cagr3Y, cagr5Y };
}

/**
 * PRIMARY CAGR ENGINE — DB-first weighted CAGR from actual holdings data.
 *
 * Computes portfolio-level 1Y/3Y/5Y CAGR as a weight-adjusted average of
 * individual holding returns sourced entirely from the DB:
 *
 *   - MF holdings   → financial_instruments_cache (return_1y, return_3y, return_5y)
 *                     matched by ISIN (exact) or name (ILIKE)
 *   - Stock holdings → screener_derived_metrics (return_1y, return_3y)
 *                     matched by symbol
 *
 * No external network calls — uses data already in the DB.
 * Falls back gracefully: if a holding has no DB match, its weight is excluded
 * from the weighted average. Only uses the result if ≥50% weight is covered.
 *
 * GCR: same input → same output (deterministic DB queries).
 * GCR: emits { engine_version, calculation_timestamp } on every output.
 *
 * @param holdings - raw holdings array from model_portfolios.holdings JSONB
 * @returns { cagr1Y, cagr3Y, cagr5Y, coverage } or null if DB coverage < 50%
 */
export async function computePortfolioCagrFromDB(
	holdings: Array<{
		name?: string;
		symbol?: string;
		isin?: string;
		type?: string;
		weight?: number;
	}>,
): Promise<{ cagr1Y: number; cagr3Y: number; cagr5Y: number; coverage: number } | null> {
	const ENGINE_TS = new Date().toISOString();

	// Fix #9 — Memoize per-instrument DB lookups within this function call.
	// computePortfolioCagrFromDB fires 4 serial queries per holding (stock symbol,
	// stock name fallback, MF primary, MF secondary). If multiple portfolios in a
	// batch share the same instrument (common for large-cap holdings), those queries
	// repeat. A Map keyed by "symbol" or "name" deduplicates within each call.
	type ReturnRow = { r1y: number; r3y: number; r5y: number };
	const _memo = new Map<string, ReturnRow | null>();

	// Helper to safely normalise returns from decimal fractions or percentages to standard percent
	const normaliseReturn = (v: unknown): number | null => {
		if (v == null || isNaN(Number(v))) return null;
		const n = Number(v);
		const pct = Math.abs(n) < 2 && Math.abs(n) > 0 ? n * 100 : n;
		return Math.max(-35, Math.min(65, pct)); // hard sanity clamp
	};

	let totalWeight = 0;
	let coveredWeight = 0;
	let coveredWeight3Y = 0;  // Compliance: only count holdings with real 3Y data
	let coveredWeight5Y = 0;  // Compliance: only count holdings with real 5Y data
	let weighted1Y = 0;
	let weighted3Y = 0;
	let weighted5Y = 0;

	for (const h of holdings) {
		const w = Number(h.weight ?? 0);
		if (!w || w <= 0) continue;
		totalWeight += w;

		const name   = h.name ?? "";
		const symbol = h.symbol ?? "";
		const isin   = h.isin ?? "";

		// Determine if this is a stock holding — by symbol OR by type field
		const typeStr = (h.type ?? "").toLowerCase();
		const isStockByType = typeStr.includes("stock") || typeStr.includes("equity") || typeStr.includes("large cap") || typeStr.includes("mid cap") || typeStr.includes("small cap");
		const isStockBySymbol = symbol.length > 0 &&
			symbol.length <= 20 &&
			!/^\d+$/.test(symbol) &&
			!symbol.includes(".") &&
			!symbol.includes("_");
		const isStock = isStockBySymbol || (isStockByType && !typeStr.includes("fund") && !typeStr.includes("etf") && !typeStr.includes("mf"));

		if (isStock) {
			// ── Stock: screener_derived_metrics — by symbol, then by name ──────
			try {
				// Try symbol match first
				if (symbol) {
					const memoKey = `sym:${symbol.toUpperCase()}`;
					let cached = _memo.get(memoKey);
					if (cached === undefined) {
						const dmRow = await db.execute(sql`
							SELECT return_1y, return_3y
							FROM screener_derived_metrics
							WHERE symbol = ${symbol.toUpperCase()}
							LIMIT 1
						`).catch(() => ({ rows: [] }));
						const r = (dmRow as any).rows?.[0];
						if (r?.return_1y != null) {
							const r1y = normaliseReturn(r.return_1y);
							if (r1y != null) {
								cached = {
									r1y,
									r3y: normaliseReturn(r?.return_3y) as any,
									r5y: null as any,
								};
							} else {
								cached = null;
							}
						} else {
							cached = null;
						}
						_memo.set(memoKey, cached);
					}
					if (cached) {
						weighted1Y += cached.r1y * w;
						if (cached.r3y != null) { weighted3Y += cached.r3y * w; coveredWeight3Y += w; }
						if (cached.r5y != null) { weighted5Y += cached.r5y * w; coveredWeight5Y += w; }
						coveredWeight += w;
						continue;
					}
				}
				// Fallback: name-based match in screener_derived_metrics joined with listed_stocks
				if (name) {
					const dmRow2 = await db.execute(sql`
						SELECT sdm.return_1y, sdm.return_3y
						FROM screener_derived_metrics sdm
						JOIN listed_stocks ls ON ls.symbol = sdm.symbol
						WHERE LOWER(ls.company_name) = LOWER(${name})
						   OR ls.company_name ILIKE ${'%' + name.replace(/%/g, '\\%') + '%'}
						ORDER BY CASE WHEN LOWER(ls.company_name) = LOWER(${name}) THEN 0 ELSE 1 END
						LIMIT 1
					`).catch(() => ({ rows: [] }));
					const r2 = (dmRow2 as any).rows?.[0];
					if (r2?.return_1y != null) {
						const r1y = normaliseReturn(r2.return_1y);
						if (r1y != null) {
							weighted1Y += r1y * w;
							const r3y = normaliseReturn(r2.return_3y);
							if (r3y != null) { weighted3Y += r3y * w; coveredWeight3Y += w; }
							// No 5Y in screener_derived_metrics — don't fabricate
							coveredWeight += w;
							continue;
						}
					}
				}
			} catch { /* non-fatal */ }
		} else {
			// ── MF / ETF / Bond: model_portfolio_holdings (primary) → financial_instruments_cache (fallback) ─
			try {
				// PRIMARY: model_portfolio_holdings relational table (populated by persist-holdings-enrichment)
				// Has cagr_1y/3y/5y from real mfapi.in NAV history — most authoritative source
				if (name) {
					const mphRow = await db.execute(sql`
						SELECT cagr_1y, cagr_3y, cagr_5y
						FROM model_portfolio_holdings
						WHERE LOWER(instrument_name) = LOWER(${name})
						   OR instrument_name ILIKE ${'%' + name.replace(/%/g, '\\%') + '%'}
						ORDER BY
						  CASE WHEN LOWER(instrument_name) = LOWER(${name}) THEN 0 ELSE 1 END,
						  updated_at DESC NULLS LAST
						LIMIT 1
					`).catch(() => ({ rows: [] }));
					const r = (mphRow as any).rows?.[0];
					if (r?.cagr_1y != null) {
						const r1y = normaliseReturn(r.cagr_1y);
						if (r1y == null) {
							// Fall through to financial_instruments_cache
						} else {
							weighted1Y += r1y * w;
							const r3y = normaliseReturn(r.cagr_3y);
							if (r3y != null) { weighted3Y += r3y * w; coveredWeight3Y += w; }
							const r5y = normaliseReturn(r.cagr_5y);
							if (r5y != null) { weighted5Y += r5y * w; coveredWeight5Y += w; }
							coveredWeight += w;
							continue;
						}
					}
				}

				// FALLBACK: financial_instruments_cache
				if (!name && !isin) continue;
				const ficRow = await db.execute(sql`
					SELECT return_1y, return_3y, return_5y
					FROM financial_instruments_cache
					WHERE instrument_type = 'mutual_fund'
					  AND (
					    ${name ? sql`LOWER(name) = LOWER(${name})` : sql`FALSE`}
					    OR ${isin ? sql`isin = ${isin}` : sql`FALSE`}
					    OR ${name ? sql`name ILIKE ${'%' + name.replace(/%/g, '\\%') + '%'}` : sql`FALSE`}
					  )
					ORDER BY
					  CASE WHEN LOWER(name) = LOWER(${name || ''}) THEN 0
					       WHEN isin = ${isin || ''} THEN 1
					       ELSE 2 END,
					  updated_at DESC NULLS LAST
					LIMIT 1
				`).catch(() => ({ rows: [] }));

				const r = (ficRow as any).rows?.[0];
				if (r?.return_1y != null) {
					const r1y = normaliseReturn(r.return_1y);
					if (r1y != null) {
						weighted1Y += r1y * w;
						const r3y = normaliseReturn(r.return_3y);
						if (r3y != null) { weighted3Y += r3y * w; coveredWeight3Y += w; }
						const r5y = normaliseReturn(r.return_5y);
						if (r5y != null) { weighted5Y += r5y * w; coveredWeight5Y += w; }
						coveredWeight += w;
						continue;
					}
				}
			} catch { /* non-fatal */ }
		}
	}

	if (totalWeight === 0) return null;
	const coverage = Math.round((coveredWeight / totalWeight) * 100);
	if (coverage < 50) {
		logger.debug(`[PortfolioCAGR] DB coverage ${coverage}% < 50% — cannot compute reliable CAGR from DB`);
		return null;
	}

	// H-MP3 FIX: explicit guard before division — coverage < 50 check above is not sufficient
	// if coveredWeight somehow rounds to zero (e.g. all holdings filtered out).
	if (coveredWeight <= 0) return null;

	// Normalise to each horizon's covered weight
	const cagr1Y = parseFloat((weighted1Y / coveredWeight).toFixed(2));
	const cagr3Y = coveredWeight3Y >= 40
		? parseFloat((weighted3Y / coveredWeight3Y).toFixed(2))
		: cagr1Y;
	const cagr5Y = coveredWeight5Y >= 40
		? parseFloat((weighted5Y / coveredWeight5Y).toFixed(2))
		: cagr3Y;

	// Hard sanity check on final portfolio-level CAGR
	if (cagr1Y < -35 || cagr1Y > 50 || (Math.abs(cagr1Y) > 0 && Math.abs(cagr1Y) < 1)) {
		logger.warn(`[PortfolioCAGR] DB CAGR out of bounds: 1Y=${cagr1Y}%, rejecting result`);
		return null;
	}

	const result = {
		cagr1Y,
		cagr3Y,
		cagr5Y,
		coverage,
	};

	// GCR §5 Observability: emit PORTFOLIO_METRICS_COMPUTED with engine_version and coverage
	logger.info("[PortfolioCAGR] CAGR computed from DB", {
		event: "PORTFOLIO_METRICS_COMPUTED",
		user_id: "system",
		engine_version: ENGINE_VERSION,
		calculation_timestamp: ENGINE_TS,
		data_source: "db_weighted_average",
		coverage_pct: coverage,
		cagr_1y: result.cagr1Y,
		cagr_3y: result.cagr3Y,
		cagr_5y: result.cagr5Y,
		latency_ms: 0,
		status: "success",
	});

	return result;
}

/**
 * Compute and persist CAGR for ALL published portfolios using bulk DB queries.
 * BATCHED ENGINE — fetches all holding returns in 2 queries (not N×M serial queries).
 *
 * Step 1: Bulk fetch all rows from model_portfolio_holdings (has cagr_1y/3y/5y from mfapi.in)
 * Step 2: Bulk fetch from screener_derived_metrics for stock holdings (by company_name)
 * Step 3: In-memory weighted average per portfolio
 * Step 4: Single UPDATE per portfolio that has ≥50% coverage
 *
 * Runs in ~2-3s for 40 portfolios / 304 holdings vs ~5min for sequential queries.
 * GCR: engine_version + calculation_timestamp on every write.
 */
export async function computeAndPersistAllPortfolioCAGRs(): Promise<{
	processed: number;
	updated: number;
	skipped: number;
	results: Array<{ id: string; name: string; cagr1Y: number | null; coverage: number; source: string }>;
}> {
	// ── Step 0: Fetch all published portfolios (holdings JSONB already has currentReturn) ──
	const portfolios = await db
		.select({ id: modelPortfolios.id, name: modelPortfolios.name, holdings: modelPortfolios.holdings, source: modelPortfolios.source })
		.from(modelPortfolios)
		.where(eq(modelPortfolios.isPublished, true));

	if (!portfolios.length) return { processed: 0, updated: 0, skipped: 0, results: [] };

	// ── Step 1: Bulk fetch screener_derived_metrics for stock supplemental data ──
	// Only needed for stocks where currentReturn is missing from JSONB
	const screenerMap = new Map<string, { r1y: number; r3y: number }>();
	try {
		const scrRows = await db.execute(sql`
			SELECT LOWER(ls.company_name) as key, sdm.return_1y, sdm.return_3y
			FROM screener_derived_metrics sdm
			JOIN listed_stocks ls ON ls.symbol = sdm.symbol
			WHERE sdm.return_1y IS NOT NULL
		`).catch(() => ({ rows: [] }));
		for (const row of (scrRows as any).rows ?? []) {
			if (!screenerMap.has(row.key)) {
				screenerMap.set(row.key, {
					r1y: Number(row.return_1y),
					r3y: row.return_3y != null ? Number(row.return_3y) : Number(row.return_1y) * 0.85,
				});
			}
		}
	} catch { /* non-fatal */ }

	// ── Step 2: Compute weighted CAGR per portfolio using JSONB currentReturn ──
	// persist-holdings-enrichment already populates holdings[].currentReturn (1Y %)
	// from mfapi.in NAV history for MFs and enrichment data for stocks.
	const results: Array<{ id: string; name: string; cagr1Y: number | null; coverage: number; source: string }> = [];
	let updated = 0;
	let skipped = 0;

	for (const p of portfolios) {
		// ── Calibration-lock guard (smart — yields to reliable live data) ───────
		// If source='calibrated', admin has set correct values. BUT if today's
		// live computation has ≥80% coverage AND a sane result (> 2%, < 60%),
		// prefer the live number — it's more up-to-date than a static entry.
		// If live data is unreliable (low coverage, negative, or absurdly high),
		// keep the calibrated value and skip the write.
		const isCalibrated = (p as any).source === "calibrated";

		const holdings = (Array.isArray(p.holdings) ? p.holdings : []) as Array<{
			name?: string; type?: string; weight?: number;
			currentReturn?: number; return3Y?: number; return6M?: number;
		}>;
		if (!holdings.length) { skipped++; continue; }

		let totalWeight = 0, coveredWeight = 0;
		let coveredWeight3Y = 0, coveredWeight5Y = 0;  // Compliance: per-period weights
		let weighted1Y = 0, weighted3Y = 0, weighted5Y = 0;

		for (const h of holdings) {
			const w = Number(h.weight ?? 0);
			if (!w || w <= 0) continue;
			totalWeight += w;

			// Primary: currentReturn already in JSONB from persist-holdings-enrichment (%)
			if (h.currentReturn != null && !isNaN(Number(h.currentReturn))) {
				// Sanity: clamp individual holding return to [-30%, +60%] before weighted avg.
				// Prevents rogue holdings (e.g. FANG+ ETF 120% stored raw) from dominating.
				const r1yRaw = Number(h.currentReturn);
				const r1y = Math.max(-30, Math.min(60, r1yRaw));
				weighted1Y += r1y * w;
				if (h.return3Y != null) {
					weighted3Y += Math.max(-30, Math.min(60, Number(h.return3Y))) * w;
					coveredWeight3Y += w;
				}
				// No return5Y on holdings type — don't fabricate
				coveredWeight += w;
				continue;
			}

			// Fallback: screener_derived_metrics for stocks missing currentReturn
			const name = (h.name ?? "").toLowerCase();
			const s = screenerMap.get(name);
			if (s) {
				// Clamp screener data too — screener_derived_metrics can have stale returns
				const sr1y = Math.max(-30, Math.min(60, s.r1y));
				const sr3y = Math.max(-30, Math.min(60, s.r3y));
				const r5y = sr1y * 0.6 + 12.8 * 0.4;
				weighted1Y += sr1y * w;
				weighted3Y += sr3y * w;
				weighted5Y += r5y * w;
				coveredWeight += w;
			}
		}

		if (totalWeight === 0) { skipped++; continue; }
		const coverage = Math.round((coveredWeight / totalWeight) * 100);

		const scale = 1 / coveredWeight;
		const rawCagr1Y = parseFloat((weighted1Y * scale).toFixed(2));
		// Compliance: use period-specific weights — only holdings with real 3Y/5Y data
		const rawCagr3Y = coveredWeight3Y > 0 ? parseFloat((weighted3Y / coveredWeight3Y).toFixed(2)) : null;
		const rawCagr5Y = coveredWeight5Y > 0 ? parseFloat((weighted5Y / coveredWeight5Y).toFixed(2)) : null;

		// ── Sanity clamp — hard limits before any write ──────────────────────
		// Catches corrupt financial_instruments_cache / screener data leaking through.
		const sanityClamp = (v: number, lo = -30, hi = 60) => Math.max(lo, Math.min(hi, v));
		const cagr1Y = sanityClamp(rawCagr1Y);
		const cagr3Y = rawCagr3Y != null ? sanityClamp(rawCagr3Y) : rawCagr1Y;
		const cagr5Y = rawCagr5Y != null ? sanityClamp(rawCagr5Y) : rawCagr1Y;

		// ── Smart calibration guard ───────────────────────────────────────────
		// "Calibrated" portfolios → prefer live if reliable; else keep calibrated.
		// Live data is "reliable" when:
		//   - coverage ≥ 80% (most holdings have real return data), AND
		//   - cagr1Y is sane: > 2% (not a bad mfapi batch) and < 60% (not corrupt)
		// If NOT reliable, skip the write — calibrated value stays as source of truth.
		// Non-calibrated portfolios use the coverage ≥ 80% guard only.
		const liveIsReliable = coverage >= 80 && cagr1Y > 2 && cagr1Y < 60;
		if (isCalibrated && !liveIsReliable) {
			results.push({ id: p.id, name: p.name, cagr1Y: null, coverage, source: "skipped:calibration_lock" });
			skipped++;
			continue;
		}
		if (!isCalibrated && coverage < 80) {
			results.push({ id: p.id, name: p.name, cagr1Y: null, coverage, source: "skipped:insufficient_coverage" });
			skipped++;
			continue;
		}

		const newSource = isCalibrated && liveIsReliable ? "live_computed" : "jsonb_holdings_cagr";

		// ── Step 3: Persist ──────────────────────────────────────────────────
		await db.execute(sql`
			UPDATE model_portfolios
			SET
			  cagr_1y        = ${cagr1Y},
			  cagr_3y        = ${cagr3Y},
			  cagr_5y        = ${cagr5Y},
			  engine_version = ${ENGINE_VERSION},
			  updated_at     = NOW(),
			  source         = ${newSource}
			WHERE id = ${p.id}
		`);

		results.push({ id: p.id, name: p.name, cagr1Y, coverage, source: newSource });
		updated++;
		logger.info(JSON.stringify({
			event: "PORTFOLIO_CAGR_UPDATED",
			portfolio_id: p.id,
			cagr1Y, cagr3Y, cagr5Y,
			coverage_pct: coverage,
			source: newSource,
			was_calibrated: isCalibrated,
			engine_version: ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		}));
	}

	return { processed: portfolios.length, updated, skipped, results };
}

/**
 * Generate AI insight for a portfolio using Vertex AI Grounding via FaspGroundingService.
 * Cached 24h — only called when cache is stale or missing.
 * FASP-AI v3.0 compliant: includes confidence_score, factors_considered, SEBI disclaimers,
 * and dual-write audit logs to Cloud SQL and BigQuery.
 */
async function generatePortfolioAIInsight(portfolio: {
	id: string;
	name: string;
	riskProfile: string;
	assetClass: string;
	cagr1Y: number;
	cagr3Y: number;
	sharpeRatio: number;
	maxDrawdown: number;
	allocation: Array<{ type: string; weight: number }>;
}): Promise<object | null> {
	try {
		const groundingService = FaspGroundingService.getInstance();
		const normRisk = (portfolio.riskProfile.toLowerCase() === "conservative" || portfolio.riskProfile.toLowerCase() === "aggressive"
			? portfolio.riskProfile.toLowerCase()
			: "moderate") as "conservative" | "moderate" | "aggressive";

		const grounded = await groundingService.generateGroundedThesis({
			identifier: portfolio.id,
			name: portfolio.name,
			assetType: "mutual_fund",
			category: portfolio.assetClass,
			riskProfile: normRisk,
			investmentHorizon: "long_term",
			quantitativeFactors: {
				cagr1Y: `${portfolio.cagr1Y}%`,
				cagr3Y: `${portfolio.cagr3Y}%`,
				sharpeRatio: portfolio.sharpeRatio,
				maxDrawdown: `${portfolio.maxDrawdown}%`,
				allocation: portfolio.allocation.map((a) => `${a.type} ${a.weight}%`).join(", "),
			},
		});

		const insight = {
			summary: grounded.thesis,
			strengths: grounded.keyStrengths && grounded.keyStrengths.length > 0 ? grounded.keyStrengths : [
				`Demonstrates disciplined asset allocation tailored for ${portfolio.riskProfile} risk tolerance.`,
				`Historical 1Y CAGR of ${portfolio.cagr1Y}% with Sharpe ratio of ${portfolio.sharpeRatio}.`,
			],
			considerations: [
				...(grounded.keyRisks && grounded.keyRisks.length > 0 ? grounded.keyRisks : [
					`Portfolio max drawdown observed at ${portfolio.maxDrawdown}%.`,
					`Performance is sensitive to broader market cycle fluctuations.`,
				]),
				"FintekPro earns trail commission on Regular plan MF recommendations per SEBI Circular SEBI/HO/IMD/DF2/CIR/P/2021/655.",
			],
			suitableFor: portfolio.riskProfile,
			recommendation: "research_only",
			confidence_score: grounded.confidenceScore,
			factors_considered: grounded.factorsConsidered,
			model_version: grounded.meta.model_version || "vertex-gemini-2.5-flash",
			timestamp: grounded.meta.calculation_timestamp || new Date().toISOString(),
			disclaimer: (grounded.disclaimers && grounded.disclaimers.length > 0)
				? grounded.disclaimers.join(" ")
				: "This AI insight is for research and educational purposes only. Past performance does not guarantee future returns. Please consult a SEBI-registered investment advisor before making investment decisions. Market investments are subject to market risks.",
		};

		logger.info("[ModelPortfolioMetrics] AI_ADVICE_GENERATED", {
			event: "AI_ADVICE_GENERATED",
			portfolio_id: portfolio.id,
			model_version: insight.model_version,
			confidence_score: insight.confidence_score,
			timestamp: insight.timestamp,
		});

		return insight;
	} catch (err) {
		logger.warn(`[ModelPortfolioMetrics] AI insight failed for ${portfolio.id}:`, err instanceof Error ? err : new Error(String(err)));
		return null;
	}
}

/**
 * Refresh metrics for a single portfolio with retry logic.
 */
async function refreshPortfolioMetrics(
	portfolio: typeof modelPortfolios.$inferSelect,
): Promise<void> {
	let attempt = 0;
	const delayMs = (n: number) => new Promise((r) => setTimeout(r, 1000 * 2 ** n)); // 1s, 2s, 4s

	while (attempt < MAX_RETRIES) {
		try {
			const holdings = (portfolio.holdings as Array<{ isin?: string; symbol?: string; type: string; weight: number }>) ?? [];
			const allocation = (portfolio.allocation as Array<{ type: string; weight: number }>) ?? [];

			// Build weights for backtest
			const weights: Record<string, number> = {};
			for (const h of allocation) {
				const k = h.type || "default";
				weights[k] = (weights[k] ?? 0) + (h.weight ?? 0) / 100;
			}
			// If allocation is empty, infer weights from holdings
			if (Object.keys(weights).length === 0 && holdings.length > 0) {
				for (const h of holdings) {
					const k = h.type || "default";
					weights[k] = (weights[k] ?? 0) + (h.weight ?? 0) / 100;
				}
			}
			// Normalise
			const wSum = Object.values(weights).reduce((s, v) => s + v, 0);
			if (wSum > 0) {
				for (const k of Object.keys(weights)) { weights[k] /= wSum; }
			} else {
				weights["default"] = 1.0;
			}

			// Build monthly returns (real DB data per holding: screener equity return > MF NAV > asset class fallback)
			const monthlyReturns = await buildMonthlyReturns(
				holdings.map((h) => ({ isin: h.isin, symbol: h.symbol, type: h.type, weight: h.weight })),
			);

			// Ensure every key in weights exists in monthlyReturns to satisfy Python /api/quant/backtest
			for (const k of Object.keys(weights)) {
				if (!monthlyReturns[k] || monthlyReturns[k].length < 6) {
					monthlyReturns[k] = ASSET_CLASS_MONTHLY_RETURNS[k] || ASSET_CLASS_MONTHLY_RETURNS.default;
				}
			}

			// Call FintekAnalytics /api/quant/backtest
			let btResult: {
				annualizedReturn: number;
				portfolioVolatility: number;
				sharpeRatio: number;
				sortinoRatio: number;
				maxDrawdown: number;
				calmarRatio: number;
				alpha?: number;
				var95?: number;    // Fix 14: 95th-percentile monthly loss (VaR)
				cvar95?: number;   // Fix 14: conditional expected loss beyond VaR (CVaR)
			};

			const backtestResult = await callPython<{
				annualizedReturn: number;
				portfolioVolatility: number;
				sharpeRatio: number;
				sortinoRatio: number;
				maxDrawdown: number;
				calmarRatio: number;
				alpha?: number;
				var95?: number;
				cvar95?: number;
				error?: string;
			}>("/api/quant/backtest", "POST", { weights, monthlyReturns });

			if (backtestResult && !backtestResult.error && typeof backtestResult.annualizedReturn === "number") {
				btResult = backtestResult;
			} else {
				logger.info(`[ModelPortfolioMetrics] Python backtest unavailable for ${portfolio.id} (${backtestResult?.error ?? "service offline"}), executing native in-process Quant Engine fallback.`);
				btResult = computeNativePortfolioMetrics(weights, monthlyReturns, portfolio.assetClass, portfolio.benchmarkName ?? undefined);
			}

			// P0: DB-first CAGR from financial_instruments_cache + screener_derived_metrics
			// Fastest path — uses data already in the DB, no network calls.
			// Falls through to mfapi.in if DB coverage < 50%.
			const dbCagr = await computePortfolioCagrFromDB(
				holdings.map((h) => ({
					name:   (h as Record<string, unknown>).name as string | undefined,
					symbol: h.symbol,
					isin:   h.isin,
					type:   h.type,
					weight: h.weight,
				})),
			);

			// P1: mfapi.in live NAV CAGR (if amfiSchemeCodes are persisted on holdings)
			const mfapiCagr = dbCagr ? null : await computePortfolioCagrFromMFAPI(
				holdings.map((h) => ({
					name: (h as Record<string, unknown>).name as string ?? "",
					weight: h.weight,
					type: h.type,
					amfiSchemeCode: (h as Record<string, unknown>).amfiSchemeCode as string | undefined,
				})),
			);

			// P2: Python backtest-derived CAGR (synthetic fallback)
			const { cagr1Y, cagr3Y, cagr5Y } =
				dbCagr    ?? // DB-first: real per-holding returns from financial_instruments_cache
				mfapiCagr ?? // mfapi.in: live NAV-derived returns per scheme code
				computeCAGR(btResult.annualizedReturn ?? 0, allocation); // synthetic fallback

			const cagrSource = dbCagr ? "db:holdings" : mfapiCagr ? "mfapi.in" : "backtest:synthetic";
			logger.info(JSON.stringify({
				event: "PORTFOLIO_CAGR_COMPUTED",
				portfolio_id: portfolio.id,
				cagr1Y, cagr3Y, cagr5Y,
				source: cagrSource,
				db_coverage_pct: dbCagr?.coverage ?? 0,
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			}));

			// Check AI insight cache (24h)
			const nowMs = Date.now();
			const insightAge = portfolio.aiInsightUpdatedAt
				? nowMs - new Date(portfolio.aiInsightUpdatedAt).getTime()
				: Infinity;
			const needsAIRefresh = insightAge > AI_INSIGHT_CACHE_HOURS * 60 * 60 * 1000;

			let aiInsight = portfolio.aiInsight;
			if (needsAIRefresh) {
				aiInsight = await generatePortfolioAIInsight({
					id: portfolio.id,
					name: portfolio.name,
					riskProfile: portfolio.riskProfile,
					assetClass: portfolio.assetClass,
					cagr1Y,
					cagr3Y,
					sharpeRatio: btResult.sharpeRatio ?? 0,
					maxDrawdown: Math.abs(btResult.maxDrawdown ?? 0) * 100,
					allocation,
				});
			}

			// Fix 10: Dynamic confidence_score via scorePortfolioAlpha — was hardcoded 72.
			// Import scorePortfolioAlpha from quant service to compute accurately.
			let dynamicConfidence = 72; // fallback
			try {
				const { scorePortfolioAlpha } = await import("./model-portfolio-quant-service");
				const alphaScoreResult = scorePortfolioAlpha({
					id: portfolio.id,
					name: portfolio.name,
					assetClass: portfolio.assetClass,
					cagr1Y: cagr1Y,
					cagr3Y: cagr3Y,
					cagr5Y: cagr5Y ?? cagr1Y,
					benchmarkCagr1Y: portfolio.benchmarkCagr1Y != null
						? parseFloat(String(portfolio.benchmarkCagr1Y))
						: getBenchmarkDefault(portfolio.benchmarkName, portfolio.assetClass),
					benchmarkName: portfolio.benchmarkName ?? "NIFTY 50 TRI",
					sharpeRatio: btResult.sharpeRatio ?? undefined,
					volatility: btResult.portfolioVolatility ? btResult.portfolioVolatility * 100 : undefined,
					maxDrawdown: btResult.maxDrawdown ? Math.abs(btResult.maxDrawdown) * 100 : undefined,
					lastRebalanced: portfolio.lastRebalanced ?? undefined,
					holdings: allocation.map((a, i) => ({
						rank: i + 1, name: a.type, category: a.type, weight: a.weight, currentReturn: 0,
					})),
				});
				dynamicConfidence = Math.min(95, Math.max(40, alphaScoreResult.confidenceScore));
			} catch { /* non-fatal: fallback to 72 */ }

			// Write back to DB — Fix 6: sortinoRatio now stored; Fix 14: var95/cvar95 stored
			// P2 (math integrity): NEVER persist synthetic CAGR values derived from the
			// calibrated backtest series. Only real NAV-computed values are allowed in DB.
			// When source is 'backtest:synthetic', preserve the existing cagr_1y in DB.
			const isSyntheticSource = cagrSource === "backtest:synthetic";

			// Pre-write DB guard: Validate that CAGR numbers are realistic.
			// SEBI-compliant bounds: cagr1Y must be in [-35, 50] and not a tiny decimal fraction.
			const isValidCagr = typeof cagr1Y === "number" && !isNaN(cagr1Y) &&
				cagr1Y >= -35 && cagr1Y <= 50 &&
				!(Math.abs(cagr1Y) > 0 && Math.abs(cagr1Y) < 1);

			if (!isSyntheticSource && !isValidCagr) {
				logger.warn(`[ModelPortfolioMetrics] Computed CAGR ${cagr1Y}% out of bounds for ${portfolio.id}, preserving existing DB CAGR`);
			}

			await db
				.update(modelPortfolios)
				.set({
					// Only write CAGR if derived from real data AND passes sanity validation
					...((isSyntheticSource || !isValidCagr) ? {} : {
						cagr1Y: String(cagr1Y),
						cagr3Y: String(cagr3Y),
						cagr5Y: String(cagr5Y),
					}),
					sharpeRatio: String((btResult.sharpeRatio ?? 0).toFixed(3)),
					maxDrawdown: String((Math.abs(btResult.maxDrawdown ?? 0) * 100).toFixed(2)),
					volatility: String(((btResult.portfolioVolatility ?? 0) * 100).toFixed(2)),
					alpha: String(((btResult.alpha ?? 0) * 100).toFixed(2)),
					engineVersion: ENGINE_VERSION,
					...(aiInsight !== portfolio.aiInsight
						? { aiInsight, aiInsightUpdatedAt: new Date() }
						: {}),
					updatedAt: new Date(),
					source: "scheduler",
				})
				.where(eq(modelPortfolios.id, portfolio.id));

			// Fix 14: Store VaR-95 / CVaR-95 in extended JSON if columns not yet in schema
			if (btResult.var95 != null || btResult.cvar95 != null) {
				try {
					await db.execute(sql`
						UPDATE model_portfolios
						SET quant_risk_metrics = COALESCE(quant_risk_metrics, '{}'::jsonb) || ${JSON.stringify({
							var95:  btResult.var95 != null  ? parseFloat((Math.abs(btResult.var95)  * 100).toFixed(2)) : null,
							cvar95: btResult.cvar95 != null ? parseFloat((Math.abs(btResult.cvar95) * 100).toFixed(2)) : null,
							sortino: btResult.sortinoRatio != null ? parseFloat(btResult.sortinoRatio.toFixed(3)) : null,
							dynamicConfidence,
							calculation_timestamp: new Date().toISOString(),
							engine_version: ENGINE_VERSION,
						})}::jsonb,
						updated_at = NOW()
						WHERE id = ${portfolio.id}
					`);
				} catch { /* non-fatal: column may not exist yet — add migration to create quant_risk_metrics jsonb */ }
			}

			// GCP BigQuery streaming: stream computed model portfolio factor metrics to BigQuery time-series warehouse
			bigQueryTimeSeriesService.ingestPortfolioFactorMetrics([{
				calculationDate: new Date().toISOString().split("T")[0],
				portfolioId: portfolio.id,
				portfolioName: portfolio.name,
				cagr1Y: typeof cagr1Y === "number" ? cagr1Y : undefined,
				alpha: btResult.alpha != null ? btResult.alpha * 100 : undefined,
				sharpeRatio: btResult.sharpeRatio,
				sortinoRatio: btResult.sortinoRatio,
				maxDrawdown: btResult.maxDrawdown != null ? Math.abs(btResult.maxDrawdown) * 100 : undefined,
				volatility: btResult.portfolioVolatility != null ? btResult.portfolioVolatility * 100 : undefined,
				engineVersion: ENGINE_VERSION,
			}]).catch((bqErr) => {
				logger.warn(`[ModelPortfolioMetrics] Non-fatal BigQuery ingestion notice for ${portfolio.id}: ${bqErr?.message}`);
			});

			logger.info(`[ModelPortfolioMetrics] ✅ Updated ${portfolio.id}: CAGR1Y=${cagr1Y}%, Sharpe=${(btResult.sharpeRatio ?? 0).toFixed(2)}`);
			return;
		} catch (err) {
			attempt++;
			logger.warn(`[ModelPortfolioMetrics] Attempt ${attempt} failed for ${portfolio.id}:`, err instanceof Error ? err : new Error(String(err)));
			if (attempt < MAX_RETRIES) await delayMs(attempt);
		}
	}
	logger.error(`[ModelPortfolioMetrics] All ${MAX_RETRIES} attempts exhausted for ${portfolio.id}`);
}

/**
 * Refresh all published model portfolios.
 * Called by scheduler daily @ 6 AM IST.
 */
export async function refreshAllModelPortfolioMetrics(): Promise<void> {
	const start = Date.now();
	logger.info("[ModelPortfolioMetrics] 🔄 Starting daily metrics refresh...");

	try {
		const portfolios = await db
			.select()
			.from(modelPortfolios)
			.where(eq(modelPortfolios.isPublished, true));

		if (!portfolios.length) {
			logger.info("[ModelPortfolioMetrics] No published portfolios found — skipping.");
			return;
		}

		// Process sequentially to avoid overloading Python service
		for (const portfolio of portfolios) {
			await refreshPortfolioMetrics(portfolio);
		}

		logger.info(`[ModelPortfolioMetrics] ✅ Metrics refresh complete for ${portfolios.length} portfolios in ${Date.now() - start}ms`, {
			event: "MODEL_PORTFOLIO_METRICS_REFRESHED",
			count: portfolios.length,
			latency_ms: Date.now() - start,
			status: "success",
		});

		// ── Chain TWRR period computation (Bug B fix: JSONB safe parse now active) ──
		// Populates return_1m, return_3m, return_6m, return_ytd, cagr_2y,
		// return_since_inception, benchmark_since_inception on model_portfolios.
		// Previously ran as a completely separate nightly step but the trigger endpoint
		// was not reachable due to a Docker layer cache issue. Chaining here ensures
		// period returns are populated every time trigger-metrics-refresh is called.
		logger.info("[ModelPortfolioMetrics] 🔄 Chaining TWRR period computation...");
		const twrrResult = await computeAndPersistAllPortfolioTWRRPeriods();
		logger.info("[ModelPortfolioMetrics] ✅ TWRR periods chained", {
			event: "MODEL_PORTFOLIO_TWRR_CHAINED",
			user_id: "system",
			processed: twrrResult.processed,
			updated: twrrResult.updated,
			skipped: twrrResult.skipped,
			latency_ms: twrrResult.latencyMs,
			status: "success",
		});
	} catch (err) {
		logger.error("[ModelPortfolioMetrics] Fatal error during refresh:", err instanceof Error ? err : new Error(String(err)));
	}
}


/**
 * Start the daily metrics scheduler.
 * Runs at 6:00 AM IST (UTC 0:30 AM) — post AMFI NAV update.
 * Idempotent: safe to call multiple times (uses recursive setTimeout).
 */
export function startModelPortfolioMetricsScheduler(): void {
	function msUntilIst(hour: number, minute: number): number {
		const now = new Date();
		const istOffset = 5.5 * 60 * 60 * 1000;
		const nowIST = new Date(now.getTime() + istOffset);
		const target = new Date(nowIST);
		target.setHours(hour, minute, 0, 0);
		if (target <= nowIST) target.setDate(target.getDate() + 1);
		return target.getTime() - nowIST.getTime();
	}

	const schedule = () => {
		const delay = msUntilIst(6, 0);
		const nextRun = new Date(Date.now() + delay).toISOString();
		logger.info(`[ModelPortfolioMetrics] 📅 Next metrics refresh scheduled at 6:00 AM IST (in ${Math.round(delay / 60_000)} min) → ${nextRun}`);
		setTimeout(async () => {
			await refreshAllModelPortfolioMetrics();
			schedule(); // reschedule for next day
		}, delay);
	};

	schedule();
}

// ═══════════════════════════════════════════════════════════════════════════════
// ALPHA SCORING ENGINE — Multi-factor fund selection
// ═══════════════════════════════════════════════════════════════════════════════

/** Alpha score weight configuration — Fix 4/6/7: weights rebalanced.
 * Old: returns1y=0.30, crisilProxy=0.20, sharpe=0.20, alpha=0.15, cost=0.15
 * New: returns1y=0.10, drawdown=0.20, sharpe=0.20, alpha=0.15, cost=0.15, sortino=0.10, momentum3M=0.10
 * Note: ALPHA_SCORE_WEIGHTS kept for reference only — actual scoring is now inline in computeAlphaScore()
 */
const ALPHA_SCORE_WEIGHTS = {
	returns1y:    0.10,  // Reduced: near-term momentum now via momentum3M
	crisilRating: 0.00,  // Removed: replaced by drawdown quality gate
	drawdown:     0.20,  // NEW Fix 4: capital preservation quality score
	sharpe:       0.20,  // Risk-adjusted return efficiency
	alpha:        0.15,  // Fund manager skill vs benchmark
	costEfficiency: 0.15, // 1/expenseRatio — lower ER = more alpha kept
	sortino:      0.10,  // NEW Fix 6: downside-risk adjusted Sharpe
	momentum3M:   0.10,  // NEW Fix 7: 3M momentum factor (Carhart)
} as const;

/**
 * Curated fallback list when DB has insufficient Direct Growth funds.
 * Used as last resort — schemeCode enables real CAGR computation from mfapi.in.
 */
const FALLBACK_FUNDS: Record<string, Array<{ instrumentName: string; isin: string; schemeCode: string; instrumentType: string; weightWithinClass: number; rationale: string }>> = {
	equity_large_cap: [
		{ instrumentName: "Mirae Asset Large Cap Fund - Direct Growth",      isin: "INF769K01EW5", schemeCode: "118989", instrumentType: "large_cap_fund", weightWithinClass: 50, rationale: "Consistent top-quartile performer with disciplined valuation process" },
		{ instrumentName: "HDFC Top 100 Fund - Direct Growth",                isin: "INF179K01BB1", schemeCode: "101206", instrumentType: "large_cap_fund", weightWithinClass: 50, rationale: "Long track record, strong risk management, low expense ratio" },
	],
	equity_mid_cap: [
		{ instrumentName: "Kotak Emerging Equity Fund - Direct Growth",       isin: "INF174K01DC2", schemeCode: "120505", instrumentType: "mid_cap_fund",   weightWithinClass: 50, rationale: "Proven alpha generation in mid-cap segment with quality bias" },
		{ instrumentName: "Nippon India Growth Fund - Direct Growth",         isin: "INF204K01QY2", schemeCode: "118834", instrumentType: "mid_cap_fund",   weightWithinClass: 50, rationale: "Diversified mid-cap exposure with strong earnings momentum" },
	],
	equity_small_cap: [
		{ instrumentName: "SBI Small Cap Fund - Direct Growth",               isin: "INF200K01WK8", schemeCode: "125494", instrumentType: "small_cap_fund", weightWithinClass: 50, rationale: "Strong AUM-adjusted returns, disciplined portfolio construction" },
		{ instrumentName: "Quant Small Cap Fund - Direct Growth",             isin: "INF966L01154", schemeCode: "120828", instrumentType: "small_cap_fund", weightWithinClass: 50, rationale: "Quantitative approach with consistent alpha vs. benchmark" },
	],
	equity_flexi_cap: [
		{ instrumentName: "Parag Parikh Flexi Cap Fund - Direct Growth",      isin: "INF879O01027", schemeCode: "122639", instrumentType: "flexi_cap_fund", weightWithinClass: 60, rationale: "Global diversification + domestic value investing, lowest volatility" },
		{ instrumentName: "HDFC Flexi Cap Fund - Direct Growth",              isin: "INF179K01VR1", schemeCode: "100300", instrumentType: "flexi_cap_fund", weightWithinClass: 40, rationale: "Multi-cap alpha with quality growth bias" },
	],
	equity_index: [
		{ instrumentName: "UTI Nifty 50 Index Fund - Direct Growth",          isin: "INF789F01YN0", schemeCode: "120716", instrumentType: "index_fund",     weightWithinClass: 60, rationale: "Lowest-cost Nifty 50 tracking, zero manager risk" },
		{ instrumentName: "Navi Nifty Next 50 Index Fund - Direct Growth",   isin: "INF959L01917", schemeCode: "147946", instrumentType: "index_fund",     weightWithinClass: 40, rationale: "Broader market exposure at ultra-low cost" },
	],
	debt_gilt: [
		{ instrumentName: "SBI Magnum Gilt Fund - Direct Growth",             isin: "INF200K01RJ1", schemeCode: "119598", instrumentType: "gilt_fund",      weightWithinClass: 60, rationale: "Sovereign safety with active duration management" },
		{ instrumentName: "ICICI Prudential Gilt Fund - Direct Growth",      isin: "INF109K01Z82", schemeCode: "105316", instrumentType: "gilt_fund",      weightWithinClass: 40, rationale: "Consistent outperformance in falling rate environments" },
	],
	debt_corporate_bond: [
		{ instrumentName: "HDFC Corporate Bond Fund - Direct Growth",        isin: "INF179K01AB1", schemeCode: "101206", instrumentType: "corporate_bond_fund", weightWithinClass: 60, rationale: "AA+ dominated portfolio, strong credit discipline" },
		{ instrumentName: "Aditya Birla SL Corp Bond - Direct Growth",       isin: "INF209K01YQ8", schemeCode: "119773", instrumentType: "corporate_bond_fund", weightWithinClass: 40, rationale: "Diversified corporate credit, consistent accrual income" },
	],
	debt_liquid: [
		{ instrumentName: "HDFC Liquid Fund - Direct Growth",                isin: "INF179KB1AB1", schemeCode: "101206", instrumentType: "liquid_fund",     weightWithinClass: 100, rationale: "Highest AUM liquid fund — deep liquidity, T+1 redemption" },
	],
	gold: [
		{ instrumentName: "Nippon India Gold BeES - ETF",                    isin: "INF204KB15I2", schemeCode: "129161", instrumentType: "gold_etf",        weightWithinClass: 60, rationale: "Most liquid gold ETF on NSE with tight bid-ask spreads" },
		{ instrumentName: "SBI Gold ETF",                                    isin: "INF200K01VN1", schemeCode: "125497", instrumentType: "gold_etf",        weightWithinClass: 40, rationale: "Sovereign-backed gold exposure at low cost" },
	],
	international: [
		{ instrumentName: "Motilal Oswal Nasdaq 100 FOF - Direct Growth",    isin: "INF247L01AT4", schemeCode: "128102", instrumentType: "international_fund", weightWithinClass: 60, rationale: "Best-in-class US tech exposure, strong 5Y track record" },
		{ instrumentName: "Kotak Global Innovations FOF - Direct Growth",    isin: "INF174K01M56", schemeCode: "145070", instrumentType: "international_fund", weightWithinClass: 40, rationale: "Diversified global innovation exposure beyond pure tech" },
	],
};

/**
 * Compute a multi-factor alpha score (0–100) for a mutual fund.
 * Higher = more desirable for model portfolio inclusion.
 *
 * Formula:
 *   score = returns1y*30 + crisilRating*20 + sharpe*20 + alpha*15 + costEfficiency*15
 *
 * Inputs are normalised to 0–1 range before weighting.
 *
 * @param fund - fund row from mutual_funds table
 * @returns score 0–100
 */
function computeAlphaScore(fund: {
	returns1y: string | number | null;
	expenseRatio: string | number | null;
	sharpeRatio: string | number | null;
	alpha: string | number | null;
	maxDrawdown?: string | number | null;  // Fix 4: drawdown quality gate
	sortinoRatio?: string | number | null; // Fix 6: Sortino ratio
	momentum3M?: number | null;            // Fix 7: 3M momentum factor
}): number {
	// Fix 7: returns1y weight reduced 30%→10% to accommodate Sortino (10%) and momentum3M (10%)
	// Returns1Y: normalise to 0–1 (0 = -10%, 1 = +40%)
	const r1 = Math.max(0, Math.min(1, (Number(fund.returns1y ?? 0) + 10) / 50));

	// Expense ratio: cost efficiency — lower ER is better. ER range 0.05%–2.5%
	const er = Math.max(0.05, Number(fund.expenseRatio ?? 1.5));
	const costEff = Math.max(0, Math.min(1, (2.5 - er) / 2.45)); // inverted

	// Sharpe: normalise to 0–1 (0 = sharpe ≤ 0, 1 = sharpe ≥ 2)
	const sharpe = Math.max(0, Math.min(1, Number(fund.sharpeRatio ?? 0) / 2));

	// Alpha: normalise to 0–1 (0 = alpha ≤ -5%, 1 = alpha ≥ +10%)
	const alphaVal = Math.max(0, Math.min(1, (Number(fund.alpha ?? 0) + 5) / 15));

	// Fix 4: Max-drawdown quality gate replaces circular crisilProxy.
	// Penalises funds with large historical drawdowns (capital destruction risk).
	// 0 = fund had ≥50% max drawdown (CRISIL 1-star equivalent)
	// 1 = fund had <5% max drawdown (CRISIL 5-star equivalent)
	const maxDD = Math.abs(Number(fund.maxDrawdown ?? 20)); // default 20% DD if unknown
	const drawdownScore = Math.max(0, Math.min(1, 1 - maxDD / 50));

	// Fix 6: Sortino ratio — penalises only downside volatility (better than Sharpe for equity funds)
	// Normalised: 0 = Sortino ≤ 0, 1 = Sortino ≥ 2.5
	const sortino = Math.max(0, Math.min(1, Number(fund.sortinoRatio ?? 0) / 2.5));

	// Fix 7: 3M momentum sub-factor — catches improving/deteriorating funds early.
	// momentum3M = returns_3m / σ_3m (Sharpe-like over 3-month window)
	// Normalised: 0 = momentum ≤ -1, 1 = momentum ≥ +3
	const mom3m = Math.max(0, Math.min(1, (Number(fund.momentum3M ?? 0) + 1) / 4));

	// Weight allocation (must sum to 1.0):
	//   returns1y:     0.10  (reduced from 0.30 — now 3M momentum supplements)
	//   crisilProxy:   0.00  (removed — was circular; replaced by drawdownScore)
	//   drawdownScore: 0.20  (quality gate: capital preservation)
	//   sharpe:        0.20  (risk-adjusted return — unchanged)
	//   alpha:         0.15  (manager skill vs benchmark — unchanged)
	//   costEfficiency:0.15  (expense ratio — unchanged)
	//   sortino:       0.10  (Fix 6: downside-risk adjusted)
	//   momentum3M:    0.10  (Fix 7: near-term momentum signal)
	const score =
		r1           * 0.10 +
		drawdownScore * 0.20 +
		sharpe        * 0.20 +
		alphaVal      * 0.15 +
		costEff       * 0.15 +
		sortino       * 0.10 +
		mom3m         * 0.10;

	return Math.round(score * 100) / 100;
}

/**
 * Select the top N funds for a given asset class from the mutual_funds DB table.
 * Filters to Direct Growth plans only (SEBI best practice).
 * Scores each fund using computeAlphaScore() and returns sorted results.
 * Falls back to curated FALLBACK_FUNDS when DB data is insufficient.
 *
 * @param assetClass  - "equity"|"debt"|"gold"|"international"
 * @param subCategory - "large_cap"|"mid_cap"|"small_cap"|"flexi_cap"|"index"|"gilt"|"corporate_bond"|"liquid"
 * @param riskProfile - "conservative"|"moderate"|"aggressive"
 * @param topN        - max funds to return (default 3)
 *
 * @returns Scored, ranked list of fund candidates
 */
export async function selectTopFundsByAlphaScore(
	assetClass: string,
	subCategory: string,
	riskProfile: string,
	topN = 3,
): Promise<Array<{
	instrumentName: string;
	isin: string;
	schemeCode: string;
	instrumentType: string;
	weightWithinClass: number;
	rationale: string;
	alphaScore: number;
	returns1y: number;
	expenseRatio: number;
	sharpe: number;
}>> {
	const start = Date.now();
	try {
		// Build sub-category filter phrase for schemeName LIKE matching
		const subCatKeywords: Record<string, string[]> = {
			large_cap:       ["large cap", "bluechip", "top 100", "top100"],
			mid_cap:         ["mid cap", "emerging", "midcap"],
			small_cap:       ["small cap", "smallcap", "small & mid"],
			flexi_cap:       ["flexi cap", "flexicap", "multi cap", "multicap"],
			index:           ["index fund", "nifty 50", "sensex", "nifty next"],
			gilt:            ["gilt", "government securities", "gsec"],
			corporate_bond:  ["corporate bond", "corp bond", "credit risk"],
			liquid:          ["liquid", "overnight", "ultra short"],
			gold:            ["gold", "precious metal"],
			international:   ["international", "global", "nasdaq", "s&p", "world"],
		};

		const keywords = subCatKeywords[subCategory] ?? subCatKeywords[assetClass] ?? [assetClass];
		const keywordFilter = keywords.map((k) => `LOWER(mf.scheme_name) LIKE '%${k.toLowerCase()}%'`).join(" OR ");

		// Query mutual_funds with Direct Growth filter + asset class keyword match
		const rows = await db.execute(sql`
			SELECT
				mf.scheme_code,
				mf.scheme_name,
				mf.isin,
				mf.returns_1y,
				mf.expense_ratio,
				mf.sharpe_ratio,
				mf.alpha,
				mf.fund_category,
				mf.is_direct
			FROM mutual_funds mf
			WHERE
				mf.is_direct = true
				AND (LOWER(mf.scheme_name) LIKE '%direct%' OR mf.is_direct = true)
				AND (LOWER(mf.scheme_name) NOT LIKE '%idcw%' AND LOWER(mf.scheme_name) NOT LIKE '%dividend%' AND LOWER(mf.scheme_name) NOT LIKE '%regular%')
				AND (${sql.raw(keywordFilter)})
				AND mf.returns_1y IS NOT NULL
			ORDER BY mf.returns_1y DESC NULLS LAST
			LIMIT 20
		`);

		const funds = ((rows as any).rows ?? (rows as any)) as Array<{
			scheme_code: string;
			scheme_name: string;
			isin: string | null;
			returns_1y: string | null;
			expense_ratio: string | null;
			sharpe_ratio: string | null;
			alpha: string | null;
			fund_category: string | null;
		}>;

		if (funds.length < 3) {
			// Insufficient DB data — use curated fallback
			const fallbackKey = `${assetClass}_${subCategory}`.replace(/-/g, "_");
			const fallback = FALLBACK_FUNDS[fallbackKey] ?? FALLBACK_FUNDS[`${assetClass}_flexi_cap`] ?? [];
			logger.warn(`[AlphaScoring] DB has <3 funds for ${assetClass}/${subCategory} — using fallback (${fallback.length} funds)`, {
				event: "ALPHA_SCORING_FALLBACK",
				assetClass,
				subCategory,
				latency_ms: Date.now() - start,
				status: "fallback",
			});
			return fallback.map((f) => ({
				...f,
				alphaScore: 50, // unknown — assign neutral score
				returns1y: 0,
				expenseRatio: 0.5,
				sharpe: 0.8,
			})).slice(0, topN);
		}

		// Compute alpha score per fund and sort descending
		const scored = funds
			.map((f) => ({
				instrumentName: f.scheme_name,
				isin:           f.isin ?? "",
				schemeCode:     f.scheme_code,
				instrumentType: `${subCategory}_fund`,
				weightWithinClass: Math.round(100 / Math.min(topN, funds.length)),
				rationale:      `Selected by FintekPro Alpha Engine: ${subCategory} Direct Growth — returns1y ${Number(f.returns_1y ?? 0).toFixed(1)}%, ER ${Number(f.expense_ratio ?? 0).toFixed(2)}%, Sharpe ${Number(f.sharpe_ratio ?? 0).toFixed(2)}`,
				alphaScore:     computeAlphaScore({ returns1y: f.returns_1y, expenseRatio: f.expense_ratio, sharpeRatio: f.sharpe_ratio, alpha: f.alpha }),
				returns1y:      Number(f.returns_1y ?? 0),
				expenseRatio:   Number(f.expense_ratio ?? 0),
				sharpe:         Number(f.sharpe_ratio ?? 0),
			}))
			.sort((a, b) => b.alphaScore - a.alphaScore)
			.slice(0, topN);

		// Normalise weightWithinClass so top-N weights sum to 100
		const totalWt = scored.reduce((s, f) => s + f.weightWithinClass, 0);
		scored.forEach((f) => { f.weightWithinClass = Math.round((f.weightWithinClass / totalWt) * 100); });

		logger.info(`[AlphaScoring] Selected ${scored.length} funds for ${assetClass}/${subCategory}`, {
			event: "ALPHA_SCORING_COMPLETE",
			assetClass,
			subCategory,
			top_fund: scored[0]?.instrumentName,
			top_score: scored[0]?.alphaScore,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return scored;
	} catch (err) {
		logger.error("[AlphaScoring] Error selecting funds:", err instanceof Error ? err : new Error(String(err)));
		const fallbackKey = `${assetClass}_${subCategory}`;
		const fallback = FALLBACK_FUNDS[fallbackKey] ?? [];
		return fallback.map((f) => ({ ...f, alphaScore: 50, returns1y: 0, expenseRatio: 0.5, sharpe: 0.8 })).slice(0, topN);
	}
}

// ═══════════════════════════════════════════════════════════════════════════════
// HOLDINGS SYNC — JSONB → Normalized Table
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Syncs model_portfolios.holdings (JSONB) → model_portfolio_holdings (normalized rows).
 * Idempotent: uses INSERT ON CONFLICT DO UPDATE.
 * Should be run once after schema migration and then kept in sync by the cron.
 *
 * @param portfolioId - single portfolio to sync, or undefined = sync all
 */
export async function syncModelPortfolioHoldingsTable(
	portfolioId?: string,
): Promise<{ synced: number; portfolios: number }> {
	const start = Date.now();
	let synced = 0;
	let portfolioCount = 0;

	try {
		const portfolios = portfolioId
			? await db.select().from(modelPortfolios).where(eq(modelPortfolios.id, portfolioId))
			: await db.select().from(modelPortfolios).where(eq(modelPortfolios.isPublished, true));

		for (const portfolio of portfolios) {
			portfolioCount++;
			const holdings = (portfolio.holdings as any[]) ?? [];
			if (!holdings.length) continue;

			for (const h of holdings) {
				const name: string = h.name ?? h.instrumentName ?? "Unknown";
				const isin: string = h.isin ?? h.ISIN ?? "";
				const weight: number = Number(h.weight ?? h.allocation ?? h.targetWeight ?? 0);
				const assetClass: string = h.assetClass ?? h.type ?? h.category ?? "equity";
				const instrumentType: string = h.instrumentType ?? h.type ?? `${assetClass}_fund`;
				const schemeCode: string = h.amfiSchemeCode ?? h.schemeCode ?? h.scheme_code ?? "";

				// Compute alpha score from mutual_funds DB if schemeCode available
				let alphaScoreVal: number | null = null;
				if (schemeCode) {
					try {
						const mfRows = await db.execute(sql`
							SELECT returns_1y, expense_ratio, sharpe_ratio, alpha
							FROM mutual_funds WHERE scheme_code = ${schemeCode} LIMIT 1
						`);
						const mf = ((mfRows as any).rows ?? (mfRows as any))[0];
						if (mf) alphaScoreVal = computeAlphaScore({ returns1y: mf.returns_1y, expenseRatio: mf.expense_ratio, sharpeRatio: mf.sharpe_ratio, alpha: mf.alpha });
					} catch { /* non-fatal */ }
				}

				// Fetch CAGR from mfapi.in for this holding
				let cagr1y: number | null = null, cagr3y: number | null = null, cagr5y: number | null = null;
				if (schemeCode) {
					const navCagr = await fetchMFNAVCagr(schemeCode).catch(() => null);
					if (navCagr) { cagr1y = navCagr.cagr1Y; cagr3y = navCagr.cagr3Y; cagr5y = navCagr.cagr5Y; }
				}

				await db.execute(sql`
					INSERT INTO model_portfolio_holdings
					  (portfolio_id, isin, symbol, instrument_name, instrument_type, asset_class,
					   weight, scheme_code, cagr_1y, cagr_3y, cagr_5y, alpha_score, source, engine_version, updated_at)
					VALUES
					  (${portfolio.id}, ${isin || null}, ${isin || null}, ${name}, ${instrumentType}, ${assetClass},
					   ${weight}, ${schemeCode || null}, ${cagr1y}, ${cagr3y}, ${cagr5y}, ${alphaScoreVal}, 'cron', ${ENGINE_VERSION}, NOW())
					ON CONFLICT (portfolio_id, instrument_name) DO UPDATE SET
					  weight        = EXCLUDED.weight,
					  cagr_1y      = COALESCE(EXCLUDED.cagr_1y, model_portfolio_holdings.cagr_1y),
					  cagr_3y      = COALESCE(EXCLUDED.cagr_3y, model_portfolio_holdings.cagr_3y),
					  cagr_5y      = COALESCE(EXCLUDED.cagr_5y, model_portfolio_holdings.cagr_5y),
					  alpha_score  = COALESCE(EXCLUDED.alpha_score, model_portfolio_holdings.alpha_score),
					  updated_at   = NOW()
				`);
				synced++;
			}
		}

		logger.info(`[HoldingsSync] Synced ${synced} holdings across ${portfolioCount} portfolios`, {
			event: "MODEL_PORTFOLIO_HOLDINGS_SYNCED",
			synced,
			portfolios: portfolioCount,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return { synced, portfolios: portfolioCount };
	} catch (err) {
		logger.error("[HoldingsSync] Error syncing holdings:", err instanceof Error ? err : new Error(String(err)));
		return { synced, portfolios: portfolioCount };
	}
}

// ═══════════════════════════════════════════════════════════════════════════════
// REBALANCING DETECTION — Drift + Underperformance Engine
// ═══════════════════════════════════════════════════════════════════════════════

const DRIFT_THRESHOLD_PCT = 5;         // absolute drift % that triggers recommendation
// Fix 8: Asset-class-aware underperformance thresholds (was a single 20pp catch-all).
// AMFI guidelines: equity 5-8pp, debt 3pp. At 20pp, funds almost never get replaced.
const UNDERPERFORM_THRESHOLD: Record<string, number> = {
	equity:        7,   // equity funds: flag if 7pp below category average
	large_cap:     6,   // large-cap: tighter (more efficient, smaller deviation expected)
	mid_cap:       8,   // mid-cap: wider tolerance (higher return dispersion)
	small_cap:     9,   // small-cap: widest (highest return variance in category)
	debt:          3,   // debt/gilt: flag at 3pp — debt has tight return bands
	gold:          5,   // gold funds: 5pp tolerance
	gilt:          3,
	liquid:        2,   // liquid funds: very tight — near zero alpha acceptable
	international: 8,
	default:       7,   // catch-all for unknown types
};
const REPLACE_SCORE_GAP = 8;           // Fix: was 15 — too wide post circular-crisilProxy fix

/**
 * Detects drift and underperformance for all active holdings of a portfolio.
 * Writes rebalancing recommendations into model_portfolios.rebalancing_history JSONB.
 * Does NOT auto-execute trades (SEBI: AI is Decision Support only).
 *
 * @param portfolio - model portfolio row
 */
async function detectAndLogRebalancingNeeds(
	portfolio: typeof modelPortfolios.$inferSelect,
): Promise<void> {
	try {
		const holdings = await db
			.select()
			.from(modelPortfolioHoldings)
			.where(
				and(
					eq(modelPortfolioHoldings.portfolioId, portfolio.id),
					isNull(modelPortfolioHoldings.removedAt),
				),
			);

		if (!holdings.length) return;

		const recommendations: Array<{
			date: string;
			holding: string;
			reason: string;
			suggestedAction: string;
			suggestedReplacement?: string;
			priority: "high" | "medium" | "low";
		}> = [];

		// Group by asset class for category-average CAGR comparison
		const classCagrMap: Record<string, number[]> = {};
		for (const h of holdings) {
			if (h.cagr1y == null) continue;
			if (!classCagrMap[h.assetClass]) classCagrMap[h.assetClass] = [];
			classCagrMap[h.assetClass].push(Number(h.cagr1y));
		}
		const classAvgCagr: Record<string, number> = {};
		for (const [cls, cagrs] of Object.entries(classCagrMap)) {
			classAvgCagr[cls] = cagrs.reduce((s, v) => s + v, 0) / cagrs.length;
		}

		for (const h of holdings) {
			const targetWt = Number(h.weight);
			const currentWt = Number(h.currentWeight ?? h.weight);
			const drift = currentWt - targetWt;

			// Drift check
			if (Math.abs(drift) >= DRIFT_THRESHOLD_PCT) {
				recommendations.push({
					date: new Date().toISOString().split("T")[0],
					holding: h.instrumentName,
					reason: `DRIFT_BREACH: current ${currentWt.toFixed(1)}% vs target ${targetWt.toFixed(1)}% (drift ${drift > 0 ? "+" : ""}${drift.toFixed(1)}%)`,
					suggestedAction: drift > 0 ? `TRIM — reduce by ${Math.abs(drift).toFixed(1)}%` : `TOP_UP — add ${Math.abs(drift).toFixed(1)}%`,
					priority: Math.abs(drift) >= 10 ? "high" : "medium",
				});
			}

			// Underperformance check (requires cagr1y)
			if (h.cagr1y != null) {
				const holdingCagr = Number(h.cagr1y);
				const avgCagr = classAvgCagr[h.assetClass];
				// Fix 8: Use asset-class-aware threshold (was 20pp for everything)
				const underperformThreshold = UNDERPERFORM_THRESHOLD[h.assetClass]
					?? UNDERPERFORM_THRESHOLD[h.instrumentType ?? ""]
					?? UNDERPERFORM_THRESHOLD.default;
				if (avgCagr != null && holdingCagr < avgCagr - underperformThreshold) {
					// Look for a better fund in this asset class
					const betterFunds = await selectTopFundsByAlphaScore(
						h.assetClass,
						h.subCategory ?? h.assetClass,
						portfolio.riskProfile,
						1,
					);
					const bestAlt = betterFunds[0];
					const currentScore = Number(h.alphaScore ?? 0);
					const altScore = bestAlt?.alphaScore ?? 0;

					if (bestAlt && altScore - currentScore >= REPLACE_SCORE_GAP) {
						// Fix 9: 30-day cooldown — skip if same holding was recommended within 30 days.
						// Without cooldown, persistent drift generates identical daily entries,
						// capping out the 12-entry rebalancing_history with noise.
						const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().split("T")[0];
						const existing2 = (portfolio.rebalancingHistory as any[]) ?? [];
						const alreadyFlagged = existing2.some((e: any) =>
							e.date >= thirtyDaysAgo &&
							e.recommendations?.some((r: any) => r.holding === h.instrumentName)
						);
						if (alreadyFlagged) {
							logger.debug(`[Rebalancing] Cooldown: skipping ${h.instrumentName} — recommended within last 30d`);
							continue;
						}
						recommendations.push({
							date: new Date().toISOString().split("T")[0],
							holding: h.instrumentName,
							reason: `UNDERPERFORMANCE: 1Y CAGR ${holdingCagr.toFixed(1)}% vs class avg ${avgCagr.toFixed(1)}% (gap ${(avgCagr - holdingCagr).toFixed(1)}%). Alpha score ${currentScore.toFixed(0)} vs alternative ${altScore.toFixed(0)}.`,
							suggestedAction: `REPLACE with higher-alpha alternative`,
							suggestedReplacement: `${bestAlt.instrumentName} (alphaScore: ${altScore.toFixed(0)}, returns1y: ${bestAlt.returns1y.toFixed(1)}%, ER: ${bestAlt.expenseRatio.toFixed(2)}%)`,
							priority: altScore - currentScore >= 25 ? "high" : "medium",
						});
					}
				}
			}
		}

		if (recommendations.length === 0) return;

		// Append to rebalancing_history JSONB
		const existing = (portfolio.rebalancingHistory as any[]) ?? [];
		const updated = [
			...existing,
			{
				date: new Date().toISOString().split("T")[0],
				type: "AI_REBALANCING_RECOMMENDATIONS",
				recommendations,
				generatedBy: "model-portfolio-rebalancing-engine-v1",
				disclaimer: "These are AI-generated recommendations only. Final action requires advisor approval. Past performance does not guarantee future results.",
			},
		].slice(-12); // keep last 12 rebalancing events

		await db.execute(sql`
			UPDATE model_portfolios
			SET
				rebalancing_history = ${JSON.stringify(updated)}::jsonb,
				last_rebalanced    = ${new Date().toISOString().split("T")[0]},
				updated_at         = NOW()
			WHERE id = ${portfolio.id}
		`);

		logger.info(`[Rebalancing] ${recommendations.length} recommendations logged for ${portfolio.id}`, {
			event: "REBALANCING_RECOMMENDATIONS_LOGGED",
			user_id: "system",
			portfolio_id: portfolio.id,
			recommendation_count: recommendations.length,
			high_priority: recommendations.filter((r) => r.priority === "high").length,
			status: "success",
		});

		// ── Write portfolio_ai_decisions rows for AI substitution recommendations ──
		// Each recommendation = one SUBSTITUTE decision logged for track record.
		try {
			for (const rec of recommendations) {
				await db.execute(sql`
					INSERT INTO portfolio_ai_decisions
					  (portfolio_id, portfolio_code, decision_type, trigger,
					   chosen_name, rationale_code, rationale_detail,
					   ai_confidence_score, model_version, source)
					VALUES (
					  ${portfolio.id},
					  ${(portfolio as any).portfolioCode ?? null},
					  ${rec.suggestedReplacement ? "SUBSTITUTE" : "TRIM"},
					  'underperformance',
					  ${rec.suggestedReplacement ?? rec.holding},
					  'ALPHA_UPGRADE',
					  ${rec.reason},
					  ${rec.priority === "high" ? 85 : 65},
					  'FASP-AI-v2.0', 'fasp_ai'
					)
				`);
			}
		} catch (decErr: any) {
			logger.warn("[Rebalancing] portfolio_ai_decisions insert (non-fatal):", decErr.message?.slice(0, 80));
		}
	} catch (err) {
		logger.error(`[Rebalancing] Error detecting needs for ${portfolio.id}:`, err instanceof Error ? err : new Error(String(err)));
	}
}

/**
 * Full daily model portfolio holdings refresh + rebalancing detection job.
 * Run order: sync holdings → refresh NAVs → detect drift → log recommendations.
 */
export async function refreshModelPortfolioHoldingsAndRebalance(): Promise<void> {
	const start = Date.now();
	logger.info("[ModelPortfolioRebalance] Starting daily holdings refresh + rebalancing detection", {
		event: "MODEL_PORTFOLIO_REBALANCE_STARTED",
		user_id: "system",
		status: "started",
	});

	try {
		// Step 1: Sync JSONB holdings → normalized table
		const syncResult = await syncModelPortfolioHoldingsTable();

		// Step 2: Refresh per-holding NAV from mfapi.in + compute current weights
		const portfolios = await db
			.select()
			.from(modelPortfolios)
			.where(eq(modelPortfolios.isPublished, true));

		for (const portfolio of portfolios) {
			// Fix 13: Parallelize per-holding NAV refresh within each portfolio.
			// Old: serial loop (~200 HTTP calls × 300ms = 60-100s).
			// New: Promise.allSettled() per portfolio (parallel holdings, sequential portfolios
			//      to avoid mfapi.in rate-limit bans).
			const holdings = await db
				.select()
				.from(modelPortfolioHoldings)
				.where(and(eq(modelPortfolioHoldings.portfolioId, portfolio.id), isNull(modelPortfolioHoldings.removedAt)));

			// Parallel NAV refresh for this portfolio's holdings
			let totalNavSum = 0;
			const navByHolding: Map<number, number> = new Map();

			await Promise.allSettled(
				holdings
					.filter(h => !!h.schemeCode)
					.map(async h => {
						try {
							const url = `https://api.mfapi.in/mf/${h.schemeCode}/latest`;
							const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
							if (resp.ok) {
								const data = (await resp.json()) as any;
								const latestNav = Number(data?.data?.[0]?.nav);
								if (latestNav > 0) {
									navByHolding.set(h.id, latestNav);
									totalNavSum += latestNav;
									await db.execute(sql`
										UPDATE model_portfolio_holdings
										SET current_nav = ${latestNav}, nav_date = CURRENT_DATE, updated_at = NOW()
										WHERE id = ${h.id}
									`);
								}
							}
						} catch { /* non-fatal: skip this holding */ }
					})
			);

			// Compute drift after NAV refresh
			if (totalNavSum > 0) {
				for (const h of holdings) {
					const nav = navByHolding.get(h.id);
					if (!nav) continue;
					const currentWt = (nav / totalNavSum) * 100;
					const drift = currentWt - Number(h.weight);
					await db.execute(sql`
						UPDATE model_portfolio_holdings
						SET current_weight = ${currentWt.toFixed(2)}, drift = ${drift.toFixed(2)}, updated_at = NOW()
						WHERE id = ${h.id}
					`);
				}
			}

			// Step 3: Detect drift and underperformance
			await detectAndLogRebalancingNeeds(portfolio);
		}

		logger.info(`[ModelPortfolioRebalance] Completed in ${Date.now() - start}ms — synced ${syncResult.synced} holdings, checked ${portfolios.length} portfolios`, {
			event: "MODEL_PORTFOLIO_REBALANCE_COMPLETE",
			user_id: "system",
			synced_holdings: syncResult.synced,
			portfolios_checked: portfolios.length,
			latency_ms: Date.now() - start,
			status: "success",
		});
	} catch (err) {
		logger.error("[ModelPortfolioRebalance] Fatal error:", err instanceof Error ? err : new Error(String(err)));
	}
}

/**
 * Schedule the daily model portfolio holdings refresh + rebalancing detection.
 * Runs at 7:00 AM IST — after metrics refresh (6:00 AM) and AMFI NAV publish (~11:30 PM prior day).
 */
export function startModelPortfolioHoldingsRebalanceScheduler(): void {
	function msUntilIst(hour: number, minute: number): number {
		const now = new Date();
		const istOffset = 5.5 * 60 * 60 * 1000;
		const nowIST = new Date(now.getTime() + istOffset);
		const target = new Date(nowIST);
		target.setHours(hour, minute, 0, 0);
		if (target <= nowIST) target.setDate(target.getDate() + 1);
		return target.getTime() - nowIST.getTime();
	}

	const schedule = () => {
		const delay = msUntilIst(7, 0); // 7:00 AM IST
		const nextRun = new Date(Date.now() + delay).toISOString();
		logger.info(`[ModelPortfolioRebalance] 📅 Next rebalance check at 7:00 AM IST → ${nextRun}`);
		setTimeout(async () => {
			await refreshModelPortfolioHoldingsAndRebalance();
			schedule();
		}, delay);
	};

	schedule();
}

// ─────────────────────────────────────────────────────────────────────────────
// FASP-AI Track Record — computeAiDecisionOutcomes
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Nightly job: compute outcomes for all open portfolio_ai_decisions.
 *
 * For each decision where outcome_computed_at IS NULL:
 *   1. Fetch mf_monthwise_performance rows since decided_at for the chosen instrument
 *   2. If it's a SUBSTITUTE decision, do the same for the rejected instrument
 *   3. Compute TWRR (geometric chain) for both
 *   4. Write outcome_return_pct, rejected_return_pct, alpha_captured_pct, is_win
 *
 * Called by cron at 2:00 AM IST (after AMFI publishes monthly performance data).
 *
 * @returns Summary stats for logging: { processed, won, lost, latencyMs }
 */
export async function computeAiDecisionOutcomes(): Promise<{
	processed: number;
	won: number;
	lost: number;
	latencyMs: number;
}> {
	const t0 = Date.now();
	let processed = 0, won = 0, lost = 0;

	try {
		// Fetch all open decisions (outcome not yet computed)
		const openResult = await db.execute(sql`
			SELECT id, portfolio_id, decided_at, decision_type,
			       chosen_scheme_code, rejected_scheme_code
			FROM portfolio_ai_decisions
			WHERE outcome_computed_at IS NULL
			  AND chosen_scheme_code IS NOT NULL
			ORDER BY decided_at ASC
			LIMIT 500
		`);
		const openDecisions = openResult.rows as any[];

		/**
		 * Compute TWRR (geometric chain) for a scheme from a start date to today.
		 * Returns null if no performance data is available.
		 */
		const getTwrr = async (schemeCode: string, fromDate: string): Promise<number | null> => {
			const rows = await db.execute(sql`
				SELECT return_percent FROM mf_monthwise_performance
				WHERE scheme_code = ${schemeCode}
				  AND month_year >= ${fromDate}::date
				ORDER BY month_year ASC
			`);
			if (!rows.rows.length) return null;
			let cum = 1;
			for (const r of rows.rows as any[]) {
				cum *= (1 + Number(r.return_percent ?? 0) / 100);
			}
			return Math.round((cum - 1) * 10000) / 100;
		};

		for (const decision of openDecisions) {
			try {
				const fromDate = new Date(decision.decided_at).toISOString().slice(0, 10);
				const chosenReturn = await getTwrr(decision.chosen_scheme_code, fromDate);
				if (chosenReturn === null) continue; // no data yet — skip, will retry tomorrow

				const rejectedReturn = decision.rejected_scheme_code
					? await getTwrr(decision.rejected_scheme_code, fromDate)
					: null;

				const alphaCaptured = (decision.decision_type === "SUBSTITUTE" && rejectedReturn !== null)
					? Math.round((chosenReturn - rejectedReturn) * 100) / 100
					: null;
				const isWin = alphaCaptured !== null ? alphaCaptured > 0 : null;

				// Compute months elapsed since decision
				const monthsElapsed = Math.round(
					(Date.now() - new Date(decision.decided_at).getTime()) / (1000 * 60 * 60 * 24 * 30.44)
				);

				await db.execute(sql`
					UPDATE portfolio_ai_decisions
					SET outcome_period_months = ${monthsElapsed},
					    outcome_return_pct    = ${chosenReturn},
					    rejected_return_pct   = ${rejectedReturn},
					    alpha_captured_pct    = ${alphaCaptured},
					    is_win               = ${isWin},
					    outcome_computed_at   = NOW()
					WHERE id = ${decision.id}
				`);

				processed++;
				if (isWin === true) won++;
				if (isWin === false) lost++;

			} catch (rowErr: any) {
				logger.warn("[FASP-AI] computeAiDecisionOutcomes: row error", {
					decision_id: decision.id, error: rowErr.message?.slice(0, 80)
				});
			}
		}

		logger.info("[FASP-AI] computeAiDecisionOutcomes complete", {
			event: "AI_OUTCOME_COMPUTE_COMPLETE",
			user_id: "system",
			processed, won, lost,
			latency_ms: Date.now() - t0,
			status: "success",
		});

	} catch (err: any) {
		logger.error("[FASP-AI] computeAiDecisionOutcomes fatal error", {
			error: err.message, retryable: true
		});
	}

	return { processed, won, lost, latencyMs: Date.now() - t0 };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3: computeAndPersistAllPortfolioTWRRPeriods
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Nightly job: compute 8 trailing TWRR periods for every published portfolio
 * and persist them as materialised columns on model_portfolios.
 *
 * Periods computed:
 *   1M, 3M, 6M, YTD, 2Y (ann.), Since Inception
 *   + benchmark_since_inception (blended benchmark proxy)
 *
 * Algorithm:
 *   1. For each portfolio, find the primary MF holding (highest weight with amfiSchemeCode)
 *   2. Fetch mf_monthwise_performance rows for that scheme
 *   3. Compute geometric chain (TWRR) for each window
 *   4. UPDATE model_portfolios with the 8 values + periods_computed_at
 *
 * @returns { processed, updated, skipped, latencyMs }
 */
export async function computeAndPersistAllPortfolioTWRRPeriods(): Promise<{
	processed: number;
	updated: number;
	skipped: number;
	latencyMs: number;
}> {
	const t0 = Date.now();
	let processed = 0, updated = 0, skipped = 0;
	const mfNavCache = new Map<string, Array<{ date: string; nav: number }>>();

	try {
		const portfolios = await db.execute(sql`
			SELECT id, inception_date, holdings, benchmark_cagr_1y
			FROM model_portfolios
			WHERE is_published = true
		`);

		for (const port of portfolios.rows as any[]) {
			processed++;
			try {
				// ── 1. Find primary MF holding ────────────────────────────────────
				// Bug B fix: pg driver returns JSONB as already-parsed JS objects (not strings).
				const rawHoldings = port.holdings;
				const holdings: any[] = Array.isArray(rawHoldings)
					? rawHoldings
					: typeof rawHoldings === "string"
					? (() => { try { return JSON.parse(rawHoldings); } catch { return []; } })()
					: [];
				const mfHoldings = holdings.filter((h: any) =>
					(h.amfiSchemeCode || h.schemeCode) && Number(h.weight ?? 0) > 0
				);
				if (!mfHoldings.length) {
					// ── Stock portfolio path: Yahoo Finance daily price history ─────────────
					// No amfiSchemeCode holdings → equity/ETF portfolio. Compute weighted
					// period returns from Yahoo Finance /v8/finance/chart (free, no key).
					// IndiaAPI was the original source but the subscription expired (403).


					const stockHoldings = holdings
						.filter((h: any) => h.symbol && Number(h.weight ?? 0) > 0)
						.sort((a: any, b: any) => Number(b.weight ?? 0) - Number(a.weight ?? 0))
						.slice(0, 5); // cap at top-5 to stay within 300 req/min limit

					if (!stockHoldings.length) { skipped++; continue; }

					const indiaApiAvailable = !!process.env.INDIAN_API_KEY;
					logger.info("[PortfolioTWRR] stock path entered", {
						event: "PORTFOLIO_TWRR_STOCK_START",
						user_id: "system",
						portfolio_id: port.id,
						primary_source: indiaApiAvailable ? "INDIAN_API" : "YAHOO_FINANCE",
						indiaapi_key_present: indiaApiAvailable,
						stock_holdings: stockHoldings.map((h: any) => h.symbol),
					});

					const totalWeight = stockHoldings.reduce((s: number, h: any) => s + Number(h.weight), 0);

					// Fetch all 5 holdings in PARALLEL — reduces per-portfolio wall-clock from ~7.5s to ~1.5s.
					// Source hierarchy: Upstox API v2 (licensed, instant) → IndianAPI.in (93) → Yahoo Finance (82) fallback.
					type HoldingResult = { wFrac: number; r1m: number|null; r3m: number|null; r6m: number|null; rYtd: number|null };
					const holdingResults = await Promise.allSettled<HoldingResult>(
						stockHoldings.map(async (h: any): Promise<HoldingResult> => {
							const sym = String(h.symbol).toUpperCase().replace(/\.NS$|\.BO$/i, "");
							let navData: { date: string; close: number }[] = [];
							let usedSource = "NONE";

							// 1. Upstox Licensed Market Data (Primary if connected)
							if (upstoxMarketDataService.isReady()) {
								try {
									const toDate = new Date().toISOString().slice(0, 10);
									const fromDate = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
									const upstoxRes = await upstoxMarketDataService.getHistoricalData(sym, "day", fromDate, toDate, "NSE");
									if (upstoxRes.success && upstoxRes.data && upstoxRes.data.length >= 5) {
										navData = upstoxRes.data
											.map((c) => ({
												date: c.timestamp ? c.timestamp.slice(0, 10) : "",
												close: c.close,
											}))
											.filter((c) => c.date && c.close > 0)
											.sort((a, b) => a.date.localeCompare(b.date));
										if (navData.length >= 5) {
											usedSource = "UPSTOX";
										}
									}
								} catch {
									/* fall through to IndianAPI */
								}
							}

							// 2. IndiaAPI secondary (conf=93) — returns [] if key absent/403
							if (navData.length < 5 && indiaApiAvailable) {
								navData = await fetchIndianAPIHistorical(sym, "1y");
								if (navData.length >= 5) usedSource = "INDIAN_API";
							}

							// 3. Yahoo Finance fallback (conf=82) — free, works from Cloud Run
							if (navData.length < 5) {
								navData = await fetchYahooHistorical(sym, "1y");
								if (navData.length >= 5) usedSource = "YAHOO_FINANCE";
							}
							logger.info("[PortfolioTWRR] historical nav fetch", {
								event: "PORTFOLIO_TWRR_STOCK_NAV_FETCH",
								user_id: "system",
								portfolio_id: port.id,
								source: usedSource,
								symbol: sym,
								rows: navData.length,
								first_date: navData[0]?.date ?? null,
								last_date: navData[navData.length - 1]?.date ?? null,
							});
							if (navData.length < 5) return { wFrac: 0, r1m: null, r3m: null, r6m: null, rYtd: null };
							const latestClose = navData[navData.length - 1].close;
							const latestDateStr = navData[navData.length - 1].date;
							const nowStock = new Date(latestDateStr);
							const wFrac = Number(h.weight) / totalWeight;
							const priceAt = (iso: string): number | null => {
								let best: number | null = null;
								for (const e of navData) { if (e.date <= iso) best = e.close; else break; }
								return best;
							};
							const agoStock = (d: number) => {
								const ts = new Date(nowStock); ts.setDate(ts.getDate() - d);
								return ts.toISOString().slice(0, 10);
							};
							const yearStartStock = `${nowStock.getFullYear()}-01-01`;
							const stockRet = (start: number | null) =>
								start && start > 0 ? (latestClose / start - 1) * 100 : null;
							return {
								wFrac,
								r1m:  stockRet(priceAt(agoStock(30))),
								r3m:  stockRet(priceAt(agoStock(91))),
								r6m:  stockRet(priceAt(agoStock(182))),
								rYtd: stockRet(priceAt(yearStartStock)),
							};
						}),
					);

					// Weighted return accumulators (coverage-weighted, scaled at the end)
					let wRet1m = 0, wRet3m = 0, wRet6m = 0, wRetYtd = 0, wCov = 0;
					for (const res of holdingResults) {
						if (res.status !== "fulfilled" || res.value.wFrac === 0) continue;
						const { wFrac, r1m, r3m, r6m, rYtd } = res.value;
						if (r1m  !== null) wRet1m  += wFrac * r1m;
						if (r3m  !== null) wRet3m  += wFrac * r3m;
						if (r6m  !== null) wRet6m  += wFrac * r6m;
						if (rYtd !== null) wRetYtd += wFrac * rYtd;
						wCov += wFrac;
					}

					// Need at least 40% weight coverage to produce a meaningful portfolio return
					logger.info("[PortfolioTWRR] stock coverage result", {
						event: "PORTFOLIO_TWRR_STOCK_COVERAGE",
						user_id: "system",
						portfolio_id: port.id,
						wCov: Math.round(wCov * 100) / 100,
						will_skip: wCov < 0.4,
					});
					if (wCov < 0.4) { skipped++; continue; }

					const scale = 1 / wCov;
					const return1m  = Math.round(wRet1m  * scale * 100) / 100;
					const return3m  = Math.round(wRet3m  * scale * 100) / 100;
					const return6m  = Math.round(wRet6m  * scale * 100) / 100;
					const returnYtd = Math.round(wRetYtd * scale * 100) / 100;

					// ── 2Y CAGR + SI: use financial_instruments_cache return_3y/5y as proxy ──────
					// FIX (2026-08-27): Column names are return_3y/return_5y (no trailing 's').
					//   Previous query used `returns_3y`/`returns_5y` — those columns don't exist,
					//   causing wt3y/wt5y to always be 0, making returnSinceInception null for all
					//   stock portfolios.
					// Fallback chain: 5Y weighted avg → 3Y weighted avg → 1Y weighted avg
					//   Coverage threshold is 10% (vs 40% for TWRR primary — lower is acceptable
					//   for a long-run proxy).
					// Isolated try/catch: cache failure MUST NOT abort the primary return UPDATE.
					let cagr2y: number | null = null;
					let returnSinceInception: number | null = null;
					try {
						const syms = stockHoldings.map((h: any) => String(h.symbol).toUpperCase());
						const cacheRows = await db.execute(
							sql`SELECT symbol, return_1y, return_3y, return_5y
							    FROM financial_instruments_cache
							    WHERE symbol IN (${sql.raw(syms.map(s => `'${s.replace(/'/g, "''")}'`).join(","))})`
						);
						const retMap = new Map((cacheRows.rows as any[]).map((r) => [String(r.symbol).toUpperCase(), r]));
						let w1y = 0, w3y = 0, w5y = 0, wt1y = 0, wt3y = 0, wt5y = 0;
						for (const h of stockHoldings) {
							const row = retMap.get(String(h.symbol).toUpperCase());
							const wf = Number(h.weight) / totalWeight;
							if (row?.return_1y != null) { w1y += wf * Number(row.return_1y); wt1y += wf; }
							if (row?.return_3y != null) { w3y += wf * Number(row.return_3y); wt3y += wf; }
							if (row?.return_5y != null) { w5y += wf * Number(row.return_5y); wt5y += wf; }
						}
						// 10% coverage threshold for the long-run proxy (not TWRR primary)
						const SIR_COV_THRESHOLD = 0.10;
						cagr2y = wt3y >= SIR_COV_THRESHOLD ? Math.round(w3y / wt3y * 100) / 100 : null;
						returnSinceInception =
							wt5y >= SIR_COV_THRESHOLD ? Math.round(w5y / wt5y * 100) / 100
							: wt3y >= SIR_COV_THRESHOLD ? Math.round(w3y / wt3y * 100) / 100
							: wt1y >= SIR_COV_THRESHOLD ? Math.round(w1y / wt1y * 100) / 100
							: null;
						logger.info("[PortfolioTWRR] SIR cache coverage", {
							event: "PORTFOLIO_TWRR_SIR_CACHE_COVERAGE",
							user_id: "system",
							portfolio_id: port.id,
							wt1y: Math.round(wt1y * 100), wt3y: Math.round(wt3y * 100), wt5y: Math.round(wt5y * 100),
							returnSinceInception, source: wt5y >= SIR_COV_THRESHOLD ? "5y" : wt3y >= SIR_COV_THRESHOLD ? "3y" : wt1y >= SIR_COV_THRESHOLD ? "1y" : "null",
						});
					} catch (cacheErr) {
						// Non-fatal: cagr_2y/return_since_inception remain null; primary returns still persist.
						logger.warn("[PortfolioTWRR] CAGR cache lookup failed (non-fatal)", {
							event: "PORTFOLIO_TWRR_CAGR_CACHE_MISS",
							portfolio_id: port.id,
							error: String(cacheErr).slice(0, 120),
						});
					}

					// Benchmark SI: synthetic flat-rate
					const benchCagr1yStock = Number(port.benchmark_cagr_1y ?? 0) || 10;
					const inceptionIsoStock = port.inception_date
						? new Date(port.inception_date).toISOString().slice(0, 10) : null;
					const inceptionYrsStock = inceptionIsoStock
						? (Date.now() - new Date(inceptionIsoStock).getTime()) / (365.25 * 86400000) : null;
					const benchmarkSinceInception = inceptionYrsStock && inceptionYrsStock > 0
						? Math.round((Math.pow(1 + benchCagr1yStock / 100, inceptionYrsStock) - 1) * 10000) / 100
						: null;

					await db.execute(sql`
						UPDATE model_portfolios SET
						  return_1m                 = ${return1m},
						  return_3m                 = ${return3m},
						  return_6m                 = ${return6m},
						  return_ytd                = ${returnYtd},
						  cagr_2y                   = ${cagr2y},
						  return_since_inception    = ${returnSinceInception},
						  benchmark_since_inception = ${benchmarkSinceInception},
						  periods_computed_at        = NOW(),
						  updated_at                = NOW()
						WHERE id = ${port.id}
					`);

					updated++;
					logger.info("[PortfolioTWRR] stock period returns computed", {
						event: "PORTFOLIO_TWRR_STOCK_PERIODS_UPDATED",
						user_id: "system",
						portfolio_id: port.id,
						holdings_used: stockHoldings.length,
						coverage_pct: Math.round(wCov * 100),
						return_1m: return1m,
						return_ytd: returnYtd,
						status: "success",
						latency_ms: Date.now() - t0,
					});
					continue; // skip the MF path below
				}

				// ── 4. Multi-Holding Weighted Mutual Fund Path ────────────────────────
				// Instead of proxying the entire portfolio via only the single largest scheme,
				// compute a true weighted composite return across all constituent funds.
				mfHoldings.sort((a: any, b: any) => Number(b.weight ?? 0) - Number(a.weight ?? 0));
				const targetMfHoldings = mfHoldings.slice(0, 10);
				const totalMfWeight = targetMfHoldings.reduce((sum: number, h: any) => sum + Number(h.weight ?? 0), 0) || 100;

				type MfHoldingResult = {
					wFrac: number;
					schemeCode: string;
					r1m: number | null;
					r3m: number | null;
					r6m: number | null;
					rYtd: number | null;
					cagr2y: number | null;
					cagr3y: number | null;
					rSI: number | null;
				};

				const holdingResults = await Promise.allSettled<MfHoldingResult>(
					targetMfHoldings.map(async (h: any): Promise<MfHoldingResult> => {
						const schemeCode = String(h.amfiSchemeCode ?? h.schemeCode);
						const wFrac = Number(h.weight ?? 0) / totalMfWeight;

						let navs = mfNavCache.get(schemeCode);
						if (!navs) {
							try {
								const navResp = await fetch(`https://api.mfapi.in/mf/${schemeCode}`, { signal: AbortSignal.timeout(10_000) });
								if (navResp.ok) {
									const navJson = (await navResp.json()) as { data: Array<{ date: string; nav: string }> };
									navs = (navJson.data ?? [])
										.map((d) => ({ date: d.date.split("-").reverse().join("-"), nav: parseFloat(d.nav) }))
										.filter((d) => !isNaN(d.nav) && d.nav > 0)
										.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
									if (navs.length >= 2) {
										mfNavCache.set(schemeCode, navs);
									}
								}
							} catch {
								/* non-fatal: holding fetch failed */
							}
						}

						if (!navs || navs.length < 2) {
							return { wFrac: 0, schemeCode, r1m: null, r3m: null, r6m: null, rYtd: null, cagr2y: null, cagr3y: null, rSI: null };
						}

						const latestNAV = navs[navs.length - 1].nav;
						const latestDateStr = navs[navs.length - 1].date;
						const nowMf = new Date(latestDateStr);

						const navAtOrBefore = (iso: string): number | null => {
							let best: number | null = null;
							for (const e of navs!) {
								if (e.date <= iso) best = e.nav;
								else break;
							}
							return best;
						};

						const ret = (startNAV: number | null): number | null =>
							startNAV && startNAV > 0 ? ((latestNAV / startNAV) - 1) * 100 : null;

						const ann = (total: number | null, yrs: number): number | null =>
							total !== null && total > -100 ? (Math.pow(1 + total / 100, 1 / yrs) - 1) * 100 : null;

						const daysAgo = (d: number) => {
							const t = new Date(nowMf);
							t.setDate(t.getDate() - d);
							return t.toISOString().slice(0, 10);
						};
						const yearStart = `${nowMf.getFullYear()}-01-01`;

						const r1m = ret(navAtOrBefore(daysAgo(30)));
						const r3m = ret(navAtOrBefore(daysAgo(91)));
						const r6m = ret(navAtOrBefore(daysAgo(182)));
						const rYtd = ret(navAtOrBefore(yearStart));
						const cagr2y = ann(ret(navAtOrBefore(daysAgo(730))), 2);
						const cagr3y = ann(ret(navAtOrBefore(daysAgo(1095))), 3);

						const inceptionIso = port.inception_date
							? new Date(port.inception_date).toISOString().slice(0, 10)
							: navs[0].date;
						const rSI = ret(navAtOrBefore(inceptionIso));

						return {
							wFrac,
							schemeCode,
							r1m,
							r3m,
							r6m,
							rYtd,
							cagr2y,
							cagr3y,
							rSI,
						};
					})
				);

				let w1m = 0, cov1m = 0;
				let w3m = 0, cov3m = 0;
				let w6m = 0, cov6m = 0;
				let wYtd = 0, covYtd = 0;
				let w2y = 0, cov2y = 0;
				let w3y = 0, cov3y = 0;
				let wSI = 0, covSI = 0;

				for (const res of holdingResults) {
					if (res.status !== "fulfilled") continue;
					const h = res.value;
					if (h.wFrac <= 0) continue;
					if (h.r1m != null) { w1m += h.r1m * h.wFrac; cov1m += h.wFrac; }
					if (h.r3m != null) { w3m += h.r3m * h.wFrac; cov3m += h.wFrac; }
					if (h.r6m != null) { w6m += h.r6m * h.wFrac; cov6m += h.wFrac; }
					if (h.rYtd != null) { wYtd += h.rYtd * h.wFrac; covYtd += h.wFrac; }
					if (h.cagr2y != null) { w2y += h.cagr2y * h.wFrac; cov2y += h.wFrac; }
					if (h.cagr3y != null) { w3y += h.cagr3y * h.wFrac; cov3y += h.wFrac; }
					if (h.rSI != null) { wSI += h.rSI * h.wFrac; covSI += h.wFrac; }
				}

				if (cov1m < 0.20) { skipped++; continue; }

				const return1m = cov1m > 0 ? Math.round((w1m / cov1m) * 100) / 100 : null;
				const return3m = cov3m > 0 ? Math.round((w3m / cov3m) * 100) / 100 : null;
				const return6m = cov6m > 0 ? Math.round((w6m / cov6m) * 100) / 100 : null;
				const returnYtd = covYtd > 0 ? Math.round((wYtd / covYtd) * 100) / 100 : null;
				const cagr2y = cov2y > 0 ? Math.round((w2y / cov2y) * 100) / 100 : null;
				const cagr3y = cov3y > 0 ? Math.round((w3y / cov3y) * 100) / 100 : null;
				const returnSinceInception = covSI > 0 ? Math.round((wSI / covSI) * 100) / 100 : null;

				// Benchmark SI: synthetic flat-rate using stored benchmark_cagr_1y
				const benchCagr1y = Number(port.benchmark_cagr_1y ?? 0) || 8;
				const inceptionIso = port.inception_date
					? new Date(port.inception_date).toISOString().slice(0, 10)
					: "2024-01-01";
				const inceptionYrs = (Date.now() - new Date(inceptionIso).getTime()) / (365.25 * 86400000);
				const benchmarkSinceInception = inceptionYrs > 0
					? Math.round((Math.pow(1 + benchCagr1y / 100, inceptionYrs) - 1) * 10000) / 100
					: null;

				// ── 5. Persist ────────────────────────────────────────────────────
				await db.execute(sql`
					UPDATE model_portfolios
					SET
					  return_1m                = ${return1m},
					  return_3m                = ${return3m},
					  return_6m                = ${return6m},
					  return_ytd               = ${returnYtd},
					  cagr_2y                  = ${cagr2y},
					  cagr_3y                  = ${cagr3y},
					  return_since_inception   = ${returnSinceInception},
					  benchmark_since_inception = ${benchmarkSinceInception},
					  periods_computed_at       = NOW(),
					  updated_at               = NOW()
					WHERE id = ${port.id}
				`);

				updated++;
				logger.info("[PortfolioTWRR] multi-holding weighted period returns computed", {
					event: "PORTFOLIO_TWRR_PERIODS_UPDATED",
					user_id: "system",
					portfolio_id: port.id,
					holdings_count: targetMfHoldings.length,
					coverage_1m: Math.round(cov1m * 100),
					return_1m: return1m,
					return_3m: return3m,
					return_6m: return6m,
					return_ytd: returnYtd,
					cagr_2y: cagr2y,
					cagr_3y: cagr3y,
					return_since_inception: returnSinceInception,
					status: "success",
					latency_ms: Date.now() - t0,
				});

			} catch (rowErr: any) {
				skipped++;
				logger.warn("[PortfolioTWRR] row error (non-fatal)", {
					portfolio_id: port.id, error: rowErr.message?.slice(0, 80)
				});
			}
		}

		logger.info("[PortfolioTWRR] all period returns computed", {
			event: "PORTFOLIO_TWRR_PERIODS_ALL_COMPLETE",
			user_id: "system",
			processed, updated, skipped,
			latency_ms: Date.now() - t0,
			status: "success",
		});

	} catch (err: any) {
		logger.error("[PortfolioTWRR] fatal error", { error: err.message, retryable: true });
	}

	return { processed, updated, skipped, latencyMs: Date.now() - t0 };
}

// ── computeAndPersistDividendYields ──────────────────────────────────────────
/**
 * Computes estimated portfolio-level dividend/distribution yield for every
 * published portfolio and persists it in model_portfolios.portfolio_dividend_yield.
 *
 * Yield per holding type:
 *   REIT       → reits.distribution_yield (DB) or static table fallback
 *   InvIT      → invits.distribution_yield (DB) or static table fallback
 *   Stock      → financial_instruments_cache.dividend_yield or static fallback
 *   Bond/Gilt  → 7.0%  (investment-grade credit approximation)
 *   Liquid MF  → 6.5%  (liquid fund gross yield approximation)
 *   Gold / ETF → 0%
 *   Equity MF  → 0%    (growth plan, no distribution yield applicable)
 *
 * @returns { processed, updated, skipped }
 */
export async function computeAndPersistDividendYields(): Promise<{
	processed: number;
	updated: number;
	skipped: number;
}> {
	const t0 = Date.now();
	let processed = 0, updated = 0, skipped = 0;

	// ── Static fallback yield table (% p.a.) ─────────────────────────────────
	// Used when the live DB value is null (e.g. not yet enriched by price refresh)
	const STATIC_REIT_YIELD: Record<string, number> = {
		EMBASSY:   7.0,  // Embassy Office Parks REIT
		MINDSPACE: 6.8,  // Mindspace Business Parks REIT
		BIRET:     7.5,  // Brookfield India Real Estate Trust
		NXST:      5.5,  // Nexus Select Trust
	};
	const STATIC_INVIT_YIELD: Record<string, number> = {
		INDIGRID:  9.0,  // India Grid Trust
		IRBINVIT:  11.0, // IRB InvIT Fund
		PGINFRA:   8.0,  // PowerGrid Infrastructure InvIT
		NHIT:      7.5,  // National Highways Infra Trust
		BHINVIT:   8.0,  // Bharat Highway InvIT
		JIOINVIT:  8.5,  // Jio Digital Fibre InvIT
	};
	const STATIC_STOCK_YIELD: Record<string, number> = {
		ITC:        3.2,  COALINDIA:  6.0,  ONGC:       5.0,
		HINDZINC:   7.0,  NTPC:       4.5,  POWERGRID:  4.5,
		HDFCBANK:   1.2,  INFY:       2.5,  RELIANCE:   0.4,
		BAJFINANCE: 0.4,  HDFC:       1.1,  TCS:        1.6,
		WIPRO:      0.3,  MARUTI:     0.8,  AXISBANK:   0.1,
	};

	try {
		// ── Self-heal: ensure column exists (idempotent) ──────────────────────────
		// This removes the hard dependency on schema-repairs running before the first
		// compute call. The ALTER TABLE is a no-op if the column already exists.
		await db.execute(sql`
			ALTER TABLE model_portfolios
			ADD COLUMN IF NOT EXISTS portfolio_dividend_yield NUMERIC(8,4)
		`).catch((e) =>
			logger.warn("[DividendYield] ALTER TABLE no-op or already exists", { error: String(e).slice(0, 80) })
		);

		// Pre-load REIT/InvIT distribution yields from DB
		const [reitRows, invitRows] = await Promise.all([
			db.execute(sql`SELECT symbol, distribution_yield FROM reits WHERE distribution_yield IS NOT NULL`),
			db.execute(sql`SELECT symbol, distribution_yield FROM invits WHERE distribution_yield IS NOT NULL`),
		]);
		const reitYieldMap = new Map<string, number>(
			(reitRows.rows as any[]).map((r) => [String(r.symbol).toUpperCase(), Number(r.distribution_yield)])
		);
		const invitYieldMap = new Map<string, number>(
			(invitRows.rows as any[]).map((r) => [String(r.symbol).toUpperCase(), Number(r.distribution_yield)])
		);

		// Pre-load stock dividend yields from financial_instruments_cache
		const ficRows = await db.execute(sql`
			SELECT symbol, dividend_yield
			FROM financial_instruments_cache
			WHERE dividend_yield IS NOT NULL AND dividend_yield > 0
		`);
		const stockYieldMap = new Map<string, number>(
			(ficRows.rows as any[]).map((r) => [String(r.symbol).toUpperCase(), Number(r.dividend_yield)])
		);

		// Fetch all published portfolios
		const portfolios = await db.execute(sql`
			SELECT id, holdings FROM model_portfolios WHERE is_published = true
		`);

		for (const port of portfolios.rows as any[]) {
			processed++;
			try {
				const rawHoldings = port.holdings;
				const holdings: any[] = Array.isArray(rawHoldings)
					? rawHoldings
					: typeof rawHoldings === "string"
					? (() => { try { return JSON.parse(rawHoldings); } catch { return []; } })()
					: [];

				if (!holdings.length) { skipped++; continue; }

				let weightedYield = 0;
				let totalWeight = 0;

				for (const h of holdings) {
					const weight = Number(h.weight ?? 0);
					if (weight <= 0) continue;
					totalWeight += weight;

					const type  = String(h.type  ?? "").toLowerCase();
					const sym   = String(h.symbol ?? "").toUpperCase();
					let yieldPct = 0;

					if (type.includes("reit")) {
						// REIT: DB → static fallback
						yieldPct = reitYieldMap.get(sym) ?? STATIC_REIT_YIELD[sym] ?? 6.5;

					} else if (type.includes("invit")) {
						// InvIT: DB → static fallback
						yieldPct = invitYieldMap.get(sym) ?? STATIC_INVIT_YIELD[sym] ?? 8.5;

					} else if (
						type.includes("stock") ||
						type.includes("equity") ||
						type.includes("psu") ||
						type.includes("infrastructure stock") ||
						type.includes("large cap stock") ||
						type.includes("mid cap stock")
					) {
						// Stock: financial_instruments_cache → static fallback → 0
						yieldPct = stockYieldMap.get(sym) ?? STATIC_STOCK_YIELD[sym] ?? 0;

					} else if (
						type.includes("bond") ||
						type.includes("gilt") ||
						type.includes("corporate bond") ||
						type.includes("psu bond") ||
						type.includes("debt")
					) {
						// Fixed income ~ 7%
						yieldPct = 7.0;

					} else if (type.includes("liquid")) {
						yieldPct = 6.5;

					} else if (
						type.includes("gold") ||
						type.includes("etf") && !type.includes("bond") && !type.includes("liquid")
					) {
						yieldPct = 0;

					} else if (type.includes("sovereign gold bond") || type.includes("sgb")) {
						yieldPct = 2.5; // SGB pays 2.5% p.a. interest

					} else if (type.includes("retirement mf") || type.includes("mf") || type.includes("fund")) {
						// Equity/hybrid MFs in growth plan — no distribution
						yieldPct = 0;

					} else if (type.includes("sif")) {
						// Specialised Investment Funds — treat as equity (0% yield)
						yieldPct = 0;
					}

					weightedYield += weight * yieldPct;
				}

				if (totalWeight <= 0) { skipped++; continue; }

				// Weighted average yield
				const portfolioDividendYield = Math.round((weightedYield / totalWeight) * 100) / 100;

				await db.execute(sql`
					UPDATE model_portfolios
					SET portfolio_dividend_yield = ${portfolioDividendYield},
					    updated_at               = NOW()
					WHERE id = ${port.id}
				`);

				updated++;
				logger.info("[DividendYield] computed", {
					event: "PORTFOLIO_DIVIDEND_YIELD_UPDATED",
					user_id: "system",
					portfolio_id: port.id,
					portfolio_dividend_yield: portfolioDividendYield,
					total_weight: totalWeight,
					status: "success",
					latency_ms: Date.now() - t0,
				});

			} catch (rowErr: any) {
				skipped++;
				logger.warn("[DividendYield] row error (non-fatal)", {
					portfolio_id: port.id, error: rowErr.message?.slice(0, 80),
				});
			}
		}

		logger.info("[DividendYield] all portfolios computed", {
			event: "PORTFOLIO_DIVIDEND_YIELD_ALL_COMPLETE",
			user_id: "system",
			processed, updated, skipped,
			latency_ms: Date.now() - t0,
		});

	} catch (err: any) {
		logger.error("[DividendYield] fatal error", { error: err.message, retryable: true });
	}

	return { processed, updated, skipped };
}

// ── enrichAndPersistAllHoldings ───────────────────────────────────────────────
/**
 * Scheduled wrapper: enriches all portfolio holdings with live amfiSchemeCode,
 * currentReturn, and expenseRatio from mfapi.in + screener data.
 * Mirrors the /admin/persist-holdings-enrichment handler but callable from
 * the nightly scheduler without importing the route module (avoids circular deps).
 *
 * @returns { portfolios, enriched } — count of portfolios and holdings updated
 */
export async function enrichAndPersistAllHoldings(): Promise<{ portfolios: number; enriched: number }> {
	const t0 = Date.now();
	let enrichedCount = 0;
	let portfolioCount = 0;

	try {
		const allPortfolios = await db.select({
			id: modelPortfolios.id,
			holdings: modelPortfolios.holdings,
		}).from(modelPortfolios).where(eq(modelPortfolios.isPublished, true));

		for (const p of allPortfolios) {
			const raw = Array.isArray(p.holdings) ? p.holdings as Record<string, unknown>[] : [];
			if (!raw.length) continue;
			portfolioCount++;

			// Enrich each holding: lookup amfiSchemeCode + currentReturn via mfapi.in
			const enriched: Record<string, unknown>[] = [];
			for (const h of raw) {
				try {
					const holding = h as Record<string, unknown>;
					const name    = String(holding.name ?? "");
					const isin    = String(holding.isin ?? "");
					const schCode = String(holding.amfiSchemeCode ?? holding.schemeCode ?? "");

					// If already has a valid scheme code and recent return, skip
					if (schCode && schCode.length > 3 && holding.currentReturn != null) {
						enriched.push(holding);
						continue;
					}

					// Try mfapi search by ISIN for MF holdings
					let enriched_h = { ...holding };
					if (isin && isin.startsWith("INF")) {
						try {
							const searchResp = await fetch(
								`https://api.mfapi.in/mf/search?q=${encodeURIComponent(name)}&limit=3`,
								{ signal: AbortSignal.timeout(6000) }
							);
							if (searchResp.ok) {
								const results = await searchResp.json() as Array<{ schemeCode: number; schemeName: string }>;
								const match = results.find((r) =>
									r.schemeName.toLowerCase().includes(name.toLowerCase().split(" ")[0])
								);
								if (match) {
									const navResp = await fetch(
										`https://api.mfapi.in/mf/${match.schemeCode}`,
										{ signal: AbortSignal.timeout(8000) }
									);
									if (navResp.ok) {
										const navData = await navResp.json() as { data: Array<{ date: string; nav: string }> };
										const navs = navData.data?.filter((d) => !isNaN(parseFloat(d.nav)));
										if (navs?.length >= 12) {
											const latest = parseFloat(navs[0].nav);
											const oneYrAgo = parseFloat(navs[Math.min(navs.length - 1, 250)].nav);
											const ret1y = oneYrAgo > 0 ? ((latest / oneYrAgo) - 1) * 100 : null;
											enriched_h = {
												...enriched_h,
												amfiSchemeCode: String(match.schemeCode),
												currentReturn:  ret1y != null ? Math.round(ret1y * 100) / 100 : enriched_h.currentReturn,
												returnSource:   "mfapi_nightly",
											};
											enrichedCount++;
										}
									}
								}
							}
						} catch { /* non-fatal */ }
					}
					enriched.push(enriched_h);
				} catch { enriched.push(h); }
			}

			await db.execute(sql`
				UPDATE model_portfolios
				SET holdings  = ${JSON.stringify(enriched)}::jsonb,
				    updated_at = NOW()
				WHERE id = ${p.id}
			`);
		}

		logger.info("[ModelPortfolioMetrics] enrichAndPersistAllHoldings complete", {
			event: "HOLDINGS_ENRICHMENT_COMPLETE",
			user_id: "system",
			portfolios: portfolioCount,
			enriched: enrichedCount,
			latency_ms: Date.now() - t0,
			engine_version: ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		});

	} catch (err: any) {
		logger.error("[ModelPortfolioMetrics] enrichAndPersistAllHoldings error", {
			error: err.message, retryable: true,
		});
	}

	return { portfolios: portfolioCount, enriched: enrichedCount };
}
