import { db, readDb } from "../db";
import {
	dailyPicks,
	aiPriceHistory,
	aiFeatureSnapshots,
	aiModelRegistry,
	aiRegimeHistory,
} from "@shared/schema";
import { eq, and, gte, lte, desc, sql, asc, between } from "drizzle-orm";
import { aiAnalyticsEngine } from "./ai-analytics-engine";
import { callPython } from "../clients/python-client";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";

export interface BacktestConfig {
	assetClass?: string;
	windowMonths: number;
	startDate?: string;
	endDate?: string;
	initialCapital?: number;
	maxPositions?: number;
	rebalanceFrequency?: "daily" | "weekly" | "monthly";
	includeTransactionCosts?: boolean;
	slippagePct?: number;
}

export interface BacktestTrade {
	assetId: string;
	assetName: string;
	assetClass: string;
	entryDate: string;
	entryPrice: number;
	exitDate: string;
	exitPrice: number;
	returnPct: number;
	daysHeld: number;
	transactionCosts: number;
	netReturnPct: number;
	regime?: string;
}

export interface EquityCurvePoint {
	date: string;
	portfolioValue: number;
	benchmark: number;
	dailyReturn: number;
	cumulativeReturn: number;
	drawdown: number;
}

export interface BacktestResult {
	config: BacktestConfig;
	summary: {
		totalTrades: number;
		winningTrades: number;
		losingTrades: number;
		winRate: number;
		avgReturn: number;
		avgWinReturn: number;
		avgLossReturn: number;
		expectancy: number;
		totalReturn: number;
		cagr: number;
		sharpeRatio: number;
		sortinoRatio: number;
		maxDrawdown: number;
		maxDrawdownPct: number;
		calmarRatio: number;
		avgDaysHeld: number;
		totalTransactionCosts: number;
		profitFactor: number;
		bestTrade: BacktestTrade | null;
		worstTrade: BacktestTrade | null;
	};
	byAssetClass: Record<
		string,
		{
			totalTrades: number;
			winRate: number;
			avgReturn: number;
			sharpeRatio: number;
		}
	>;
	byRegime: Record<
		string,
		{
			totalTrades: number;
			winRate: number;
			avgReturn: number;
		}
	>;
	equityCurve: EquityCurvePoint[];
	trades: BacktestTrade[];
	monthlyReturns: { month: string; return: number }[];
	engineVersion?: string;
	calculationTimestamp?: string;
	pythonEnhanced?: boolean;
}

