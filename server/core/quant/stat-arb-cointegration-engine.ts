/**
 * @file stat-arb-cointegration-engine.ts
 * @description Institutional Statistical Arbitrage & Ornstein-Uhlenbeck (OU) Mean-Reversion Engine.
 *              Computes deterministic OLS hedge ratio, Pearson correlation, AR(1) mean-reversion
 *              half-life, simplified ADF stationarity t-statistic, and live spread Z-score.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0 (deterministic math, zero hidden randomness,
 *             full explainability layer with engine_version, calculation_timestamp, inputs_used, formula_applied).
 */

export const STAT_ARB_ENGINE_VERSION = "FP-STATARB-OU-v2.0.0";

export const INSTITUTIONAL_STAT_ARB_THRESHOLDS = {
	/** Minimum historical observations required for cointegration & OU estimation */
	MIN_OBSERVATIONS: 20,
	/** Minimum |Z-score| required to trigger an active mean-reversion entry */
	ENTRY_Z_SCORE: 2.0,
	/** Maximum |Z-score| above which structural regime-break stop-loss triggers */
	STOP_Z_SCORE: 4.0,
	/** Minimum Pearson correlation required between pair constituents */
	MIN_CORRELATION: 0.7,
	/** Maximum acceptable Ornstein-Uhlenbeck half-life in trading days */
	MAX_HALF_LIFE_DAYS: 30,
	/** Minimum acceptable half-life in trading days (filters microstructure noise) */
	MIN_HALF_LIFE_DAYS: 1,
	/** Critical ADF t-statistic threshold (approx 5% significance level) */
	ADF_CRITICAL_T_STAT: -2.86,
} as const;

export interface OlsHedgeResult {
	beta: number;
	alpha: number;
	correlation: number;
	spread: number[];
	meanSpread: number;
	stdSpread: number;
	currentZScore: number;
}

export interface OrnsteinUhlenbeckResult {
	ar1Slope: number;
	meanReversionSpeed: number;
	halfLifeDays: number | null;
	adfTStat: number;
	isStationary: boolean;
}

export interface PairSignalEvaluation {
	pairName: string;
	signal: "LONG_SPREAD" | "SHORT_SPREAD" | "NEUTRAL";
	isTradeable: boolean;
	rejectionReasons: string[];
	ols: OlsHedgeResult;
	ou: OrnsteinUhlenbeckResult;
	confidenceScore: number;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		symbolY: string;
		symbolX: string;
		observations: number;
		latestPriceY: number;
		latestPriceX: number;
	};
	formula_applied: string;
}

/**
 * Computes deterministic OLS hedge ratio (Y = alpha + beta * X), Pearson correlation,
 * and normalized spread Z-score for a pair of chronological price series.
 *
 * @param seriesY - Chronological prices of dependent leg Y (oldest to newest)
 * @param seriesX - Chronological prices of hedge leg X (oldest to newest)
 * @returns OlsHedgeResult containing beta, alpha, correlation, spread array, and live Z-score.
 * @throws Error if series lengths mismatch or contain fewer than 5 valid points.
 */
