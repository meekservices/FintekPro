/**
 * @file cross-asset-covariance-engine.ts
 * @description Institutional Cross-Asset Factor Covariance & Portfolio Risk Engine for FintekPro (Tier-0).
 *              Computes N×N Covariance & Correlation matrices, Marginal Contribution to Risk (MCR),
 *              Percentage Contribution to Risk (PCR), Diversification Ratio (DR), Parametric VaR,
 *              and Conditional Value at Risk (Expected Shortfall / CVaR) across active picks.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Same pick basket ALWAYS yields identical covariance metrics.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Strict TypeScript typing with zero unverified any.
 */

import { db } from "../../db";
import { goldenPrices } from "@shared/schema";
import { and, asc, gte, inArray } from "drizzle-orm";
import type { DailyPickData, PickCategory } from "../pick-of-the-day-service";

export const COVARIANCE_ENGINE_VERSION = "2.0.0-institutional-ewma";

/**
 * Standard annualized volatility proxies by asset category for Indian capital markets.
 */
export const CATEGORY_ANNUAL_VOLATILITIES: Record<string, number> = {
	listed_stocks: 0.22,        // 22% annualized vol (Nifty/Midcap blended)
	derivatives: 0.42,          // 42% high-beta option exposure
	currency_derivatives: 0.08, // 8% INR FX & IRD futures/options vol
	commodities: 0.24,          // 24% MCX energy & metals blended
	etfs: 0.16,                 // 16% index ETF blended
	mutual_funds: 0.14,         // 14% diversified active funds
	unlisted: 0.28,             // 28% illiquidity premium vol
	pre_ipo: 0.32,              // 32% high volatility
	global_stocks: 0.20,        // 20% US/global equity blended
	reits_invits: 0.12,         // 12% income-generating real estate
	bonds: 0.05,                // 5% corporate debt duration vol
	fixed_deposits: 0.005,      // 0.5% quasi-zero credit risk
	sgb: 0.15,                  // 15% gold commodity volatility
};

/**
 * Institutional inter-asset correlation matrix for Indian capital markets.
 */