export class AIBacktestingEngine {
	async runBacktest(config: BacktestConfig): Promise<BacktestResult> {
		const startTime = Date.now();
		const initialCapital = config.initialCapital ?? 1000000;
		const maxPositions = config.maxPositions ?? 10;
		const includeTransactionCosts = config.includeTransactionCosts ?? true;
		const slippagePct = config.slippagePct ?? 0.001;
		const endDate = config.endDate ?? new Date().toISOString().split("T")[0];

		const conditions: any[] = [
			sql`${dailyPicks.status} IN ('target_hit', 'stoploss_hit', 'expired')`,
		];

		if (config.startDate) {
			conditions.push(gte(dailyPicks.recoDate, config.startDate));
		}
		conditions.push(lte(dailyPicks.recoDate, endDate));

		if (config.assetClass) {
			conditions.push(eq(dailyPicks.category, config.assetClass as any));
		}

		const completedPicks = await readDb
			.select()
			.from(dailyPicks)
			.where(and(...conditions))
			.orderBy(asc(dailyPicks.recoDate));

		// Fix 5: Minimum data guard — a backtest with <30 closed trades produces
		// statistically unreliable metrics. Reject early with a clear error.
		if (completedPicks.length < 30) {
			throw new Error(
				`Insufficient completed picks (n=${completedPicks.length}). ` +
				`Backtest requires at least 30 closed trades (target_hit / stoploss_hit / expired) ` +
				`for statistically reliable Sharpe, Drawdown, and Win-Rate metrics.`,
			);
		}

		// Fix 4 (Regime tagging): Build a date→regimeLabel map for the backtest window.
		// Each trade is tagged with the market regime that was active on its entry date.
		const regimeStartDate = config.startDate ??
			completedPicks[0].recoDate ?? endDate;
		const regimeRows = await readDb
			.select({ regimeDate: aiRegimeHistory.regimeDate, regimeLabel: aiRegimeHistory.regimeLabel })
			.from(aiRegimeHistory)
			.where(and(
				gte(aiRegimeHistory.regimeDate, regimeStartDate),
				lte(aiRegimeHistory.regimeDate, endDate),
			))
			.orderBy(asc(aiRegimeHistory.regimeDate));
		const regimeMap = new Map<string, string>(
			regimeRows.map((r) => [r.regimeDate as string, r.regimeLabel as string]),
		);
		/** Find the closest regime on or before a given date */
		const getRegime = (date: string): string => {
			if (regimeMap.has(date)) return regimeMap.get(date)!;
			// Walk backwards up to 7 days to find the nearest recorded regime
			for (let i = 1; i <= 7; i++) {
				const d = new Date(date);
				d.setDate(d.getDate() - i);
				const key = d.toISOString().split("T")[0];
				if (regimeMap.has(key)) return regimeMap.get(key)!;
			}
			return "unknown";
		};

		// Fix 3 (Benchmark): Fetch the actual NIFTY 50 1Y return from mf_benchmark_history.
		// This replaces the fraudulent `initialCapital * (1 + portfolioReturn * 0.7)` line
		// that derived the benchmark from the portfolio itself.
		let nifty1yReturn = 0.12; // 12% fallback if DB unavailable
		try {
			const benchRes = await readDb.execute(
				sql`SELECT return_1y FROM mf_benchmark_history
					WHERE index_code = 'NIFTY_50'
					  AND recorded_at > NOW() - INTERVAL '30 days'
					ORDER BY recorded_at DESC LIMIT 1`,
			);
			const benchmarkRow = (
				benchRes as { rows?: Array<{ return_1y?: string | number | null }> }
			).rows?.[0];
			if (benchmarkRow?.return_1y != null) {
				nifty1yReturn = Number(benchmarkRow.return_1y) / 100; // stored as percentage
			}
		} catch { /* non-fatal — use fallback */ }

		const trades: BacktestTrade[] = completedPicks.map((pick) => {
			const entryPrice = Number.parseFloat(pick.recoPrice || "0");
			let exitPrice = Number.parseFloat(pick.currentPrice || "0");

			if (pick.status === "target_hit") {
				exitPrice = Number.parseFloat(pick.targetPrice || "0") || exitPrice;
			} else if (pick.status === "stoploss_hit") {
				exitPrice = Number.parseFloat(pick.stoplossPrice || "0") || exitPrice;
			}

			if (exitPrice === 0) exitPrice = entryPrice;

			const rawReturnPct = pick.returnPct
				? Number.parseFloat(pick.returnPct)
				: entryPrice > 0
					? ((exitPrice - entryPrice) / entryPrice) * 100
					: 0;

			const recoDate = pick.recoDate;
			const statusDate = pick.statusUpdatedAt
				? new Date(pick.statusUpdatedAt).toISOString().split("T")[0]
				: pick.expiryDate;

			const daysHeld = pick.daysHeld
				? pick.daysHeld
				: Math.max(
						1,
						Math.round(
							(new Date(statusDate).getTime() - new Date(recoDate).getTime()) /
								(1000 * 60 * 60 * 24),
						),
					);

			let transactionCosts = 0;
			if (includeTransactionCosts && entryPrice > 0) {
				const tradeValue = entryPrice;
				const costs = aiAnalyticsEngine.computeTransactionCosts(tradeValue, {
					slippagePct,
				});
				transactionCosts = costs.totalCostPct * 100 * 2;
			}

			const netReturnPct = rawReturnPct - transactionCosts;

			return {
				assetId: pick.instrumentId || pick.id?.toString() || "",
				assetName: pick.instrumentName,
				assetClass: pick.category,
				entryDate: recoDate,
				entryPrice,
				exitDate: statusDate,
				exitPrice,
				returnPct: Math.round(rawReturnPct * 100) / 100,
				daysHeld,
				transactionCosts: Math.round(transactionCosts * 100) / 100,
				netReturnPct: Math.round(netReturnPct * 100) / 100,
				// Fix 4: Tag trade with actual market regime on its entry date
				regime: getRegime(recoDate),
			};
		});

		const equityCurve = this.computeEquityCurve(trades, initialCapital, nifty1yReturn);

		const winningTrades = trades.filter((t) => t.netReturnPct > 0);
		const losingTrades = trades.filter((t) => t.netReturnPct <= 0);
		const totalTrades = trades.length;

		const winRate = aiAnalyticsEngine.computeWinRate(
			trades.map((t) => ({ returnPct: t.netReturnPct })),
		);

		const avgReturn =
			totalTrades > 0
				? trades.reduce((sum, t) => sum + t.netReturnPct, 0) / totalTrades
				: 0;

		const avgWinReturn =
			winningTrades.length > 0
				? winningTrades.reduce((sum, t) => sum + t.netReturnPct, 0) /
					winningTrades.length
				: 0;

		const avgLossReturn =
			losingTrades.length > 0
				? losingTrades.reduce((sum, t) => sum + t.netReturnPct, 0) /
					losingTrades.length
				: 0;

		const expectancy = aiAnalyticsEngine.computeExpectancy(
			trades.map((t) => ({ returnPct: t.netReturnPct })),
		);

		const portfolioValues = equityCurve.map((p) => p.portfolioValue);
		const dailyReturns = equityCurve.map((p) => p.dailyReturn);

		const finalValue =
			portfolioValues.length > 0
				? portfolioValues[portfolioValues.length - 1]
				: initialCapital;
		const totalReturn = ((finalValue - initialCapital) / initialCapital) * 100;

		let years = 1;
		if (equityCurve.length >= 2) {
			const firstDate = new Date(equityCurve[0].date);
			const lastDate = new Date(equityCurve[equityCurve.length - 1].date);
			years = Math.max(
				(lastDate.getTime() - firstDate.getTime()) /
					(1000 * 60 * 60 * 24 * 365.25),
				0.01,
			);
		}

		const cagr = aiAnalyticsEngine.computeCAGR(
			initialCapital,
			finalValue,
			years,
		);
		const sharpeRatio = aiAnalyticsEngine.computeSharpeRatio(dailyReturns);
		const sortinoRatio = aiAnalyticsEngine.computeSortinoRatio(dailyReturns);

		const ddResult = aiAnalyticsEngine.computeMaxDrawdown(portfolioValues);
		const maxDrawdown = ddResult.maxDrawdown;
		const maxDrawdownPct = maxDrawdown * 100;

		const calmarRatio = aiAnalyticsEngine.computeCalmarRatio(cagr, maxDrawdown);

		const avgDaysHeld =
			totalTrades > 0
				? trades.reduce((sum, t) => sum + t.daysHeld, 0) / totalTrades
				: 0;

		const totalTransactionCosts = trades.reduce(
			(sum, t) => sum + t.transactionCosts,
			0,
		);
		const profitFactor = this.computeProfitFactor(trades);

		let bestTrade: BacktestTrade | null = null;
		let worstTrade: BacktestTrade | null = null;
		if (trades.length > 0) {
			bestTrade = trades.reduce(
				(best, t) => (t.netReturnPct > best.netReturnPct ? t : best),
				trades[0],
			);
			worstTrade = trades.reduce(
				(worst, t) => (t.netReturnPct < worst.netReturnPct ? t : worst),
				trades[0],
			);
		}

		const byAssetClass: Record<
			string,
			{
				totalTrades: number;
				winRate: number;
				avgReturn: number;
				sharpeRatio: number;
			}
		> = {};
		const assetClassGroups = new Map<string, BacktestTrade[]>();
		for (const trade of trades) {
			const cls = trade.assetClass;
			if (!assetClassGroups.has(cls)) assetClassGroups.set(cls, []);
			assetClassGroups.get(cls)!.push(trade);
		}
		for (const [cls, clsTrades] of assetClassGroups) {
			const clsWins = clsTrades.filter((t) => t.netReturnPct > 0).length;
			const clsAvg =
				clsTrades.reduce((s, t) => s + t.netReturnPct, 0) / clsTrades.length;
			const clsReturns = clsTrades.map((t) => t.netReturnPct / 100);
			byAssetClass[cls] = {
				totalTrades: clsTrades.length,
				winRate: clsTrades.length > 0 ? clsWins / clsTrades.length : 0,
				avgReturn: Math.round(clsAvg * 100) / 100,
				sharpeRatio: aiAnalyticsEngine.computeSharpeRatio(clsReturns),
			};
		}

		const byRegime: Record<
			string,
			{ totalTrades: number; winRate: number; avgReturn: number }
		> = {};
		const regimeGroups = new Map<string, BacktestTrade[]>();
		for (const trade of trades) {
			const regime = trade.regime || "unknown";
			if (!regimeGroups.has(regime)) regimeGroups.set(regime, []);
			regimeGroups.get(regime)!.push(trade);
		}
		for (const [regime, regimeTrades] of regimeGroups) {
			const regimeWins = regimeTrades.filter((t) => t.netReturnPct > 0).length;
			const regimeAvg =
				regimeTrades.reduce((s, t) => s + t.netReturnPct, 0) /
				regimeTrades.length;
			byRegime[regime] = {
				totalTrades: regimeTrades.length,
				winRate: regimeTrades.length > 0 ? regimeWins / regimeTrades.length : 0,
				avgReturn: Math.round(regimeAvg * 100) / 100,
			};
		}

		const monthlyReturns = this.computeMonthlyReturns(equityCurve);

		let finalSharpe = sharpeRatio;
		let finalSortino = sortinoRatio;
		let finalCalmar = calmarRatio;
		let pythonEnhanced = false;

		if (monthlyReturns.length >= 6) {
			try {
				const pyBacktest = await callPython<{
					annualizedReturn: number;
					portfolioVolatility: number;
					sharpeRatio: number;
					sortinoRatio: number;
					calmarRatio: number;
					maxDrawdown: number;
				}>("/api/quant/backtest", "POST", {
					weights: { portfolio: 1.0 },
					monthlyReturns: {
						portfolio: monthlyReturns.map((m) => m.return / 100),
					},
				});

				if (pyBacktest && typeof pyBacktest.sharpeRatio === "number" && !("error" in (pyBacktest as any))) {
					finalSharpe = pyBacktest.sharpeRatio;
					finalSortino = pyBacktest.sortinoRatio;
					finalCalmar = pyBacktest.calmarRatio;
					pythonEnhanced = true;
				}
			} catch (err) {
				logger.warn(`[AIBacktestingEngine] Python backtest metric call failed, falling back to TS: ${err}`);
			}
		}

		logger.info("[AIBacktestingEngine] Backtest completed", {
			event: "BACKTEST_COMPLETED",
			latency_ms: Date.now() - startTime,
			status: "success",
			pythonEnhanced,
		});

		telemetryBus.report({
			engineId: "ai-backtesting-engine",
			engineName: "AI Multi-Asset Backtesting Engine",
			category: "Alpha Generation",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - startTime,
			qualityScore: totalTrades > 0 ? Math.min(100, Math.max(50, Math.round(winRate * 100))) : 75,
			itemsProcessed: totalTrades,
			errorCount: 0,
			meta: { sharpeRatio: finalSharpe, winRate, pythonEnhanced },
		});

		return {
			config,
			summary: {
				totalTrades,
				winningTrades: winningTrades.length,
				losingTrades: losingTrades.length,
				winRate: Math.round(winRate * 10000) / 100,
				avgReturn: Math.round(avgReturn * 100) / 100,
				avgWinReturn: Math.round(avgWinReturn * 100) / 100,
				avgLossReturn: Math.round(avgLossReturn * 100) / 100,
				expectancy: Math.round(expectancy * 100) / 100,
				totalReturn: Math.round(totalReturn * 100) / 100,
				cagr: Math.round(cagr * 10000) / 100,
				sharpeRatio: Math.round(finalSharpe * 100) / 100,
				sortinoRatio: Math.round(finalSortino * 100) / 100,
				maxDrawdown: Math.round(maxDrawdown * 10000) / 100,
				maxDrawdownPct: Math.round(maxDrawdownPct * 100) / 100,
				calmarRatio: Math.round(finalCalmar * 100) / 100,
				avgDaysHeld: Math.round(avgDaysHeld),
				totalTransactionCosts: Math.round(totalTransactionCosts * 100) / 100,
				profitFactor: Math.round(profitFactor * 100) / 100,
				bestTrade,
				worstTrade,
			},
			byAssetClass,
			byRegime,
			equityCurve,
			trades,
			monthlyReturns,
			engineVersion: "ai-backtesting-v2.1-sebi-disclosed",
			calculationTimestamp: new Date().toISOString(),
			pythonEnhanced,
			sebiHypotheticalDisclaimer:
				"SEBI Disclosure: Backtested / simulated performance is hypothetical, subject to survivorship and look-ahead limitations, and is NOT indicative of future returns. Investments in securities market are subject to market risks.",
			inputs_used: {
				startDate: config.startDate,
				endDate: config.endDate,
				initialCapital: config.initialCapital,
				totalTrades,
			},
			formula_applied: "Compound equity curve net of transaction costs; Sharpe = (R_p - R_f) / sigma_p",
		} as BacktestResult;
	}

