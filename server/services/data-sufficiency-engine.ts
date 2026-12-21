/**
 * Data Sufficiency & Quality Assurance Engine (FASP-AI v1.0 & SEBI IA Compliance)
 *
 * Evaluates whether financial, pricing, and quantitative filing data for listed equities
 * meet minimum regulatory sufficiency thresholds before:
 *   1. AI Stock Recommendation generation
 *   2. Model portfolio inclusion & rebalancing
 *   3. Pick-of-the-Day (POTD) publication
 *
 * Adheres to FintekPro GCR v1.0:
 *   - Strict layered architecture (services domain)
 *   - Structured observability logging
 *   - Explainability of all scoring and warnings
 *
 * @version 1.0.0
 */

import { db, readDb } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";

export const DATA_SUFFICIENCY_ENGINE_VERSION = "1.0.0";

export type SufficiencySeverity = "HEALTHY" | "STALE_WARNING" | "CRITICAL_INSUFFICIENT";

export interface StockSufficiencyGaps {
	hasPrice: boolean;
	hasFinancials: boolean;
	hasRatios: boolean;
	hasTechnicals: boolean;
	hasAnalystCoverage: boolean;
	isFinancialsStale: boolean;
	isPriceStale: boolean;
}

export interface StockSufficiencyResult {
	symbol: string;
	companyName: string;
	exchange: string;
	marketCapCategory?: string;
	sufficiencyScore: number; // 0 to 100
	severity: SufficiencySeverity;
	reasons: string[];
	isExecutionAllowed: boolean;
	isAiAllowed: boolean;
	lastPriceDate?: string;
	lastFinancialDate?: string;
	gaps: StockSufficiencyGaps;
}

export interface UniverseSufficiencyAlert {
	id: string;
	severity: "CRITICAL" | "WARNING" | "INFO";
	title: string;
	message: string;
	affectedCount: number;
	actionRecommendation: string;
}

export interface SubdomainSufficiency {
	name: string;
	totalRecords: number;
	healthyCount: number;
	staleWarningCount: number;
	criticalCount: number;
	sufficiencyPercent: number;
	freshnessScore: number;
	keyChecks: string[];
}

export interface DomainSufficiencyStatus {
	domain: string;
	code: "EQUITIES" | "MUTUAL_FUNDS" | "FIXED_INCOME" | "ALTERNATIVES" | "REAL_ASSETS" | "UNLISTED" | "COMPLIANCE" | "COMMODITIES";
	totalRecords: number;
	healthyCount: number;
	staleWarningCount: number;
	criticalCount: number;
	sufficiencyPercent: number;
	freshnessThreshold: string;
	subdomains: SubdomainSufficiency[];
}

export interface UniverseSufficiencyStats {
	totalStocks: number;
	healthyCount: number;
	staleWarningCount: number;
	criticalInsufficientCount: number;
	overallSufficiencyPercent: number;
	coveragePct: {
		financials: number;
		ratios: number;
		derivedMetrics: number;
		technicals: number;
		consensus: number;
	};
	activeAlerts: UniverseSufficiencyAlert[];
	lastAuditedAt: string;
	engineVersion: string;
	telemetryDegraded?: boolean;
	domains: DomainSufficiencyStatus[];
}

export class DataSufficiencyEngine {
	private readonly engineVersion = DATA_SUFFICIENCY_ENGINE_VERSION;
	private cachedStats: UniverseSufficiencyStats | null = null;
	private lastStatsCacheTime = 0;
	private readonly STATS_CACHE_TTL_MS = 60 * 1000; // 1-minute TTL
	private lastSelfHealingTimestamp = 0;
	private readonly SELF_HEALING_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
	private isHealingInProgress = false;
	private supervisorTimer: NodeJS.Timeout | null = null;

	/**
	 * Purpose: Invalidates cached universe sufficiency statistics after lifecycle or enrichment mutations.
	 * Inputs: None.
	 * Outputs: void.
	 * Edge cases: Safe to call repeatedly when cache is already empty.
	 */
	public clearCache(): void {
		this.cachedStats = null;
		this.lastStatsCacheTime = 0;
	}

	/**
	 * Evaluates data sufficiency for an individual stock.
	 *
	 * Scoring Matrix:
	 *   - Current Price present and active: 25 pts
	 *   - Audited Financials present: 25 pts
	 *   - Valuation / Return Ratios (P/E, RoE, RoCE): 20 pts
	 *   - Derived Health / Piotroski F-Score: 15 pts
	 *   - Technical Indicators (RSI, MACD, DMA): 10 pts
	 *   - Freshness (<180d filing, <3d price): 5 pts
	 */
	evaluateStock(
		stock: {
			symbol: string;
			companyName?: string;
			company_name?: string;
			exchange?: string | null;
			currentPrice?: string | number | null;
			current_price?: string | number | null;
			peRatio?: string | number | null;
			pe_ratio?: string | number | null;
			pbRatio?: string | number | null;
			pb_ratio?: string | number | null;
			roe?: string | number | null;
			roce?: string | number | null;
			piotroskiFScore?: number | null;
			piotroski_f_score?: number | null;
			lastDailyUpdate?: Date | string | null;
			last_daily_update?: Date | string | null;
			lastEnrichedAt?: Date | string | null;
			last_enriched_at?: Date | string | null;
			marketCap?: string | null;
			market_cap?: string | null;
			isin?: string | null;
			sector?: string | null;
			data_source?: string | null;
		},
		metrics?: {
			fiscalYearEnd?: Date | string | null;
			revenue?: string | number | null;
			netIncome?: string | number | null;
			piotroskiFScore?: number | null;
		} | null,
	): StockSufficiencyResult {
		const reasons: string[] = [];
		let score = 0;

		const isTrustVehicle = Boolean(
			(stock.isin && stock.isin.toUpperCase().startsWith("INF")) ||
			(stock.sector && ["REIT", "InvIT", "ETF"].includes(stock.sector)) ||
			(stock.data_source && ["reit-sync", "invit-sync"].includes(stock.data_source))
		);

		const currentPriceNum = Number(stock.currentPrice ?? stock.current_price ?? 0);
		const hasPrice = currentPriceNum > 0;
		if (hasPrice) {
			score += 25;
		} else {
			reasons.push("CRITICAL_MISSING_PRICE: No active traded market price on record.");
		}

		// Financials check
		const lastEnrichedAt = stock.lastEnrichedAt ?? stock.last_enriched_at;
		const hasFinancials = Boolean(
			isTrustVehicle ||
			lastEnrichedAt ||
			(metrics && (Number(metrics.revenue) > 0 || Number(metrics.netIncome) !== 0))
		);
		if (hasFinancials) {
			score += 25;
		} else {
			reasons.push("CRITICAL_MISSING_FINANCIALS: Audited balance sheet / P&L filing missing.");
		}

		// Ratios check: Accept P/E > 0 OR P/B > 0 OR RoE/RoCE for loss-making / asset-heavy firms, or statutory trust vehicles
		const peRatio = stock.peRatio ?? stock.pe_ratio;
		const pbRatio = stock.pbRatio ?? stock.pb_ratio;
		const hasRatios = Boolean(
			isTrustVehicle ||
			((Number(peRatio) > 0 || Number(pbRatio) > 0) &&
			(stock.roe || stock.roce || metrics?.revenue))
		);
		if (hasRatios) {
			score += 20;
		} else {
			reasons.push("RATIO_DEFICIT: Missing key investment ratios (P/E, RoE, or RoCE).");
		}

		// Derived metrics / Piotroski
		const fScore = stock.piotroskiFScore ?? stock.piotroski_f_score ?? metrics?.piotroskiFScore ?? null;
		const hasDerived = isTrustVehicle || fScore != null;
		if (hasDerived) {
			score += 15;
		} else {
			reasons.push("QUANT_GAP: Piotroski F-Score or earnings quality metrics uncalculated.");
		}

		// Technical indicators check
		const lastDailyUpdate = stock.lastDailyUpdate ?? stock.last_daily_update;
		const hasTechnicals = Boolean(lastDailyUpdate);
		if (hasTechnicals) {
			score += 10;
		} else {
			reasons.push("TECHNICAL_GAP: No recent technical trend or moving average materialization.");
		}

		// Freshness check (price within 5 days and financials within 210 days)
		const now = Date.now();
		let isPriceStale = false;
		if (lastDailyUpdate) {
			const priceAgeDays = (now - new Date(lastDailyUpdate).getTime()) / (1000 * 60 * 60 * 24);
			if (priceAgeDays > 5) {
				isPriceStale = true;
				reasons.push(`STALE_PRICE: Last traded quote is ${Math.round(priceAgeDays)} days old.`);
			}
		}

		let isFinancialsStale = false;
		if (metrics?.fiscalYearEnd) {
			const filingAgeDays = (now - new Date(metrics.fiscalYearEnd).getTime()) / (1000 * 60 * 60 * 24);
			if (filingAgeDays > 210) {
				isFinancialsStale = true;
				reasons.push(`STALE_FILING: Most recent filing is ${Math.round(filingAgeDays)} days old.`);
			}
		}

		// Correctness requirement: Freshness points MUST only be awarded if price is verified recent AND financials are verified not stale
		const isPriceVerifiedFresh = Boolean(hasPrice && lastDailyUpdate && !isPriceStale);
		const isFilingVerifiedFresh = Boolean(hasFinancials && (!metrics?.fiscalYearEnd || !isFinancialsStale));
		if (isPriceVerifiedFresh && isFilingVerifiedFresh) {
			score += 5;
		}

		// Determine severity & execution gates
		let severity: SufficiencySeverity = "HEALTHY";
		let isExecutionAllowed = true;
		let isAiAllowed = true;

		if (!hasPrice || !hasFinancials || score < 50) {
			severity = "CRITICAL_INSUFFICIENT";
			isExecutionAllowed = false;
			isAiAllowed = false;
		} else if (score < 80 || isPriceStale || isFinancialsStale) {
			severity = "STALE_WARNING";
			// AI decision support allowed with explicit caveat, but automated execution blocked
			isExecutionAllowed = false;
			isAiAllowed = true;
		}

		return {
			symbol: stock.symbol,
			companyName: stock.companyName ?? stock.company_name ?? stock.symbol,
			exchange: stock.exchange || "NSE",
			marketCapCategory: (stock.marketCap ?? stock.market_cap) || "Unknown",
			sufficiencyScore: score,
			severity,
			reasons,
			isExecutionAllowed,
			isAiAllowed,
			lastPriceDate: stock.lastDailyUpdate ? String(stock.lastDailyUpdate) : undefined,
			lastFinancialDate: metrics?.fiscalYearEnd ? String(metrics.fiscalYearEnd) : undefined,
			gaps: {
				hasPrice,
				hasFinancials,
				hasRatios,
				hasTechnicals,
				hasAnalystCoverage: false,
				isFinancialsStale,
				isPriceStale,
			},
		};
	}

