import { describe, it, expect } from "vitest";
import {
	buildSequencedOptionSpreadBasket,
	classifyIntradayMarketRegime,
	computeAdaptiveLimitPrice,
	computeProtectiveGttStopParams,
	computeRollingSlippageBps,
	computeSignedPositionValuation,
	computeStatutoryCharges,
	computeVolatilityScaledStops,
	estimateOptionContractMarkPrice,
	evaluateBrokerMarginBuffer,
	evaluateDeskConcentrationCap,
	evaluateDynamicMultiAssetRegimeExit,
	evaluateEquityFrictionExpectancyGate,
	evaluateEquityTimeStop,
	evaluateGraduationGates,
	evaluateIndiaDomesticMacroOverlay,
	evaluateIronCondorUntestedWingRoll,
	evaluateKillSwitchGuard,
	evaluateLivePilotGuard,
	evaluateMacroEventRiskMultiplier,
	evaluateOptionLiquidityGate,
	evaluateOptionSpreadExit,
	evaluatePropDeskDrift,
	evaluatePropMarketSessionUtc,
	evaluateSodAccountRoll,
	evaluateSpreadExpectancyGate,
	evaluateStpmAntiWash,
	getInstitutionalRegimeSizingMultiplier,
	getIstTradingDateKey,
	planOrphanLegRollbackOrders,
	PROP_PAPER_ENGINE_VERSION,
	selectDynamicIndiaMultiAssetCandidate,
	selectStrategyDifferentiatedFallback,
	sequenceSpreadUnwindLegs,
} from "../services/prop-algo-paper-engine";
import {
	computePropClosedLoopLearning,
	PROP_OUTCOME_LEARNER_VERSION,
} from "../services/prop-trade-outcome-learner";
import { computeInstitutionalTearsheet } from "../services/pick-outcome-analyzer";
import { sortUpstoxCandlesChronologically } from "../services/upstox-market-data-service";
import { isIndianSymbol } from "../services/algo-signal-engine";
import { getCanonicalFnoContractSpec } from "../services/algo-execution-optimizer-service";
import {
	sanitizeUpstoxOrderTag,
	UpstoxAdapter,
} from "../services/mpal/adapters/upstoxAdapter";
import {
	diffBrokerVsPropPositions,
	evaluatePreMarketLiveAlgoReadiness,
} from "../services/upstox-reconciliation-service";
import type { PropPaperAccount } from "@shared/schema/prop-algo-paper";

function makeAccount(overrides: Partial<PropPaperAccount> = {}): PropPaperAccount {
	const now = new Date();
	return {
		id: "acc-1",
		engineId: "potd-tactical-alpha",
		engineName: "POTD Tactical Alpha",
		strategyTrack: "Daily Tactical Momentum",
		marketFeed: "Upstox Live NSE/BSE",
		executionMode: "PAPER_TRADING",
		status: "active",
		initialCapital: "300000.00",
		cashBalance: "320000.00",
		marketValue: "0.00",
		totalEquity: "320000.00",
		realizedPnl: "20000.00",
		unrealizedPnl: "0.00",
		totalChargesPaid: "1200.00",
		peakEquity: "325000.00",
		maxDrawdownPct: "4.5000",
		dailyStartEquity: "318000.00",
		dailyMtmPct: "0.6289",
		tradingSessions: 32,
		closedTradesCount: 55,
		winningTradesCount: 33,
		grossProfit: "45000.00",
		grossLoss: "25000.00",
		rmsViolationsCount: 0,
		stpmBlocksCount: 0,
		avgSlippageBps: "20.00",
		graduationStatus: "incubating",
		graduationChecklist: [],
		liveUnlockedBy: null,
		liveUnlockedAt: null,
		engineVersion: PROP_PAPER_ENGINE_VERSION,
		calculationTimestamp: now,
		source: "system",
		createdAt: now,
		updatedAt: now,
		...overrides,
	};
}

describe("Prop Algo Paper Engine — Pass 1 Hardening Controls", () => {
	it("computes IST (UTC+05:30) calendar trading date keys accurately across UTC midnight", () => {
		// 2026-12-08 04:00 UTC = 2026-12-08 09:30 IST (NSE open)
		expect(getIstTradingDateKey(new Date("2026-12-08T04:00:00.000Z"))).toBe("2026-12-08");
		// 2026-12-08 19:00 UTC = 2026-12-09 00:30 IST (next IST calendar day)
		expect(getIstTradingDateKey(new Date("2026-12-08T19:00:00.000Z"))).toBe("2026-12-09");
	});

	it("enforces cross-engine STPM anti-wash trade protection", () => {
		const activePositions = [
			{ engineId: "long-short-derivatives", symbol: "RELIANCE", side: "SHORT" },
			{ engineId: "bharat-alpha-baskets", symbol: "HDFCBANK", side: "LONG" },
		];

		// BUY RELIANCE while sibling holds SHORT -> BLOCK
		const buyConflict = evaluateStpmAntiWash({
			engineId: "potd-tactical-alpha",
			symbol: "RELIANCE",
			action: "BUY",
			activePositions,
		});
		expect(buyConflict.passed).toBe(false);
		expect(buyConflict.conflictEngineId).toBe("long-short-derivatives");

		// SELL HDFCBANK while sibling holds LONG -> BLOCK
		const sellConflict = evaluateStpmAntiWash({
			engineId: "potd-tactical-alpha",
			symbol: "HDFCBANK",
			action: "SELL",
			activePositions,
		});
		expect(sellConflict.passed).toBe(false);
		expect(sellConflict.conflictEngineId).toBe("bharat-alpha-baskets");

		// Same engine closing its own LONG position -> ALLOW
		const selfExit = evaluateStpmAntiWash({
			engineId: "bharat-alpha-baskets",
			symbol: "HDFCBANK",
			action: "SELL",
			activePositions,
		});
		expect(selfExit.passed).toBe(true);
	});

	it("halts evaluation cycle when Global Emergency Kill-Switch is active", () => {
		const blocked = evaluateKillSwitchGuard({
			active: true,
			reason: "MWCB 10% Nifty circuit halt",
		});
		expect(blocked.allowed).toBe(false);
		expect(blocked.reason).toContain("MWCB");

		const allowed = evaluateKillSwitchGuard({ active: false });
		expect(allowed.allowed).toBe(true);
	});

	it("computes deterministic NSE_EQ, NSE_FO, and US_EQ statutory charges", () => {
		const eqBuy = computeStatutoryCharges(100_000, "BUY", "NSE_EQ", 50);
		expect(eqBuy.stt).toBe(100);
		expect(eqBuy.brokerage).toBe(20);
		expect(eqBuy.stampDuty).toBe(15);
		expect(eqBuy.totalCharges).toBeGreaterThan(135);

		const foBuy = computeStatutoryCharges(100_000, "BUY", "NSE_FO", 100);
		expect(foBuy.stt).toBe(0); // F&O STT is sell-side only
		expect(foBuy.stampDuty).toBe(3);

		const usBuy = computeStatutoryCharges(100_000, "BUY", "US_EQ", 10);
		expect(usBuy.totalCharges).toBe(0); // SEC/FINRA fees apply on US sells only
	});

	it("enforces all 8 FINTEK-POL-PRO-ALGO-2026-01 graduation gates including STPM blocks", () => {
		const passing = evaluateGraduationGates(makeAccount());
		expect(passing.allPassed).toBe(true);
		expect(passing.passedCount).toBe(8);

		const failedStpm = evaluateGraduationGates(makeAccount({ stpmBlocksCount: 1 }));
		expect(failedStpm.allPassed).toBe(false);
		expect(failedStpm.checks.find((c) => c.id === "rms")?.passed).toBe(false);

		const failedSessions = evaluateGraduationGates(makeAccount({ tradingSessions: 12 }));
		expect(failedSessions.allPassed).toBe(false);
		expect(failedSessions.checks.find((c) => c.id === "sessions")?.passed).toBe(false);
	});
});

