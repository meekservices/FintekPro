/**
 * @file tail-risk-stress-engine.ts
 * @description Institutional Tail-Risk, Conditional Value at Risk (CVaR), and Macro Stress-Testing Engine for FintekPro.
 *              Evaluates Expected Shortfall (CVaR @ 95% & 99%), Parametric & Historical VaR,
 *              and runs multi-asset stress testing across historic Indian market crashes.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Same portfolio weights and returns ALWAYS yield identical risk & stress metrics.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Strict TypeScript typing with zero unverified any.
 * - JSDoc documentation on all exported functions.
 */

export const TAIL_RISK_ENGINE_VERSION = "1.1.0";

import { telemetryBus } from "../engine-telemetry-bus";
import { centralMacroContextBus } from "../macro/central-macro-context-bus";

export interface PortfolioAssetInput {
	symbol: string;
	assetClass: "LARGE_CAP" | "MID_CAP" | "SMALL_CAP" | "BANKING" | "IT" | "PHARMA" | "AUTO" | "DEBT" | "GOLD";
	weight: number; // e.g. 0.25 (sum = 1.0)
	beta?: number; // Beta relative to Nifty 50
	historicalDailyReturns?: number[]; // Daily return series (e.g. [-0.012, 0.005, ...])
}

export interface MacroScenarioDefinition {
	id: string;
	name: string;
	historicalPeriod: string;
	broadMarketShockPct: number; // e.g. -38% for Nifty 50
	sectorShocks: Record<string, number>;
	description: string;
	category?: "HISTORICAL_CRASH" | "GMIE_FORWARD_TRIPWIRE";
}

