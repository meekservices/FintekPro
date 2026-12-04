import { DEFAULT_INDIA_10Y_GSEC_YIELD } from "../../config/market-assumptions";

export interface BacktestConfig {
	windowYears: number;
	rollingStepDays: number;
	riskFreeRate: number;
	benchmarkReturn: number;
}

export interface BacktestResult {
	sharpeRatio: number;
	annualizedReturn: number;
	annualizedVolatility: number;
	maxDrawdown: number;
	turnover: number;
	informationRatio: number;
	trackingError: number;
	calmarRatio: number;
	sortinoRatio: number;
	winRate: number;
	totalPeriods: number;
	volatilityReduction: number;
	passed: boolean;
	failReasons: string[];
	/** Number of monthly periods where real data was unavailable and fallback defaults were used.
	 *  High values (>6) indicate the backtest result is based largely on synthetic assumptions. */
	syntheticPeriods: number;
}

const DEFAULT_CONFIG: BacktestConfig = {
	windowYears: 3,
	rollingStepDays: 30,
	riskFreeRate: DEFAULT_INDIA_10Y_GSEC_YIELD, // Canonical India 10Y G-Sec SSOT
	benchmarkReturn: 0.12,
};

// SEBI-compliant thresholds — updated 2026-07 per FASP-AI v3.0 advisory standards.
// Retail investor portfolios must maintain tighter risk controls than institutional benchmarks.
const PROMOTION_THRESHOLDS = {
	minSharpe: 0.5,            // raised from 0.3 (SEBI retail: >0.5 required)
	minROCAUC: 0.65,
	minPrecision: 0.6,
	maxFalsePositiveRate: 0.35,
	maxTurnoverIncrease: 0.15,
	maxDrawdown: -0.15,        // tightened from -0.25 (max 15% drawdown for retail)
	minWinRate: 0.50,          // raised from 0.45 (min 50% positive months)
};