describe("Prop Algo Paper Engine — Pass 2 Stage 2 Real-Money Prop Bridge Guards", () => {
	it("computes NSE ₹0.05 tick-aligned adaptive LIMIT prices capped at 30 bps", () => {
		// BUY at ₹2500 with 20 bps -> ₹2505.00
		expect(computeAdaptiveLimitPrice(2500, "BUY", 20)).toBe(2505);
		// SELL at ₹2500 with 20 bps -> ₹2495.00
		expect(computeAdaptiveLimitPrice(2500, "SELL", 20)).toBe(2495);
		// Slippage > 30 bps is capped at 30 bps (₹1000 * 1.003 = ₹1003.00)
		expect(computeAdaptiveLimitPrice(1000, "BUY", 100)).toBe(1003);
		// Tick rounding to ₹0.05
		const tickAligned = computeAdaptiveLimitPrice(1234.56, "BUY", 20);
		expect(Math.round(tickAligned * 100) % 5).toBe(0);
	});

	it("hard-blocks UPSTOX_LIVE when PROP_LIVE_EXECUTION_ENABLED interlock is off", () => {
		const res = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "BUY",
			signalPrice: 1000,
			requestedQty: 10,
			currentLiveDeployedInr: 0,
			liveExecutionEnabled: false,
			staticIpWhitelisted: true,
			ordersInCurrentSecond: 1,
		});
		expect(res.allowed).toBe(false);
		expect(res.errorCode).toBe("LIVE_EXECUTION_INTERLOCK_LOCKED");
	});

	it("blocks live dispatch if static IP is not whitelisted or >10 OPS without Algo ID", () => {
		const noIp = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "BUY",
			signalPrice: 1000,
			requestedQty: 10,
			currentLiveDeployedInr: 0,
			liveExecutionEnabled: true,
			staticIpWhitelisted: false,
			ordersInCurrentSecond: 1,
		});
		expect(noIp.allowed).toBe(false);
		expect(noIp.errorCode).toBe("STATIC_IP_NOT_WHITELISTED");

		const opsExceeded = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "BUY",
			signalPrice: 1000,
			requestedQty: 10,
			currentLiveDeployedInr: 0,
			liveExecutionEnabled: true,
			staticIpWhitelisted: true,
			ordersInCurrentSecond: 11,
		});
		expect(opsExceeded.allowed).toBe(false);
		expect(opsExceeded.errorCode).toBe("ALGO_OPS_LIMIT_EXCEEDED");
	});

	it("auto-clamps BUY quantity to real-money pilot capital caps and allows SELL exits", () => {
		// Requested 100 shares @ ₹1000 (₹1L) -> clamped to ₹50,000 order cap (~49 shares @ ₹1002 limit)
		const clamped = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "BUY",
			signalPrice: 1000,
			requestedQty: 100,
			currentLiveDeployedInr: 0,
			liveExecutionEnabled: true,
			staticIpWhitelisted: true,
			ordersInCurrentSecond: 1,
			maxOrderInr: 50_000,
			maxEngineLiveInr: 100_000,
		});
		expect(clamped.allowed).toBe(true);
		expect(clamped.adjustedQty).toBe(49);
		expect(clamped.algoTag).toBe("FP_WHITEBOX_RETAIL");

		// Engine already at ₹1,00,000 deployed -> BUY blocked, SELL exit still allowed
		const buyBlocked = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "BUY",
			signalPrice: 1000,
			requestedQty: 10,
			currentLiveDeployedInr: 100_000,
			liveExecutionEnabled: true,
			staticIpWhitelisted: true,
			ordersInCurrentSecond: 1,
			maxOrderInr: 50_000,
			maxEngineLiveInr: 100_000,
		});
		expect(buyBlocked.allowed).toBe(false);
		expect(buyBlocked.errorCode).toBe("PILOT_CAPITAL_CAP_EXCEEDED");

		const sellAllowed = evaluateLivePilotGuard({
			executionMode: "UPSTOX_LIVE",
			action: "SELL",
			signalPrice: 1000,
			requestedQty: 49,
			currentLiveDeployedInr: 100_000,
			liveExecutionEnabled: true,
			staticIpWhitelisted: true,
			ordersInCurrentSecond: 1,
			maxOrderInr: 50_000,
			maxEngineLiveInr: 100_000,
		});
		expect(sellAllowed.allowed).toBe(true);
		expect(sellAllowed.adjustedQty).toBe(49);
	});
});

describe("Prop Algo Paper Engine — Multi-Leg Hedged NSE F&O Options Spread", () => {
	it("builds a Bull Call Spread with BUY hedge leg in Phase 1 before SELL short leg in Phase 2", () => {
		const plan = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24520,
			dayChangePct: 0.85,
			availableCapitalInr: 250_000,
			expiryTag: "26DEC",
			lots: 2,
		});

		expect(plan.strategyName).toBe("Bull Call Spread");
		expect(plan.isFullyHedged).toBe(true);
		expect(plan.estimatedSpanSavingsPct).toBe(65);
		expect(plan.sequencedLegs).toHaveLength(2);
		expect(plan.sequencedLegs[0].side).toBe("buy");
		expect(plan.sequencedLegs[0].executionPhase).toBe(1);
		expect(plan.sequencedLegs[0].contractSymbol).toBe("NIFTY26DEC24500CE");
		expect(plan.sequencedLegs[1].side).toBe("sell");
		expect(plan.sequencedLegs[1].executionPhase).toBe(2);
		expect(plan.sequencedLegs[1].contractSymbol).toBe("NIFTY26DEC24600CE");
		expect(plan.sequencedLegs[0].qty).toBe(150); // 2 lots * 75
	});

	it("builds a Bear Put Spread on negative momentum and auto-slices oversized NIFTY lots above 1800 freeze limit", () => {
		const plan = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24520,
			dayChangePct: -0.95,
			availableCapitalInr: 5_000_000,
			expiryTag: "26DEC",
			lots: 30, // 30 * 75 = 2250 > 1800 NSE freeze limit
		});

		expect(plan.strategyName).toBe("Bear Put Spread");
		expect(plan.sequencedLegs[0].optionType).toBe("PE");
		expect(plan.sequencedLegs[0].side).toBe("buy");
		expect(plan.sequencedLegs[0].slices.length).toBe(2);
		expect(plan.sequencedLegs[0].slices.every((s) => s.qty <= 1800 && s.slice)).toBe(true);
		expect(plan.sequencedLegs[0].slices.reduce((sum, s) => sum + s.qty, 0)).toBe(2250);
	});
});

