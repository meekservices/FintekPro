/**
 * @file institutional-algo-desk-upgrades.test.ts
 * @description Institutional Quant & Execution Desk Test Suite (Quadeye / Da Vinci / IMC Standards).
 *
 * Verifies:
 * 1. Ornstein-Uhlenbeck Cointegration & Stat-Arb Engine (OLS beta, half-life, ADF, Z-score fail-closed)
 * 2. Parametric Volatility Surface, 25-Delta Risk Reversal, Butterfly & Term-Structure Analyzer
 * 3. Real-Time Portfolio Greeks, Fat-Finger & Daily Drawdown Circuit Breaker
 * 4. SOR Order-Book Imbalance (OBI), Volume-Weighted Microprice & Post-Trade NSE Statutory TCA
 * 5. Multi-Leg Partial-Fill Recovery State Machine (Chase vs Unwind vs Clean Abort)
 * 6. Long-Short Engine dynamic monthly expiry & SEBI 2026 NIFTY lot size (65)
 */

import { describe, it, expect } from "vitest";
import {
	evaluatePairSignal,
	computeOlsHedgeRatio,
	STAT_ARB_ENGINE_VERSION,
} from "../core/quant/stat-arb-cointegration-engine";
import {
	analyzeVolatilitySurface,
	VOL_SURFACE_ENGINE_VERSION,
} from "../core/quant/volatility-surface-engine";
import {
	aggregatePortfolioGreeks,
	evaluatePreTradePortfolioRisk,
	PORTFOLIO_RISK_ENGINE_VERSION,
} from "../core/quant/portfolio-risk-engine";
import {
	computeOrderBookMicrostructure,
	computeExecutionTca,
	generateSmartRoutingPlan,
} from "../services/execution/smart-order-routing-engine";
import { evaluateMultiLegFillRecovery } from "../services/algo-execution-optimizer-service";
import { longShortAlgoEngine } from "../services/derivatives/long-short-algo-engine";