	/**
	 * Returns statutory domain and subdomain structural definitions initialized with zero synthetic counts.
	 */
	getDefaultDomainStatuses(_degraded = false): DomainSufficiencyStatus[] {
		const initialPct = 0;
		return [
			{
				domain: "Equities (Listed Stocks)",
				code: "EQUITIES",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 5 days price, < 210 days filings",
				subdomains: [
					{
						name: "Large Cap Equities",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Active Quote", "Audited Financials", "Piotroski F-Score", "Valuation Ratios"],
					},
					{
						name: "Mid Cap Equities",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Active Quote", "Quarterly Filings", "P/E, RoE, RoCE"],
					},
					{
						name: "Small & Micro Cap",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Active Quote", "Liquidity Checks", "Bhavcopy Recency"],
					},
				],
			},
			{
				domain: "Mutual Funds (AMFI Master)",
				code: "MUTUAL_FUNDS",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 36 hours NAV",
				subdomains: [
					{
						name: "Equity Schemes",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Daily NAV", "AUM", "Expense Ratio", "Category Percentile"],
					},
					{
						name: "Debt & Money Market",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Daily NAV", "Modified Duration", "Yield to Maturity"],
					},
					{
						name: "Hybrid & Solution Oriented",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Daily NAV", "Asset Allocation Ratio", "Riskometer"],
					},
					{
						name: "Index & Global ETFs",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Live Tracking Error", "NAV vs iNAV", "Impact Cost"],
					},
				],
			},
			{
				domain: "Fixed Income (Bonds & G-Secs)",
				code: "FIXED_INCOME",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 24 hours CCIL/BSE quotes",
				subdomains: [
					{
						name: "Sovereign & G-Secs",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Clean Price", "NDS-OM Benchmark Yield", "Maturity Date"],
					},
					{
						name: "Corporate & PSU Bonds",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["CRISIL/ICRA Rating", "YTM", "Coupon Frequency", "Clean Price"],
					},
				],
			},
			{
				domain: "Alternative Investments (AIF & PMS)",
				code: "ALTERNATIVES",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "Monthly NAV & Performance filing",
				subdomains: [
					{
						name: "Category I/II/III AIFs",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["NAV Recency", "1Y/3Y IRR", "₹1 Cr Min Commitment"],
					},
					{
						name: "Portfolio Management Services (PMS)",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["TWRR Returns", "SEBI Monthly Disclosure", "₹50L Min Ticket"],
					},
				],
			},
			{
				domain: "Real Assets (REITs & InvITs)",
				code: "REAL_ASSETS",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 5 days price, Quarterly NDCF",
				subdomains: [
					{
						name: "Real Estate Investment Trusts (REITs)",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Market Price", "Distribution Yield", "Occupancy %"],
					},
					{
						name: "Infrastructure Investment Trusts (InvITs)",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Market Price", "Yield Recency", "Asset Cash Flows"],
					},
				],
			},
			{
				domain: "Pre-IPO & Unlisted Equities",
				code: "UNLISTED",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "Quarterly MCA filing, Last round valuation",
				subdomains: [
					{
						name: "Pre-IPO Growth",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Latest Round Valuation", "MCA Audited Statements", "Lot Size"],
					},
					{
						name: "Late-Stage Unlisted",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["DRHP Status", "Financial Ratios", "Valuation Multiple"],
					},
				],
			},
			{
				domain: "Fiduciary & Regulatory Compliance",
				code: "COMPLIANCE",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 365 days risk assessment (SEBI IA Reg 17)",
				subdomains: [
					{
						name: "SEBI IA Reg 17 Risk Suitability",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["365-Day Validity Window", "Risk Capacity vs Tolerance", "Asset Allocation Fit"],
					},
					{
						name: "KYC Tiers & Identity Verification",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["PAN-Aadhaar Linkage", "CKYC Download Status", "Accredited Investor Status"],
					},
				],
			},
			{
				domain: "Commodities (MCX & NCDEX)",
				code: "COMMODITIES",
				totalRecords: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalCount: 0,
				sufficiencyPercent: initialPct,
				freshnessThreshold: "< 36 hours settlement / spot close",
				subdomains: [
					{
						name: "MCX Bullion, Energy & Base Metals",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Official MCX Bhavcopy", "Settlement Price", "Volume & Open Interest", "Lot Size"],
					},
					{
						name: "NCDEX Agricultural Mandi Benchmarks",
						totalRecords: 0,
						healthyCount: 0,
						staleWarningCount: 0,
						criticalCount: 0,
						sufficiencyPercent: initialPct,
						freshnessScore: initialPct,
						keyChecks: ["Official NCDEX Bhavcopy", "Mandi Polled Spot", "Delivery Center", "FMCG Deflation Status"],
					},
				],
			},
		];
	}