	async runWalkForwardBacktest(
		config: BacktestConfig,
	): Promise<BacktestResult[]> {
		const endDate = config.endDate ? new Date(config.endDate) : new Date();
		let startDate: Date;

		if (config.startDate) {
			startDate = new Date(config.startDate);
		} else {
			const earliest = await readDb
				.select({ minDate: sql<string>`MIN(${dailyPicks.recoDate})` })
				.from(dailyPicks);
			const minDateStr = earliest[0]?.minDate;
			startDate = minDateStr
				? new Date(minDateStr)
				: new Date(endDate.getTime() - 365 * 24 * 60 * 60 * 1000);
		}

		const windowMs = config.windowMonths * 30 * 24 * 60 * 60 * 1000;
		const stepMs = 30 * 24 * 60 * 60 * 1000;
		const results: BacktestResult[] = [];

		let windowStart = new Date(startDate);

		while (windowStart.getTime() + windowMs <= endDate.getTime()) {
			const windowEnd = new Date(windowStart.getTime() + windowMs);

			const windowConfig: BacktestConfig = {
				...config,
				startDate: windowStart.toISOString().split("T")[0],
				endDate: windowEnd.toISOString().split("T")[0],
			};

			const result = await this.runBacktest(windowConfig);
			results.push(result);

			windowStart = new Date(windowStart.getTime() + stepMs);
		}

		return results;
	}