describe("Prop Algo Paper Engine — Continuous Execution Learning & Drift Telemetry", () => {
	it("detects critical slippage, win-rate, drawdown, and RMS drift on promoted UPSTOX_LIVE accounts while passing clean PAPER_TRADING accounts", () => {
		const cleanPaper = makeAccount({
			engineId: "potd-tactical-alpha",
			executionMode: "PAPER_TRADING",
			avgSlippageBps: "18.50",
			maxDrawdownPct: "-3.20",
			closedTradesCount: 20,
			winningTradesCount: 12,
			rmsViolationsCount: 0,
			stpmBlocksCount: 0,
		});

		const driftingLive = makeAccount({
			engineId: "bharat-alpha-baskets",
			executionMode: "UPSTOX_LIVE",
			avgSlippageBps: "38.40",
			maxDrawdownPct: "-11.50",
			closedTradesCount: 25,
			winningTradesCount: 9,
			rmsViolationsCount: 0,
			stpmBlocksCount: 1,
		});

		const telemetry = evaluatePropDeskDrift([cleanPaper, driftingLive]);
		expect(telemetry.evaluatedEngines).toBe(2);
		expect(telemetry.paperEngines).toBe(1);
		expect(telemetry.liveEngines).toBe(1);
		expect(telemetry.driftFindings).toHaveLength(4);
		expect(telemetry.driftFindings.every((f) => f.engineId === "bharat-alpha-baskets")).toBe(true);
		expect(telemetry.driftFindings.every((f) => f.severity === "critical")).toBe(true);
	});
});

describe("Prop Algo Paper Engine — Institutional Multi-Strategy Volatility Targeting", () => {
	it("classifies TRENDING_CALM, CHOPPY_ROTATION, HIGH_VOL_STRESS, and CRISIS_SHOCK regimes deterministically", () => {
		const trending = classifyIntradayMarketRegime([
			{ dayChangePct: 0.9 },
			{ dayChangePct: 1.1 },
			{ dayChangePct: 0.7 },
			{ dayChangePct: -0.2 },
		]);
		expect(trending.regime).toBe("TRENDING_CALM");

		const choppy = classifyIntradayMarketRegime([
			{ dayChangePct: 0.8 },
			{ dayChangePct: -0.9 },
			{ dayChangePct: 0.7 },
			{ dayChangePct: -0.6 },
		]);
		expect(choppy.regime).toBe("CHOPPY_ROTATION");

		const highVol = classifyIntradayMarketRegime([
			{ dayChangePct: 2.4 },
			{ dayChangePct: -2.1 },
			{ dayChangePct: 1.9 },
		]);
		expect(highVol.regime).toBe("HIGH_VOL_STRESS");

		const crisis = classifyIntradayMarketRegime([
			{ dayChangePct: -4.2 },
			{ dayChangePct: -3.5 },
			{ dayChangePct: 3.1 },
		]);
		expect(crisis.regime).toBe("CRISIS_SHOCK");
	});

	it("throttles momentum in CHOPPY_ROTATION/HIGH_VOL_STRESS and halts directional entries in CRISIS_SHOCK", () => {
		expect(getInstitutionalRegimeSizingMultiplier("potd-tactical-alpha", "TRENDING_CALM")).toBe(1.0);
		expect(getInstitutionalRegimeSizingMultiplier("potd-tactical-alpha", "CHOPPY_ROTATION")).toBe(0.6);
		expect(getInstitutionalRegimeSizingMultiplier("alpaca-us-bluechip-reversion", "CHOPPY_ROTATION")).toBe(1.15);
		expect(getInstitutionalRegimeSizingMultiplier("potd-tactical-alpha", "HIGH_VOL_STRESS")).toBe(0.45);
		expect(getInstitutionalRegimeSizingMultiplier("potd-tactical-alpha", "CRISIS_SHOCK")).toBe(0.0);
		expect(getInstitutionalRegimeSizingMultiplier("long-short-derivatives", "CRISIS_SHOCK")).toBe(0.35);
	});

	it("allows protective SELL exit when sibling holds settled LONG, but blocks true same-cycle opposing wash order", () => {
		const activePositions = [
			{ engineId: "potd-tactical-alpha", symbol: "TCS", side: "LONG" },
			{ engineId: "model-portfolio-core", symbol: "TCS", side: "LONG" },
		];

		// Protective exit of own LONG TCS when sibling also holds settled LONG TCS -> ALLOW
		const protectiveExit = evaluateStpmAntiWash({
			engineId: "model-portfolio-core",
			symbol: "TCS",
			action: "SELL",
			activePositions,
			isProtectiveExit: true,
			sameCycleOrders: [],
		});
		expect(protectiveExit.passed).toBe(true);

		// Same-cycle opposing BUY TCS in sibling engine -> BLOCK (true wash conflict)
		const sameCycleWash = evaluateStpmAntiWash({
			engineId: "model-portfolio-core",
			symbol: "TCS",
			action: "SELL",
			activePositions,
			isProtectiveExit: true,
			sameCycleOrders: [{ engineId: "potd-tactical-alpha", symbol: "TCS", action: "BUY" }],
		});
		expect(sameCycleWash.passed).toBe(false);
		expect(sameCycleWash.conflictEngineId).toBe("potd-tactical-alpha");
	});
});