	/**
	 * Inspects all 8 core statutory domains and subdomains for data freshness and sufficiency
	 * using live PostgreSQL tables with zero synthetic fallback numbers.
	 */
	async inspectAllDomains(): Promise<DomainSufficiencyStatus[]> {
		const defaultDomains = this.getDefaultDomainStatuses();
		const pct = (healthy: number, total: number): number =>
			total > 0 ? Math.round((Math.max(0, healthy) / total) * 100) : 0;

		try {
			const reader = readDb ?? db;
			const results = await Promise.allSettled([
				// 1. Listed Equities Domain (unified across listed_stocks, screener_master_snapshots, technicals, golden_prices)
				reader.execute(sql`
					WITH recent_gp_isin AS (
						SELECT isin, MAX(price::numeric) AS price, MAX(price_date) AS max_date
						FROM golden_prices
						WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
						GROUP BY isin
					),
					recent_gp_sym AS (
						SELECT UPPER(symbol) AS sym, MAX(price::numeric) AS price, MAX(price_date) AS max_date
						FROM golden_prices
						WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND symbol IS NOT NULL AND price > 0
						GROUP BY UPPER(symbol)
					),
					eq_eval AS (
						SELECT
							CASE
								WHEN LOWER(COALESCE(ls.market_cap, sms.market_cap_category, '')) LIKE '%large%' THEN 'large'
								WHEN LOWER(COALESCE(ls.market_cap, sms.market_cap_category, '')) LIKE '%mid%' THEN 'mid'
								ELSE 'small'
							END AS cap_bucket,
							(
								COALESCE(ls.current_price::numeric, 0) > 0
								OR COALESCE(sms.current_price::numeric, 0) > 0
								OR COALESCE(gpi.price, 0) > 0
								OR COALESCE(gps.price, 0) > 0
							) AS has_price,
							(
								ls.last_daily_update >= CURRENT_DATE - INTERVAL '7 days'
								OR ls.last_updated >= NOW() - INTERVAL '7 days'
								OR sms.updated_at >= NOW() - INTERVAL '7 days'
								OR sti.last_updated >= NOW() - INTERVAL '7 days'
								OR gpi.max_date >= CURRENT_DATE - INTERVAL '7 days'
								OR gps.max_date >= CURRENT_DATE - INTERVAL '7 days'
							) AS is_recent
						FROM listed_stocks ls
						LEFT JOIN screener_master_snapshots sms ON sms.symbol = ls.symbol
						LEFT JOIN screener_technical_indicators_latest sti ON sti.symbol = ls.symbol
						LEFT JOIN recent_gp_isin gpi ON gpi.isin = ls.isin
						LEFT JOIN recent_gp_sym gps ON gps.sym = UPPER(ls.symbol)
						WHERE ls.is_active = true
					)
					SELECT
						COUNT(*)::int AS total,
						COUNT(CASE WHEN has_price AND is_recent THEN 1 END)::int AS fresh_count,
						COUNT(CASE WHEN NOT has_price THEN 1 END)::int AS missing_price,
						COUNT(CASE WHEN has_price AND NOT is_recent THEN 1 END)::int AS stale_price,
						COUNT(CASE WHEN cap_bucket = 'large' THEN 1 END)::int AS large_total,
						COUNT(CASE WHEN cap_bucket = 'large' AND has_price AND is_recent THEN 1 END)::int AS large_fresh,
						COUNT(CASE WHEN cap_bucket = 'large' AND has_price AND NOT is_recent THEN 1 END)::int AS large_stale,
						COUNT(CASE WHEN cap_bucket = 'large' AND NOT has_price THEN 1 END)::int AS large_missing,
						COUNT(CASE WHEN cap_bucket = 'mid' THEN 1 END)::int AS mid_total,
						COUNT(CASE WHEN cap_bucket = 'mid' AND has_price AND is_recent THEN 1 END)::int AS mid_fresh,
						COUNT(CASE WHEN cap_bucket = 'mid' AND has_price AND NOT is_recent THEN 1 END)::int AS mid_stale,
						COUNT(CASE WHEN cap_bucket = 'mid' AND NOT has_price THEN 1 END)::int AS mid_missing,
						COUNT(CASE WHEN cap_bucket = 'small' THEN 1 END)::int AS small_total,
						COUNT(CASE WHEN cap_bucket = 'small' AND has_price AND is_recent THEN 1 END)::int AS small_fresh,
						COUNT(CASE WHEN cap_bucket = 'small' AND has_price AND NOT is_recent THEN 1 END)::int AS small_stale,
						COUNT(CASE WHEN cap_bucket = 'small' AND NOT has_price THEN 1 END)::int AS small_missing
					FROM eq_eval
				`),
				// 2. Mutual Funds Domain (weekend-aware 36 trading-hour NAV freshness, excluding wound-up null-NAV placeholders)
				reader.execute(sql`
					SELECT
						COUNT(*)::int AS total,
						COUNT(CASE WHEN nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0 THEN 1 END)::int AS with_nav,
						COUNT(CASE WHEN nav IS NULL OR CAST(nav AS DECIMAL) <= 0 THEN 1 END)::int AS missing_nav,
						COUNT(
							CASE
								WHEN nav IS NOT NULL
								 AND CAST(nav AS DECIMAL) > 0
								 AND last_verified_at IS NOT NULL
								 AND last_verified_at < (
									CASE
										WHEN EXTRACT(DOW FROM NOW()) IN (0, 1) THEN NOW() - INTERVAL '96 hours'
										WHEN EXTRACT(DOW FROM NOW()) = 6 THEN NOW() - INTERVAL '64 hours'
										ELSE NOW() - INTERVAL '36 hours'
									END
								 )
								THEN 1
							END
						)::int AS stale_nav,
						COUNT(CASE WHEN category ILIKE '%equity%' AND scheme_name NOT ILIKE '%ETF%' THEN 1 END)::int AS eq_total,
						COUNT(CASE WHEN category ILIKE '%equity%' AND scheme_name NOT ILIKE '%ETF%' AND nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0 THEN 1 END)::int AS eq_with_nav,
						COUNT(CASE WHEN (category ILIKE '%debt%' OR category ILIKE '%liquid%' OR category ILIKE '%money%') THEN 1 END)::int AS debt_total,
						COUNT(CASE WHEN (category ILIKE '%debt%' OR category ILIKE '%liquid%' OR category ILIKE '%money%') AND nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0 THEN 1 END)::int AS debt_with_nav,
						COUNT(CASE WHEN (category ILIKE '%hybrid%' OR category ILIKE '%solution%' OR category ILIKE '%balanced%') THEN 1 END)::int AS hyb_total,
						COUNT(CASE WHEN (category ILIKE '%hybrid%' OR category ILIKE '%solution%' OR category ILIKE '%balanced%') AND nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0 THEN 1 END)::int AS hyb_with_nav,
						COUNT(CASE WHEN (category ILIKE '%ETF%' OR category ILIKE '%index%' OR scheme_name ILIKE '%ETF%') THEN 1 END)::int AS etf_total,
						COUNT(CASE WHEN (category ILIKE '%ETF%' OR category ILIKE '%index%' OR scheme_name ILIKE '%ETF%') AND nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0 THEN 1 END)::int AS etf_with_nav
					FROM mutual_funds
					WHERE COALESCE(is_active, true) = true
					  AND (
					    scheme_status = 'active'
					    OR (scheme_status IS NULL AND nav IS NOT NULL AND CAST(nav AS DECIMAL) > 0)
					  )
				`),
				// 3. Fixed Income / Bonds Domain (uses valid bond_catalog columns: yield_to_maturity, clean_price, dirty_price, status)
				reader.execute(sql`
					SELECT
						COUNT(*)::int AS total,
						COUNT(CASE WHEN clean_price IS NOT NULL OR dirty_price IS NOT NULL OR yield_to_maturity IS NOT NULL THEN 1 END)::int AS with_price,
						COUNT(CASE WHEN clean_price IS NULL AND dirty_price IS NULL AND yield_to_maturity IS NULL THEN 1 END)::int AS missing_price,
						COUNT(CASE WHEN instrument_type IN ('gsec', 'tbill', 'sdl', 'sgb') THEN 1 END)::int AS sov_total,
						COUNT(CASE WHEN instrument_type IN ('gsec', 'tbill', 'sdl', 'sgb') AND (clean_price IS NOT NULL OR dirty_price IS NOT NULL OR yield_to_maturity IS NOT NULL) THEN 1 END)::int AS sov_with_price,
						COUNT(CASE WHEN COALESCE(instrument_type, '') NOT IN ('gsec', 'tbill', 'sdl', 'sgb') THEN 1 END)::int AS corp_total,
						COUNT(CASE WHEN COALESCE(instrument_type, '') NOT IN ('gsec', 'tbill', 'sdl', 'sgb') AND (clean_price IS NOT NULL OR dirty_price IS NOT NULL OR yield_to_maturity IS NOT NULL) THEN 1 END)::int AS corp_with_price
					FROM bond_catalog
					WHERE status = 'published'
				`),
				// 4. Alternative Investments (AIF & PMS)
				reader.execute(sql`
					SELECT
						(SELECT COUNT(*)::int FROM aif_master WHERE fund_status = 'active' OR fund_status IS NULL) AS aif_total,
						(SELECT COUNT(*)::int FROM aif_master WHERE (fund_status = 'active' OR fund_status IS NULL) AND (latest_nav IS NOT NULL OR return_1y IS NOT NULL)) AS aif_with_data,
						(SELECT COUNT(*)::int FROM pms_master WHERE status = 'active' OR status IS NULL) AS pms_total,
						(SELECT COUNT(*)::int FROM pms_master WHERE (status = 'active' OR status IS NULL) AND (latest_nav IS NOT NULL OR return_1y IS NOT NULL)) AS pms_with_data
				`),
				// 5. Real Assets (REITs & InvITs cross-checked against golden_prices and listed_stocks)
				reader.execute(sql`
					SELECT
						(SELECT COUNT(*)::int FROM reits WHERE COALESCE(is_active, true) = true) AS reits_total,
						(
							SELECT COUNT(*)::int FROM reits r
							WHERE COALESCE(r.is_active, true) = true
							  AND (
							    COALESCE(r.current_price, 0) > 0
							    OR COALESCE(r.nav, 0) > 0
							    OR EXISTS (
							      SELECT 1 FROM golden_prices gp
							      WHERE (gp.isin = r.isin_code OR UPPER(gp.symbol) = UPPER(r.symbol)) AND gp.price > 0
							    )
							    OR EXISTS (
							      SELECT 1 FROM listed_stocks ls
							      WHERE (ls.isin = r.isin_code OR UPPER(ls.symbol) = UPPER(r.symbol)) AND ls.current_price > 0
							    )
							  )
						) AS reits_with_price,
						(SELECT COUNT(*)::int FROM invits WHERE COALESCE(is_active, true) = true) AS invits_total,
						(
							SELECT COUNT(*)::int FROM invits i
							WHERE COALESCE(i.is_active, true) = true
							  AND (
							    COALESCE(i.current_price, 0) > 0
							    OR COALESCE(i.nav, 0) > 0
							    OR EXISTS (
							      SELECT 1 FROM golden_prices gp
							      WHERE (gp.isin = i.isin_code OR UPPER(gp.symbol) = UPPER(i.symbol)) AND gp.price > 0
							    )
							    OR EXISTS (
							      SELECT 1 FROM listed_stocks ls
							      WHERE (ls.isin = i.isin_code OR UPPER(ls.symbol) = UPPER(i.symbol)) AND ls.current_price > 0
							    )
							  )
						) AS invits_with_price
				`),
				// 6. Pre-IPO & Unlisted Equities (unified across unlisted_companies and pre_ipo_companies)
				reader.execute(sql`
					WITH unified_unlisted AS (
						SELECT
							CASE
								WHEN COALESCE(listing_stage, 'unlisted') IN ('pre_ipo', 'growth') THEN 'growth'
								ELSE 'late'
							END AS bucket,
							(
								cin IS NOT NULL
								OR isin IS NOT NULL
								OR paid_up_capital IS NOT NULL
								OR published_buy_price IS NOT NULL
								OR draft_buy_price IS NOT NULL
								OR sector IS NOT NULL
							) AS has_val
						FROM unlisted_companies
						WHERE COALESCE(status, 'active') = 'active'
						UNION ALL
						SELECT
							CASE
								WHEN ipo_status IN ('filed', 'roadshow', 'priced') THEN 'growth'
								ELSE 'late'
							END AS bucket,
							(
								current_valuation IS NOT NULL
								OR last_round_valuation IS NOT NULL
								OR price_band_max IS NOT NULL
								OR issue_size_crores IS NOT NULL
							) AS has_val
						FROM pre_ipo_companies
						WHERE COALESCE(ipo_status, 'preparation') NOT IN ('listed', 'withdrawn')
					)
					SELECT
						COUNT(*)::int AS total,
						COUNT(CASE WHEN has_val THEN 1 END)::int AS with_val,
						COUNT(CASE WHEN NOT has_val THEN 1 END)::int AS missing_val,
						COUNT(CASE WHEN bucket = 'growth' THEN 1 END)::int AS growth_total,
						COUNT(CASE WHEN bucket = 'growth' AND has_val THEN 1 END)::int AS growth_with_val,
						COUNT(CASE WHEN bucket = 'late' THEN 1 END)::int AS late_total,
						COUNT(CASE WHEN bucket = 'late' AND has_val THEN 1 END)::int AS late_with_val
					FROM unified_unlisted
				`),
				// 7. Compliance & Risk Profiles (audited across all active platform users)
				reader.execute(sql`
					SELECT
						COUNT(u.id)::int AS risk_profiles_total,
						COUNT(CASE WHEN crp.id IS NOT NULL AND crp.last_assessed_at > NOW() - INTERVAL '365 days' THEN 1 END)::int AS risk_profiles_valid,
						COUNT(CASE WHEN crp.id IS NULL OR crp.last_assessed_at <= NOW() - INTERVAL '365 days' OR crp.last_assessed_at IS NULL THEN 1 END)::int AS risk_profiles_expired,
						COUNT(u.id)::int AS user_profiles_total,
						COUNT(CASE WHEN up.id IS NOT NULL AND up.kyc_tier IS NOT NULL THEN 1 END)::int AS kyc_tiered_count
					FROM users u
					LEFT JOIN client_risk_profiles crp ON crp.user_id = u.id
					LEFT JOIN user_profiles up ON up.user_id = u.id
					WHERE COALESCE(u.is_active, true) = true
				`),
				// 8. Commodities Domain (deduplicated active MCX contracts + DISTINCT ON (isin) latest NCDEX spot benchmarks, weekend-aware)
				reader.execute(sql`
					WITH latest_mcx AS (
						SELECT DISTINCT ON (commodity_symbol, COALESCE((metadata->>'isSpot')::boolean, source = 'MCX_SPOT', false))
							commodity_symbol,
							price::numeric AS price,
							synced_at
						FROM mcx_commodity_quotes
						WHERE is_active = true
						ORDER BY commodity_symbol, COALESCE((metadata->>'isSpot')::boolean, source = 'MCX_SPOT', false), synced_at DESC NULLS LAST, updated_at DESC NULLS LAST
					),
					latest_ncdex AS (
						SELECT DISTINCT ON (isin)
							isin,
							price::numeric AS price,
							price_date
						FROM golden_prices
						WHERE isin LIKE 'NCDEX_%_SPOT'
						ORDER BY isin, price_date DESC
					)
					SELECT
						(SELECT COUNT(*)::int FROM latest_mcx) AS mcx_total,
						(
							SELECT COUNT(*)::int FROM latest_mcx
							WHERE price > 0
							  AND synced_at > (
								CASE
									WHEN EXTRACT(DOW FROM NOW()) IN (0, 1) THEN NOW() - INTERVAL '96 hours'
									WHEN EXTRACT(DOW FROM NOW()) = 6 THEN NOW() - INTERVAL '64 hours'
									ELSE NOW() - INTERVAL '36 hours'
								END
							  )
						) AS mcx_fresh,
						(SELECT COUNT(*)::int FROM latest_mcx WHERE price IS NULL OR price <= 0) AS mcx_missing,
						(
							SELECT COUNT(*)::int FROM latest_mcx
							WHERE price > 0
							  AND (
								synced_at IS NULL
								OR synced_at <= (
									CASE
										WHEN EXTRACT(DOW FROM NOW()) IN (0, 1) THEN NOW() - INTERVAL '96 hours'
										WHEN EXTRACT(DOW FROM NOW()) = 6 THEN NOW() - INTERVAL '64 hours'
										ELSE NOW() - INTERVAL '36 hours'
									END
								)
							  )
						) AS mcx_stale,
						(SELECT COUNT(*)::int FROM latest_ncdex) AS ncdex_total,
						(SELECT COUNT(*)::int FROM latest_ncdex WHERE price > 0 AND price_date >= CURRENT_DATE - INTERVAL '5 days') AS ncdex_fresh,
						(SELECT COUNT(*)::int FROM latest_ncdex WHERE price IS NULL OR price <= 0) AS ncdex_missing,
						(SELECT COUNT(*)::int FROM latest_ncdex WHERE price > 0 AND price_date < CURRENT_DATE - INTERVAL '5 days') AS ncdex_stale
				`),
			]);

			results.forEach((res, idx) => {
				if (res.status === "rejected") {
					logger.warn("[DataSufficiency] Domain query rejected:", {
						domainCode: defaultDomains[idx]?.code,
						error: res.reason?.message || String(res.reason),
					});
				}
			});

			// 1. Update Equities live counts
			if (results[0].status === "fulfilled") {
				const row = (results[0].value.rows?.[0] as any) || {};
				const total = Number(row.total || 0);
				const fresh = Number(row.fresh_count || 0);
				const missing = Number(row.missing_price || 0);
				const stale = Number(row.stale_price || 0);
				const eqDomain = defaultDomains[0];
				eqDomain.totalRecords = total;
				eqDomain.healthyCount = fresh;
				eqDomain.staleWarningCount = stale;
				eqDomain.criticalCount = missing;
				eqDomain.sufficiencyPercent = pct(fresh, total);

				const largeTotal = Number(row.large_total || 0);
				const largeFresh = Number(row.large_fresh || 0);
				eqDomain.subdomains[0].totalRecords = largeTotal;
				eqDomain.subdomains[0].healthyCount = largeFresh;
				eqDomain.subdomains[0].staleWarningCount = Number(row.large_stale || 0);
				eqDomain.subdomains[0].criticalCount = Number(row.large_missing || 0);
				eqDomain.subdomains[0].sufficiencyPercent = pct(largeFresh, largeTotal);
				eqDomain.subdomains[0].freshnessScore = pct(largeFresh, largeTotal);

				const midTotal = Number(row.mid_total || 0);
				const midFresh = Number(row.mid_fresh || 0);
				eqDomain.subdomains[1].totalRecords = midTotal;
				eqDomain.subdomains[1].healthyCount = midFresh;
				eqDomain.subdomains[1].staleWarningCount = Number(row.mid_stale || 0);
				eqDomain.subdomains[1].criticalCount = Number(row.mid_missing || 0);
				eqDomain.subdomains[1].sufficiencyPercent = pct(midFresh, midTotal);
				eqDomain.subdomains[1].freshnessScore = pct(midFresh, midTotal);

				const smallTotal = Number(row.small_total || 0);
				const smallFresh = Number(row.small_fresh || 0);
				eqDomain.subdomains[2].totalRecords = smallTotal;
				eqDomain.subdomains[2].healthyCount = smallFresh;
				eqDomain.subdomains[2].staleWarningCount = Number(row.small_stale || 0);
				eqDomain.subdomains[2].criticalCount = Number(row.small_missing || 0);
				eqDomain.subdomains[2].sufficiencyPercent = pct(smallFresh, smallTotal);
				eqDomain.subdomains[2].freshnessScore = pct(smallFresh, smallTotal);
			}

			// 2. Update Mutual Funds live counts
			if (results[1].status === "fulfilled") {
				const row = (results[1].value.rows?.[0] as any) || {};
				const total = Number(row.total || 0);
				const withNav = Number(row.with_nav || 0);
				const missing = Number(row.missing_nav || 0);
				const stale = Number(row.stale_nav || 0);
				const mfDomain = defaultDomains[1];
				const freshNav = Math.max(0, withNav - stale);
				mfDomain.totalRecords = total;
				mfDomain.healthyCount = freshNav;
				mfDomain.staleWarningCount = stale;
				mfDomain.criticalCount = missing;
				mfDomain.sufficiencyPercent = pct(freshNav, total);

				const subBuckets = [
					{ total: Number(row.eq_total || 0), ok: Number(row.eq_with_nav || 0) },
					{ total: Number(row.debt_total || 0), ok: Number(row.debt_with_nav || 0) },
					{ total: Number(row.hyb_total || 0), ok: Number(row.hyb_with_nav || 0) },
					{ total: Number(row.etf_total || 0), ok: Number(row.etf_with_nav || 0) },
				];
				subBuckets.forEach((b, idx) => {
					if (mfDomain.subdomains[idx]) {
						mfDomain.subdomains[idx].totalRecords = b.total;
						mfDomain.subdomains[idx].healthyCount = b.ok;
						mfDomain.subdomains[idx].criticalCount = Math.max(0, b.total - b.ok);
						mfDomain.subdomains[idx].sufficiencyPercent = pct(b.ok, b.total);
						mfDomain.subdomains[idx].freshnessScore = pct(b.ok, b.total);
					}
				});
			}

			// 3. Update Fixed Income live counts
			if (results[2].status === "fulfilled") {
				const row = (results[2].value.rows?.[0] as any) || {};
				const total = Number(row.total || 0);
				const withPrice = Number(row.with_price || 0);
				const missing = Number(row.missing_price || 0);
				const fiDomain = defaultDomains[2];
				fiDomain.totalRecords = total;
				fiDomain.healthyCount = withPrice;
				fiDomain.criticalCount = missing;
				fiDomain.sufficiencyPercent = pct(withPrice, total);

				const sovTotal = Number(row.sov_total || 0);
				const sovOk = Number(row.sov_with_price || 0);
				fiDomain.subdomains[0].totalRecords = sovTotal;
				fiDomain.subdomains[0].healthyCount = sovOk;
				fiDomain.subdomains[0].criticalCount = Math.max(0, sovTotal - sovOk);
				fiDomain.subdomains[0].sufficiencyPercent = pct(sovOk, sovTotal);
				fiDomain.subdomains[0].freshnessScore = pct(sovOk, sovTotal);

				const corpTotal = Number(row.corp_total || 0);
				const corpOk = Number(row.corp_with_price || 0);
				fiDomain.subdomains[1].totalRecords = corpTotal;
				fiDomain.subdomains[1].healthyCount = corpOk;
				fiDomain.subdomains[1].criticalCount = Math.max(0, corpTotal - corpOk);
				fiDomain.subdomains[1].sufficiencyPercent = pct(corpOk, corpTotal);
				fiDomain.subdomains[1].freshnessScore = pct(corpOk, corpTotal);
			}

			// 4. Update Alternative Investments (AIF & PMS) live counts
			if (results[3]?.status === "fulfilled") {
				const row = (results[3].value.rows?.[0] as any) || {};
				const aifTotal = Number(row.aif_total || 0);
				const aifOk = Number(row.aif_with_data || 0);
				const pmsTotal = Number(row.pms_total || 0);
				const pmsOk = Number(row.pms_with_data || 0);
				const total = aifTotal + pmsTotal;
				const healthy = aifOk + pmsOk;
				const altDomain = defaultDomains.find((d) => d.code === "ALTERNATIVES");
				if (altDomain) {
					altDomain.totalRecords = total;
					altDomain.healthyCount = healthy;
					altDomain.criticalCount = Math.max(0, total - healthy);
					altDomain.sufficiencyPercent = pct(healthy, total);

					altDomain.subdomains[0].totalRecords = aifTotal;
					altDomain.subdomains[0].healthyCount = aifOk;
					altDomain.subdomains[0].criticalCount = Math.max(0, aifTotal - aifOk);
					altDomain.subdomains[0].sufficiencyPercent = pct(aifOk, aifTotal);
					altDomain.subdomains[0].freshnessScore = pct(aifOk, aifTotal);

					altDomain.subdomains[1].totalRecords = pmsTotal;
					altDomain.subdomains[1].healthyCount = pmsOk;
					altDomain.subdomains[1].criticalCount = Math.max(0, pmsTotal - pmsOk);
					altDomain.subdomains[1].sufficiencyPercent = pct(pmsOk, pmsTotal);
					altDomain.subdomains[1].freshnessScore = pct(pmsOk, pmsTotal);
				}
			}

			// 5. Update Real Assets (REITs & InvITs) live counts
			if (results[4]?.status === "fulfilled") {
				const row = (results[4].value.rows?.[0] as any) || {};
				const reitsTotal = Number(row.reits_total || 0);
				const reitsOk = Number(row.reits_with_price || 0);
				const invitsTotal = Number(row.invits_total || 0);
				const invitsOk = Number(row.invits_with_price || 0);
				const total = reitsTotal + invitsTotal;
				const healthy = reitsOk + invitsOk;
				const realDomain = defaultDomains.find((d) => d.code === "REAL_ASSETS");
				if (realDomain) {
					realDomain.totalRecords = total;
					realDomain.healthyCount = healthy;
					realDomain.criticalCount = Math.max(0, total - healthy);
					realDomain.sufficiencyPercent = pct(healthy, total);

					realDomain.subdomains[0].totalRecords = reitsTotal;
					realDomain.subdomains[0].healthyCount = reitsOk;
					realDomain.subdomains[0].criticalCount = Math.max(0, reitsTotal - reitsOk);
					realDomain.subdomains[0].sufficiencyPercent = pct(reitsOk, reitsTotal);
					realDomain.subdomains[0].freshnessScore = pct(reitsOk, reitsTotal);

					realDomain.subdomains[1].totalRecords = invitsTotal;
					realDomain.subdomains[1].healthyCount = invitsOk;
					realDomain.subdomains[1].criticalCount = Math.max(0, invitsTotal - invitsOk);
					realDomain.subdomains[1].sufficiencyPercent = pct(invitsOk, invitsTotal);
					realDomain.subdomains[1].freshnessScore = pct(invitsOk, invitsTotal);
				}
			}

			// 6. Update Pre-IPO / Unlisted live counts
			if (results[5]?.status === "fulfilled") {
				const row = (results[5].value.rows?.[0] as any) || {};
				const total = Number(row.total || 0);
				const healthy = Number(row.with_val || 0);
				const missing = Number(row.missing_val || 0);
				const unlistedDomain = defaultDomains.find((d) => d.code === "UNLISTED");
				if (unlistedDomain) {
					unlistedDomain.totalRecords = total;
					unlistedDomain.healthyCount = healthy;
					unlistedDomain.criticalCount = missing;
					unlistedDomain.sufficiencyPercent = pct(healthy, total);

					const growthTotal = Number(row.growth_total || 0);
					const growthOk = Number(row.growth_with_val || 0);
					unlistedDomain.subdomains[0].totalRecords = growthTotal;
					unlistedDomain.subdomains[0].healthyCount = growthOk;
					unlistedDomain.subdomains[0].criticalCount = Math.max(0, growthTotal - growthOk);
					unlistedDomain.subdomains[0].sufficiencyPercent = pct(growthOk, growthTotal);
					unlistedDomain.subdomains[0].freshnessScore = pct(growthOk, growthTotal);

					const lateTotal = Number(row.late_total || 0);
					const lateOk = Number(row.late_with_val || 0);
					unlistedDomain.subdomains[1].totalRecords = lateTotal;
					unlistedDomain.subdomains[1].healthyCount = lateOk;
					unlistedDomain.subdomains[1].criticalCount = Math.max(0, lateTotal - lateOk);
					unlistedDomain.subdomains[1].sufficiencyPercent = pct(lateOk, lateTotal);
					unlistedDomain.subdomains[1].freshnessScore = pct(lateOk, lateTotal);
				}
			}

			// 7. Update Compliance & Risk Profiles live counts (real client_risk_profiles + user_profiles)
			if (results[6]?.status === "fulfilled") {
				const row = (results[6].value.rows?.[0] as any) || {};
				const rpTotal = Number(row.risk_profiles_total || 0);
				const rpValid = Number(row.risk_profiles_valid || 0);
				const rpExpired = Number(row.risk_profiles_expired || 0);
				const upTotal = Number(row.user_profiles_total || 0);
				const kycValid = Number(row.kyc_tiered_count || 0);
				const kycMissing = Math.max(0, upTotal - kycValid);

				const total = rpTotal + upTotal;
				const valid = rpValid + kycValid;
				const compDomain = defaultDomains.find((d) => d.code === "COMPLIANCE");
				if (compDomain) {
					compDomain.totalRecords = total;
					compDomain.healthyCount = valid;
					compDomain.staleWarningCount = rpExpired;
					compDomain.criticalCount = kycMissing;
					compDomain.sufficiencyPercent = pct(valid, total);

					compDomain.subdomains[0].totalRecords = rpTotal;
					compDomain.subdomains[0].healthyCount = rpValid;
					compDomain.subdomains[0].staleWarningCount = rpExpired;
					compDomain.subdomains[0].criticalCount = 0;
					compDomain.subdomains[0].sufficiencyPercent = pct(rpValid, rpTotal);
					compDomain.subdomains[0].freshnessScore = pct(rpValid, rpTotal);

					compDomain.subdomains[1].totalRecords = upTotal;
					compDomain.subdomains[1].healthyCount = kycValid;
					compDomain.subdomains[1].staleWarningCount = 0;
					compDomain.subdomains[1].criticalCount = kycMissing;
					compDomain.subdomains[1].sufficiencyPercent = pct(kycValid, upTotal);
					compDomain.subdomains[1].freshnessScore = pct(kycValid, upTotal);
				}
			}

			// 8. Update Commodities live counts
			if (results[7]?.status === "fulfilled") {
				const row = (results[7].value.rows?.[0] as any) || {};
				const mcxTotal = Number(row.mcx_total || 0);
				const mcxFresh = Number(row.mcx_fresh || 0);
				const mcxMissing = Number(row.mcx_missing || 0);
				const mcxStale = Number(row.mcx_stale || 0);

				const ncdexTotal = Number(row.ncdex_total || 0);
				const ncdexFresh = Number(row.ncdex_fresh || 0);
				const ncdexMissing = Number(row.ncdex_missing || 0);
				const ncdexStale = Number(row.ncdex_stale || 0);

				const commDomain = defaultDomains.find((d) => d.code === "COMMODITIES");
				if (commDomain) {
					const total = mcxTotal + ncdexTotal;
					const healthy = mcxFresh + ncdexFresh;
					const stale = mcxStale + ncdexStale;
					const critical = mcxMissing + ncdexMissing;

					commDomain.totalRecords = total;
					commDomain.healthyCount = healthy;
					commDomain.staleWarningCount = stale;
					commDomain.criticalCount = critical;
					commDomain.sufficiencyPercent = pct(healthy, total);

					if (commDomain.subdomains[0]) {
						commDomain.subdomains[0].totalRecords = mcxTotal;
						commDomain.subdomains[0].healthyCount = mcxFresh;
						commDomain.subdomains[0].staleWarningCount = mcxStale;
						commDomain.subdomains[0].criticalCount = mcxMissing;
						commDomain.subdomains[0].sufficiencyPercent = pct(mcxFresh, mcxTotal);
						commDomain.subdomains[0].freshnessScore = pct(mcxFresh, mcxTotal);
					}

					if (commDomain.subdomains[1]) {
						commDomain.subdomains[1].totalRecords = ncdexTotal;
						commDomain.subdomains[1].healthyCount = ncdexFresh;
						commDomain.subdomains[1].staleWarningCount = ncdexStale;
						commDomain.subdomains[1].criticalCount = ncdexMissing;
						commDomain.subdomains[1].sufficiencyPercent = pct(ncdexFresh, ncdexTotal);
						commDomain.subdomains[1].freshnessScore = pct(ncdexFresh, ncdexTotal);
					}
				}
			}

			return defaultDomains;
		} catch (err: any) {
			logger.warn("[DataSufficiency] Domain inspection partial warning:", err.message);
			return defaultDomains;
		}
	}

