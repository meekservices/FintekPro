import { describe, it, expect } from "vitest";
import {
	MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
	assessGapRisk,
	computeProfitSweepAmount,
	computeReserveWithdrawalAmount,
	evaluateProfitTargetModulation,
	getMonthlyExpiryDate,
	getWithdrawalDateForExpiry,
	listUpcomingCycles,
	resolveDueWithdrawalCycle,
	resolveProfitCycle,
	toIstDateKey,
	weekdayOnlyPredicate,
	type ProfitTargetModulationInput,
	type TradingDayPredicate,
} from "../core/finance/monthly-profit-target";

/** Deterministic test calendar: weekends + a few known NSE-style holidays. */
const HOLIDAYS = new Set(["2027-01-26", "2027-10-29", "2027-11-01"]);
const testCalendar: TradingDayPredicate = (iso) => weekdayOnlyPredicate(iso) && !HOLIDAYS.has(iso);

const baseInput: ProfitTargetModulationInput = {
	cyclePnlPct: 0,
	dailyPnlPct: 0,
	targetPct: 2,
	monthlyLossLimitPct: 3,
	dailyLossLimitPct: 0.75,
	elapsedFraction: 0.5,
	onTargetReached: "halt",
};

describe("Monthly profit target — expiry & withdrawal calendar (Option A)", () => {
	it("uses the last Tuesday of the month as NSE monthly expiry", () => {
		expect(getMonthlyExpiryDate(2027, 2, testCalendar)).toBe("2027-02-23");
		expect(getMonthlyExpiryDate(2027, 8, testCalendar)).toBe("2027-08-31");
		expect(getMonthlyExpiryDate(2026, 12, testCalendar)).toBe("2026-12-29");
	});

	it("prepones expiry when the last Tuesday is a holiday (26-Jan-2027 Republic Day)", () => {
		expect(getMonthlyExpiryDate(2027, 1, testCalendar)).toBe("2027-01-25");
	});

	it("schedules withdrawal on the 5th of the following month", () => {
		// 5-Mar-2027 is a Friday
		expect(getWithdrawalDateForExpiry("2027-02-23", testCalendar, 5)).toBe("2027-03-05");
	});

	it("rolls the 5th forward to the next trading day when it falls on a weekend", () => {
		// 5-Jun-2027 is a Saturday → Monday 7-Jun
		expect(getWithdrawalDateForExpiry("2027-05-25", testCalendar, 5)).toBe("2027-06-07");
	});

	it("always leaves at least 3 trading days after expiry", () => {
		// Expiry 31-Aug-2027 (Tue) → T+3 trading days = Fri 3-Sep; 5-Sep is Sunday → Mon 6-Sep
		const w = getWithdrawalDateForExpiry("2027-08-31", testCalendar, 5);
		expect(w).toBe("2027-09-06");
		// Even with an aggressive day-of-month, the T+3 floor wins
		expect(getWithdrawalDateForExpiry("2027-08-31", testCalendar, 1)).toBe("2027-09-03");
	});

	it("runs cycles expiry → expiry", () => {
		const inCycle = resolveProfitCycle("2027-02-10", testCalendar);
		expect(inCycle).toEqual({
			cycleId: "2027-02",
			cycleStart: "2027-01-26",
			cycleEnd: "2027-02-23",
			withdrawalDate: "2027-03-05",
		});
		// Day after Feb expiry belongs to the March cycle
		expect(resolveProfitCycle("2027-02-24", testCalendar).cycleId).toBe("2027-03");
		// Expiry day itself closes the current cycle
		expect(resolveProfitCycle("2027-02-23", testCalendar).cycleId).toBe("2027-02");
	});

	it("lists 12 contiguous upcoming cycles", () => {
		const cycles = listUpcomingCycles("2026-12-19", 12, testCalendar);
		expect(cycles).toHaveLength(12);
		expect(cycles[0].cycleId).toBe("2026-12");
		expect(cycles[0].withdrawalDate).toBe("2027-01-05");
		for (let i = 1; i < cycles.length; i++) {
			expect(cycles[i].cycleStart > cycles[i - 1].cycleEnd).toBe(true);
			expect(cycles[i].withdrawalDate > cycles[i].cycleEnd).toBe(true);
		}
	});

	it("resolves the due withdrawal cycle only on/after its withdrawal date", () => {
		expect(resolveDueWithdrawalCycle("2027-03-04", testCalendar)).toBeNull();
		expect(resolveDueWithdrawalCycle("2027-03-05", testCalendar)?.cycleId).toBe("2027-02");
		expect(resolveDueWithdrawalCycle("2027-03-09", testCalendar)?.cycleId).toBe("2027-02");
	});

	it("converts instants to IST calendar dates", () => {
		expect(toIstDateKey(new Date("2027-03-04T19:00:00Z"))).toBe("2027-03-05");
		expect(toIstDateKey(new Date("2027-03-04T18:00:00Z"))).toBe("2027-03-04");
	});
});