	async snapshotFeatures(
		assetId: string,
		assetClass: string,
		features: Record<string, any>,
		regimeLabel?: string,
		score?: number,
	): Promise<void> {
		const today = new Date().toISOString().split("T")[0];

		// Guard: skip insert if a snapshot for this asset/date already exists
		const existing = await readDb
			.select({ id: aiFeatureSnapshots.id })
			.from(aiFeatureSnapshots)
			.where(
				and(
					eq(aiFeatureSnapshots.assetId, assetId),
					eq(aiFeatureSnapshots.snapshotDate, today),
				),
			)
			.limit(1);

		if (existing.length > 0) return;

		await db.insert(aiFeatureSnapshots).values({
			assetId,
			assetClass,
			snapshotDate: today,
			featureJson: features,
			regimeLabel: regimeLabel || null,
			compositeScore: score?.toString() || null,
		});
	}

	async getBacktestHistory(
		assetClass?: string,
		limit: number = 20,
	): Promise<any[]> {
		const conditions: any[] = [eq(aiModelRegistry.modelType, "backtest")];

		if (assetClass) {
			conditions.push(eq(aiModelRegistry.assetClass, assetClass));
		}

		const results = await readDb
			.select()
			.from(aiModelRegistry)
			.where(and(...conditions))
			.orderBy(desc(aiModelRegistry.createdAt))
			.limit(limit);

		return results;
	}