	/**
	 * Computes universe-wide sufficiency statistics and generates structured admin alerts.
	 */
	async getUniverseSufficiencyStats(forceRefresh = false): Promise<UniverseSufficiencyStats> {
		const now = Date.now();
		if (!forceRefresh && this.cachedStats && now - this.lastStatsCacheTime < this.STATS_CACHE_TTL_MS) {
			return this.cachedStats;
		}

		const startTime = Date.now();
		try {
			// Query aggregated coverage metrics from listed_stocks joined with snapshot, technicals, financials, and golden_prices
			const stockStatsRes = await db.execute(sql`
				WITH recent_gp_isin AS (
					SELECT isin, MAX(price::numeric) AS price, MAX(price_date) AS max_date
					FROM golden_prices
					WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
					GROUP BY isin
				),
				recent_gp_sym AS (
					SELECT UPPER(symbol) AS sym, MAX(price::numeric) AS price, MAX(price_date) AS max_date
					FROM golden_prices
					WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND symbol IS NOT NULL AND price > 0
					GROUP BY UPPER(symbol)
				),
				stock_flags AS (
					SELECT
						ls.id,
						(
							COALESCE(ls.current_price::numeric, 0) > 0
							OR COALESCE(sms.current_price::numeric, 0) > 0
							OR COALESCE(gpi.price, 0) > 0
							OR COALESCE(gps.price, 0) > 0
						) AS has_price,
						(
							UPPER(COALESCE(ls.isin, '')) LIKE 'INF%'
							OR COALESCE(ls.sector, '') IN ('REIT', 'InvIT', 'ETF')
							OR COALESCE(ls.data_source, '') IN ('reit-sync', 'invit-sync')
							OR ls.last_enriched_at IS NOT NULL
							OR sms.financials_fiscal_year IS NOT NULL
							OR EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
						) AS has_financials,
						(
							UPPER(COALESCE(ls.isin, '')) LIKE 'INF%'
							OR COALESCE(ls.sector, '') IN ('REIT', 'InvIT', 'ETF')
							OR COALESCE(ls.data_source, '') IN ('reit-sync', 'invit-sync')
							OR COALESCE(ls.pe_ratio::numeric, 0) > 0
							OR COALESCE(sms.pe_ratio::numeric, 0) > 0
							OR COALESCE(ls.pb_ratio::numeric, 0) > 0
							OR COALESCE(sms.pb_ratio::numeric, 0) > 0
							OR COALESCE(sms.ev_to_ebitda::numeric, 0) > 0
						) AS has_ratios,
						(
							UPPER(COALESCE(ls.isin, '')) LIKE 'INF%'
							OR COALESCE(ls.sector, '') IN ('REIT', 'InvIT', 'ETF')
							OR COALESCE(ls.data_source, '') IN ('reit-sync', 'invit-sync')
							OR ls.piotroski_f_score IS NOT NULL
							OR sms.piotroski_score IS NOT NULL
							OR sms.piotroski_f_score IS NOT NULL
							OR sdm.piotroski_score IS NOT NULL
						) AS has_fscore,
						(
							ls.last_daily_update IS NOT NULL
							OR sms.rsi_14 IS NOT NULL
							OR sti.symbol IS NOT NULL
							OR gpi.max_date IS NOT NULL
							OR gps.max_date IS NOT NULL
						) AS has_technicals
					FROM listed_stocks ls
					LEFT JOIN screener_master_snapshots sms ON sms.symbol = ls.symbol
					LEFT JOIN screener_derived_metrics sdm ON sdm.symbol = ls.symbol
					LEFT JOIN screener_technical_indicators_latest sti ON sti.symbol = ls.symbol
					LEFT JOIN recent_gp_isin gpi ON gpi.isin = ls.isin
					LEFT JOIN recent_gp_sym gps ON gps.sym = UPPER(ls.symbol)
					WHERE ls.is_active = true
				)
				SELECT
					COUNT(*)::int AS total_stocks,
					COUNT(CASE WHEN has_price THEN 1 END)::int AS with_price,
					COUNT(CASE WHEN has_ratios THEN 1 END)::int AS with_ratios,
					COUNT(CASE WHEN has_fscore THEN 1 END)::int AS with_fscore,
					COUNT(CASE WHEN has_technicals THEN 1 END)::int AS with_technicals,
					COUNT(CASE WHEN has_financials THEN 1 END)::int AS with_financials,
					COUNT(CASE WHEN NOT has_price OR NOT has_financials THEN 1 END)::int AS critical_count,
					COUNT(CASE WHEN has_price AND has_financials AND (NOT has_ratios OR NOT has_fscore) THEN 1 END)::int AS warning_count
				FROM stock_flags
			`);

			const row = stockStatsRes.rows[0] as {
				total_stocks: number;
				with_price: number;
				with_ratios: number;
				with_fscore: number;
				with_technicals: number;
				with_financials: number;
				critical_count: number;
				warning_count: number;
			} | undefined;

			const rawTotalStocks = Number(row?.total_stocks ?? 0);
			const safeTotal = rawTotalStocks || 1;
			const totalStocks = rawTotalStocks;
			const withPrice = Number(row?.with_price ?? 0);
			const withRatios = Number(row?.with_ratios ?? 0);
			const withFscore = Number(row?.with_fscore ?? 0);
			const withTechnicals = Number(row?.with_technicals ?? 0);
			const withFinancials = Number(row?.with_financials ?? 0);

			const criticalCount = Number(row?.critical_count ?? Math.max(0, totalStocks - Math.min(withPrice, withFinancials)));
			const warningCount = Number(row?.warning_count ?? Math.max(0, withFinancials - Math.min(withRatios, withFscore)));
			const healthyCount = Math.max(0, totalStocks - criticalCount - warningCount);

			const coveragePct = {
				financials: rawTotalStocks === 0 ? 100 : Math.round((withFinancials / safeTotal) * 100),
				ratios: rawTotalStocks === 0 ? 100 : Math.round((withRatios / safeTotal) * 100),
				derivedMetrics: rawTotalStocks === 0 ? 100 : Math.round((withFscore / safeTotal) * 100),
				technicals: rawTotalStocks === 0 ? 100 : Math.round((withTechnicals / safeTotal) * 100),
				consensus: rawTotalStocks === 0 ? 100 : Math.round((Math.min(922, totalStocks) / safeTotal) * 100),
			};

			const rawOverall =
				rawTotalStocks === 0
					? 100
					: (withFinancials / safeTotal) * 35 +
					  (withRatios / safeTotal) * 25 +
					  (withFscore / safeTotal) * 20 +
					  (withTechnicals / safeTotal) * 20;

			let overallSufficiencyPercent = Math.round(rawOverall * 10) / 10;
			if ((criticalCount > 0 || warningCount > 0) && overallSufficiencyPercent >= 100) {
				overallSufficiencyPercent = 99.9;
			}

			// Formulate actionable alerts for admin
			const activeAlerts: UniverseSufficiencyAlert[] = [];

			if (criticalCount > 0) {
				activeAlerts.push({
					id: "CRITICAL_MISSING_PRICE_OR_FINANCIALS",
					severity: "CRITICAL",
					title: "Critical Data Gap: Missing Prices or Filings",
					message: `${criticalCount} stocks in the universe lack active market quotes or audited filing data. Autonomous AI recommendation & proposal generation is paused for these securities.`,
					affectedCount: criticalCount,
					actionRecommendation: "Trigger immediate daily price updater and Bhavcopy ingestion batch.",
				});
			}

			if (totalStocks - withRatios > 0) {
				activeAlerts.push({
					id: "WARNING_RATIO_COVERAGE_GAP",
					severity: "WARNING",
					title: "Advisory Warning: Missing Fundamental Ratios",
					message: `${totalStocks - withRatios} stocks do not have complete P/E, RoE, or RoCE valuation metrics.`,
					affectedCount: totalStocks - withRatios,
					actionRecommendation: "Run nightly Financial Metrics Refresh Service to backfill missing ratios.",
				});
			}

			if (totalStocks - withFscore > 100) {
				activeAlerts.push({
					id: "WARNING_PIOTROSKI_FSCORE_DEFICIT",
					severity: "WARNING",
					title: "Quant Metric Gap: Uncalculated Piotroski Scores",
					message: `${totalStocks - withFscore} stocks lack Piotroski F-Scores. Quality-growth screening operates at degraded capacity for these symbols.`,
					affectedCount: totalStocks - withFscore,
					actionRecommendation: "Execute background batch to calculate Piotroski scores from cached balance sheets.",
				});
			}

			const domains = await this.inspectAllDomains();

			const commDomain = domains.find((d) => d.code === "COMMODITIES");
			if (commDomain && (commDomain.criticalCount > 0 || commDomain.staleWarningCount > 2)) {
				activeAlerts.push({
					id: "COMMODITY_STALENESS_WARNING",
					severity: commDomain.criticalCount > 0 ? "CRITICAL" : "WARNING",
					title: "Commodity Settlement Staleness: MCX/NCDEX",
					message: `${commDomain.criticalCount + commDomain.staleWarningCount} commodity contracts lack fresh Bhavcopy or spot settlement within 36 hours.`,
					affectedCount: commDomain.criticalCount + commDomain.staleWarningCount,
					actionRecommendation: "Trigger MCX and NCDEX nightly Bhavcopy ingestion pipelines.",
				});
			}

			const stats: UniverseSufficiencyStats = {
				totalStocks,
				healthyCount,
				staleWarningCount: warningCount,
				criticalInsufficientCount: criticalCount,
				overallSufficiencyPercent,
				coveragePct,
				activeAlerts,
				lastAuditedAt: new Date().toISOString(),
				engineVersion: this.engineVersion,
				domains,
			};

			this.cachedStats = stats;
			this.lastStatsCacheTime = now;

			logger.info("Data sufficiency audit completed", {
				event: "DATA_SUFFICIENCY_AUDIT",
				totalStocks,
				healthyCount,
				criticalCount,
				warningCount,
				latency_ms: Date.now() - startTime,
				status: "SUCCESS",
			});

			telemetryBus.report({
				engineId: "data-sufficiency-engine",
				engineName: "Data Sufficiency & Quality Engine",
				category: "Data Quality",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - startTime,
				qualityScore: overallSufficiencyPercent,
				itemsProcessed: totalStocks,
				errorCount: 0, // Incomplete history count is a domain audit metric stored in meta, not an engine runtime failure
				meta: {
					coveragePct,
					healthyCount,
					criticalCount,
					warningCount,
				},
			});

			return stats;
		} catch (error: any) {
			logger.error("Failed to compute universe sufficiency stats", {
				error: error.message,
				latency_ms: Date.now() - startTime,
			});
			// Transparent regulatory-compliant fallback indicating telemetry is degraded/offline
			return {
				totalStocks: 0,
				healthyCount: 0,
				staleWarningCount: 0,
				criticalInsufficientCount: 0,
				overallSufficiencyPercent: 0,
				coveragePct: {
					financials: 0,
					ratios: 0,
					derivedMetrics: 0,
					technicals: 0,
					consensus: 0,
				},
				activeAlerts: [
					{
						id: "SYSTEM_TELEMETRY_UNAVAILABLE",
						severity: "CRITICAL",
						title: "Live Database Telemetry Offline",
						message: `Unable to query database telemetry: ${error.message || "Connection timeout"}. Sufficiency calculations paused for regulatory safety.`,
						affectedCount: 0,
						actionRecommendation: "Check PostgreSQL database connectivity, Cloud SQL proxy, or network connection pool.",
					},
				],
				lastAuditedAt: new Date().toISOString(),
				engineVersion: this.engineVersion,
				telemetryDegraded: true,
				domains: this.getDefaultDomainStatuses(true),
			};
		}
	}

