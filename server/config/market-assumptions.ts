/**
 * @module market-assumptions
 * @description Single Source of Truth (SSOT) for institutional Indian market rate assumptions,
 *              backed by live-hydrated Sovereign Yield Curve data (`sovereign_yield_curve` +
 *              CCIL/FBIL/NSE NCB/Yahoo feeds) covering 2Y, 5Y, and 10Y G-Sec benchmarks.
 *
 * Replaces scattered hardcoded risk-free & short-end sovereign rates across quantitative,
 * Daily Market Brief, mutual-fund, fixed-income, derivatives, valuation, and backtesting engines.
 */

export const MARKET_ASSUMPTIONS_VERSION = "2026-12.3";

/** Default India 10Y G-Sec yield (decimal, 7.15% p.a.) aligned with Python config.py */
export const DEFAULT_INDIA_10Y_GSEC_YIELD = Number(
	process.env.FINTEK_RF_ANNUAL ?? 0.0715,
);

/** Default India 10Y G-Sec yield in percentage points (7.15) */
export const DEFAULT_INDIA_10Y_GSEC_YIELD_PCT = Number(
	(DEFAULT_INDIA_10Y_GSEC_YIELD * 100).toFixed(4),
);

/** Default India 5Y G-Sec yield (decimal, 6.85% p.a.) */
export const DEFAULT_INDIA_5Y_GSEC_YIELD = Number(
	process.env.FINTEK_5Y_GSEC_ANNUAL ?? 0.0685,
);

/** Default India 5Y G-Sec yield in percentage points (6.85) */
export const DEFAULT_INDIA_5Y_GSEC_YIELD_PCT = Number(
	(DEFAULT_INDIA_5Y_GSEC_YIELD * 100).toFixed(4),
);

/** Default India 2Y G-Sec yield (decimal, 6.55% p.a.) — short-end anchor for Daily Market Brief & 10Y-2Y slope */
export const DEFAULT_INDIA_2Y_GSEC_YIELD = Number(
	process.env.FINTEK_2Y_GSEC_ANNUAL ?? 0.0655,
);