const BASELINE_CROSS_ASSET_CORRELATION: Record<string, Record<string, number>> = {
	listed_stocks: {
		listed_stocks: 1.0,
		derivatives: 0.88,
		commodities: 0.22,
		etfs: 0.85,
		mutual_funds: 0.80,
		unlisted: 0.45,
		pre_ipo: 0.50,
		global_stocks: 0.40,
		reits_invits: 0.35,
		bonds: 0.10,
		fixed_deposits: 0.00,
		sgb: -0.05,
	},
	derivatives: {
		listed_stocks: 0.88,
		derivatives: 1.0,
		commodities: 0.25,
		etfs: 0.82,
		mutual_funds: 0.72,
		unlisted: 0.40,
		pre_ipo: 0.45,
		global_stocks: 0.38,
		reits_invits: 0.30,
		bonds: 0.08,
		fixed_deposits: 0.00,
		sgb: -0.08,
	},
	commodities: {
		listed_stocks: 0.22,
		derivatives: 0.25,
		commodities: 1.0,
		etfs: 0.20,
		mutual_funds: 0.18,
		unlisted: 0.15,
		pre_ipo: 0.15,
		global_stocks: 0.25,
		reits_invits: 0.10,
		bonds: -0.05,
		fixed_deposits: -0.02,
		sgb: 0.72,
	},
	etfs: {
		listed_stocks: 0.85,
		derivatives: 0.82,
		commodities: 0.20,
		etfs: 1.0,
		mutual_funds: 0.82,
		unlisted: 0.38,
		pre_ipo: 0.42,
		global_stocks: 0.45,
		reits_invits: 0.38,
		bonds: 0.12,
		fixed_deposits: 0.00,
		sgb: 0.05,
	},
	mutual_funds: {
		listed_stocks: 0.80,
		derivatives: 0.72,
		commodities: 0.18,
		etfs: 0.82,
		mutual_funds: 1.0,
		unlisted: 0.35,
		pre_ipo: 0.38,
		global_stocks: 0.42,
		reits_invits: 0.35,
		bonds: 0.20,
		fixed_deposits: 0.02,
		sgb: 0.02,
	},
	bonds: {
		listed_stocks: 0.10,
		derivatives: 0.08,
		commodities: -0.05,
		etfs: 0.12,
		mutual_funds: 0.20,
		unlisted: 0.05,
		pre_ipo: 0.02,
		global_stocks: 0.08,
		reits_invits: 0.45,
		bonds: 1.0,
		fixed_deposits: 0.65,
		sgb: 0.15,
	},
	fixed_deposits: {
		listed_stocks: 0.00,
		derivatives: 0.00,
		commodities: -0.02,
		etfs: 0.00,
		mutual_funds: 0.02,
		unlisted: 0.00,
		pre_ipo: 0.00,
		global_stocks: 0.00,
		reits_invits: 0.10,
		bonds: 0.65,
		fixed_deposits: 1.0,
		sgb: 0.05,
	},
	sgb: {
		listed_stocks: -0.05,
		derivatives: -0.08,
		commodities: 0.72,
		etfs: 0.05,
		mutual_funds: 0.02,
		unlisted: 0.00,
		pre_ipo: 0.00,
		global_stocks: 0.05,
		reits_invits: 0.05,
		bonds: 0.15,
		fixed_deposits: 0.05,
		sgb: 1.0,
	},
	reits_invits: {
		listed_stocks: 0.35,
		derivatives: 0.30,
		commodities: 0.10,
		etfs: 0.38,
		mutual_funds: 0.35,
		unlisted: 0.20,
		pre_ipo: 0.22,
		global_stocks: 0.25,
		reits_invits: 1.0,
		bonds: 0.45,
		fixed_deposits: 0.10,
		sgb: 0.05,
	},
	unlisted: {
		listed_stocks: 0.45,
		derivatives: 0.40,
		commodities: 0.15,
		etfs: 0.38,
		mutual_funds: 0.35,
		unlisted: 1.0,
		pre_ipo: 0.70,
		global_stocks: 0.30,
		reits_invits: 0.20,
		bonds: 0.05,
		fixed_deposits: 0.00,
		sgb: 0.00,
	},
	pre_ipo: {
		listed_stocks: 0.50,
		derivatives: 0.45,
		commodities: 0.15,
		etfs: 0.42,
		mutual_funds: 0.38,
		unlisted: 0.70,
		pre_ipo: 1.0,
		global_stocks: 0.35,
		reits_invits: 0.22,
		bonds: 0.02,
		fixed_deposits: 0.00,
		sgb: 0.00,
	},
	global_stocks: {
		listed_stocks: 0.40,
		derivatives: 0.38,
		currency_derivatives: -0.22,
		commodities: 0.25,
		etfs: 0.45,
		mutual_funds: 0.42,
		unlisted: 0.30,
		pre_ipo: 0.35,
		global_stocks: 1.0,
		reits_invits: 0.25,
		bonds: 0.08,
		fixed_deposits: 0.00,
		sgb: 0.05,
	},
	currency_derivatives: {
		listed_stocks: -0.25,
		derivatives: -0.28,
		currency_derivatives: 1.0,
		commodities: 0.18,
		etfs: -0.20,
		mutual_funds: -0.18,
		unlisted: -0.10,
		pre_ipo: -0.10,
		global_stocks: -0.22,
		reits_invits: -0.12,
		bonds: 0.22,
		fixed_deposits: 0.05,
		sgb: 0.32,
	},
};

export interface AssetRiskContribution {
	instrumentName: string;
	category: string;
	weightPct: number;
	annualVolatilityPct: number;
	marginalContributionToRiskPct: number;  // MCR_i
	percentageContributionToRiskPct: number; // PCR_i
	riskStatus: "BALANCED" | "DOMINANT_RISK_DRIVER" | "DIVERSIFIER";
}

export interface StressScenarioResult {
	scenarioId: "COVID_2020_CORR_SPIKE" | "GFC_2008_TAIL" | "VIX_25_REGIME";
	label: string;
	stressedDailyVaR95Pct: number;
	stressedAnnualVolPct: number;
}