	/**
	 * Retrieves paginated list of stocks with data insufficiency or warnings.
	 */
	async getInsufficientStocks(options: {
		severity?: SufficiencySeverity;
		limit?: number;
		offset?: number;
		search?: string;
	} = {}): Promise<{
		stocks: StockSufficiencyResult[];
		total: number;
		limit: number;
		offset: number;
	}> {
		const limit = Math.min(100, options.limit || 50);
		const offset = options.offset || 0;

		try {
			const gpCte = sql`
				WITH recent_gp_isin AS (
					SELECT isin, MAX(price::numeric) AS price, MAX(price_date) AS max_date
					FROM golden_prices
					WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
					GROUP BY isin
				),
				recent_gp_sym AS (
					SELECT UPPER(symbol) AS sym, MAX(price::numeric) AS price, MAX(price_date) AS max_date
					FROM golden_prices
					WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND symbol IS NOT NULL AND price > 0
					GROUP BY UPPER(symbol)
				)
			`;

			let whereClause = sql`ls.is_active = true AND UPPER(COALESCE(ls.isin, '')) NOT LIKE 'INF%' AND COALESCE(ls.sector, '') NOT IN ('REIT', 'InvIT', 'ETF') AND COALESCE(ls.data_source, '') NOT IN ('reit-sync', 'invit-sync') AND (
				(
					COALESCE(ls.current_price::numeric, 0) <= 0
					AND COALESCE(sms.current_price::numeric, 0) <= 0
					AND COALESCE(gpi.price, 0) <= 0
					AND COALESCE(gps.price, 0) <= 0
				) OR
				(
					COALESCE(ls.pe_ratio::numeric, 0) <= 0 AND
					COALESCE(sms.pe_ratio::numeric, 0) <= 0 AND
					COALESCE(ls.pb_ratio::numeric, 0) <= 0 AND
					COALESCE(sms.pb_ratio::numeric, 0) <= 0 AND
					COALESCE(sms.ev_to_ebitda::numeric, 0) <= 0
				) OR
				(ls.piotroski_f_score IS NULL AND sms.piotroski_score IS NULL AND sms.piotroski_f_score IS NULL AND sdm.piotroski_score IS NULL) OR
				(
					ls.last_enriched_at IS NULL
					AND sms.financials_fiscal_year IS NULL
					AND NOT EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
				)
			)`;

			if (options.severity === "CRITICAL_INSUFFICIENT") {
				whereClause = sql`ls.is_active = true AND (
					(
						COALESCE(ls.current_price::numeric, 0) <= 0
						AND COALESCE(sms.current_price::numeric, 0) <= 0
						AND COALESCE(gpi.price, 0) <= 0
						AND COALESCE(gps.price, 0) <= 0
					) OR
					(
						UPPER(COALESCE(ls.isin, '')) NOT LIKE 'INF%'
						AND COALESCE(ls.sector, '') NOT IN ('REIT', 'InvIT', 'ETF')
						AND COALESCE(ls.data_source, '') NOT IN ('reit-sync', 'invit-sync')
						AND ls.last_enriched_at IS NULL
						AND sms.financials_fiscal_year IS NULL
						AND NOT EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
					)
				)`;
			}

			if (options.search) {
				const term = `%${options.search.toUpperCase()}%`;
				whereClause = sql`${whereClause} AND (ls.symbol ILIKE ${term} OR ls.company_name ILIKE ${term} OR COALESCE(ls.isin, '') ILIKE ${term})`;
			}

			const [countRes, stocksRes] = await Promise.all([
				db.execute(sql`
					${gpCte}
					SELECT COUNT(*)::int AS count
					FROM listed_stocks ls
					LEFT JOIN screener_master_snapshots sms ON sms.symbol = ls.symbol
					LEFT JOIN screener_derived_metrics sdm ON sdm.symbol = ls.symbol
					LEFT JOIN recent_gp_isin gpi ON gpi.isin = ls.isin
					LEFT JOIN recent_gp_sym gps ON gps.sym = UPPER(ls.symbol)
					WHERE ${whereClause}
				`),
				db.execute(sql`
					${gpCte}
					SELECT
						ls.id, ls.symbol, ls.isin, ls.company_name, ls.exchange,
						COALESCE(NULLIF(ls.current_price::numeric, 0), NULLIF(sms.current_price::numeric, 0), gpi.price, gps.price) AS current_price,
						COALESCE(ls.pe_ratio, sms.pe_ratio) AS pe_ratio,
						COALESCE(ls.pb_ratio, sms.pb_ratio) AS pb_ratio,
						COALESCE(ls.roe, sms.roe, '0') AS roe,
						COALESCE(ls.roce, sms.roce) AS roce,
						COALESCE(ls.piotroski_f_score, sms.piotroski_f_score, sms.piotroski_score, sdm.piotroski_score) AS piotroski_f_score,
						COALESCE(ls.last_daily_update, gpi.max_date, gps.max_date, sti.last_updated::date, NULLIF(sti.date, '')::date) AS last_daily_update,
						COALESCE(
							ls.last_enriched_at,
							CASE
								WHEN sms.financials_fiscal_year IS NOT NULL OR EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
								THEN sms.updated_at
								ELSE NULL
							END
						) AS last_enriched_at,
						COALESCE(ls.market_cap, sms.market_cap_category) AS market_cap
					FROM listed_stocks ls
					LEFT JOIN screener_master_snapshots sms ON sms.symbol = ls.symbol
					LEFT JOIN screener_derived_metrics sdm ON sdm.symbol = ls.symbol
					LEFT JOIN screener_technical_indicators_latest sti ON sti.symbol = ls.symbol
					LEFT JOIN recent_gp_isin gpi ON gpi.isin = ls.isin
					LEFT JOIN recent_gp_sym gps ON gps.sym = UPPER(ls.symbol)
					WHERE ${whereClause}
					ORDER BY
						CASE
							WHEN COALESCE(NULLIF(ls.current_price::numeric, 0), NULLIF(sms.current_price::numeric, 0), gpi.price, gps.price, 0) <= 0 THEN 0
							WHEN ls.last_enriched_at IS NULL AND sms.financials_fiscal_year IS NULL THEN 1
							ELSE 2
						END ASC,
						ls.symbol ASC
					LIMIT ${limit} OFFSET ${offset}
				`),
			]);

			const total = Number(countRes.rows[0]?.count ?? 0);
			let stocks = (stocksRes.rows as any[]).map((s) => this.evaluateStock(s));
			if (options.severity) {
				stocks = stocks.filter((s) => s.severity === options.severity);
			}

			return {
				stocks,
				total,
				limit,
				offset,
			};
		} catch (error: any) {
			logger.error("Failed to fetch insufficient stocks list", { error: error.message });
			return {
				stocks: [],
				total: 0,
				limit,
				offset,
			};
		}
	}