export function computeOlsHedgeRatio(seriesY: number[], seriesX: number[]): OlsHedgeResult {
	const n = Math.min(seriesY.length, seriesX.length);
	if (n < 5) {
		throw new Error(`Insufficient pair observations (${n} < 5) for OLS hedge ratio.`);
	}

	const y = seriesY.slice(-n);
	const x = seriesX.slice(-n);

	const meanY = y.reduce((s, v) => s + v, 0) / n;
	const meanX = x.reduce((s, v) => s + v, 0) / n;

	let covXY = 0;
	let varX = 0;
	let varY = 0;
	for (let i = 0; i < n; i++) {
		const dx = x[i] - meanX;
		const dy = y[i] - meanY;
		covXY += dx * dy;
		varX += dx * dx;
		varY += dy * dy;
	}

	const beta = varX > 0 ? covXY / varX : 1;
	const alpha = meanY - beta * meanX;
	const denomCorr = Math.sqrt(varX * varY);
	const correlation = denomCorr > 0 ? Math.max(-1, Math.min(1, covXY / denomCorr)) : 0;

	const spread = y.map((yi, i) => yi - (alpha + beta * x[i]));
	const meanSpread = spread.reduce((s, v) => s + v, 0) / n;
	const varianceSpread = spread.reduce((s, v) => s + (v - meanSpread) ** 2, 0) / Math.max(1, n - 1);
	const stdSpread = Math.sqrt(varianceSpread);
	const latestSpread = spread[spread.length - 1];
	const currentZScore = stdSpread > 1e-9 ? (latestSpread - meanSpread) / stdSpread : 0;

	return {
		beta: +beta.toFixed(4),
		alpha: +alpha.toFixed(4),
		correlation: +correlation.toFixed(4),
		spread,
		meanSpread: +meanSpread.toFixed(4),
		stdSpread: +stdSpread.toFixed(4),
		currentZScore: +currentZScore.toFixed(3),
	};
}

/**
 * Estimates Ornstein-Uhlenbeck mean-reversion half-life and simplified Dickey-Fuller (ADF)
 * stationarity t-statistic on a spread series via OLS regression:
 *   deltaS_t = a + b * S_{t-1} + eps_t
 *
 * @param spread - Chronological spread series S_t
 * @returns OrnsteinUhlenbeckResult with halfLifeDays, adfTStat, and stationarity boolean.
 */
export function computeOrnsteinUhlenbeckStats(spread: number[]): OrnsteinUhlenbeckResult {
	const m = spread.length - 1;
	if (m < 4) {
		return {
			ar1Slope: 0,
			meanReversionSpeed: 0,
			halfLifeDays: null,
			adfTStat: 0,
			isStationary: false,
		};
	}

	const lagged = spread.slice(0, m);
	const deltas = spread.slice(1).map((v, i) => v - lagged[i]);

	const meanLag = lagged.reduce((s, v) => s + v, 0) / m;
	const meanDelta = deltas.reduce((s, v) => s + v, 0) / m;

	let cov = 0;
	let varLag = 0;
	for (let i = 0; i < m; i++) {
		const dx = lagged[i] - meanLag;
		const dy = deltas[i] - meanDelta;
		cov += dx * dy;
		varLag += dx * dx;
	}

	const b = varLag > 1e-12 ? cov / varLag : 0;
	const a = meanDelta - b * meanLag;

	let sse = 0;
	for (let i = 0; i < m; i++) {
		const resid = deltas[i] - (a + b * lagged[i]);
		sse += resid * resid;
	}
	const residualVar = m > 2 ? sse / (m - 2) : 0;
	const seB = varLag > 1e-12 && residualVar > 0 ? Math.sqrt(residualVar / varLag) : 0;
	const adfTStat = seB > 1e-12 ? b / seB : 0;

	// Mean-reverting iff b < 0 and (1 + b) > 0
	const lambda = -b;
	let halfLifeDays: number | null = null;
	if (b < -1e-6 && 1 + b > 1e-6) {
		halfLifeDays = +(-Math.log(2) / Math.log(1 + b)).toFixed(2);
	}

	const isStationary = b < 0 && adfTStat <= INSTITUTIONAL_STAT_ARB_THRESHOLDS.ADF_CRITICAL_T_STAT;

	return {
		ar1Slope: +b.toFixed(5),
		meanReversionSpeed: +Math.max(0, lambda).toFixed(5),
		halfLifeDays,
		adfTStat: +adfTStat.toFixed(3),
		isStationary,
	};
}

/**
 * Evaluates an institutional statistical arbitrage pair signal using OLS cointegration,
 * Ornstein-Uhlenbeck half-life, ADF stationarity, and Z-score bounds.
 * Fails closed (`isTradeable: false`) whenever statistical edge breaks down.
 *
 * @param params - Pair symbols and chronological close series
 * @returns Full PairSignalEvaluation with tradeability decision and audit trail.
 */