class QuantBacktestingEngine {
	runWeightBacktest(
		weights: Record<string, number>,
		categoryReturns: Record<string, number[]>,
		config: Partial<BacktestConfig> = {},
	): BacktestResult {
		const fullConfig = { ...DEFAULT_CONFIG, ...config };
		const categories = Object.keys(weights);
		const failReasons: string[] = [];

		const minLen =
			categories.length === 0
				? 0
				: Math.min(...categories.map((c) => (categoryReturns[c] || []).length));
		const periods = Math.max(minLen, 36);

		// Track how many periods rely on synthetic default returns (no real data).
		// If this exceeds 6 months (half a year), the result is flagged as data-insufficient.
		let syntheticPeriods = 0;

		// Simulate monthly weight drift, true rebalancing turnover, and realistic Indian friction
		// (18 bps one-way: STT + brokerage + exchange fees + stamp duty + slippage)
		const oneWayFrictionRate = 0.0018;
		let driftedWeights: Record<string, number> = {};
		const weightSum = categories.reduce((s, c) => s + Math.max(0, weights[c] || 0), 0) || 1;
		for (const cat of categories) {
			driftedWeights[cat] = Math.max(0, weights[cat] || 0) / weightSum;
		}

		let cumulativeOneWayTurnover = 0;
		const portfolioReturns: number[] = [];
		for (let t = 0; t < periods; t++) {
			let grossReturn = 0;
			let periodIsSynthetic = false;
			const nextRawWeights: Record<string, number> = {};

			for (const cat of categories) {
				const w = driftedWeights[cat] || 0;
				const realRet = (categoryReturns[cat] || [])[t];
				const ret = realRet ?? this.getDefaultMonthlyReturn(cat);
				if (realRet === undefined) periodIsSynthetic = true;
				grossReturn += w * ret;
				nextRawWeights[cat] = w * Math.max(0.01, 1 + ret);
			}
			if (periodIsSynthetic) syntheticPeriods++;

			// Compute drifted post-return weights and quarterly rebalance turnover back to target
			const postSum = Object.values(nextRawWeights).reduce((s, x) => s + x, 0) || 1;
			let rebalanceCost = 0;
			if ((t + 1) % 3 === 0) {
				let oneWayTurnover = 0;
				for (const cat of categories) {
					const drifted = nextRawWeights[cat] / postSum;
					const target = Math.max(0, weights[cat] || 0) / weightSum;
					oneWayTurnover += Math.abs(target - drifted) / 2;
					driftedWeights[cat] = target;
				}
				cumulativeOneWayTurnover += oneWayTurnover;
				rebalanceCost = oneWayTurnover * 2 * oneWayFrictionRate;
			} else {
				for (const cat of categories) {
					driftedWeights[cat] = nextRawWeights[cat] / postSum;
				}
			}

			portfolioReturns.push(grossReturn - rebalanceCost);
		}

		// Flag if more than 6 periods used synthetic defaults — results are not fully reliable.
		if (syntheticPeriods > 6) {
			failReasons.push(
				`Insufficient real data: ${syntheticPeriods}/${periods} periods used synthetic defaults. Minimum 30 real data points required.`,
			);
		}

		const annualizedReturn = this.annualizeMonthlyReturns(portfolioReturns);
		const annualizedVolatility =
			this.annualizeMonthlyVolatility(portfolioReturns);
		const sharpeRatio =
			annualizedVolatility > 0
				? (annualizedReturn - fullConfig.riskFreeRate) / annualizedVolatility
				: 0;

		const maxDrawdown = this.computeMaxDrawdown(portfolioReturns);
		// True annualized one-way rebalancing turnover (replaces fake 1/N distance)
		const years = Math.max(1 / 12, periods / 12);
		const turnover = Math.round((cumulativeOneWayTurnover / years) * 10000) / 10000;

		const excessReturns = portfolioReturns.map(
			(r) => r - fullConfig.benchmarkReturn / 12,
		);
		const trackingError = this.computeStdDev(excessReturns) * Math.sqrt(12);
		const informationRatio =
			trackingError > 0
				? (annualizedReturn - fullConfig.benchmarkReturn) / trackingError
				: 0;

		// Sortino denominator: semi-deviation of returns BELOW the monthly MAR (= Rf / 12).
		// Standard formula: sqrt(mean of squared below-MAR deviations over ALL periods) × sqrt(12).
		// Using total periods (not just bad months) correctly penalises frequent below-MAR outcomes.
		const monthlyRf = fullConfig.riskFreeRate / 12;
		const squaredBelowMAR = portfolioReturns.map((r) => {
			const excess = r - monthlyRf;
			return excess < 0 ? excess * excess : 0;
		});
		const downsideVariance =
			squaredBelowMAR.reduce((s, v) => s + v, 0) /
			Math.max(portfolioReturns.length, 1);
		const downside = Math.sqrt(downsideVariance) * Math.sqrt(12) || 0.001;
		const sortinoRatio =
			(annualizedReturn - fullConfig.riskFreeRate) / downside;

		const calmarRatio =
			maxDrawdown < 0
				? annualizedReturn / Math.abs(maxDrawdown)
				: annualizedReturn;

		const winRate =
			portfolioReturns.filter((r) => r > 0).length /
			Math.max(portfolioReturns.length, 1);
		const volatilityReduction = 1 - annualizedVolatility / 0.15;

		if (sharpeRatio < PROMOTION_THRESHOLDS.minSharpe)
			failReasons.push(
				`Sharpe ${sharpeRatio.toFixed(3)} < ${PROMOTION_THRESHOLDS.minSharpe}`,
			);
		if (maxDrawdown < PROMOTION_THRESHOLDS.maxDrawdown)
			failReasons.push(
				`MaxDD ${(maxDrawdown * 100).toFixed(1)}% < ${PROMOTION_THRESHOLDS.maxDrawdown * 100}%`,
			);
		if (winRate < PROMOTION_THRESHOLDS.minWinRate)
			failReasons.push(
				`WinRate ${(winRate * 100).toFixed(1)}% < ${PROMOTION_THRESHOLDS.minWinRate * 100}%`,
			);

		return {
			sharpeRatio,
			annualizedReturn,
			annualizedVolatility,
			maxDrawdown,
			turnover,
			informationRatio,
			trackingError,
			calmarRatio,
			sortinoRatio,
			winRate,
			totalPeriods: periods,
			volatilityReduction,
			passed: failReasons.length === 0,
			failReasons,
			syntheticPeriods,
		};
	}

	runDriftModelBacktest(
		predictions: Array<{
			predicted: boolean;
			actual: boolean;
			probability: number;
		}>,
	): BacktestResult & {
		rocAuc: number;
		precision: number;
		recall: number;
		falsePositiveRate: number;
	} {
		const failReasons: string[] = [];

		let tp = 0,
			fp = 0,
			tn = 0,
			fn = 0;
		for (const p of predictions) {
			if (p.predicted && p.actual) tp++;
			else if (p.predicted && !p.actual) fp++;
			else if (!p.predicted && p.actual) fn++;
			else tn++;
		}

		const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
		const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
		const falsePositiveRate = fp + tn > 0 ? fp / (fp + tn) : 0;

		const rocAuc = this.computeApproxROCAUC(predictions);

		if (rocAuc < PROMOTION_THRESHOLDS.minROCAUC)
			failReasons.push(
				`ROC-AUC ${rocAuc.toFixed(3)} < ${PROMOTION_THRESHOLDS.minROCAUC}`,
			);
		if (precision < PROMOTION_THRESHOLDS.minPrecision)
			failReasons.push(
				`Precision ${precision.toFixed(3)} < ${PROMOTION_THRESHOLDS.minPrecision}`,
			);
		if (falsePositiveRate > PROMOTION_THRESHOLDS.maxFalsePositiveRate)
			failReasons.push(
				`FPR ${falsePositiveRate.toFixed(3)} > ${PROMOTION_THRESHOLDS.maxFalsePositiveRate}`,
			);

		return {
			sharpeRatio: 0,
			annualizedReturn: 0,
			annualizedVolatility: 0,
			maxDrawdown: 0,
			turnover: 0,
			informationRatio: 0,
			trackingError: 0,
			calmarRatio: 0,
			sortinoRatio: 0,
			winRate: precision,
			totalPeriods: predictions.length,
			volatilityReduction: 0,
			passed: failReasons.length === 0,
			failReasons,
			syntheticPeriods: 0, // N/A for drift model — classification uses real prediction pairs
			rocAuc,
			precision,
			recall,
			falsePositiveRate,
		};
	}