export const STANDARD_MACRO_SCENARIOS: MacroScenarioDefinition[] = [
	{
		id: "COVID_2020_CRASH",
		name: "2020 COVID Flash Crash",
		historicalPeriod: "Feb–March 2020",
		category: "HISTORICAL_CRASH",
		broadMarketShockPct: -38.0,
		sectorShocks: {
			LARGE_CAP: -35.0,
			MID_CAP: -42.0,
			SMALL_CAP: -48.0,
			BANKING: -46.0,
			IT: -22.0,
			PHARMA: -8.0,
			AUTO: -41.0,
			DEBT: 2.5,
			GOLD: 15.0,
		},
		description: "Liquidity panic, circuit breakers triggered, flight to cash and gold, defensive pharma outperformance.",
	},
	{
		id: "GFC_2008_LIQUIDITY_FREEZE",
		name: "2008 Global Financial Crisis",
		historicalPeriod: "Jan–Oct 2008",
		category: "HISTORICAL_CRASH",
		broadMarketShockPct: -52.0,
		sectorShocks: {
			LARGE_CAP: -48.0,
			MID_CAP: -62.0,
			SMALL_CAP: -70.0,
			BANKING: -60.0,
			IT: -45.0,
			PHARMA: -25.0,
			AUTO: -55.0,
			DEBT: -4.0,
			GOLD: 22.0,
		},
		description: "Global credit freeze, multi-year equity bear market, massive mid/small-cap valuation compression.",
	},
	{
		id: "RATES_INFLATION_2022",
		name: "2022 Global Rate-Hike & Tech De-Rating",
		historicalPeriod: "Jan–June 2022",
		category: "HISTORICAL_CRASH",
		broadMarketShockPct: -15.0,
		sectorShocks: {
			LARGE_CAP: -12.0,
			MID_CAP: -18.0,
			SMALL_CAP: -22.0,
			BANKING: -8.0,
			IT: -28.0,
			PHARMA: -14.0,
			AUTO: -6.0,
			DEBT: -5.5,
			GOLD: 4.0,
		},
		description: "Rapid central bank rate hikes, aggressive compression in high-P/E IT multiples, banking resilience.",
	},
	{
		id: "OIL_SPIKE_120",
		name: "Brent Crude $120+ Geopolitical Shock",
		historicalPeriod: "Simulated Shock",
		category: "HISTORICAL_CRASH",
		broadMarketShockPct: -12.5,
		sectorShocks: {
			LARGE_CAP: -10.0,
			MID_CAP: -16.0,
			SMALL_CAP: -20.0,
			BANKING: -14.0,
			IT: -5.0,
			PHARMA: -4.0,
			AUTO: -18.0,
			DEBT: -3.0,
			GOLD: 12.0,
		},
		description: "Crude oil surge worsens Indian CAD and inflation, hits Auto/Paints margins, gold acts as safe haven.",
	},
	// ─── Forward-Looking GMIE Macro Tripwire Scenarios (Tier 3 Synergy Upgrade) ───
	{
		id: "GMIE_CRUDE_SURGE_115",
		name: "GMIE Tripwire: Brent $115 & INR ₹92 Shock",
		historicalPeriod: "Forward Synthetic Tripwire",
		category: "GMIE_FORWARD_TRIPWIRE",
		broadMarketShockPct: -14.0,
		sectorShocks: {
			LARGE_CAP: -12.0,
			MID_CAP: -18.0,
			SMALL_CAP: -22.0,
			BANKING: -15.0,
			IT: -6.0,
			PHARMA: -5.0,
			AUTO: -20.0,
			DEBT: -3.5,
			GOLD: 14.5,
		},
		description: "Severe crude surge expands Indian Current Account Deficit, stresses OMC/Auto margins while Bullion & IT buffer.",
	},
	{
		id: "GMIE_FII_CAPITAL_EXODUS",
		name: "GMIE Tripwire: FII ₹50k Cr Outflow Panic",
		historicalPeriod: "Forward Synthetic Tripwire",
		category: "GMIE_FORWARD_TRIPWIRE",
		broadMarketShockPct: -18.5,
		sectorShocks: {
			LARGE_CAP: -19.5,
			MID_CAP: -17.0,
			SMALL_CAP: -16.0,
			BANKING: -24.0,
			IT: -15.0,
			PHARMA: -9.0,
			AUTO: -18.0,
			DEBT: -2.0,
			GOLD: 8.0,
		},
		description: "Aggressive global foreign institutional liquidation testing domestic institutional absorption ratio (IAR).",
	},
	{
		id: "GMIE_FED_LIQUIDITY_CONTRACTION",
		name: "GMIE Tripwire: US 10Y Yield 5.25% Shock",
		historicalPeriod: "Forward Synthetic Tripwire",
		category: "GMIE_FORWARD_TRIPWIRE",
		broadMarketShockPct: -16.0,
		sectorShocks: {
			LARGE_CAP: -14.0,
			MID_CAP: -20.0,
			SMALL_CAP: -25.0,
			BANKING: -12.0,
			IT: -26.0,
			PHARMA: -11.0,
			AUTO: -14.0,
			DEBT: -6.0,
			GOLD: 5.5,
		},
		description: "Global risk-off rate shock drives aggressive valuation de-rating in high multiple equities and EM debt spreads.",
	},
	{
		id: "GMIE_CREDIT_CRUNCH_OAS_650",
		name: "GCCE Tripwire: Global High Yield OAS 650+ bps Blowout",
		historicalPeriod: "Forward Synthetic Credit Shock",
		category: "GMIE_FORWARD_TRIPWIRE",
		broadMarketShockPct: -17.5,
		sectorShocks: {
			LARGE_CAP: -15.0,
			MID_CAP: -22.0,
			SMALL_CAP: -26.0,
			BANKING: -22.0,
			IT: -14.0,
			PHARMA: -8.0,
			AUTO: -19.0,
			DEBT: -5.0,
			GOLD: 11.0,
		},
		description: "Severe credit contraction and corporate refinancing squeeze widen high-yield and commercial paper spreads, impairing leveraged financials while sovereign bonds and gold buffer.",
	},
	{
		id: "GMIE_US_RECESSION_SAHM_050",
		name: "USME Tripwire: Sahm Rule Recession Trigger (Unemployment Spike)",
		historicalPeriod: "Forward Synthetic Labor/Recession Shock",
		category: "GMIE_FORWARD_TRIPWIRE",
		broadMarketShockPct: -16.0,
		sectorShocks: {
			LARGE_CAP: -13.5,
			MID_CAP: -19.5,
			SMALL_CAP: -24.0,
			BANKING: -18.0,
			IT: -20.0,
			PHARMA: -6.0,
			AUTO: -17.0,
			DEBT: 4.5,
			GOLD: 15.0,
		},
		description: "Sahm Rule triggers as 3M moving average unemployment rises ≥0.50% above 12M low. US corporate demand slumps, triggering global risk-off contraction with safe haven rotation into Sovereign Debt and Gold.",
	},
];