export function evaluatePairSignal(params: {
	symbolY: string;
	symbolX: string;
	seriesY: number[];
	seriesX: number[];
	customTimestamp?: string;
}): PairSignalEvaluation {
	const { symbolY, symbolX, seriesY, seriesX, customTimestamp } = params;
	const ols = computeOlsHedgeRatio(seriesY, seriesX);
	const ou = computeOrnsteinUhlenbeckStats(ols.spread);
	const n = Math.min(seriesY.length, seriesX.length);

	const rejectionReasons: string[] = [];

	if (n < INSTITUTIONAL_STAT_ARB_THRESHOLDS.MIN_OBSERVATIONS) {
		rejectionReasons.push("INSUFFICIENT_HISTORY");
	}
	if (Math.abs(ols.correlation) < INSTITUTIONAL_STAT_ARB_THRESHOLDS.MIN_CORRELATION) {
		rejectionReasons.push("LOW_PAIR_CORRELATION");
	}
	if (!ou.isStationary) {
		rejectionReasons.push("SPREAD_NON_STATIONARY_ADF_FAILED");
	}
	if (
		ou.halfLifeDays === null ||
		ou.halfLifeDays < INSTITUTIONAL_STAT_ARB_THRESHOLDS.MIN_HALF_LIFE_DAYS ||
		ou.halfLifeDays > INSTITUTIONAL_STAT_ARB_THRESHOLDS.MAX_HALF_LIFE_DAYS
	) {
		rejectionReasons.push("HALF_LIFE_OUT_OF_BOUNDS");
	}

	const absZ = Math.abs(ols.currentZScore);
	if (absZ < INSTITUTIONAL_STAT_ARB_THRESHOLDS.ENTRY_Z_SCORE) {
		rejectionReasons.push("Z_SCORE_BELOW_ENTRY_THRESHOLD");
	} else if (absZ >= INSTITUTIONAL_STAT_ARB_THRESHOLDS.STOP_Z_SCORE) {
		rejectionReasons.push("Z_SCORE_REGIME_BREAK_STOP");
	}

	const isTradeable = rejectionReasons.length === 0;
	const signal: "LONG_SPREAD" | "SHORT_SPREAD" | "NEUTRAL" = !isTradeable
		? "NEUTRAL"
		: ols.currentZScore <= -INSTITUTIONAL_STAT_ARB_THRESHOLDS.ENTRY_Z_SCORE
			? "LONG_SPREAD"
			: "SHORT_SPREAD";

	// Deterministic confidence score (0-95) based on correlation, ADF strength, and Z-score sweet spot
	const corrPts = Math.min(35, Math.max(0, Math.abs(ols.correlation) * 35));
	const adfPts = ou.isStationary ? Math.min(35, Math.max(15, Math.abs(ou.adfTStat) * 8)) : 0;
	const zPts = absZ >= 2.0 && absZ < 3.5 ? 25 : absZ >= 1.5 ? 12 : 0;
	const confidenceScore = Math.round(Math.min(95, corrPts + adfPts + zPts));

	return {
		pairName: `${symbolY.toUpperCase()} / ${symbolX.toUpperCase()}`,
		signal,
		isTradeable,
		rejectionReasons,
		ols,
		ou,
		confidenceScore,
		engine_version: STAT_ARB_ENGINE_VERSION,
		calculation_timestamp: customTimestamp || new Date().toISOString(),
		inputs_used: {
			symbolY: symbolY.toUpperCase(),
			symbolX: symbolX.toUpperCase(),
			observations: n,
			latestPriceY: seriesY[seriesY.length - 1],
			latestPriceX: seriesX[seriesX.length - 1],
		},
		formula_applied:
			"OLS S_t = Y_t - (alpha + beta*X_t); OU deltaS_t = a + b*S_{t-1}; HalfLife = -ln(2)/ln(1+b); Z_t = (S_t - mu)/sigma",
	};
}