describe("Monthly profit target — risk modulation (risk-reducing only)", () => {
	it("never returns a multiplier above 1.0x, even when far behind target", () => {
		for (const pnl of [-1.4, -1, -0.5, 0, 0.2]) {
			const r = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: pnl, elapsedFraction: 0.95 });
			expect(r.multiplier).toBeLessThanOrEqual(1);
			expect(r.multiplier).toBeGreaterThanOrEqual(0);
		}
		const behind = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: 0, elapsedFraction: 0.9 });
		expect(behind.state).toBe("BEHIND_NO_CATCH_UP");
		expect(behind.multiplier).toBe(1);
	});

	it("halts new entries AND requests square-off on the monthly loss limit (kill-switch)", () => {
		const r = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: -3 });
		expect(r.state).toBe("MONTHLY_LOSS_HALT");
		expect(r.allowNewEntries).toBe(false);
		expect(r.multiplier).toBe(0);
		expect(r.closeOpenPositions).toBe(true);
	});

	it("halts new entries on the daily loss limit", () => {
		const r = evaluateProfitTargetModulation({ ...baseInput, dailyPnlPct: -0.8 });
		expect(r.state).toBe("DAILY_LOSS_HALT");
		expect(r.allowNewEntries).toBe(false);
		expect(r.closeOpenPositions).toBe(false);
	});

	it("v2 default: never throttles winners (no TARGET_LOCKED / AHEAD_PROTECT_GAINS)", () => {
		const above = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: 3.5 });
		expect(above.state).toBe("ON_TRACK");
		expect(above.multiplier).toBe(1);
		expect(above.allowNewEntries).toBe(true);
		const ahead = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: 1.6, elapsedFraction: 0.3 });
		expect(ahead.state).toBe("ON_TRACK");
		expect(ahead.multiplier).toBe(1);
	});

	it("legacy opt-in: locks gains once the target is reached (halt vs defensive)", () => {
		const legacy = { ...baseInput, profitSideGuards: true };
		const halt = evaluateProfitTargetModulation({ ...legacy, cyclePnlPct: 2.1 });
		expect(halt.state).toBe("TARGET_LOCKED");
		expect(halt.allowNewEntries).toBe(false);
		const def = evaluateProfitTargetModulation({ ...legacy, cyclePnlPct: 2.1, onTargetReached: "defensive" });
		expect(def.multiplier).toBe(0.25);
		expect(def.forceDefinedRisk).toBe(true);
	});

	it("de-risks in drawdown; legacy opt-in also de-risks when ahead of pace", () => {
		const dd = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: -1.6 });
		expect(dd.state).toBe("DRAWDOWN_CAUTION");
		expect(dd.multiplier).toBe(0.5);
		expect(dd.closeOpenPositions).toBe(false);
		const ahead = evaluateProfitTargetModulation({ ...baseInput, profitSideGuards: true, cyclePnlPct: 1.6, elapsedFraction: 0.3 });
		expect(ahead.state).toBe("AHEAD_PROTECT_GAINS");
		expect(ahead.multiplier).toBe(0.5);
	});

	it("is deterministic and exposes explainability metadata", () => {
		const now = new Date("2027-02-10T05:00:00Z");
		const a = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: 1 }, now);
		const b = evaluateProfitTargetModulation({ ...baseInput, cyclePnlPct: 1 }, now);
		expect(a).toEqual(b);
		expect(a.state).toBe("ON_TRACK");
		expect(a.engine_version).toBe(MONTHLY_PROFIT_TARGET_ENGINE_VERSION);
		expect(a.explainability.intermediate.expectedPnlPctToDate).toBe(1);
	});
});