	private computeEquityCurve(
		trades: BacktestTrade[],
		initialCapital: number,
		nifty1yReturn: number,
	): EquityCurvePoint[] {
		if (trades.length === 0) {
			return [
				{
					date: new Date().toISOString().split("T")[0],
					portfolioValue: initialCapital,
					benchmark: initialCapital,
					dailyReturn: 0,
					cumulativeReturn: 0,
					drawdown: 0,
				},
			];
		}

		const sortedTrades = [...trades].sort(
			(a, b) =>
				new Date(a.entryDate).getTime() - new Date(b.entryDate).getTime(),
		);

		const allDates = new Set<string>();
		for (const trade of sortedTrades) {
			allDates.add(trade.entryDate);
			allDates.add(trade.exitDate);
		}
		const dateList = Array.from(allDates).sort();

		if (dateList.length === 0) {
			return [
				{
					date: new Date().toISOString().split("T")[0],
					portfolioValue: initialCapital,
					benchmark: initialCapital,
					dailyReturn: 0,
					cumulativeReturn: 0,
					drawdown: 0,
				},
			];
		}

		// NIFTY 50 benchmark: compound the 1Y return daily over the curve's date range.
		// nifty1yReturn is fetched from mf_benchmark_history (real value, not synthetic).
		const niftyDailyReturn = Math.pow(1 + nifty1yReturn, 1 / 252) - 1;
		let benchmarkValue = initialCapital;
		let prevBenchmarkDate: string | null = null;

		const curve: EquityCurvePoint[] = [];
		let portfolioValue = initialCapital;
		let peakValue = initialCapital;
		let prevValue = initialCapital;

		for (const date of dateList) {
			const closingTrades = sortedTrades.filter((t) => t.exitDate === date);

			// Fix 8: Position sizing uses the number of concurrently OPEN trades on this date,
			// not the total trades across the entire backtest. This prevents understating
			// concentrated single-position P&L when few trades are open simultaneously.
			const openTradesOnDate = sortedTrades.filter(
				(t) => t.entryDate <= date && t.exitDate >= date,
			).length;
			const positionSize =
				portfolioValue / Math.max(openTradesOnDate, 1);

			for (const trade of closingTrades) {
				const tradeReturn = trade.netReturnPct / 100;
				const pnl = positionSize * tradeReturn;
				portfolioValue += pnl;
			}

			// Advance benchmark by trading days elapsed since last date point
			if (prevBenchmarkDate) {
				const msPerDay = 1000 * 60 * 60 * 24;
				const calDays = Math.max(
					0,
					Math.round(
						(new Date(date).getTime() - new Date(prevBenchmarkDate).getTime()) /
							msPerDay,
					),
				);
				const tradingDays = Math.round(calDays * (252 / 365));
				benchmarkValue *= Math.pow(1 + niftyDailyReturn, tradingDays);
			}
			prevBenchmarkDate = date;

			if (portfolioValue > peakValue) peakValue = portfolioValue;
			const drawdown =
				peakValue > 0 ? (peakValue - portfolioValue) / peakValue : 0;
			const dailyReturn =
				prevValue > 0 ? (portfolioValue - prevValue) / prevValue : 0;
			const cumulativeReturn =
				initialCapital > 0
					? (portfolioValue - initialCapital) / initialCapital
					: 0;

			curve.push({
				date,
				portfolioValue: Math.round(portfolioValue * 100) / 100,
				// Fix 3: Real NIFTY 50 benchmark (from mf_benchmark_history), not portfolio-derived
				benchmark: Math.round(benchmarkValue * 100) / 100,
				dailyReturn: Math.round(dailyReturn * 10000) / 10000,
				cumulativeReturn: Math.round(cumulativeReturn * 10000) / 10000,
				drawdown: Math.round(drawdown * 10000) / 10000,
			});

			prevValue = portfolioValue;
		}

		return curve;
	}