describe("Prop Algo Paper Engine — Institutional VRP Derivative Playbook & Atomic Unwind (v1.8.0)", () => {
	it("builds a 4-leg defined-risk Iron Condor in CHOPPY_ROTATION with BUY wings in Phase 1 and positive net expectancy", () => {
		const condor = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: 0.25,
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "CHOPPY_ROTATION",
		});

		expect(condor.strategyName).toBe("Iron Condor");
		expect(condor.structureType).toBe("NET_CREDIT");
		expect(condor.popPct).toBe(76);
		expect(condor.sequencedLegs).toHaveLength(4);
		expect(condor.sequencedLegs.slice(0, 2).every((l) => l.side === "buy" && l.executionPhase === 1)).toBe(true);
		expect(condor.sequencedLegs.slice(2).every((l) => l.side === "sell" && l.executionPhase === 2)).toBe(true);
		expect(condor.expectedValueNetInr).toBeGreaterThan(0);
		expect(condor.expectancyPassed).toBe(true);
	});

	it("builds Bull Put / Bear Call Credit Spreads in moderate TRENDING_CALM and rejects negative-EV micro spreads", () => {
		const bullPut = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: 0.85,
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "TRENDING_CALM",
		});
		expect(bullPut.strategyName).toBe("Bull Put Credit Spread");
		expect(bullPut.structureType).toBe("NET_CREDIT");
		expect(bullPut.popPct).toBe(72);
		expect(bullPut.expectancyPassed).toBe(true);

		// Micro/negative-EV spread fails friction gate
		const badSpread = evaluateSpreadExpectancyGate({
			legs: [
				{ side: "buy", qty: 75, estimatedPremium: 10 },
				{ side: "sell", qty: 75, estimatedPremium: 11 },
			],
			popPct: 45,
			maxProfitInr: 75,
			maxLossInr: 3675,
		});
		expect(badSpread.passed).toBe(false);
		expect(badSpread.expectedValueNetInr).toBeLessThan(0);
	});

	it("harvests credit at 55% max profit, enforces Thursday 14:45 IST STT guard, and unwinds SHORT legs before LONG hedges", () => {
		const openLegs = [
			{ symbol: "NIFTY261224200PE", side: "LONG", quantity: 75, avgEntryPrice: 40, markPrice: 18 },
			{ symbol: "NIFTY261224400PE", side: "SHORT", quantity: 75, avgEntryPrice: 140, markPrice: 55 },
		];
		// Net credit = (140 - 40)*75 = ₹7,500; Unrealized P&L = (140-55)*75 + (18-40)*75 = 6375 - 1650 = +₹4,725 (63% > 55%)
		const harvest = evaluateOptionSpreadExit({
			legs: openLegs,
			now: new Date("2026-12-16T06:00:00.000Z"), // Wednesday 11:30 IST
		});
		expect(harvest.shouldExit).toBe(true);
		expect(harvest.trigger).toBe("PROFIT_HARVEST_55PCT");

		// Thursday 14:50 IST (09:20 UTC) -> Expiry STT guard triggers even if P&L is flat
		const expiryGuard = evaluateOptionSpreadExit({
			legs: openLegs.map((l) => ({ ...l, markPrice: l.avgEntryPrice })),
			now: new Date("2026-12-17T09:20:00.000Z"), // Thursday 14:50 IST
		});
		expect(expiryGuard.shouldExit).toBe(true);
		expect(expiryGuard.trigger).toBe("EXPIRY_DAY_1445_STT_GUARD");

		// Unwind must BUY-to-close SHORT leg (Phase 1) before SELL-to-close LONG hedge (Phase 2)
		const unwind = sequenceSpreadUnwindLegs(openLegs);
		expect(unwind[0].closeAction).toBe("BUY");
		expect(unwind[0].unwindPhase).toBe(1);
		expect(unwind[0].leg.side).toBe("SHORT");
		expect(unwind[1].closeAction).toBe("SELL");
		expect(unwind[1].unwindPhase).toBe(2);
		expect(unwind[1].leg.side).toBe("LONG");
	});

	it("enforces 1.5% option bid-ask liquidity gate and rolls untested Iron Condor wing on delta drift (v1.9.0)", () => {
		const tightOpt = evaluateOptionLiquidityGate({
			contractSymbol: "NIFTY261224500CE",
			bid: 149.2,
			ask: 150.8,
		});
		expect(tightOpt.passed).toBe(true);

		const illiquidOpt = evaluateOptionLiquidityGate({
			contractSymbol: "NIFTY261225500CE",
			bid: 18.0,
			ask: 21.0,
		});
		expect(illiquidOpt.passed).toBe(false);

		// Condor centered at 24500: Short PE 24300 / Long PE 24100, Short CE 24700 / Long CE 24900
		// Spot rallies to 24650 (+75% drift toward 24700 short Call), Put credit decayed from 100 -> 20 (80% >= 65%)
		const roll = evaluateIronCondorUntestedWingRoll({
			underlying: "NIFTY",
			spotPrice: 24650,
			openLegs: [
				{ symbol: "NIFTY261224700CE", side: "SHORT", quantity: 75, avgEntryPrice: 120, markPrice: 175 },
				{ symbol: "NIFTY261224900CE", side: "LONG", quantity: 75, avgEntryPrice: 35, markPrice: 60 },
				{ symbol: "NIFTY261224300PE", side: "SHORT", quantity: 75, avgEntryPrice: 130, markPrice: 28 },
				{ symbol: "NIFTY261224100PE", side: "LONG", quantity: 75, avgEntryPrice: 30, markPrice: 8 },
			],
		});
		expect(roll.shouldRoll).toBe(true);
		expect(roll.untestedOptionType).toBe("PE");
		expect(roll.legsToClose[0].closeAction).toBe("BUY");
		expect(roll.legsToClose[0].unwindPhase).toBe(1);
		expect(roll.legsToClose[1].closeAction).toBe("SELL");
		expect(roll.legsToClose[1].unwindPhase).toBe(2);
		expect(roll.newShortStrike).toBeGreaterThan(24300);
		expect(roll.lockedUntestedProfitInr).toBeGreaterThan(0);
	});

	it("enforces cross-pod 20% symbol / 35% sector caps, ATR-scaled stops, canonical F&O SSOT, and live option-chain quotes (v2.0.0)", () => {
		// 1) Canonical F&O SSOT resolves BANKNIFTY (30/100/900) distinct from NIFTY (75/50/1800)
		expect(getCanonicalFnoContractSpec("BANKNIFTY261252000CE")).toEqual({
			symbol: "BANKNIFTY",
			lotSize: 30,
			strikeStep: 100,
			freezeLimit: 900,
		});
		expect(getCanonicalFnoContractSpec("NIFTY261224500PE").lotSize).toBe(75);

		// 2) Cross-pod concentration guard blocks 3rd pod overloading TCS (>20% of ₹10L India desk)
		const blockedSym = evaluateDeskConcentrationCap({
			symbol: "TCS",
			proposedNotionalInr: 80_000,
			regionalDeskEquityInr: 1_000_000,
			openPositions: [
				{ symbol: "TCS", marketValue: 150_000 }, // 150k + 80k = 230k = 23% > 20%
			],
		});
		expect(blockedSym.allowed).toBe(false);

		// Sector cap blocks 4th Financials leg (>35% of ₹10L India desk)
		const blockedSector = evaluateDeskConcentrationCap({
			symbol: "AXISBANK",
			proposedNotionalInr: 100_000,
			regionalDeskEquityInr: 1_000_000,
			openPositions: [
				{ symbol: "HDFCBANK", marketValue: 160_000 },
				{ symbol: "ICICIBANK", marketValue: 140_000 }, // 300k + 100k = 400k = 40% > 35%
			],
		});
		expect(blockedSector.allowed).toBe(false);

		// 3) Volatility-scaled ATR stops give high-beta mover wider breathing room than low-vol defensive
		const lowVol = computeVolatilityScaledStops({ entryPrice: 1000, dayChangePct: 0.4 });
		const highVol = computeVolatilityScaledStops({ entryPrice: 1000, dayChangePct: 3.5 });
		expect(highVol.stopDistancePct).toBeGreaterThan(lowVol.stopDistancePct);
		expect(highVol.targetDistancePct).toBeGreaterThan(lowVol.targetDistancePct);

		// 4) Macro Event-Volatility Buffer halves single-stock sizing and forces defined-risk option wings
		const eventWindow = evaluateMacroEventRiskMultiplier({ eventWindowActive: true });
		expect(eventWindow.multiplier).toBe(0.5);
		expect(eventWindow.forceDefinedRiskWings).toBe(true);

		// 5) Live option-chain quotes override synthetic curve and reject wide illiquid bid-ask strikes
		const illiquidChain = new Map<string, { ltp: number; bid: number; ask: number }>([
			["24400:PE", { ltp: 140, bid: 130, ask: 150 }], // 14.3% spread > 1.5% cap -> reject
			["24250:PE", { ltp: 45, bid: 44.8, ask: 45.2 }],
		]);
		const rejectedPlan = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24450,
			dayChangePct: 0.6,
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "TRENDING_CALM",
			optionChainQuotes: illiquidChain,
		});
		expect(rejectedPlan.expectancyPassed).toBe(false);
	});

	it("enforces all 6 Live-OMS & Upstox Sandbox real-money execution safeguards (v2.1.0+)", () => {
		expect(PROP_PAPER_ENGINE_VERSION).toBe("prop-paper-v2.4.0");

		// 1) Upstox 20-char tag sanitizer is deterministic & collision-free on long idempotency keys
		const longKeyA = "long-short-derivatives:BUY:NIFTY261224500CE:S1:202612170930";
		const longKeyB = "long-short-derivatives:BUY:NIFTY261224500PE:S1:202612170930";
		const tagA = sanitizeUpstoxOrderTag(longKeyA);
		const tagB = sanitizeUpstoxOrderTag(longKeyB);
		expect(tagA.length).toBeLessThanOrEqual(20);
		expect(tagB.length).toBeLessThanOrEqual(20);
		expect(tagA).toMatch(/^[A-Za-z0-9_-]{1,20}$/);
		expect(tagA).not.toBe(tagB);
		expect(sanitizeUpstoxOrderTag(longKeyA)).toBe(tagA);
		expect(sanitizeUpstoxOrderTag("")).toBe("fp-algo");

		// Sandbox hard-fence guarantees UPSTOX_SANDBOX pods never route to live API even when env UPSTOX_SANDBOX is unset
		const sandboxAdapter = new UpstoxAdapter({ forceSandbox: true });
		expect(sandboxAdapter.isSandbox()).toBe(true);

		// 2) Option spread binds exact Upstox NSE_FO|<token> instrumentKey onto each sequenced leg
		const liveChainWithKeys = new Map<
			string,
			{ ltp: number; bid: number; ask: number; instrumentKey?: string }
		>([
			["24400:PE", { ltp: 140, bid: 139.6, ask: 140.4, instrumentKey: "NSE_FO|58401" }],
			["24300:PE", { ltp: 68, bid: 67.8, ask: 68.2, instrumentKey: "NSE_FO|58402" }],
		]);
		const keyedPlan = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24450,
			dayChangePct: 0.6,
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "TRENDING_CALM",
			optionChainQuotes: liveChainWithKeys,
		});
		expect(keyedPlan.sequencedLegs[0].executionPhase).toBe(1);
		expect(keyedPlan.sequencedLegs[0].instrumentKey).toBe("NSE_FO|58402"); // BUY wing first
		expect(keyedPlan.sequencedLegs[1].executionPhase).toBe(2);
		expect(keyedPlan.sequencedLegs[1].instrumentKey).toBe("NSE_FO|58401"); // SELL short leg second

		// 3) Pre-trade 15% live broker SPAN margin buffer passes with cushion and fails closed on shortfall
		const marginOk = evaluateBrokerMarginBuffer({
			availableMarginInr: 120_000,
			requiredMarginInr: 100_000, // 100k * 1.15 = 115k <= 120k
		});
		expect(marginOk.passed).toBe(true);
		const marginShort = evaluateBrokerMarginBuffer({
			availableMarginInr: 110_000,
			requiredMarginInr: 100_000, // 110k < 115k -> shortfall ₹5,000
		});
		expect(marginShort.passed).toBe(false);
		expect(marginShort.shortfallInr).toBe(5000);

		// 4) Server-side Exchange GTT protective stop-loss rule math for LONG & SHORT entries
		const longGtt = computeProtectiveGttStopParams({
			side: "LONG",
			entryPrice: 1000,
			stopLossPrice: 960,
		});
		expect(longGtt.transactionType).toBe("SELL");
		expect(longGtt.triggerType).toBe("BELOW");
		expect(longGtt.triggerPrice).toBe(960);
		expect(longGtt.limitPrice).toBeLessThan(longGtt.triggerPrice);

		const shortGtt = computeProtectiveGttStopParams({
			side: "SHORT",
			entryPrice: 140,
			stopLossPrice: 210,
		});
		expect(shortGtt.transactionType).toBe("BUY");
		expect(shortGtt.triggerType).toBe("ABOVE");
		expect(shortGtt.triggerPrice).toBe(210);
		expect(shortGtt.limitPrice).toBeGreaterThan(shortGtt.triggerPrice);

		// 5) Multi-leg orphan-leg rollback strictly orders SHORT closes (Phase 1) before LONG wing closes (Phase 2)
		const rollback = planOrphanLegRollbackOrders([
			{
				symbol: "NIFTY261224300PE",
				instrumentKey: "NSE_FO|58402",
				side: "LONG",
				quantity: 75,
				referencePrice: 68,
			},
			{
				symbol: "NIFTY261224400PE",
				instrumentKey: "NSE_FO|58401",
				side: "SHORT",
				quantity: 75,
				referencePrice: 140,
			},
		]);
		expect(rollback).toHaveLength(2);
		expect(rollback[0]).toMatchObject({
			symbol: "NIFTY261224400PE",
			instrumentKey: "NSE_FO|58401",
			closeAction: "BUY",
			rollbackPhase: 1,
		});
		expect(rollback[1]).toMatchObject({
			symbol: "NIFTY261224300PE",
			instrumentKey: "NSE_FO|58402",
			closeAction: "SELL",
			rollbackPhase: 2,
		});

		// 6) Live Broker-vs-DB position reconciliation diff & 09:00 IST pre-market live readiness gate
		const cleanDiff = diffBrokerVsPropPositions({
			brokerPositions: [
				{ symbol: "NSE_EQ|RELIANCE-EQ", quantity: 20 },
				{ symbol: "NIFTY261224400PE", quantity: -75 },
			],
			propPositions: [
				{ engineId: "potd-tactical-alpha", symbol: "RELIANCE", side: "LONG", quantity: 20 },
				{ engineId: "long-short-derivatives", symbol: "NIFTY261224400PE", side: "SHORT", quantity: 75 },
			],
		});
		expect(cleanDiff.matched).toBe(true);

		const driftedDiff = diffBrokerVsPropPositions({
			brokerPositions: [{ symbol: "RELIANCE", quantity: 15 }],
			propPositions: [
				{ engineId: "potd-tactical-alpha", symbol: "RELIANCE", side: "LONG", quantity: 20 },
			],
		});
		expect(driftedDiff.matched).toBe(false);
		expect(driftedDiff.driftItems[0].deltaQty).toBe(-5);

		const staleTokenReadiness = evaluatePreMarketLiveAlgoReadiness({
			liveExecutionEnabled: true,
			hasTradingToken: true,
			tokenAgeHours: 25.4, // >22h daily 03:30 IST expiry -> must fail closed
			staticIpWhitelisted: true,
			exchangeAlgoId: "NSE-ALGO-9912",
		});
		expect(staleTokenReadiness.readyForLiveExecution).toBe(false);

		const armedReadiness = evaluatePreMarketLiveAlgoReadiness({
			liveExecutionEnabled: true,
			hasTradingToken: true,
			tokenAgeHours: 1.5,
			staticIpWhitelisted: true,
			exchangeAlgoId: "NSE-ALGO-9912",
		});
		expect(armedReadiness.readyForLiveExecution).toBe(true);
	});
});

