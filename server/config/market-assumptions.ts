/**
 * @module market-assumptions
 * @description Single Source of Truth (SSOT) for institutional Indian market rate assumptions.
 *
 * Replaces scattered hardcoded risk-free rates (6.0%, 6.5%, 7.0%, 7.1%, 7.15%)
 * across quantitative, mutual-fund, fixed-income, derivatives, and backtesting engines.
 */

export const MARKET_ASSUMPTIONS_VERSION = "2026-12.1";

/** Default India 10Y G-Sec yield (decimal, 7.15% p.a.) aligned with Python config.py */
export const DEFAULT_INDIA_10Y_GSEC_YIELD = Number(
	process.env.FINTEK_RF_ANNUAL ?? 0.0715,
);

/** Default India 10Y G-Sec yield in percentage points (7.15) */
export const DEFAULT_INDIA_10Y_GSEC_YIELD_PCT = Number(
	(DEFAULT_INDIA_10Y_GSEC_YIELD * 100).toFixed(4),
);

/** Default RBI Policy Repo Rate (%) — RBI MPC Dec 4, 2026 (+50 bps hike to 6.00%) */
export const DEFAULT_RBI_REPO_RATE_PCT = 6.0;

/** Default RBI Monetary Policy Committee stance — Dec 4, 2026 */
export const DEFAULT_RBI_POLICY_STANCE = "CALIBRATED_TIGHTENING" as const;

/** Default India Core CPI YoY (%) — overridden by golden_prices MACRO_IN_CORE_CPI when available */
export const DEFAULT_INDIA_CORE_CPI_PCT = 4.1;

/** Default AMFI Monthly Mutual Fund SIP Inflow (₹ Crore) — overridden by golden_prices MACRO_AMFI_SIP when available */
export const DEFAULT_AMFI_MONTHLY_SIP_CR = 26500;

/** Unified pure FPI extreme short-positioning squeeze threshold (FII long share <= 22%) */
export const FPI_SHORT_SQUEEZE_THRESHOLD = 0.22;

/** Composite contrarian squeeze threshold when paired with strong DII absorption (> 1.2x) */
export const FPI_CONTRARIAN_SQUEEZE_WITH_DII_THRESHOLD = 0.40;

/** Trading days per year (NSE/BSE convention) */
export const NSE_TRADING_DAYS_PER_YEAR = 252;

let _cachedGsecYield: { value: number; expiresAt: number } | null = null;
const GSEC_CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * Fetches live India 10Y G-Sec yield (decimal, e.g. 0.0715) via CCIL market benchmarks
 * with automatic 15-minute caching and deterministic fallback to DEFAULT_INDIA_10Y_GSEC_YIELD.
 */
export async function getIndia10YGSecYield(): Promise<{
	yieldDecimal: number;
	yieldPercent: number;
	isLive: boolean;
	source: string;
}> {
	if (_cachedGsecYield && _cachedGsecYield.expiresAt > Date.now()) {
		return {
			yieldDecimal: _cachedGsecYield.value,
			yieldPercent: Number((_cachedGsecYield.value * 100).toFixed(4)),
			isLive: true,
			source: "ccil-cached",
		};
	}

	try {
		const { ccilMarketService } = await import("../services/ccil-market-service");
		const res = await ccilMarketService.getSovereignBenchmarks();
		const tenYear = res?.data?.sovereignYields?.find((y: { tenor: string; yieldPercent: number }) => y.tenor === "10Y");
		if (res?.success && tenYear && tenYear.yieldPercent > 3 && tenYear.yieldPercent < 12) {
			const decimal = Number((tenYear.yieldPercent / 100).toFixed(6));
			_cachedGsecYield = {
				value: decimal,
				expiresAt: Date.now() + GSEC_CACHE_TTL_MS,
			};
			return {
				yieldDecimal: decimal,
				yieldPercent: tenYear.yieldPercent,
				isLive: true,
				source: "ccil-live",
			};
		}
	} catch {
		// Fall back deterministically to canonical 10Y G-Sec benchmark
	}

	return {
		yieldDecimal: DEFAULT_INDIA_10Y_GSEC_YIELD,
		yieldPercent: DEFAULT_INDIA_10Y_GSEC_YIELD_PCT,
		isLive: false,
		source: "canonical-default",
	};
}