/** Default India 2Y G-Sec yield in percentage points (6.55) */
export const DEFAULT_INDIA_2Y_GSEC_YIELD_PCT = Number(
	(DEFAULT_INDIA_2Y_GSEC_YIELD * 100).toFixed(4),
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

interface HydratedGsecEntry {
	value: number;
	isLive: boolean;
	source: string;
	updatedAt: string;
	expiresAt: number;
}

let _cachedGsec10YYield: HydratedGsecEntry | null = null;
let _cachedGsec2YYield: HydratedGsecEntry | null = null;
let _cachedGsec5YYield: HydratedGsecEntry | null = null;
const GSEC_CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * Purpose: Hydrate the in-memory 10Y G-Sec SSOT cache so synchronous quantitative
 *          engines (`getLiveIndia10YGSecYieldSync()`) immediately reflect live market or DB yields.
 * Inputs: yieldValue (decimal e.g. 0.0718 or percentage e.g. 7.18), source, isLive, ttlMs.
 * Outputs: void.
 * Edge cases: Rejects implausible sovereign yields outside (3%, 15%) to prevent bad-tick poisoning.
 */
export function setHydratedIndia10YGSecYield(
	yieldValue: number,
	source = "sovereign-yield-curve",
	isLive = true,
	ttlMs = GSEC_CACHE_TTL_MS,
): void {
	if (!Number.isFinite(yieldValue)) return;
	const decimal = yieldValue > 1 ? yieldValue / 100 : yieldValue;
	if (decimal < 0.03 || decimal > 0.15) return;
	_cachedGsec10YYield = {
		value: Number(decimal.toFixed(6)),
		isLive,
		source,
		updatedAt: new Date().toISOString(),
		expiresAt: Date.now() + Math.max(5_000, ttlMs),
	};
}

/**
 * Purpose: Hydrate the in-memory 2Y G-Sec SSOT cache for Daily Market Brief, 10Y-2Y term-spread,
 *          and short-duration fixed-income engines.
 * Inputs: yieldValue (decimal e.g. 0.0655 or percentage e.g. 6.55), source, isLive, ttlMs.
 * Outputs: void.
 * Edge cases: Rejects implausible sovereign yields outside (3%, 15%).
 */
export function setHydratedIndia2YGSecYield(
	yieldValue: number,
	source = "sovereign-yield-curve",
	isLive = true,
	ttlMs = GSEC_CACHE_TTL_MS,
): void {
	if (!Number.isFinite(yieldValue)) return;
	const decimal = yieldValue > 1 ? yieldValue / 100 : yieldValue;
	if (decimal < 0.03 || decimal > 0.15) return;
	_cachedGsec2YYield = {
		value: Number(decimal.toFixed(6)),
		isLive,
		source,
		updatedAt: new Date().toISOString(),
		expiresAt: Date.now() + Math.max(5_000, ttlMs),
	};
}

/**
 * Purpose: Hydrate the in-memory 5Y G-Sec SSOT cache for belly-of-curve analytics.
 * Inputs: yieldValue (decimal or percentage), source, isLive, ttlMs.
 * Outputs: void.
 * Edge cases: Rejects implausible sovereign yields outside (3%, 15%).
 */
export function setHydratedIndia5YGSecYield(
	yieldValue: number,
	source = "sovereign-yield-curve",
	isLive = true,
	ttlMs = GSEC_CACHE_TTL_MS,
): void {
	if (!Number.isFinite(yieldValue)) return;
	const decimal = yieldValue > 1 ? yieldValue / 100 : yieldValue;
	if (decimal < 0.03 || decimal > 0.15) return;
	_cachedGsec5YYield = {
		value: Number(decimal.toFixed(6)),
		isLive,
		source,
		updatedAt: new Date().toISOString(),
		expiresAt: Date.now() + Math.max(5_000, ttlMs),
	};
}

/**
 * Purpose: Clear all hydrated G-Sec caches (10Y, 5Y, 2Y) for deterministic unit tests.
 * Inputs: none.
 * Outputs: void.
 * Edge cases: Safe no-op when caches are already null.
 */
export function clearHydratedIndia10YGSecYieldCache(): void {
	_cachedGsec10YYield = null;
	_cachedGsec2YYield = null;
	_cachedGsec5YYield = null;
}

/**
 * Purpose: Synchronous (<0.01ms) accessor for the India 10Y G-Sec yield (decimal, e.g. 0.0715).
 * Inputs: none.
 * Outputs: Annual 10Y G-Sec rate as a decimal fraction.
 * Edge cases: Falls back deterministically to `DEFAULT_INDIA_10Y_GSEC_YIELD`.
 */
export function getLiveIndia10YGSecYieldSync(): number {
	if (_cachedGsec10YYield && _cachedGsec10YYield.expiresAt > Date.now()) {
		return _cachedGsec10YYield.value;
	}
	return DEFAULT_INDIA_10Y_GSEC_YIELD;
}

/**
 * Purpose: Synchronous percentage-point accessor for India 10Y G-Sec yield (e.g. 7.15).
 * Inputs: none.
 * Outputs: Annual 10Y G-Sec yield in percentage points.
 * Edge cases: Rounded to 4 decimals.
 */
export function getLiveIndia10YGSecYieldPctSync(): number {
	return Number((getLiveIndia10YGSecYieldSync() * 100).toFixed(4));
}

/**
 * Purpose: Synchronous (<0.01ms) accessor for the India 2Y G-Sec yield (decimal, e.g. 0.0655).
 * Inputs: none.
 * Outputs: Annual 2Y G-Sec rate as a decimal fraction.
 * Edge cases: Falls back deterministically to `DEFAULT_INDIA_2Y_GSEC_YIELD`.
 */
export function getLiveIndia2YGSecYieldSync(): number {
	if (_cachedGsec2YYield && _cachedGsec2YYield.expiresAt > Date.now()) {
		return _cachedGsec2YYield.value;
	}
	return DEFAULT_INDIA_2Y_GSEC_YIELD;
}

/**
 * Purpose: Synchronous percentage-point accessor for India 2Y G-Sec yield (e.g. 6.55).
 * Inputs: none.
 * Outputs: Annual 2Y G-Sec yield in percentage points.
 * Edge cases: Rounded to 4 decimals.
 */
export function getLiveIndia2YGSecYieldPctSync(): number {
	return Number((getLiveIndia2YGSecYieldSync() * 100).toFixed(4));
}

/**
 * Purpose: Synchronous percentage-point accessor for India 5Y G-Sec yield (e.g. 6.85).
 * Inputs: none.
 * Outputs: Annual 5Y G-Sec yield in percentage points.
 * Edge cases: Falls back deterministically to `DEFAULT_INDIA_5Y_GSEC_YIELD_PCT`.
 */
export function getLiveIndia5YGSecYieldPctSync(): number {
	if (_cachedGsec5YYield && _cachedGsec5YYield.expiresAt > Date.now()) {
		return Number((_cachedGsec5YYield.value * 100).toFixed(4));
	}
	return DEFAULT_INDIA_5Y_GSEC_YIELD_PCT;
}

/**
 * Purpose: Compute synchronous India 10Y minus 2Y sovereign term spread in basis points
 *          with guaranteed arithmetic parity across Daily Market Brief & Macro Regime engines.
 * Inputs: none.
 * Outputs: Integer basis points (e.g. +60 for 7.15% 10Y vs 6.55% 2Y).
 * Edge cases: Negative values indicate sovereign yield curve inversion.
 */
export function getLiveIndia10YMinus2YSpreadBpsSync(): number {
	const y10 = getLiveIndia10YGSecYieldPctSync();
	const y2 = getLiveIndia2YGSecYieldPctSync();
	return Math.round((y10 - y2) * 100);
}

/**
 * Purpose: Fetch live or DB-persisted India 10Y G-Sec yield via `sovereignYieldCurveService`,
 *          hydrating 10Y, 5Y, and 2Y SSOT caches simultaneously.
 * Inputs: forceRefresh (boolean, optional).
 * Outputs: { yieldDecimal, yieldPercent, isLive, source }.
 * Edge cases: Falls back deterministically to `DEFAULT_INDIA_10Y_GSEC_YIELD`.
 */
export async function getIndia10YGSecYield(forceRefresh = false): Promise<{
	yieldDecimal: number;
	yieldPercent: number;
	isLive: boolean;
	source: string;
}> {
	if (!forceRefresh && _cachedGsec10YYield && _cachedGsec10YYield.expiresAt > Date.now()) {
		return {
			yieldDecimal: _cachedGsec10YYield.value,
			yieldPercent: Number((_cachedGsec10YYield.value * 100).toFixed(4)),
			isLive: _cachedGsec10YYield.isLive,
			source: _cachedGsec10YYield.source,
		};
	}

	try {
		const { sovereignYieldCurveService } = await import("../services/sovereign-yield-curve-service");
		const snap = await sovereignYieldCurveService.getLatestCurve({ forceRefresh });
		if (snap && snap.yield10y > 3 && snap.yield10y < 15) {
			const decimal = Number((snap.yield10y / 100).toFixed(6));
			setHydratedIndia10YGSecYield(decimal, snap.dataProvider, snap.isLive, GSEC_CACHE_TTL_MS);
			if (snap.yield2y > 3 && snap.yield2y < 15) {
				setHydratedIndia2YGSecYield(snap.yield2y / 100, snap.dataProvider, snap.isLive, GSEC_CACHE_TTL_MS);
			}
			if (snap.yield5y > 3 && snap.yield5y < 15) {
				setHydratedIndia5YGSecYield(snap.yield5y / 100, snap.dataProvider, snap.isLive, GSEC_CACHE_TTL_MS);
			}
			return {
				yieldDecimal: decimal,
				yieldPercent: Number(snap.yield10y.toFixed(4)),
				isLive: snap.isLive,
				source: snap.dataProvider,
			};
		}
	} catch {
		// Secondary fallback: CCIL Market Service
	}

	try {
		const { ccilMarketService } = await import("../services/ccil-market-service");
		const res = await ccilMarketService.getSovereignBenchmarks();
		const tenYear = res?.data?.sovereignYields?.find(
			(y: { tenor: string; yieldPercent: number }) => y.tenor === "10Y",
		);
		const twoYear = res?.data?.sovereignYields?.find(
			(y: { tenor: string; yieldPercent: number }) => y.tenor === "2Y",
		);
		if (res?.success && tenYear && tenYear.yieldPercent > 3 && tenYear.yieldPercent < 15) {
			const decimal = Number((tenYear.yieldPercent / 100).toFixed(6));
			const isLive = res.meta?.source !== "CCIL_INSTITUTIONAL_BENCHMARK";
			setHydratedIndia10YGSecYield(decimal, res.meta?.source || "ccil-live", isLive, GSEC_CACHE_TTL_MS);
			if (twoYear && twoYear.yieldPercent > 3 && twoYear.yieldPercent < 15) {
				setHydratedIndia2YGSecYield(twoYear.yieldPercent / 100, res.meta?.source || "ccil-live", isLive, GSEC_CACHE_TTL_MS);
			}
			return {
				yieldDecimal: decimal,
				yieldPercent: tenYear.yieldPercent,
				isLive,
				source: res.meta?.source || "ccil-live",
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

/**
 * Purpose: Fetch live or DB-persisted India 2Y G-Sec yield via `sovereignYieldCurveService`
 *          for Daily Market Brief, yield-curve slope (10Y-2Y), and short-duration debt pricing.
 * Inputs: forceRefresh (boolean, optional).
 * Outputs: { yieldDecimal, yieldPercent, spread10YMinus2YBps, isLive, source }.
 * Edge cases: Falls back deterministically to `DEFAULT_INDIA_2Y_GSEC_YIELD` (6.55%).
 */
export async function getIndia2YGSecYield(forceRefresh = false): Promise<{
	yieldDecimal: number;
	yieldPercent: number;
	spread10YMinus2YBps: number;
	isLive: boolean;
	source: string;
}> {
	if (!forceRefresh && _cachedGsec2YYield && _cachedGsec2YYield.expiresAt > Date.now()) {
		const y2Pct = Number((_cachedGsec2YYield.value * 100).toFixed(4));
		const y10Pct = getLiveIndia10YGSecYieldPctSync();
		return {
			yieldDecimal: _cachedGsec2YYield.value,
			yieldPercent: y2Pct,
			spread10YMinus2YBps: Math.round((y10Pct - y2Pct) * 100),
			isLive: _cachedGsec2YYield.isLive,
			source: _cachedGsec2YYield.source,
		};
	}

	try {
		const { sovereignYieldCurveService } = await import("../services/sovereign-yield-curve-service");
		const snap = await sovereignYieldCurveService.getLatestCurve({ forceRefresh });
		if (snap && snap.yield2y > 3 && snap.yield2y < 15) {
			const decimal = Number((snap.yield2y / 100).toFixed(6));
			setHydratedIndia2YGSecYield(decimal, snap.dataProvider, snap.isLive, GSEC_CACHE_TTL_MS);
			if (snap.yield10y > 3 && snap.yield10y < 15) {
				setHydratedIndia10YGSecYield(snap.yield10y / 100, snap.dataProvider, snap.isLive, GSEC_CACHE_TTL_MS);
			}
			return {
				yieldDecimal: decimal,
				yieldPercent: Number(snap.yield2y.toFixed(4)),
				spread10YMinus2YBps: snap.spread10yMinus2yBps,
				isLive: snap.isLive,
				source: snap.dataProvider,
			};
		}
	} catch {
		// Secondary fallback: CCIL Market Service
	}

	try {
		const { ccilMarketService } = await import("../services/ccil-market-service");
		const res = await ccilMarketService.getSovereignBenchmarks();
		const twoYear = res?.data?.sovereignYields?.find(
			(y: { tenor: string; yieldPercent: number }) => y.tenor === "2Y",
		);
		const tenYear = res?.data?.sovereignYields?.find(
			(y: { tenor: string; yieldPercent: number }) => y.tenor === "10Y",
		);
		if (res?.success && twoYear && twoYear.yieldPercent > 3 && twoYear.yieldPercent < 15) {
			const decimal = Number((twoYear.yieldPercent / 100).toFixed(6));
			const isLive = res.meta?.source !== "CCIL_INSTITUTIONAL_BENCHMARK";
			setHydratedIndia2YGSecYield(decimal, res.meta?.source || "ccil-live", isLive, GSEC_CACHE_TTL_MS);
			const y10Pct = tenYear?.yieldPercent ?? DEFAULT_INDIA_10Y_GSEC_YIELD_PCT;
			return {
				yieldDecimal: decimal,
				yieldPercent: twoYear.yieldPercent,
				spread10YMinus2YBps: Math.round((y10Pct - twoYear.yieldPercent) * 100),
				isLive,
				source: res.meta?.source || "ccil-live",
			};
		}
	} catch {
		// Fall back deterministically to canonical 2Y G-Sec benchmark
	}

	return {
		yieldDecimal: DEFAULT_INDIA_2Y_GSEC_YIELD,
		yieldPercent: DEFAULT_INDIA_2Y_GSEC_YIELD_PCT,
		spread10YMinus2YBps: Math.round(
			(DEFAULT_INDIA_10Y_GSEC_YIELD_PCT - DEFAULT_INDIA_2Y_GSEC_YIELD_PCT) * 100,
		),
		isLive: false,
		source: "canonical-default",
	};
}