describe("Prop Algo Paper Engine — v2.2.0 Accounting, Lifecycle, Signal Mandate & Closed-Loop Learning", () => {
	it("subtracts SHORT option liabilities in signed valuation so short spreads never create phantom equity spikes", () => {
		// Initial ₹2,50,000 -> Buy LONG leg ₹46,654.62 (-₹46,654.62 cash), Sell SHORT leg ₹21,297.83 (+₹21,297.83 cash)
		// Cash = ₹2,24,643.21; Open positions at entry LTP: LONG = ₹46,654.62, SHORT = ₹21,297.83
		const val = computeSignedPositionValuation([
			{ side: "LONG", marketValue: "46654.62", unrealizedPnl: "0.00" },
			{ side: "SHORT", marketValue: "21297.83", unrealizedPnl: "0.00" },
		]);
		expect(val.longMarketValue).toBe(46654.62);
		expect(val.shortLiabilityValue).toBe(21297.83);
		expect(val.netSignedMarketValue).toBe(25356.79);
		expect(224643.21 + val.netSignedMarketValue).toBeCloseTo(250000, 2);
	});

	it("rolls dailyStartEquity on new IST trading days and auto-recovers circuit_halted engines while preserving manual paused", () => {
		const prevDayAccount = makeAccount({
			status: "circuit_halted",
			initialCapital: "300000.00",
			dailyStartEquity: "300000.00",
			maxDrawdownPct: "4.0000",
			calculationTimestamp: new Date("2026-12-18T10:00:00.000Z"),
		});
		const rolled = evaluateSodAccountRoll({
			account: prevDayAccount,
			currentTotalEquity: 291220.91,
			maxDrawdownPct: 4.0,
			todayIstKey: "2026-12-19",
		});
		expect(rolled.rolledNewDay).toBe(true);
		expect(rolled.autoRecoveredFromHalt).toBe(true);
		expect(rolled.nextStatus).toBe("active");
		expect(rolled.dailyStartEquity).toBe(291220.91);
		expect(rolled.dailyMtmPct).toBe(0);

		// Manual admin pause must NEVER auto-unpause on SOD rollover
		const manualPaused = makeAccount({
			status: "paused",
			calculationTimestamp: new Date("2026-12-18T10:00:00.000Z"),
		});
		const pausedRoll = evaluateSodAccountRoll({
			account: manualPaused,
			currentTotalEquity: 310000,
			maxDrawdownPct: 2.0,
			todayIstKey: "2026-12-19",
		});
		expect(pausedRoll.nextStatus).toBe("paused");
	});

	it("detects US NYSE market hours accurately across Summer EDT and Winter EST (DST-aware)", () => {
		// Summer EDT (July, UTC-4): 13:45 UTC = 09:45 ET -> ACTIVE
		const summerOpen = evaluatePropMarketSessionUtc(new Date("2026-07-15T13:45:00.000Z"));
		expect(summerOpen).toEqual({ active: true, session: "US_ALPACA", marketFilter: "us" });

		// Winter EST (December, UTC-5): 13:45 UTC = 08:45 ET (pre-market!) -> INACTIVE
		const winterPreMarket = evaluatePropMarketSessionUtc(new Date("2026-12-16T13:45:00.000Z"));
		expect(winterPreMarket.active).toBe(false);

		// Winter EST (December, UTC-5): 20:30 UTC = 15:30 ET (final hour before 16:00 close) -> ACTIVE
		const winterLastHour = evaluatePropMarketSessionUtc(new Date("2026-12-16T20:30:00.000Z"));
		expect(winterLastHour).toEqual({ active: true, session: "US_ALPACA", marketFilter: "us" });

		// US Early Close (Christmas Eve 2026-12-24 closes 13:00 ET = 18:00 UTC)
		const xmasEveOpen = evaluatePropMarketSessionUtc(new Date("2026-12-24T17:30:00.000Z"));
		expect(xmasEveOpen).toEqual({ active: true, session: "US_ALPACA", marketFilter: "us" });
		const xmasEveClosed = evaluatePropMarketSessionUtc(new Date("2026-12-24T18:30:00.000Z"));
		expect(xmasEveClosed).toEqual({ active: false, session: "off_hours", marketFilter: "all" });
	});

	it("enforces strategy-specific mandates on fallback and fixes alpaca-us-mean-reversion regime sizing", () => {
		expect(getInstitutionalRegimeSizingMultiplier("alpaca-us-mean-reversion", "CHOPPY_ROTATION")).toBe(1.15);
		expect(getInstitutionalRegimeSizingMultiplier("alpaca-us-mean-reversion", "CRISIS_SHOCK")).toBe(0.35);

		const sampleQuotes = [
			{ sym: "NVDA", price: 12900, dayChangePct: 2.4, isin: null },
			{ sym: "JPM", price: 25400, dayChangePct: -1.35, isin: null },
			{ sym: "UNH", price: 29100, dayChangePct: -4.8, isin: null }, // >3.5% crash knife -> skip
		];

		// 1) long-short-derivatives NEVER falls back to single-leg equity/spot buys
		expect(
			selectStrategyDifferentiatedFallback({
				engineId: "long-short-derivatives",
				engineName: "Long-Short Derivatives",
				candidates: sampleQuotes,
			}),
		).toBeNull();

		// 2) alpaca-us-mean-reversion selects controlled pullback (-1.35% JPM), NOT +2.4% NVDA or -4.8% knife
		const revPick = selectStrategyDifferentiatedFallback({
			engineId: "alpaca-us-mean-reversion",
			engineName: "Alpaca US Quality Reversion",
			candidates: sampleQuotes,
		});
		expect(revPick?.symbol).toBe("JPM");

		// 3) Momentum pod rejects all-red negative market days instead of buying "least-bad loser"
		const redDayMom = selectStrategyDifferentiatedFallback({
			engineId: "potd-tactical-alpha",
			engineName: "POTD Tactical Alpha",
			candidates: [{ sym: "HDFCBANK", price: 870, dayChangePct: -0.45, isin: null }],
		});
		expect(redDayMom).toBeNull();

		// 4) Trade-weighted rolling realized slippage blends true fill deviation
		const slip = computeRollingSlippageBps({
			previousAvgBps: 20,
			priorTradeCount: 4,
			signalPrice: 1000,
			fillPrice: 1001, // 10 bps
		});
		expect(slip).toBe(18);
	});

	it("calibrates closed-loop sizing & ATR stop multipliers from trade outcomes and bounds multi-pick tearsheet drawdown", () => {
		const baseTime = new Date("2026-12-10T10:00:00.000Z");
		const trades = [
			// Whipsaw pod: 4 stop-loss exits -> widens ATR stop to 2.15x & scales size to 0.72x
			...Array.from({ length: 4 }, (_, i) => ({
				engineId: "alpaca-us-mean-reversion",
				symbol: "JPM",
				action: "SELL",
				totalCharges: "2.00",
				netPnl: "-1200.00",
				signalRationale: "Stop-loss triggered at ₹25300 (SL ₹25400)",
				factorsConsidered: ["live_ltp_exit", "intraday_regime:CHOPPY_ROTATION"],
				executedAt: new Date(baseTime.getTime() + i * 3600_000),
			})),
			// High-conviction winning pod: 8 wins, 1 small loss -> boosts sizing to 1.10x
			...Array.from({ length: 8 }, (_, i) => ({
				engineId: "alpaca-us-etf-rotation",
				symbol: "XLK",
				action: "SELL",
				totalCharges: "2.00",
				netPnl: "4500.00",
				signalRationale: "Target achieved at ₹15376",
				factorsConsidered: ["native_algo_signals", "intraday_regime:TRENDING_CALM"],
				executedAt: new Date(baseTime.getTime() + (10 + i) * 3600_000),
			})),
		];

		const report = computePropClosedLoopLearning({
			trades,
			engineIds: ["alpaca-us-mean-reversion", "alpaca-us-etf-rotation", "potd-tactical-alpha"],
			maxDrawdownByEngine: {
				"alpaca-us-mean-reversion": 4.0,
				"alpaca-us-etf-rotation": 2.0,
			},
		});

		expect(report.engine_version).toBe(PROP_OUTCOME_LEARNER_VERSION);
		expect(report.byEngine["alpaca-us-mean-reversion"].posture).toBe("whipsaw_wider_stops");
		expect(report.byEngine["alpaca-us-mean-reversion"].adaptiveAtrStopMultiplier).toBe(2.15);
		expect(report.byEngine["alpaca-us-mean-reversion"].adaptiveSizingMultiplier).toBe(0.72);
		expect(report.byEngine["alpaca-us-etf-rotation"].posture).toBe("high_conviction_boost");
		expect(report.byEngine["alpaca-us-etf-rotation"].adaptiveSizingMultiplier).toBe(1.1);
		expect(report.byEngine["potd-tactical-alpha"].posture).toBe("baseline_incubating");

		// Tearsheet drawdown does NOT saturate to 100% when a single OTM option pick expires at -100%
		const tearsheet = computeInstitutionalTearsheet([
			{ returnPct: 12, daysHeld: 10 },
			{ returnPct: -100, daysHeld: 5 },
			{ returnPct: 18, daysHeld: 12 },
		]);
		expect(tearsheet.maxDrawdownPct).toBeCloseTo(10, 1);
		expect(tearsheet.maxDrawdownPct).toBeLessThan(25);
	});

	it("normalizes newest-first Upstox candles chronologically, marks open options, and prevents Day-10 friction churn on winners (v2.2.1)", () => {
		// 1) Upstox V2 returns candles newest-first -> must sort oldest-first so length-1 is today
		const newestFirst = [
			{ timestamp: "2026-12-21T00:00:00+05:30", open: 865, high: 872, low: 860, close: 868.45, volume: 1000 },
			{ timestamp: "2026-10-17T00:00:00+05:30", open: 710, high: 715, low: 708, close: 712.0, volume: 900 },
			{ timestamp: "2026-11-20T00:00:00+05:30", open: 820, high: 830, low: 815, close: 825.5, volume: 950 },
		];
		const chronological = sortUpstoxCandlesChronologically(newestFirst);
		expect(chronological.map((c) => c.close)).toEqual([712.0, 825.5, 868.45]);

		// 2) Core factor pod (`bharat-alpha-baskets`) does NOT churn a 10-day position (base window = 20d)
		const coreHold = evaluateEquityTimeStop({
			engineId: "bharat-alpha-baskets",
			heldDays: 11,
			entryPrice: 303.1,
			currentPrice: 304.5,
			currentStopLoss: 290.98,
		});
		expect(coreHold.shouldExit).toBe(false);

		// 3) Tactical pod (`potd-tactical-alpha`) with +2.5% profitable winner at Day 11 ratchets breakeven+35bps floor and extends to 20d
		const tacticalWinner = evaluateEquityTimeStop({
			engineId: "potd-tactical-alpha",
			heldDays: 11,
			entryPrice: 1000,
			currentPrice: 1025,
			currentStopLoss: 965,
		});
		expect(tacticalWinner.shouldExit).toBe(false);
		expect(tacticalWinner.ratchetedStopLoss).toBe(1003.5);

		// Tactical pod flat/underwater at Day 11 -> exits to recycle dead capital
		const tacticalStale = evaluateEquityTimeStop({
			engineId: "potd-tactical-alpha",
			heldDays: 11,
			entryPrice: 1000,
			currentPrice: 998,
			currentStopLoss: 965,
		});
		expect(tacticalStale.shouldExit).toBe(true);

		// 4) Legacy non-option single-leg row inside `long-short-derivatives` triggers immediate mandate cleanup
		const legacyFnoCleanup = evaluateEquityTimeStop({
			engineId: "long-short-derivatives",
			heldDays: 3,
			entryPrice: 25672,
			currentPrice: 25562,
			currentStopLoss: 24883,
		});
		expect(legacyFnoCleanup.shouldExit).toBe(true);

		// 5) Option mark estimator decays Call value when NIFTY spot drops below short Call strike
		const callAtEntry = estimateOptionContractMarkPrice({
			contractSymbol: "NIFTY261225650CE",
			spotPrice: 25640,
			heldDays: 0,
		});
		const callAfterSpotDrop = estimateOptionContractMarkPrice({
			contractSymbol: "NIFTY261225650CE",
			spotPrice: 25562,
			heldDays: 0.5,
		});
		expect(callAtEntry).not.toBeNull();
		expect(callAfterSpotDrop).not.toBeNull();
		expect(callAfterSpotDrop!).toBeLessThan(callAtEntry!);

		// 6) Indian vs US symbol routing classifies full prop universe accurately (including HINDUNILVR & NETWEB)
		expect(isIndianSymbol("HINDUNILVR")).toBe(true);
		expect(isIndianSymbol("NETWEB")).toBe(true);
		expect(isIndianSymbol("HDFCBANK")).toBe(true);
		expect(isIndianSymbol("AVGO")).toBe(false);
		expect(isIndianSymbol("LLY")).toBe(false);
		expect(isIndianSymbol("XLK")).toBe(false);
	});
});