export interface ScenarioImpactResult {
	scenarioId: string;
	scenarioName: string;
	estimatedPortfolioDrawdownPct: number;
	estimatedLossPer10LakhsInr: number; // Loss on ₹10 Lakhs portfolio
	resilienceRating: "VERY_RESILIENT" | "MODERATE_IMPACT" | "SEVERE_DRAWDOWN" | "VULNERABLE";
	vulnerableAssets: string[];
	hedgingAssets: string[];
}

export interface TailRiskAnalysisResult {
	engine_version: string;
	calculation_timestamp: string;
	varMetrics: {
		confidence95_dailyVaRPct: number; // Daily VaR @ 95%
		confidence99_dailyVaRPct: number; // Daily VaR @ 99%
		confidence95_monthlyVaRPct: number; // Monthly VaR @ 95%
		cvar95_expectedShortfallPct: number; // CVaR @ 95% (Average loss in worst 5%)
		cvar99_expectedShortfallPct: number; // CVaR @ 99% (Average loss in worst 1%)
	};
	stressTestScenarios: ScenarioImpactResult[];
	portfolioRobustnessScore: number; // 0 - 100
	riskClassification: "LOW_TAIL_RISK" | "BALANCED_RISK" | "HIGH_TAIL_EXPOSURE" | "CRITICAL_FAT_TAIL";
	inputs_used: {
		assetsCount: number;
		totalWeight: number;
		scenariosTested: number;
	};
	formula_applied: string;
	intermediate_steps: {
		weightedBeta: number;
		equityAllocationPct: number;
		debtGoldAllocationPct: number;
		effectiveTailThickness: number;
	};
	recommendations: string[];
}

/**
 * Calculates Tail-Risk, Conditional Value at Risk (CVaR), and macro crash scenario impacts.
 *
 * @param assets - Portfolio asset weights, sector categories, and betas
 * @param customTimestamp - Evaluation timestamp (defaults to current date)
 * @returns Complete tail-risk analysis and stress-test report
 */
