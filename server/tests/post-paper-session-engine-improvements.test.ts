import { describe, expect, it } from "vitest";
import {
	CARRY_AND_FUND_CALIBRATION_CATEGORIES,
	resolveCategoryMaxCap,
} from "../services/scorer-calibration-service";
import {
	CIRCUIT_BREAKER_TTL_MS,
	filterAndNormalizeHydratedCircuitBreakers,
} from "../services/engine-learning-orchestrator";
import { computeCompositeTechnicalScores } from "../services/algo-signal-engine";
import {
	aggregateBasketCloseAccounting,
	evaluateDynamicMultiAssetRegimeExit,
	selectStrategyDifferentiatedFallback,
} from "../services/prop-algo-paper-engine";
import { collapseMultiLegSpreadExitsForLearning } from "../services/prop-trade-outcome-learner";
import {
	detectImplausiblePickPriceDislocation,
	shouldDeferSameDayPositionalStopLoss,
} from "../services/pick-of-the-day-service";
import { sanitizeClosedPickReturnPct } from "../services/pick-outcome-analyzer";
import { extractTransactionCalibrationSample } from "../services/model-portfolio-algo-service";

describe("Post-Paper-Trading Engine Improvements (P0-1 .. P1-2)", () => {
	describe("P0-1: POTD threshold caps & stale circuit breaker isolation", () => {
		it("enforces lower max cap (55) on carry/fund categories and 65 on directional categories", () => {
			for (const cat of CARRY_AND_FUND_CALIBRATION_CATEGORIES) {
				expect(resolveCategoryMaxCap(cat)).toBe(55);
			}
			expect(resolveCategoryMaxCap("bonds")).toBe(55);
			expect(resolveCategoryMaxCap("fixed_deposits")).toBe(55);
			expect(resolveCategoryMaxCap("etfs")).toBe(55);
			expect(resolveCategoryMaxCap("listed_stocks")).toBe(65);
			expect(resolveCategoryMaxCap("derivatives")).toBe(65);
			expect(resolveCategoryMaxCap("global_stocks")).toBe(65);
		});

		it("expires legacy breakers older than 24h TTL and isolates Transaction engines from POTD", () => {
			const nowMs = Date.parse("2026-12-29T10:00:00Z");
			const staleDec21 = "2026-12-21T13:30:35Z";
			const fresh2hAgo = new Date(nowMs - 2 * 3600 * 1000).toISOString();

			const res = filterAndNormalizeHydratedCircuitBreakers(
				[
					{
						engineId: "domestic-market-intelligence",
						deltaPts: 5,
						reason: "Old Dec 21 breaker",
						activatedAt: staleDec21,
					},
					{
						engineId: "trade-reconciliation-engine",
						deltaPts: 5,
						reason: "Fresh legacy breaker missing affectsPotdScorer",
						activatedAt: fresh2hAgo,
					},
					{
						engineId: "mcx-bhavcopy-service",
						deltaPts: 5,
						reason: "Fresh Data Quality breaker",
						activatedAt: fresh2hAgo,
					},
				],
				nowMs,
				CIRCUIT_BREAKER_TTL_MS,
			);

			expect(res.expiredCount).toBe(1);
			expect(res.activeBreakers).toHaveLength(2);
			const recon = res.activeBreakers.find((b) => b.engineId === "trade-reconciliation-engine");
			expect(recon?.affectsPotdScorer).toBe(false);
			expect(recon?.deltaPts).toBe(0);
			const mcx = res.activeBreakers.find((b) => b.engineId === "mcx-bhavcopy-service");
			expect(mcx?.affectsPotdScorer).toBe(true);
			expect(mcx?.deltaPts).toBe(5);
			expect(res.rescopedCount).toBe(2);
		});
	});

	describe("P0-2: AlgoSignalEngine SMA50 holiday-window anchor & score compression fix", () => {
		it("produces actionable bullish confidence (>= 60) on both 43-bar holiday windows and 60-bar trends", () => {
			const makePullbackUptrend = (n: number) => {
				const closes: number[] = [];
				let price = 100;
				for (let i = 0; i < n; i++) {
					price += i % 4 === 2 ? -0.35 : 0.85;
					closes.push(+price.toFixed(2));
				}
				const highs = closes.map((c) => c + 0.6);
				const lows = closes.map((c) => c - 0.5);
				const volumes = closes.map((_, i) => (i >= n - 5 ? 180000 : 120000));
				return { closes, highs, lows, volumes };
			};

			for (const len of [43, 60]) {
				const s = makePullbackUptrend(len);
				const scores = computeCompositeTechnicalScores({ ...s, pvaBoostFactor: 1.15 });
				const composite =
					scores.smaScore * 0.4 + scores.rsiScore * 0.3 + scores.momentumScore * 0.3;
				expect(scores.sma50).toBeLessThan(scores.sma20);
				expect(scores.smaScore).toBeGreaterThan(0.5);
				expect(Math.round(Math.abs(composite) * 100)).toBeGreaterThanOrEqual(60);
			}
		});

		it("does not cancel strong steady breakouts when RSI > 72", () => {
			const closes = Array.from({ length: 60 }, (_, i) => 100 + i * 0.65);
			const highs = closes.map((c) => c + 0.6);
			const lows = closes.map((c) => c - 0.5);
			const volumes = closes.map((_, i) => (i >= 55 ? 180000 : 120000));
			const scores = computeCompositeTechnicalScores({
				closes,
				highs,
				lows,
				volumes,
				pvaBoostFactor: 1.15,
			});
			const composite =
				scores.smaScore * 0.4 + scores.rsiScore * 0.3 + scores.momentumScore * 0.3;
			expect(scores.rsi14).toBeGreaterThan(72);
			expect(scores.rsiScore).toBeGreaterThan(0);
			expect(Math.round(Math.abs(composite) * 100)).toBeGreaterThanOrEqual(60);
		});

		it("keeps flat/choppy series below actionable threshold (< 40 hold)", () => {
			const closes = Array.from({ length: 60 }, (_, i) => 100 + (i % 2 === 0 ? 0.3 : -0.3));
			const highs = closes.map((c) => c + 0.5);
			const lows = closes.map((c) => c - 0.5);
			const volumes = closes.map(() => 100000);
			const scores = computeCompositeTechnicalScores({
				closes,
				highs,
				lows,
				volumes,
				pvaBoostFactor: 1.0,
			});
			const composite =
				scores.smaScore * 0.4 + scores.rsiScore * 0.3 + scores.momentumScore * 0.3;
			expect(Math.round(Math.abs(composite) * 100)).toBeLessThan(40);
		});
	});

	describe("P0-3: Prop Desk multi-leg spread basket accounting & anti-churn guards", () => {
		it("aggregates simultaneous multi-leg option spread unwinds as ONE winning basket trade", () => {
			const basketAcc = aggregateBasketCloseAccounting({
				currentClosed: 9,
				currentWins: 3,
				currentGrossProfit: 10000,
				currentGrossLoss: 8000,
				basketLegsClosed: 2,
				basketNetPnl: 7587 - 3498,
			});
			expect(basketAcc.closedTradesCount).toBe(10);
			expect(basketAcc.winningTradesCount).toBe(4);
			expect(basketAcc.grossProfit).toBe(14089);
			expect(basketAcc.grossLoss).toBe(8000);

			const t0 = new Date("2026-12-28T06:00:00Z");
			const t1 = new Date("2026-12-28T06:00:04Z");
			const collapsed = collapseMultiLegSpreadExitsForLearning([
				{
					engineId: "long-short-derivatives",
					symbol: "NIFTY261225300CE",
					action: "BUY",
					totalCharges: "65.00",
					netPnl: "7587.00",
					signalRationale: "55% Credit Harvester [Atomic Unwind Phase 1]",
					factorsConsidered: ["atomic_option_spread_exit", "short_leg_closed_first"],
					executedAt: t0,
				},
				{
					engineId: "long-short-derivatives",
					symbol: "NIFTY261225400CE",
					action: "SELL",
					totalCharges: "55.00",
					netPnl: "-3498.00",
					signalRationale: "55% Credit Harvester [Atomic Unwind Phase 2]",
					factorsConsidered: ["atomic_option_spread_exit", "unwind_phase_2"],
					executedAt: t1,
				},
			]);
			expect(collapsed).toHaveLength(1);
			expect(Number(collapsed[0].netPnl)).toBeCloseTo(4089, 2);
			expect(Number(collapsed[0].totalCharges)).toBeCloseTo(120, 2);
		});

		it("prevents T+0/T+1 churn inside model-portfolio-core TRENDING_BEARISH rotation", () => {
			expect(
				evaluateDynamicMultiAssetRegimeExit({
					engineId: "model-portfolio-core",
					symbol: "KOTAKBANK",
					regime: "TRENDING_BEARISH",
					entryPrice: 1800,
					currentPrice: 1785,
					heldDays: 1.0,
				}).shouldExit,
			).toBe(false);

			expect(
				evaluateDynamicMultiAssetRegimeExit({
					engineId: "model-portfolio-core",
					symbol: "KOTAKBANK",
					regime: "TRENDING_BEARISH",
					entryPrice: 1800,
					currentPrice: 1760,
					heldDays: 2.5,
				}).shouldExit,
			).toBe(true);
		});

		it("tightens India fallback gates in CRISIS_SHOCK and TRENDING_BEARISH regimes", () => {
			const cands = [{ sym: "TCS", price: 3900, dayChangePct: 0.6, isin: "INE467B01029" }];
			expect(
				selectStrategyDifferentiatedFallback({
					engineId: "potd-tactical-alpha",
					engineName: "POTD Tactical Alpha",
					candidates: cands,
					regime: "CRISIS_SHOCK",
				}),
			).toBeNull();
			expect(
				selectStrategyDifferentiatedFallback({
					engineId: "bharat-alpha-baskets",
					engineName: "Bharat Alpha Baskets",
					candidates: cands,
					regime: "TRENDING_BEARISH",
				}),
			).toBeNull();
			expect(
				selectStrategyDifferentiatedFallback({
					engineId: "bharat-alpha-baskets",
					engineName: "Bharat Alpha Baskets",
					candidates: [{ sym: "TCS", price: 3900, dayChangePct: 1.1, isin: "INE467B01029" }],
					regime: "TRENDING_BEARISH",
				})?.symbol,
			).toBe("TCS");
		});
	});

	describe("P1-1: POTD quote dislocation quarantine, same-day SL buffer & tearsheet sanitization", () => {
		it("quarantines +2502% 0-day ETF quotes and USD/INR FX unit mismatches", () => {
			const etfGlitch = detectImplausiblePickPriceDislocation({
				category: "etfs",
				recoPrice: 100,
				livePrice: 2602.41,
				daysHeld: 0,
			});
			expect(etfGlitch.quarantined).toBe(true);

			const fxMismatch = detectImplausiblePickPriceDislocation({
				category: "global_stocks",
				recoPrice: 150,
				livePrice: 12750,
				daysHeld: 5,
			});
			expect(fxMismatch.quarantined).toBe(true);
			expect(fxMismatch.reason).toBe("suspected_fx_unit_mismatch");

			const normalStock = detectImplausiblePickPriceDislocation({
				category: "listed_stocks",
				recoPrice: 1000,
				livePrice: 1035,
				daysHeld: 0,
			});
			expect(normalStock.quarantined).toBe(false);
		});

		it("defers same-day positional SL noise before 15:15 IST unless breach >= 2.5%", () => {
			expect(
				shouldDeferSameDayPositionalStopLoss({
					category: "listed_stocks",
					timeHorizon: "positional",
					daysHeld: 0,
					nowIstMinutes: 10 * 60 + 30,
					livePrice: 965,
					stoplossPrice: 970,
				}).defer,
			).toBe(true);

			expect(
				shouldDeferSameDayPositionalStopLoss({
					category: "listed_stocks",
					timeHorizon: "positional",
					daysHeld: 0,
					nowIstMinutes: 10 * 60 + 30,
					livePrice: 940,
					stoplossPrice: 970,
				}).defer,
			).toBe(false);

			expect(
				shouldDeferSameDayPositionalStopLoss({
					category: "listed_stocks",
					timeHorizon: "positional",
					daysHeld: 0,
					nowIstMinutes: 15 * 60 + 20,
					livePrice: 965,
					stoplossPrice: 970,
				}).defer,
			).toBe(false);
		});

		it("strips short-window ETF and global_stocks outliers inside sanitizeClosedPickReturnPct", () => {
			expect(sanitizeClosedPickReturnPct("etfs", 2502.41, 0).valid).toBe(false);
			expect(sanitizeClosedPickReturnPct("global_stocks", -33.57, 0).valid).toBe(false);
			expect(sanitizeClosedPickReturnPct("global_stocks", 42.24, 0).valid).toBe(false);
			expect(sanitizeClosedPickReturnPct("listed_stocks", 4.1, 2).valid).toBe(true);
		});
	});

	describe("P1-2: Model Portfolio Algo telemetry extraction", () => {
		it("extracts drift from factorsConsidered.driftScore and totalStatutoryChargesInr when columns are null", () => {
			const sample = extractTransactionCalibrationSample({
				action: "BUY",
				amount: "100000.00",
				driftBeforePct: null,
				executionStatus: "executed",
				factorsConsidered: {
					driftScore: 8.5,
					slippageTolerancePct: 0.3,
					indianTransactionCost: {
						totalStatutoryChargesInr: 138.4,
					},
				},
			});
			expect(sample.isFailed).toBe(false);
			expect(sample.driftPct).toBeCloseTo(8.5, 4);
			expect(sample.slippagePct).toBeCloseTo(0.3, 4);
			expect(sample.transactionCostPct).toBeCloseTo(0.1384, 4);
		});

		it("falls back to deterministic statutory cost computation when indianTransactionCost is missing", () => {
			const sample = extractTransactionCalibrationSample({
				action: "SELL",
				amount: "50000.00",
				driftBeforePct: "0.00",
				executionStatus: "executed",
				factorsConsidered: { driftScore: 6.2 },
			});
			expect(sample.driftPct).toBeCloseTo(6.2, 4);
			expect(sample.transactionCostPct).not.toBeNull();
			expect(sample.transactionCostPct!).toBeGreaterThan(0);
		});
	});
});