describe("Prop Algo Paper Engine — Dynamic India Alpha Strategy (v2.3.0)", () => {
	it("classifies low-breadth selloffs as TRENDING_BEARISH while keeping bullish breadth as TRENDING_CALM", () => {
		const bearish = classifyIntradayMarketRegime([
			{ dayChangePct: -1.3 },
			{ dayChangePct: -0.9 },
			{ dayChangePct: -1.1 },
			{ dayChangePct: -0.8 },
			{ dayChangePct: -1.2 },
			{ dayChangePct: 0.4 },
		]);
		expect(bearish.regime).toBe("TRENDING_BEARISH");
		expect(bearish.breadthRatio).toBeLessThanOrEqual(0.35);

		const bullish = classifyIntradayMarketRegime([
			{ dayChangePct: 0.9 },
			{ dayChangePct: 1.1 },
			{ dayChangePct: 0.7 },
			{ dayChangePct: -0.2 },
		]);
		expect(bullish.regime).toBe("TRENDING_CALM");
		expect(bullish.breadthRatio).toBeGreaterThanOrEqual(0.65);

		expect(getInstitutionalRegimeSizingMultiplier("potd-tactical-alpha", "TRENDING_BEARISH")).toBe(0.0);
		expect(getInstitutionalRegimeSizingMultiplier("bharat-alpha-baskets", "TRENDING_BEARISH")).toBe(0.35);
		expect(getInstitutionalRegimeSizingMultiplier("model-portfolio-core", "TRENDING_BEARISH")).toBe(1.1);
		expect(getInstitutionalRegimeSizingMultiplier("long-short-derivatives", "TRENDING_BEARISH")).toBe(1.15);
	});

	it("applies 0% STT on non-equity NSE safe-haven ETFs while preserving 0.10% STT on equities", () => {
		for (const etf of ["GOLDBEES", "GSEC10IETF", "LIQUIDBEES"]) {
			const buy = computeStatutoryCharges(100_000, "BUY", "NSE_EQ", 100, etf);
			const sell = computeStatutoryCharges(100_000, "SELL", "NSE_EQ", 100, etf);
			expect(buy.stt).toBe(0);
			expect(sell.stt).toBe(0);
			expect(buy.formulaApplied).toContain("0% STT");
		}
		const relBuy = computeStatutoryCharges(100_000, "BUY", "NSE_EQ", 40, "RELIANCE");
		const tcsSell = computeStatutoryCharges(100_000, "SELL", "NSE_EQ", 25, "TCS");
		expect(relBuy.stt).toBe(100);
		expect(tcsSell.stt).toBe(100);
	});

	it("rotates model-portfolio-core into safe-haven ETFs under TRENDING_BEARISH and exits lagging cyclicals", () => {
		const prices = new Map([
			["GOLDBEES", { price: 82, dayChangePct: 0.9, isin: "INF204KB17I5" }],
			["GSEC10IETF", { price: 24, dayChangePct: 0.15, isin: "INF109KC1847" }],
			["LIQUIDBEES", { price: 1000, dayChangePct: 0.02, isin: "INF732E01037" }],
			["MID150BEES", { price: 210, dayChangePct: 1.4, isin: "INF204KB1V68" }],
			["TCS", { price: 3900, dayChangePct: 0.8, isin: "INE467B01029" }],
		]);

		const shield = selectDynamicIndiaMultiAssetCandidate({
			regime: "TRENDING_BEARISH",
			excludedSymbols: new Set(),
			priceMap: prices,
		});
		expect(shield?.mode).toBe("SAFE_HAVEN_SHIELD");
		expect(shield?.symbol).toBe("GOLDBEES");

		const offensive = selectDynamicIndiaMultiAssetCandidate({
			regime: "TRENDING_CALM",
			domesticScore: 68,
			excludedSymbols: new Set(),
			priceMap: prices,
		});
		expect(offensive?.mode).toBe("OFFENSIVE_ALPHA");
		expect(offensive?.symbol).toBe("MID150BEES");

		// Lagging cyclical exits early in TRENDING_BEARISH, while GOLDBEES ballast stays held
		const exitCyclical = evaluateDynamicMultiAssetRegimeExit({
			engineId: "model-portfolio-core",
			symbol: "TCS",
			regime: "TRENDING_BEARISH",
			entryPrice: 4000,
			currentPrice: 3920,
			heldDays: 2,
		});
		expect(exitCyclical.shouldExit).toBe(true);

		const holdGold = evaluateDynamicMultiAssetRegimeExit({
			engineId: "model-portfolio-core",
			symbol: "GOLDBEES",
			regime: "TRENDING_BEARISH",
			entryPrice: 82,
			currentPrice: 80,
			heldDays: 2,
		});
		expect(holdGold.shouldExit).toBe(false);

		// Fallback mandates obey TRENDING_BEARISH
		expect(
			selectStrategyDifferentiatedFallback({
				engineId: "potd-tactical-alpha",
				engineName: "POTD Tactical Alpha",
				candidates: [{ sym: "BEL", price: 300, dayChangePct: 0.9, isin: null }],
				regime: "TRENDING_BEARISH",
			}),
		).toBeNull();
		expect(
			selectStrategyDifferentiatedFallback({
				engineId: "bharat-alpha-baskets",
				engineName: "Bharat AlphaBaskets",
				candidates: [{ sym: "LT", price: 3500, dayChangePct: 0.2, isin: null }],
				regime: "TRENDING_BEARISH",
			}),
		).toBeNull();
		expect(
			selectStrategyDifferentiatedFallback({
				engineId: "bharat-alpha-baskets",
				engineName: "Bharat AlphaBaskets",
				candidates: [{ sym: "SUNPHARMA", price: 1850, dayChangePct: 0.85, isin: null }],
				regime: "TRENDING_BEARISH",
			})?.symbol,
		).toBe("SUNPHARMA");
	});

	it("throttles single-stock India longs under DMIE stress & unabsorbed FII outflows while boosting safe-haven ETFs", () => {
		const eqStress = evaluateIndiaDomesticMacroOverlay({
			market: "india",
			engineId: "potd-tactical-alpha",
			symbol: "HDFCBANK",
			domesticScore: 41,
			domesticRegime: "DOMESTIC_LIQUIDITY_STRESS",
			fiiCashNetCr: -3200,
			diiAbsorptionRatio: 0.6,
			fiiPrunedSectors: ["FINANCIALS"],
		});
		expect(eqStress.preferSafeHavenEtfs).toBe(true);
		expect(eqStress.posture).toBe("DOMESTIC_STRESS_THROTTLE");
		expect(eqStress.multiplier).toBeLessThan(0.6);

		const goldStress = evaluateIndiaDomesticMacroOverlay({
			market: "india",
			engineId: "model-portfolio-core",
			symbol: "GOLDBEES",
			domesticScore: 41,
			domesticRegime: "DOMESTIC_LIQUIDITY_STRESS",
			fiiCashNetCr: -3200,
			diiAbsorptionRatio: 0.6,
		});
		expect(goldStress.posture).toBe("SAFE_HAVEN_ROTATION");
		expect(goldStress.multiplier).toBe(1.05);

		const usNeutral = evaluateIndiaDomesticMacroOverlay({
			market: "us",
			engineId: "alpaca-us-momentum",
			symbol: "NVDA",
			domesticScore: 30,
			fiiCashNetCr: -5000,
		});
		expect(usNeutral.multiplier).toBe(1.0);
		expect(usNeutral.posture).toBe("NEUTRAL");
	});

	it("uses real 14D ATR stops, tighter ETF bounds, and enforces the 4x friction expectancy gate", () => {
		const realAtrStop = computeVolatilityScaledStops({
			entryPrice: 1000,
			dayChangePct: 0.2,
			realAtrPct: 2.8,
		});
		expect(realAtrStop.stopDistancePct).toBeCloseTo(5.04, 1);

		const etfStop = computeVolatilityScaledStops({
			entryPrice: 100,
			dayChangePct: 0.1,
			realAtrPct: 0.4,
			isLowVolEtf: true,
		});
		expect(etfStop.stopDistancePct).toBe(1.2);
		expect(etfStop.targetDistancePct).toBe(2.8);

		const lowRewardChurn = evaluateEquityFrictionExpectancyGate({
			symbol: "RELIANCE",
			segment: "NSE_EQ",
			entryPrice: 2500,
			targetPrice: 2525, // +1.0% vs ~0.68% RT friction (< 4x)
			quantity: 20,
			slippageBps: 20,
		});
		expect(lowRewardChurn.passed).toBe(false);

		const strongEdge = evaluateEquityFrictionExpectancyGate({
			symbol: "RELIANCE",
			segment: "NSE_EQ",
			entryPrice: 2500,
			targetPrice: 2700, // +8.0% (> 4x RT friction)
			quantity: 20,
			slippageBps: 20,
		});
		expect(strongEdge.passed).toBe(true);

		const liquidPark = evaluateEquityFrictionExpectancyGate({
			symbol: "LIQUIDBEES",
			segment: "NSE_EQ",
			entryPrice: 1000,
			targetPrice: 1001,
			quantity: 50,
			slippageBps: 10,
			isDefensiveCashPark: true,
		});
		expect(liquidPark.passed).toBe(true);
	});

	it("builds Bear Call Credit Spreads in TRENDING_BEARISH even on minor green bounces and refines POP via live Greeks", () => {
		const bearCall = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: 0.15, // dead-cat bounce in a broad bearish market
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "TRENDING_BEARISH",
		});
		expect(bearCall.strategyName).toBe("Bear Call Credit Spread");
		expect(bearCall.structureType).toBe("NET_CREDIT");
		expect(bearCall.popPct).toBe(74);
		expect(bearCall.sequencedLegs[0].side).toBe("buy");
		expect(bearCall.sequencedLegs[0].executionPhase).toBe(1);
		expect(bearCall.sequencedLegs[1].side).toBe("sell");
		expect(bearCall.sequencedLegs[1].executionPhase).toBe(2);

		const liveGreeksChain = new Map([
			["24550:CE", { ltp: 145, bid: 144.5, ask: 145.5, delta: 0.21, pop: 79, iv: 15.2 }],
			["24650:CE", { ltp: 72, bid: 71.7, ask: 72.3, delta: 0.11, iv: 14.8 }],
		]);
		const greeksPlan = buildSequencedOptionSpreadBasket({
			underlying: "NIFTY",
			spotPrice: 24500,
			dayChangePct: -0.4,
			availableCapitalInr: 250_000,
			expiryTag: "2612",
			regime: "TRENDING_BEARISH",
			optionChainQuotes: liveGreeksChain,
		});
		expect(greeksPlan.popPct).toBe(79);
		expect(greeksPlan.expectancyPassed).toBe(true);
	});
});