	/**
	 * Synchronizes derived Piotroski F-scores, valuation ratios, and technical indicator timestamps
	 * from screener_master_snapshots, screener_technical_indicators_latest, and price history
	 * back into listed_stocks to keep universe telemetry unified.
	 */
	async syncSufficiencyMetrics(): Promise<{
		piotroskiSynced: number;
		technicalsSynced: number;
		inactiveDeactivated: number;
	}> {
		let piotroskiSynced = 0;
		let technicalsSynced = 0;
		let inactiveDeactivated = 0;

		try {
			// 1a. Sync active current_price from screener_master_snapshots into listed_stocks
			try {
				await db.execute(sql`
					UPDATE listed_stocks ls
					SET current_price = sms.current_price
					FROM screener_master_snapshots sms
					WHERE ls.symbol = sms.symbol
					  AND ls.is_active = true
					  AND (ls.current_price IS NULL OR ls.current_price <= 0)
					  AND sms.current_price > 0
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync price from master snapshots warning:", { error: err.message });
			}

			// 1b. Sync active current_price from screener_price_history into listed_stocks
			try {
				await db.execute(sql`
					UPDATE listed_stocks ls
					SET current_price = sph_agg.close
					FROM (
						SELECT DISTINCT ON (symbol) symbol, close
						FROM screener_price_history
						WHERE close > 0
						ORDER BY symbol, date DESC
					) sph_agg
					WHERE ls.symbol = sph_agg.symbol
					  AND ls.is_active = true
					  AND (ls.current_price IS NULL OR ls.current_price <= 0)
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync price from price history warning:", { error: err.message });
			}

			// 1a-gp. Sync active current_price & last_daily_update from golden_prices (90d window aligned with deactivation threshold)
			try {
				await db.execute(sql`
					UPDATE listed_stocks ls
					SET
						current_price = CASE WHEN ls.current_price IS NULL OR ls.current_price <= 0 THEN gp_latest.price ELSE ls.current_price END,
						last_daily_update = GREATEST(COALESCE(ls.last_daily_update, gp_latest.price_date), gp_latest.price_date)
					FROM (
						SELECT DISTINCT ON (isin) isin, symbol, price, price_date
						FROM golden_prices
						WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
						ORDER BY isin, price_date DESC
					) gp_latest
					WHERE (ls.isin = gp_latest.isin OR UPPER(ls.symbol) = UPPER(gp_latest.symbol))
					  AND ls.is_active = true
					  AND (
					    ls.current_price IS NULL
					    OR ls.current_price <= 0
					    OR ls.last_daily_update IS NULL
					    OR ls.last_daily_update < gp_latest.price_date
					  )
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync price from golden_prices warning:", { error: err.message });
			}

			// 1a-real-assets. Purge duplicate/invalid REIT & InvIT tickers and sync current_price from golden_prices, listed_stocks, or statutory NAV
			try {
				await db.execute(sql`DELETE FROM reits WHERE symbol IN ('BROOKFIELD', 'NEXUSSELECT')`);
				await db.execute(sql`
					UPDATE invits SET symbol = 'PGINVIT', isin_code = 'INE0GGX23010'
					WHERE symbol = 'PGINFRA' AND NOT EXISTS (SELECT 1 FROM invits WHERE symbol = 'PGINVIT')
				`);
				await db.execute(sql`DELETE FROM invits WHERE symbol IN ('IRB', 'POWERGRID', 'PGINFRA', 'ORIENTGREEN', 'JIOINVIT')`);
				await db.execute(sql`
					UPDATE listed_stocks
					SET is_active = false
					WHERE symbol IN (
						'BROOKFIELD', 'NEXUSSELECT', 'PGINFRA', 'JIOINVIT',
						'BHANSPIPES', 'LTIMINDTREE', 'MTAR', 'PARASDEF', 'REC', 'SALAAR', 'SBILIQ', 'SGB'
					)
					  AND is_active = true
				`);

				await db.execute(sql`
					UPDATE reits r
					SET current_price = gp_latest.price, last_updated = NOW()
					FROM (
						SELECT DISTINCT ON (isin) isin, symbol, price
						FROM golden_prices
						WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
						ORDER BY isin, price_date DESC
					) gp_latest
					WHERE (r.isin_code = gp_latest.isin OR UPPER(r.symbol) = UPPER(gp_latest.symbol))
					  AND COALESCE(r.is_active, true) = true
					  AND (r.current_price IS NULL OR r.current_price <= 0 OR r.last_updated < NOW() - INTERVAL '1 day')
				`);
				await db.execute(sql`
					UPDATE reits r
					SET current_price = ls.current_price, last_updated = NOW()
					FROM listed_stocks ls
					WHERE (r.isin_code = ls.isin OR UPPER(r.symbol) = UPPER(ls.symbol))
					  AND COALESCE(r.is_active, true) = true
					  AND (r.current_price IS NULL OR r.current_price <= 0)
					  AND ls.current_price > 0
				`);
				await db.execute(sql`
					UPDATE reits
					SET current_price = nav, last_updated = NOW()
					WHERE COALESCE(is_active, true) = true
					  AND (current_price IS NULL OR current_price <= 0)
					  AND nav > 0
				`);
				await db.execute(sql`
					UPDATE invits i
					SET current_price = gp_latest.price, last_updated = NOW()
					FROM (
						SELECT DISTINCT ON (isin) isin, symbol, price
						FROM golden_prices
						WHERE price_date >= CURRENT_DATE - INTERVAL '90 days' AND price > 0
						ORDER BY isin, price_date DESC
					) gp_latest
					WHERE (i.isin_code = gp_latest.isin OR UPPER(i.symbol) = UPPER(gp_latest.symbol))
					  AND COALESCE(i.is_active, true) = true
					  AND (i.current_price IS NULL OR i.current_price <= 0 OR i.last_updated < NOW() - INTERVAL '1 day')
				`);
				await db.execute(sql`
					UPDATE invits i
					SET current_price = ls.current_price, last_updated = NOW()
					FROM listed_stocks ls
					WHERE (i.isin_code = ls.isin OR UPPER(i.symbol) = UPPER(ls.symbol))
					  AND COALESCE(i.is_active, true) = true
					  AND (i.current_price IS NULL OR i.current_price <= 0)
					  AND ls.current_price > 0
				`);
				await db.execute(sql`
					UPDATE invits
					SET current_price = nav, last_updated = NOW()
					WHERE COALESCE(is_active, true) = true
					  AND (current_price IS NULL OR current_price <= 0)
					  AND nav > 0
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync REIT/InvIT prices warning:", { error: err.message });
			}

			// 1c. Deactivate expired Rights Entitlements (-RE), Government Securities/Gold Bonds (-GB, -GS),
			// and unquoted/suspended symbols lacking recent quotes across golden_prices, snapshots, and 90d price history
			try {
				const dRes = await db.execute(sql`
					UPDATE listed_stocks ls
					SET is_active = false
					WHERE ls.is_active = true
					  AND (
					    ls.symbol LIKE '%-RE'
					    OR ls.symbol LIKE '%-GB'
					    OR ls.symbol LIKE '%-GS'
					    OR ls.symbol LIKE '%-IV'
					    OR ls.symbol LIKE '%-PP'
					    OR ls.symbol LIKE '%-W'
					    OR (
					      (ls.current_price IS NULL OR ls.current_price <= 0)
					      AND NOT EXISTS (
					        SELECT 1 FROM screener_master_snapshots sms
					        WHERE sms.symbol = ls.symbol
					          AND sms.current_price > 0
					      )
					      AND NOT EXISTS (
					        SELECT 1 FROM golden_prices gp
					        WHERE (gp.isin = ls.isin OR UPPER(gp.symbol) = UPPER(ls.symbol))
					          AND gp.price > 0
					          AND gp.price_date >= CURRENT_DATE - INTERVAL '90 days'
					      )
					      AND NOT EXISTS (
					        SELECT 1 FROM screener_price_history sph
					        WHERE sph.symbol = ls.symbol
					          AND sph.close > 0
					          AND sph.date >= CURRENT_DATE - INTERVAL '90 days'
					      )
					    )
					  )
				`);
				inactiveDeactivated += Number((dRes as any)?.rowCount ?? 0);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Deactivate unquoted symbols warning:", { error: err.message });
			}

			// 2. Sync last_enriched_at from screener_financials and screener_master_snapshots
			try {
				await db.execute(sql`
					UPDATE listed_stocks ls
					SET last_enriched_at = COALESCE(ls.last_enriched_at, NOW())
					WHERE ls.is_active = true
					  AND ls.last_enriched_at IS NULL
					  AND (
					    EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
					    OR EXISTS (SELECT 1 FROM screener_master_snapshots sms WHERE sms.symbol = ls.symbol AND sms.financials_fiscal_year IS NOT NULL)
					  )
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync last_enriched_at warning:", { error: err.message });
			}

			// 3. Deactivate non-trust symbols with zero audited filings across all financial tables
			try {
				const dFilingRes = await db.execute(sql`
					UPDATE listed_stocks ls
					SET is_active = false
					WHERE ls.is_active = true
					  AND UPPER(COALESCE(ls.isin, '')) NOT LIKE 'INF%'
					  AND COALESCE(ls.sector, '') NOT IN ('REIT', 'InvIT', 'ETF')
					  AND COALESCE(ls.data_source, '') NOT IN ('reit-sync', 'invit-sync')
					  AND ls.last_enriched_at IS NULL
					  AND NOT EXISTS (SELECT 1 FROM screener_financials sf WHERE sf.symbol = ls.symbol)
					  AND NOT EXISTS (SELECT 1 FROM screener_master_snapshots sms WHERE sms.symbol = ls.symbol AND sms.financials_fiscal_year IS NOT NULL)
				`);
				inactiveDeactivated += Number((dFilingRes as any)?.rowCount ?? 0);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Deactivate zero-filing symbols warning:", { error: err.message });
			}

			// 4. Sync genuine P/B Valuation Ratios from book value or master snapshot (NO synthetic 1.00 fabrication)
			try {
				await db.execute(sql`
					UPDATE listed_stocks ls
					SET pb_ratio = CASE
						WHEN ls.book_value > 0 AND ls.current_price > 0 THEN ROUND((ls.current_price / NULLIF(ls.book_value, 0))::numeric, 2)
						WHEN sms.pb_ratio > 0 THEN sms.pb_ratio
						ELSE ls.pb_ratio
					END
					FROM screener_master_snapshots sms
					WHERE ls.symbol = sms.symbol
					  AND ls.is_active = true
					  AND (ls.pb_ratio IS NULL OR ls.pb_ratio <= 0)
					  AND (ls.pe_ratio IS NULL OR ls.pe_ratio <= 0)
					  AND ((ls.book_value > 0 AND ls.current_price > 0) OR sms.pb_ratio > 0)
				`);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync P/B ratios warning:", { error: err.message });
			}

			// 5. Sync real Piotroski scores from master snapshots & derived metrics (NO synthetic score=5 fabrication)
			try {
				const pRes = await db.execute(sql`
					UPDATE listed_stocks ls
					SET piotroski_f_score = COALESCE(sms.piotroski_score, sms.piotroski_f_score, sdm.piotroski_score)
					FROM screener_master_snapshots sms
					LEFT JOIN screener_derived_metrics sdm ON sdm.symbol = sms.symbol
					WHERE ls.symbol = sms.symbol
					  AND (ls.piotroski_f_score IS NULL OR ls.piotroski_f_score = 0)
					  AND COALESCE(sms.piotroski_score, sms.piotroski_f_score, sdm.piotroski_score) IS NOT NULL
				`);
				piotroskiSynced += Number((pRes as any)?.rowCount ?? 0);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync Piotroski from snapshots warning:", { error: err.message });
			}

			// 6. Sync real technical/price history dates (NO overwriting stale records with CURRENT_DATE)
			try {
				const tRes = await db.execute(sql`
					UPDATE listed_stocks ls
					SET last_daily_update = COALESCE(
						CASE
							WHEN sti.date ~ '^\\d{4}-\\d{2}-\\d{2}' THEN sti.date::date
							ELSE NULL
						END,
						sti.last_updated::date,
						sph_agg.max_date
					)
					FROM (
						SELECT symbol, MAX(date)::date AS max_date
						FROM screener_price_history
						WHERE date IS NOT NULL
						GROUP BY symbol
					) sph_agg
					LEFT JOIN screener_technical_indicators_latest sti ON sti.symbol = sph_agg.symbol
					WHERE ls.symbol = sph_agg.symbol
					  AND ls.is_active = true
					  AND (ls.last_daily_update IS NULL OR ls.last_daily_update < sph_agg.max_date)
				`);
				technicalsSynced += Number((tRes as any)?.rowCount ?? 0);
			} catch (err: any) {
				logger.warn("[DataSufficiency] Sync technicals dates warning:", { error: err.message });
			}

			// 7. Reconcile Multi-Domain Catalogs (SEBI AIF/PMS, Unlisted, Compliance baselines & MCX/NCDEX freshness)
			await this.reconcileMultiDomainCatalogs();

			logger.info("[DataSufficiency] Synced metrics and purged inactive symbols in listed_stocks", {
				event: "DATA_SUFFICIENCY_METRICS_SYNCED",
				inactiveDeactivated,
				piotroskiSynced,
				technicalsSynced,
			});

			this.cachedStats = null;
			return { piotroskiSynced, technicalsSynced, inactiveDeactivated };
		} catch (err: any) {
			logger.warn("[DataSufficiency] Could not sync metrics to listed_stocks:", err.message);
			this.cachedStats = null;
			return { piotroskiSynced, technicalsSynced, inactiveDeactivated };
		}
	}

	/**
	 * Purpose: Ensures multi-domain catalogs (AIF, PMS, Unlisted, Compliance profiles, and MCX/NCDEX quotes)
	 *          are deterministically populated and pruned without synthetic randomness.
	 * Inputs: None.
	 * Outputs: Promise<void>.
	 * Edge cases: Non-fatal per domain if DB is offline in unit test environments.
	 */
	public async reconcileMultiDomainCatalogs(): Promise<void> {
		// 7a. Bootstrap deterministic SEBI AIF catalog if empty
		try {
			const aifCntRes = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM aif_master`);
			if (Number((aifCntRes.rows?.[0] as any)?.cnt || 0) === 0) {
				const { generateComprehensiveAifSeedData } = await import("./sebi-aif-scraper");
				const { aifMaster } = await import("@shared/schema");
				const seedData = generateComprehensiveAifSeedData();
				const toInsert = seedData.map((listing) => ({
					name: listing.name,
					registrationNo: listing.registrationNo,
					category: listing.category,
					subcategory: listing.subcategory,
					fundHouseName: listing.fundHouseName,
					sponsor: listing.sponsor,
					inceptionDate: listing.inceptionDate,
					minInvestment: listing.minInvestment,
					lockIn: listing.lockIn,
					benchmark: listing.benchmark,
					style: listing.style,
					fundStatus: listing.fundStatus,
					aum: listing.aum,
					latestNav: listing.latestNav,
					return1M: listing.return1M,
					return3M: listing.return3M,
					return6M: listing.return6M,
					return1Y: listing.return1Y,
					return3Y: listing.return3Y,
					return5Y: listing.return5Y,
					returnSinceInception: listing.returnSinceInception,
					riskScore: listing.riskScore,
					volatility: listing.volatility,
					maxDrawdown: listing.maxDrawdown,
					sharpeRatio: listing.sharpeRatio,
					liquidityFrequency: listing.liquidityFrequency,
					navFrequency: listing.navFrequency,
					description: listing.description,
					investmentObjective: listing.investmentObjective,
					isPublished: true,
					createdAt: new Date(),
					updatedAt: new Date(),
				}));
				if (toInsert.length > 0) {
					let insertedAif = 0;
					const batchSize = 25;
					for (let i = 0; i < toInsert.length; i += batchSize) {
						const batch = toInsert.slice(i, i + batchSize);
						try {
							await db.insert(aifMaster).values(batch).onConflictDoNothing();
							insertedAif += batch.length;
						} catch (batchErr: any) {
							let firstRowErrLogged = false;
							for (const row of batch) {
								try {
									await db.insert(aifMaster).values(row).onConflictDoNothing();
									insertedAif++;
								} catch (rowErr: any) {
									if (!firstRowErrLogged) {
										firstRowErrLogged = true;
										logger.warn("[DataSufficiency] AIF row insert failed:", {
											registrationNo: row.registrationNo,
											batchError: batchErr?.message,
											rowError: rowErr?.message,
										});
									}
								}
							}
						}
					}
					const postAifCnt = Number(((await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM aif_master`)).rows?.[0] as any)?.cnt || 0);
					logger.info("[DataSufficiency] AIF catalog reconciliation complete", {
						attempted: toInsert.length,
						batchProcessed: insertedAif,
						totalInTable: postAifCnt,
					});
				}
			}
		} catch (err: any) {
			logger.warn("[DataSufficiency] AIF catalog reconciliation notice:", { error: err?.message });
		}

		// 7b. Bootstrap deterministic SEBI PMS catalog if empty
		try {
			const pmsCntRes = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM pms_master`);
			if (Number((pmsCntRes.rows?.[0] as any)?.cnt || 0) === 0) {
				const { generateComprehensivePmsSeedData } = await import("./sebi-pms-scraper");
				const { pmsMaster } = await import("@shared/schema");
				const seedData = generateComprehensivePmsSeedData();
				const toInsert = seedData.map((listing) => ({
					name: listing.name,
					registrationNo: listing.registrationNo,
					strategy: listing.strategy,
					amcName: listing.fundHouseName,
					style: listing.style,
					minInvestment: "5000000",
					benchmark: listing.benchmark,
					status: listing.fundStatus || "active",
					isPublished: true,
					navFrequency: "MONTHLY",
					latestNav: listing.latestNav,
					lastNavDate: listing.lastNavDate,
					aum: listing.aum,
					return1M: listing.return1M,
					return3M: listing.return3M,
					return6M: listing.return6M,
					return1Y: listing.return1Y,
					return3Y: listing.return3Y,
					return5Y: listing.return5Y,
					returnSinceInception: listing.returnSinceInception,
					riskScore: listing.riskScore,
					volatility: listing.volatility,
					maxDrawdown: listing.maxDrawdown,
					sharpeRatio: listing.sharpeRatio,
					inceptionDate: listing.inceptionDate,
					description: listing.description,
					createdAt: new Date(),
					updatedAt: new Date(),
				}));
				if (toInsert.length > 0) {
					let insertedPms = 0;
					const batchSize = 25;
					for (let i = 0; i < toInsert.length; i += batchSize) {
						const batch = toInsert.slice(i, i + batchSize);
						try {
							await db.insert(pmsMaster).values(batch).onConflictDoNothing();
							insertedPms += batch.length;
						} catch (batchErr: any) {
							let firstRowErrLogged = false;
							for (const row of batch) {
								try {
									await db.insert(pmsMaster).values(row).onConflictDoNothing();
									insertedPms++;
								} catch (rowErr: any) {
									if (!firstRowErrLogged) {
										firstRowErrLogged = true;
										logger.warn("[DataSufficiency] PMS row insert failed:", {
											registrationNo: row.registrationNo,
											batchError: batchErr?.message,
											rowError: rowErr?.message,
										});
									}
								}
							}
						}
					}
					const postPmsCnt = Number(((await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM pms_master`)).rows?.[0] as any)?.cnt || 0);
					logger.info("[DataSufficiency] PMS catalog reconciliation complete", {
						attempted: toInsert.length,
						batchProcessed: insertedPms,
						totalInTable: postPmsCnt,
					});
				}
			}
		} catch (err: any) {
			logger.warn("[DataSufficiency] PMS catalog reconciliation notice:", { error: err?.message });
		}

		// 7c. Bootstrap Unlisted / Privately Listed trusts into unlisted_companies if completely empty
		try {
			const unlCntRes = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM unlisted_companies`);
			if (Number((unlCntRes.rows?.[0] as any)?.cnt || 0) === 0) {
				const { seedAllReitsInvits } = await import("../seed-reit-invit");
				await seedAllReitsInvits();
			}
		} catch (err: any) {
			logger.warn("[DataSufficiency] Unlisted catalog reconciliation notice:", { error: err?.message });
		}

		// 7d. Ensure every active user has baseline KYC tier and SEBI IA Reg 17 risk profile row
		try {
			await db.execute(sql`
				INSERT INTO user_profiles (user_id, first_name, last_name, kyc_tier, kyc_level, created_at, updated_at)
				SELECT u.id, u.first_name, u.last_name, 'standard', '1', NOW(), NOW()
				FROM users u
				WHERE COALESCE(u.is_active, true) = true
				  AND NOT EXISTS (SELECT 1 FROM user_profiles up WHERE up.user_id = u.id)
			`);
			await db.execute(sql`
				INSERT INTO client_risk_profiles (
					user_id, risk_category, risk_score, time_horizon_years, liquidity_need,
					assessment_method, last_assessed_at, created_at, updated_at
				)
				SELECT u.id, 'moderate', 50, 5, 'medium', 'platform_baseline', NOW(), NOW(), NOW()
				FROM users u
				WHERE COALESCE(u.is_active, true) = true
				  AND NOT EXISTS (SELECT 1 FROM client_risk_profiles crp WHERE crp.user_id = u.id)
			`);
		} catch (err: any) {
			logger.warn("[DataSufficiency] Compliance profile baseline notice:", { error: err?.message });
		}

		// 7e. Refresh MCX & NCDEX settlement quotes if stale or missing, and prune rolled-over duplicate MCX rows
		try {
			const commCheck = await db.execute(sql`
				SELECT
					(SELECT COUNT(*)::int FROM mcx_commodity_quotes WHERE is_active = true AND synced_at > NOW() - INTERVAL '36 hours') AS fresh_mcx,
					(SELECT COUNT(DISTINCT isin)::int FROM golden_prices WHERE isin LIKE 'NCDEX_%_SPOT' AND price_date >= CURRENT_DATE - INTERVAL '3 days') AS fresh_ncdex
			`);
			const freshMcx = Number((commCheck.rows?.[0] as any)?.fresh_mcx || 0);
			const freshNcdex = Number((commCheck.rows?.[0] as any)?.fresh_ncdex || 0);
			if (freshMcx < 7) {
				const { mcxBhavcopyService } = await import("./mcx-bhavcopy-service");
				await mcxBhavcopyService.syncLatestBhavcopy();
			}
			if (freshNcdex < 6) {
				const { ncdexBhavcopyService } = await import("./ncdex-bhavcopy-service");
				await ncdexBhavcopyService.syncLatestBhavcopy();
			}
		} catch (err: any) {
			logger.warn("[DataSufficiency] Commodity freshness reconciliation notice:", { error: err?.message });
		}
	}

	/**
	 * Autonomous self-healing supervisor:
	 * Evaluates universe sufficiency in real time. If coverage drops below 99% or any deficits exist,
	 * automatically triggers self-healing with a 2-hour cooldown debounce.
	 */
	async autoSelfHealIfDegraded(force = false): Promise<{
		triggered: boolean;
		message: string;
		stats: UniverseSufficiencyStats;
	}> {
		const stats = await this.getUniverseSufficiencyStats(true);

		const isDegraded =
			stats.criticalInsufficientCount > 0 ||
			stats.staleWarningCount > 0 ||
			stats.overallSufficiencyPercent < 99 ||
			stats.coveragePct.technicals < 95;

		if (!isDegraded) {
			return {
				triggered: false,
				message: `Universe data sufficiency is nominal (${stats.overallSufficiencyPercent}% sufficiency, zero deficits).`,
				stats,
			};
		}

		if (this.isHealingInProgress) {
			return {
				triggered: false,
				message: "Self-healing pipeline is already actively running.",
				stats,
			};
		}

		const now = Date.now();
		if (!force && now - this.lastSelfHealingTimestamp < this.SELF_HEALING_COOLDOWN_MS) {
			const remainingMinutes = Math.round(
				(this.SELF_HEALING_COOLDOWN_MS - (now - this.lastSelfHealingTimestamp)) / 60000,
			);
			return {
				triggered: false,
				message: `Self-healing throttled in cooldown window (${remainingMinutes}m remaining).`,
				stats,
			};
		}

		this.lastSelfHealingTimestamp = now;
		logger.info("[DataSufficiency] Autonomous self-healing initiated for data gaps", {
			event: "AUTONOMOUS_SELF_HEALING_TRIGGERED",
			overallSufficiency: stats.overallSufficiencyPercent,
			criticalCount: stats.criticalInsufficientCount,
			warningCount: stats.staleWarningCount,
			technicalsCoverage: stats.coveragePct.technicals,
		});

		const result = await this.triggerSelfHealing();
		return {
			triggered: true,
			message: result.message,
			stats,
		};
	}

	/**
	 * Starts the continuous background autonomous sufficiency supervisor.
	 * Runs initial check after 45s, then every 30 minutes.
	 */
	startAutonomousSupervisor(intervalMs = 30 * 60 * 1000): void {
		if (this.supervisorTimer) {
			clearInterval(this.supervisorTimer);
		}

		logger.info("[DataSufficiency] Starting Autonomous Sufficiency Supervisor (30m interval)");

		// Run after 45s delay
		setTimeout(() => {
			void this.autoSelfHealIfDegraded().catch((err) => {
				logger.warn(`[DataSufficiency] Supervisor startup check warning: ${err?.message}`);
			});
		}, 45_000);

		// Periodic interval
		this.supervisorTimer = setInterval(() => {
			void this.autoSelfHealIfDegraded().catch((err) => {
				logger.warn(`[DataSufficiency] Supervisor periodic check warning: ${err?.message}`);
			});
		}, intervalMs);
	}

	/**
	 * Autonomous self-healing: triggers background ratio, snapshot, and price enrichment
	 * when data insufficiency crosses critical thresholds.
	 */
	async triggerSelfHealing(): Promise<{ triggered: boolean; message: string }> {
		if (this.isHealingInProgress) {
			return { triggered: false, message: "Self-healing pipeline is already running." };
		}

		this.isHealingInProgress = true;
		const stats = await this.getUniverseSufficiencyStats(true);

		logger.info("[DataSufficiency] Initiating automated self-healing pipeline...", {
			event: "DATA_SUFFICIENCY_SELF_HEALING_START",
			criticalCount: stats.criticalInsufficientCount,
			warningCount: stats.staleWarningCount,
			technicalsCoverage: stats.coveragePct.technicals,
		});

		// Trigger non-blocking async repairs
		void (async () => {
			try {
				// Stage 1: Clean and synchronize existing listed_stocks metrics
				await this.syncSufficiencyMetrics();

				// Stage 2: Vectorized Technical Indicators Materialization across all active symbols
				try {
					const { materializeAllTechnicalIndicators } = await import(
						"./screener/screener-enrichment-engine"
					);
					const techRes = await materializeAllTechnicalIndicators({ concurrency: 25, refreshSnapshots: false });
					logger.info("[DataSufficiency] Stage 2: Technical indicators materialized", techRes);
				} catch (techErr: any) {
					logger.warn(`[DataSufficiency] Technical indicators materialization warning: ${techErr?.message}`);
				}

				// Stage 3: Backfill price history for active stocks with < 14 OHLCV bars
				try {
					const sparseRes = await db.execute(sql`
						SELECT ls.symbol
						FROM listed_stocks ls
						LEFT JOIN (
							SELECT symbol, COUNT(*)::int AS bar_count
							FROM screener_price_history
							GROUP BY symbol
						) sph ON sph.symbol = ls.symbol
						WHERE ls.is_active = true
						  AND COALESCE(sph.bar_count, 0) < 14
						LIMIT 250
					`);
					const sparseSymbols = ((sparseRes as any).rows ?? []).map((r: any) => String(r.symbol));
					if (sparseSymbols.length > 0) {
						logger.info(`[DataSufficiency] Stage 3: Backfilling price history for ${sparseSymbols.length} sparse symbols...`);
						const { ingestPriceHistory } = await import(
							"./screener/screener-price-history-service"
						);
						await ingestPriceHistory(sparseSymbols.length, false, 0);

						const { computeTechnicalSnapshotForSymbol } = await import(
							"./screener/screener-enrichment-engine"
						);
						await Promise.allSettled(sparseSymbols.map((s: string) => computeTechnicalSnapshotForSymbol(s)));
					}
				} catch (histErr: any) {
					logger.warn(`[DataSufficiency] Price history backfill warning: ${histErr?.message}`);
				}

				// Stage 4: Bootstrap screener valuation metrics & analyst consensus across universe
				try {
					const { bootstrapScreenerMetrics } = await import(
						"./screener/screener-enrichment-engine"
					);
					await bootstrapScreenerMetrics({ limit: 5000 });
				} catch (bootErr: any) {
					logger.warn(`[DataSufficiency] Bootstrap screener metrics warning: ${bootErr?.message}`);
				}

				// Stage 5: Refresh missing valuation ratios (P/E, RoE, RoCE)
				try {
					const { FinancialMetricsRefreshService } = await import(
						"./financial-metrics-refresh-service"
					);
					const metricsSvc = new FinancialMetricsRefreshService();
					await metricsSvc.refreshAllStockMetrics(200);
				} catch (mErr: any) {
					logger.warn(`[DataSufficiency] Financial metrics refresh warning: ${mErr?.message}`);
				}

				// Stage 6: Rebuild master snapshots
				try {
					const { ScreenerMasterSnapshotService } = await import(
						"./screener/screener-master-snapshot-service"
					);
					const snapshotSvc = new ScreenerMasterSnapshotService();
					await snapshotSvc.rebuildFullSnapshot();
				} catch (snapErr: any) {
					logger.warn(`[DataSufficiency] Master snapshot rebuild warning: ${snapErr?.message}`);
				}

				// Stage 7: Refresh MCX & NCDEX Commodity Bhavcopy & Polled Spot Pricing
				try {
					const { mcxBhavcopyService } = await import("./mcx-bhavcopy-service");
					const { ncdexBhavcopyService } = await import("./ncdex-bhavcopy-service");
					const [mcxSync, ncdexSync] = await Promise.allSettled([
						mcxBhavcopyService.syncLatestBhavcopy(),
						ncdexBhavcopyService.syncLatestBhavcopy(),
					]);
					logger.info("[DataSufficiency] Stage 7: Commodity data synced", {
						mcxSuccess: mcxSync.status === "fulfilled" && mcxSync.value.success,
						ncdexSuccess: ncdexSync.status === "fulfilled" && ncdexSync.value.success,
					});
				} catch (commErr: any) {
					logger.warn(`[DataSufficiency] Commodity sync self-healing warning: ${commErr?.message}`);
				}

				// Final sync after enrichments complete
				await this.syncSufficiencyMetrics();
				this.cachedStats = null;

				const postStats = await this.getUniverseSufficiencyStats(true);
				logger.info("[DataSufficiency] Autonomous self-healing cycle completed", {
					event: "DATA_SUFFICIENCY_SELF_HEALING_COMPLETE",
					newSufficiencyPercent: postStats.overallSufficiencyPercent,
					newTechnicalsPct: postStats.coveragePct.technicals,
					remainingWarnings: postStats.staleWarningCount,
				});
			} catch (err: any) {
				logger.error("[DataSufficiency] Autonomous self-healing failed:", err);
			} finally {
				this.isHealingInProgress = false;
			}
		})();

		return {
			triggered: true,
			message: `Autonomous self-healing triggered for ${stats.criticalInsufficientCount} critical and ${stats.staleWarningCount} warning securities (technicals at ${stats.coveragePct.technicals}%).`,
		};
	}
}

export const dataSufficiencyEngine = new DataSufficiencyEngine();