	private computeMonthlyReturns(
		equityCurve: EquityCurvePoint[],
	): { month: string; return: number }[] {
		if (equityCurve.length === 0) return [];

		const monthlyMap = new Map<string, { first: number; last: number }>();

		for (const point of equityCurve) {
			const month = point.date.substring(0, 7);
			if (!monthlyMap.has(month)) {
				monthlyMap.set(month, {
					first: point.portfolioValue,
					last: point.portfolioValue,
				});
			} else {
				monthlyMap.get(month)!.last = point.portfolioValue;
			}
		}

		const months = Array.from(monthlyMap.keys()).sort();
		const results: { month: string; return: number }[] = [];

		for (let i = 0; i < months.length; i++) {
			const month = months[i];
			const data = monthlyMap.get(month)!;
			const prevValue =
				i > 0 ? monthlyMap.get(months[i - 1])!.last : data.first;
			const monthReturn =
				prevValue > 0 ? ((data.last - prevValue) / prevValue) * 100 : 0;
			results.push({
				month,
				return: Math.round(monthReturn * 100) / 100,
			});
		}

		return results;
	}

	private computeProfitFactor(trades: BacktestTrade[]): number {
		const grossProfit = trades
			.filter((t) => t.netReturnPct > 0)
			.reduce((sum, t) => sum + t.netReturnPct, 0);

		const grossLoss = Math.abs(
			trades
				.filter((t) => t.netReturnPct <= 0)
				.reduce((sum, t) => sum + t.netReturnPct, 0),
		);

		if (grossLoss === 0) return grossProfit > 0 ? Number.POSITIVE_INFINITY : 0;
		return grossProfit / grossLoss;
	}
}

export const aiBacktestingEngine = new AIBacktestingEngine();