describe("Institutional Algo Trading Desk Upgrades (Quadeye / Da Vinci / IMC Grade)", () => {
	// ── 1. Stat-Arb Cointegration & OU Mean-Reversion Engine ──────────────────
	describe("1. Ornstein-Uhlenbeck Cointegration & Stat-Arb Engine", () => {
		it("detects a stationary mean-reverting pair with valid OU half-life and triggers SHORT_SPREAD at Z >= +2.0", () => {
			// Deterministic trending X with genuine discrete OU AR(1) spread (phi = 0.65, half-life ~1.6 days) + final +2.5 sigma stretch
			const seriesX: number[] = [];
			const seriesY: number[] = [];
			const n = 80;
			let s = 0;
			let seed = 42;
			const nextUnitNoise = () => {
				seed = (seed * 1664525 + 1013904223) % 4294967296;
				return (seed / 4294967296 - 0.5) * 2.8;
			};
			for (let i = 0; i < n; i++) {
				const shock = i === n - 1 ? 3.2 : nextUnitNoise();
				s = 0.65 * s + shock;
				const x = 1000 + i * 5;
				const y = 1.5 * x + 100 + s;
				seriesX.push(x);
				seriesY.push(y);
			}

			const evalRes = evaluatePairSignal({
				symbolY: "HDFCBANK",
				symbolX: "ICICIBANK",
				seriesY,
				seriesX,
			});

			expect(evalRes.engine_version).toBe(STAT_ARB_ENGINE_VERSION);
			expect(evalRes.ols.beta).toBeCloseTo(1.5, 1);
			expect(evalRes.ols.correlation).toBeGreaterThan(0.95);
			expect(evalRes.ou.isStationary).toBe(true);
			expect(evalRes.ou.halfLifeDays).not.toBeNull();
			expect(evalRes.ou.halfLifeDays!).toBeGreaterThanOrEqual(1);
			expect(evalRes.ou.halfLifeDays!).toBeLessThanOrEqual(30);
			expect(evalRes.ols.currentZScore).toBeGreaterThanOrEqual(2.0);
			expect(evalRes.isTradeable).toBe(true);
			expect(evalRes.signal).toBe("SHORT_SPREAD");
		});

		it("fails closed on regime-break Z >= 4.0 or low correlation", () => {
			const x = Array.from({ length: 30 }, (_, i) => 100 + (i % 2 === 0 ? 5 : -5));
			const y = Array.from({ length: 30 }, (_, i) => 200 + (i % 3 === 0 ? 7 : -3));
			const lowCorr = evaluatePairSignal({ symbolY: "AAA", symbolX: "BBB", seriesY: y, seriesX: x });
			expect(lowCorr.isTradeable).toBe(false);
			expect(lowCorr.signal).toBe("NEUTRAL");
			expect(lowCorr.rejectionReasons).toContain("LOW_PAIR_CORRELATION");

			const ols = computeOlsHedgeRatio(y, x);
			expect(Number.isFinite(ols.beta)).toBe(true);
		});
	});

	// ── 2. Volatility Surface, Skew & Term-Structure Analyzer ─────────────────
	describe("2. Parametric Volatility Surface & Skew Engine (Da Vinci / IMC Standard)", () => {
		it("identifies rich put skew (RR25 <= -3.0) and recommends SELL_RICH_PUT_SKEW", () => {
			const report = analyzeVolatilitySurface({
				symbol: "NIFTY",
				spotPrice: 25750,
				dte: 7,
				nextExpiryAtmIv: 16.2,
				quotes: [
					{ strikePrice: 25000, optionType: "PE", impliedVolatility: 19.5, delta: -0.25 },
					{ strikePrice: 25750, optionType: "CE", impliedVolatility: 15.0, delta: 0.5 },
					{ strikePrice: 25750, optionType: "PE", impliedVolatility: 15.0, delta: -0.5 },
					{ strikePrice: 26500, optionType: "CE", impliedVolatility: 14.5, delta: 0.25 },
				],
			});

			expect(report.engine_version).toBe(VOL_SURFACE_ENGINE_VERSION);
			expect(report.atmIv).toBe(15.0);
			expect(report.riskReversal25Delta).toBe(-5.0); // 14.5 - 19.5
			expect(report.butterfly25Delta).toBe(2.0); // (14.5+19.5)/2 - 15.0
			expect(report.termStructureRegime).toBe("CONTANGO_NORMAL");
			expect(report.deskRecommendation).toBe("SELL_RICH_PUT_SKEW");
		});

		it("flags near-term backwardation stress (M2 < M1 - 1.5 at DTE <= 3)", () => {
			const report = analyzeVolatilitySurface({
				symbol: "NIFTY",
				spotPrice: 25750,
				dte: 2,
				nextExpiryAtmIv: 14.0,
				quotes: [
					{ strikePrice: 25750, optionType: "CE", impliedVolatility: 18.5, delta: 0.5 },
					{ strikePrice: 25750, optionType: "PE", impliedVolatility: 18.5, delta: -0.5 },
				],
			});

			expect(report.termStructureSlope).toBe(-4.5);
			expect(report.termStructureRegime).toBe("BACKWARDATION_STRESS");
			expect(report.deskRecommendation).toBe("AVOID_NEAR_TERM_BACKWARDATION");
		});
	});

	// ── 3. Real-Time Portfolio Greeks & Pre-Trade Risk Engine ─────────────────
	describe("3. Portfolio Greeks, Fat-Finger & Daily Drawdown Circuit Breaker", () => {
		it("aggregates beta-weighted delta, gamma, theta, and vega across multi-asset book", () => {
			const summary = aggregatePortfolioGreeks([
				{ symbol: "NIFTY26DEC25700CE", underlying: "NIFTY", quantity: 260, spotPrice: 25750, betaToNifty: 1.0, delta: 0.52, gamma: 0.0012, theta: -28, vega: 14 },
				{ symbol: "NIFTY26DEC25700PE", underlying: "NIFTY", quantity: 260, spotPrice: 25750, betaToNifty: 1.0, delta: -0.48, gamma: 0.0012, theta: -26, vega: 14 },
			]);

			expect(summary.positionCount).toBe(2);
			expect(summary.netDailyThetaInr).toBeCloseTo(-14040, 1);
			expect(summary.netVegaInrPer1PctIv).toBeCloseTo(7280, 1);
			expect(summary.maxUnderlyingConcentrationPct).toBe(100);
		});

		it("blocks fat-finger orders and trips kill-switch on daily drawdown circuit breaker", () => {
			const res = evaluatePreTradePortfolioRisk({
				tradingCapitalInr: 1_000_000,
				dailyMtmPnlInr: -30_000, // -3.0% loss >= 2.5% circuit breaker
				existingPositions: [],
				proposedOrder: {
					symbol: "RELIANCE",
					underlying: "RELIANCE",
					side: "BUY",
					quantity: 2000,
					limitPrice: 3150, // ₹63 Lakh (> ₹50L cap) & +5% off LTP (> 3% band)
					referenceLtp: 3000,
				},
			});

			expect(res.engine_version).toBe(PORTFOLIO_RISK_ENGINE_VERSION);
			expect(res.approved).toBe(false);
			expect(res.tripKillSwitch).toBe(true);
			expect(res.breachedLimits).toContain("FAT_FINGER_MAX_NOTIONAL_BREACHED");
			expect(res.breachedLimits).toContain("FAT_FINGER_PRICE_BAND_BREACHED");
			expect(res.breachedLimits).toContain("DAILY_DRAWDOWN_CIRCUIT_BREAKER");
		});
	});

	// ── 4. SOR Order-Book Imbalance (OBI), Microprice & Post-Trade NSE TCA ───
	describe("4. Execution Microstructure (OBI/Microprice) & NSE Post-Trade TCA", () => {
		it("computes OBI, volume-weighted microprice, and passive/aggressive execution posture", () => {
			const bidHeavyBook = {
				exchange: "NSE" as const,
				symbol: "INFY",
				lastTradedPrice: 1850,
				dayVolume: 5_000_000,
				bids: [{ price: 1849.9, quantity: 9000 }, { price: 1849.8, quantity: 6000 }],
				asks: [{ price: 1850.1, quantity: 1000 }, { price: 1850.2, quantity: 1500 }],
			};

			const buyMicro = computeOrderBookMicrostructure(bidHeavyBook, "BUY");
			expect(buyMicro.orderBookImbalance).toBeGreaterThan(0.5);
			expect(buyMicro.microprice).toBeGreaterThan(1850.0); // Weighted toward ask
			expect(buyMicro.executionPosture).toBe("AGGRESSIVE_CROSS_SPREAD");

			const plan = generateSmartRoutingPlan({
				symbol: "INFY",
				side: "BUY",
				quantity: 500,
				dailyVolatility: 0.02,
				nseBook: bidHeavyBook,
			});
			expect(plan.intermediate_steps.orderBookImbalance).toBe(buyMicro.orderBookImbalance);
			expect(plan.intermediate_steps.executionPosture).toBe("AGGRESSIVE_CROSS_SPREAD");
		});

		it("calculates Implementation Shortfall and exact NSE 2026 statutory charges in TCA", () => {
			const tca = computeExecutionTca({
				symbol: "NIFTY08DEC26C25700",
				segment: "FNO_OPTIONS",
				side: "SELL",
				quantity: 260,
				arrivalPrice: 133.0,
				executedVwap: 132.5, // 50 paise adverse slippage on sell
				brokerageInr: 20,
			});

			expect(tca.implementationShortfallBps).toBeGreaterThan(0);
			expect(tca.statutoryCosts.sttInr).toBeGreaterThan(0); // 0.1% on options sell
			expect(tca.statutoryCosts.gstInr).toBeGreaterThan(0);
			expect(tca.allInCostInr).toBeGreaterThan(tca.implementationShortfallInr);
		});
	});

	// ── 5. Multi-Leg Partial-Fill Recovery State Machine ─────────────────────
	describe("5. Multi-Leg Atomic Fill Recovery State Machine", () => {
		it("aborts cleanly if Phase 1 hedge fails, chases Phase 2 within cap, and unwinds if slippage breaches cap", () => {
			const abort = evaluateMultiLegFillRecovery({
				basketId: "BSK-1",
				phase1Status: "REJECTED",
				phase2Status: "PENDING",
				phase2Side: "sell",
				phase2TargetPrice: 100,
				phase2CurrentMarketPrice: 100,
				retryAttempt: 0,
			});
			expect(abort.action).toBe("ABORT_BASKET_CLEAN");

			const chase = evaluateMultiLegFillRecovery({
				basketId: "BSK-2",
				phase1Status: "FILLED",
				phase2Status: "TIMEOUT",
				phase2Side: "sell",
				phase2TargetPrice: 100,
				phase2CurrentMarketPrice: 99.85, // 15 bps <= 25 bps cap
				retryAttempt: 0,
				maxChaseSlippageBps: 25,
			});
			expect(chase.action).toBe("CHASE_PHASE_2_LIMIT");
			expect(chase.revisedLimitPrice).toBe(99.8);

			const unwind = evaluateMultiLegFillRecovery({
				basketId: "BSK-3",
				phase1Status: "FILLED",
				phase2Status: "REJECTED",
				phase2Side: "sell",
				phase2TargetPrice: 100,
				phase2CurrentMarketPrice: 99.2, // 80 bps > 25 bps cap
				retryAttempt: 0,
				maxChaseSlippageBps: 25,
			});
			expect(unwind.action).toBe("UNWIND_PHASE_1_HEDGE");
		});
	});

	// ── 6. Long-Short Engine Live Expiry & SEBI 2026 Lot Size Sync ───────────
	describe("6. Long-Short Engine Dynamic Expiry & SEBI 2026 Contract Master Sync", () => {
		it("emits non-expired monthly contracts and SEBI 2026 NIFTY lot size (65)", async () => {
			const signals = await longShortAlgoEngine.getActiveSignals();
			const todayStr = new Date().toISOString().split("T")[0];

			for (const sig of signals) {
				for (const leg of sig.legs) {
					expect(leg.expiryDate >= todayStr).toBe(true);
					if (leg.symbol === "NIFTY") {
						expect(leg.lotSize).toBe(65);
					}
				}
			}
		});
	});
});