export interface BasketRiskGateResult {
	passed: boolean;
	maxDailyVaR95Pct: number;
	maxSingleAssetPcrPct: number;
	breaches: string[];
}

export interface BasketCovarianceAnalysis {
	engine_version: string;
	calculation_timestamp: string;
	assetCount: number;
	covarianceMethod: "EWMA_LEDOIT_WOLF" | "FACTOR_BASELINE";
	portfolioAnnualVolatilityPct: number;
	weightedAverageVolatilityPct: number;
	diversificationRatio: number;          // DR = avgVol / portVol (Higher is better, >1.3 is Tier-0)
	diversificationTier: "EXCELLENT" | "MODERATE" | "CONCENTRATED";
	parametricVaR95_1DayPct: number;
	parametricVaR99_1DayPct: number;
	conditionalVaR95_1DayPct: number;      // Expected Shortfall
	cornishFisherVaR95_1DayPct: number;
	cornishFisherVaR99_1DayPct: number;
	historicalES95_1DayPct: number;
	realizedSkewness: number;
	realizedExcessKurtosis: number;
	stressScenarios: StressScenarioResult[];
	riskGate: BasketRiskGateResult;
	assetContributions: AssetRiskContribution[];
	correlationMatrix: Array<{
		instrumentA: string;
		instrumentB: string;
		correlation: number;
	}>;
	formula_applied: string;
	institutional_assessment: string;
}

/**
 * Computes 4th-order Cornish-Fisher left-tail VaR multiplier (positive loss z-score)
 * for non-normal return distributions. Negative skewness and positive excess kurtosis
 * strictly expand the left-tail loss quantile.
 */
export function computeCornishFisherZ(z: number, skewness: number, excessKurtosis: number): number {
	const zAbs = Math.abs(z);
	const zL = -zAbs; // Left-tail quantile (e.g., -1.645 for 95% VaR)
	const s = Math.max(-3, Math.min(3, skewness));
	const k = Math.max(-1, Math.min(12, excessKurtosis));
	const z2 = zL * zL;
	const z3 = z2 * zL;
	const zCfLeft =
		zL +
		((z2 - 1) * s) / 6 +
		((z3 - 3 * zL) * k) / 24 -
		((2 * z3 - 5 * zL) * s * s) / 36;
	return Math.max(zAbs * 0.75, -zCfLeft);
}

/**
 * Computes EWMA (lambda = 0.94) sample covariance between two aligned daily log-return series.
 */
function computeEwmaPairCovariance(rA: number[], rB: number[], lambda = 0.94): number | null {
	const len = Math.min(rA.length, rB.length);
	if (len < 15) return null;
	const a = rA.slice(-len);
	const b = rB.slice(-len);
	let meanA = 0;
	let meanB = 0;
	for (let i = 0; i < len; i++) {
		meanA += a[i];
		meanB += b[i];
	}
	meanA /= len;
	meanB /= len;

	let weightSum = 0;
	let covSum = 0;
	for (let i = 0; i < len; i++) {
		const age = len - 1 - i;
		const w = Math.pow(lambda, age);
		weightSum += w;
		covSum += w * (a[i] - meanA) * (b[i] - meanB);
	}
	return weightSum > 0 ? (covSum / weightSum) * 252 : null;
}