describe("Monthly profit target — withdrawal amount", () => {
	it("withdraws only realized profit, capped at target % of capital", () => {
		expect(computeProfitSweepAmount({ cycleRealizedPnlInr: 15_000, capitalBaseInr: 1_000_000, targetPct: 2, availableCashInr: 500_000 }))
			.toEqual({ amountInr: 15_000, cappedBy: "realized_profit" });
		expect(computeProfitSweepAmount({ cycleRealizedPnlInr: 35_000, capitalBaseInr: 1_000_000, targetPct: 2, availableCashInr: 500_000 }))
			.toEqual({ amountInr: 20_000, cappedBy: "target_cap" });
	});

	it("never withdraws capital on a losing or flat cycle", () => {
		expect(computeProfitSweepAmount({ cycleRealizedPnlInr: -8_000, capitalBaseInr: 1_000_000, targetPct: 2, availableCashInr: 500_000 }).amountInr).toBe(0);
		expect(computeProfitSweepAmount({ cycleRealizedPnlInr: 0, capitalBaseInr: 1_000_000, targetPct: 2, availableCashInr: 500_000 }).cappedBy).toBe("no_profit");
	});

	it("is limited by available cash", () => {
		expect(computeProfitSweepAmount({ cycleRealizedPnlInr: 15_000, capitalBaseInr: 1_000_000, targetPct: 2, availableCashInr: 9_999.7 }))
			.toEqual({ amountInr: 9_999, cappedBy: "available_cash" });
	});
});

describe("Monthly profit target v2 — fixed withdrawal from profit reserve", () => {
	const P = 1_000_000;
	const base = {
		principalInr: P,
		realizedEquityInr: P,
		withdrawnToDateInr: 0,
		monthlyWithdrawalPct: 2,
		availableCashInr: 500_000,
		warmupMonths: 3,
		withdrawalsStarted: false,
	};
	const now = new Date("2027-03-05T04:00:00Z");

	it("never withdraws principal when there is no profit above it", () => {
		expect(computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P }, now).cappedBy).toBe("no_reserve");
		const loss = computeReserveWithdrawalAmount({ ...base, realizedEquityInr: 940_000, withdrawalsStarted: true }, now);
		expect(loss.amountInr).toBe(0);
		expect(loss.reserveInr).toBe(-60_000);
	});

	it("holds the first payout until the warm-up buffer (3 × ₹20k) is banked", () => {
		const r = computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 50_000 }, now);
		expect(r).toMatchObject({ amountInr: 0, cappedBy: "warmup", warmupRequiredInr: 60_000, fixedAmountInr: 20_000 });
		expect(computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 60_000 }, now))
			.toMatchObject({ amountInr: 20_000, cappedBy: "fixed_amount" });
	});

	it("pays the FIXED amount (2% of principal), not the month's profit, once started", () => {
		// Strong reserve: still exactly ₹20k, surplus stays as buffer
		expect(computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 250_000, withdrawalsStarted: true }, now).amountInr).toBe(20_000);
		// Thin reserve after a bad month: pays what the reserve holds, never dips into principal
		expect(computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 7_500.9, withdrawalsStarted: true }, now))
			.toMatchObject({ amountInr: 7_500, cappedBy: "reserve_limit" });
	});

	it("subtracts already-drafted withdrawals so the reserve is not double-counted", () => {
		const r = computeReserveWithdrawalAmount(
			{ ...base, realizedEquityInr: P + 70_000, withdrawnToDateInr: 60_000, withdrawalsStarted: true }, now);
		expect(r.reserveInr).toBe(10_000);
		expect(r.amountInr).toBe(10_000);
	});

	it("is limited by available cash and is deterministic with explainability", () => {
		const a = computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 100_000, availableCashInr: 12_345.6 }, now);
		expect(a).toMatchObject({ amountInr: 12_345, cappedBy: "available_cash" });
		expect(computeReserveWithdrawalAmount({ ...base, realizedEquityInr: P + 100_000, availableCashInr: 12_345.6 }, now)).toEqual(a);
		expect(a.engine_version).toBe(MONTHLY_PROFIT_TARGET_ENGINE_VERSION);
		expect(a.explainability.formula).toContain("reserve");
	});

	it("treats non-finite inputs safely", () => {
		const r = computeReserveWithdrawalAmount({ ...base, realizedEquityInr: Number.NaN }, now);
		expect(r.amountInr).toBe(0);
	});
});

describe("Monthly profit target v2 — gap-risk assessment", () => {
	it("warns when one position can lose more than the monthly loss limit", () => {
		expect(assessGapRisk(15, 3)).toMatchObject({ level: "warning", enforceable: false });
		expect(assessGapRisk(3, 3)).toMatchObject({ level: "ok", enforceable: true });
		expect(assessGapRisk(0, 3).level).toBe("warning");
	});
});