	validateWeightStability(
		oldWeights: Record<string, number>,
		newWeights: Record<string, number>,
	): { turnoverIncrease: number; passed: boolean; failReason: string | null } {
		const categories = [
			...new Set([...Object.keys(oldWeights), ...Object.keys(newWeights)]),
		];
		let turnover = 0;
		for (const cat of categories) {
			turnover += Math.abs((newWeights[cat] || 0) - (oldWeights[cat] || 0));
		}
		const turnoverIncrease = turnover / 2;
		const passed = turnoverIncrease <= PROMOTION_THRESHOLDS.maxTurnoverIncrease;
		return {
			turnoverIncrease,
			passed,
			failReason: passed
				? null
				: `Turnover increase ${(turnoverIncrease * 100).toFixed(1)}% > ${PROMOTION_THRESHOLDS.maxTurnoverIncrease * 100}%`,
		};
	}

	private computeApproxROCAUC(
		predictions: Array<{
			predicted: boolean;
			actual: boolean;
			probability: number;
		}>,
	): number {
		if (predictions.length === 0) return 0.5;

		const sorted = [...predictions].sort(
			(a, b) => b.probability - a.probability,
		);
		const totalPositive = sorted.filter((p) => p.actual).length;
		const totalNegative = sorted.length - totalPositive;

		if (totalPositive === 0 || totalNegative === 0) return 0.5;

		let auc = 0;
		let tpCount = 0;
		let fpCount = 0;

		for (const pred of sorted) {
			if (pred.actual) {
				tpCount++;
			} else {
				fpCount++;
				auc += tpCount;
			}
		}

		return auc / (totalPositive * totalNegative);
	}

	private annualizeMonthlyReturns(monthlyReturns: number[]): number {
		if (monthlyReturns.length === 0) return 0;
		// Geometric compounding: (product of all (1+r_t))^(12/n) - 1
		// This correctly accounts for compounding and is the true CAGR formula.
		// Using arithmetic mean overstates returns when volatility is high (volatility drag).
		const n = monthlyReturns.length;
		const compounded = monthlyReturns.reduce((product, r) => product * (1 + r), 1);
		return Math.pow(compounded, 12 / n) - 1;
	}

	private annualizeMonthlyVolatility(monthlyReturns: number[]): number {
		return this.computeStdDev(monthlyReturns) * Math.sqrt(12);
	}

	private computeStdDev(values: number[]): number {
		if (values.length < 2) return 0;
		const mean = values.reduce((s, v) => s + v, 0) / values.length;
		const variance =
			values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
		return Math.sqrt(variance);
	}

	private computeMaxDrawdown(returns: number[]): number {
		let cumulative = 1;
		let peak = 1;
		let maxDD = 0;

		for (const r of returns) {
			cumulative *= 1 + r;
			peak = Math.max(peak, cumulative);
			const dd = (cumulative - peak) / peak;
			maxDD = Math.min(maxDD, dd);
		}

		return maxDD;
	}

	private estimateTurnover(
		weights: Record<string, number>,
		categories: string[],
	): number {
		let sum = 0;
		const equalWeight = 1 / Math.max(categories.length, 1);
		for (const cat of categories) {
			sum += Math.abs((weights[cat] || 0) - equalWeight);
		}
		return sum / 2;
	}

	private getDefaultMonthlyReturn(category: string): number {
		// Monthly returns consistent with current yield environment (India 10Y G-Sec 7.15%, Mar 2026).
		// Debt/bonds: ~7.4% p.a. → 0.006/month. Equity: ~12% p.a. → 0.01/month.
		const defaults: Record<string, number> = {
			equity: 0.01,
			debt: 0.006,
			hybrid: 0.0075,
			gold: 0.006,
			silver: 0.005,
			index: 0.009,
			etf: 0.008,
			international: 0.007,
			listed_stocks: 0.011,
			unlisted_stocks: 0.012,
			reit: 0.006,
			invit: 0.0055,
			bonds: 0.006,
			mld: 0.0065,
			pms: 0.01,
			aif: 0.01,
		};
		return defaults[category] || 0.007;
	}
}

export const quantBacktestingEngine = new QuantBacktestingEngine();