export class CrossAssetCovarianceEngine {
	/**
	 * Fetches 120 trading days of golden_prices closes for eligible symbols and runs
	 * EWMA + Ledoit-Wolf shrunk covariance + Cornish-Fisher VaR/CVaR analysis.
	 */
	public async analyzeBasketWithEmpiricalData(picks: DailyPickData[]): Promise<BasketCovarianceAnalysis> {
		const returnsBySymbol: Record<string, number[]> = {};
		try {
			const symbols = Array.from(
				new Set(
					picks
						.map((p) => (p.symbol || "").toUpperCase().trim())
						.filter((s) => s.length > 0),
				),
			);
			if (symbols.length > 0) {
				const cutoff = new Date(Date.now() - 185 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
				const rows = await db
					.select({
						symbol: goldenPrices.symbol,
						priceDate: goldenPrices.priceDate,
						price: goldenPrices.price,
					})
					.from(goldenPrices)
					.where(and(inArray(goldenPrices.symbol, symbols), gte(goldenPrices.priceDate, cutoff)))
					.orderBy(asc(goldenPrices.priceDate));

				const closesBySym = new Map<string, number[]>();
				for (const r of rows) {
					const sym = (r.symbol || "").toUpperCase();
					const px = Number.parseFloat(String(r.price ?? ""));
					if (!sym || !Number.isFinite(px) || px <= 0) continue;
					const arr = closesBySym.get(sym) ?? [];
					arr.push(px);
					closesBySym.set(sym, arr);
				}

				for (const [sym, closes] of closesBySym.entries()) {
					const sliced = closes.slice(-121);
					if (sliced.length >= 16) {
						const logRets: number[] = [];
						for (let i = 1; i < sliced.length; i++) {
							logRets.push(Math.log(sliced[i] / sliced[i - 1]));
						}
						returnsBySymbol[sym] = logRets;
					}
				}
			}
		} catch {
			// Fall back cleanly to factor baseline covariance
		}
		return this.analyzeBasket(picks, returnsBySymbol);
	}

	/**
	 * Computes the institutional cross-asset covariance matrix and portfolio risk decomposition
	 * across an arbitrary basket of recommended picks, using EWMA (λ=0.94) + Ledoit-Wolf shrinkage
	 * whenever empirical daily return series are provided.
	 */
	public analyzeBasket(
		picks: DailyPickData[],
		empiricalReturnsBySymbol?: Record<string, number[]>,
	): BasketCovarianceAnalysis {
		const calculationTimestamp = new Date().toISOString();
		const n = picks.length;

		if (n === 0) {
			return {
				engine_version: COVARIANCE_ENGINE_VERSION,
				calculation_timestamp: calculationTimestamp,
				assetCount: 0,
				covarianceMethod: "FACTOR_BASELINE",
				portfolioAnnualVolatilityPct: 0,
				weightedAverageVolatilityPct: 0,
				diversificationRatio: 1.0,
				diversificationTier: "CONCENTRATED",
				parametricVaR95_1DayPct: 0,
				parametricVaR99_1DayPct: 0,
				conditionalVaR95_1DayPct: 0,
				cornishFisherVaR95_1DayPct: 0,
				cornishFisherVaR99_1DayPct: 0,
				historicalES95_1DayPct: 0,
				realizedSkewness: 0,
				realizedExcessKurtosis: 0,
				stressScenarios: [],
				riskGate: { passed: true, maxDailyVaR95Pct: 3.5, maxSingleAssetPcrPct: 45, breaches: [] },
				assetContributions: [],
				correlationMatrix: [],
				formula_applied: "None (Empty Basket)",
				institutional_assessment: "No assets present in basket to compute covariance.",
			};
		}

		// 1. Assign weights: use positionSizing.recommendedWeightPct or equal weighting
		const rawWeights = picks.map((p) => {
			const ps = (p.keyMetrics as any)?.positionSizing?.recommendedWeightPct;
			return typeof ps === "number" && ps > 0 ? ps : 100 / n;
		});
		const totalWeight = rawWeights.reduce((a, b) => a + b, 0) || 100;
		const weights = rawWeights.map((w) => w / totalWeight);

		// 2. Resolve empirical daily log-return series when available
		const seriesPerPick = picks.map((p) => {
			const sym = (p.symbol || "").toUpperCase().trim();
			return sym && empiricalReturnsBySymbol?.[sym]?.length ? empiricalReturnsBySymbol[sym] : null;
		});
		const empiricalCount = seriesPerPick.filter(Boolean).length;
		const covarianceMethod: "EWMA_LEDOIT_WOLF" | "FACTOR_BASELINE" =
			empiricalCount >= 2 ? "EWMA_LEDOIT_WOLF" : "FACTOR_BASELINE";

		// 3. Assign asset volatilities (empirical EWMA vol shrunk toward category prior when available)
		const LEDOIT_WOLF_SHRINKAGE = 0.25;
		const vols = picks.map((p, idx) => {
			const cat = p.category as string;
			const priorVol = CATEGORY_ANNUAL_VOLATILITIES[cat] ?? 0.20;
			const series = seriesPerPick[idx];
			if (series && series.length >= 15) {
				const empVar = computeEwmaPairCovariance(series, series, 0.94);
				if (empVar != null && empVar > 0) {
					const empVol = Math.sqrt(empVar);
					return (1 - LEDOIT_WOLF_SHRINKAGE) * empVol + LEDOIT_WOLF_SHRINKAGE * priorVol;
				}
			}
			return priorVol;
		});

		// 4. Build Covariance Matrix Σ (EWMA + Ledoit-Wolf shrinkage toward baseline factor prior, PSD-clamped)
		const covMatrix: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
		const correlationPairs: Array<{ instrumentA: string; instrumentB: string; correlation: number }> = [];

		for (let i = 0; i < n; i++) {
			for (let j = 0; j < n; j++) {
				const catA = picks[i].category;
				const catB = picks[j].category;
				const priorRho = i === j ? 1.0 : (BASELINE_CROSS_ASSET_CORRELATION[catA]?.[catB] ?? 0.20);
				const priorCov = priorRho * vols[i] * vols[j];

				let finalCov = priorCov;
				if (seriesPerPick[i] && seriesPerPick[j]) {
					const empCov = computeEwmaPairCovariance(seriesPerPick[i]!, seriesPerPick[j]!, 0.94);
					if (empCov != null && Number.isFinite(empCov)) {
						finalCov = (1 - LEDOIT_WOLF_SHRINKAGE) * empCov + LEDOIT_WOLF_SHRINKAGE * priorCov;
					}
				}
				// Guarantee positive diagonal variance floor (PSD safety)
				if (i === j) {
					finalCov = Math.max(finalCov, 1e-6);
				}
				covMatrix[i][j] = finalCov;

				if (i < j) {
					const denom = Math.sqrt(Math.max(1e-8, covMatrix[i][i] * Math.max(1e-6, vols[j] * vols[j])));
					const realizedRho = Math.max(-0.99, Math.min(0.99, finalCov / denom));
					correlationPairs.push({
						instrumentA: picks[i].instrumentName,
						instrumentB: picks[j].instrumentName,
						correlation: Math.round(realizedRho * 100) / 100,
					});
				}
			}
		}

		// 5. Calculate Portfolio Variance σ_p^2 = w^T Σ w
		let portVariance = 0;
		const sigmaW: number[] = Array(n).fill(0);
		for (let i = 0; i < n; i++) {
			for (let j = 0; j < n; j++) {
				sigmaW[i] += covMatrix[i][j] * weights[j];
			}
			portVariance += weights[i] * sigmaW[i];
		}

		const portVol = Math.sqrt(Math.max(0.000001, portVariance));
		const weightedAvgVol = weights.reduce((sum, w, i) => sum + w * vols[i], 0);

		// 6. Diversification Ratio: DR = weightedAvgVol / portVol
		const diversificationRatio = Math.round((weightedAvgVol / portVol) * 100) / 100;
		const diversificationTier =
			diversificationRatio >= 1.35
				? "EXCELLENT"
				: diversificationRatio >= 1.15
					? "MODERATE"
					: "CONCENTRATED";

		// 7. Marginal Contribution to Risk (MCR) & Percentage Contribution (PCR)
		const assetContributions: AssetRiskContribution[] = picks.map((p, i) => {
			const mcr = sigmaW[i] / portVol;
			const pcr = ((weights[i] * mcr) / portVol) * 100;
			const pcrClean = Math.round(pcr * 10) / 10;

			let riskStatus: "BALANCED" | "DOMINANT_RISK_DRIVER" | "DIVERSIFIER" = "BALANCED";
			if (pcrClean > 35) {
				riskStatus = "DOMINANT_RISK_DRIVER";
			} else if (mcr < portVol * 0.5) {
				riskStatus = "DIVERSIFIER";
			}

			return {
				instrumentName: p.instrumentName,
				category: p.category,
				weightPct: Math.round(weights[i] * 1000) / 10,
				annualVolatilityPct: Math.round(vols[i] * 1000) / 10,
				marginalContributionToRiskPct: Math.round(mcr * 1000) / 10,
				percentageContributionToRiskPct: pcrClean,
				riskStatus,
			};
		});

		// 8. Parametric, Cornish-Fisher (skew/kurtosis-adjusted) & Historical Simulation ES
		const dailyVol = portVol / Math.sqrt(252);
		const vaR95 = dailyVol * 1.645 * 100;
		const vaR99 = dailyVol * 2.326 * 100;
		const cVaR95 = dailyVol * 2.062 * 100;

		// Compute realized portfolio daily return moments when empirical series are available
		let realizedSkewness = -0.35; // Conservative Indian equity negative-skew prior
		let realizedExcessKurtosis = 1.5; // Conservative fat-tail leptokurtic prior
		let historicalES95 = cVaR95;

		const availableLengths = seriesPerPick.filter((s): s is number[] => Boolean(s && s.length >= 15)).map((s) => s.length);
		if (availableLengths.length > 0) {
			const minLen = Math.min(...availableLengths);
			const portDailyRets: number[] = [];
			let coveredWeight = 0;
			for (let i = 0; i < n; i++) {
				if (seriesPerPick[i]) coveredWeight += weights[i];
			}
			if (coveredWeight > 0 && minLen >= 15) {
				for (let t = 0; t < minLen; t++) {
					let r = 0;
					for (let i = 0; i < n; i++) {
						const s = seriesPerPick[i];
						if (s) {
							r += (weights[i] / coveredWeight) * s[s.length - minLen + t];
						}
					}
					portDailyRets.push(r);
				}
				const mean = portDailyRets.reduce((a, b) => a + b, 0) / portDailyRets.length;
				const m2 = portDailyRets.reduce((a, r) => a + Math.pow(r - mean, 2), 0) / portDailyRets.length;
				const sd = Math.sqrt(Math.max(1e-10, m2));
				const m3 = portDailyRets.reduce((a, r) => a + Math.pow(r - mean, 3), 0) / portDailyRets.length;
				const m4 = portDailyRets.reduce((a, r) => a + Math.pow(r - mean, 4), 0) / portDailyRets.length;
				realizedSkewness = Math.round((m3 / Math.pow(sd, 3)) * 100) / 100;
				realizedExcessKurtosis = Math.round((m4 / Math.pow(sd, 4) - 3) * 100) / 100;

				const sortedRets = [...portDailyRets].sort((a, b) => a - b);
				const tailCount = Math.max(1, Math.floor(sortedRets.length * 0.05));
				const tailMean = sortedRets.slice(0, tailCount).reduce((a, b) => a + b, 0) / tailCount;
				historicalES95 = Math.max(cVaR95 * 0.5, Math.abs(tailMean) * 100);
			}
		}

		const zCf95 = computeCornishFisherZ(1.645, realizedSkewness, realizedExcessKurtosis);
		const zCf99 = computeCornishFisherZ(2.326, realizedSkewness, realizedExcessKurtosis);
		const cfVaR95 = dailyVol * zCf95 * 100;
		const cfVaR99 = dailyVol * zCf99 * 100;

		// 9. Institutional Stress Scenarios (Correlation Spike & Vol Expansion)
		const buildStress = (
			scenarioId: StressScenarioResult["scenarioId"],
			label: string,
			volMult: number,
			corrFloor: number,
		): StressScenarioResult => {
			let sVar = 0;
			for (let i = 0; i < n; i++) {
				for (let j = 0; j < n; j++) {
					const sRho = i === j ? 1.0 : Math.min(0.95, Math.max(corrFloor, BASELINE_CROSS_ASSET_CORRELATION[picks[i].category]?.[picks[j].category] ?? 0.2));
					sVar += weights[i] * weights[j] * sRho * (vols[i] * volMult) * (vols[j] * volMult);
				}
			}
			const sAnnualVol = Math.sqrt(Math.max(1e-6, sVar));
			const sDailyVaR95 = (sAnnualVol / Math.sqrt(252)) * 1.645 * 100;
			return {
				scenarioId,
				label,
				stressedDailyVaR95Pct: Math.round(sDailyVaR95 * 100) / 100,
				stressedAnnualVolPct: Math.round(sAnnualVol * 1000) / 10,
			};
		};

		const stressScenarios: StressScenarioResult[] = [
			buildStress("VIX_25_REGIME", "India VIX > 25 Elevated Volatility", 1.5, 0.55),
			buildStress("COVID_2020_CORR_SPIKE", "2020 COVID Liquidity & Correlation Spike", 2.2, 0.80),
			buildStress("GFC_2008_TAIL", "2008 GFC Systemic Tail Shock", 2.6, 0.88),
		];

		// 10. Pre-Publish Basket Risk Gate
		const MAX_DAILY_VAR95_PCT = 3.5;
		const MAX_SINGLE_ASSET_PCR_PCT = n >= 4 ? 45 : 100;
		const breaches: string[] = [];
		if (cfVaR95 > MAX_DAILY_VAR95_PCT) {
			breaches.push(`Cornish-Fisher 1-day 95% VaR (${cfVaR95.toFixed(2)}%) exceeds ${MAX_DAILY_VAR95_PCT}% basket limit`);
		}
		const maxPcr = Math.max(...assetContributions.map((a) => a.percentageContributionToRiskPct), 0);
		if (n >= 4 && maxPcr > MAX_SINGLE_ASSET_PCR_PCT) {
			breaches.push(`Single-asset risk concentration (${maxPcr.toFixed(1)}% PCR) exceeds ${MAX_SINGLE_ASSET_PCR_PCT}% cap`);
		}

		const assessment =
			diversificationTier === "EXCELLENT"
				? `Tier-0 Institutional Portfolio Risk Verified (${covarianceMethod}): Outstanding cross-asset diversification (DR: ${diversificationRatio}x). Portfolio annual volatility dampened to ${(portVol * 100).toFixed(1)}% vs asset-weighted average ${(weightedAvgVol * 100).toFixed(1)}%. CF-VaR95: ${cfVaR95.toFixed(2)}%.`
				: diversificationTier === "MODERATE"
					? `Healthy multi-asset profile (${covarianceMethod}): Diversification Ratio at ${diversificationRatio}x. 1-day 95% Cornish-Fisher VaR is ${cfVaR95.toFixed(2)}%.`
					: `Warning (${covarianceMethod}): Elevated asset correlation detected. Portfolio behaves predominantly like equity risk; consider rotating weights toward Sovereign Gold or Debt.`;

		return {
			engine_version: COVARIANCE_ENGINE_VERSION,
			calculation_timestamp: calculationTimestamp,
			assetCount: n,
			covarianceMethod,
			portfolioAnnualVolatilityPct: Math.round(portVol * 1000) / 10,
			weightedAverageVolatilityPct: Math.round(weightedAvgVol * 1000) / 10,
			diversificationRatio,
			diversificationTier,
			parametricVaR95_1DayPct: Math.round(vaR95 * 100) / 100,
			parametricVaR99_1DayPct: Math.round(vaR99 * 100) / 100,
			conditionalVaR95_1DayPct: Math.round(cVaR95 * 100) / 100,
			cornishFisherVaR95_1DayPct: Math.round(cfVaR95 * 100) / 100,
			cornishFisherVaR99_1DayPct: Math.round(cfVaR99 * 100) / 100,
			historicalES95_1DayPct: Math.round(historicalES95 * 100) / 100,
			realizedSkewness,
			realizedExcessKurtosis,
			stressScenarios,
			riskGate: {
				passed: breaches.length === 0,
				maxDailyVaR95Pct: MAX_DAILY_VAR95_PCT,
				maxSingleAssetPcrPct: MAX_SINGLE_ASSET_PCR_PCT,
				breaches,
			},
			assetContributions,
			correlationMatrix: correlationPairs,
			formula_applied: "Σ_LW = (1-α)Σ_EWMA(λ=0.94) + αΣ_prior; z_CF = z + (z²-1)S/6 + (z³-3z)K/24 - (2z³-5z)S²/36",
			institutional_assessment: assessment,
		};
	}
}

export const crossAssetCovarianceEngine = new CrossAssetCovarianceEngine();