export function calculateTailRiskAndStress(
	assets: PortfolioAssetInput[],
	customTimestamp?: string,
	additionalScenarios?: MacroScenarioDefinition[],
): TailRiskAnalysisResult {
	const t0 = Date.now();
	const timestamp = customTimestamp || new Date().toISOString();
	const macroCtx = centralMacroContextBus.getSynchronousSnapshot();

	if (!assets || assets.length === 0) {
		return {
			engine_version: TAIL_RISK_ENGINE_VERSION,
			calculation_timestamp: timestamp,
			varMetrics: {
				confidence95_dailyVaRPct: 0,
				confidence99_dailyVaRPct: 0,
				confidence95_monthlyVaRPct: 0,
				cvar95_expectedShortfallPct: 0,
				cvar99_expectedShortfallPct: 0,
			},
			stressTestScenarios: [],
			portfolioRobustnessScore: 50,
			riskClassification: "BALANCED_RISK",
			inputs_used: { assetsCount: 0, totalWeight: 0, scenariosTested: 0 },
			formula_applied: "EMPTY_PORTFOLIO_FALLBACK",
			intermediate_steps: { weightedBeta: 1.0, equityAllocationPct: 0, debtGoldAllocationPct: 0, effectiveTailThickness: 1.0 },
			recommendations: ["Portfolio is empty."],
		};
	}

	// 1. Calculate Core Portfolio Allocations & Weighted Beta
	let totalWeight = 0;
	let weightedBetaSum = 0;
	let equityWeight = 0;
	let debtGoldWeight = 0;

	for (const a of assets) {
		const w = a.weight;
		totalWeight += w;
		const beta = a.beta ?? (a.assetClass === "DEBT" ? 0.15 : a.assetClass === "GOLD" ? 0.05 : a.assetClass === "SMALL_CAP" ? 1.35 : 1.05);
		weightedBetaSum += w * beta;

		if (a.assetClass === "DEBT" || a.assetClass === "GOLD") {
			debtGoldWeight += w;
		} else {
			equityWeight += w;
		}
	}

	// Normalize if weights don't sum to exactly 1.0
	const normFactor = totalWeight > 0 ? 1.0 / totalWeight : 1.0;
	const weightedBeta = +(weightedBetaSum * normFactor).toFixed(3);
	const equityPct = +(equityWeight * normFactor * 100).toFixed(1);
	const debtGoldPct = +(debtGoldWeight * normFactor * 100).toFixed(1);

	// 2. Compute Empirical Historical VaR / Cornish-Fisher CVaR when daily return series exist,
	//    falling back to correlation-aware multi-asset parametric volatility otherwise.
	const assetsWithHistory = assets.filter(
		(a) => Array.isArray(a.historicalDailyReturns) && a.historicalDailyReturns.length >= 20,
	);
	let var95Daily: number;
	let var99Daily: number;
	let var95Monthly: number;
	let cvar95: number;
	let cvar99: number;
	let tailThicknessMultiplier = 1.35;
	let formulaUsed =
		"CVaR_ES = E[Loss | Loss > VaR_alpha] | Multi-Asset Parametric + Cornish-Fisher Kurtosis Expansion | Matrix Stress Testing";

	// Support both full and partial empirical histories (avoid discarding all real data when 1 asset lacks history)
	if (assetsWithHistory.length > 0) {
		const minLen = Math.min(...assetsWithHistory.map((a) => a.historicalDailyReturns!.length));
		// Build beta-normalized market factor proxy from empirical assets for any asset missing history
		const empiricalWeightSum = assetsWithHistory.reduce((s, a) => s + a.weight * normFactor, 0);
		const portfolioDailyReturns: number[] = [];
		for (let t = 0; t < minLen; t++) {
			let empiricalFactor = 0;
			let rEmpirical = 0;
			for (const a of assetsWithHistory) {
				const series = a.historicalDailyReturns!;
				const idx = series.length - minLen + t;
				const r = series[idx];
				rEmpirical += a.weight * normFactor * r;
				empiricalFactor += empiricalWeightSum > 0 ? ((a.weight * normFactor) / empiricalWeightSum) * r : 0;
			}
			let rMissingProxy = 0;
			for (const a of assets) {
				if (!a.historicalDailyReturns || a.historicalDailyReturns.length < 20) {
					const b = a.beta ?? (a.assetClass === "DEBT" ? 0.15 : a.assetClass === "GOLD" ? 0.05 : 1.0);
					rMissingProxy += a.weight * normFactor * (empiricalFactor * b);
				}
			}
			portfolioDailyReturns.push(rEmpirical + rMissingProxy);
		}

		const n = portfolioDailyReturns.length;
		const mean = portfolioDailyReturns.reduce((s, r) => s + r, 0) / n;
		const variance = portfolioDailyReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, n - 1);
		const std = Math.sqrt(variance);
		const skewness = std > 1e-12
			? portfolioDailyReturns.reduce((s, r) => s + ((r - mean) / std) ** 3, 0) / n
			: 0;
		const excessKurtosis = std > 1e-12
			? portfolioDailyReturns.reduce((s, r) => s + ((r - mean) / std) ** 4, 0) / n - 3
			: 0;

		// Cornish-Fisher LEFT-TAIL quantile expansion (evaluated at negative z_alpha = -1.645 / -2.326
		// so negative equity skewness properly WIDENS downside VaR instead of shrinking it!)
		const cfZ = (z: number): number =>
			z +
			((z * z - 1) * skewness) / 6 +
			((z * z * z - 3 * z) * Math.max(0, excessKurtosis)) / 24 -
			((2 * z * z * z - 5 * z) * skewness * skewness) / 36;

		const sortedLosses = [...portfolioDailyReturns].map((r) => -r).sort((a, b) => a - b);
		const idx95 = Math.min(n - 1, Math.max(0, Math.floor(n * 0.95)));
		const idx99 = Math.min(n - 1, Math.max(0, Math.floor(n * 0.99)));

		const histVar95 = Math.max(0, sortedLosses[idx95]);
		const histVar99 = Math.max(histVar95, sortedLosses[idx99]);
		const cfQuantile95 = Math.min(-1.645, cfZ(-1.645));
		const cfQuantile99 = Math.min(-2.326, cfZ(-2.326));
		const cfVar95 = Math.max(0, -(mean + cfQuantile95 * std));
		const cfVar99 = Math.max(cfVar95, -(mean + cfQuantile99 * std));

		var95Daily = +(Math.max(histVar95, cfVar95) * 100).toFixed(2);
		var99Daily = +(Math.max(histVar99, cfVar99, (var95Daily / 100) * 1.15) * 100).toFixed(2);
		var95Monthly = +(var95Daily * Math.sqrt(21)).toFixed(2);

		const tail95 = sortedLosses.slice(idx95);
		const tail99 = sortedLosses.slice(idx99);
		const histEs95 = tail95.length > 0 ? tail95.reduce((s, x) => s + x, 0) / tail95.length : histVar95 * 1.25;
		const histEs99 = tail99.length > 0 ? tail99.reduce((s, x) => s + x, 0) / tail99.length : histVar99 * 1.3;

		cvar95 = +Math.max(var95Daily * 1.15, histEs95 * 100).toFixed(2);
		cvar99 = +Math.max(var99Daily * 1.15, cvar95 * 1.1, histEs99 * 100).toFixed(2);
		tailThicknessMultiplier = var95Daily > 0 ? +(cvar95 / var95Daily).toFixed(2) : 1.35;
		formulaUsed =
			assetsWithHistory.length === assets.length
				? "Historical_ES_CVaR + Left-Tail Cornish-Fisher (z=-1.645/-2.326) | Matrix Stress Testing"
				: "Hybrid_Historical_BetaProxy_ES_CVaR + Left-Tail Cornish-Fisher (z=-1.645/-2.326) | Matrix Stress Testing";
	} else {
		// Correlation-adjusted parametric model (equity-defensive diversification rho=0.1, intra-equity rho=0.55)
		const equityVol = 0.165 * (equityWeight > 0 ? (weightedBetaSum - debtGoldWeight * 0.1) / equityWeight : weightedBeta);
		const defVol = 0.065;
		const wEq = equityWeight * normFactor;
		const wDef = debtGoldWeight * normFactor;
		const portAnnualVol = Math.sqrt(
			Math.max(0.0001, (wEq * Math.max(0.05, equityVol)) ** 2 + (wDef * defVol) ** 2 + 2 * 0.1 * wEq * Math.max(0.05, equityVol) * wDef * defVol),
		);
		const baseVolDaily = portAnnualVol / Math.sqrt(252);
		var95Daily = +(1.645 * baseVolDaily * 100).toFixed(2);
		var99Daily = +(2.326 * baseVolDaily * 100).toFixed(2);
		var95Monthly = +(var95Daily * Math.sqrt(21)).toFixed(2);
		cvar95 = +(var95Daily * tailThicknessMultiplier).toFixed(2);
		cvar99 = +(var99Daily * tailThicknessMultiplier * 1.15).toFixed(2);
	}

	// 3. Run Historical & GMIE Forward Tripwire Macro Stress Testing
	const scenarios = additionalScenarios && additionalScenarios.length > 0
		? [...STANDARD_MACRO_SCENARIOS, ...additionalScenarios]
		: STANDARD_MACRO_SCENARIOS;

	const stressResults: ScenarioImpactResult[] = [];
	let totalStressLossPctSum = 0;

	for (const scenario of scenarios) {
		let portfolioDrawdown = 0;
		const vulnerable: string[] = [];
		const hedging: string[] = [];

		for (const a of assets) {
			const w = a.weight * normFactor;
			const assetBeta = a.beta ?? (a.assetClass === "DEBT" ? 0.15 : a.assetClass === "GOLD" ? 0.05 : 1.0);
			const assetShock =
				scenario.sectorShocks[a.assetClass] ??
				Number((scenario.broadMarketShockPct * assetBeta).toFixed(2));
			portfolioDrawdown += w * assetShock;

			if (assetShock < scenario.broadMarketShockPct) {
				vulnerable.push(`${a.symbol} (${assetShock}%)`);
			} else if (assetShock > 0) {
				hedging.push(`${a.symbol} (+${assetShock}%)`);
			}
		}

		portfolioDrawdown = +portfolioDrawdown.toFixed(2);
		// Only negative drawdowns represent losses; positive hedge gains are 0% loss
		const lossPct = Math.max(0, -portfolioDrawdown);
		totalStressLossPctSum += lossPct;

		let resilienceRating: "VERY_RESILIENT" | "MODERATE_IMPACT" | "SEVERE_DRAWDOWN" | "VULNERABLE" = "MODERATE_IMPACT";
		if (lossPct <= 18) resilienceRating = "VERY_RESILIENT";
		else if (lossPct <= 30) resilienceRating = "MODERATE_IMPACT";
		else if (lossPct <= 45) resilienceRating = "SEVERE_DRAWDOWN";
		else resilienceRating = "VULNERABLE";

		const lossPer10L = +Math.round(1000000 * (lossPct / 100));

		stressResults.push({
			scenarioId: scenario.id,
			scenarioName: scenario.name,
			estimatedPortfolioDrawdownPct: portfolioDrawdown,
			estimatedLossPer10LakhsInr: lossPer10L,
			resilienceRating,
			vulnerableAssets: vulnerable.slice(0, 3),
			hedgingAssets: hedging.slice(0, 3),
		});
	}

	// 4. Portfolio Robustness Scoring (0 - 100)
	// Base: 100 minus penalty for excessive drawdown and lack of hedging
	const avgDrawdown = totalStressLossPctSum / scenarios.length;
	let robustnessScore = Math.round(100 - avgDrawdown * 1.8 + (debtGoldPct >= 20 ? 10 : 0));
	robustnessScore = Math.min(100, Math.max(10, robustnessScore));

	let riskClassification: "LOW_TAIL_RISK" | "BALANCED_RISK" | "HIGH_TAIL_EXPOSURE" | "CRITICAL_FAT_TAIL" =
		"BALANCED_RISK";
	if (robustnessScore >= 75) riskClassification = "LOW_TAIL_RISK";
	else if (robustnessScore >= 55) riskClassification = "BALANCED_RISK";
	else if (robustnessScore >= 35) riskClassification = "HIGH_TAIL_EXPOSURE";
	else riskClassification = "CRITICAL_FAT_TAIL";

	const recommendations: string[] = [];
	if (debtGoldPct < 15) {
		recommendations.push("Increase defensive allocation (Debt / Gold / Multi-Asset) to at least 15–20% to dampen COVID/GFC-style tail drawdowns.");
	}
	if (weightedBeta > 1.25) {
		recommendations.push(`High portfolio beta (${weightedBeta}). Rebalance high-beta cyclicals into low-beta compounders to lower downside CVaR.`);
	}
	if (recommendations.length === 0) {
		recommendations.push("Portfolio exhibits healthy resilience across tested historical macro stress scenarios.");
	}

	telemetryBus.report({
		engineId: "tail-risk-stress",
		engineName: "Tail-Risk & Macro Stress Engine",
		category: "Risk & Regime",
		reportedAt: timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: robustnessScore,
		itemsProcessed: assets.length,
		errorCount: 0,
		meta: { riskClassification, macroRegime: macroCtx.macroRegime, scenariosTested: scenarios.length },
	});

	return {
		engine_version: TAIL_RISK_ENGINE_VERSION,
		calculation_timestamp: timestamp,
		varMetrics: {
			confidence95_dailyVaRPct: var95Daily,
			confidence99_dailyVaRPct: var99Daily,
			confidence95_monthlyVaRPct: var95Monthly,
			cvar95_expectedShortfallPct: cvar95,
			cvar99_expectedShortfallPct: cvar99,
		},
		stressTestScenarios: stressResults,
		portfolioRobustnessScore: robustnessScore,
		riskClassification,
		inputs_used: {
			assetsCount: assets.length,
			totalWeight: +totalWeight.toFixed(2),
			scenariosTested: scenarios.length,
		},
		formula_applied: formulaUsed,
		intermediate_steps: {
			weightedBeta,
			equityAllocationPct: equityPct,
			debtGoldAllocationPct: debtGoldPct,
			effectiveTailThickness: tailThicknessMultiplier,
		},
		recommendations,
	};
}

